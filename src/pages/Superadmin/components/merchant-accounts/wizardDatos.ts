import type { SettlementConfiguration } from '@/services/settlementConfiguration.service'
import type { CostStructureData, SettlementData } from './PaymentSetupWizard'

export const round4 = (n: number) => Math.round(n * 10000) / 10000

/** La fila que rige ahora, con la regla del cobro (`getEffectivePricingForSlot` y `findActiveProviderCostStructure` del
 *  SERVIDOR): de las activas, que el servidor entrega de la más nueva a la más vieja, la primera que ya empezó y no ha terminado. */
export function vigente<T extends { effectiveFrom: string; effectiveTo?: string | null }>(filas: T[], ahora = Date.now()): T | undefined {
  return filas.find(f => Date.parse(f.effectiveFrom) <= ahora && (!f.effectiveTo || Date.parse(f.effectiveTo) >= ahora))
}

/** Un costo guardado (fracciones) como lo edita el asistente (porcentaje), con su IVA. */
export const costoDe = (c: any): CostStructureData => ({
  mode: 'existing',
  existingId: c.id,
  debitRate: round4(Number(c.debitRate) * 100),
  creditRate: round4(Number(c.creditRate) * 100),
  amexRate: round4(Number(c.amexRate) * 100),
  internationalRate: round4(Number(c.internationalRate) * 100),
  // D18: sin esto, «Guardar» mandaba `includesTax: null` y borraba el «más IVA» del costo.
  includesTax: c.includesTax ?? null,
  taxRate: c.taxRate != null ? Number(c.taxRate) : undefined,
  fixedCostPerTransaction: Number(c.fixedCostPerTransaction || 0),
  monthlyFee: Number(c.monthlyFee || 0),
})

/** «Costos» siembra ceros cuando la cuenta no tiene costo. Sin ningún importe no es un costo, aunque se haya tocado el IVA. */
export const costoVacio = (c: CostStructureData) =>
  !c.debitRate && !c.creditRate && !c.amexRate && !c.internationalRate && !c.fixedCostPerTransaction && !c.monthlyFee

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

type Plazo = ReturnType<typeof plazosPorTarjeta>[number]
export const mismoPlazo = (a: Plazo, b: Plazo) =>
  a.cardType === b.cardType &&
  a.settlementDays === b.settlementDays &&
  a.settlementDayType === b.settlementDayType &&
  a.cutoffTime === b.cutoffTime &&
  a.cutoffTimezone === b.cutoffTimezone

/** El plazo que rige hoy de cada tarjeta que tiene uno. */
const plazosDelServidor = (filas: SettlementConfiguration[]): Plazo[] =>
  TARJETAS.flatMap(({ cardType }) => {
    const p = vigente(filas.filter(f => f.cardType === cardType))
    if (!p) return []
    const { settlementDays, settlementDayType, cutoffTime, cutoffTimezone } = p
    return [{ cardType, settlementDays, settlementDayType, cutoffTime, cutoffTimezone }]
  })

/** Los plazos de una cuenta como los edita el asistente: el corte general es el de débito (o la primera tarjeta con plazo), y la
 *  que tenga otro corte u otro tipo de días conserva el suyo. */
export function formularioDePlazos(filas: SettlementConfiguration[], base: SettlementData): SettlementData {
  const plazos = plazosDelServidor(filas)
  if (plazos.length === 0) return { ...base }
  const corte = (p: Plazo): Corte => ({ dayType: p.settlementDayType, cutoffTime: p.cutoffTime, cutoffTimezone: p.cutoffTimezone })
  const general = corte(plazos[0])
  const datos: SettlementData = { ...base, ...general, propios: {} }
  for (const p of plazos) {
    datos[TARJETAS.find(t => t.cardType === p.cardType)!.key] = p.settlementDays
    if (!mismoPlazo(p, { ...plazos[0], cardType: p.cardType, settlementDays: p.settlementDays })) datos.propios![p.cardType] = corte(p)
  }
  return datos
}
