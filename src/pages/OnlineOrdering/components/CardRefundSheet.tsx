/**
 * «Devolver a la tarjeta» de un pedido en línea cobrado con tarjeta, y «Devolver por otro medio» si la devolución falló DESPUÉS.
 * Patrón de `IssueRefundSheet`, pero el monto viaja en PESOS como texto («120.50»), nunca centavos (contrato del servidor).
 * 🔴 Nada se decide aquí que el servidor ya decide: el tope es una pista (manda su `400 CARD_REFUND_EXCEEDS_REMAINING`) y el texto de
 * cada desenlace sale de `cardRefundStatus`.
 */
import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'

import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { useAccess } from '@/hooks/use-access'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useToast } from '@/hooks/use-toast'
import { falloDeCarga } from '@/lib/falloDeCarga'
import { createCardRefund, listCardRefunds, onlineOrderingKeys, resolveCardRefund, serverMessage } from '@/services/onlineOrdering.service'
import type {
  CardRefund,
  CardRefundDestino,
  CardRefundReason,
  CardRefundResolveMethod,
  CardRefundResult,
  EfectoDeDevolucion,
  InboxOrder,
} from '@/types/onlineOrdering'
import { Currency } from '@/utils/currency'
import { useVenueDateTime } from '@/utils/datetime'

import {
  avisarSinSaldo,
  escucharSinSaldo,
  llaveEnDuda,
  mandarConLlave,
  ponerDuda,
  pudoSeguirEnCamino,
  quedoSinRespuesta,
  quitarDuda,
  sigueEnCamino,
  useDuda,
} from '../lib/devolucionEnDuda'
import { accionesEnEspera, marcaDelPedido } from '../lib/marcaDelPedido'
import { usePedidoEnLinea } from '../lib/usePedidoEnLinea'
import { invalidateToPay } from '../lib/toPayLive'
import { MarcaDelPedido } from './OrderCard'

const REASONS: CardRefundReason[] = ['RETURNED_GOODS', 'ACCIDENTAL_CHARGE', 'CANCELLED_ORDER', 'FRAUDULENT_CHARGE', 'OTHER']
const NOTE_MAX = 200 // el mismo tope del servidor

/** El texto de cada estado de una devolución (la lista y el desenlace usan el mismo). */
const STATUS_KEY: Record<string, string> = {
  SUCCEEDED: 'cardRefund.outcome.done',
  RECORDED: 'cardRefund.outcome.done',
  REQUESTED: 'cardRefund.outcome.sending',
  SENDING: 'cardRefund.outcome.sending',
  PENDING: 'cardRefund.outcome.processing',
  FAILED: 'cardRefund.outcome.failed',
  CANCELED: 'cardRefund.outcome.failed',
  REVERSED: 'cardRefund.outcome.reversed',
  RESOLVED: 'cardRefund.outcome.resolved',
}
const statusKey = (s: string | undefined) => (s && STATUS_KEY[s]) || 'cardRefund.outcome.unknown'

/**
 * El desenlace de `POST …/card-refund`. `UNKNOWN` = el servidor quedó en duda (su recorrido la termina): «en proceso, revisa». Lo
 * demás por `cardRefundStatus`, nunca por `status` (en una repetición dice `RECORDED` también para REVERSED y RESOLVED).
 */
const outcomeKey = (r: Pick<CardRefundResult, 'status' | 'cardRefundStatus'>) =>
  r.status === 'UNKNOWN' ? statusKey(undefined) : statusKey(r.cardRefundStatus)

const cents = (pesos: string | number) => Math.round(Number(pesos) * 100)

/**
 * Lo que aún se puede devolver, en centavos: lo cobrado menos todo lo que no sea FAILED o CANCELED. Una REVERSED sigue en el libro del
 * servidor (su tope la descuenta): ese dinero se devuelve por otro medio, no a la tarjeta (Q1).
 */
const refundableCents = (capturedAmount: number | null | undefined, refunds: CardRefund[]) =>
  Math.max(
    0,
    cents(capturedAmount ?? 0) -
      refunds.filter(r => r.status !== 'FAILED' && r.status !== 'CANCELED').reduce((sum, r) => sum + cents(r.amount), 0),
  )

/** «120.5» ⇒ 12050 centavos; vacío, cero, negativo o con más de 2 decimales ⇒ null. */
const parseCents = (s: string): number | null => {
  const v = s.trim()
  if (!/^\d+(\.\d{1,2})?$/.test(v)) return null
  const c = cents(v)
  return c > 0 ? c : null
}

/** El servidor pudo haberla hecho sin que nos enteráramos: sin respuesta, 5xx o 408. Se reintenta con la MISMA llave. */
const inDoubt = (err: unknown) => {
  const status = (err as { response?: { status?: unknown } } | undefined)?.response?.status
  return typeof status !== 'number' || status >= 500 || status === 408
}
const codeOf = (err: unknown) => (err as { response?: { data?: { code?: unknown } } } | undefined)?.response?.data?.code
/** Ruling 98: contestó NUESTRO servidor (su error trae JSON): esa petición ya terminó. */
const contestoElServidor = (err: unknown) => {
  const data = (err as { response?: { data?: unknown } } | undefined)?.response?.data
  return typeof data === 'object' && data !== null
}

