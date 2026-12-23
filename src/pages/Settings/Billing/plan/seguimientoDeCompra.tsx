// Planes libres D3b: lo que pasa con una compra ya aceptada (T4 «Comprar» y T5 «Pagar ahora»): cobrada, activándose o esperando el
// pago en la página de Stripe. Se relee cada 10 s hasta que termina; al terminar se borra la compra guardada (`hybridIntent`).
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { safePaymentUrl } from '@/components/billing/HybridCheckout'
import { Button } from '@/components/ui/button'
import { salesWhatsAppLink } from '@/config/plan-catalog'
import { clearHybridAttempt, readHybridAttempt } from '@/lib/hybridIntent'
import { hybridBilling, type HybridPayment, type HybridPurchase } from '@/services/hybridBilling.service'
import { esConflicto, REFRESH, serverMessage } from './usePlanOperations'

const TERMINADA = ['COMPLETED', 'CANCELLED', 'EXPIRED']
const SIN_COBRO = ['CANCELLED', 'EXPIRED']
const PAGADA = ['PAID', 'DELIVERING']
/** Ya se cobró y se está activando: no se retoma ni se cancela (el SERVIDOR lo rechazaría). */
export const esPagada = (status: string) => PAGADA.includes(status) || status === 'ACTIVATION_PENDING'
const EN_REVISION = ['HYBRID_DELIVERY_UNVERIFIED', 'HYBRID_PAYMENT_REVERSED', 'HYBRID_TRANSFER_REVERSED']
/**
 * Ya la pagó, y no se pudo entregar o ese pago (o el saldo a favor que usó) se devolvió o está en disputa: Avoqado la revisa. Los demás
 * motivos son tropiezos pasajeros de una compra todavía por pagar.
 */
export const enRevision = (compra: Pick<HybridPurchase, 'lastIssue'>) => EN_REVISION.includes(compra.lastIssue ?? '')
/** Lo que ya no espera nada de la dueña: una cotización suelta o una compra terminada. */
export const NO_ABIERTA = ['QUOTED', ...TERMINADA]

