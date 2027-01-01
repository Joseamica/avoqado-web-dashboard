import { useMemo, useState, useEffect, useRef } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { isAxiosError } from 'axios'
import { useTranslation } from 'react-i18next'

import { AutoReorderReviewPanel } from './components/AutoReorderReviewPanel'
import { InvoiceSection } from './components/InvoiceSection'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useAccess } from '@/hooks/use-access'
import { useVerCostos } from '@/hooks/use-ver-costos'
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
  cerradoDelRenglon,
  vieneDeUnaFactura,
} from '@/services/purchaseOrder.service'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { ArrowLeft, Package, Edit, Loader2, MoreHorizontal, Scale } from 'lucide-react'
import { POActions } from './components/POActions'
import { PurchaseOrderOpening } from './components/PurchaseOrderOpening'
import { EditPurchaseOrderFees } from './components/EditPurchaseOrderFees'
import { getStatusBadgeColor } from '@/services/purchaseOrder.service'
import { useToast } from '@/hooks/use-toast'
import { useUnitTranslation } from '@/hooks/use-unit-translation'
import { useVenueDateTime } from '@/utils/datetime'
import { llaveNueva, useCandado } from '@/lib/llaveDeEnvio'
import { cn } from '@/lib/utils'
import { tarifasEditables, totalesDeLaOrden, totalesPorRenglon, type IvaCompra } from './impuestoDeLaOrden'
import {
  cantidadQueLlego,
  desenlaceDe,
  repetidosDe,
  minutosDesde,
  type RenglonRepetido,
  faltaPorRecibir,
  subtotalesPartidos,
  type Desenlace,
  type RenglonDelEnvio,
  type Pesada,
  sePuedePesar,
} from './recepcionDelPanel'
import { PesarEnBascula } from './components/PesarEnBascula'
import { diaDeLaOrden, formatoDelDiaMx } from './fechasDeLaOrden'
import { CorreoAlProveedor } from './components/CorreoAlProveedor'
import { AvisoYaPedido, useYaPedido } from './components/YaPedido'
import { zonaValida } from '@/utils/datetime'
import { motivoParaAviso } from '@/utils/apiError'

/**
 * Las pesadas del renglón con la de esta captura: cada captura conserva la suya (con su nota). Sólo si TODO lo capturado del renglón
 * se pesó (o es la primera): con una captura a mano en medio, lo recibido ya no es lo que entró de las pesadas.
 */
function pesadasDeLaCaptura(previo: RenglonDelEnvio | undefined, nueva: Pesada | undefined): { pesadas?: Pesada[] } {
  if (!previo) return nueva ? { pesadas: [nueva] } : {}
  return previo.pesadas && nueva ? { pesadas: [...previo.pesadas, nueva] } : {}
}

// Sólo se usa con `porRenglon`, y el SERVIDOR sólo marca una orden por renglón si TODOS sus renglones traen IVA guardado
// (`ordenPorRenglon`): el 16 % de respaldo no se alcanza. `PurchaseOrderItem.ivaCompra` admite null y no tiene valor de fábrica.
const ivaDelRenglon = (item: { ivaCompra?: IvaCompra | null }): IvaCompra => item.ivaCompra ?? 'IVA_16'
type EstadoLocal = 'damaged' | 'not_processed' | null
const SIN_CAPTURA: Record<string, never> = {}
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
// El SERVIDOR vio que otra entrega movió un renglón desde que se capturó (hz:b269897f:D1).
// Los avisos de una recepción que no quedó como se esperaba traen instrucciones: duran 20 s, no los 5 s de un aviso normal.
const AVISO_LARGO_MS = 20_000

const cambioLaOrden = (error: any) => error?.response?.status === 409 && error.response.data?.code === 'RECEIVE_ORDER_CHANGED'

const formatDateMx = (value?: string | Date | null) => {
  if (!value) return '-'
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return '-'
  const day = new Intl.DateTimeFormat('es-MX', { day: '2-digit' }).format(date)
  const month = new Intl.DateTimeFormat('es-MX', { month: '2-digit' }).format(date)
  const year = new Intl.DateTimeFormat('es-MX', { year: 'numeric' }).format(date)
  return `${day}/${month}/${year}`
}

// Los 409 del reenvío tras los que repetir la misma confirmación no puede servir.
const CONFIRMACION_QUE_YA_NO_SIRVE = ['RESEND_KEY_EXPIRED', 'RESEND_REQUEST_CHANGED', 'ORDER_NOT_SENT', 'DEMO', 'NO_EMAIL', 'NO_SUMMARY']

/**
 * D54: mientras la orden no se confirma, el comprador todavía puede decidir no pedir lo que ya viene en otra. Una rechazada
 * cuenta: «Corregir y reenviar» la manda otra vez a aprobación desde esta misma pantalla (Codex r3 #10).
 */
// La orden sigue esperando mercancía (el aviso final dice que le falta).
const ORDEN_POR_RECIBIR: PurchaseOrderStatus[] = [
  PurchaseOrderStatus.APPROVED,
  PurchaseOrderStatus.SENT,
  PurchaseOrderStatus.CONFIRMED,
  PurchaseOrderStatus.SHIPPED,
  PurchaseOrderStatus.PARTIAL,
]
const ORDEN_SIN_CONFIRMAR: PurchaseOrderStatus[] = [
  PurchaseOrderStatus.DRAFT,
  PurchaseOrderStatus.PENDING_APPROVAL,
  PurchaseOrderStatus.REJECTED,
  PurchaseOrderStatus.APPROVED,
  PurchaseOrderStatus.SENT,
]

