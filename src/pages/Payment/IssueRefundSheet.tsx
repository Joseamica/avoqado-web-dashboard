/**
 * Issue Refund modal — Square-style.
 *
 * Two tabs:
 *   - "Reembolsar artículos"    multi-step: items → restock → confirm
 *   - "Reembolsos por importe"  single step: amount + reason
 *
 * Lives in pages/Payment because today it's only opened by the payment drawer.
 */

import api from '@/api'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ToastAction } from '@/components/ui/toast'
import { NoCerrarMientras } from '@/components/ui/no-cerrar-mientras'
import { useToast } from '@/hooks/use-toast'
import { Currency } from '@/utils/currency'
import { useVenueDateTime } from '@/utils/datetime'
import { importeIlegible, leerImporte } from '@/utils/leerNumero'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Minus, Plus, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { textoDelServidorEnIdioma } from '@/pages/GiftCards/giftCardText'
import { quedoEnDuda } from '@/pages/Commissions/envioUnico'
import { esFolioDeOtraOperacion, useCandado, useLlaveDeLaVentana } from '@/lib/llaveDeEnvio'
import {
  mandarConLlave,
  ponerDuda,
  pudoSeguirEnCamino,
  quedoSinRespuesta,
  quitarDuda,
  sigueEnCamino,
  useDuda,
} from '@/pages/OnlineOrdering/lib/devolucionEnDuda'
import { paqueteDelFolioKey } from '@/services/creditPackFolio.service'
import { refundPaymentToCard, type PaymentCardRefund } from '@/services/payment.service'
import type { CreditoAlDevolver } from '@/types/onlineOrdering'
import type { CasoDelReembolso } from './casoDelReembolso'
import { etiquetaDeMetodo } from './etiquetaDeMetodo'
import { codigoDelError, desenlace, faltaAnotar, releerElCobro, textoDelRechazo } from './reembolsoALaTarjeta'
import { lineRefundAmount, lineRefundServiceCharge, type RefundableItem } from './refundAmount'
import { cabeEnCentavos, propinaMarcadaPorDefecto, propinaQueCabe } from './refundTip'

type Tab = 'items' | 'amount'
type ItemStep = 'select' | 'restock' | 'confirm'
type Reason = 'RETURNED_GOODS' | 'ACCIDENTAL_CHARGE' | 'CANCELLED_ORDER' | 'FRAUDULENT_CHARGE' | 'OTHER'

/** Una parte de la devolución: lo que sale de un cobro de la cuenta. */
interface ParteDelReembolso {
  paymentId: string
  saleCents: number
  tipCents: number
  method: string
  /** El nombre propio de la forma de pago; sin él, el de siempre de `method`. */
  label: string | null
  refundToGiftCardBalance: boolean
  /** Sale de la gaveta: el efectivo y un vale que el negocio cuenta como efectivo. Un SERVIDOR anterior no lo manda. */
  fromDrawer?: boolean
}

const saleDeLaCaja = (p: ParteDelReembolso) => p.fromDrawer ?? p.method === 'CASH'

interface TarjetaDevuelta {
  paymentId: string
  state: 'OPEN' | 'RETURNED'
  saleCents: number
  tipCents: number
  /** Cabe en lo elegido: el punto de venta puede sacar sólo lo que falta. Si no cabe, no falta nada. */
  fits: boolean
  refundPaymentId?: string
  returnedAt?: string
  last4?: string | null
}

/** Lo que contesta `refund/preview`: `parts` es `null` si no se puede repartir (`reason` dice por qué). */
interface VistaDelReparto {
  parts: ParteDelReembolso[] | null
  reason?: 'NOT_PAID' | 'NEEDS_TERMINAL' | 'NOT_ENOUGH' | 'ALL_RETURNED'
  missingCents?: number
  /** Tarjetas de la terminal de esta cuenta. El panel no abre terminales: sólo avisa de lo que ya devolvieron (`RETURNED`). */
  terminalCards?: TarjetaDevuelta[]
  tipAvailableCents: number
  tipDefault: boolean
}

/** hz:866db0a4:D5 · Hay otro reembolso de este cobro que la ventana no enseña: se cierra para revisarlo en el detalle y decidir otra vez. */
const HAY_OTRO = new Set(['CARD_REFUND_IN_PROGRESS', 'PACK_NEW_REFUND', 'CARD_REFUND_REVERSAL_OPEN'])
/** hz:866db0a4:D5 · A la tarjeta ya no se puede, no salió dinero: sólo queda anotarlo. */
const SOLO_QUEDA_ANOTAR = new Set(['EXTERNAL_REFUND_DETECTED', 'CHARGED_WITH_OTHER_STRIPE_ACCOUNT', 'NOT_REFUNDABLE_TO_CARD'])
/** hz:866db0a4:D5 · Lo que se mandó y todavía no se sabe en qué quedó: su llave y los reembolsos que se veían entonces. */
type EnDuda = { attempt: { key: string }; vistas: string[] }

interface IssueRefundSheetProps {
  venueId: string
  paymentId: string
  /** Total refundable amount in decimal (payment total minus already-refunded) */
  maxRefundable: number
  /** Method label shown in the "Reembolsar a" row (e.g. "Efectivo") */
  methodLabel: string
  /** Order items available to refund; omit or pass [] to disable the items tab */
  orderItems?: RefundableItem[]
  /** Venue name shown in the restock step */
  venueName?: string
  /**
   * Original payment's tip amount (decimal). Used to drive the "Incluir
   * propina" toggle on amount-refunds. Pass 0 or omit when the payment had no
   * tip — the toggle is then hidden and the refund always targets the sale
   * portion.
   */
  paymentTipAmount?: number
  /**
   * Venta (sin propina) que aún se puede devolver, en decimal: importe del cobro menos lo ya
   * reembolsado (sólo reembolsos COMPLETED), topada además por el total restante (`maxRefundable`):
   * un acumulado histórico sin filas baja el total, no el reparto. Decide si la casilla «Incluir
   * propina» del reembolso por artículos arranca marcada (los artículos cubren toda la venta que queda).
   */
  remainingSaleAmount?: number
  /**
   * Propina que aún se puede devolver, en decimal (propina del cobro menos lo ya reembolsado), topada
   * también por el total restante (`maxRefundable`). Es el máximo que se manda como `tipRefundCents` en
   * el reembolso por artículos: la hoja lo recorta otra vez con lo que queda del total tras los
   * artículos (`propinaQueCabe`). Con 0 la casilla se oculta.
   */
  remainingTipAmount?: number
  /**
   * Liga al detalle de la cuenta del pago. Un cobro de pedido en línea con tarjeta se devuelve desde ahí («Devolver a la
   * tarjeta»): el servidor responde `409 ONLINE_ORDER_REFUND_VIA_ONLINE_ORDERS` y el aviso lleva esta liga.
   */
  orderHref?: string
  /**
   * hz:801a9cf9:D2 · La cuenta tiene otros cobros: el SERVIDOR reparte lo que se devuelve por productos entre ellos (`refund/preview`).
   * `si-no-cabe`: este cobro es de tarjeta en la terminal; lo que cabe en él se registra como siempre, sin tocar los demás.
   */
  repartible?: 'siempre' | 'si-no-cabe'
  /** La dirección de los cobros: si todo salió de otro, el aviso lleva a él. */
  cobrosHref?: string
  /**
   * hz:433063d4:D18 · En el cobro de una venta con paquete: lo más que se puede devolver de la venta SIN «Devolver paquete» (pesos), del folio
   * (`topeSinPaqueteCents`). Sin él (SERVIDOR anterior, o sin `payments:read`), el máximo es el de siempre.
   */
  topeSinPaquete?: number
  /** La cuenta del cobro: con ella, al reembolsar o al rechazarse el dinero del paquete, el tope se vuelve a leer del folio. */
  orderId?: string
  /** El tope del paquete aún se está leyendo (`cargando`) o no se pudo leer (`fallo`): «por importe» queda apagado, nunca con el máximo sin tope. */
  topeSinLeer?: 'cargando' | 'fallo'
  onReintentarTope?: () => void
  /** Se cobró con tarjeta: aquí sólo se anota, y la ventana lo dice (hz:866db0a4:D2). Sin él, los textos de siempre. */
  caso?: CasoDelReembolso
  /** hz:866db0a4:D5 · Liga de pago con Stripe: si el SERVIDOR dice que puede, se ofrece «A su tarjeta». Sin él, la ventana queda como siempre. */
  cardRefund?: PaymentCardRefund
  /** Los reembolsos de este cobro que se ven ahora (ids). La ventana se queda con los de cuando se abrió. */
  reembolsosVistos?: string[]
  /** hz:801a9cf9:D2 · Las devoluciones de TODA la cuenta que se ven ahora (ids). Igual: la ventana se queda con las de cuando se abrió. */
  devolucionesDelFolio?: string[]
  open: boolean
  onOpenChange: (open: boolean) => void
  onRefunded: () => void
}

