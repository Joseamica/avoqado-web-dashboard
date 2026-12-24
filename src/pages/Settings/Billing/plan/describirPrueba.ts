import type { TFunction } from 'i18next'
import type { EstadoDeLaPrueba } from '@/services/features.service'

/**
 * Qué se cobrará al terminar la prueba, con el monto de Stripe (centavos): lo dicen «Tu selección» en la página de hoy y el estado del
 * plan con planes libres. `null` si ya terminó, o si falta la tarjeta y Stripe no dio el monto (nunca uno inventado).
 */
export function describirPrueba(
  { estado, trialEndsAt, tarjeta, montoAlTerminarCents }: Omit<EstadoDeLaPrueba, 'tier' | 'interval'>,
  { t, formatDate, money }: { t: TFunction<'billing'>; formatDate: (value: string) => string; money: (value: number) => string },
): string | null {
  const date = formatDate(trialEndsAt)
  const price = montoAlTerminarCents == null ? null : money(montoAlTerminarCents / 100)
  if (estado === 'CON_TARJETA') {
    const last4 = tarjeta?.last4 ?? ''
    return price ? t('plan.selection.trialWithCard', { date, price, last4 }) : t('plan.selection.trialWithCardNoAmount', { date, last4 })
  }
  return estado === 'SIN_TARJETA' && price ? t('plan.selection.trialCardSummary', { date, price }) : null
}
