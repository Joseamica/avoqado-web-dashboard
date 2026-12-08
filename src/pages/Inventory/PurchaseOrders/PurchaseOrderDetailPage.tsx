import { useMemo, useState, useEffect, useReducer } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { isAxiosError } from 'axios'
import { useTranslation } from 'react-i18next'

import { AutoReorderReviewPanel } from './components/AutoReorderReviewPanel'
import { InvoiceSection } from './components/InvoiceSection'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useAccess } from '@/hooks/use-access'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useBreadcrumb } from '@/context/BreadcrumbContext'
import { useSocket } from '@/context/SocketContext'
import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { esRespuestaDudosa } from '@/lib/respuestaDudosa'
import { detalleNoCargo } from '@/lib/falloDeCarga'
import {
  purchaseOrderService,
  formatPrice,
  PurchaseOrderItemStatus,
  PurchaseOrderStatus,
  nombreDelRenglon,
  waitingForPurchaseOrderDelivery,
} from '@/services/purchaseOrder.service'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { ArrowLeft, Package, Edit, Loader2, MoreHorizontal } from 'lucide-react'
import { POActions } from './components/POActions'
import { PurchaseOrderOpening } from './components/PurchaseOrderOpening'
import { EditPurchaseOrderFees } from './components/EditPurchaseOrderFees'
import { getStatusBadgeColor } from '@/services/purchaseOrder.service'
import { useToast } from '@/hooks/use-toast'
import { useUnitTranslation } from '@/hooks/use-unit-translation'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { llaveNueva, useCandado } from '@/lib/llaveDeEnvio'
import { cn } from '@/lib/utils'
import { tarifasEditables, totalesDeLaOrden } from './impuestoDeLaOrden'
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
import { diaDeLaOrden, formatoDelDiaMx } from './fechasDeLaOrden'
import { zonaValida } from '@/utils/datetime'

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
  const { socket } = useSocket()
  const venueId = venue?.id
  const { toast } = useToast()
  const { can } = useAccess()

  const orderScope = `${venue?.id}:${poId}`
  const [feesScope, setFeesScope] = useState<string>()
  useEffect(() => setFeesScope(undefined), [orderScope])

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
      const respuesta = await purchaseOrderService.getPurchaseOrder(venue!.id, poId!, AbortSignal.timeout(20_000))
      if (respuesta?.data?.id !== poId) throw new Error('La respuesta no es la orden')
      return respuesta
    },
    enabled: !!venue && !!poId,
    networkMode: 'always',
    retry: false,
    refetchInterval: query => {
      const email = query.state.data?.data.autoReorderReview
      if (query.state.data?.data.status !== PurchaseOrderStatus.SENT) return false
      if (email?.state === 'SENDING') return 3_000
      // A link can open a different venue than the one joined by the socket.
      return waitingForPurchaseOrderDelivery(email) ? 180_000 : false
    },
  })
  const { data: response, isLoading } = purchaseOrderQuery

  const purchaseOrder = response?.data
  const autoGenerated = purchaseOrder?.autoGenerated
  useEffect(() => {
    if (!venueId || !poId || !socket || !autoGenerated) return
    const refresh = async () => {
      const queryKey = ['purchase-order', venueId, poId]
      await queryClient.cancelQueries({ queryKey, exact: true })
      await queryClient.invalidateQueries({ queryKey, exact: true })
    }
    const onOrderUpdated = (event?: { venueId: string; purchaseOrderId: string }) => {
      if (event?.venueId === venueId && event.purchaseOrderId === poId) void refresh()
    }
    socket.on('auto_reorder_order_updated', onOrderUpdated)
    socket.on('connect', refresh)
    // Catch changes that happened before the first response let us subscribe.
    void refresh()
    return () => {
      socket.off('auto_reorder_order_updated', onOrderUpdated)
      socket.off('connect', refresh)
    }
  }, [venueId, poId, socket, autoGenerated, queryClient])

  const [resendConfirmation, setResendConfirmation] = useState<{ venueId: string; orderId: string; key: string } | null>(null)
  const resendLock = useCandado()
  const resendEmail = useMutation({
    networkMode: 'always',
    retry: false,
    mutationFn: ({ venueId, orderId, key }: NonNullable<typeof resendConfirmation>) =>
      purchaseOrderService.resendAutoReorderEmail(venueId, orderId, key),
    onSuccess: (email, { key }) => {
      if (email.state === 'FAILED' && email.uncertain) return
      setResendConfirmation(current => (current?.key === key ? null : current))
      toast({
        description:
          email.state === 'SENT'
            ? t('autoReview.emailSent')
            : email.reason === 'RECIPIENT'
              ? t('autoReview.emailRecipientHelp')
              : t('autoReview.emailServiceHelp'),
        ...(email.state === 'FAILED' && { variant: 'destructive' }),
      })
    },
  })
  const resendError = isAxiosError<{ message?: string }>(resendEmail.error) ? resendEmail.error : undefined
  const resendOffline = resendError?.code === 'ERR_INTERNET_DISCONNECTED'
  const resendUnconfirmed =
    (resendEmail.isError && !resendOffline && esRespuestaDudosa(resendEmail.error)) ||
    (resendEmail.data?.state === 'FAILED' && resendEmail.data.uncertain)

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
  const recargando = purchaseOrderQuery.fetchStatus !== 'idle' || purchaseOrderQuery.isRefetchError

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

  const autoReview = purchaseOrder.autoReorderReview
  const cancelledBeforeSending =
    purchaseOrder.autoGenerated && purchaseOrder.status === PurchaseOrderStatus.CANCELLED && !purchaseOrder.approvedAt
  if (autoReview?.state === 'PENDING') {
    return (
      <AutoReorderReviewPanel
        key={purchaseOrder.id}
        venueId={venue!.id}
        orderId={purchaseOrder.id}
        orderNumber={purchaseOrder.orderNumber}
        state={autoReview}
        orderQuery={purchaseOrderQuery}
      />
    )
  }

  const showEmail =
    autoReview &&
    (purchaseOrder.status === PurchaseOrderStatus.SENT ||
      (autoReview.state === 'SENT' && purchaseOrder.status !== PurchaseOrderStatus.CANCELLED))

  const resend = can('inventory:update') ? purchaseOrder.autoReorderResend : undefined
  const canResend = resend?.blockedReason === null && purchaseOrder.status === PurchaseOrderStatus.SENT

  return (
    <div className="p-6 space-y-8">
      {recargando &&
        (purchaseOrderQuery.isFetching ? (
          <p role="status" className="text-sm text-muted-foreground">
            {t('messages.loadingOrderForEdit')}
          </p>
        ) : (
          <div role="alert" className="flex flex-wrap items-center gap-3 text-sm">
            <p>{t('messages.detailReloadFailed')}</p>
            <Button type="button" variant="outline" size="sm" onClick={() => void purchaseOrderQuery.refetch()} data-tour="po-detail-retry">
              {t('messages.retrySave')}
            </Button>
          </div>
        ))}
      {!recargando && <AvisoDeCarga query={purchaseOrderQuery} hayDatos />}
      <AlertDialog
        open={resendConfirmation?.venueId === venueId && resendConfirmation?.orderId === purchaseOrder.id && canResend}
        onOpenChange={open => {
          resendEmail.reset()
          setResendConfirmation(open ? { venueId: purchaseOrder.venueId, orderId: purchaseOrder.id, key: llaveNueva() } : null)
        }}
      >
        {(showEmail || resend) && (
          <Alert>
            <AlertDescription>
              {showEmail && (
                <span role="status">
                  {autoReview.state === 'SENDING'
                    ? t('autoReview.sending')
                    : autoReview.state === 'SENT'
                      ? t('autoReview.emailSent')
                      : autoReview.uncertain
                        ? t('autoReview.emailUncertainHelp')
                        : autoReview.reason === 'RECIPIENT'
                          ? t('autoReview.emailRecipientHelp')
                          : t('autoReview.emailServiceHelp')}
                </span>
              )}
              {resend?.blockedReason && <span>{t(`autoReview.resendBlocked.${resend.blockedReason}`)}</span>}
              {canResend && (
                <AlertDialogTrigger asChild>
                  <Button variant="outline" size="sm" data-tour="purchase-order-resend-email" disabled={resendEmail.isPending}>
                    {t('autoReview.resendEmail')}
                  </Button>
                </AlertDialogTrigger>
              )}
            </AlertDescription>
          </Alert>
        )}
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('autoReview.resendEmail')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('autoReview.resendConfirmation', { proveedor: purchaseOrder.supplier?.name })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {(resendEmail.isError || resendUnconfirmed) && (
            <p role="alert" className="text-sm text-destructive">
              {resendOffline
                ? t('common:errors.offline')
                : resendUnconfirmed
                  ? t('autoReview.resendUnconfirmed')
                  : resendError?.response?.data?.message || t('autoReview.emailServiceHelp')}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common:cancel')}</AlertDialogCancel>
            <Button
              disabled={resendEmail.isPending}
              onClick={() => {
                if (resendConfirmation) void resendLock(() => resendEmail.mutateAsync(resendConfirmation)).catch(() => undefined)
              }}
            >
              {resendEmail.isPending && <Loader2 className="animate-spin" aria-hidden="true" />}
              {resendUnconfirmed || resendOffline ? t('common:retry') : t('autoReview.resendEmail')}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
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
              key={`${venue?.id}:${purchaseOrder.id}`}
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
              <span className="font-medium">{formatoDelDiaMx(diaDeLaOrden(purchaseOrder.orderDate, zonaValida(venue?.timezone)))}</span>
            </div>
            {purchaseOrder.expectedDeliveryDate && (
              <div>
                <span className="text-sm text-muted-foreground block mb-1">{t('details.expectedDelivery')}</span>
                <span className="font-medium">
                  {formatoDelDiaMx(diaDeLaOrden(purchaseOrder.expectedDeliveryDate, zonaValida(venue?.timezone)))}
                </span>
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
          {purchaseOrder.status !== 'RECEIVED' && !cancelledBeforeSending && (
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
                          {cancelledBeforeSending ? (
                            <span className="text-sm text-muted-foreground">-</span>
                          ) : isSplitReceived && hasLocalChanges && purchaseOrder.status !== PurchaseOrderStatus.RECEIVED ? (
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
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 text-xs"
                        onClick={() => setFeesScope(orderScope)}
                        disabled={recargando}
                      >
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

      {feesScope === orderScope && venue && poId && (
        <PurchaseOrderOpening
          key={`${venue.id}:${poId}`}
          target={{ venueId: venue.id, orderId: poId }}
          title={t('actions.editFeesTitle')}
          onClose={() => setFeesScope(undefined)}
          canEdit={order => order.status === PurchaseOrderStatus.DRAFT || order.status === PurchaseOrderStatus.SENT}
        >
          {(order, operationId) => (
            <EditPurchaseOrderFees venueId={venue.id} order={order} operationId={operationId} onClose={() => setFeesScope(undefined)} />
          )}
        </PurchaseOrderOpening>
      )}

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
            const ilegible = cuantos === null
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
                        aria-invalid={ilegible}
                        className={cn(ilegible && 'border-destructive')}
                        onChange={e => setReceiveItemDialog(prev => ({ ...prev, texto: e.target.value }))}
                      />
                      <span className="text-sm text-muted-foreground min-w-[80px] uppercase">{unidad(cuantos ?? 0)}</span>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {t('actions.receiveRemainingLabel')} {receiveItemDialog.maximo} {unidad(receiveItemDialog.maximo)}
                    </p>
                    {ilegible && <p className="text-xs text-destructive">{t('actions.receiveInvalidQuantity')}</p>}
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
