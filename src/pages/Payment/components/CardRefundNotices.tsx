/**
 * hz:866db0a4:D5 · En qué va cada reembolso a la tarjeta de este cobro (liga de pago con Stripe): en camino, regresado por el banco (con cómo
 * se lo van a devolver) y los que no se hicieron. El que salió bien no se repite: lo enseña su tarjeta de reembolso, aquí mismo.
 */
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { DateTime } from 'luxon'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { useToast } from '@/hooks/use-toast'
import { useCandado } from '@/lib/llaveDeEnvio'
import { resolvePaymentCardRefund, type MedioDelRebote } from '@/services/payment.service'
import type { CardRefund } from '@/types/onlineOrdering'
import { Currency } from '@/utils/currency'
import { fechaEnSuIdioma } from '@/utils/i18n-locale'
import { desenlace, releerElCobro, textoDelRechazo } from '../reembolsoALaTarjeta'

const MEDIOS: MedioDelRebote[] = ['CASH', 'BANK_TRANSFER', 'STRIPE']

interface Props {
  venueId: string
  paymentId: string
  refunds: CardRefund[]
  /** `payments:refund`: sin él se ve qué pasó, sin los botones (el SERVIDOR lo vuelve a exigir). */
  puedeReembolsar: boolean
  /** `payments:refund-to-cash`: sin él no sale «Efectivo», igual que en Pedidos en línea. */
  puedeEnEfectivo: boolean
  venueTimezone: string
}

export function CardRefundNotices({ venueId, paymentId, refunds, puedeReembolsar, puedeEnEfectivo, venueTimezone }: Props) {
  const { t, i18n } = useTranslation('payment')
  const fecha = (iso: string) =>
    fechaEnSuIdioma(
      DateTime.fromISO(iso, { zone: 'utc' }).setZone(venueTimezone),
      i18n?.language,
      "d 'de' LLL. yyyy HH:mm",
      'LLL d, yyyy HH:mm',
    )

  return refunds.map(r => {
    const amount = Currency(Number(r.amount))
    const quedo = desenlace(r)
    if (quedo === 'enCamino')
      return (
        <div key={r.id} role="status" className="space-y-1 rounded-xl border border-input bg-muted/50 p-4 text-sm">
          <p className="font-medium">{t('refund.card.notice.onItsWay', { amount })}</p>
          <p className="text-muted-foreground">{t('refund.card.notice.onItsWayHint')}</p>
        </div>
      )
    if (quedo === 'rebotado' && !r.reversal?.resolvedAt)
      return <Rebote key={r.id} {...{ venueId, paymentId, amount, puedeReembolsar, puedeEnEfectivo }} id={r.id} />
    if (quedo === 'hecho') return null
    const medio = r.reversal?.resolvedMethod
    return (
      <p key={r.id} className="text-sm text-muted-foreground">
        {quedo === 'fallo' ? t('refund.card.notice.failed', { amount }) : t(`refund.card.notice.closed.${medio ?? 'OTHER'}`, { amount })} ·{' '}
        {fecha(r.reversal?.resolvedAt ?? r.createdAt)}
      </p>
    )
  })
}

/** El dinero volvió a la cuenta del negocio. Se registra cómo se lo devuelven ANTES de dárselo: si dos lo hacen a la vez, al segundo le dice que ya está. */
function Rebote({
  venueId,
  paymentId,
  id,
  amount,
  puedeReembolsar,
  puedeEnEfectivo,
}: Omit<Props, 'refunds' | 'venueTimezone'> & { id: string; amount: string }) {
  const { t } = useTranslation('payment')
  const { t: tGiftCards } = useTranslation('giftCards')
  const { toast } = useToast()
  const qc = useQueryClient()
  const conCandado = useCandado()
  const [medio, setMedio] = useState<MedioDelRebote | null>(null)

  const resolver = useMutation({
    mutationFn: (method: MedioDelRebote) => resolvePaymentCardRefund(venueId, paymentId, id, method),
    onSuccess: (r, method) =>
      toast(
        r.replay
          ? { title: t('refund.card.other.replay'), description: t('refund.card.other.replayHint'), variant: 'destructive' }
          : { title: t(`refund.card.other.done.${method}`, { amount }) },
      ),
    onError: err => {
      setMedio(null)
      toast({
        title: t('refund.card.other.error'),
        description: textoDelRechazo(err, t, tGiftCards) ?? t('refund.card.other.retry'),
        variant: 'destructive',
      })
    },
    // También si falló: otra persona pudo cerrarlo, o se guardó y se perdió la respuesta. Los botones siguen ocupados hasta releerlo.
    onSettled: () => releerElCobro(qc, venueId, paymentId),
  })

  return (
    <div role="alert" data-tour="payment-refund-returned" className="space-y-3 rounded-xl border border-destructive/50 p-4 text-sm">
      <div className="space-y-1">
        <p className="font-medium">{t('refund.card.notice.returned', { amount })}</p>
        <p className="text-muted-foreground">{t('refund.card.notice.returnedHint')}</p>
      </div>
      {puedeReembolsar &&
        (medio ? (
          <div className="space-y-2">
            <p>{t(`refund.card.other.confirm.${medio}`, { amount })}</p>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                disabled={resolver.isPending}
                onClick={() => conCandado(async () => void (await resolver.mutateAsync(medio).catch(() => undefined)))}
              >
                {t('refund.card.other.yes')}
              </Button>
              <Button type="button" size="sm" variant="ghost" disabled={resolver.isPending} onClick={() => setMedio(null)}>
                {t('refund.card.other.notYet')}
              </Button>
            </div>
          </div>
        ) : (
          <div role="group" aria-label={t('refund.card.other.question')} className="space-y-2">
            <p className="font-medium">{t('refund.card.other.question')}</p>
            <div className="flex flex-wrap gap-2">
              {MEDIOS.filter(m => m !== 'CASH' || puedeEnEfectivo).map(m => (
                <Button key={m} type="button" size="sm" variant="outline" onClick={() => setMedio(m)}>
                  {t(`refund.card.other.method.${m}`)}
                </Button>
              ))}
            </div>
          </div>
        ))}
    </div>
  )
}
