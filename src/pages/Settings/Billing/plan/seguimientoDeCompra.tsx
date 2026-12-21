// Planes libres D3b: lo que pasa con una compra ya aceptada (T4 «Comprar» y T5 «Pagar ahora»): cobrada, activándose o esperando el
// pago en la página de Stripe. Se relee cada 10 s hasta que termina; al terminar se borra la compra guardada (`hybridIntent`).
import { useMutation, useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { safePaymentUrl } from '@/components/billing/HybridCheckout'
import { Button } from '@/components/ui/button'
import { clearHybridAttempt } from '@/lib/hybridIntent'
import { hybridBilling, type HybridPayment } from '@/services/hybridBilling.service'
import { serverMessage } from './usePlanOperations'

const TERMINADA = ['COMPLETED', 'CANCELLED', 'EXPIRED']
const SIN_COBRO = ['CANCELLED', 'EXPIRED']
const PAGADA = ['PAID', 'DELIVERING']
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
  const activando = !listo && !sinCobro && (pago?.status === 'ACTIVATION_PENDING' || PAGADA.includes(estado.data?.status ?? ''))
  return { listo, activando, sinCobro, urlDePago: listo || activando || sinCobro ? null : safePaymentUrl(pago?.paymentUrl) }
}

export function useTextoDelSeguimiento() {
  const { t } = useTranslation('billing')
  return (s: ReturnType<typeof useSeguimientoDeCompra>, planName: string) =>
    s.listo
      ? t('tuPlan.d3b.compra.listo', { plan: planName })
      : s.sinCobro
        ? t('tuPlan.d3b.compra.sinCobro')
        : s.activando
          ? t('tuPlan.d3b.compra.activando')
          : s.urlDePago
            ? t('tuPlan.d3b.compra.faltaPagar')
            : t('tuPlan.d3b.compra.registrada')
}

export function EnlaceDePago({ url, dataTour }: { url: string; dataTour: string }) {
  const { t } = useTranslation('billing')
  return (
    <div className="space-y-2 text-sm">
      <Button asChild className="w-full">
        <a href={url} target="_blank" rel="noreferrer" data-tour={dataTour}>
          {t('tuPlan.d3b.compra.abrirPago')}
        </a>
      </Button>
      <p className="text-muted-foreground">{t('tuPlan.d3b.compra.seActualiza')}</p>
    </div>
  )
}

/**
 * Codex d3b r1 #4: al volver a «Tu plan», una compra que espera su pago (se cerró la página de Stripe) o que ya se pagó y se activa se
 * ve aquí. «Retomar el pago» pide la página de ESA compra; nunca empieza otra.
 */
export function CompraAbiertaDeTuPlan({ venueId }: { venueId: string }) {
  const { t } = useTranslation('billing')
  const actual = useQuery({ queryKey: ['hybrid-current', venueId], queryFn: () => hybridBilling.current(venueId), retry: false })
  const [pago, setPago] = useState<HybridPayment | null>(null)
  const enVuelo = useRef(false)
  const retomar = useMutation({
    mutationFn: (id: string) => hybridBilling.resume(venueId, id),
    onSuccess: setPago,
    onSettled: () => (enVuelo.current = false),
  })
  const seguimiento = useSeguimientoDeCompra(venueId, pago, () => void actual.refetch())
  const texto = useTextoDelSeguimiento()
  const abierta = actual.data && !NO_ABIERTA.includes(actual.data.status) ? actual.data : null
  if (!abierta) return null
  const lista = abierta.quote.lines.map(l => l.name).join(', ')
  const pagada = PAGADA.includes(abierta.status) || abierta.status === 'ACTIVATION_PENDING'
  return (
    <div className="space-y-2 rounded-2xl border border-input p-4 text-sm" data-tour="tu-plan-compra-abierta">
      <p>{pagada ? t('tuPlan.d3b.abierta.activando', { lista }) : t('tuPlan.d3b.abierta.espera', { lista })}</p>
      {!pagada && !pago && (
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
      {retomar.isError && (
        <p role="alert" className="text-destructive">
          {serverMessage(retomar.error, t('tuPlan.d3b.errorGeneral'))}
        </p>
      )}
      {pago && !seguimiento.urlDePago && <p className="text-muted-foreground">{texto(seguimiento, lista)}</p>}
      {pago && seguimiento.urlDePago && <EnlaceDePago url={seguimiento.urlDePago} dataTour="tu-plan-compra-abierta-pagar" />}
    </div>
  )
}
