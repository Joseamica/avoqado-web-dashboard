import { useMemo, useState, useEffect, useReducer, useRef } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'

import { InvoiceSection } from './components/InvoiceSection'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useBreadcrumb } from '@/context/BreadcrumbContext'
import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { detalleNoCargo } from '@/lib/falloDeCarga'
import {
  purchaseOrderService,
  formatPrice,
  PurchaseOrderItemStatus,
  PurchaseOrderStatus,
  nombreDelRenglon,
} from '@/services/purchaseOrder.service'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { ArrowLeft, Package, Edit, Loader2, MoreHorizontal } from 'lucide-react'
import { POActions } from './components/POActions'
import { CampoNumero } from './components/CampoNumero'
import { getStatusBadgeColor, guardadoSinConfirmar, ordenCambioMientrasLaEditabas } from '@/services/purchaseOrder.service'
import { useToast } from '@/hooks/use-toast'
import { useUnitTranslation } from '@/hooks/use-unit-translation'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { llaveNueva, useCandado } from '@/lib/llaveDeEnvio'
import { cn } from '@/lib/utils'
import { tarifasEditables, tasaDeCuatroDecimales, totalesDeLaOrden } from './impuestoDeLaOrden'
import {
  anotarEnvio,
  cantidadQueLlego,
  desenlaceDe,
  envioEnDuda,
  faltaPorRecibir,
  llaveDeLaOrden,
  soltarEnvio,
  subtotalesPartidos,
  type Desenlace,
  type Envio,
} from './recepcionDelPanel'

type EstadoLocal = 'damaged' | 'not_processed' | null
const estadoGuardado = (receiveStatus: PurchaseOrderItemStatus): EstadoLocal =>
  receiveStatus === PurchaseOrderItemStatus.DAMAGED
    ? 'damaged'
    : receiveStatus === PurchaseOrderItemStatus.NOT_PROCESSED
      ? 'not_processed'
      : null
/** Suma en milésimas exactas: 0.6 + 1.1 da 1.7, no 1.7000000000000002. */
const sumar = (a: number, b: number) => (Math.round(a * 1000) + Math.round(b * 1000)) / 1000
// Lo más que se espera a la orden recargada antes de avisar; si no llega, el aviso dice «recarga la página».
const TOPE_DE_RECARGA_MS = 10_000

const formatDateMx = (value?: string | Date | null) => {
  if (!value) return '-'
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return '-'
  const day = new Intl.DateTimeFormat('es-MX', { day: '2-digit' }).format(date)
  const month = new Intl.DateTimeFormat('es-MX', { month: '2-digit' }).format(date)
  const year = new Intl.DateTimeFormat('es-MX', { year: 'numeric' }).format(date)
  return `${day}/${month}/${year}`
}