// D661: el destino viaja sólo en un pedido de «Nadie» (en «Mi equipo» la petición queda como siempre, sin él).
// hz:be9ff982:D1: el `efecto` que vio quien confirma viaja siempre que el SERVIDOR lo dijo; él lo compara y, si cambió, no aplica nada.
type RefundBody = {
  amount: string
  reason: CardRefundReason
  note?: string
  destino?: CardRefundDestino
  efecto?: EfectoDeDevolucion
}
const bodyOf = (
  amount: string,
  reason: CardRefundReason,
  note: string,
  destino?: CardRefundDestino,
  efecto?: EfectoDeDevolucion,
): RefundBody => ({
  amount,
  reason,
  ...(note ? { note } : {}),
  ...(destino ? { destino } : {}),
  ...(efecto ? { efecto } : {}),
})
const sigOf = (b: RefundBody) => JSON.stringify(b)

/** D661: el saldo a favor no se pudo (sin clienta, sin teléfono verificado, otro teléfono, sin llaves, tope…): queda la tarjeta. */
const sinSaldoAFavor = (code: unknown) =>
  typeof code === 'string' && (code.startsWith('STORE_CREDIT_') || code === 'REFUND_DESTINATION_NOT_AVAILABLE')
/** D661: un estado pasajero, no un error: el texto del servidor dice qué hacer y la lista se relee sola. */
const PASAJERO = new Set(['PRINT_IN_FLIGHT', 'ORDER_STATE_CHANGED'])

/**
 * Nunca devolver dos veces lo decide el SERVIDOR, no el navegador (Codex panel r4): cada devolución dice cuál es la última que vio el
 * operador, y bajo el candado de la orden sólo pasa si sigue siendo la última. Da igual el orden, la demora, las pestañas o las personas.
 * Por eso aquí no se guarda nada entre aperturas, salvo lo mandado sin respuesta (Ruling 61, `lib/devolucionEnDuda`): ese envío puede
 * ganar todavía y, hasta saber qué pasó, sólo se reintenta igual. Lo que se manda se congela en la memoria de la hoja: tocar otra vez lo
 * mismo reusa llave y vista (replay si ya llegó); una relectura NUNCA renueva la vista de un envío (si la lista cambió, hay que decidir
 * otra vez).
 */
type Attempt = { key: string; expected: string | null; sig: string }
/**
 * Ruling 61: lo que se mandó y todavía no se sabe en qué quedó (se anota ANTES de mandar); mientras exista, sólo se reintenta eso mismo
 * (`lib/devolucionEnDuda`). `desde`: cuándo salió la última petición con esa llave (la salida de 10 minutos cuenta desde ahí).
 */
type EnDuda = { body: RefundBody; attempt: Attempt; desde: number }
/** Ruling 61: muy por encima de la revisión de Stripe del SERVIDOR, que corre antes de crear la fila. */
const SALIDA_MS = 10 * 60_000

/** Ruling 60: las devoluciones que siguen en camino (la misma regla que el seguimiento público llama `PENDING`). */
const EN_CAMINO = new Set(['REQUESTED', 'SENDING', 'PENDING'])

const RECENT_MS = 10 * 60_000
/** Ayuda para el operador, no la garantía: una del mismo monto de hace ≤ 10 min que sí devolvió o va en curso. */
const recentTwin = (amount: string, refunds: CardRefund[], now: number) =>
  refunds.find(
    r =>
      cents(r.amount) === cents(amount) && r.status !== 'FAILED' && r.status !== 'CANCELED' && now - Date.parse(r.createdAt) <= RECENT_MS,
  )

const isCardCaptured = (o: Pick<InboxOrder, 'paymentMode' | 'card'>) => o.paymentMode === 'CARD_ONLINE' && o.card?.status === 'CAPTURED'

/**
 * El botón y su hoja. Quien lo pinta ya comprobó `payments:refund` (el servidor lo vuelve a exigir). D661: un pedido de «Nadie» se
 * devuelve completo, a saldo a favor o a su tarjeta: «Cancelar y devolver» mientras está por entregar, «Devolver» ya cerrado o mientras
 * espera su llegada (hz:be9ff982:D1: no hay nada en marcha que cancelar), y «Ver reembolso» si ya se reembolsó todo. Con `onOpen` la hoja
 * la pinta quien lo pasa: en la Bandeja el renglón puede salir con la hoja abierta, y ella no se cierra sola.
 */
export function CardRefundButton({
  venueId,
  order,
  disabled,
  onOpen,
}: {
  venueId: string
  order: InboxOrder
  disabled?: boolean
  onOpen?: () => void
}) {
  const { t } = useTranslation('onlineOrdering')
  const [open, setOpen] = useState(false)
  if (!isCardCaptured(order)) return null
  const label =
    order.requiresAcceptance !== false
      ? 'cardRefund.open'
      : marcaDelPedido(order)?.startsWith('refunded')
        ? 'cardRefund.nadie.ver'
        : order.status === 'COMPLETED' || accionesEnEspera(order).reembolsar
          ? 'cardRefund.nadie.open'
          : 'cardRefund.nadie.cancelAndRefund'
  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={disabled}
        onClick={onOpen ?? (() => setOpen(true))}
        data-tour="online-order-card-refund"
      >
        {t(label)}
      </Button>
      {open && <CardRefundSheet venueId={venueId} order={order} onClose={() => setOpen(false)} />}
    </>
  )
}

/**
 * El detalle de la cuenta (vive siempre; la bandeja sólo guarda 24 h). Sólo una cuenta de origen en línea (`WEB`, o sin el dato) se
 * consulta por la ruta de S3; su 404 llega como `null` = no es pedido en línea, sin botón. D661: en qué quedó el pedido lo ve quien
 * ve la cuenta (`orders:read`, lo que pide esa ruta); el botón, sólo quien puede devolver (`payments:refund`).
 */