export function useSeguimientoDeCompra(venueId: string, pago: HybridPayment | null, alTerminar: () => void) {
  const compraId = pago?.purchaseId ?? null
  const estado = useQuery({
    queryKey: ['hybrid-purchase', venueId, compraId],
    queryFn: () => hybridBilling.purchase(venueId, compraId!),
    enabled: !!compraId,
    retry: false,
    refetchInterval: query => (query.state.data && TERMINADA.includes(query.state.data.status) ? false : 10_000),
    refetchIntervalInBackground: false,
  })
  const terminada = !!estado.data && TERMINADA.includes(estado.data.status)
  useEffect(() => {
    if (compraId && terminada) {
      clearHybridAttempt(venueId, compraId)
      alTerminar()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [compraId, terminada])
  const listo = pago?.status === 'ACTIVE' || estado.data?.status === 'COMPLETED'
  // Codex d3b r1 #3: cancelada o vencida ya no espera pago; su enlace no se ofrece.
  const sinCobro = !listo && (SIN_COBRO.includes(pago?.status ?? '') || SIN_COBRO.includes(estado.data?.status ?? ''))
  const revision = !listo && !sinCobro && !!estado.data && enRevision(estado.data)
  const activando = !listo && !sinCobro && (pago?.status === 'ACTIVATION_PENDING' || PAGADA.includes(estado.data?.status ?? ''))
  const urlDePago = listo || activando || sinCobro || revision ? null : safePaymentUrl(pago?.paymentUrl)
  return { listo, activando, sinCobro, revision, urlDePago }
}

export function useTextoDelSeguimiento() {
  const { t } = useTranslation('billing')
  return (s: ReturnType<typeof useSeguimientoDeCompra>, planName: string) =>
    s.listo
      ? t('tuPlan.d3b.compra.listo', { plan: planName })
      : s.sinCobro
        ? t('tuPlan.d3b.compra.sinCobro')
        : s.revision
          ? t('tuPlan.d3b.abierta.revision', { lista: planName })
          : s.activando
            ? t('tuPlan.d3b.compra.activando')
            : s.urlDePago
              ? t('tuPlan.d3b.compra.faltaPagar')
              : t('tuPlan.d3b.compra.registrada')
}

/** La liga de siempre a WhatsApp, por el nombre de lo que compró. */
export function HablarDeLaCompra({ lista }: { lista: string }) {
  const { t } = useTranslation('billing')
  return (
    <a
      className="text-sm underline"
      href={salesWhatsAppLink(t('tuPlan.hablarMensaje', { plan: lista }))}
      target="_blank"
      rel="noreferrer"
      data-tour="tu-plan-compra-hablar"
    >
      {t('tuPlan.hablar')}
    </a>
  )
}

/** `nota`: qué pasa después de pagar. Por default, el seguimiento de una compra; una factura no se sigue sola (Codex d3b r2 #5). */
export function EnlaceDePago({ url, dataTour, nota = 'tuPlan.d3b.compra.seActualiza' }: { url: string; dataTour: string; nota?: string }) {
  const { t } = useTranslation('billing')
  return (
    <div className="space-y-2 text-sm">
      <Button asChild className="w-full">
        <a href={url} target="_blank" rel="noreferrer" data-tour={dataTour}>
          {t('tuPlan.d3b.compra.abrirPago')}
        </a>
      </Button>
      <p className="text-muted-foreground">{t(nota)}</p>
    </div>
  )
}

/**
 * Codex d3b r1 #4: al volver a «Tu plan», una compra que espera su pago (se cerró la página de Stripe) o que ya se pagó y se activa se
 * ve aquí. «Retomar el pago» pide la página de ESA compra; nunca empieza otra.
 */
/** `alTerminar` (planes libres D2, el alta): también cuando la compra retomada termina, para que el alta relea su progreso. */
export function CompraAbiertaDeTuPlan({
  venueId,
  alTerminar,
  compraDelAlta,
}: {
  venueId: string
  alTerminar?: () => void
  /** La compra que el progreso del alta dice abierta (Codex D2 código r4 #5): si la abierta ya es otra, el alta relee su progreso. */
  compraDelAlta?: string
}) {
  const { t } = useTranslation('billing')
  const client = useQueryClient()
  // Codex D2 código r1 #2 y r2 #3: en el alta (con `alTerminar`) la compra se vuelve a leer cada 5 s mientras el alta enseñe este recuadro
  // (lo monta porque su progreso dice que hay una abierta). En «Tu plan», como siempre (sin leer sola).
  const actual = useQuery({
    queryKey: ['hybrid-current', venueId],
    queryFn: () => hybridBilling.current(venueId),
    retry: false,
    refetchInterval: alTerminar ? 5_000 : false,
  })
  const [pago, setPago] = useState<HybridPayment | null>(null)
  const enVuelo = useRef(false)
  const retomar = useMutation({
    mutationFn: (id: string) => hybridBilling.resume(venueId, id),
    onSuccess: setPago,
    onError: failure => {
      if (esConflicto(failure))
        void Promise.all([...REFRESH, 'hybrid-current'].map(key => client.invalidateQueries({ queryKey: [key, venueId] })))
    },
    onSettled: () => (enVuelo.current = false),
  })
  const abierta = actual.data && !NO_ABIERTA.includes(actual.data.status) ? actual.data : null
  // Cada lectura sin compra abierta (se entregó, se canceló o venció; también si ya había terminado en la primera) relee el progreso del
  // alta, que desmonta este recuadro en cuanto ya no la tiene abierta. Si releer falla, la siguiente vuelta lo vuelve a pedir (r2 #3).
  const alTerminarActual = useRef(alTerminar)
  alTerminarActual.current = alTerminar
  useEffect(() => {
    if (actual.isSuccess && (!abierta || (compraDelAlta && abierta.id !== compraDelAlta))) alTerminarActual.current?.()
  }, [actual.dataUpdatedAt, actual.isSuccess, abierta, compraDelAlta])
  // B4: en «Tu plan», cuando la abierta deja de estarlo (o ya es otra) se relee la página, una vez por compra: si no, se quedaba en
  // «Tu plan: Gratis» con el plan ya entregado. En el alta lo hace su progreso, arriba.
  const laQueEstaba = useRef<string | null>(null)
  const abiertaId = abierta?.id ?? null
  useEffect(() => {
    if (!actual.isSuccess) return
    const antes = laQueEstaba.current
    laQueEstaba.current = abiertaId
    if (antes && antes !== abiertaId && !alTerminarActual.current)
      for (const key of REFRESH) void client.invalidateQueries({ queryKey: [key, venueId] })
  }, [actual.isSuccess, abiertaId, client, venueId])
  // Codex d3b r2 #2: lo retomado vale sólo para ESA compra; si termina y aparece otra, el recuadro es de la otra.
  const pagoDeEsta = pago && pago.purchaseId === abierta?.id ? pago : null
  // Codex d3b r4 #2: al terminar sólo se relee; `pagoDeEsta` deja de valer solo cuando la abierta cambia o desaparece.
  // Al terminar se relee la abierta; si ya no hay, el efecto de arriba avisa al alta (una sola vez).
  const seguimiento = useSeguimientoDeCompra(venueId, pagoDeEsta, () => void actual.refetch())
  const texto = useTextoDelSeguimiento()
  // Codex d3b r2 #4: la compra guardada en el navegador que ya no es la abierta (se pagó o se canceló estando fuera) se revisa una vez y,
  // si terminó, se borra.
  const guardada = readHybridAttempt(venueId)
  const vieja = useQuery({
    queryKey: ['hybrid-purchase', venueId, guardada?.id],
    queryFn: () => hybridBilling.purchase(venueId, guardada!.id),
    enabled: !!guardada && actual.isSuccess && actual.data?.id !== guardada.id,
    retry: false,
  })
  useEffect(() => {
    if (vieja.data && TERMINADA.includes(vieja.data.status)) clearHybridAttempt(venueId, vieja.data.id)
  }, [vieja.data, venueId])
  if (!abierta) return null
  const lista = abierta.quote.lines.map(l => l.name).join(', ')
  const pagada = esPagada(abierta.status)
  if (enRevision(abierta) || seguimiento.revision)
    return (
      <div className="space-y-2 rounded-2xl border border-input p-4 text-sm" data-tour="tu-plan-compra-abierta">
        <p>{t('tuPlan.d3b.abierta.revision', { lista })}</p>
        <HablarDeLaCompra lista={lista} />
      </div>
    )
  return (
    <div className="space-y-2 rounded-2xl border border-input p-4 text-sm" data-tour="tu-plan-compra-abierta">
      {/* Codex d3b r3 #2: retomada y ya pagada (o sin cobro), lo dice su seguimiento; mientras su liga siga viva, sigue esperando el pago. */}
      {(!pagoDeEsta || seguimiento.urlDePago) && (
        <p>{pagada ? t('tuPlan.d3b.abierta.activando', { lista }) : t('tuPlan.d3b.abierta.espera', { lista })}</p>
      )}
      {!pagada && !pagoDeEsta && (
        <Button
          size="sm"
          disabled={retomar.isPending}
          onClick={() => {
            // Candado síncrono: el segundo toque no llega al SERVIDOR.
            if (enVuelo.current) return
            enVuelo.current = true
            retomar.mutate(abierta.id)
          }}
          data-tour="tu-plan-compra-abierta-retomar"
        >
          {t('tuPlan.d3b.enCurso.retomar')}
        </Button>
      )}
      {retomar.isError && retomar.variables === abierta.id && (
        <p role="alert" className="text-destructive">
          {serverMessage(retomar.error, t('tuPlan.d3b.errorGeneral'))}
        </p>
      )}
      {pagoDeEsta && !seguimiento.urlDePago && <p className="text-muted-foreground">{texto(seguimiento, lista)}</p>}
      {pagoDeEsta && seguimiento.urlDePago && <EnlaceDePago url={seguimiento.urlDePago} dataTour="tu-plan-compra-abierta-pagar" />}
    </div>
  )
}
