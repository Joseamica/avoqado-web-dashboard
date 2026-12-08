import { useMemo, useState, useEffect, useReducer } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'

import { InvoiceSection } from './components/InvoiceSection'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useAuth } from '@/context/AuthContext'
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
import { getStatusBadgeColor } from '@/services/purchaseOrder.service'
import { useToast } from '@/hooks/use-toast'
import { useUnitTranslation } from '@/hooks/use-unit-translation'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { llaveNueva, useCandado } from '@/lib/llaveDeEnvio'
import {
  anotarEnvio,
  cantidadQueLlego,
  desenlaceDe,
  envioEnDuda,
  envioViajando,
  escucharViajes,
  mandando,
  faltaPorRecibir,
  llaveDeLaOrden,
  soltarEnvio,
  vueltaDe,
  ESTA_PESTANA,
  subtotalesPartidos,
  type Desenlace,
  type Envio,
  type RenglonDelEnvio,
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
// El SERVIDOR vio que otra entrega movió un renglón desde que se capturó (hz:b269897f:D1).
const cambioLaOrden = (error: any) => error?.response?.status === 409 && error.response.data?.code === 'RECEIVE_ORDER_CHANGED'
/** Lo que contestó el SERVIDOR con un 4xx (no un intermediario sin su cuerpo): se enseña tal cual. */
const motivoDe = (error: any): string | undefined => {
  const motivo = error?.response?.status < 500 ? error?.response?.data?.message : undefined
  return typeof motivo === 'string' && motivo ? motivo : undefined
}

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
  const [editingFees, setEditingFees] = useState({ taxRate: 0, commissionRate: 0 })

  // hz:a66e7173:D14 (founder 4-dic «A») · Lo que el usuario capturó y todavía no se guarda: CUÁNTOS LLEGARON AHORA de cada
  // renglón (nunca el total), y los cambios de estado (Dañado / No se tramitará). Sólo el usuario los borra («Deshacer», «Recibir
  // ninguno») o un guardado confirmado: una recarga de la orden no los toca (Codex r3 #5).
  // hz:b269897f:D1 · Cada uno guarda también el «Ya recibidos» que la pantalla enseñaba AL CAPTURARLO (`quantityReceivedBefore` /
  // `vi`), y una recarga tampoco lo cambia: si lo cambiara, el SERVIDOR aceptaría en silencio una captura hecha sobre otro número.
  const [porGuardar, setPorGuardar] = useState<Record<string, RenglonDelEnvio>>({})
  const [cambiosDeEstado, setCambiosDeEstado] = useState<Record<string, { estado: 'damaged' | 'not_processed'; vi: number }>>({})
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
  }>({ open: false, item: null, texto: '', maximo: 0 })

  // El envío en duda vive fuera del componente (sobrevive a salir y volver a la orden); esto sólo repinta cuando cambia.
  const [, repintar] = useReducer((n: number) => n + 1, 0)
  const orden = venue?.id && poId ? llaveDeLaOrden(venue.id, poId) : null
  // El envío se anota ANTES de mandarlo y cuenta como duda cuando esta pestaña ya no lo está mandando (QA con red lenta, 4-dic; Codex
  // r7 #2, r8 #1).
  const duda = orden ? envioEnDuda(orden) : undefined
  // Otra visita a la orden (la anterior, que siguió guardando) todavía manda su envío: nada se captura ni se repite hasta que termine
  // (hz:b269897f:D1, Codex r9 #1). Al terminar, repinta.
  const otraVisitaGuardando = !!orden && envioViajando(orden)
  const candado = useCandado()
  const { user } = useAuth()

  // Fetch purchase order
  const purchaseOrderQuery = useQuery({
    queryKey: ['purchase-order', venue?.id, poId],
    // Una respuesta que no es ESTA orden (un portal con 200) cuenta como fallo y no reemplaza la orden en pantalla (Codex r5 #5).
    // La lectura lleva la vuelta de la orden de cuando SALIÓ: si mientras viajaba se resolvió un envío, ya nació vieja (Codex r11 #3).
    queryFn: async () => {
      const vuelta = orden ? vueltaDe(orden) : 0
      const respuesta = await purchaseOrderService.getPurchaseOrder(venue!.id, poId!)
      if (respuesta?.data?.id !== poId) throw new Error('La respuesta no es la orden')
      return { ...respuesta, vuelta }
    },
    enabled: !!venue && !!poId,
  })
  useEffect(() => escucharViajes(repintar), [])
  // Lo que se enseña es de antes de que se resolviera el último envío de la orden (en esta visita, en otra o en otra pestaña): no se
  // captura sobre ello hasta tener la orden leída después (Codex r10 #4 y r11 #3). Si la lectura falla, se dice y se ofrece reintentar.
  const ordenVieja = !!orden && !!purchaseOrderQuery.data && (purchaseOrderQuery.data.vuelta ?? 0) < vueltaDe(orden)
  const { data: response, isLoading } = purchaseOrderQuery

  const purchaseOrder = response?.data

  // Lo que se pinta: lo guardado + lo que llegó ahora y falta guardar. Con un envío en duda sólo lo guardado (Codex r4 #6): si el
  // envío sí entró, la orden recargada ya lo trae y sumarlo otra vez pintaría el doble.
  const pendientes = useMemo<Record<string, number>>(
    () => Object.fromEntries((duda ? duda.items : Object.values(porGuardar)).map(i => [i.itemId, i.receivedQuantity])),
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
          !duda && item.id in cambiosDeEstado ? cambiosDeEstado[item.id].estado : estadoGuardado(item.receiveStatus),
        ]),
      ),
    [purchaseOrder?.items, cambiosDeEstado, duda],
  )
  const estadosPorGuardar = (purchaseOrder?.items ?? []).flatMap(item => {
    const nuevo = localItemStatuses[item.id]
    if (nuevo === estadoGuardado(item.receiveStatus) || nuevo === null) return []
    const receiveStatus = nuevo === 'damaged' ? PurchaseOrderItemStatus.DAMAGED : PurchaseOrderItemStatus.NOT_PROCESSED
    const cuerpo = { receiveStatus, quantityReceived: 0, quantityReceivedBefore: cambiosDeEstado[item.id]?.vi }
    return [{ itemId: item.id, nombre: nombreDelRenglon(item), cuerpo }]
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
    mutationFn: (fees: { taxRate?: number; commissionRate?: number }) =>
      purchaseOrderService.updatePurchaseOrderFees(venue!.id, poId!, fees),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['purchase-order', venue?.id, poId] })
      queryClient.invalidateQueries({ queryKey: ['purchase-orders', venue?.id] })
      toast({ description: t('actions.updateFeesSuccess') })
      setEditFeesOpen(false)
    },
    onError: (error: any) => {
      toast({
        description: error.response?.data?.message || t('actions.updateFeesError'),
        variant: 'destructive',
      })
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
    const { id: itemId, quantityReceived } = receiveItemDialog.item
    setPorGuardar(prev => ({
      ...prev,
      [itemId]: {
        itemId,
        receivedQuantity: sumar(prev[itemId]?.receivedQuantity ?? 0, cuantos),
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
    purchaseOrder.items.forEach(item => {
      if (estadoGuardado(item.receiveStatus)) return
      const visto = Number(item.quantityReceived || 0)
      const falta = faltaPorRecibir(Number(item.quantityOrdered), visto)
      if (falta > 0) todo[item.id] = { itemId: item.id, receivedQuantity: falta, quantityReceivedBefore: visto }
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
        const items = Object.values(porGuardar)
        if (items.length) {
          envio = { llave: llaveNueva(), items, pestana: ESTA_PESTANA, ...(user?.firstName ? { quien: user.firstName } : {}) }
          // Sin el número guardado no se manda (hz:b269897f:D1, Codex r6 #2): la captura se queda para intentarlo otra vez.
          if (!anotarEnvio(orden!, envio)) throw new Error(t('actions.receiveCannotStore'))
        }
      }
      const pedidos = previo ? [] : estadosPorGuardar
      // Nada que mandar (un «Repetir» que quedó pintado cuando otra visita a la orden ya resolvió el envío): no se dice «recibido»
      // (hz:b269897f:D1, Codex r7 #2).
      if (!envio && !pedidos.length) {
        void purchaseOrderQuery.refetch()
        return { nada: true as const }
      }
      // Primero lo que llegó y después Dañado / No se tramitará: el PUT recalcula el estado de la orden al final con todos los
      // renglones, y un «Dañado» guardado antes podía cerrar la orden y hacer rechazar el envío (Codex r4 #1 y #3: ya no hay un
      // recálculo aparte desde el panel; cada petición deja la orden calculada dentro de su transacción).
      const [resultadoEnvio] = await Promise.allSettled([
        envio
          ? mandando(envio.llave, () => purchaseOrderService.recibirEnvio(venue!.id, poId!, envio!.items, envio!.llave))
          : Promise.resolve(null),
      ])
      const errorDelEnvio = resultadoEnvio.status === 'rejected' ? resultadoEnvio.reason : null
      let desenlace: Desenlace | null = null
      if (envio) {
        desenlace = desenlaceDe(
          resultadoEnvio.status === 'fulfilled' ? { ok: true, data: resultadoEnvio.value } : { ok: false, error: resultadoEnvio.reason },
          !!previo,
        )
        // Un rechazo del SERVIDOR prueba que no entró nada, también «La orden cambió»: el número se suelta ya, aunque ALMACÉN salga de
        // la orden antes de que termine la recarga (hz:b269897f:D1, Codex r6 #1).
        // En duda el envío se queda guardado: al dejar de viajar, es lo único que se puede «Repetir».
        if (desenlace !== 'DUDA') soltarEnvio(orden!, envio.llave)
        // Si el SERVIDOR sí contestó (un 401 o 403 tras la duda), el motivo se guarda con el envío: el 401 lleva a «Iniciar sesión» y un
        // aviso que se va solo se perdería (Codex r12 #6).
        else {
          const motivo = motivoDe(errorDelEnvio)
          if (motivo && envioEnDuda(orden!)?.llave === envio.llave) anotarEnvio(orden!, { ...envio, motivo })
        }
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
      const porRenglon = estados.map((c, i) => ({ ...c, resultado: resultados[i] }))
      // hz:b269897f:D1 · «La orden cambió» en lo que llegó: otra persona movió la orden desde que se capturó y NO entró nada. Se borra
      // TODA la captura de esta recepción y ALMACÉN vuelve a teclear sobre la orden al día (como NetSuite y Business Central: rechazar
      // y volver a capturar). Conservar una parte dejaba esquinas en cada ronda (Codex r4-r6). Si lo rechazado fue sólo un «Dañado»
      // / «No se tramitará», lo que llegó sí entró: se borra lo marcado en ESE renglón y se dice por renglón (Codex r7 #1).
      const laOrdenCambio = desenlace === 'RECHAZADO' && cambioLaOrden(errorDelEnvio)
      const nombres = new Map((purchaseOrder?.items ?? []).map(item => [item.id, nombreDelRenglon(item)]))
      const recibidos = envio && desenlace === 'GUARDADO' ? envio.items.map(i => nombres.get(i.itemId) ?? i.itemId) : []
      return { envio, desenlace, errorDelEnvio, porRenglon, recargo, laOrdenCambio, recibidos }
    },
    onSuccess: resultado => {
      repintar()
      if ('nada' in resultado) {
        toast({ description: t('actions.receiveNothingPending') })
        return
      }
      const { envio, desenlace, errorDelEnvio, porRenglon, recargo, laOrdenCambio, recibidos } = resultado
      const guardados = porRenglon.filter(r => r.resultado.status === 'fulfilled')
      const renglonCambio = porRenglon.filter(r => r.resultado.status === 'rejected' && cambioLaOrden(r.resultado.reason))
      if (laOrdenCambio) {
        setPorGuardar({})
        setCambiosDeEstado({})
      } else {
        // Sólo la pestaña que armó el envío borra su captura: otra pestaña que repitió el envío de otra persona conserva lo suyo, que
        // es otra entrega (Codex r12 #2).
        if (envio && desenlace === 'GUARDADO' && envio.pestana === ESTA_PESTANA) {
          setPorGuardar(prev => {
            const resto = { ...prev }
            envio.items.forEach(i => delete resto[i.itemId])
            return resto
          })
        }
        if (guardados.length || renglonCambio.length) {
          setCambiosDeEstado(prev => {
            const resto = { ...prev }
            ;[...guardados, ...renglonCambio].forEach(r => delete resto[r.itemId])
            return resto
          })
        }
      }
      const lineaDeRenglon = (nombre: string, error: any) =>
        !error?.response
          ? t('actions.receiveUnknownItem', { item: nombre })
          : t('actions.receiveFailedItem', { item: nombre, reason: error.response.data?.message || t('actions.receiveError') })
      const fallas = [
        ...(desenlace === 'RECHAZADO' ? [errorDelEnvio?.response?.data?.message || t('actions.receiveError')] : []),
        ...porRenglon.flatMap(r => (r.resultado.status === 'rejected' ? [lineaDeRenglon(r.nombre, r.resultado.reason)] : [])),
        ...(laOrdenCambio ? [t('actions.receiveOrderChanged')] : []),
        ...(renglonCambio.length ? [t('actions.receiveItemsChanged')] : []),
      ]
      const seGuardo = [...recibidos, ...guardados.map(r => r.nombre)]
      const recarga = t(recargo ? 'actions.receiveReloaded' : 'actions.receiveReloadFailed')
      if (fallas.length) {
        toast({
          variant: 'destructive',
          title: t('actions.receiveError'),
          description: [
            ...(seGuardo.length ? [t('actions.receiveSavedItems', { items: seGuardo.join(', ') })] : []),
            ...fallas,
            recarga,
          ].join('\n'),
        })
        return
      }
      // En duda no hay aviso que se vaya solo: lo dice el recuadro con «Repetir», que se queda. Si el SERVIDOR sí contestó (un 401 o 403
      // tras la duda, que no prueba nada del primer envío), se dice qué contestó (Codex r10 #6).
      if (desenlace === 'DUDA') {
        const motivo = motivoDe(errorDelEnvio)
        if (motivo)
          toast({
            variant: 'destructive',
            title: t('actions.receiveError'),
            description: t('actions.receiveKeptWithReason', { reason: motivo }),
          })
        return
      }
      toast(recargo ? { description: t('actions.receiveSuccess') } : { description: [t('actions.receiveSuccess'), recarga].join('\n') })
    },
    // Sólo llega aquí lo que truena antes de mandar (el navegador no dejó guardar el envío): nada salió y la captura se queda.
    onError: (error: Error) => {
      toast({ variant: 'destructive', title: t('actions.receiveError'), description: error.message })
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['purchase-orders', venue?.id] })
      queryClient.invalidateQueries({ queryKey: ['inventory-summary', venue?.id] })
    },
  })
  const guardar = () => {
    if (!orden) return
    // El error ya lo enseña `onError`; aquí sólo se evita la promesa rechazada sin atender.
    candado(() => saveMutation.mutateAsync()).catch(() => {})
  }
  // El guardado de esta visita espera su propia recarga; lo demás (otra visita, otra pestaña, volver a la orden) recarga aquí.
  const { isFetching: leyendo, isError: noSeLeyo, refetch: leerOrden } = purchaseOrderQuery
  useEffect(() => {
    if (ordenVieja && !leyendo && !noSeLeyo && !saveMutation.isPending) void leerOrden()
  }, [ordenVieja, leyendo, noSeLeyo, saveMutation.isPending, leerOrden])
  const otraVisitaOcupada = otraVisitaGuardando || ordenVieja
  const bloqueada = saveMutation.isPending || !!duda || otraVisitaOcupada
  // Si la orden se bloquea con «¿Cuántos llegaron ahora?» abierto, el diálogo se cierra: lo tecleado partía del «Recibido» de antes y
  // saldría «La orden cambió» (Codex r12 #3). Al leer la orden otra vez, se vuelve a abrir sobre lo nuevo.
  useEffect(() => {
    if (bloqueada) setReceiveItemDialog(prev => (prev.open ? { open: false, item: null, texto: '', maximo: 0 } : prev))
  }, [bloqueada])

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
  const openEditFees = () => {
    if (purchaseOrder) {
      setEditingFees({
        taxRate: purchaseOrder.taxRate * 100,
        commissionRate: purchaseOrder.commissionRate * 100,
      })
      setEditFeesOpen(true)
    }
  }

  // Save fees
  const handleSaveFees = () => {
    updateFeesMutation.mutate({
      taxRate: editingFees.taxRate / 100,
      commissionRate: editingFees.commissionRate / 100,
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
              bloqueada={!!duda || otraVisitaOcupada}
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
        {otraVisitaOcupada && !saveMutation.isPending && !duda && (
          <Alert>
            <AlertDescription className="flex flex-wrap items-center gap-2">
              {otraVisitaGuardando || leyendo || !noSeLeyo ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{t(otraVisitaGuardando ? 'actions.receiveStillSaving' : 'actions.receiveReloading')}</span>
                </>
              ) : (
                <>
                  <span>{t('actions.receiveReloadFailedBanner')}</span>
                  <Button size="sm" variant="outline" onClick={() => void leerOrden()}>
                    {t('actions.receiveReloadRetry')}
                  </Button>
                </>
              )}
            </AlertDescription>
          </Alert>
        )}
        {duda && (
          <Alert variant="destructive">
            <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p>{duda.motivo ? t('actions.receiveKeptWithReason', { reason: duda.motivo }) : t('actions.receiveUnknownBanner')}</p>
                {duda.quien && <p className="text-xs">{t('actions.receiveCapturedBy', { name: duda.quien })}</p>}
              </div>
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
              const adjustedTaxAmount = adjustedSubtotal * purchaseOrder.taxRate
              const adjustedCommission = adjustedSubtotal * purchaseOrder.commissionRate
              const adjustedTotal = adjustedSubtotal + adjustedTaxAmount + adjustedCommission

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
                        ` (${(purchaseOrder.taxRate * 100).toFixed(0)}%)`}
                    </span>
                    <span className="font-medium">{formatPrice(hasRemovedItems ? adjustedTaxAmount : purchaseOrder.taxAmount)}</span>
                  </div>

                  {purchaseOrder.commission && parseFloat(purchaseOrder.commission) > 0 && (
                    <div className="flex justify-between text-sm">
                      <span className="text-muted-foreground">Comisión ({(purchaseOrder.commissionRate * 100).toFixed(2)}%)</span>
                      <span className="font-medium">{formatPrice(hasRemovedItems ? adjustedCommission : purchaseOrder.commission)}</span>
                    </div>
                  )}

                  <div className="flex items-center justify-end">
                    <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={openEditFees}>
                      <Edit className="w-3 h-3 mr-1" />
                      {t('actions.editFees')}
                    </Button>
                  </div>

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
              <Input
                id="taxRate"
                type="number"
                step="0.01"
                min="0"
                max="100"
                value={editingFees.taxRate}
                onChange={e => setEditingFees({ ...editingFees, taxRate: parseFloat(e.target.value) || 0 })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="commissionRate">{t('actions.commissionRate')}</Label>
              <Input
                id="commissionRate"
                type="number"
                step="0.01"
                min="0"
                max="100"
                value={editingFees.commissionRate}
                onChange={e => setEditingFees({ ...editingFees, commissionRate: parseFloat(e.target.value) || 0 })}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditFeesOpen(false)}>
              {t('common:cancel')}
            </Button>
            <Button onClick={handleSaveFees} disabled={updateFeesMutation.isPending}>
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
                        onChange={e => setReceiveItemDialog(prev => ({ ...prev, texto: e.target.value }))}
                      />
                      <span className="text-sm text-muted-foreground min-w-[80px] uppercase">{unidad(cuantos ?? 0)}</span>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {t('actions.receiveRemainingLabel')} {receiveItemDialog.maximo} {unidad(receiveItemDialog.maximo)}
                    </p>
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
                  <Button onClick={handleSaveReceiveDialog} disabled={excede || bloqueada}>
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
