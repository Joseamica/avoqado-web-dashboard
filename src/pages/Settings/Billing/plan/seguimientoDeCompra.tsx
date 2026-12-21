// Planes libres D3b: lo que pasa con una compra ya aceptada (T4 «Comprar» y T5 «Pagar ahora»): cobrada, activándose o esperando el
// pago en la página de Stripe. Se relee cada 10 s hasta que termina; al terminar se borra la compra guardada (`hybridIntent`).
import { useQuery } from '@tanstack/react-query'
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { safePaymentUrl } from '@/components/billing/HybridCheckout'
import { Button } from '@/components/ui/button'
import { clearHybridAttempt } from '@/lib/hybridIntent'
import { hybridBilling, type HybridPayment } from '@/services/hybridBilling.service'

const TERMINADA = ['COMPLETED', 'CANCELLED', 'EXPIRED']
const PAGADA = ['PAID', 'DELIVERING']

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
  const activando = !listo && (pago?.status === 'ACTIVATION_PENDING' || PAGADA.includes(estado.data?.status ?? ''))
  return { listo, activando, urlDePago: listo || activando ? null : safePaymentUrl(pago?.paymentUrl) }
}

export function useTextoDelSeguimiento() {
  const { t } = useTranslation('billing')
  return (s: ReturnType<typeof useSeguimientoDeCompra>, planName: string) =>
    s.listo
      ? t('tuPlan.d3b.compra.listo', { plan: planName })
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
