import { useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useVerCostos } from '@/hooks/use-ver-costos'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useDebounce } from '@/hooks/useDebounce'
import { useToast } from '@/hooks/use-toast'
import { useUnitTranslation } from '@/hooks/use-unit-translation'
import { llaveNueva, useCandado } from '@/lib/llaveDeEnvio'
import {
  formatPrice,
  guardadoSinConfirmar,
  nombreDelRenglon,
  purchaseOrderService,
  PurchaseOrderItemStatus,
  type CerrarLoQueFaltaBody,
  type PurchaseOrder,
  type PurchaseOrderItem,
  type VistaPreviaDelCierre,
} from '@/services/purchaseOrder.service'

type Renglon = VistaPreviaDelCierre['renglones'][number]
type Respuesta = { status?: number; data?: { code?: string; message?: string } }

// Lo pendiente se elige, con el mismo criterio que el SERVIDOR (cerrarLoQueFalta.ts; si no coinciden, la vista previa da 409). Lo
// ya descartado («Dañado», «No se tramitará») se cierra siempre (Codex r3 #2) y se pinta desde la vista previa (r4 #1).
const esPendiente = (i: PurchaseOrderItem) =>
  (i.receiveStatus === PurchaseOrderItemStatus.PENDING || i.receiveStatus === PurchaseOrderItemStatus.RECEIVED) &&
  Number(i.quantityReceived) < Number(i.quantityOrdered)

const CAMBIO_LA_ORDEN = ['PURCHASE_ORDER_CHANGED', 'PURCHASE_ORDER_ITEM_NOT_PENDING', 'PURCHASE_ORDER_OPERATION_CONFLICT']
const cambioLaOrden = (response?: Respuesta) => response?.status === 409 && CAMBIO_LA_ORDEN.includes(response.data?.code ?? '')
const nadaQueCerrar = (response?: Respuesta) => response?.status === 400 && response.data?.code === 'PURCHASE_ORDER_NOTHING_TO_CLOSE'
const mensajeDelServidor = (response?: Respuesta) =>
  response?.status && response.status >= 400 && response.status < 500 ? response.data?.message?.trim() || undefined : undefined

/**
 * «Cerrar lo que falta» (hz:5e629f81:D1): el proveedor ya no manda lo que falta y la orden se queda con lo que llegó. Lo que se
 * enseña es lo que dice el SERVIDOR (vista previa con `dryRun`), y el cierre manda los renglones y la versión de ESA vista previa
 * con el número de operación de esta ventana. Si la respuesta se pierde, el reintento manda el MISMO cuerpo: el SERVIDOR devuelve
 * lo ya cerrado sin cerrar otra vez.
 */