export function IssueRefundSheet({
  venueId,
  paymentId,
  maxRefundable,
  methodLabel,
  orderItems = [],
  venueName,
  paymentTipAmount = 0,
  remainingSaleAmount = 0,
  remainingTipAmount = 0,
  orderHref,
  repartible,
  cobrosHref,
  topeSinPaquete,
  orderId,
  topeSinLeer,
  onReintentarTope,
  caso: comoSeCobro,
  cardRefund,
  reembolsosVistos,
  devolucionesDelFolio,
  open,
  onOpenChange,
  onRefunded,
}: IssueRefundSheetProps) {
  const { t } = useTranslation('payment')
  const { t: tCommon } = useTranslation('common')
  const { t: tGiftCards } = useTranslation('giftCards')
  const { toast } = useToast()
  const queryClient = useQueryClient()
  // hz:433063d4:D18: el renglón de un paquete no se devuelve por renglones; su dinero está apartado y sale con «Devolver paquete».
  const lineas = useMemo(() => orderItems.filter(i => !i.creditPackId), [orderItems])
  const conPaquete = lineas.length !== orderItems.length
  // hz:f240839f:D1: en un pedido en línea pagado en la caja, si lo que pagó con su paquete vuelve solo. Se lee al abrir (el pedido pudo salir
  // a la barra con el pago en pantalla). Mientras llega, si falla o con un servidor anterior, no se dice nada y se reembolsa igual.
  const { data: credito } = useQuery({
    queryKey: ['refunds', paymentId, 'credito'],
    queryFn: async (): Promise<CreditoAlDevolver | null> =>
      (await api.get(`/api/v1/dashboard/venues/${venueId}/payments/${paymentId}/refunds`)).data.credito ?? null,
    enabled: open,
  })

  const [tab, setTab] = useState<Tab>('amount')
  const [itemStep, setItemStep] = useState<ItemStep>('select')
  const [selectedItemIds, setSelectedItemIds] = useState<Set<string>>(new Set())
  /** Per-line refund quantity; set when the line is selected, defaults to full qty. */
  const [refundQtyByItem, setRefundQtyByItem] = useState<Record<string, number>>({})
  const [restockItemIds, setRestockItemIds] = useState<Set<string>>(new Set())
  const [amountStr, setAmountStr] = useState('')
  const [reason, setReason] = useState<Reason | ''>('')
  // "Include tip in the refund" toggle. Only surfaced when the payment had a
  // tip. ON → backend default (proportional split). OFF → send tipRefundCents=0
  // so the refund pulls 100% from the sale portion and the staff tip stays.
  const [includeTip, setIncludeTip] = useState(true)
  /** Por importe y con la casilla marcada, el SERVIDOR reparte el importe entre la venta y la propina. */
  const repartePropina = tab === 'amount' && paymentTipAmount > 0 && includeTip
  // Repartido, reembolsar sólo lo que vale la venta la deja incompleta: ahí la condición pide también la propina.
  const creditoTexto = credito
    ? t(`refund.credito.${credito === 'REGRESA' && repartePropina ? 'REGRESA_CON_PROPINA' : credito}`, { defaultValue: '' })
    : ''
  // «Por importe» topa en lo que sale SIN tocar el dinero del paquete: la venta que queda (hasta el tope del paquete) más, con la casilla
  // marcada, la propina que queda (el servidor manda a la propina lo que pase de la venta). El tope del folio es sólo de venta.
  const ventaSinPaquete = conPaquete && topeSinPaquete != null ? Math.min(remainingSaleAmount, Math.max(0, topeSinPaquete)) : undefined
  const maxPorImporte =
    ventaSinPaquete === undefined
      ? maxRefundable
      : Math.min(maxRefundable, ventaSinPaquete + (repartePropina ? remainingTipAmount : 0))
  const sinTope = conPaquete && topeSinLeer !== undefined
  // Casilla «Incluir propina» del reembolso POR ARTÍCULOS. null = el cajero aún no la tocó (manda el
  // valor por defecto); true/false = su elección, que se respeta hasta cerrar la hoja.
  const [itemsTipManual, setItemsTipManual] = useState<boolean | null>(null)
  // hz:866db0a4:D5: a dónde va el dinero. «Sólo anotarlo» es la ventana de siempre, con sus avisos (`caso`).
  const [destino, setDestino] = useState<'CARD' | 'RECORD'>('CARD')
  /**
   * Lo que se decidió AL ABRIR: el detalle se relee solo, y si el banco regresa otro mientras tanto, el botón no puede pasar de «Reembolsar»
   * a «Anotar» sin que nadie lo toque (el SERVIDOR lo rechaza y dice por qué).
   */
  const alAbrir = { open, ids: reembolsosVistos ?? [], delFolio: devolucionesDelFolio, aLaTarjeta: !!cardRefund?.available }
  const [vistos, setVistos] = useState(alAbrir)
  if (open !== vistos.open) setVistos(alAbrir)
  const seOfreceLaTarjeta = !!cardRefund && vistos.aLaTarjeta
  const aSuTarjeta = seOfreceLaTarjeta && destino === 'CARD'
  const caso = aSuTarjeta ? undefined : comoSeCobro
  /** Stripe no completó uno y no deja mandar otro a esa tarjeta. Si el banco lo regresó y falta registrar cómo se lo devuelven, eso va primero. */
  const hayUno = (...estados: string[]) => !!cardRefund && !cardRefund.available && cardRefund.refunds.some(r => estados.includes(r.status))
  const avisoDeRebote = hayUno('REVERSED')
    ? 'refund.card.reversalOpen'
    : hayUno('RESOLVED', 'FAILED')
      ? 'refund.card.reversalClosed'
      : undefined
  /** Por qué a la tarjeta no se puede (texto del SERVIDOR), con su botón para pasar a «Sólo anotarlo». */
  const [noSePuede, setNoSePuede] = useState<{ texto: string; faltaAnotar?: number } | null>(null)
  /** Si el SERVIDOR dijo cuánto regresó ya por su Stripe, se anota eso: con lo que había en la ventana se anotaría de más. */
  const pasarASoloAnotar = () => {
    setDestino('RECORD')
    if (!noSePuede?.faltaAnotar) return
    setTab('amount')
    setAmountStr(noSePuede.faltaAnotar.toFixed(2))
  }

  useEffect(() => {
    if (open) {
      setTab(lineas.length > 0 ? 'items' : 'amount')
      setItemStep('select')
      setSelectedItemIds(new Set())
      setRefundQtyByItem({})
      setRestockItemIds(new Set())
      setAmountStr('')
      setReason('')
      setIncludeTip(true)
      setItemsTipManual(null)
      setDestino('CARD')
      setNoSePuede(null)
    }
  }, [open, lineas.length])

  // «Por importe»: UNA cantidad, ya en centavos cerrados, para el máximo, el botón y lo que se manda. Ilegible o vacío = 0 (botón apagado).
  const parsedAmount = Math.round((leerImporte(amountStr) ?? 0) * 100) / 100

  // Items tab computed
  // Lo que otra caja ya devolvió deja de contar al releer el pago: con cantidad 0 el SERVIDOR rechazaría también lo demás.
  const selectedItems = useMemo(
    () => lineas.filter(i => selectedItemIds.has(i.id) && i.quantity > (i.priorRefundedQty ?? 0)),
    [lineas, selectedItemIds],
  )
  const remainingQty = (item: RefundableItem) =>
    Math.max(0, item.quantity - (item.priorRefundedQty ?? 0))
  /** Effective refund quantity for a selected line (default: all remaining). */
  const effectiveQty = (item: RefundableItem) =>
    Math.min(refundQtyByItem[item.id] ?? remainingQty(item), remainingQty(item))
  const itemsRefundAmount = useMemo(() => {
    // Lo que devolverá el servidor, al centavo: su mismo reparto por pieza ($10 / 3 =
    // 3.34 + 3.33 + 3.33), empezando en la pieza que sigue a lo ya devuelto.
    const sum = selectedItems.reduce((s, i) => s + lineRefundAmount(i, effectiveQty(i)), 0)
    return Math.round(sum * 100) / 100
  }, [selectedItems, refundQtyByItem])
  const restockableItems = useMemo(
    () => selectedItems.filter(i => !!i.trackInventory && !!i.productId),
    [selectedItems],
  )
  /**
   * D1 (founder 13-nov: «A, una ventana = un folio»): la llave del reembolso nace al abrir esta hoja y se queda mientras siga
   * abierta. Reintentar aquí tras quedar en duda va con la misma llave (el servidor no hace otro); un éxito confirmado la estrena;
   * cerrar y volver a abrir es otra operación. Un candado frena el doble clic del mismo instante. Ver `@/lib/llaveDeEnvio`.
   */
  const { llave: llaveDelReembolso, estrenar: estrenarLlave } = useLlaveDeLaVentana(open)
  const conCandado = useCandado()
  /**
   * hz:866db0a4:D5 · Nunca dos reembolsos lo decide el SERVIDOR: con los reembolsos que se veían AL ABRIR (`vistos`: el detalle se relee solo, y la
   * lista fresca taparía el que se hizo y perdió su respuesta) y con la llave. Lo mandado sin respuesta se recuerda aunque la ventana se
   * cierre: al reabrirla va con la misma llave y la misma lista, hasta que una respuesta diga en qué quedó.
   */
  const enDuda = useDuda<EnDuda>(venueId, paymentId)
  /** Tras releer el pago ya hay uno que no estaba: casi siempre es el que perdió su respuesta. Se revisa, no se manda otra vez. */
  const yaAparecioOtro = !!enDuda && (reembolsosVistos ?? []).some(id => !enDuda.vistas.includes(id))
  // La respuesta puede llegar con la ventana ya cerrada: lo que sólo se pinta en ella va en un aviso.
  const abierta = useRef(open)
  useEffect(() => {
    abierta.current = open
    return () => {
      abierta.current = false
    }
  }, [open])

  // hz:801a9cf9:D2: un producto pagado entre varios cobros se devuelve en UNA devolución. El panel no reparte (no sabe cuánto le queda a
  // los otros cobros): pregunta, enseña las partes y al confirmar regresa las mismas; si algo cambió, 409 y nada escrito.
  // Los artículos se comparan contra la VENTA que queda (sin propina): la propina va aparte, en la casilla.
  const cabeEnEsteCobro = cabeEnCentavos(itemsRefundAmount, remainingSaleAmount)
  const articulos = selectedItems.map(i => ({ orderItemId: i.id, quantity: effectiveQty(i) }))
  // Desde una liga que puede volver a su tarjeta no se reparte: su dinero no entra al reparto, y así un envío sin respuesta tiene un solo camino.
  const pideReparto =
    open && !cardRefund && tab === 'items' && itemsRefundAmount > 0 && (repartible === 'siempre' || (repartible === 'si-no-cabe' && !cabeEnEsteCobro))
  const reparto = useQuery({
    // La llave de la ventana va aquí: al reabrir o tras un éxito se pregunta otra vez. Con un envío en duda NO se vuelve a preguntar:
    // el reintento tiene que llevar las mismas partes para que el SERVIDOR reconozca el que ya entró.
    queryKey: ['refund-preview', venueId, paymentId, llaveDelReembolso, articulos],
    queryFn: async (): Promise<VistaDelReparto> =>
      (
        await api.post(
          `/api/v1/dashboard/venues/${venueId}/payments/${paymentId}/refund/preview`,
          { items: articulos, includeTip: true },
          { timeout: 8_000 },
        )
      ).data.data,
    enabled: pideReparto,
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    // Sin respuesta se vuelve a preguntar solo; si el SERVIDOR dijo que no, se enseña su razón.
    refetchInterval: q => (q.state.error && !rechazoDelServidor(q.state.error) ? 5_000 : false),
  })
  const vista = pideReparto && !reparto.isFetching ? reparto.data : undefined
  /**
   * Las partes por confirmar. Si todo sale de este cobro es el reembolso de siempre, sin `parts`; también si lo marcado cabe aquí y el
   * reparto no lo cuenta (el crédito de un Cambio, por ejemplo, tiene su propio camino).
   */
  const deEsteCobro = vista?.parts?.some(p => p.paymentId === paymentId)
  const partes =
    vista?.parts?.length && !(deEsteCobro && vista.parts.length === 1) && !(!deEsteCobro && cabeEnEsteCobro) ? vista.parts : undefined
  /** Repartido, cada parte dice quién la entrega: el aviso de «sólo se anota» habla del cobro abierto, que puede no poner nada. */
  const casoAqui = partes ? undefined : caso
  // Ni sale de la caja ni vuelve a una tarjeta de regalo: el dinero lo manda una persona y aquí sólo queda anotado.
  const seAnota = partes ? partes.every(p => !saleDeLaCaja(p) && !p.refundToGiftCardBalance) : !!comoSeCobro
  const yaDevueltas = vista?.terminalCards?.filter(c => c.state === 'RETURNED') ?? []
  const calculandoReparto = pideReparto && !reparto.data && !reparto.error
  const recalculandoReparto = pideReparto && reparto.isFetching && !!reparto.data

  // Reembolso POR ARTÍCULOS: la casilla arranca marcada si se devuelve toda la venta que queda;
  // si el cajero la toca, manda su elección hasta cerrar la hoja.
  const itemsTipChecked =
    itemsTipManual ?? (partes ? vista!.tipDefault : propinaMarcadaPorDefecto(itemsRefundAmount, remainingSaleAmount))
  // La propina que se ofrece también se topa con lo que queda del TOTAL tras los artículos (con un acumulado histórico
  // sin filas, venta + propina puede sumar más de lo que el servidor deja salir).
  const tipAvailable = partes ? vista!.tipAvailableCents / 100 : propinaQueCabe(remainingTipAmount, maxRefundable, itemsRefundAmount)
  const itemsTip = itemsTipChecked ? tipAvailable : 0
  const ventaDeLosArticulos = partes ? partes.reduce((s, p) => s + p.saleCents, 0) / 100 : itemsRefundAmount
  const itemsTotal = Math.round((ventaDeLosArticulos + itemsTip) * 100) / 100

  const armarCuerpo = (): Record<string, unknown> => {
      const body: Record<string, unknown> = { reason }
      if (tab === 'amount') {
        body.amount = Math.round(parsedAmount * 100)
        // When the user unchecks "Incluir propina" on a payment that had tip,
        // force the backend split to pull 100% from sale (staff tip untouched).
        if (paymentTipAmount > 0 && !repartePropina) {
          body.tipRefundCents = 0
        }
      } else {
        body.items = articulos
        // Con la casilla marcada se devuelve también la propina que queda, encima de los artículos.
        if (partes)
          body.parts = partes.map(p => ({ paymentId: p.paymentId, saleCents: p.saleCents, tipCents: itemsTipChecked ? p.tipCents : 0 }))
        else if (itemsTip > 0) body.tipRefundCents = Math.round(itemsTip * 100)
        if (restockItemIds.size > 0) {
          body.restockItemIds = [...restockItemIds].filter(id =>
            selectedItemIds.has(id),
          )
        }
      }
      return body
  }

  const refundMutation = useMutation({
    mutationFn: async ({ body, aSuTarjeta, key }: { body: Record<string, unknown>; aSuTarjeta: boolean; key: string; otraVez: boolean }) =>
      mandarConLlave(key, async () => {
        if (aSuTarjeta) return refundPaymentToCard(venueId, paymentId, body)
        await api.post(
          `/api/v1/dashboard/venues/${venueId}/payments/${paymentId}/refund`,
          body,
        )
      }),
    onSuccess: (aLaTarjeta, { body, key, otraVez }) => {
      // Confirmado: lo siguiente en esta hoja (aunque sea idéntico) es otro reembolso.
      estrenarLlave()
      quitarDuda(venueId, paymentId, key)
      const partesMandadas = (body.parts as ParteDelReembolso[] | undefined) ?? []
      for (const id of new Set([paymentId, ...partesMandadas.map(p => p.paymentId)])) void releerElCobro(queryClient, venueId, id)
      if (aLaTarjeta) {
        const quedo = aLaTarjeta.status === 'UNKNOWN' ? 'enCamino' : desenlace({ status: aLaTarjeta.cardRefundStatus })
        const fallo = quedo === 'fallo'
        toast({
          title: t(`refund.card.outcome.${quedo}.title`),
          description: t(aLaTarjeta.replay && otraVez && !fallo ? 'refund.card.replay' : `refund.card.outcome.${quedo}.description`),
          ...(fallo ? { variant: 'destructive' as const } : {}),
        })
        // No salió dinero: la ventana se queda llena para intentarlo otra vez o sólo anotarlo.
        if (fallo) return
      } else {
        const deOtro = partesMandadas.every(p => p.paymentId !== paymentId) ? partesMandadas[0]?.paymentId : undefined
        const verEseCobro = t('refund.split.seeThat', { defaultValue: 'Ver ese cobro' })
        toast({
          title: seAnota
            ? t('refund.recordOnly.success', { defaultValue: 'Reembolso anotado' })
            : t('refund.success', { defaultValue: 'Reembolso emitido' }),
          // En el cobro abierto no queda rastro: se dice dónde quedó (ahí está también su nota de crédito).
          ...(deOtro && cobrosHref
            ? {
                description: t('refund.split.cameFromOther', { defaultValue: 'Salió de otro cobro de esta cuenta.' }),
                action: (
                  <ToastAction altText={verEseCobro} asChild>
                    <Link to={`${cobrosHref}/${deOtro}`}>{verEseCobro}</Link>
                  </ToastAction>
                ),
              }
            : {}),
        })
      }
      // El tope del paquete salió del folio: tras reembolsar ya es otro.
      if (orderId) queryClient.invalidateQueries({ queryKey: paqueteDelFolioKey(venueId, orderId) })
      onRefunded()
    },
    onError: (err: any, { body, aSuTarjeta, key }) => {
      const codigo = codigoDelError(err)
      const delServidor = cardRefund ? textoDelRechazo(err, t, tGiftCards) : textoDelServidorEnIdioma(err, tGiftCards)
      const sinConfirmar = delServidor === undefined && quedoEnDuda(err)
      if (cardRefund) {
        // Un rechazo no dice qué pasó con otra petición de esta llave que sigue en camino o se quedó sin respuesta. Los que cuentan que ya
        // hay otro reembolso, sí: se revisa en el detalle y lo que siga es otra operación.
        if (sinConfirmar) quedoSinRespuesta(key)
        else if (HAY_OTRO.has(codigo ?? '') || esFolioDeOtraOperacion(err) || !(sigueEnCamino(key) || pudoSeguirEnCamino(key)))
          quitarDuda(venueId, paymentId, key)
        void releerElCobro(queryClient, venueId, paymentId)
      }
      // D1: la llave NO se estrena (en duda, reintentar aquí no duplica). Si el servidor dice que esta llave ya es de un reembolso
      // con otros datos, lo primero sí entró: se dice en llano y se releen los reembolsos.
      if (esFolioDeOtraOperacion(err)) {
        toast({
          // A la tarjeta, que se haya mandado no dice que haya salido: el banco pudo rechazarlo.
          title: cardRefund
            ? t('refund.card.alreadySentTitle')
            : t('refund.alreadyIssuedTitle', { defaultValue: 'Ya se había emitido un reembolso' }),
          description: cardRefund
            ? t('refund.card.alreadySent')
            : t('refund.alreadyIssued', {
                defaultValue:
                  'Desde esta ventana ya se emitió un reembolso con otros datos (el que no se pudo confirmar sí entró). Revisa los reembolsos de este pago; si necesitas otro, cierra y vuelve a abrir esta ventana.',
              }),
          variant: 'destructive',
        })
        void releerElCobro(queryClient, venueId, paymentId)
        return
      }
      if (aSuTarjeta && delServidor && SOLO_QUEDA_ANOTAR.has(codigo ?? '') && abierta.current) {
        setNoSePuede({ texto: delServidor, faltaAnotar: faltaAnotar(err) })
        return
      }
      const irAlPedido: string | undefined =
        codigo === 'ONLINE_ORDER_REFUND_VIA_ONLINE_ORDERS' ||
        codigo === 'PACK_MONEY_RESERVED' ||
        // hz:801a9cf9:D2: el otro reembolso pudo salir de otro cobro: se revisa en la cuenta.
        (codigo === 'PACK_NEW_REFUND' && !cardRefund)
          ? orderHref
          : undefined
      const irAlPedidoTexto = t('refund.goToOrder', { defaultValue: 'Ver la cuenta' })
      toast({
        title: sinConfirmar
          ? t('refund.errorUnknownTitle', { defaultValue: 'Reembolso sin confirmar' })
          : seAnota && !aSuTarjeta
            ? t('refund.recordOnly.error', { defaultValue: 'No se pudo anotar el reembolso' })
            : t('refund.error', { defaultValue: 'No se pudo emitir el reembolso' }),
        // Los rechazos de tarjetas de regalo llegan en español con su `code`: con el panel en otro idioma, su traducción.
        // El dinero del paquete está apartado: el aviso es inmediato y SIN cifra (un tope calculado aquí mezclaría saldos viejos).
        description: (codigo === 'PACK_MONEY_RESERVED'
          ? t('refund.errors.packMoneyReserved', { defaultValue: 'Lo del paquete se devuelve en la venta, con «Devolver paquete».' })
          : undefined) ?? delServidor ?? (sinConfirmar
          ? t('refund.errors.unknown', { defaultValue: 'No supimos si se emitió el reembolso. Si lo intentas otra vez en esta misma ventana, no se duplica. Si la cierras, revisa los reembolsos de este pago antes de hacer otro.' })
          : err?.response?.status === 403
            ? t('refund.errors.forbidden', { defaultValue: 'No tienes permiso para emitir reembolsos. Pídeselo a quien administra el negocio.' })
            : err?.response?.data?.message || err?.message),
        variant: 'destructive',
        // El Toaster vive dentro del router (root.tsx): la liga funciona.
        action: irAlPedido ? (
          <ToastAction altText={irAlPedidoTexto} asChild>
            <Link to={irAlPedido}>{irAlPedidoTexto}</Link>
          </ToastAction>
        ) : undefined,
      })
      // Un «no» del SERVIDOR (lo que queda cambió, o ya se devolvió): se calcula otra vez. En duda, no: las mismas partes.
      if (vista && rechazoDelServidor(err)) void reparto.refetch()
      if (codigo === 'PACK_MONEY_RESERVED' || codigo === 'PACK_NEW_REFUND' || (body.items && rechazoDelServidor(err))) {
        // Los números de la pantalla (el tope del folio y los saldos del pago) ya no valen: se vuelven a leer y la hoja enseña «Leyendo…»
        // hasta tener el máximo de ahora. Por productos, igual: otra caja pudo devolver este cobro y lo marcado sale de los demás. Y si hay
        // otra devolución en la cuenta, sin releerla el siguiente intento se rechazaría siempre (hz:801a9cf9:D2).
        void releerElCobro(queryClient, venueId, paymentId)
        if (orderId) queryClient.invalidateQueries({ queryKey: paqueteDelFolioKey(venueId, orderId) })
      }
      if (HAY_OTRO.has(codigo ?? '')) onOpenChange(false)
      // hz:801a9cf9:D2: el reparto es otro: regresa a los productos, para que un segundo clic impaciente no confirme lo que nadie ha leído.
      if (codigo === 'REFUND_SPLIT_CHANGED') setItemStep('select')
    },
  })

  /** D1: manda el reembolso con la llave de esta hoja; el candado frena el doble clic. */
  const reembolsar = () =>
    conCandado(async () => {
      const key = enDuda?.attempt.key ?? llaveDelReembolso
      const body = { ...armarCuerpo(), idempotencyKey: key }
      if (cardRefund) {
        const duda: EnDuda = { attempt: { key }, vistas: enDuda?.vistas ?? vistos.ids }
        ponerDuda(venueId, paymentId, duda) // ANTES de mandar
        Object.assign(body, { devolucionesVistas: duda.vistas })
      } else if (vistos.delFolio) {
        // hz:801a9cf9:D2: si otra caja o la terminal devolvió algo de la cuenta desde que se abrió, el SERVIDOR lo rechaza. Siempre las de
        // entonces: recalcular el reparto traería lo nuevo sin que nadie lo haya visto.
        Object.assign(body, { devolucionesDelFolioVistas: vistos.delFolio })
      }
      setNoSePuede(null)
      await refundMutation.mutateAsync({ body, aSuTarjeta, key, otraVez: !!enDuda }).catch(() => undefined)
    })

  const reasons: { value: Reason; label: string }[] = [
    { value: 'RETURNED_GOODS', label: t('refund.reasons.RETURNED_GOODS', { defaultValue: 'Productos devueltos' }) },
    { value: 'ACCIDENTAL_CHARGE', label: t('refund.reasons.ACCIDENTAL_CHARGE', { defaultValue: 'Cargo accidental' }) },
    { value: 'CANCELLED_ORDER', label: t('refund.reasons.CANCELLED_ORDER', { defaultValue: 'Pedido cancelado' }) },
    { value: 'FRAUDULENT_CHARGE', label: t('refund.reasons.FRAUDULENT_CHARGE', { defaultValue: 'Cargo fraudulento' }) },
    { value: 'OTHER', label: t('refund.reasons.OTHER', { defaultValue: 'Otro' }) },
  ]

  // --- Footer state machine ---
  // Lo que cabe en este cobro sale como siempre aunque el reparto falle: nadie se queda sin reembolsar por él.
  const itemsCanProceedSelect =
    selectedItemIds.size > 0 && itemsRefundAmount > 0 && !calculandoReparto && !recalculandoReparto && (!!partes || cabeEnEsteCobro)
  const porQueNoSeReparte =
    calculandoReparto || recalculandoReparto
      ? t('refund.split.loading', { defaultValue: 'Calculando de qué cobro sale…' })
      : pideReparto && reparto.error
        ? (rechazoDelServidor(reparto.error) ??
          t('refund.split.failed', { defaultValue: 'No se pudo calcular de qué cobro sale cada parte. Se intenta otra vez solo.' }))
        : vista?.reason === 'NEEDS_TERMINAL'
          ? t('refund.split.needsTerminal', {
              selected: Currency(itemsRefundAmount),
              missing: Currency((vista.missingCents ?? 0) / 100),
              defaultValue:
                'Lo elegido suma {{selected}} y {{missing}} se pagaron con tarjeta en la terminal: esa parte se devuelve en la terminal, desde el cobro de la tarjeta. Quita productos o usa «Reembolsos por importe».',
            })
          : vista?.reason === 'ALL_RETURNED'
            ? t('refund.split.allReturned', {
                defaultValue: 'Ya se reembolsó toda la venta. Revisa que lo que lleva inventario haya regresado.',
              })
            : vista?.reason === 'NOT_ENOUGH'
            ? t('refund.split.notEnough', {
                selected: Currency(itemsRefundAmount),
                remaining: Currency(itemsRefundAmount - (vista.missingCents ?? 0) / 100),
                defaultValue:
                  'Lo elegido suma {{selected}} y así sólo se pueden devolver {{remaining}} de esta cuenta. Quita productos o usa «Reembolsos por importe».',
              })
            : t('refund.items.exceeds', {
                defaultValue: `Lo elegido suma ${Currency(itemsRefundAmount)} y de la venta de este cobro quedan ${Currency(remainingSaleAmount)} por devolver. Quita productos o usa «Reembolsos por importe».`,
                selected: Currency(itemsRefundAmount),
                remaining: Currency(remainingSaleAmount),
              })
  const importeValido =
    tab === 'amount' ? !sinTope && parsedAmount > 0 && cabeEnCentavos(parsedAmount, maxPorImporte) : itemsCanProceedSelect
  const canFinalConfirm = !!reason && importeValido
  const importeDelBoton = Currency(tab === 'amount' ? parsedAmount : itemsTotal)
  const textoDelBoton = seAnota && !aSuTarjeta
    ? importeValido
      ? t('refund.recordOnly.confirmAmount', { defaultValue: `Anotar reembolso de ${importeDelBoton}`, amount: importeDelBoton })
      : t('refund.recordOnly.confirm', { defaultValue: 'Anotar reembolso' })
    : importeValido
      ? t('refund.confirmAmount', { defaultValue: `Reembolsar ${importeDelBoton}`, amount: importeDelBoton })
      : t('refund.confirm', { defaultValue: 'Reembolsar' })
  const filaDelMetodo = casoAqui
    ? t('refund.recordOnly.paidWith', { defaultValue: 'Se cobró con' })
    : t('refund.amount.refundTo', { defaultValue: 'Reembolsar a' })

  const onNextFromSelect = () => {
    if (restockableItems.length > 0) {
      // Default restock: all restockable items checked
      setRestockItemIds(new Set(restockableItems.map(i => i.id)))
      setItemStep('restock')
    } else {
      setItemStep('confirm')
    }
  }

  const toggleItem = (id: string) => {
    setSelectedItemIds(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }
  const changeQty = (id: string, delta: number) => {
    const item = lineas.find(i => i.id === id)
    if (!item) return
    const remaining = Math.max(1, item.quantity - (item.priorRefundedQty ?? 0))
    setRefundQtyByItem(prev => {
      const current = prev[id] ?? remaining
      const next = Math.max(1, Math.min(remaining, current + delta))
      return { ...prev, [id]: next }
    })
  }
  const toggleRestock = (id: string) => {
    setRestockItemIds(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* `flex flex-col`: si no cabe se encoge el centro, no el botón de abajo (hz:fefe1a4f:D6). */}
      <DialogContent hasTitle className="flex flex-col max-w-2xl p-0 gap-0 [&>button]:hidden overflow-x-hidden">
        <NoCerrarMientras guarda={refundMutation.isPending} sePuedeSalir tambienAlAbrir />
        {/* Header */}
        <div className="flex items-center gap-3 px-6 py-4 border-b border-border/60">
          {tab === 'items' && itemStep !== 'select' ? (
            <Button
              variant="secondary"
              size="icon"
              className="rounded-full h-9 w-9"
              onClick={() => setItemStep(itemStep === 'confirm' && restockableItems.length > 0 ? 'restock' : 'select')}
            >
              <ArrowLeft className="h-4 w-4" />
            </Button>
          ) : (
            <Button data-cierra-ventana="" variant="secondary" size="icon" className="rounded-full h-9 w-9" onClick={() => onOpenChange(false)}>
              <X className="h-4 w-4" />
            </Button>
          )}
          <DialogTitle className="flex-1 text-center text-lg font-semibold pr-9">
            {tab === 'items' && itemStep === 'restock'
              ? t('refund.restock.title', { defaultValue: 'Reabastecer existencias' })
              : tab === 'items' && itemStep === 'confirm'
                ? t('refund.confirmTitle', {
                    defaultValue: `Reembolso de ${Currency(itemsTotal)}`,
                    amount: Currency(itemsTotal),
                  })
                : t('refund.title', { defaultValue: 'Emitir reembolso' })}
          </DialogTitle>
        </div>
        <DialogDescription className="sr-only">{t('refund.description', { defaultValue: 'Elige qué reembolsar y por qué.' })}</DialogDescription>


        {/* Tabs (hidden on step 2/3 of items flow to avoid accidental switch) */}
        {!(tab === 'items' && itemStep !== 'select') && (
          <div className="grid grid-cols-2 border-b border-border/60">
            <TabButton
              active={tab === 'items'}
              disabled={lineas.length === 0}
              onClick={() => setTab('items')}
              label={t('refund.tabs.items', { defaultValue: 'Reembolsar productos' })}
            />
            <TabButton
              active={tab === 'amount'}
              onClick={() => setTab('amount')}
              label={t('refund.tabs.amount', { defaultValue: 'Reembolsos por importe' })}
            />
          </div>
        )}

        {/* Body */}
        <div className="px-6 py-6 space-y-5 max-h-[60vh] overflow-y-auto">
          {/* Antes del aviso de «sólo se anota»: así las opciones no se mueven al elegir. */}
          {seOfreceLaTarjeta && (tab === 'amount' || itemStep === 'confirm') && (
            <RadioGroup
              value={destino}
              onValueChange={v => (v === 'RECORD' ? pasarASoloAnotar() : setDestino('CARD'))}
              aria-label={t('refund.card.question')}
              data-tour="payment-refund-destination"
            >
              <label className={OPCION}>
                <RadioGroupItem value="CARD" className="mt-0.5 shrink-0" />
                <span className="min-w-0">
                  <span className="block font-medium">
                    {cardRefund.last4 ? t('refund.card.toCardLast4', { last4: cardRefund.last4 }) : t('refund.card.toCard')}
                  </span>{' '}
                  <span className="block text-muted-foreground">{t('refund.card.arrives')}</span>
                </span>
              </label>
              <label className={OPCION}>
                <RadioGroupItem value="RECORD" className="mt-0.5 shrink-0" />
                <span className="min-w-0 font-medium">{t('refund.card.justRecord')}</span>
              </label>
            </RadioGroup>
          )}
          {/* En el cuerpo, que se recorre: en el pie, a 360 px empujaba el título y los botones fuera de la pantalla. */}
          {aSuTarjeta && noSePuede && (
            <div role="alert" ref={aLaVista} className="space-y-2 text-sm">
              <p className="text-destructive">{noSePuede.texto}</p>
              <Button type="button" size="sm" variant="outline" className="rounded-full" onClick={pasarASoloAnotar}>
                {noSePuede.faltaAnotar
                  ? t('refund.card.recordWhatIsMissing', { amount: Currency(noSePuede.faltaAnotar) })
                  : t('refund.card.justRecordShort')}
              </Button>
            </div>
          )}
          {enDuda && !refundMutation.isPending && (
            <p role="status" className="text-sm">
              {yaAparecioOtro ? t('refund.card.appeared') : t('refund.card.noAnswer')}
            </p>
          )}
          {casoAqui && (
            <p
              role="note"
              className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900/40 dark:bg-amber-900/20 dark:text-amber-200"
            >
              {avisoDeRebote ? t(avisoDeRebote) : t(`refund.recordOnly.notice.${casoAqui}`, { defaultValue: '' })}
            </p>
          )}
          {creditoTexto && <p className="text-sm font-medium">{creditoTexto}</p>}
          {conPaquete && (tab === 'amount' || itemStep === 'select') && (
            <p className="text-sm text-muted-foreground">
              {t('refund.items.packNote', { defaultValue: 'Lo del paquete se devuelve en la venta, con «Devolver paquete»' })}
              {orderHref && (
                <>
                  {' '}
                  <Link to={orderHref} className="underline underline-offset-2 hover:text-foreground">
                    {t('refund.items.packNoteLink', { defaultValue: 'Ir a la venta' })}
                  </Link>
                </>
              )}
            </p>
          )}
          {tab === 'items' && itemStep === 'select' && (
            <ItemsSelectBody
              items={lineas}
              selectedIds={selectedItemIds}
              refundQty={refundQtyByItem}
              onToggle={toggleItem}
              onQtyChange={changeQty}
              t={t}
            />
          )}

          {tab === 'items' && itemStep === 'restock' && (
            <RestockBody
              items={restockableItems}
              qtyOf={effectiveQty}
              selectedIds={restockItemIds}
              onToggle={toggleRestock}
              venueName={venueName}
              t={t}
            />
          )}

          {tab === 'items' && itemStep === 'confirm' && (
            <ConfirmBody
              amountToRefund={itemsTotal}
              filaDelMetodo={filaDelMetodo}
              methodLabel={methodLabel}
              partes={partes}
              reason={reason}
              onReasonChange={setReason}
              reasons={reasons}
              tipAmount={tipAvailable}
              includeTip={itemsTipChecked}
              onIncludeTipChange={setItemsTipManual}
              t={t}
            />
          )}

          {tab === 'amount' && sinTope && (
            <div className="rounded-lg border border-border/60 px-4 py-3 text-sm text-muted-foreground flex items-center justify-between gap-3">
              <span>
                {topeSinLeer === 'fallo'
                  ? t('refund.packCap.failed', { defaultValue: 'No se pudo leer cuánto se puede devolver sin tocar el paquete.' })
                  : t('refund.packCap.loading', { defaultValue: 'Leyendo cuánto se puede devolver sin tocar el paquete…' })}
              </span>
              {topeSinLeer === 'fallo' && onReintentarTope && (
                <Button size="sm" variant="outline" className="rounded-full" onClick={onReintentarTope}>
                  {t('refund.packCap.retry', { defaultValue: 'Reintentar' })}
                </Button>
              )}
            </div>
          )}
          {tab === 'amount' && (
            <AmountBody
              sinMaximo={sinTope}
              amountStr={amountStr}
              onAmountChange={setAmountStr}
              maxRefundable={maxPorImporte}
              ventaSinPaquete={ventaSinPaquete}
              filaDelMetodo={filaDelMetodo}
              methodLabel={methodLabel}
              reason={reason}
              onReasonChange={setReason}
              reasons={reasons}
              overLimit={!cabeEnCentavos(parsedAmount, maxPorImporte)}
              ilegible={importeIlegible(amountStr)}
              paymentTipAmount={paymentTipAmount}
              includeTip={includeTip}
              onIncludeTipChange={setIncludeTip}
              t={t}
            />
          )}
        </div>

        {/* Footer — `flex-wrap`: en «Reabastecer existencias» van tres botones y a 375 px no caben en un renglón; sin él,
            la ventana se ensancha más que la pantalla y corta el importe de la fila (hz:fadcb147:D36). */}
        <div className="flex flex-wrap items-center justify-end gap-3 px-6 py-4 border-t border-border/60">
          {tab === 'items' && itemStep !== 'restock' && yaDevueltas.length > 0 && <AvisoDeLaTerminal devueltas={yaDevueltas} t={t} />}
          {/* hz:28d26371:D3: sin esto el botón sólo se apagaba (cuenta dividida, o lo elegido con su servicio pasa de lo que queda). */}
          {/* También al confirmar: tras un «cambió», el botón espera al reparto nuevo y aquí se dice. */}
          {tab === 'items' && itemStep !== 'restock' && itemsRefundAmount > 0 && !itemsCanProceedSelect && (
            <p
              role="status"
              className={`basis-full text-sm ${calculandoReparto || recalculandoReparto ? 'text-muted-foreground' : 'text-destructive'}`}
            >
              {porQueNoSeReparte}
            </p>
          )}
          {tab === 'items' && itemStep === 'restock' && (
            <Button
              variant="secondary"
              className="rounded-full"
              onClick={() => {
                setRestockItemIds(new Set())
                setItemStep('confirm')
              }}
            >
              {t('refund.restock.skip', { defaultValue: 'Omitir' })}
            </Button>
          )}
          <div className="flex-1" />
          <Button data-cierra-ventana="" variant="secondary" className="rounded-full" onClick={() => onOpenChange(false)}>
            {tCommon('cancel', { defaultValue: 'Cancelar' })}
          </Button>

          {tab === 'items' && itemStep === 'select' && (
            <Button
              className="rounded-full px-6 bg-foreground text-background hover:bg-foreground/90"
              disabled={!itemsCanProceedSelect}
              onClick={onNextFromSelect}
            >
              {t('refund.tabs.items', { defaultValue: 'Reembolsar productos' })}
            </Button>
          )}

          {tab === 'items' && itemStep === 'restock' && (
            <Button
              className="rounded-full px-6 bg-foreground text-background hover:bg-foreground/90"
              onClick={() => setItemStep('confirm')}
            >
              {t('refund.restock.confirm', { defaultValue: 'Reabastecer existencias' })}
            </Button>
          )}

          {((tab === 'items' && itemStep === 'confirm') || tab === 'amount') && (
            <Button
              className="rounded-full px-6 bg-foreground text-background hover:bg-foreground/90"
              disabled={!canFinalConfirm || refundMutation.isPending}
              onClick={reembolsar}
            >
              {refundMutation.isPending ? t('refund.processing', { defaultValue: 'Procesando...' }) : textoDelBoton}
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}

/** Fija a propósito: React la llama sólo cuando el aviso aparece, no en cada tecla. */
const aLaVista = (el: HTMLElement | null) => el?.scrollIntoView?.({ block: 'nearest' })
const OPCION = 'flex items-start gap-3 rounded-lg border border-input px-4 py-3 text-sm cursor-pointer hover:bg-muted/50'

// ==========================================================================
// Step bodies
// ==========================================================================

function ItemsSelectBody({
  items,
  selectedIds,
  refundQty,
  onToggle,
  onQtyChange,
  t,
}: {
  items: RefundableItem[]
  selectedIds: Set<string>
  refundQty: Record<string, number>
  onToggle: (id: string) => void
  onQtyChange: (id: string, delta: number) => void
  t: (k: string, o?: any) => string
}) {
  return (
    <>
      <div>
        <h3 className="text-lg font-semibold">
          {t('refund.items.heading', { defaultValue: 'Selecciona los productos a reembolsar' })}
        </h3>
        <p className="text-sm text-muted-foreground mt-1">
          {t('refund.items.note', {
            defaultValue:
              'El importe del producto incluye impuestos y descuentos, si aplica. Si la venta le dio comisión al empleado, se le descuenta la parte de lo reembolsado.',
          })}
        </p>
      </div>

      <div className="rounded-lg border border-border/60 divide-y divide-border/60">
        <div className="flex items-center justify-between px-4 py-3 text-sm font-medium">
          <span>{t('refund.items.column.item', { defaultValue: 'Productos' })}</span>
          <span>{t('refund.items.column.amount', { defaultValue: 'Importe' })}</span>
        </div>
        {items.map(i => {
          const priorQty = i.priorRefundedQty ?? 0
          const priorAmount = i.priorRefundedAmount ?? 0
          const remainingQty = Math.max(0, i.quantity - priorQty)
          const fullyRefunded = remainingQty === 0
          const partiallyRefunded = priorQty > 0 && !fullyRefunded

          const selected = selectedIds.has(i.id)
          // Clamp any legacy stepper value to the remaining available qty.
          const rawQty = refundQty[i.id] ?? remainingQty
          const qty = Math.min(Math.max(rawQty, 1), Math.max(1, remainingQty))
          const effectiveTotal = fullyRefunded
            ? priorAmount || (i.chargedTotal ?? i.total) // show what was actually refunded, not a prorated slice
            : lineRefundAmount(i, qty)
          const serviceCharge = fullyRefunded ? 0 : lineRefundServiceCharge(i, qty)
          const showStepper = selected && remainingQty > 1

          return (
            <div
              key={i.id}
              className={`flex items-start gap-3 px-4 py-3 ${
                fullyRefunded ? 'opacity-50' : 'hover:bg-muted/30'
              }`}
            >
              <Checkbox
                className="mt-0.5 cursor-pointer"
                checked={selected}
                disabled={fullyRefunded}
                onCheckedChange={() => !fullyRefunded && onToggle(i.id)}
              />
              <div
                className={`flex-1 min-w-0 ${fullyRefunded ? '' : 'cursor-pointer'}`}
                onClick={() => !fullyRefunded && onToggle(i.id)}
              >
                <div className="flex items-center gap-2 flex-wrap">
                  {i.quantity > 1 && (
                    <Badge variant="secondary" className="font-medium shrink-0">
                      {i.quantity}x
                    </Badge>
                  )}
                  <span className="font-medium">
                    {i.productName || t('refund.items.customLabel', { defaultValue: 'Importe personalizado' })}
                  </span>
                  {fullyRefunded && (
                    <Badge variant="outline" className="text-xs font-medium border-destructive/40 text-destructive">
                      {t('refund.items.alreadyRefunded', { defaultValue: 'Reembolsado' })}
                    </Badge>
                  )}
                </div>
                {i.quantity > 1 && !fullyRefunded && (
                  <p className="text-xs text-muted-foreground mt-1">
                    {Currency(i.unitPrice)} {t('refund.items.each', { defaultValue: 'c/u' })}
                  </p>
                )}
                {serviceCharge > 0 && (
                  <p className="text-xs text-muted-foreground mt-1">
                    {t('refund.items.serviceChargeIncluded', {
                      defaultValue: `Incluye ${Currency(serviceCharge)} de servicio`,
                      amount: Currency(serviceCharge),
                    })}
                  </p>
                )}
                {partiallyRefunded && (
                  <p className="text-xs text-muted-foreground mt-1">
                    {t('refund.items.partialRefunded', {
                      defaultValue: `${priorQty} de ${i.quantity} ya se reembolsó`,
                      refunded: priorQty,
                      total: i.quantity,
                    })}
                  </p>
                )}
              </div>
              {showStepper && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onQtyChange(i.id, -1)}
                    disabled={qty <= 1}
                    className="h-7 w-7 rounded-full border border-border/60 flex items-center justify-center disabled:opacity-30"
                    aria-label="-"
                  >
                    <Minus className="h-3 w-3" />
                  </button>
                  <span className="tabular-nums font-medium w-10 text-center">
                    {qty}/{remainingQty}
                  </span>
                  <button
                    type="button"
                    onClick={() => onQtyChange(i.id, +1)}
                    disabled={qty >= remainingQty}
                    className="h-7 w-7 rounded-full border border-border/60 flex items-center justify-center disabled:opacity-30"
                    aria-label="+"
                  >
                    <Plus className="h-3 w-3" />
                  </button>
                </div>
              )}
              <span
                className={`font-medium whitespace-nowrap text-right min-w-[72px] ${
                  fullyRefunded ? 'line-through' : ''
                }`}
              >
                {Currency(effectiveTotal)}
              </span>
            </div>
          )
        })}
      </div>
    </>
  )
}

function RestockBody({
  items,
  qtyOf,
  selectedIds,
  onToggle,
  venueName,
  t,
}: {
  items: RefundableItem[]
  /** Piezas que se devuelven de cada renglón (las mismas del paso anterior): son las que regresan al inventario. */
  qtyOf: (item: RefundableItem) => number
  selectedIds: Set<string>
  onToggle: (id: string) => void
  venueName?: string
  t: (k: string, o?: any) => string
}) {
  return (
    <>
      <div>
        <h3 className="text-lg font-semibold">
          {t('refund.restock.heading', { defaultValue: 'Seleccionar productos para reabastecer' })}
        </h3>
        <p className="text-sm text-muted-foreground mt-1">
          {t('refund.restock.note', {
            defaultValue: `Los productos se reabastecerán en el lugar de compra original: ${venueName ?? ''}`,
            venue: venueName ?? '',
          })}
        </p>
      </div>

      <div className="rounded-lg border border-border/60 divide-y divide-border/60">
        <div className="flex items-center justify-between px-4 py-3 text-sm font-medium">
          <span>{t('refund.items.column.item', { defaultValue: 'Productos' })}</span>
          <span>{t('refund.items.column.amount', { defaultValue: 'Importe' })}</span>
        </div>
        {items.map(i => {
          // hz:fadcb147:D36: lo que de verdad regresa (1 de 2 ⇒ «1x … $100.00»), no el renglón entero.
          const qty = qtyOf(i)
          return (
            <label
              key={i.id}
              className="flex items-start gap-3 px-4 py-3 cursor-pointer hover:bg-muted/30"
            >
              <Checkbox
                className="mt-0.5"
                checked={selectedIds.has(i.id)}
                onCheckedChange={() => onToggle(i.id)}
              />
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  {i.quantity > 1 && (
                    <Badge variant="secondary" className="font-medium shrink-0">
                      {qty}x
                    </Badge>
                  )}
                  <span className="font-medium">{i.productName}</span>
                </div>
              </div>
              <span className="font-medium whitespace-nowrap">{Currency(lineRefundAmount(i, qty))}</span>
            </label>
          )
        })}
      </div>
    </>
  )
}

/** Lo que contestó el SERVIDOR al decir que no (4xx); `undefined` = no contestó, y no se sabe. */
function rechazoDelServidor(error: unknown): string | undefined {
  const respuesta = (error as { response?: { status?: number; data?: { message?: string } } } | null)?.response
  return respuesta?.status && respuesta.status >= 400 && respuesta.status < 500 ? respuesta.data?.message || String(respuesta.status) : undefined
}

/** Lo que ya regresó de una tarjeta de esta cuenta y nadie ha dicho por qué productos fue: sin este aviso saldría dos veces. No bloquea. */
function AvisoDeLaTerminal({ devueltas, t }: { devueltas: TarjetaDevuelta[]; t: (k: string, o?: any) => string }) {
  const { formatDateTime } = useVenueDateTime()
  return (
    <div role="status" className="basis-full rounded-lg bg-amber-500/10 px-3 py-2 text-sm">
      {devueltas.map(d => (
        <p key={d.refundPaymentId ?? d.paymentId}>
          {t('refund.split.returnedOnTerminal', {
            amount: Currency((d.saleCents + d.tipCents) / 100),
            card: d.last4 ? ` •••• ${d.last4}` : '',
            when: formatDateTime(d.returnedAt),
            defaultValue: 'Ya se reembolsaron {{amount}} de la tarjeta{{card}} ({{when}}).',
          })}
        </p>
      ))}
      <p>
        {devueltas.some(d => d.fits)
          ? t('refund.split.finishOnPos', {
              defaultValue: 'Si fue por estos productos, no lo reembolses aquí completo: termina en el punto de venta (Transacciones), que sólo saca lo que falta.',
            })
          : t('refund.split.notAgain', { defaultValue: 'Si fue por estos productos, ese dinero ya quedó registrado: no lo reembolses ni lo anotes otra vez.' })}
      </p>
    </div>
  )
}

/** De qué cobro sale cada peso y quién lo entrega: cada parte regresa por su medio. */
function PartesDelReembolso({
  partes,
  conPropina,
  t,
}: {
  partes: ParteDelReembolso[]
  conPropina: boolean
  t: (k: string, o?: any) => string
}) {
  const queHacer = (p: ParteDelReembolso) =>
    p.refundToGiftCardBalance
      ? t('refund.split.giftCard', { defaultValue: 'Regresa a su tarjeta de regalo.' })
      : saleDeLaCaja(p)
        ? t('refund.split.cash', { defaultValue: 'Sale de la caja.' })
        : p.method === 'BANK_TRANSFER' || p.method === 'TRANSFER'
          ? t('refund.split.transfer', { defaultValue: 'Tú le haces la transferencia.' })
          : t('refund.split.other', { defaultValue: 'Devuélveselo tú por ese mismo medio.' })
  return (
    <div>
      <p className="font-medium">
        {partes.length === 1
          ? t('refund.split.headingOther', { defaultValue: 'Sale de otro cobro de esta cuenta' })
          : t('refund.split.heading', { count: partes.length, defaultValue: `Sale de ${partes.length} cobros de esta cuenta` })}
      </p>
      <ul className="mt-2 space-y-2">
        {partes.map(p => (
          <li key={p.paymentId} className="flex items-start justify-between gap-3">
            <span className="min-w-0">
              <span className="block">{p.label || etiquetaDeMetodo(p.method, t)}</span>
              <span className="block text-xs text-muted-foreground">{queHacer(p)}</span>
            </span>
            <span className="font-medium tabular-nums whitespace-nowrap">
              {Currency((p.saleCents + (conPropina ? p.tipCents : 0)) / 100)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function ConfirmBody({
  amountToRefund,
  filaDelMetodo,
  methodLabel,
  partes,
  reason,
  onReasonChange,
  reasons,
  tipAmount,
  includeTip,
  onIncludeTipChange,
  t,
}: {
  /** Artículos + propina (si la casilla está marcada): lo que de verdad se devuelve. */
  amountToRefund: number
  /** «Reembolsar a», o «Se cobró con» si aquí sólo se anota. */
  filaDelMetodo: string
  methodLabel: string
  /** hz:801a9cf9:D2: si sale de otros cobros de la cuenta, cuánto de cada uno. */
  partes?: ParteDelReembolso[]
  reason: Reason | ''
  onReasonChange: (r: Reason) => void
  reasons: { value: Reason; label: string }[]
  /** Propina que aún se puede devolver; con 0 no se muestra la casilla. */
  tipAmount: number
  includeTip: boolean
  onIncludeTipChange: (v: boolean) => void
  t: (k: string, o?: any) => string
}) {
  return (
    <>
      <div>
        <h3 className="text-lg font-semibold">
          {t('refund.confirmHeading', { defaultValue: 'Selecciona el motivo del reembolso' })}
        </h3>
      </div>
      <div className="rounded-lg border border-border/60 divide-y divide-border/60 text-sm">
        <Row
          label={filaDelMetodo}
          value={partes ? <PartesDelReembolso partes={partes} conPropina={includeTip} t={t} /> : <span>{methodLabel}</span>}
        />
        <Row
          label={t('refund.amount.importe', { defaultValue: 'Importe' })}
          value={
            <>
              <span>{Currency(amountToRefund)}</span>
              {tipAmount > 0 && (
                <p className="text-xs text-muted-foreground mt-0.5">
                  {includeTip
                    ? t('refund.items.tipIncluded', {
                        defaultValue: `Incluye ${Currency(tipAmount)} de propina`,
                        amount: Currency(tipAmount),
                      })
                    : t('refund.items.tipUntouched', { defaultValue: 'Sin tocar la propina' })}
                </p>
              )}
            </>
          }
        />
        <div className="flex items-center">
          <div className="w-1/3 px-4 py-3 bg-muted/30 text-muted-foreground">
            {t('refund.amount.reason', { defaultValue: 'Motivo del reembolso' })}
          </div>
          <div className="flex-1 px-4 py-2">
            <Select value={reason} onValueChange={v => onReasonChange(v as Reason)}>
              <SelectTrigger className="border-0 shadow-none focus:ring-0">
                <SelectValue placeholder={t('refund.amount.selectReason', { defaultValue: 'Selecciona un motivo' })} />
              </SelectTrigger>
              <SelectContent>
                {reasons.map(r => (
                  <SelectItem key={r.value} value={r.value}>
                    {r.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      </div>

      {tipAmount > 0 && (
        <label className="flex items-start gap-3 rounded-lg border border-border/60 bg-muted/20 px-4 py-3 cursor-pointer">
          <Checkbox checked={includeTip} onCheckedChange={v => onIncludeTipChange(v === true)} className="mt-0.5" />
          <div className="flex-1">
            <div className="text-sm font-medium">
              {t('refund.items.includeTip', { defaultValue: 'Incluir propina en el reembolso' })}
            </div>
            <div className="text-xs text-muted-foreground mt-0.5">
              {includeTip
                ? t('refund.items.includeTipOn', { defaultValue: 'Se reembolsa también la propina.' })
                : t('refund.items.includeTipOff', {
                    defaultValue: 'Solo se reembolsan los productos; la propina queda intacta.',
                  })}
            </div>
          </div>
          <span className="text-sm text-muted-foreground whitespace-nowrap self-center">{Currency(tipAmount)}</span>
        </label>
      )}
    </>
  )
}

function AmountBody({
  sinMaximo,
  ventaSinPaquete,
  amountStr,
  onAmountChange,
  maxRefundable,
  filaDelMetodo,
  methodLabel,
  reason,
  onReasonChange,
  reasons,
  overLimit,
  ilegible,
  paymentTipAmount,
  includeTip,
  onIncludeTipChange,
  t,
}: {
  /** El tope del paquete aún no se sabe: no se enseña un máximo que no es. */
  sinMaximo?: boolean
  /** Con paquete: lo más que sale de la venta. Lo que pase de ahí el servidor lo toma de la propina, y la casilla lo dice. */
  ventaSinPaquete?: number
  amountStr: string
  onAmountChange: (s: string) => void
  maxRefundable: number
  filaDelMetodo: string
  methodLabel: string
  reason: Reason | ''
  onReasonChange: (r: Reason) => void
  reasons: { value: Reason; label: string }[]
  overLimit: boolean
  /** Hay algo escrito y no se puede leer como importe. */
  ilegible: boolean
  paymentTipAmount: number
  includeTip: boolean
  onIncludeTipChange: (v: boolean) => void
  t: (k: string, o?: any) => string
}) {
  return (
    <>
      <div>
        <h3 className="text-lg font-semibold">
          {t('refund.amount.heading', { defaultValue: 'Selecciona el importe a reembolsar' })}
        </h3>
        <p className="text-sm text-muted-foreground mt-1">
          {t('refund.amount.note1', {
            defaultValue:
              'Al reembolsar un importe (en lugar de un producto específico) puede haber discrepancias en tu inventario y en tus informes de ventas de productos.',
          })}
        </p>
      </div>

      <div className="rounded-lg border border-border/60 divide-y divide-border/60 text-sm">
        <Row label={filaDelMetodo} value={<span className="text-muted-foreground">{methodLabel}</span>} />
        <div className="flex items-center">
          <div className="w-1/3 px-4 py-3 bg-muted/30 text-muted-foreground">
            {t('refund.amount.importe', { defaultValue: 'Importe' })}
          </div>
          <div className="min-w-0 flex-1 px-4 py-2">
            {/* En un teléfono el máximo baja de renglón: si no, tapa lo que se está escribiendo. */}
            <div className="flex flex-wrap items-center justify-end gap-x-2">
              <Input
                inputMode="decimal"
                placeholder="$0.00"
                value={amountStr}
                onChange={e => onAmountChange(e.target.value)}
                className="w-0 min-w-24 flex-1 border-0 shadow-none focus-visible:ring-0 text-right"
                autoFocus
                aria-invalid={ilegible}
                aria-describedby={ilegible ? 'refund-amount-unreadable' : undefined}
              />
              {!sinMaximo && (
                <span className="text-xs text-muted-foreground whitespace-nowrap">
                  {Currency(maxRefundable)} {t('refund.amount.asMax', { defaultValue: 'como máximo' })}
                </span>
              )}
            </div>
            {ilegible && (
              <p id="refund-amount-unreadable" role="status" className="py-1 text-xs text-destructive">
                {t('refund.amount.unreadable', { defaultValue: 'Escribe el importe con números, por ejemplo 1200 o 1,200.50' })}
              </p>
            )}
          </div>
        </div>
        <div className="flex items-center">
          <div className="w-1/3 px-4 py-3 bg-muted/30 text-muted-foreground">
            {t('refund.amount.reason', { defaultValue: 'Motivo del reembolso' })}
          </div>
          <div className="flex-1 px-4 py-2">
            <Select value={reason} onValueChange={v => onReasonChange(v as Reason)}>
              <SelectTrigger className="border-0 shadow-none focus:ring-0">
                <SelectValue placeholder={t('refund.amount.selectReason', { defaultValue: 'Selecciona un motivo' })} />
              </SelectTrigger>
              <SelectContent>
                {reasons.map(r => (
                  <SelectItem key={r.value} value={r.value}>
                    {r.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      </div>

      {paymentTipAmount > 0 && (
        <label className="flex items-start gap-3 rounded-lg border border-border/60 bg-muted/20 px-4 py-3 cursor-pointer">
          <Checkbox
            checked={includeTip}
            onCheckedChange={v => onIncludeTipChange(v === true)}
            className="mt-0.5"
          />
          <div className="flex-1">
            <div className="text-sm font-medium">
              {t('refund.amount.includeTip', { defaultValue: 'Incluir propina en el reembolso' })}
            </div>
            <div className="text-xs text-muted-foreground mt-0.5">
              {includeTip && ventaSinPaquete !== undefined
                ? t('refund.amount.includeTipPack', {
                    amount: Currency(ventaSinPaquete),
                    defaultValue: 'De la venta salen hasta {{amount}}; lo demás sale de la propina.',
                  })
                : includeTip
                ? t('refund.amount.includeTipOn', {
                    defaultValue:
                      'El reembolso se divide proporcionalmente entre la venta y la propina del pago original.',
                  })
                : t('refund.amount.includeTipOff', {
                    defaultValue:
                      'Solo se reembolsa el producto; la propina queda intacta.',
                  })}
            </div>
          </div>
          <span className="text-sm text-muted-foreground whitespace-nowrap self-center">
            {Currency(paymentTipAmount)}
          </span>
        </label>
      )}

      {overLimit && !sinMaximo && (
        <p className="text-sm text-destructive">
          {t('refund.amount.exceeds', { defaultValue: 'El importe excede el máximo reembolsable' })}
        </p>
      )}
    </>
  )
}

function TabButton({
  active,
  onClick,
  label,
  disabled,
}: {
  active: boolean
  onClick: () => void
  label: string
  disabled?: boolean
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={`py-3 text-sm transition-colors ${
        active
          ? 'border-2 border-foreground rounded-lg m-2 font-semibold'
          : 'bg-muted/30 text-muted-foreground hover:bg-muted/50 disabled:opacity-50 disabled:cursor-not-allowed'
      }`}
    >
      {label}
    </button>
  )
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex">
      <div className="flex w-1/3 items-center px-4 py-3 bg-muted/30 text-muted-foreground text-sm">{label}</div>
      <div className="flex-1 px-4 py-3 text-sm">{value}</div>
    </div>
  )
}