export function OrderCardRefund({ venueId, orderId, source }: { venueId: string; orderId: string; source?: string | null }) {
  const { can } = useAccess()
  const {
    aplica,
    lectura: { data },
    fresca,
  } = usePedidoEnLinea(venueId, orderId, source)
  const canRefund = can('payments:refund')
  // Ruling 102: en qué quedó, sólo con una lectura de esta apertura (la de la caché puede ser de antes de una reversa).
  const marca = fresca && !!data && !!marcaDelPedido(data)
  if (!aplica || !data || (!(canRefund && isCardCaptured(data)) && !marca)) return null
  // D661: junto al botón, en qué quedó un pedido de «Nadie» («Devolviendo…», «Devuelto», «No lo recogió»).
  return (
    <div className="flex flex-wrap items-center gap-2">
      {marca && <MarcaDelPedido order={data} />}
      {canRefund && <CardRefundButton venueId={venueId} order={data} />}
    </div>
  )
}

/** `enLaBandeja` (sólo si la pinta la Bandeja): en qué va el pedido en su última lectura. */
export function CardRefundSheet({
  venueId,
  order,
  enLaBandeja,
  onClose,
}: {
  venueId: string
  order: InboxOrder
  enLaBandeja?: string | null
  onClose: () => void
}) {
  const { t } = useTranslation('onlineOrdering')
  const { t: tPay } = useTranslation('payment')
  const { toast } = useToast()
  const { can } = useAccess()
  const { formatDateTime } = useVenueDateTime()
  const { venue } = useCurrentVenue()
  const qc = useQueryClient()
  // D661: «Nadie» (los pedidos que entran solos) se devuelve completo, a saldo a favor o a su tarjeta; «Mi equipo», como siempre.
  const nadie = order.requiresAcceptance === false
  const negocio = venue?.name ?? t('cardRefund.destino.thisBusiness')

  // null = el cajero no ha tocado el monto: va lo que queda (la pista).
  const [amountStr, setAmountStr] = useState<string | null>(null)
  const [reason, setReason] = useState<CardRefundReason | null>(null)
  const [note, setNote] = useState('')
  // D661: nada viene elegido (decide quien devuelve). `sinSaldo` = por qué el saldo a favor no se puede (texto del servidor);
  // `porFuera` = ya se devolvió por fuera de Avoqado, en Stripe: no se ofrece ningún destino. Los dos son del pedido: duran lo que la hoja.
  const [destino, setDestino] = useState<CardRefundDestino | null>(null)
  const [sinSaldo, setSinSaldo] = useState<string | null>(null)
  const [porFuera, setPorFuera] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<{ sig: string; amount: string; minutes: number } | null>(null)
  // La última devolución y el efecto que ve el operador. `undefined` = falta una lectura posterior a `readAfter`: sin ella no se manda.
  const [seen, setSeen] = useState<{ latest: string | null; efecto?: EfectoDeDevolucion } | undefined>(undefined)
  const [readAfter, setReadAfter] = useState(() => Date.now())
  const [changed, setChanged] = useState<string | null>(null) // por qué hay que decidir otra vez
  const [other, setOther] = useState<{ id: string; method: CardRefundResolveMethod } | null>(null)
  const attempt = useRef<Attempt | null>(null)
  const busy = useRef(false) // candado síncrono: `isPending` aún no cambia en el segundo de dos clics pegados
  const resolviendo = useRef(false) // lo mismo para «Sí, registrar» (full-testing r2: dos POST y dos avisos que se contradicen)
  // Ruling 61: lo mandado puede ganar hasta que se sepa qué pasó. Destino, monto, motivo, nota y llave quedan fijos desde que sale (también
  // si la hoja se cierra y se vuelve a abrir); sin una respuesta definitiva, sólo «Reintentar» (lo mismo) y «Cerrar».
  const enDuda = useDuda<EnDuda>(venueId, order.orderId)
  const ponerEnDuda = (d: EnDuda) => ponerDuda(venueId, order.orderId, d)
  /** Sólo la duda de ESA llave: la respuesta tardía de una petición vieja no suelta la de un envío nuevo (limpieza final). */
  const soltarDuda = (key: string) => quitarDuda(venueId, order.orderId, key)
  // La respuesta puede llegar con la hoja ya cerrada (sus avisos siguen corriendo): lo que sólo se pinta en la hoja va en un aviso.
  const abierta = useRef(true)
  useEffect(() => {
    abierta.current = true
    return () => {
      abierta.current = false
    }
  }, [])
  // Por qué el saldo a favor no se pudo, aunque lo haya contestado la petición de una hoja ya cerrada de este pedido. Ruling 101: sólo si
  // es el intento que esta hoja enseña (el que tiene en duda, o el suyo); el de un intento viejo nunca cambia lo que ella eligió después.
  // D1 (full-testing 21-nov): la hoja NO elige la tarjeta por el operador; queda sin destino y «Devolver» apagado hasta que la elija él
  // (si no, el segundo clic de un doble clic devolvía a la tarjeta sin que nadie la eligiera).
  useEffect(
    () =>
      escucharSinSaldo(venueId, order.orderId, (texto, key) => {
        if (key !== llaveEnDuda(venueId, order.orderId) && key !== attempt.current?.key) return false
        setSinSaldo(texto)
        setDestino(null)
        return true
      }),
    [venueId, order.orderId],
  )

  const listKey = onlineOrderingKeys.cardRefunds(venueId, order.orderId)
  // Cada apertura lee la lista aunque haya caché: lo que se decide debe salir de una lectura de ahora.
  const list = useQuery({ queryKey: listKey, queryFn: () => listCardRefunds(venueId, order.orderId), refetchOnMount: 'always' })
  const refunds = list.data?.refunds
  const efecto = list.data?.efecto
  const latest = refunds ? (refunds[0]?.id ?? null) : undefined
  const hint = refunds ? refundableCents(order.card?.capturedAmount, refunds) : null
  const fullAmount = hint ? (hint / 100).toFixed(2) : ''
  // «Nadie»: siempre lo que queda, el 100 % y sin editar (el servidor contesta FULL_REFUND_ONLY a otra cosa).
  const shownAmount = nadie ? fullAmount : (amountStr ?? fullAmount)
  const amountCents = parseCents(shownAmount)
  const sendDestino = nadie ? (destino ?? undefined) : undefined
  const currentSig =
    amountCents && reason && (!nadie || destino)
      ? sigOf(bodyOf((amountCents / 100).toFixed(2), reason, note.trim(), sendDestino, seen?.efecto))
      : null

  const clearForm = () => {
    setAmountStr(null)
    setReason(null)
    setNote('')
    setDestino(null)
    setConfirm(null)
    attempt.current = null
  }
  /** Decidir otra vez: formulario vacío y una lectura posterior a este momento; hasta entonces «Devolver» queda apagado. */
  const startOver = () => {
    clearForm()
    setSeen(undefined)
    setReadAfter(Date.now())
  }

  // Todo lo que lee este pedido: la lista de devoluciones (va dentro de la llave del pedido), el pedido del detalle, la Bandeja,
  // «Por entregar» (D661: ahí se ve «Devolviendo…» y de ahí sale al cerrarse) y la cuenta.
  const reread = () => {
    void qc.invalidateQueries({ queryKey: onlineOrderingKeys.order(venueId, order.orderId) })
    void qc.invalidateQueries({ queryKey: onlineOrderingKeys.inbox(venueId) })
    void invalidateToPay(qc, venueId)
    void qc.invalidateQueries({ queryKey: ['order', venueId, order.orderId] })
  }

  const refund = useMutation({
    mutationFn: (v: { body: RefundBody; attempt: Attempt }) =>
      mandarConLlave(v.attempt.key, () =>
        createCardRefund(venueId, order.orderId, { ...v.body, expectedLatestRefundId: v.attempt.expected }, v.attempt.key),
      ),
    onSuccess: (res, v) => {
      soltarDuda(v.attempt.key) // una respuesta definitiva para esa llave
      const failed = res.cardRefundStatus === 'FAILED' || res.cardRefundStatus === 'CANCELED'
      // También con FAILED: mientras tardó la respuesta pudo hacerse otra devolución, y el formulario lleno se la saltaría (Codex panel r5).
      startOver()
      // D661: a saldo a favor nace `RESOLVED` (en la tarjeta eso significa «ya se devolvió por otro medio»): se dice lo que es.
      const title =
        v.body.destino === 'STORE_CREDIT' && res.status === 'RECORDED' ? t('cardRefund.outcome.storeCredit') : t(outcomeKey(res))
      toast({ title, ...(failed ? { variant: 'destructive' as const } : {}) })
    },
    onError: (err, v) => {
      const code = codeOf(err)
      // Ruling 61 (enmendado): una respuesta pasajera —sin respuesta, 5xx, 408, o el SERVIDOR pidiendo intentar en un momento
      // (STRIPE_REFUND_CHECK_UNAVAILABLE, PRINT_IN_FLIGHT, ORDER_STATE_CHANGED)— no dice qué pasó con una petición anterior con la misma
      // llave: la duda (anotada al mandar) se queda y sólo se ofrece «Reintentar». Con código, su texto; un 5xx o 408 sin código sí
      // respondió («no fue definitiva»); «No hubo respuesta» sólo cuando de verdad no llegó nada.
      if (inDoubt(err) || (typeof code === 'string' && PASAJERO.has(code))) {
        const respondio = !!(err as { response?: unknown } | undefined)?.response
        // Ruling 98: sin respuesta de NUESTRO servidor (nada, o la página de error de un intermediario), la petición pudo seguir en él.
        if (!contestoElServidor(err)) quedoSinRespuesta(v.attempt.key)
        const porDefecto = t(respondio ? 'cardRefund.notDefinitive' : 'cardRefund.noResponse')
        return toast({ title: typeof code === 'string' ? serverMessage(err, porDefecto) : porDefecto })
      }
      // Ruling 90: otra petición con esta llave sigue en camino desde esta pestaña (p. ej. la primera, de una hoja ya cerrada): este
      // rechazo no dice qué hará ella. Destino, monto y llave siguen fijos, con «Reintentar»; decide su respuesta.
      if (sigueEnCamino(v.attempt.key)) {
        return toast({ title: serverMessage(err, t('cardRefund.error')), description: t('cardRefund.firstInFlight') })
      }
      // Ruling 98: lo mismo si una petición de esta llave quedó sin respuesta: pudo seguir en el SERVIDOR (su revisión de Stripe corre
      // antes de cualquier candado). Sólo con un rechazo de saldo a favor, lo único que puede cambiar después (un gerente lo desbloquea);
      // los demás rechazos definitivos sueltan como siempre. La salida de 10 minutos sigue.
      if (typeof code === 'string' && code.startsWith('STORE_CREDIT_') && pudoSeguirEnCamino(v.attempt.key)) {
        return toast({ title: serverMessage(err, t('cardRefund.error')), description: t('cardRefund.firstMaybeInFlight') })
      }
      const texto = serverMessage(err, t('cardRefund.error'))
      // D661: el saldo a favor no se pudo: se dice por qué y queda «A su tarjeta» por elegir (D1), en la hoja que enseña este intento (la que lo
      // mandó pudo cerrarse y reabrirse). Ruling 101: se avisa ANTES de soltar la duda (así la hoja reabierta lo reconoce como suyo); si
      // ninguna hoja lo toma, en un aviso, sin cambiar lo que nadie eligió.
      if (sinSaldoAFavor(code)) {
        const tomado = avisarSinSaldo(venueId, order.orderId, texto, v.attempt.key)
        soltarDuda(v.attempt.key)
        attempt.current = null
        if (!tomado) toast({ title: texto, variant: 'destructive' })
        return
      }
      soltarDuda(v.attempt.key) // un rechazo definitivo: esa llave no hizo ni va a hacer nada
      attempt.current = null
      // Con la hoja ya cerrada, lo que se pinta en ella nadie lo ve: también va en un aviso (que sepa que no se devolvió).
      const siCerrada = () => !abierta.current && toast({ title: texto, variant: 'destructive' })
      // Otra devolución entró primero: la suya no se hizo.
      if (code === 'CARD_REFUND_STALE_VIEW') {
        startOver()
        setChanged(t('cardRefund.changed'))
        siCerrada()
        return
      }
      // hz:be9ff982:D1: el pedido ya no está como lo vio quien confirmó (o el SERVIDOR pide el efecto y esta hoja no lo tenía): no se
      // aplicó nada. Se dice con su texto, se vuelve a leer y se decide otra vez; nunca se reenvía solo.
      if (code === 'REFUND_EFFECT_CHANGED' || code === 'REFUND_EFFECT_REQUIRED') {
        startOver()
        setChanged(texto)
        siCerrada()
        return
      }
      // D661: alguien ya devolvió este cobro por fuera, directo en Stripe: ningún destino ni reintento; se termina desde Stripe.
      if (code === 'EXTERNAL_REFUND_DETECTED') {
        setPorFuera(texto)
        siCerrada()
        return
      }
      toast({ title: texto, variant: 'destructive' })
    },
    onSettled: () => {
      busy.current = false
      reread()
    },
  })

  // Lo que ve es lo que decide: si la lista trae otra devolución con la hoja abierta, se avisa y hay que decidir otra vez.
  useEffect(() => {
    if (latest === undefined) return
    if (seen === undefined) {
      if (list.dataUpdatedAt >= readAfter) {
        clearForm() // lo llenado sin ver esta lista no cuenta (Codex panel r6)
        setSeen({ latest, efecto })
      }
    } else if (latest !== seen.latest || efecto !== seen.efecto) {
      clearForm()
      // Con un envío en duda la hoja está fija en lo que se mandó: el cambio de efecto puede ser suyo y no hay nada que decidir.
      if (latest !== seen.latest) setChanged(t('cardRefund.changed'))
      else if (!enDuda && hint) setChanged(t('cardRefund.efectoChanged')) // ya reembolsado, que se cierre no es algo por decidir
      setSeen({ latest, efecto })
    }
  }, [latest, efecto, hint, seen, readAfter, list.dataUpdatedAt, enDuda, t])

  // hz:be9ff982:D1: si en la Bandeja el pedido cambió o salió, se vuelve a leer y el efecto de arriba dice qué cambió. Con la petición de
  // esta hoja en camino se espera: el cambio puede ser ella.
  const vistoEnLaBandeja = useRef(enLaBandeja)
  useEffect(() => {
    if (refund.isPending || vistoEnLaBandeja.current === enLaBandeja) return
    vistoEnLaBandeja.current = enLaBandeja
    void qc.invalidateQueries({ queryKey: onlineOrderingKeys.cardRefunds(venueId, order.orderId) })
  }, [enLaBandeja, refund.isPending, qc, venueId, order.orderId])

  // Ruling 61: si la lista ya trae una devolución más nueva que la que se vio al mandar, se sabe qué pasó (si no fue esa petición, el
  // SERVIDOR ya no la deja hacer otra: pide la misma «última vista»). Una lista sin nada nuevo NO suelta: la primera petición pudo no
  // haber creado su fila todavía (el SERVIDOR revisa Stripe antes de crearla). La salida: una lectura de 10 minutos después de la última
  // petición, sin nada nuevo, ya no puede cruzarse con ella.
  const salidaEn = enDuda ? enDuda.desde + SALIDA_MS : null
  useEffect(() => {
    if (!enDuda || latest === undefined) return
    if (latest !== enDuda.attempt.expected || list.dataUpdatedAt >= enDuda.desde + SALIDA_MS) {
      quitarDuda(venueId, order.orderId, enDuda.attempt.key)
    }
  }, [enDuda, latest, list.dataUpdatedAt, venueId, order.orderId])
  // …y si la hoja sigue abierta, esa lectura se pide sola al cumplirse los 10 minutos.
  useEffect(() => {
    if (salidaEn === null || refund.isPending) return
    const id = setTimeout(
      () => void qc.invalidateQueries({ queryKey: onlineOrderingKeys.cardRefunds(venueId, order.orderId) }),
      Math.max(0, salidaEn - Date.now()) + 100,
    )
    return () => clearTimeout(id)
  }, [salidaEn, refund.isPending, qc, venueId, order.orderId])

  // Sólo se decide con el historial a la vista: si la relectura falló o está en pausa (sin internet), se oculta y no se manda.
  const canSend = seen !== undefined && !list.isError && !list.isPaused

  const resolve = useMutation({
    mutationFn: (v: { refundId: string; method: CardRefundResolveMethod; amount: string }) =>
      resolveCardRefund(venueId, order.orderId, v.refundId, { method: v.method }),
    // D668: se registra ANTES de entregar: «ahora sí, dale…»; una repetición no dice que se entregue otra vez.
    onSuccess: (res, v) =>
      toast({
        title: res.replay
          ? t('cardRefund.other.doneReplay')
          : t(`cardRefund.other.done${v.method}`, { amount: Currency(Number(v.amount)) }),
      }),
    // 409 CASH_DRAWER_NOT_OPEN y los demás: el texto del servidor. Repetir es idempotente.
    onError: err => toast({ title: serverMessage(err, t('cardRefund.error')), variant: 'destructive' }),
    onSettled: () => {
      resolviendo.current = false
      setOther(null)
      reread()
    },
  })

  // D661: en «Nadie» falta elegir a dónde; con una devolución hecha por fuera (en Stripe) no se manda nada.
  const blocked = (nadie && !destino) || !!porFuera

  const submit = (confirmed = false) => {
    if (enDuda || !amountCents || !reason || !canSend || blocked || busy.current) return
    const body = bodyOf((amountCents / 100).toFixed(2), reason, note.trim(), sendDestino, seen.efecto)
    const sig = sigOf(body)
    setChanged(null)
    if (attempt.current?.sig === sig) {
      busy.current = true
      const otraVez = { body, attempt: attempt.current, desde: Date.now() }
      ponerEnDuda(otraVez) // Ruling 61: anotada ANTES de mandar
      return refund.mutate(otraVez)
    }
    if (!confirmed) {
      const now = Date.now()
      const twin = recentTwin(body.amount, refunds ?? [], now)
      if (twin) {
        const minutes = Math.max(0, Math.round((now - Date.parse(twin.createdAt)) / 60_000))
        return setConfirm({ sig, amount: body.amount, minutes })
      }
    }
    setConfirm(null)
    attempt.current = { key: crypto.randomUUID(), expected: seen.latest, sig }
    busy.current = true
    // Ruling 61: anotada ANTES de mandar: si la hoja se cierra mientras dice «Devolviendo…», al volver a abrirla sale fija.
    const envio = { body, attempt: attempt.current, desde: Date.now() }
    ponerEnDuda(envio)
    refund.mutate(envio)
  }

  /** Ruling 61: lo mismo que se mandó, con la misma llave y la misma «última vista»; los 10 minutos cuentan desde este envío. */
  const retry = () => {
    if (!enDuda || busy.current) return
    busy.current = true
    const otraVez = { ...enDuda, desde: Date.now() }
    ponerEnDuda(otraVez)
    refund.mutate(otraVez)
  }
  // Fija (sin la petición de esta hoja en camino): lo único que se puede hacer es «Reintentar» o «Cerrar».
  const fija = !!enDuda && !refund.isPending
  // Limpieza final: cuántos minutos faltan para la salida, contados desde el último envío (y repintados mientras está fija).
  const [, repintar] = useState(0)
  useEffect(() => {
    if (!fija) return
    const id = setInterval(() => repintar(n => n + 1), 30_000)
    return () => clearInterval(id)
  }, [fija])
  const minutosParaSalir = enDuda ? Math.max(1, Math.ceil((enDuda.desde + SALIDA_MS - Date.now()) / 60_000)) : 0

  // Lo que se ve en el formulario: lo mandado mientras esté en duda; si no, lo que se está llenando.
  const destinoVisto = enDuda ? (enDuda.body.destino ?? null) : destino
  const motivoVisto = enDuda ? enDuda.body.reason : reason
  const notaVista = enDuda ? (enDuda.body.note ?? '') : note
  // hz:be9ff982:D1: se elige y se manda sólo con la lista ya leída y algo por reembolsar (o un envío en duda). Antes de leerla decía
  // «Reembolsar $0.00» y lo elegido se borraba al llegar; sin nada por reembolsar, la hoja es sólo el historial.
  // hz:866db0a4:D9: con uno que el banco regresó sin cerrar tampoco: el SERVIDOR rechaza otro y lo que toca es registrar ése.
  const seDebe = !!refunds?.some(r => r.status === 'REVERSED' && !r.reversal?.resolvedAt)
  const formulario = !!enDuda || (seen !== undefined && !!hint && !seDebe)
  // Qué le pasa al pedido: ya reembolsado no se dice (el SERVIDOR contesta ENTREGADO, «se queda como está», también del que se acaba de
  // cerrar). Uno que este panel no conoce no pinta nada.
  const efectoVisto = enDuda ? enDuda.body.efecto : seen?.efecto
  // hz:24d26862:D8: lo pagado con un paquete no es dinero de la tarjeta; se dice antes de confirmar si vuelve solo.
  const creditoTexto = list.data?.credito && formulario ? t(`cardRefund.credito.${list.data.credito}`, { defaultValue: '' }) : ''
  const efectoTexto = efectoVisto && formulario ? t(`cardRefund.efecto.${efectoVisto}`, { defaultValue: '' }) : ''
  // Avisar a cocina: con el efecto que se sabe; sin él (servidor viejo), por el estado, y sólo cuando la lectura ya dijo que no viene.
  const efectoLeido = enDuda?.body.efecto ?? efecto
  const avisarACocina =
    nadie &&
    (efectoLeido
      ? efectoLeido === 'POR_ENTREGAR'
      : refunds !== undefined && order.status !== 'COMPLETED' && !accionesEnEspera(order).reembolsar)
  // Ruling 60: sin nada por devolver a la tarjeta, la hoja dice cómo está el dinero: regresado por el banco (lo que toca hacer), en camino o ya nada.
  const enCamino = !!refunds?.some(r => EN_CAMINO.has(r.status))
  const sinFormulario = seen
    ? t(seDebe ? 'cardRefund.reversedFirst' : enCamino ? 'cardRefund.nadie.inProcess' : 'cardRefund.nadie.nothingLeft')
    : falloDeCarga(list)
      ? null // el historial ya dice que no se pudo cargar
      : t('cardRefund.loading')

  return (
    <Dialog open onOpenChange={open => !open && onClose()}>
      <DialogContent className="flex max-h-[90vh] flex-col overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {nadie ? t('cardRefund.nadie.title', { folio: order.orderNumber }) : t('cardRefund.title', { number: order.orderNumber })}
          </DialogTitle>
          <DialogDescription>
            {formulario ? t(nadie ? 'cardRefund.nadie.description' : 'cardRefund.description') : sinFormulario}
            {/* hz:be9ff982:D1: qué le pasa al pedido, dicho por el SERVIDOR (`efecto`). */}
            {efectoTexto && <span className="block font-medium">{efectoTexto}</span>}
            {creditoTexto && <span className="block font-medium">{creditoTexto}</span>}
            {/* D661: «Cancelar y devolver» no avisa a nadie; quien devuelve le avisa a cocina (límite declarado de la promesa). */}
            {avisarACocina && <span className="block">{t('cardRefund.nadie.kitchen')}</span>}
          </DialogDescription>
        </DialogHeader>

        <section className="space-y-2">
          <h3 className="text-sm font-medium">{t('cardRefund.history')}</h3>
          {/* Lo leído sigue a la vista, marcado como posiblemente viejo; con él no se decide: enviar y resolver quedan bloqueados. */}
          {falloDeCarga(list) && (
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm text-destructive">{t('cardRefund.loadFailed')}</p>
              <Button type="button" size="sm" variant="outline" disabled={list.isFetching} onClick={() => void list.refetch()}>
                {t('cardRefund.reload')}
              </Button>
            </div>
          )}
          {/* hz:be9ff982:D1: «Todavía no hay reembolsos» sólo de una lectura de ahora: la de antes de reembolsar también venía vacía. */}
          {refunds === undefined || (!refunds.length && !seen) ? (
            !falloDeCarga(list) && <Skeleton className="h-12 w-full rounded-lg" />
          ) : !refunds.length ? (
            <p className="text-sm text-muted-foreground">{t('cardRefund.empty')}</p>
          ) : (
            <ul className="divide-y divide-border rounded-lg border border-input">
              {refunds.map(r => (
                <li key={r.id} data-testid={`card-refund-${r.id}`} className="space-y-1 p-3 text-sm">
                  <div className="flex items-center justify-between gap-3">
                    <span className="font-medium">{Currency(Number(r.amount))}</span>
                    {/* D661: la de saldo a favor nace RESOLVED; en la tarjeta eso es «ya se devolvió por otro medio». */}
                    <span className="text-right text-muted-foreground">
                      {t(r.toStoreCredit ? 'cardRefund.outcome.storeCredit' : statusKey(r.status))}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {formatDateTime(r.createdAt)} · {tPay(`refund.reasons.${r.reason}`)}
                  </p>
                  {canSend &&
                    !enDuda &&
                    r.status === 'REVERSED' &&
                    !r.reversal?.resolvedAt &&
                    (other?.id === r.id ? (
                      // Sale de la caja o queda anotado, y no se deshace: nunca con un solo toque (Q1).
                      <div className="space-y-2 pt-1">
                        <p className="text-xs font-medium">
                          {t(`cardRefund.other.confirm${other.method}`, { amount: Currency(Number(r.amount)) })}
                        </p>
                        <div className="flex flex-wrap items-center gap-2">
                          <Button
                            type="button"
                            size="sm"
                            variant="destructive"
                            disabled={resolve.isPending}
                            onClick={() => {
                              if (resolviendo.current) return
                              resolviendo.current = true
                              resolve.mutate({ refundId: r.id, method: other.method, amount: r.amount })
                            }}
                          >
                            {t('cardRefund.other.confirmYes')}
                          </Button>
                          <Button type="button" size="sm" variant="outline" disabled={resolve.isPending} onClick={() => setOther(null)}>
                            {t('cardRefund.other.confirmNo')}
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <span className="text-xs font-medium">{t('cardRefund.other.title')}</span>
                        {can('payments:refund-to-cash') && (
                          <Button type="button" size="sm" variant="outline" onClick={() => setOther({ id: r.id, method: 'CASH' })}>
                            {t('cardRefund.other.cash')}
                          </Button>
                        )}
                        {can('payments:refund') && (
                          <Button type="button" size="sm" variant="outline" onClick={() => setOther({ id: r.id, method: 'BANK_TRANSFER' })}>
                            {t('cardRefund.other.transfer')}
                          </Button>
                        )}
                      </div>
                    ))}
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="space-y-4 empty:hidden">
          {changed && (
            <Alert role="status">
              <AlertDescription>{changed}</AlertDescription>
            </Alert>
          )}
          {fija && (
            <Alert role="status">
              <AlertDescription className="space-y-1">
                <p>{t('cardRefund.lockedTitle')}</p>
                <p>{t('cardRefund.lockedHint')}</p>
                <p>{t('cardRefund.lockedExit', { count: minutosParaSalir })}</p>
              </AlertDescription>
            </Alert>
          )}
          {!enDuda && confirm && confirm.sig === currentSig && (
            <Alert role="alert">
              <AlertDescription className="space-y-2">
                <p>{t('cardRefund.confirmAnother', { amount: Currency(Number(confirm.amount)), minutes: confirm.minutes })}</p>
                <Button type="button" size="sm" variant="destructive" disabled={refund.isPending} onClick={() => submit(true)}>
                  {t('cardRefund.confirmYes')}
                </Button>
              </AlertDescription>
            </Alert>
          )}
          {porFuera && (
            <Alert variant="destructive">
              <AlertDescription>{porFuera}</AlertDescription>
            </Alert>
          )}
        </div>

        {formulario && (
          <>
            <div className="space-y-4">
              {nadie ? (
                <>
                  {!!hint && <p className="text-sm font-medium">{t('cardRefund.nadie.amount', { amount: Currency(hint / 100) })}</p>}
                  <div className="space-y-1.5">
                    <p className="text-sm font-medium">{t('cardRefund.destino.title')}</p>
                    <div className="grid grid-cols-2 gap-2">
                      <Button
                        type="button"
                        className="h-auto whitespace-normal py-2"
                        data-tour="online-order-refund-store-credit"
                        variant={destinoVisto === 'STORE_CREDIT' ? 'default' : 'outline'}
                        aria-pressed={destinoVisto === 'STORE_CREDIT'}
                        disabled={!!sinSaldo || !!porFuera || !!enDuda}
                        onClick={() => setDestino('STORE_CREDIT')}
                      >
                        {t('cardRefund.destino.storeCredit', { negocio })}
                      </Button>
                      <Button
                        type="button"
                        className="h-auto whitespace-normal py-2"
                        data-tour="online-order-refund-card"
                        variant={destinoVisto === 'CARD' ? 'default' : 'outline'}
                        aria-pressed={destinoVisto === 'CARD'}
                        disabled={!!porFuera || !!enDuda}
                        onClick={() => setDestino('CARD')}
                      >
                        {t('cardRefund.destino.card')}
                      </Button>
                    </div>
                    {sinSaldo ? (
                      <p role="alert" className="text-xs">
                        {sinSaldo}
                      </p>
                    ) : (
                      destinoVisto === 'STORE_CREDIT' && (
                        <p className="text-xs text-muted-foreground">{t('cardRefund.destino.storeCreditHelp', { negocio })}</p>
                      )
                    )}
                    {destinoVisto === 'CARD' && <p className="text-xs font-medium">{t('cardRefund.destino.cardFee')}</p>}
                  </div>
                </>
              ) : (
                <>
                  {!!hint && <p className="text-sm font-medium">{t('cardRefund.upTo', { amount: Currency(hint / 100) })}</p>}
                  <div className="space-y-1.5">
                    <Label htmlFor="card-refund-amount">{t('cardRefund.amount')}</Label>
                    <Input
                      id="card-refund-amount"
                      type="number"
                      inputMode="decimal"
                      min={0}
                      step="0.01"
                      value={enDuda ? enDuda.body.amount : shownAmount}
                      disabled={!!enDuda}
                      onChange={e => setAmountStr(e.target.value)}
                    />
                    {!enDuda && shownAmount !== '' && !amountCents && (
                      <p className="text-xs text-destructive">{t('cardRefund.amountInvalid')}</p>
                    )}
                  </div>
                </>
              )}
              <div className="space-y-1.5">
                <p className="text-sm font-medium">{t('cardRefund.reason')}</p>
                <div className="grid grid-cols-2 gap-2">
                  {REASONS.map(r => (
                    <Button
                      key={r}
                      type="button"
                      variant={motivoVisto === r ? 'default' : 'outline'}
                      aria-pressed={motivoVisto === r}
                      disabled={!!enDuda}
                      onClick={() => setReason(r)}
                    >
                      {tPay(`refund.reasons.${r}`)}
                    </Button>
                  ))}
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="card-refund-note">{t('cardRefund.note')}</Label>
                <Textarea
                  id="card-refund-note"
                  maxLength={NOTE_MAX}
                  value={notaVista}
                  disabled={!!enDuda}
                  onChange={e => setNote(e.target.value)}
                />
                <p className="text-right text-xs text-muted-foreground">
                  {notaVista.length}/{NOTE_MAX}
                </p>
              </div>
            </div>

            {/* Pegado abajo: en una pantalla baja la hoja se recorre y «Reintentar» quedaba cortado. El -6 come el relleno de la hoja; la
                hoja va en `flex-col` porque en el `grid` de siempre no se pega (su renglón mide lo mismo que el pie). */}
            <DialogFooter className="sticky -bottom-6 -mx-6 -mb-6 border-t border-border bg-card px-6 pb-6 pt-4">
              {fija ? (
                // Ruling 61: lo único que se puede hacer hasta saber qué pasó.
                <>
                  <Button type="button" variant="outline" onClick={onClose}>
                    {t('cardRefund.close')}
                  </Button>
                  <Button type="button" onClick={retry}>
                    {t('cardRefund.retry')}
                  </Button>
                </>
              ) : (
                <Button
                  type="button"
                  disabled={!amountCents || !reason || !canSend || blocked || refund.isPending}
                  onClick={() => submit()}
                >
                  {refund.isPending
                    ? t('cardRefund.sending')
                    : nadie
                      ? // Ruling 101: el botón dice a dónde va el dinero.
                        t(
                          destino === 'CARD'
                            ? 'cardRefund.nadie.submitCard'
                            : destino === 'STORE_CREDIT'
                              ? 'cardRefund.nadie.submitStoreCredit'
                              : 'cardRefund.nadie.submit',
                          { amount: Currency((amountCents ?? 0) / 100) },
                        )
                      : t('cardRefund.submit')}
                </Button>
              )}
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