export default function PurchaseOrderDetailPage() {
  const { t } = useTranslation(['purchaseOrders', 'common'])
  const { formatUnitWithQuantity } = useUnitTranslation()
  const { poId } = useParams<{ poId: string }>()
  const { setCustomSegment, clearCustomSegment } = useBreadcrumb()
  const navigate = useNavigate()
  const { venue, fullBasePath } = useCurrentVenue()
  const queryClient = useQueryClient()
  const { toast } = useToast()

  const [editFeesOpen, setEditFeesOpen] = useState(false)
  // D51 (Codex r1 #2): la versión con que se abrió el diálogo de tarifas, no la de una recarga mientras estaba abierto.
  const versionDeTarifas = useRef<string | undefined>(undefined)
  const [editingFees, setEditingFees] = useState({ taxRate: 0, commissionRate: 0 })
  // Al pasar a otra orden sin salir de la pantalla, el diálogo se cierra: sus tasas y su versión eran de la anterior (D51, Codex r2 #5).
  useEffect(() => setEditFeesOpen(false), [poId])
  // La orden que está en pantalla AHORA: la respuesta de un guardado de otra orden no cierra este diálogo (D51, Codex r3 #4). Al salir
  // del detalle queda vacía: la respuesta que llega después avisa con su folio (D51 r4 #6).
  const ordenEnPantalla = useRef<string | undefined>(poId)
  ordenEnPantalla.current = poId
  useEffect(() => {
    ordenEnPantalla.current = poId
    return () => {
      ordenEnPantalla.current = undefined
    }
  }, [poId])

  // hz:a66e7173:D14 (founder 4-dic «A») · Lo que el usuario capturó y todavía no se guarda: CUÁNTOS LLEGARON AHORA de cada
  // renglón (nunca el total), y los cambios de estado (Dañado / No se tramitará). Sólo el usuario los borra («Deshacer», «Recibir
  // ninguno») o un guardado confirmado: una recarga de la orden no los toca (Codex r3 #5).
  const [porGuardar, setPorGuardar] = useState<Record<string, number>>({})
  const [cambiosDeEstado, setCambiosDeEstado] = useState<Record<string, EstadoLocal>>({})
  const deshacer = (itemId: string) =>
    setPorGuardar(prev => {
      const resto = { ...prev }
      delete resto[itemId]
      return resto
    })

  // Dialog state for receiving individual items
  const [receiveItemDialog, setReceiveItemDialog] = useState<{
    open: boolean
    item: any | null
    texto: string
    maximo: number
    /** Ya salió del campo: desde ahí se marca en rojo lo que no se puede leer. */
    salio?: boolean
  }>({ open: false, item: null, texto: '', maximo: 0 })

  // El envío en duda vive fuera del componente (sobrevive a salir y volver a la orden); esto sólo repinta cuando cambia.
  const [, repintar] = useReducer((n: number) => n + 1, 0)
  const orden = venue?.id && poId ? llaveDeLaOrden(venue.id, poId) : null
  // El envío se anota ANTES de mandarlo; mientras viaja por primera vez todavía no hay duda (QA con red lenta, 4-dic).
  const [enviandoNuevo, setEnviandoNuevo] = useState(false)
  const duda = orden && !enviandoNuevo ? envioEnDuda(orden) : undefined
  const candado = useCandado()

  // Fetch purchase order
  const purchaseOrderQuery = useQuery({
    queryKey: ['purchase-order', venue?.id, poId],
    // Una respuesta que no es ESTA orden (un portal con 200) cuenta como fallo y no reemplaza la orden en pantalla (Codex r5 #5).
    queryFn: async () => {
      const respuesta = await purchaseOrderService.getPurchaseOrder(venue!.id, poId!)
      if (respuesta?.data?.id !== poId) throw new Error('La respuesta no es la orden')
      return respuesta
    },
    enabled: !!venue && !!poId,
  })
  const { data: response, isLoading } = purchaseOrderQuery

  const purchaseOrder = response?.data

  // Lo que se pinta: lo guardado + lo que llegó ahora y falta guardar. Con un envío en duda sólo lo guardado (Codex r4 #6): si el
  // envío sí entró, la orden recargada ya lo trae y sumarlo otra vez pintaría el doble.
  const pendientes = useMemo<Record<string, number>>(
    () => (duda ? Object.fromEntries(duda.items.map(i => [i.itemId, i.receivedQuantity])) : porGuardar),
    [duda, porGuardar],
  )
  const localQuantities = useMemo<Record<string, number>>(
    () =>
      Object.fromEntries(
        (purchaseOrder?.items ?? []).map(item => [
          item.id,
          sumar(Number(item.quantityReceived || 0), duda ? 0 : (pendientes[item.id] ?? 0)),
        ]),
      ),
    [purchaseOrder?.items, pendientes, duda],
  )
  const localItemStatuses = useMemo<Record<string, EstadoLocal>>(
    () =>
      Object.fromEntries(
        (purchaseOrder?.items ?? []).map(item => [
          item.id,
          !duda && item.id in cambiosDeEstado ? cambiosDeEstado[item.id] : estadoGuardado(item.receiveStatus),
        ]),
      ),
    [purchaseOrder?.items, cambiosDeEstado, duda],
  )
  const estadosPorGuardar = (purchaseOrder?.items ?? []).flatMap(item => {
    const nuevo = localItemStatuses[item.id]
    if (nuevo === estadoGuardado(item.receiveStatus) || nuevo === null) return []
    const receiveStatus = nuevo === 'damaged' ? PurchaseOrderItemStatus.DAMAGED : PurchaseOrderItemStatus.NOT_PROCESSED
    return [{ itemId: item.id, nombre: nombreDelRenglon(item), cuerpo: { receiveStatus, quantityReceived: 0 } }]
  })
  const hasUnsavedChanges = !duda && (Object.keys(porGuardar).length > 0 || estadosPorGuardar.length > 0)

  // Sin esto la miga de pan pinta el cuid crudo del pedido
  // ("Ordenes de compra > Cmtbubvds0001q00rjczxm7wv"), porque el segmento es un id y
  // el fallback solo sabe humanizar el slug de la URL. Mismo patron que ya usan
  // Pagos, Turnos, Equipo y Productos.
  useEffect(() => {
    if (purchaseOrder?.orderNumber && poId) setCustomSegment(poId, purchaseOrder.orderNumber)
    return () => {
      if (poId) clearCustomSegment(poId)
    }
  }, [purchaseOrder?.orderNumber, poId, setCustomSegment, clearCustomSegment])

  // Split items for display: show partial receives as two separate rows
  const displayItems = useMemo(() => {
    if (!purchaseOrder?.items) return []

    const items: Array<any & { isSplitRemaining?: boolean; originalItemId?: string }> = []

    purchaseOrder.items.forEach(item => {
      const localReceivedQty = localQuantities[item.id] ?? Number(item.quantityReceived || 0)
      const quantityOrdered = Number(item.quantityOrdered)

      // Item is partially received (0 < received < ordered)
      if (localReceivedQty > 0 && localReceivedQty < quantityOrdered) {
        // Cada fila lleva SU subtotal, no el del renglón entero (hz:ca369b5a:D2).
        const subtotal = subtotalesPartidos(Number(item.total), Number(item.unitPrice), localReceivedQty)
        // First row: Received portion
        items.push({
          ...item,
          id: `${item.id}-received`,
          quantityOrdered: localReceivedQty,
          total: subtotal.recibido,
          isSplitRemaining: false,
          originalItemId: item.id,
        })

        // Second row: Remaining portion (editable)
        items.push({
          ...item,
          id: `${item.id}-remaining`,
          quantityOrdered: faltaPorRecibir(quantityOrdered, localReceivedQty),
          total: subtotal.falta,
          isSplitRemaining: true,
          originalItemId: item.id,
        })
      } else {
        // Not split: show as single row
        items.push(item)
      }
    })

    return items
  }, [purchaseOrder?.items, localQuantities])

  // Mutation to update fees
  const updateFeesMutation = useMutation({
    // D51: con la versión con que se abrió la orden; si cambió mientras tanto, el SERVIDOR no guarda encima.
    mutationFn: ({ orden, folio: _folio, ...fees }: { orden: string; folio?: string; taxRate?: number; commissionRate?: number }) =>
      purchaseOrderService.updatePurchaseOrderFees(venue!.id, orden, { ...fees, version: versionDeTarifas.current }),
    // Si ya no estás en esa orden (pasaste a otra o saliste del detalle), el aviso sale igual con el folio de la orden y no toca lo
    // que está en pantalla: antes se perdía, o salía en otra orden sin decir de cuál era (D51 r4 #6).
    onSuccess: (_respuesta, { orden, folio }) => {
      queryClient.invalidateQueries({ queryKey: ['purchase-order', venue?.id, orden] })
      queryClient.invalidateQueries({ queryKey: ['purchase-orders', venue?.id] })
      if (orden !== ordenEnPantalla.current) {
        toast({ title: folio, description: t('actions.updateFeesSuccess') })
        return
      }
      toast({ description: t('actions.updateFeesSuccess') })
      setEditFeesOpen(false)
    },
    onError: (error: any, { orden, folio }) => {
      const conRespuestaIncierta = ordenCambioMientrasLaEditabas(error) || guardadoSinConfirmar(error)
      if (conRespuestaIncierta) queryClient.invalidateQueries({ queryKey: ['purchase-order', venue?.id, orden] })
      const enPantalla = orden === ordenEnPantalla.current
      const avisar = (aviso: { description: string; variant: 'destructive' }) => toast(enPantalla ? aviso : { title: folio, ...aviso })
      if (ordenCambioMientrasLaEditabas(error)) {
        if (enPantalla) setEditFeesOpen(false)
        avisar({ description: t('messages.changedWhileEditing'), variant: 'destructive' })
        return
      }
      if (guardadoSinConfirmar(error)) {
        if (enPantalla) setEditFeesOpen(false)
        avisar({ description: t('messages.unconfirmedSave'), variant: 'destructive' })
        return
      }
      avisar({ description: error.response?.data?.message || t('actions.updateFeesError'), variant: 'destructive' })
    },
  })

  // «Recibir»: pregunta cuántos llegaron AHORA; a lo más lo que falta (lo guardado + lo ya capturado). El tope lo vuelve a
  // imponer el SERVIDOR con lo que hay en ese momento.
  const openReceiveDialog = (item: any) => {
    const itemId = item.originalItemId || item.id
    const guardado = purchaseOrder?.items.find(i => i.id === itemId)
    if (!guardado) return
    const maximo = faltaPorRecibir(Number(guardado.quantityOrdered), localQuantities[itemId] ?? Number(guardado.quantityReceived || 0))
    setReceiveItemDialog({ open: true, item: { ...guardado, quantityOrdered: maximo }, texto: String(maximo), maximo })
  }

  const handleSaveReceiveDialog = () => {
    if (!receiveItemDialog.item) return
    const cuantos = cantidadQueLlego(receiveItemDialog.texto)
    // Cero, negativo o más de 3 decimales no es una cantidad que llegó (Codex r2 #1 y r3 #2).
    if (cuantos === null) {
      toast({ variant: 'destructive', description: t('actions.receiveInvalidQuantity') })
      return
    }
    if (cuantos > receiveItemDialog.maximo) {
      toast({ variant: 'destructive', description: t('actions.cannotExceedOrdered') })
      return
    }
    const itemId = receiveItemDialog.item.id
    setPorGuardar(prev => ({ ...prev, [itemId]: sumar(prev[itemId] ?? 0, cuantos) }))
    setReceiveItemDialog({ open: false, item: null, texto: '', maximo: 0 })
  }

  // «Recibir todo»: lo que falta de cada renglón sin Dañado / No se tramitará guardado; descarta los estados sin guardar.
  const handleReceiveAll = () => {
    if (!purchaseOrder?.items) return
    const todo: Record<string, number> = {}
    purchaseOrder.items.forEach(item => {
      if (estadoGuardado(item.receiveStatus)) return
      const falta = faltaPorRecibir(Number(item.quantityOrdered), Number(item.quantityReceived || 0))
      if (falta > 0) todo[item.id] = falta
    })
    setPorGuardar(todo)
    setCambiosDeEstado({})
  }

  // «Recibir ninguno»: descarta lo capturado sin guardar.
  const handleReceiveNone = () => {
    setPorGuardar({})
    setCambiosDeEstado({})
  }

  // «Guardar» (y «Repetir» tras una duda). hz:a66e7173:D14 · Lo que llegó viaja en UN envío con su número, que se anota ANTES de
  // mandarlo: si la respuesta se pierde, el mismo envío con el mismo número es lo único que se puede volver a mandar, y el SERVIDOR
  // contesta «ya entró» sin sumar otra vez. Dañado / No se tramitará siguen por el PUT de hoy, un renglón por petición.
  const saveMutation = useMutation({
    mutationFn: async () => {
      const previo = envioEnDuda(orden!)
      let envio: Envio | undefined = previo
      if (!envio) {
        const items = Object.entries(porGuardar).map(([itemId, receivedQuantity]) => ({ itemId, receivedQuantity }))
        if (items.length) {
          envio = { llave: llaveNueva(), items }
          anotarEnvio(orden!, envio)
          setEnviandoNuevo(true)
        }
      }
      const pedidos = previo ? [] : estadosPorGuardar
      // Primero lo que llegó y después Dañado / No se tramitará: el PUT recalcula el estado de la orden al final con todos los
      // renglones, y un «Dañado» guardado antes podía cerrar la orden y hacer rechazar el envío (Codex r4 #1 y #3: ya no hay un
      // recálculo aparte desde el panel; cada petición deja la orden calculada dentro de su transacción).
      const [resultadoEnvio] = await Promise.allSettled([
        envio ? purchaseOrderService.recibirEnvio(venue!.id, poId!, envio.items, envio.llave) : Promise.resolve(null),
      ])
      let desenlace: Desenlace | null = null
      if (envio) {
        desenlace = desenlaceDe(
          resultadoEnvio.status === 'fulfilled' ? { ok: true, data: resultadoEnvio.value } : { ok: false, error: resultadoEnvio.reason },
          !!previo,
        )
        if (desenlace !== 'DUDA') soltarEnvio(orden!)
        setEnviandoNuevo(false)
      }
      // Dañado / No se tramitará sólo salen si lo que llegó entró (o no había nada que mandar): con el envío en duda o rechazado se
      // quedan capturados para el siguiente «Guardar», y no reabren una orden que alguien canceló (Codex r5 #4 y #6).
      const estados = !envio || desenlace === 'GUARDADO' ? pedidos : []
      const resultados = await Promise.allSettled(
        estados.map(c => purchaseOrderService.updatePurchaseOrderItemStatus(venue!.id, poId!, c.itemId, c.cuerpo)),
      )
      // En duda, la recarga no se espera (Codex r4 #5): sin red quedaría en pausa y «Repetir» seguiría apagado. Si no, se espera
      // con tope y «ya se recargó» sólo si llegó ESTA orden (un portal que contesta 200 con otra cosa no cuenta).
      let recargo = false
      if (desenlace === 'DUDA') {
        void purchaseOrderQuery.refetch()
      } else {
        const recarga = await Promise.race([
          purchaseOrderQuery.refetch(),
          new Promise<null>(fin => setTimeout(() => fin(null), TOPE_DE_RECARGA_MS)),
        ])
        recargo = recarga?.status === 'success' && recarga.data?.data?.id === poId
      }
      return {
        envio,
        desenlace,
        errorDelEnvio: resultadoEnvio.status === 'rejected' ? resultadoEnvio.reason : null,
        porRenglon: estados.map((c, i) => ({ ...c, resultado: resultados[i] })),
        recargo,
      }
    },
    onSuccess: ({ envio, desenlace, errorDelEnvio, porRenglon, recargo }) => {
      repintar()
      if (envio && desenlace === 'GUARDADO') {
        setPorGuardar(prev => {
          const resto = { ...prev }
          envio.items.forEach(i => delete resto[i.itemId])
          return resto
        })
      }
      const guardados = porRenglon.filter(r => r.resultado.status === 'fulfilled')
      if (guardados.length) {
        setCambiosDeEstado(prev => {
          const resto = { ...prev }
          guardados.forEach(r => delete resto[r.itemId])
          return resto
        })
      }
      const lineaDeRenglon = (nombre: string, error: any) =>
        !error?.response
          ? t('actions.receiveUnknownItem', { item: nombre })
          : t('actions.receiveFailedItem', { item: nombre, reason: error.response.data?.message || t('actions.receiveError') })
      const fallas = [
        ...(desenlace === 'RECHAZADO' ? [errorDelEnvio?.response?.data?.message || t('actions.receiveError')] : []),
        ...porRenglon.flatMap(r => (r.resultado.status === 'rejected' ? [lineaDeRenglon(r.nombre, r.resultado.reason)] : [])),
      ]
      const recarga = t(recargo ? 'actions.receiveReloaded' : 'actions.receiveReloadFailed')
      if (fallas.length) {
        toast({
          variant: 'destructive',
          title: t('actions.receiveError'),
          description: [
            ...(guardados.length ? [t('actions.receiveSavedItems', { items: guardados.map(r => r.nombre).join(', ') })] : []),
            ...fallas,
            recarga,
          ].join('\n'),
        })
        return
      }
      // En duda no hay aviso que se vaya solo: lo dice el recuadro con «Repetir», que se queda.
      if (desenlace === 'DUDA') return
      toast(recargo ? { description: t('actions.receiveSuccess') } : { description: [t('actions.receiveSuccess'), recarga].join('\n') })
    },
    onSettled: () => {
      setEnviandoNuevo(false)
      queryClient.invalidateQueries({ queryKey: ['purchase-orders', venue?.id] })
      queryClient.invalidateQueries({ queryKey: ['inventory-summary', venue?.id] })
    },
  })
  const guardar = () => {
    if (!orden) return
    void candado(() => saveMutation.mutateAsync())
  }
  const bloqueada = saveMutation.isPending || !!duda

  // Status badge
  const statusBadge = useMemo(() => {
    if (!purchaseOrder) return null
    const { variant, className } = getStatusBadgeColor(purchaseOrder.status)
    return (
      <Badge variant={variant} className={className}>
        {t(`statuses.${purchaseOrder.status}`)}
      </Badge>
    )
  }, [purchaseOrder, t])

  // Open edit fees dialog
  // D51 (Codex r3 #3): mientras la orden se vuelve a pedir (tras conciliar una factura, por ejemplo) no se abre: con la versión de
  // antes, «Guardar» daba un «La orden cambió mientras la editabas» falso.
  // Y si la recarga FALLÓ, la orden en pantalla puede estar vieja: «Editar» y «Editar tarifas» siguen apagados hasta que «Reintentar»
  // la lea bien (D51 r4 #5: con la versión de antes, «Guardar» daba «La orden cambió mientras la editabas»).
  const recargando = purchaseOrderQuery.isFetching || purchaseOrderQuery.isRefetchError
  const openEditFees = () => {
    if (purchaseOrder && !recargando) {
      setEditingFees({
        // En % y sin el ruido del flotante (0.0825 × 100 daba 8.250000000000002).
        taxRate: Math.round(purchaseOrder.taxRate * 1e6) / 1e4,
        commissionRate: Math.round(purchaseOrder.commissionRate * 1e6) / 1e4,
      })
      versionDeTarifas.current = purchaseOrder.updatedAt
      setEditFeesOpen(true)
    }
  }

  // Save fees. D43: lo que no se puede leer llega como NaN y no se guarda (antes «12,5» se guardaba como 12 y «1,5» como 1).
  const tarifasValidas = [editingFees.taxRate, editingFees.commissionRate].every(n => Number.isFinite(n) && n >= 0 && n <= 100)
  const handleSaveFees = () => {
    if (!tarifasValidas || !poId) return
    updateFeesMutation.mutate({
      orden: poId,
      folio: purchaseOrder?.orderNumber,
      // Con 4 decimales, como la guarda el SERVIDOR (Codex r2 #4: 16.65 / 100 = 0.16649999999999998 daba un centavo menos).
      taxRate: tasaDeCuatroDecimales(editingFees.taxRate / 100),
      commissionRate: tasaDeCuatroDecimales(editingFees.commissionRate / 100),
    })
  }

  if (isLoading) {
    return (
      <div className="p-6 space-y-6">
        <div className="h-8 w-64 bg-muted animate-pulse rounded" />
        <div className="h-96 bg-muted animate-pulse rounded" />
      </div>
    )
  }

  if (detalleNoCargo(purchaseOrderQuery)) {
    return (
      <div className="p-6">
        <AvisoDeCarga query={purchaseOrderQuery} hayDatos={false} />
      </div>
    )
  }

  if (!purchaseOrder) {
    return (
      <div className="p-6">
        <div className="text-center py-12">
          <Package className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
          <p className="text-muted-foreground">{t('common:notFound')}</p>
          <Button variant="outline" onClick={() => navigate(`${fullBasePath}/inventory/purchase-orders`)} className="mt-4">
            {t('common:goBack')}
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="p-6 space-y-8">
      <AvisoDeCarga query={purchaseOrderQuery} hayDatos />
      {/* Header & Actions */}
      <div className="flex flex-col gap-6">
        {/* En pantalla angosta los botones bajan a su propio renglón en vez de salirse por la derecha (hz:b269897f:D2). */}
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-4">
            <Button variant="ghost" size="icon" onClick={() => navigate(`${fullBasePath}/inventory/purchase-orders`)} className="mt-1">
              <ArrowLeft className="h-5 w-5" />
            </Button>
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-3xl font-bold tracking-tight">{purchaseOrder.orderNumber}</h1>
              {statusBadge}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <POActions
              purchaseOrder={purchaseOrder}
              hasUnsavedChanges={hasUnsavedChanges}
              onSave={guardar}
              isSaving={saveMutation.isPending}
              bloqueada={!!duda}
              recargando={recargando}
            />
          </div>
        </div>
      </div>

      {/* Order Information Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-8 py-6 border-y">
        {/* Left Column: Supplier & Account */}
        <div className="space-y-4">
          <h3 className="font-semibold text-sm text-muted-foreground uppercase tracking-wider">{t('details.supplier')}</h3>
          <div className="space-y-1">
            <p className="font-medium text-lg">{purchaseOrder.supplier.name}</p>
            {purchaseOrder.supplier.contactName && <p className="text-sm text-muted-foreground">{purchaseOrder.supplier.contactName}</p>}
            {purchaseOrder.supplier.email && <p className="text-sm text-muted-foreground">{purchaseOrder.supplier.email}</p>}
            {purchaseOrder.supplier.phone && <p className="text-sm text-muted-foreground">{purchaseOrder.supplier.phone}</p>}
          </div>
        </div>

        {/* Right Column: Order Details */}
        <div className="space-y-4">
          <h3 className="font-semibold text-sm text-muted-foreground uppercase tracking-wider">{t('details.orderInfo')}</h3>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <span className="text-sm text-muted-foreground block mb-1">{t('details.orderDate')}</span>
              <span className="font-medium">{formatDateMx(purchaseOrder.orderDate)}</span>
            </div>
            {purchaseOrder.expectedDeliveryDate && (
              <div>
                <span className="text-sm text-muted-foreground block mb-1">{t('details.expectedDelivery')}</span>
                <span className="font-medium">{formatDateMx(purchaseOrder.expectedDeliveryDate)}</span>
              </div>
            )}
            <div>
              <span className="text-sm text-muted-foreground block mb-1">{t('details.createdBy')}</span>
              <span className="font-medium">{purchaseOrder.createdBy?.name || purchaseOrder.createdBy?.email || 'N/A'}</span>
            </div>
            <div>
              <span className="text-sm text-muted-foreground block mb-1">{t('details.createdAt')}</span>
              <span className="font-medium">{formatDateMx(purchaseOrder.createdAt)}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Items Section */}
      <div className="space-y-6">
        {duda && (
          <Alert variant="destructive">
            <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
              <span>{t('actions.receiveUnknownBanner')}</span>
              <Button size="sm" onClick={guardar} disabled={saveMutation.isPending}>
                {saveMutation.isPending && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
                {t('actions.receiveRepeat')}
              </Button>
            </AlertDescription>
          </Alert>
        )}
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-semibold">{t('details.items')}</h3>
          {purchaseOrder.status !== 'RECEIVED' && (
            <div className="flex items-center gap-2">
              <Button variant="ghost" size="sm" onClick={handleReceiveAll} disabled={bloqueada}>
                {t('actions.receiveAll')}
              </Button>
              <Button variant="ghost" size="sm" onClick={handleReceiveNone} disabled={bloqueada}>
                {t('actions.receiveNone')}
              </Button>
            </div>
          )}
        </div>

        <Card className="overflow-hidden border-none shadow-sm bg-muted/30">
          <CardContent className="p-0">
            {/* Mientras se guarda, o con un envío en duda, no se edita esta orden: lo único que se puede hacer es «Repetir» el
                mismo envío. Un fieldset deshabilitado apaga todos sus botones. */}
            <fieldset disabled={bloqueada} className="m-0 min-w-0 border-0 p-0">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent border-border/50">
                    <TableHead className="pl-8 py-5">{t('details.item')}</TableHead>
                    <TableHead className="text-right py-5">{t('details.quantity')}</TableHead>
                    <TableHead className="text-right py-5">{t('details.unitPrice')}</TableHead>
                    <TableHead className="text-right py-5">{t('details.subtotal')}</TableHead>
                    <TableHead className="text-right w-[180px] py-5 pr-8">{t('details.status')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {displayItems.map(item => {
                    const itemId = item.originalItemId || item.id
                    const receivedQuantity = localQuantities[itemId] || 0
                    const isReceived = receivedQuantity > 0
                    const localStatus = localItemStatuses[itemId]

                    // Check if there are unsaved local changes (different from backend)
                    const hasLocalChanges = (pendientes[itemId] ?? 0) > 0
                    const hasLocalStatusChanges =
                      localStatus !== null &&
                      (item.receiveStatus === PurchaseOrderItemStatus.DAMAGED
                        ? 'damaged'
                        : item.receiveStatus === PurchaseOrderItemStatus.NOT_PROCESSED
                          ? 'not_processed'
                          : null) !== localStatus

                    // Determine what to show
                    const showDamagedStatus = localStatus === 'damaged'
                    const showNotProcessedStatus = localStatus === 'not_processed'

                    // For split items
                    const isSplitReceived = item.isSplitRemaining === false
                    const isSplitRemaining = item.isSplitRemaining === true

                    return (
                      <TableRow key={item.id} className="hover:bg-background/50 border-border/50">
                        <TableCell className="pl-8 py-6 font-medium">
                          {/* Insumo de cocina o mercancía de reventa: leer `rawMaterial`
                            directo dejaba la pantalla en blanco para las órdenes de
                            tienda de conveniencia. */}
                          {nombreDelRenglon(item)}
                        </TableCell>
                        <TableCell className="text-right py-6">
                          {/* Comprado en presentación: se DEBE leer "50 cajas", no "50 piezas"
                            — quien recibe cuenta cajas, y ver la unidad base lo haría
                            capturar 50 huevos en vez de 50 cajas. */}
                          {item.quantityOrdered} {item.presentationName || formatUnitWithQuantity(item.quantityOrdered, item.unit, true)}
                        </TableCell>
                        <TableCell className="text-right py-6">{formatPrice(item.unitPrice)}</TableCell>
                        <TableCell className="text-right py-6 font-medium">{formatPrice(item.total)}</TableCell>
                        <TableCell className="text-right py-6 pr-8">
                          {/* Split item: received portion - show received with undo option */}
                          {isSplitReceived && hasLocalChanges && purchaseOrder.status !== PurchaseOrderStatus.RECEIVED ? (
                            <div className="flex items-center justify-end gap-3">
                              <span className="text-sm text-green-600 dark:text-green-500">{t('details.received')}</span>
                              <Button variant="link" size="sm" className="h-auto p-0 text-sm underline" onClick={() => deshacer(itemId)}>
                                {t('actions.undo')}
                              </Button>
                            </div>
                          ) : isSplitReceived ? (
                            <span className="text-sm text-green-600 dark:text-green-500">{t('details.received')}</span>
                          ) : /* Split item: remaining portion - show receive button */
                          isSplitRemaining ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="underline"
                              onClick={() => {
                                // Create a temporary item object for the remaining quantity
                                const remainingItem = {
                                  ...item,
                                  quantityOrdered: item.quantityOrdered,
                                  id: item.originalItemId,
                                }
                                openReceiveDialog(remainingItem)
                              }}
                            >
                              {t('actions.receive')}
                            </Button>
                          ) : /* Always show status, even when order is RECEIVED */
                          showDamagedStatus ? (
                            <div className="flex items-center justify-end gap-3">
                              <span
                                className={`text-sm ${hasLocalStatusChanges ? 'text-muted-foreground' : 'text-red-600 dark:text-red-500'}`}
                              >
                                {t('details.damaged')}
                              </span>
                              {/* Only show Undo button if order is not RECEIVED (not finalized) */}
                              {purchaseOrder.status !== PurchaseOrderStatus.RECEIVED && hasLocalStatusChanges && (
                                <Button
                                  variant="link"
                                  size="sm"
                                  className="h-auto p-0 text-sm underline"
                                  onClick={() => {
                                    setCambiosDeEstado(prev => {
                                      const resto = { ...prev }
                                      delete resto[item.id]
                                      return resto
                                    })
                                  }}
                                >
                                  {t('actions.undo')}
                                </Button>
                              )}
                            </div>
                          ) : showNotProcessedStatus ? (
                            <div className="flex items-center justify-end gap-3">
                              <span
                                className={`text-sm ${hasLocalStatusChanges ? 'text-muted-foreground' : 'text-red-600 dark:text-red-500'}`}
                              >
                                {t('details.notProcessed')}
                              </span>
                              {/* Only show Undo button if order is not RECEIVED (not finalized) */}
                              {purchaseOrder.status !== PurchaseOrderStatus.RECEIVED && hasLocalStatusChanges && (
                                <Button
                                  variant="link"
                                  size="sm"
                                  className="h-auto p-0 text-sm underline"
                                  onClick={() => {
                                    setCambiosDeEstado(prev => {
                                      const resto = { ...prev }
                                      delete resto[item.id]
                                      return resto
                                    })
                                  }}
                                >
                                  {t('actions.undo')}
                                </Button>
                              )}
                            </div>
                          ) : isReceived && hasLocalChanges && purchaseOrder.status !== PurchaseOrderStatus.RECEIVED ? (
                            <div className="flex items-center justify-end gap-3">
                              <span className="text-sm text-muted-foreground">{t('details.received')}</span>
                              <Button variant="link" size="sm" className="h-auto p-0 text-sm underline" onClick={() => deshacer(item.id)}>
                                {t('actions.undo')}
                              </Button>
                            </div>
                          ) : isReceived ? (
                            <span className="text-sm text-green-600 dark:text-green-500">{t('details.received')}</span>
                          ) : purchaseOrder.status !== 'RECEIVED' ? (
                            <div className="flex items-center justify-end gap-2">
                              <Button variant="ghost" size="sm" className="underline" onClick={() => openReceiveDialog(item)}>
                                {t('actions.receive')}
                              </Button>
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button variant="ghost" size="icon" className="h-8 w-8">
                                    <MoreHorizontal className="h-4 w-4" />
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end">
                                  <DropdownMenuItem onClick={() => setCambiosDeEstado(prev => ({ ...prev, [item.id]: 'damaged' }))}>
                                    {t('actions.markAsDamaged')}
                                  </DropdownMenuItem>
                                  <DropdownMenuItem onClick={() => setCambiosDeEstado(prev => ({ ...prev, [item.id]: 'not_processed' }))}>
                                    {t('actions.markAsNotProcessed')}
                                  </DropdownMenuItem>
                                </DropdownMenuContent>
                              </DropdownMenu>
                            </div>
                          ) : (
                            <span className="text-sm text-muted-foreground">-</span>
                          )}
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
              {/* Un «Dañado» o «No se tramitará» da el renglón por resuelto: la orden se cierra sin esperarlo (hz:a66e7173:D16). */}
              {Object.values(localItemStatuses).some(Boolean) && (
                <p className="px-8 py-4 text-sm text-muted-foreground">{t('details.replacementHint')}</p>
              )}
            </fieldset>
          </CardContent>
        </Card>

        {/* Totals & Notes */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-8 mt-8">
          <div className="md:col-span-2">
            {purchaseOrder.notes && (
              <div className="bg-muted/30 p-5 rounded-lg">
                <h4 className="font-medium text-sm mb-3">{t('details.notes')}</h4>
                <p className="text-sm text-muted-foreground whitespace-pre-wrap">{purchaseOrder.notes}</p>
              </div>
            )}
          </div>

          <div className="space-y-4">
            {(() => {
              // Calculate adjusted totals based on item statuses
              const damagedItems = purchaseOrder.items.filter(item => localItemStatuses[item.id] === 'damaged')
              const notProcessedItems = purchaseOrder.items.filter(item => localItemStatuses[item.id] === 'not_processed')

              const damagedTotal = damagedItems.reduce((sum, item) => sum + parseFloat(item.total), 0)
              const notProcessedTotal = notProcessedItems.reduce((sum, item) => sum + parseFloat(item.total), 0)

              const removedTotal = damagedTotal + notProcessedTotal
              const adjustedSubtotal = parseFloat(purchaseOrder.subtotal) - removedTotal
              // Con la misma cuenta que el SERVIDOR: cada parte al centavo y el total es su suma (D51 r3).
              const ajustados = totalesDeLaOrden(adjustedSubtotal, purchaseOrder.taxRate, purchaseOrder.commissionRate)
              const adjustedTaxAmount = ajustados.impuesto
              const adjustedCommission = ajustados.comision
              const adjustedTotal = ajustados.total

              const hasRemovedItems = removedTotal > 0

              return (
                <>
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">{t('details.subtotal')}</span>
                    <span className="font-medium">{formatPrice(purchaseOrder.subtotal)}</span>
                  </div>

                  {/* Show removed items in red */}
                  {hasRemovedItems && (
                    <>
                      {damagedItems.length > 0 && (
                        <div className="flex justify-between text-sm">
                          <span className="text-red-600 dark:text-red-500">
                            {t('details.damaged')} ({damagedItems.length})
                          </span>
                          <span className="text-red-600 dark:text-red-500">-{formatPrice(damagedTotal)}</span>
                        </div>
                      )}
                      {notProcessedItems.length > 0 && (
                        <div className="flex justify-between text-sm">
                          <span className="text-red-600 dark:text-red-500">
                            {t('details.notProcessed')} ({notProcessedItems.length})
                          </span>
                          <span className="text-red-600 dark:text-red-500">-{formatPrice(notProcessedTotal)}</span>
                        </div>
                      )}
                      <div className="h-px bg-border my-2" />
                      <div className="flex justify-between text-sm">
                        <span className="text-muted-foreground">{t('details.adjustedSubtotal')}</span>
                        <span className="font-medium">{formatPrice(adjustedSubtotal)}</span>
                      </div>
                    </>
                  )}

                  <div className="flex justify-between text-sm items-center">
                    <span className="text-muted-foreground">
                      {t('details.tax')}
                      {(Number(purchaseOrder.taxRate) !== 0 || parseFloat(purchaseOrder.taxAmount) === 0) &&
                        ` (${Number((purchaseOrder.taxRate * 100).toFixed(2))}%)`}
                    </span>
                    <span className="font-medium">{formatPrice(hasRemovedItems ? adjustedTaxAmount : purchaseOrder.taxAmount)}</span>
                  </div>

                  {purchaseOrder.commission && parseFloat(purchaseOrder.commission) > 0 && (
                    <div className="flex justify-between text-sm">
                      <span className="text-muted-foreground">Comisión ({(purchaseOrder.commissionRate * 100).toFixed(2)}%)</span>
                      <span className="font-medium">{formatPrice(hasRemovedItems ? adjustedCommission : purchaseOrder.commission)}</span>
                    </div>
                  )}

                  {/* D43 (Codex r3 #4): sólo donde el SERVIDOR acepta el cambio (borrador y enviada); antes se ofrecía y rebotaba. */}
                  {tarifasEditables(purchaseOrder.status) && (
                    <div className="flex items-center justify-end">
                      <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={openEditFees} disabled={recargando}>
                        <Edit className="w-3 h-3 mr-1" />
                        {t('actions.editFees')}
                      </Button>
                    </div>
                  )}

                  <div className="border-t pt-4 mt-4 flex justify-between items-end">
                    <span className="font-bold text-lg">{t('details.grandTotal')}</span>
                    <span className="font-bold text-xl">{formatPrice(hasRemovedItems ? adjustedTotal : purchaseOrder.total)}</span>
                  </div>
                </>
              )
            })()}
          </div>
        </div>
      </div>

      {/* Edit Fees Dialog */}
      <Dialog open={editFeesOpen} onOpenChange={setEditFeesOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('actions.editFeesTitle')}</DialogTitle>
            <DialogDescription>{t('actions.editFeesDescription')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="taxRate">{t('actions.taxRate')}</Label>
              <CampoNumero
                maxDecimales={2}
                id="taxRate"
                value={editingFees.taxRate}
                onChange={n => setEditingFees(prev => ({ ...prev, taxRate: n ?? 0 }))}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="commissionRate">{t('actions.commissionRate')}</Label>
              <CampoNumero
                maxDecimales={2}
                id="commissionRate"
                value={editingFees.commissionRate}
                onChange={n => setEditingFees(prev => ({ ...prev, commissionRate: n ?? 0 }))}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditFeesOpen(false)}>
              {t('common:cancel')}
            </Button>
            {!tarifasValidas && <p className="mr-auto self-center text-xs text-destructive">{t('validation.invalidFees')}</p>}
            <Button onClick={handleSaveFees} disabled={updateFeesMutation.isPending || !tarifasValidas}>
              {updateFeesMutation.isPending && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              {t('actions.save')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* «Recibir artículo»: cuántos llegaron AHORA (se guarda con «Guardar», arriba). */}
      <Dialog open={receiveItemDialog.open} onOpenChange={open => setReceiveItemDialog(prev => ({ ...prev, open }))}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t('actions.receiveItemTitle')}</DialogTitle>
            <DialogDescription>{t('actions.receiveItemDescription')}</DialogDescription>
          </DialogHeader>
          {(() => {
            const item = receiveItemDialog.item
            const unidad = (cantidad: number) =>
              item?.presentationName || (item?.unit ? formatUnitWithQuantity(cantidad, item.unit, true) : '')
            const cuantos = cantidadQueLlego(receiveItemDialog.texto)
            const excede = cuantos !== null && cuantos > receiveItemDialog.maximo
            // D43 (Codex r2 #7): «1,500» o un texto que no es cantidad marca el campo y apaga «Guardar», como en el asistente.
            const ilegible = cuantos === null && receiveItemDialog.texto.trim() !== ''
            return (
              <>
                <div className="space-y-4 py-4">
                  <div className="space-y-2">
                    <Label className="text-sm font-medium">{t('actions.itemLabel')}</Label>
                    <div className="p-3 bg-muted/50 rounded-lg">
                      <p className="font-medium">{item ? nombreDelRenglon(item) : ''}</p>
                    </div>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="quantity">{t('actions.receiveHowManyNow')}</Label>
                    <div className="flex items-center gap-2">
                      <Input
                        id="quantity"
                        type="text"
                        inputMode="decimal"
                        autoComplete="off"
                        value={receiveItemDialog.texto}
                        aria-invalid={receiveItemDialog.salio && ilegible}
                        className={cn(receiveItemDialog.salio && ilegible && 'border-destructive')}
                        onChange={e => setReceiveItemDialog(prev => ({ ...prev, texto: e.target.value }))}
                        onBlur={() => setReceiveItemDialog(prev => ({ ...prev, salio: true }))}
                      />
                      <span className="text-sm text-muted-foreground min-w-[80px] uppercase">{unidad(cuantos ?? 0)}</span>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {t('actions.receiveRemainingLabel')} {receiveItemDialog.maximo} {unidad(receiveItemDialog.maximo)}
                    </p>
                    {receiveItemDialog.salio && ilegible && (
                      <p className="text-xs text-destructive">{t('actions.receiveInvalidQuantity')}</p>
                    )}
                    {excede && (
                      <div className="flex items-start gap-2 p-3 bg-destructive/10 border border-destructive/20 rounded-lg">
                        <p className="text-xs text-destructive">{t('actions.cannotExceedOrdered')}</p>
                      </div>
                    )}
                  </div>
                </div>
                <DialogFooter>
                  <Button variant="outline" onClick={() => setReceiveItemDialog({ open: false, item: null, texto: '', maximo: 0 })}>
                    {t('common:cancel')}
                  </Button>
                  <Button onClick={handleSaveReceiveDialog} disabled={excede || cuantos === null}>
                    {t('actions.save')}
                  </Button>
                </DialogFooter>
              </>
            )
          })()}
        </DialogContent>
      </Dialog>

      {/* Facturas del proveedor sobre esta orden. Comprueban lo cobrado contra lo pedido;
          nunca cambian el costo de la mercancía. */}
      {venue?.id && poId && <InvoiceSection venueId={venue.id} purchaseOrderId={poId} />}
    </div>
  )
}
