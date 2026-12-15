import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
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

// Mismo criterio que el SERVIDOR (cerrarLoQueFalta.ts): si no coinciden, la vista previa da 409. Lo pendiente se elige; lo ya
// descartado («Dañado», «No se tramitará») se cierra siempre (Codex r3 #2): así la cabecera dice lo mismo que la ficha.
const esDescartado = (i: PurchaseOrderItem) =>
  (i.receiveStatus === PurchaseOrderItemStatus.DAMAGED || i.receiveStatus === PurchaseOrderItemStatus.NOT_PROCESSED) &&
  Number(i.quantityOrdered) > Number(i.quantityReceived)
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
  const { toast } = useToast()
  const { formatUnitWithQuantity } = useUnitTranslation()
  const queryClient = useQueryClient()
  const candado = useCandado()
  const releerLaOrden = () => queryClient.invalidateQueries({ queryKey: ['purchase-order', venueId, order.id] })

  const pendientes = useMemo(() => order.items.filter(esPendiente), [order.items])
  const descartados = useMemo(() => order.items.filter(esDescartado), [order.items])
  // Se guarda lo DESMARCADO: un renglón que deja de poderse cerrar (la orden se releyó) sale solo de lo elegido.
  const [desmarcados, setDesmarcados] = useState<Set<string>>(() => new Set())
  const elegidos = pendientes
    .filter(i => !desmarcados.has(i.id))
    .map(i => i.id)
    .sort()
    .join(',')
  const elegidosQuietos = useDebounce(elegidos, 300)
  const [operationId, setOperationId] = useState(llaveNueva)
  // Respuesta perdida: el cuerpo exacto que se mandó y la vista previa que se vio, congelados hasta saber qué pasó.
  const [enDuda, setEnDuda] = useState<{ body: CerrarLoQueFaltaBody; vista: VistaPreviaDelCierre }>()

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
        if (nadaQueCerrar(response)) sinNadaQueCerrar(response)
        else if (cambioLaOrden(response)) void releerLaOrden()
        throw error
      }
    },
    enabled: !!elegidosQuietos && !enDuda,
    networkMode: 'always',
    retry: false,
    refetchOnWindowFocus: false,
    gcTime: 0,
  })
  const calculando = !enDuda && !!elegidos && (elegidos !== elegidosQuietos || previa.isFetching)
  const vista = enDuda?.vista ?? (calculando || !elegidos ? undefined : previa.data)

  const cerrar = useMutation({
    networkMode: 'always',
    retry: false,
    mutationFn: (body: CerrarLoQueFaltaBody) => purchaseOrderService.closeRemaining(venueId, order.id, body),
  })

  const alCerrar = (cerrada: PurchaseOrder) => {
    toast({ description: t('closeRemaining.done', { total: formatPrice(cerrada.total) }) })
    void queryClient.invalidateQueries({ queryKey: ['purchase-order', venueId, order.id] })
    void queryClient.invalidateQueries({ queryKey: ['purchase-orders', venueId] })
    void queryClient.invalidateQueries({ queryKey: ['purchase-order-invoices', venueId, order.id] })
    onClose()
  }

  // La orden ya no tiene nada que cerrar (otra persona terminó de recibirla, Codex r3 #5): repetir no serviría.
  function sinNadaQueCerrar(response?: Respuesta) {
    toast({ description: mensajeDelServidor(response) ?? t('closeRemaining.error'), variant: 'destructive' })
    void releerLaOrden()
    onClose()
  }

  const alFallar = (error: unknown, body: CerrarLoQueFaltaBody, vistaVista: VistaPreviaDelCierre) => {
    if (guardadoSinConfirmar(error)) return setEnDuda({ body, vista: vistaVista })
    const response = (error as { response?: Respuesta }).response
    if (nadaQueCerrar(response)) return sinNadaQueCerrar(response)
    toast({ description: mensajeDelServidor(response) ?? t('closeRemaining.error'), variant: 'destructive' })
    if (cambioLaOrden(response)) {
      // No se cerró: casillas libres, la orden al día, número nuevo (y con él, vista previa nueva).
      setEnDuda(undefined)
      setOperationId(llaveNueva())
      void releerLaOrden()
    }
  }

  const confirmar = () => {
    const vistaVista = enDuda?.vista ?? vista
    if (!vistaVista) return
    const body = enDuda?.body ?? { itemIds: vistaVista.itemIds, version: vistaVista.version, operationId }
    void candado(() =>
      cerrar.mutateAsync(body).then(
        respuesta => alCerrar(respuesta.data as PurchaseOrder),
        error => alFallar(error, body, vistaVista),
      ),
    )
  }

  const bloqueado = !!enDuda || cerrar.isPending
  const marcado = (id: string) => (enDuda ? enDuda.body.itemIds.includes(id) : !desmarcados.has(id))
  const alternar = (id: string) =>
    setDesmarcados(antes => {
      const nuevo = new Set(antes)
      if (!nuevo.delete(id)) nuevo.add(id)
      return nuevo
    })

  const linea = (item: PurchaseOrderItem, r?: Renglon) => {
    const nombre = r?.nombre ?? nombreDelRenglon(item)
    const pedido = r?.pedido ?? Number(item.quantityOrdered)
    const recibido = r?.recibido ?? Number(item.quantityReceived)
    const unidad = r?.unidad ?? (item.presentationName || formatUnitWithQuantity(pedido, item.unit, true))
    const partes = [
      esDescartado(item)
        ? t('closeRemaining.discarded', {
            nombre,
            estado: t(item.receiveStatus === PurchaseOrderItemStatus.DAMAGED ? 'closeRemaining.damaged' : 'closeRemaining.notProcessed'),
          })
        : recibido > 0
          ? t('closeRemaining.arrived', { nombre, recibido, pedido, unidad })
          : t('closeRemaining.nothingArrived', { nombre }),
    ]
    if (r) {
      if (r.tipo === 'pendiente') partes.push(t('closeRemaining.closes', { count: r.cerrado, unidad }))
      partes.push(`−${formatPrice(r.importeAntes - r.importeDespues)}`)
    }
    return partes.join(' · ')
  }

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
        {enDuda && (
          <p role="alert" className="text-sm text-destructive">
            {t('closeRemaining.unconfirmed')}
          </p>
        )}
        <div className="max-h-80 space-y-1 overflow-y-auto">
          {pendientes.map(item => (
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
          {descartados.map(item => (
            <p key={item.id} className="py-2 pl-9 pr-2 text-sm">
              {linea(
                item,
                vista?.renglones.find(r => r.id === item.id),
              )}
            </p>
          ))}
        </div>
        {descartados.length > 0 && <p className="text-xs text-muted-foreground">{t('closeRemaining.discardedNote')}</p>}
        <div className="min-h-6 text-sm font-medium">
          {calculando ? (
            <span className="text-muted-foreground">{t('closeRemaining.calculating')}</span>
          ) : vista ? (
            t('closeRemaining.total', { antes: formatPrice(vista.totalAntes), despues: formatPrice(vista.totalDespues) })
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
            disabled={cerrar.isPending || !vista || (!enDuda && !elegidos)}
          >
            {cerrar.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {t(enDuda ? 'closeRemaining.retry' : 'closeRemaining.confirm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
