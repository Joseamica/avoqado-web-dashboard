import type { SettlementData } from './PaymentSetupWizard'

/** La fila que rige ahora, con la regla del cobro (`getEffectivePricingForSlot` y `findActiveProviderCostStructure` del
 *  SERVIDOR): de las activas, que el servidor entrega de la más nueva a la más vieja, la primera que ya empezó y no ha terminado. */
export function vigente<T extends { effectiveFrom: string; effectiveTo?: string | null }>(filas: T[], ahora = Date.now()): T | undefined {
  return filas.find(f => Date.parse(f.effectiveFrom) <= ahora && (!f.effectiveTo || Date.parse(f.effectiveTo) >= ahora))
}

/** Las cinco tarjetas de los plazos y el campo del asistente con sus días. */
export const TARJETAS = [
  { cardType: 'DEBIT', key: 'debitDays' },
  { cardType: 'CREDIT', key: 'creditDays' },
  { cardType: 'AMEX', key: 'amexDays' },
  { cardType: 'INTERNATIONAL', key: 'internationalDays' },
  { cardType: 'OTHER', key: 'otherDays' },
] as const
export type Tarjeta = (typeof TARJETAS)[number]['cardType']
export type Corte = Pick<SettlementData, 'dayType' | 'cutoffTime' | 'cutoffTimezone'>

/** El corte y el tipo de días de una tarjeta: el suyo si lo tiene, si no el general. */
export const corteDe = (s: SettlementData, tarjeta: Tarjeta): Corte => s.propios?.[tarjeta] ?? s

/** Los plazos del asistente como los guarda el servidor, uno por tarjeta. */
export const plazosPorTarjeta = (s: SettlementData) =>
  TARJETAS.map(({ cardType, key }) => {
    const { dayType, cutoffTime, cutoffTimezone } = corteDe(s, cardType)
    return { cardType, settlementDays: s[key], settlementDayType: dayType, cutoffTime, cutoffTimezone }
  })