export function CerrarLoQueFaltaDialog({ venueId, order, onClose }: { venueId: string; order: PurchaseOrder; onClose: () => void }) {
  const { t } = useTranslation(['purchaseOrders', 'common'])
  const veCostos = useVerCostos()
  const { toast } = useToast()
  const { formatUnitWithQuantity } = useUnitTranslation()
  const queryClient = useQueryClient()
  const candado = useCandado()
  const releerLaOrden = () => queryClient.invalidateQueries({ queryKey: ['purchase-order', venueId, order.id] })

  const pendientes = useMemo(() => order.items.filter(esPendiente), [order.items])
  // Se guarda lo DESMARCADO: un renglón que deja de poderse cerrar (la orden se releyó) sale solo de lo elegido.
  const [desmarcados, setDesmarcados] = useState<Set<string>>(() => new Set())
  const elegidos = pendientes
    .filter(i => !desmarcados.has(i.id))
    .map(i => i.id)
    .sort()
    .join(',')
  const elegidosQuietos = useDebounce(elegidos, 300)
  const [operationId, setOperationId] = useState(llaveNueva)
  // El cierre que salió: su cuerpo exacto y la vista previa que se vio, congelados mientras viaja y, si la respuesta se pierde
  // (`enDuda`), hasta saber qué pasó. Mientras exista, sólo cuenta su respuesta (Codex r4 #2); el ref lo ve al instante.
  const [cierre, setCierre] = useState<{ body: CerrarLoQueFaltaBody; vista: VistaPreviaDelCierre; enDuda: boolean }>()
  const hayCierre = useRef(false)
  const fijarCierre = (nuevo: typeof cierre) => {
    hayCierre.current = !!nuevo
    setCierre(nuevo)
  }
  const enDuda = cierre?.enDuda === true
  // Sin red el cierre ni salió del navegador: no hay nada en duda (Codex r4 #3).
  const [sinRed, setSinRed] = useState(false)

  // Una respuesta vieja no pisa una nueva: cada selección (y cada número de operación) es su propia consulta.
  const previa = useQuery({
    queryKey: ['purchase-order-close-preview', venueId, order.id, order.updatedAt, operationId, elegidosQuietos],
    queryFn: async () => {
      try {
        const respuesta = await purchaseOrderService.closeRemaining(venueId, order.id, {
          itemIds: elegidosQuietos.split(','),
          version: order.updatedAt,
          dryRun: true,
        })
        // Un 200 con otro cuerpo (un portal de WiFi) es una lectura fallida, no una vista previa.
        const vista = (respuesta?.data as { vistaPrevia?: VistaPreviaDelCierre } | undefined)?.vistaPrevia
        if (!vista?.version || !Array.isArray(vista.itemIds) || !Array.isArray(vista.renglones)) throw new Error('Vista previa inesperada')
        return vista
      } catch (error) {
        const response = (error as { response?: Respuesta }).response
        if (!hayCierre.current && nadaQueCerrar(response)) sinNadaQueCerrar(response)
        else if (!hayCierre.current && cambioLaOrden(response)) void releerLaOrden()
        throw error
      }
    },
    enabled: !!elegidosQuietos && !cierre,
    networkMode: 'always',
    retry: false,
    refetchOnWindowFocus: false,
    // La misma clave es la misma orden y la misma selección: al soltar un cierre que no salió no se vuelve a pedir.
    staleTime: Infinity,
    gcTime: 0,
  })
  const calculando = !cierre && !!elegidos && (elegidos !== elegidosQuietos || previa.isFetching)
  const vista = cierre?.vista ?? (calculando || !elegidos ? undefined : previa.data)
  const descartados = vista?.renglones.filter(r => r.tipo === 'descartado') ?? []

  const cerrar = useMutation({
    networkMode: 'always',
    retry: false,
    mutationFn: (body: CerrarLoQueFaltaBody) => purchaseOrderService.closeRemaining(venueId, order.id, body),
  })

  const alCerrar = (cerrada: PurchaseOrder) => {
    // `total` vacío: le quitaron «Ver costos» mientras la cerraba (Codex panel r2 #2).
    const conTotal = veCostos && cerrada.total != null
    toast({ description: conTotal ? t('closeRemaining.done', { total: formatPrice(cerrada.total) }) : t('closeRemaining.doneNoAmount') })
    // La ficha y las etiquetas toman la orden cerrada YA: con red lenta la relectura tarda y «Imprimir etiquetas» precargaba lo pedido
    // de antes (Codex r5 #2). Se conserva lo que sólo trae la lectura de la ficha (la revisión del reorden). Un reintento devuelve la
    // respuesta GUARDADA del primer cierre: si la ficha ya trae una versión más nueva, no se pisa (Codex r6 #1).
    if (cerrada?.id === order.id) {
      queryClient.setQueryData<{ data?: PurchaseOrder }>(['purchase-order', venueId, order.id], antes =>
        antes?.data && !(Date.parse(antes.data.updatedAt) > Date.parse(cerrada.updatedAt))
          ? { ...antes, data: { ...antes.data, ...cerrada } }
          : antes,
      )
    }
    void queryClient.invalidateQueries({ queryKey: ['purchase-order', venueId, order.id] })
    void queryClient.invalidateQueries({ queryKey: ['purchase-orders', venueId] })
    void queryClient.invalidateQueries({ queryKey: ['purchase-order-invoices', venueId, order.id] })
    // La bandeja «Compras desde XML» también dice si cada línea casa. Una lectura suya en camino traería lo de antes del cierre y la
    // dejaría como fresca: se cancela antes de marcarla para releer (Codex r6 #2 y r7).
    const bandeja = { queryKey: ['supplier-invoice-inbox', venueId] }
    void queryClient.cancelQueries(bandeja).then(() => queryClient.invalidateQueries(bandeja))
    onClose()
  }

  // La orden ya no tiene nada que cerrar (otra persona terminó de recibirla, Codex r3 #5): repetir no serviría.
  function sinNadaQueCerrar(response?: Respuesta) {
    toast({ description: mensajeDelServidor(response) ?? t('closeRemaining.error'), variant: 'destructive' })
    void releerLaOrden()
    onClose()
  }

  const alFallar = (error: unknown, antes: NonNullable<typeof cierre>) => {
    // Un intento anterior en duda sigue en duda pase lo que pase con éste: pudo haber entrado.
    if ((error as { code?: string }).code === 'ERR_INTERNET_DISCONNECTED') {
      if (!antes.enDuda) fijarCierre(undefined)
      return setSinRed(!antes.enDuda)
    }
    if (guardadoSinConfirmar(error)) return fijarCierre({ ...antes, enDuda: true })
    const response = (error as { response?: Respuesta }).response
    if (nadaQueCerrar(response)) return sinNadaQueCerrar(response)
    toast({ description: mensajeDelServidor(response) ?? t('closeRemaining.error'), variant: 'destructive' })
    if (cambioLaOrden(response)) {
      // No se cerró: casillas libres, la orden al día, número nuevo (y con él, vista previa nueva).
      fijarCierre(undefined)
      setOperationId(llaveNueva())
      void releerLaOrden()
    } else if (!antes.enDuda) fijarCierre(undefined)
  }

  const confirmar = () => {
    const vistaVista = cierre?.vista ?? vista
    if (!vistaVista) return
    const body = cierre?.body ?? { itemIds: vistaVista.itemIds, version: vistaVista.version, operationId }
    const este = { body, vista: vistaVista, enDuda }
    fijarCierre(este)
    setSinRed(false)
    void candado(() =>
      cerrar.mutateAsync(body).then(
        respuesta => alCerrar(respuesta.data as PurchaseOrder),
        error => alFallar(error, este),
      ),
    )
  }

  const bloqueado = !!cierre || cerrar.isPending
  const marcado = (id: string) => (cierre ? cierre.body.itemIds.includes(id) : !desmarcados.has(id))
  const alternar = (id: string) =>
    setDesmarcados(antes => {
      const nuevo = new Set(antes)
      if (!nuevo.delete(id)) nuevo.add(id)
      return nuevo
    })

  // El importe no se parte entre dos renglones (con «−» al final de uno y la cifra en el otro).
  const conImporte = (texto: string, r: Renglon) => (
    <>
      {texto}
      {veCostos && (
        <>
          {' · '}
          <span className="whitespace-nowrap">−{formatPrice(r.importeAntes - r.importeDespues)}</span>
        </>
      )}
    </>
  )
  const linea = (item: PurchaseOrderItem, r?: Renglon) => {
    const nombre = r?.nombre ?? nombreDelRenglon(item)
    const pedido = r?.pedido ?? Number(item.quantityOrdered)
    const recibido = r?.recibido ?? Number(item.quantityReceived)
    const unidad = r?.unidad ?? (item.presentationName || formatUnitWithQuantity(pedido, item.unit, true))
    const base =
      recibido > 0 ? t('closeRemaining.arrived', { nombre, recibido, pedido, unidad }) : t('closeRemaining.nothingArrived', { nombre })
    return r ? conImporte(`${base} · ${t('closeRemaining.closes', { count: r.cerrado, unidad })}`, r) : base
  }
  const lineaDescartada = (r: Renglon) =>
    conImporte(
      t('closeRemaining.discarded', {
        nombre: r.nombre,
        estado: t(r.receiveStatus === PurchaseOrderItemStatus.DAMAGED ? 'closeRemaining.damaged' : 'closeRemaining.notProcessed'),
      }),
      r,
    )

  // Con el cierre en camino o en duda no se sale: el número y el cuerpo para repetirlo viven en esta ventana (Codex r3 #4).
  const salir = () => {
    if (!bloqueado) onClose()
  }

  return (
    <Dialog open onOpenChange={abierta => !abierta && salir()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('closeRemaining.title')}</DialogTitle>
          <DialogDescription>{t('closeRemaining.description')}</DialogDescription>
        </DialogHeader>
        {(enDuda || sinRed) && (
          <p role="alert" className="text-sm text-destructive">
            {t(enDuda ? 'closeRemaining.unconfirmed' : 'closeRemaining.offline')}
          </p>
        )}
        <div className="max-h-80 space-y-1 overflow-y-auto">
          {/* Un pendiente de la ficha que el SERVIDOR ya tiene como descartado sale abajo, fijo (Codex r4 #1). */}
          {pendientes
            .filter(item => !descartados.some(r => r.id === item.id))
            .map(item => (
              <label key={item.id} className="flex cursor-pointer items-start gap-3 rounded-md p-2 hover:bg-muted/50">
                <Checkbox
                  className="mt-0.5"
                  aria-label={nombreDelRenglon(item)}
                  checked={marcado(item.id)}
                  disabled={bloqueado}
                  onCheckedChange={() => alternar(item.id)}
                />
                <span className="text-sm">{linea(item, marcado(item.id) ? vista?.renglones.find(r => r.id === item.id) : undefined)}</span>
              </label>
            ))}
          {descartados.map(r => (
            <p key={r.id} className="py-2 pl-9 pr-2 text-sm">
              {lineaDescartada(r)}
            </p>
          ))}
        </div>
        {descartados.length > 0 && <p className="text-xs text-muted-foreground">{t('closeRemaining.discardedNote')}</p>}
        <div className="min-h-6 text-sm font-medium">
          {calculando ? (
            <span className="text-muted-foreground">{t('closeRemaining.calculating')}</span>
          ) : vista ? (
            veCostos && t('closeRemaining.total', { antes: formatPrice(vista.totalAntes), despues: formatPrice(vista.totalDespues) })
          ) : previa.isError && elegidos ? (
            <span role="alert" className="flex flex-wrap items-center gap-2 text-destructive">
              {mensajeDelServidor((previa.error as { response?: Respuesta }).response) ?? t('closeRemaining.previewError')}
              <Button type="button" variant="link" size="sm" className="h-auto p-0" onClick={() => void previa.refetch()}>
                {t('closeRemaining.retry')}
              </Button>
            </span>
          ) : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={salir} disabled={bloqueado}>
            {t('common:cancel')}
          </Button>
          <Button
            data-tour="po-close-remaining-confirm"
            onClick={confirmar}
            disabled={cerrar.isPending || !vista || (!cierre && !elegidos)}
          >
            {cerrar.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {t(enDuda ? 'closeRemaining.retry' : 'closeRemaining.confirm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