export default function PurchaseOrderDetailPage() {
  const { t } = useTranslation(['purchaseOrders', 'common'])
  const { formatUnitWithQuantity } = useUnitTranslation()
  const { formatTime } = useVenueDateTime()
  const { poId } = useParams<{ poId: string }>()
  const { setCustomSegment, clearCustomSegment } = useBreadcrumb()
  const navigate = useNavigate()
  const { venue, fullBasePath } = useCurrentVenue()
  const queryClient = useQueryClient()
  const { socket } = useSocket()
  const venueId = venue?.id
  const { toast } = useToast()
  const { can } = useAccess()
  const veCostos = useVerCostos()

  const orderScope = `${venue?.id}:${poId}`
  const [feesScope, setFeesScope] = useState<string>()
  useEffect(() => setFeesScope(undefined), [orderScope])

  // hz:a66e7173:D14 (founder 4-dic «A») · Lo que el usuario capturó y todavía no se guarda: CUÁNTOS LLEGARON AHORA de cada
  // renglón (nunca el total), y los cambios de estado (Dañado / No se tramitará). Sólo el usuario los borra («Deshacer», «Recibir
  // ninguno») o un guardado confirmado: una recarga de la orden no los toca (Codex r3 #5).
  // hz:b269897f:D1 · Cada uno guarda también el «Ya recibidos» que la pantalla enseñaba AL CAPTURARLO (`quantityReceivedBefore` /
  // `vi`), y una recarga tampoco lo cambia: si lo cambiara, el SERVIDOR aceptaría en silencio una captura hecha sobre otro número.
  const [capturado, setPorGuardar] = useState<Record<string, RenglonDelEnvio>>({})
  const [estadosCapturados, setCambiosDeEstado] = useState<Record<string, { estado: 'damaged' | 'not_processed'; vi: number }>>({})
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
    /** Si el renglón se puede pesar, con lo pedido ORIGINAL (`item.quantityOrdered` aquí es lo que falta). */
    sePesa?: boolean
    /** «Pesar en báscula» abierto, y la pesada que llenó la cantidad (hz:8c61d087:D1). Teclear la cantidad a mano la quita. */
    pesando?: boolean
    pesada?: Pesada
    /** En un renglón en cajas, los kilos que entran con esa pesada (para decirlo en la ventana). */
    kilos?: number
  }>({ open: false, item: null, texto: '', maximo: 0 })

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
      // hz:bac16d16:D1: «Crear Orden» y «Enviar a Proveedor» mandan el correo por detrás; en segundos se sabe cómo terminó.
      // Si una lectura falla sigue preguntando, más despacio: si no, se quedaba diciendo «Mandando…».
      if (query.state.data?.data.correoAlProveedor?.porSaberse) return query.state.status === 'error' ? 10_000 : 3_000
      const email = query.state.data?.data.autoReorderReview
      if (query.state.data?.data.status !== PurchaseOrderStatus.SENT) return false
      if (email?.state === 'SENDING') return 3_000
      // A link can open a different venue than the one joined by the socket.
      return waitingForPurchaseOrderDelivery(email) ? 180_000 : false
    },
  })
  const { data: response, isLoading } = purchaseOrderQuery

  const purchaseOrder = response?.data
  // hz:77bc0e80:D45: una orden cancelada ya no recibe nada; lo capturado sin guardar no se pinta como «Recibido».
  const cancelada = purchaseOrder?.status === PurchaseOrderStatus.CANCELLED
  const porGuardar = cancelada ? SIN_CAPTURA : capturado
  const cambiosDeEstado = cancelada ? SIN_CAPTURA : estadosCapturados
  // D54: antes de aprobar, enviar o confirmar esta orden, avisa si OTRA orden abierta ya trae alguno de sus artículos.
  const yaPedido = useYaPedido(
    venue?.id,
    purchaseOrder && ORDEN_SIN_CONFIRMAR.includes(purchaseOrder.status) ? (purchaseOrder.items ?? []) : [],
    poId,
  )
  // Renglones cerrados sin que llegara nada (hz:5e629f81:D1): sus líneas de factura no «casan» (Codex r4 #4).
  const renglonesEnCero = useMemo(
    () => new Set<string>((purchaseOrder?.items ?? []).filter(i => Number(i.quantityOrdered) === 0).map(i => i.id)),
    [purchaseOrder?.items],
  )
  const porRenglon = purchaseOrder?.ivaPorRenglon === true // D8: sólo estas órdenes enseñan la columna «IVA» y el desglose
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

  // D56: `enDuda` = algún intento de esta confirmación pudo salir. Eso ya no lo descarta ni un rechazo en el reintento ni un
  // cambio de la orden.
  const [resendConfirmation, setResendConfirmation] = useState<{ venueId: string; orderId: string; key: string; enDuda?: boolean } | null>(
    null,
  )
  const dejarEnDuda = (key: string) => setResendConfirmation(current => (current?.key === key ? { ...current, enDuda: true } : current))
  const resendLock = useCandado()
  const resendEmail = useMutation({
    networkMode: 'always',
    retry: false,
    mutationFn: ({ venueId, orderId, key }: NonNullable<typeof resendConfirmation>) =>
      purchaseOrderService.resendAutoReorderEmail(venueId, orderId, key),
    onError: (error, { key }) => {
      if ((error as { code?: string }).code !== 'ERR_INTERNET_DISCONNECTED' && esRespuestaDudosa(error)) dejarEnDuda(key)
    },
    onSuccess: (email, { key, enDuda }) => {
      if (email.state === 'FAILED' && (email.uncertain || enDuda)) return dejarEnDuda(key)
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
  const resendError = isAxiosError<{ code?: string; message?: string }>(resendEmail.error) ? resendEmail.error : undefined
  const resendOffline = resendError?.code === 'ERR_INTERNET_DISCONNECTED'
  const resendEnDuda = !!resendConfirmation?.enDuda

  // Lo que se pinta: lo guardado + lo que llegó ahora y falta guardar.
  const pendientes = useMemo<Record<string, number>>(
    () => Object.fromEntries(Object.values(porGuardar).map(i => [i.itemId, i.receivedQuantity])),
    [porGuardar],
  )
  const localQuantities = useMemo<Record<string, number>>(
    () =>
      Object.fromEntries(
        (purchaseOrder?.items ?? []).map(item => [item.id, sumar(Number(item.quantityReceived || 0), pendientes[item.id] ?? 0)]),
      ),
    [purchaseOrder?.items, pendientes],
  )
  const localItemStatuses = useMemo<Record<string, EstadoLocal>>(
    () =>
      Object.fromEntries(
        (purchaseOrder?.items ?? []).map(item => [
          item.id,
          item.id in cambiosDeEstado ? cambiosDeEstado[item.id].estado : estadoGuardado(item.receiveStatus),
        ]),
      ),
    [purchaseOrder?.items, cambiosDeEstado],
  )
  const estadosPorGuardar = (purchaseOrder?.items ?? []).flatMap(item => {
    const nuevo = localItemStatuses[item.id]
    if (nuevo === estadoGuardado(item.receiveStatus) || nuevo === null) return []
    const receiveStatus = nuevo === 'damaged' ? PurchaseOrderItemStatus.DAMAGED : PurchaseOrderItemStatus.NOT_PROCESSED
    const cuerpo = { receiveStatus, quantityReceived: 0, quantityReceivedBefore: cambiosDeEstado[item.id]?.vi }
    return [{ itemId: item.id, nombre: nombreDelRenglon(item), cuerpo }]
  })
  const hasUnsavedChanges = Object.keys(porGuardar).length > 0 || estadosPorGuardar.length > 0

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
    setReceiveItemDialog({
      open: true,
      item: { ...guardado, quantityOrdered: maximo },
      texto: String(maximo),
      maximo,
      sePesa: sePuedePesar(guardado),
    })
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
    const { id: itemId, quantityReceived } = receiveItemDialog.item
    // No se mezcla una captura pesada con otra a mano en el mismo renglón: en cajas el SERVIDOR quedaría con el peso estimado de TODAS
    // (Codex r4 #8) y en kilos se perdería la evidencia de la báscula y la nota (Codex r6 #6). Se pide capturarlas todas igual.
    const previa = porGuardar[itemId]
    if (previa && Boolean(previa.pesadas) !== Boolean(receiveItemDialog.pesada)) {
      toast({ variant: 'destructive', description: t('actions.weigh.mixedBoxes') })
      return
    }
    setPorGuardar(prev => ({
      ...prev,
      [itemId]: {
        itemId,
        receivedQuantity: sumar(prev[itemId]?.receivedQuantity ?? 0, cuantos),
        // La pesada viaja sólo si TODO lo capturado del renglón se pesó: con una captura a mano en medio, el neto ya no sería lo
        // recibido y el SERVIDOR la rechazaría.
        ...pesadasDeLaCaptura(prev[itemId], receiveItemDialog.pesada),
        // El «Ya recibidos» de la PRIMERA captura del renglón; las siguientes suman sobre ella (hz:b269897f:D1).
        quantityReceivedBefore: prev[itemId]?.quantityReceivedBefore ?? Number(quantityReceived || 0),
      },
    }))
    setReceiveItemDialog({ open: false, item: null, texto: '', maximo: 0 })
  }

  // «Recibir todo»: lo que falta de cada renglón sin Dañado / No se tramitará guardado; descarta los estados sin guardar.
  const handleReceiveAll = () => {
    if (!purchaseOrder?.items) return
    const todo: Record<string, RenglonDelEnvio> = {}
    const quedanPorPesar: string[] = []
    purchaseOrder.items.forEach(item => {
      if (estadoGuardado(item.receiveStatus)) return
      // Lo ya pesado se queda como se capturó: completarlo a mano tiraría la pesada (Codex r4 #8). Si le falta, se dice (Codex r5 #8).
      const pesado = porGuardar[item.id]
      if (pesado?.pesadas) {
        todo[item.id] = pesado
        const recibido = sumar(Number(item.quantityReceived || 0), pesado.receivedQuantity)
        if (faltaPorRecibir(Number(item.quantityOrdered), recibido) > 0) quedanPorPesar.push(nombreDelRenglon(item))
        return
      }
      const visto = Number(item.quantityReceived || 0)
      const falta = faltaPorRecibir(Number(item.quantityOrdered), visto)
      if (falta > 0) todo[item.id] = { itemId: item.id, receivedQuantity: falta, quantityReceivedBefore: visto }
    })
    setPorGuardar(todo)
    setCambiosDeEstado({})
    if (quedanPorPesar.length) toast({ description: t('actions.weigh.receiveAllKept', { items: quedanPorPesar.join(', ') }) })
  }

  // «Recibir ninguno»: descarta lo capturado sin guardar.
  const handleReceiveNone = () => {
    setPorGuardar({})
    setCambiosDeEstado({})
  }

  // «Guardar». Lo que llegó viaja en UN envío con un número nuevo (`Idempotency-Key`, sólo para el reintento dentro de la misma
  // petición) y con lo que vio quien capturó en cada renglón. Si la respuesta se pierde, el panel no guarda el envío ni lo repite: borra
  // la captura y relee la orden, que enseña si entró (hz:b269897f:D1, camino D, founder 8-dic). Volver a capturar no suma dos veces: si
  // el envío perdido entró (o entra después), el SERVIDOR ve otro «Recibido» y contesta «La orden cambió» sin escribir. Dañado / No se
  // tramitará siguen por el PUT de hoy, un renglón por petición.
  // «¿Son otras?» (hz:b269897f:D1, founder 8-dic «A»): el SERVIDOR vio la misma cantidad recibida hace minutos en ese renglón. La
  // ventana es como la de Square al recibir (vista el 8-dic; founder 8-dic tras r21): «Sí, llegaron otras» manda la captura otra vez
  // con la confirmación y «Volver» sólo cierra la ventana. La captura NUNCA la toca la ventana: si eran las mismas, ENCARGADO las quita
  // con «Deshacer». Un botón de regresar que quitaba renglones o mandaba el resto dio esquinas cinco rondas (r17 a r21).
  const [repetida, setRepetida] = useState<RenglonRepetido[] | null>(null)
  const saveMutation = useMutation({
    mutationFn: async (opciones: { confirmarRepetida?: boolean } = {}) => {
      const items = Object.values(porGuardar)
      const pedidos = estadosPorGuardar
      // Primero lo que llegó y después Dañado / No se tramitará: el PUT recalcula el estado de la orden al final con todos los
      // renglones, y un «Dañado» guardado antes podía cerrar la orden y hacer rechazar el envío (Codex r4 #1 y #3).
      let desenlace: Desenlace | null = null
      let errorDelEnvio: any = null
      if (items.length) {
        try {
          desenlace = desenlaceDe({
            ok: true,
            data: await purchaseOrderService.recibirEnvio(
              venue!.id,
              poId!,
              items,
              llaveNueva(),
              ...(opciones.confirmarRepetida ? [true] : []),
            ),
          })
        } catch (error) {
          errorDelEnvio = error
          desenlace = desenlaceDe({ ok: false, error })
        }
      }
      // Dañado / No se tramitará sólo salen si lo que llegó entró (o no había nada que mandar): sin saber o rechazado se
      // quedan capturados para el siguiente «Guardar», y no reabren una orden que alguien canceló (Codex r5 #4 y #6).
      const estados = !items.length || desenlace === 'GUARDADO' ? pedidos : []
      const resultados = await Promise.allSettled(
        estados.map(c => purchaseOrderService.updatePurchaseOrderItemStatus(venue!.id, poId!, c.itemId, c.cuerpo)),
      )
      // «¿Son otras?»: nada entró y la pregunta sale YA, sin esperar la recarga (Codex r20 #2). Sólo sale si el «Ya recibidos» de cada
      // renglón mandado es el del SERVIDOR: la ficha ya está al día en ellos.
      const repetidos = desenlace === 'RECHAZADO' ? repetidosDe(errorDelEnvio) : null
      // La recarga se espera con tope (sin red quedaría en pausa) y «ya se recargó» sólo si llegó ESTA orden (un portal que contesta
      // 200 con otra cosa no cuenta).
      const recarga = repetidos
        ? null
        : await Promise.race([purchaseOrderQuery.refetch(), new Promise<null>(fin => setTimeout(() => fin(null), TOPE_DE_RECARGA_MS))])
      const recargo = recarga?.status === 'success' && recarga.data?.data?.id === poId
      // Lo que dice el aviso final sale de la orden RELEÍDA (Codex r6 #3, r7 #3): «Recibida» ⇒ «Orden recibida»; todavía por recibir ⇒
      // «La orden todavía tiene artículos por recibir»; cualquier otra cosa (cancelada, o sin releer) ⇒ sólo «Recepción guardada».
      const estadoReleido = recargo ? recarga?.data?.data?.status : undefined
      const completa = estadoReleido === PurchaseOrderStatus.RECEIVED
      const conPendientes = estadoReleido !== undefined && ORDEN_POR_RECIBIR.includes(estadoReleido)
      const porRenglon = estados.map((c, i) => ({ ...c, resultado: resultados[i] }))
      // hz:b269897f:D1 · «La orden cambió» en lo que llegó: otra persona movió la orden desde que se capturó y NO entró nada. Se borra
      // TODA la captura de esta recepción y ALMACÉN vuelve a teclear sobre la orden al día (como NetSuite y Business Central: rechazar
      // y volver a capturar). Conservar una parte dejaba esquinas en cada ronda (Codex r4-r6). Si lo rechazado fue sólo un «Dañado»
      // / «No se tramitará», lo que llegó sí entró: se borra lo marcado en ESE renglón y se dice por renglón (Codex r7 #1).
      const laOrdenCambio = desenlace === 'RECHAZADO' && cambioLaOrden(errorDelEnvio)
      const nombres = new Map((purchaseOrder?.items ?? []).map(item => [item.id, nombreDelRenglon(item)]))
      const recibidos = desenlace === 'GUARDADO' ? items.map(i => nombres.get(i.itemId) ?? i.itemId) : []
      // Sin saber, los «Dañado» / «No se tramitará» NO salieron (sólo salen si lo que llegó entró): se quedan marcados para el siguiente
      // «Guardar» y el aviso los nombra (Codex r15 #5). Su PUT lleva lo que vio quien los marcó.
      const sinMandar = desenlace === 'DUDA' ? pedidos.map(c => c.nombre) : []
      return {
        items,
        desenlace,
        errorDelEnvio,
        porRenglon,
        recargo,
        completa,
        conPendientes,
        laOrdenCambio,
        recibidos,
        sinMandar,
        repetidos,
      }
    },
    onSuccess: resultado => {
      const {
        items,
        desenlace,
        errorDelEnvio,
        porRenglon,
        recargo,
        completa,
        conPendientes,
        laOrdenCambio,
        recibidos,
        sinMandar,
        repetidos,
      } = resultado
      // Nada entró y nada se borra: la pregunta decide (los «Dañado» tampoco salieron y se quedan marcados).
      if (repetidos) {
        setRepetida(repetidos)
        return
      }
      // Un renglón se guardó sólo con el `success: true` del SERVIDOR; sin respuesta, 5xx, 408, 429 o un 200 ajeno (un portal) no se
      // sabe: se borra su marca como lo que llegó en duda y la orden releída lo dice (hz:b269897f:D1, Codex r14 #6).
      const sinSaber = (r: (typeof porRenglon)[number]) =>
        r.resultado.status === 'fulfilled'
          ? desenlaceDe({ ok: true, data: r.resultado.value }) !== 'GUARDADO'
          : desenlaceDe({ ok: false, error: r.resultado.reason }) === 'DUDA'
      const guardados = porRenglon.filter(r => r.resultado.status === 'fulfilled' && !sinSaber(r))
      const enDuda = porRenglon.filter(sinSaber)
      const renglonCambio = porRenglon.filter(r => r.resultado.status === 'rejected' && cambioLaOrden(r.resultado.reason))
      // Sin saber si entró, lo que llegó se borra igual que con «La orden cambió»: ALMACÉN mira la orden releída y vuelve a capturar lo
      // que no aparezca. Los «Dañado» / «No se tramitará» se quedan: no salieron (`sinMandar`).
      if (laOrdenCambio) {
        setPorGuardar({})
        setCambiosDeEstado({})
      } else if (desenlace === 'DUDA') {
        setPorGuardar({})
      } else {
        if (desenlace === 'GUARDADO') {
          setPorGuardar(prev => {
            const resto = { ...prev }
            items.forEach(i => delete resto[i.itemId])
            return resto
          })
        }
        if (guardados.length || renglonCambio.length || enDuda.length) {
          setCambiosDeEstado(prev => {
            const resto = { ...prev }
            ;[...guardados, ...renglonCambio, ...enDuda].forEach(r => delete resto[r.itemId])
            return resto
          })
        }
      }
      const lineaDeRenglon = (nombre: string, error: any) =>
        !error?.response
          ? t('actions.receiveUnknownItem', { item: nombre })
          : t('actions.receiveFailedItem', { item: nombre, reason: error.response.data?.message || t('actions.receiveError') })
      const fallas = [
        // «La orden cambió» lo dice el panel con sus palabras (abajo): el texto del SERVIDOR pide «vuelve a abrirla» y aquí ya se recargó.
        ...(desenlace === 'RECHAZADO' && !laOrdenCambio ? [errorDelEnvio?.response?.data?.message || t('actions.receiveError')] : []),
        ...enDuda.map(r => t('actions.receiveUnknownItem', { item: r.nombre })),
        ...porRenglon.flatMap(r =>
          r.resultado.status === 'rejected' && !sinSaber(r) ? [lineaDeRenglon(r.nombre, r.resultado.reason)] : [],
        ),
        ...(laOrdenCambio ? [t('actions.receiveOrderChanged')] : []),
        ...(renglonCambio.length ? [t('actions.receiveItemsChanged')] : []),
      ]
      const seGuardo = [...recibidos, ...guardados.map(r => r.nombre)]
      const recarga = t(recargo ? 'actions.receiveReloaded' : 'actions.receiveReloadFailed')
      if (desenlace === 'DUDA') {
        toast({
          variant: 'destructive',
          duration: AVISO_LARGO_MS,
          title: t('actions.receiveUnknownTitle'),
          description: [
            t(recargo ? 'actions.receiveUnknown' : 'actions.receiveUnknownNoReload'),
            ...(sinMandar.length ? [t('actions.receiveStatusNotSent', { items: sinMandar.join(', ') })] : []),
          ].join('\n'),
        })
        return
      }
      if (fallas.length) {
        toast({
          variant: 'destructive',
          duration: AVISO_LARGO_MS,
          title: t('actions.receiveError'),
          description: [
            ...(seGuardo.length ? [t('actions.receiveSavedItems', { items: seGuardo.join(', ') })] : []),
            ...fallas,
            recarga,
          ].join('\n'),
        })
        return
      }
      // Si la orden releída sigue con algo por recibir, no se dice «Orden recibida» (Codex r6 #3).
      const exito = completa ? t('actions.receiveSuccess') : conPendientes ? t('actions.receiveSavedPartial') : t('actions.receiveSaved')
      toast(recargo ? { description: exito } : { description: [exito, recarga].join('\n') })
    },
    // Sólo llega aquí lo que truena fuera del envío: la captura se queda.
    onError: (error: Error) => {
      toast({ variant: 'destructive', title: t('actions.receiveError'), description: motivoParaAviso(error) })
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['purchase-orders', venue?.id] })
      queryClient.invalidateQueries({ queryKey: ['inventory-summary', venue?.id] })
    },
  })
  const guardar = (opciones: { confirmarRepetida?: boolean } = {}) => {
    // El error ya lo enseña `onError`; aquí sólo se evita la promesa rechazada sin atender.
    candado(() => saveMutation.mutateAsync(opciones)).catch(() => {})
  }
  // Al cerrar «¿Son otras?» sin confirmar («Volver», Esc), el foco regresa a la tabla de artículos, donde están los «Deshacer»: quien
  // usa teclado sigue dentro de la captura (Codex r22 #4). Nunca a un botón: una tecla sostenida lo activaría y cambiaría la captura
  // sin que nadie lo pidiera, y el «Deshacer» de un renglón puede ya no existir (Codex r23 #1 y #3).
  const confirmoRepetida = useRef(false)
  const tablaDeArticulos = useRef<HTMLTableElement>(null)
  const sonOtras = () => {
    confirmoRepetida.current = true
    setRepetida(null)
    guardar({ confirmarRepetida: true })
  }
  const unidadDe = (r: RenglonRepetido) => {
    const renglon = purchaseOrder?.items.find(i => i.id === r.itemId)
    return renglon?.presentationName || formatUnitWithQuantity(r.cantidad, renglon?.unit ?? r.unidad, true)
  }
  // La versión anterior del panel guardaba en la pestaña su envío en duda para «Repetir». Esta versión ya no repite: al abrir la orden
  // con ese envío guardado avisa una vez «No supimos si se guardó» y lo suelta; la orden releída enseña si entró (Codex r14 #2, r19 #2).
  const envioViejo = venue?.id && poId ? `avoqado:recepcion-en-duda:${venue.id}:${poId}` : null
  const ordenVisible = purchaseOrderQuery.isSuccess && purchaseOrder?.id === poId
  useEffect(() => {
    if (!ordenVisible || !envioViejo) return
    try {
      if (sessionStorage.getItem(envioViejo) === null) return
      sessionStorage.removeItem(envioViejo)
    } catch {
      return
    }
    toast({
      variant: 'destructive',
      duration: AVISO_LARGO_MS,
      title: t('actions.receiveUnknownTitle'),
      description: t('actions.receiveUnknown'),
    })
  }, [ordenVisible, envioViejo, toast, t])
  const bloqueada = saveMutation.isPending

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
  // D56: «Recibir» sólo donde hay «Guardar» (los estados que acepta receive-delivery) y con permiso: en una cancelada, por
  // aprobar o rechazada se capturaba la cantidad y no había cómo guardarla.
  const puedeRecibir = can('inventory:update') && !['PENDING_APPROVAL', 'REJECTED', 'RECEIVED', 'CANCELLED'].includes(purchaseOrder.status)
  // hz:77bc0e80:D45: todavía no se le pide al proveedor. «Dañado» o «No se tramitará» la pasaban a «Recibida Parcialmente» y él nunca se
  // enteraba; el renglón que no se quiere se quita con «Editar» en el borrador.
  const sinPedir =
    purchaseOrder.status === PurchaseOrderStatus.DRAFT ||
    (purchaseOrder.status === PurchaseOrderStatus.APPROVED && !vieneDeUnaFactura(purchaseOrder))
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

  // Un borrador cancelado antes de enviarse nunca tuvo correo: ahí «sólo puedes reenviar mientras siga Enviada» confunde.
  const resend = veCostos && can('inventory:update') && !cancelledBeforeSending ? purchaseOrder.autoReorderResend : undefined
  const canResend = resend?.blockedReason === null && purchaseOrder.status === PurchaseOrderStatus.SENT
  // Esta confirmación ya no sirve (venció, cambió el correo, la orden ya no admite reenvío o ya no hay permiso): sólo queda cerrarla.
  const resendSoloCerrar =
    !canResend || resendError?.response?.status === 403 || CONFIRMACION_QUE_YA_NO_SIRVE.includes(resendError?.response?.data?.code ?? '')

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
        open={resendConfirmation?.venueId === venueId && resendConfirmation?.orderId === purchaseOrder.id && (canResend || resendEnDuda)}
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
          {(resendEmail.isError || resendEnDuda) && (
            <div role="alert" className="space-y-1 text-sm text-destructive">
              {resendEnDuda && <p>{t('autoReview.resendUnconfirmed')}</p>}
              {resendOffline ? (
                <p>{t('common:errors.offline')}</p>
              ) : resendEmail.isError && !esRespuestaDudosa(resendEmail.error) ? (
                <p>{resendError?.response?.data?.message || t('autoReview.emailServiceHelp')}</p>
              ) : null}
              {resend?.blockedReason && <p>{t(`autoReview.resendBlocked.${resend.blockedReason}`)}</p>}
            </div>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>{resendSoloCerrar ? t('common:close') : t('common:cancel')}</AlertDialogCancel>
            {!resendSoloCerrar && (
              <Button
                disabled={resendEmail.isPending}
                onClick={() => {
                  if (resendConfirmation) void resendLock(() => resendEmail.mutateAsync(resendConfirmation)).catch(() => undefined)
                }}
              >
                {resendEmail.isPending && <Loader2 className="animate-spin" aria-hidden="true" />}
                {resendEnDuda || resendOffline ? t('common:retry') : t('autoReview.resendEmail')}
              </Button>
            )}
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
              onSave={() => guardar()}
              isSaving={saveMutation.isPending}
              bloqueada={bloqueada}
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
            <CorreoAlProveedor key={`${purchaseOrder.venueId}:${purchaseOrder.id}`} purchaseOrder={purchaseOrder} />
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
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-semibold">{t('details.items')}</h3>
          {puedeRecibir && (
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
            {/* Mientras se guarda no se edita esta orden. Un fieldset deshabilitado apaga todos sus botones. */}
            <fieldset disabled={bloqueada} className="m-0 min-w-0 border-0 p-0">
              <Table ref={tablaDeArticulos} tabIndex={-1} data-tour="po-items-table">
                <TableHeader>
                  <TableRow className="hover:bg-transparent border-border/50">
                    <TableHead className="pl-8 py-5">{t('details.item')}</TableHead>
                    <TableHead className="text-right py-5">{t('details.quantity')}</TableHead>
                    {veCostos && <TableHead className="text-right py-5">{t('details.unitPrice')}</TableHead>}
                    {veCostos && <TableHead className="text-right py-5">{t('details.subtotal')}</TableHead>}
                    {veCostos && porRenglon && <TableHead className="text-right py-5">{t('details.tax')}</TableHead>}
                    <TableHead className="text-right w-[180px] py-5 pr-8">{t('details.status')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {displayItems.map(item => {
                    const itemId = item.originalItemId || item.id
                    // Lo cerrado se mide contra el renglón guardado: la fila partida trae sólo su parte de lo pedido.
                    const guardado = purchaseOrder.items.find(i => i.id === itemId)
                    const cerrado = guardado ? cerradoDelRenglon(guardado) : 0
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
                          {item.isSplitRemaining !== false && (
                            <AvisoYaPedido pedido={yaPedido(item)} orderBasePath={`${fullBasePath}/inventory/purchase-orders`} />
                          )}
                        </TableCell>
                        <TableCell className="text-right py-6">
                          {/* Comprado en presentación: se DEBE leer "50 cajas", no "50 piezas"
                            — quien recibe cuenta cajas, y ver la unidad base lo haría
                            capturar 50 huevos en vez de 50 cajas. */}
                          {item.quantityOrdered} {item.presentationName || formatUnitWithQuantity(item.quantityOrdered, item.unit, true)}
                          {/* «Cerrar lo que falta» bajó lo pedido a lo que llegó: se dice cuánto se pidió (hz:5e629f81:D1). */}
                          {item.isSplitRemaining !== true && cerrado > 0 && (
                            <span className="block text-xs text-muted-foreground">
                              {t('details.closedNote', { original: Number(guardado?.quantityOrderedOriginal), cerrado })}
                            </span>
                          )}
                        </TableCell>
                        {veCostos && <TableCell className="text-right py-6">{formatPrice(item.unitPrice, 8)}</TableCell>}
                        {veCostos && <TableCell className="text-right py-6 font-medium">{formatPrice(item.total)}</TableCell>}
                        {veCostos && porRenglon && (
                          <TableCell className="text-right py-6">{t(`wizard.ivaCompra.${ivaDelRenglon(item)}`)}</TableCell>
                        )}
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
                            puedeRecibir ? (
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
                            ) : (
                              <span className="text-sm text-muted-foreground">-</span>
                            )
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
                          ) : puedeRecibir ? (
                            <div className="flex items-center justify-end gap-2">
                              <Button variant="ghost" size="sm" className="underline" onClick={() => openReceiveDialog(item)}>
                                {t('actions.receive')}
                              </Button>
                              {!sinPedir && (
                                <DropdownMenu>
                                  <DropdownMenuTrigger asChild>
                                    <Button variant="ghost" size="icon" className="h-8 w-8">
                                      <MoreHorizontal className="h-4 w-4" />
                                    </Button>
                                  </DropdownMenuTrigger>
                                  <DropdownMenuContent align="end">
                                    {/* Cada uno guarda el «Ya recibidos» que se veía al marcarlo (hz:b269897f:D1). */}
                                    <DropdownMenuItem
                                      onClick={() =>
                                        setCambiosDeEstado(prev => ({
                                          ...prev,
                                          [item.id]: { estado: 'damaged', vi: Number(item.quantityReceived || 0) },
                                        }))
                                      }
                                    >
                                      {t('actions.markAsDamaged')}
                                    </DropdownMenuItem>
                                    <DropdownMenuItem
                                      onClick={() =>
                                        setCambiosDeEstado(prev => ({
                                          ...prev,
                                          [item.id]: { estado: 'not_processed', vi: Number(item.quantityReceived || 0) },
                                        }))
                                      }
                                    >
                                      {t('actions.markAsNotProcessed')}
                                    </DropdownMenuItem>
                                  </DropdownMenuContent>
                                </DropdownMenu>
                              )}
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
            {veCostos &&
              (() => {
                // Calculate adjusted totals based on item statuses
                const damagedItems = purchaseOrder.items.filter(item => localItemStatuses[item.id] === 'damaged')
                const notProcessedItems = purchaseOrder.items.filter(item => localItemStatuses[item.id] === 'not_processed')

                const damagedTotal = damagedItems.reduce((sum, item) => sum + parseFloat(item.total), 0)
                const notProcessedTotal = notProcessedItems.reduce((sum, item) => sum + parseFloat(item.total), 0)

                const removedTotal = damagedTotal + notProcessedTotal
                const hasRemovedItems = removedTotal > 0

                // D8: en una orden por renglón, el IVA de lo que queda se cuenta renglón por renglón con SU tasa (no subtotal × tasa
                // mezclada de la cabecera). Sin renglones quitados se enseña lo guardado: importes y filas por tasa del SERVIDOR.
                const lineasQueQuedan = hasRemovedItems
                  ? purchaseOrder.items.filter(item => !localItemStatuses[item.id])
                  : purchaseOrder.items
                const cuentaPorRenglon =
                  porRenglon && hasRemovedItems
                    ? totalesPorRenglon(
                        lineasQueQuedan.map(item => ({
                          cantidad: Number(item.quantityOrdered),
                          precio: Number(item.unitPrice),
                          iva: ivaDelRenglon(item),
                        })),
                        purchaseOrder.commissionRate,
                      )
                    : undefined
                const adjustedSubtotal = cuentaPorRenglon ? cuentaPorRenglon.subtotal : parseFloat(purchaseOrder.subtotal) - removedTotal
                // Con la misma cuenta que el SERVIDOR: cada parte al centavo y el total es su suma (D51 r3).
                const ajustados =
                  cuentaPorRenglon ?? totalesDeLaOrden(adjustedSubtotal, purchaseOrder.taxRate, purchaseOrder.commissionRate)
                const adjustedTaxAmount = ajustados.impuesto
                const adjustedCommission = ajustados.comision
                const adjustedTotal = ajustados.total

                // Filas del desglose: lo del SERVIDOR (o, si no las mandó, la misma cuenta aquí) y, con renglones quitados, la de los que quedan.
                const filasPorTasa = !porRenglon
                  ? []
                  : (cuentaPorRenglon?.porTasa ??
                    purchaseOrder.ivaPorTasa?.map(f => ({ tasa: Number(f.tasa), base: Number(f.base), impuesto: Number(f.importe) })) ??
                    totalesPorRenglon(
                      lineasQueQuedan.map(item => ({
                        cantidad: Number(item.quantityOrdered),
                        precio: Number(item.unitPrice),
                        iva: ivaDelRenglon(item),
                      })),
                    ).porTasa)
                // La fila de tasa 0 junta «Tasa 0 %» y «Exento», como el SERVIDOR: su nombre sale de los renglones de ese grupo.
                const deTasaCero = lineasQueQuedan.map(ivaDelRenglon).filter(iva => iva !== 'IVA_16')
                const etiquetaTasaCero =
                  deTasaCero.includes('IVA_0') && deTasaCero.includes('EXENTO')
                    ? t('details.zeroAndExempt')
                    : t(`wizard.ivaCompra.${deTasaCero.includes('EXENTO') ? 'EXENTO' : 'IVA_0'}`)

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
                        {porRenglon ? (
                          t('details.taxEstimated') // la tasa de la cabecera es una mezcla: no se enseña como si fuera una tasa real
                        ) : (
                          <>
                            {t('details.tax')}
                            {(Number(purchaseOrder.taxRate) !== 0 || parseFloat(purchaseOrder.taxAmount) === 0) &&
                              ` (${Number((purchaseOrder.taxRate * 100).toFixed(2))}%)`}
                          </>
                        )}
                      </span>
                      <span className="font-medium">{formatPrice(hasRemovedItems ? adjustedTaxAmount : purchaseOrder.taxAmount)}</span>
                    </div>
                    {filasPorTasa.length >= 2 && (
                      <div className="space-y-1 text-xs text-muted-foreground">
                        {filasPorTasa.map(fila => (
                          <p key={fila.tasa}>
                            {fila.tasa > 0
                              ? t('details.taxOnBase', {
                                  tasa: String(Number((fila.tasa * 100).toFixed(2))),
                                  base: formatPrice(fila.base),
                                  importe: formatPrice(fila.impuesto),
                                })
                              : t('details.zeroRateOnBase', { etiqueta: etiquetaTasaCero, base: formatPrice(fila.base) })}
                          </p>
                        ))}
                      </div>
                    )}

                    {purchaseOrder.commission && parseFloat(purchaseOrder.commission) > 0 && (
                      <div className="flex justify-between text-sm">
                        <span className="text-muted-foreground">Comisión ({(purchaseOrder.commissionRate * 100).toFixed(2)}%)</span>
                        <span className="font-medium">{formatPrice(hasRemovedItems ? adjustedCommission : purchaseOrder.commission)}</span>
                      </div>
                    )}

                    {/* D43 (Codex r3 #4): sólo donde el SERVIDOR acepta el cambio (borrador y enviada); antes se ofrecía y rebotaba. */}
                    {can('inventory:update') && tarifasEditables(purchaseOrder.status) && (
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
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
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
                    {/* Con la báscula abierta no se pregunta dos veces: «Usar» llena esta cantidad. */}
                    {!receiveItemDialog.pesando && (
                      <>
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
                            onChange={e => setReceiveItemDialog(prev => ({ ...prev, texto: e.target.value, pesada: undefined }))}
                          />
                          <span className="text-sm text-muted-foreground min-w-[80px] uppercase">{unidad(cuantos ?? 0)}</span>
                        </div>
                      </>
                    )}
                    <p className="text-xs text-muted-foreground">
                      {t('actions.receiveRemainingLabel')} {receiveItemDialog.maximo} {unidad(receiveItemDialog.maximo)}
                    </p>
                    {receiveItemDialog.pesada && !receiveItemDialog.pesando && (
                      <p className="text-xs text-muted-foreground">
                        {item?.presentationName && receiveItemDialog.kilos != null
                          ? t('actions.weigh.weighedBoxes', {
                              kilos: receiveItemDialog.kilos,
                              unit: formatUnitWithQuantity(receiveItemDialog.kilos, item.unit, true),
                            })
                          : t('actions.weigh.weighed', {
                              bruto: receiveItemDialog.pesada.bruto,
                              vacio: receiveItemDialog.pesada.empaqueVacio,
                            })}
                      </p>
                    )}
                    {ilegible && !receiveItemDialog.pesando && (
                      <p className="text-xs text-destructive">{t('actions.receiveInvalidQuantity')}</p>
                    )}
                    {excede && !receiveItemDialog.pesando && (
                      <div className="flex items-start gap-2 p-3 bg-destructive/10 border border-destructive/20 rounded-lg">
                        <p className="text-xs text-destructive">{t('actions.cannotExceedOrdered')}</p>
                      </div>
                    )}
                  </div>
                  {item &&
                    venue &&
                    receiveItemDialog.sePesa &&
                    (receiveItemDialog.pesando ? (
                      <PesarEnBascula
                        venueId={venue.id}
                        rawMaterialId={item.rawMaterialId}
                        unidadDelInsumo={item.rawMaterial?.unit}
                        unidadDelRenglon={item.unit}
                        etiquetaDeUnidad={
                          item.presentationName ? (cantidad: number) => formatUnitWithQuantity(cantidad, item.unit, true) : unidad
                        }
                        pendiente={receiveItemDialog.maximo}
                        cajas={
                          item.presentationName && Number(item.presentationFactor) > 0
                            ? { nombre: item.presentationName, factor: Number(item.presentationFactor) }
                            : undefined
                        }
                        onUsar={({ pesada, neto, kilos }) =>
                          setReceiveItemDialog(prev => ({ ...prev, texto: String(neto), pesada, kilos, pesando: false }))
                        }
                        onCerrar={() => setReceiveItemDialog(prev => ({ ...prev, pesando: false }))}
                      />
                    ) : (
                      <Button
                        type="button"
                        variant="outline"
                        className="w-full cursor-pointer"
                        data-tour="po-receive-weigh-open"
                        onClick={() => setReceiveItemDialog(prev => ({ ...prev, pesando: true }))}
                      >
                        <Scale className="mr-2 h-4 w-4" />
                        {t('actions.weigh.open')}
                      </Button>
                    ))}
                </div>
                <DialogFooter>
                  <Button variant="outline" onClick={() => setReceiveItemDialog({ open: false, item: null, texto: '', maximo: 0 })}>
                    {t('common:cancel')}
                  </Button>
                  {/* Con la báscula abierta, «Guardar» esperaría lo de arriba sin la pesada (Codex r5 #2): primero «Usar» o «No pesar». */}
                  {receiveItemDialog.pesando && (
                    <p className="mr-auto self-center text-xs text-muted-foreground">{t('actions.weigh.useFirst')}</p>
                  )}
                  <Button onClick={handleSaveReceiveDialog} disabled={excede || cuantos === null || receiveItemDialog.pesando}>
                    {t('actions.save')}
                  </Button>
                </DialogFooter>
              </>
            )
          })()}
        </DialogContent>
      </Dialog>

      <AlertDialog open={repetida !== null} onOpenChange={abierto => !abierto && setRepetida(null)}>
        {/* El foco entra a la ventana, no a un botón: un Enter sostenido sobre «Guardar» no activa nada aquí (Codex r21 #2). */}
        <AlertDialogContent
          data-tour="po-receive-repeated"
          className="max-h-[90dvh] overflow-y-auto"
          onOpenAutoFocus={e => {
            e.preventDefault()
            ;(e.currentTarget as HTMLElement | null)?.focus()
          }}
          onCloseAutoFocus={e => {
            const confirmo = confirmoRepetida.current
            confirmoRepetida.current = false
            if (confirmo || !tablaDeArticulos.current) return
            e.preventDefault()
            tablaDeArticulos.current.focus()
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>{t('actions.receiveRepeatedTitle')}</AlertDialogTitle>
            {/* La lista se desplaza sola y Safari no deja llegar con Tab a algo que sólo se desplaza: con `tabIndex` las flechas la
                recorren antes de llegar a los botones (Codex r24 #2). */}
            <AlertDialogDescription asChild>
              <div tabIndex={0} data-tour="po-receive-repeated-list" className="max-h-[50vh] space-y-2 overflow-y-auto">
                {(repetida ?? []).map(r => (
                  <p key={r.itemId}>
                    {t(r.por ? 'actions.receiveRepeatedLineBy' : 'actions.receiveRepeatedLine', {
                      cantidad: r.cantidad,
                      unidad: unidadDe(r),
                      item: r.nombre,
                      minutos: minutosDesde(r.recibidoEn),
                      hora: formatTime(r.recibidoEn),
                      por: r.por,
                    })}
                  </p>
                ))}
                <p>{t('actions.receiveRepeatedHint')}</p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('actions.receiveRepeatedBack')}</AlertDialogCancel>
            <AlertDialogAction onClick={sonOtras}>{t('actions.receiveRepeatedConfirm')}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Facturas del proveedor sobre esta orden. Comprueban lo cobrado contra lo pedido;
          nunca cambian el costo de la mercancía. */}
      {veCostos && venue?.id && poId && <InvoiceSection venueId={venue.id} purchaseOrderId={poId} renglonesEnCero={renglonesEnCero} />}
    </div>
  )
}
