import { aCentavos } from '@/utils/currency'
import { TransactionStatus, type Payment } from '@/types'

/** Lo que decide a dónde va el dinero de un cobro. Vienen en la lista desde siempre; opcionales porque el QR viejo no los trae. */
export type CobroParaBanco = Pick<Payment, 'amount' | 'tipAmount' | 'method' | 'merchantAccountId' | 'transactionCost'> & {
  status?: string | null
  fundsFlow?: string | null
  tenderTypeId?: string | null
  tenderCountsAsCash?: boolean | null
  ecommerceMerchantId?: string | null
  feeAmount?: number | string | null
}

/**
 * Cuánto de este cobro llega al banco: importe + propina − comisión si lo deposita Avoqado; $0 si es efectivo, transferencia, vales u
 * otra terminal. Un reembolso conserva su signo (resta).
 * La comisión va al centavo en cada cobro, como `feesCents` allá.
 * 🔴 Es la misma regla que «Llega a tu banco» del Resumen de ventas (SERVIDOR: `destinationOf` y `SQL_COMISION_DEL_COBRO` en
 * `sales-summary.dashboard.service.ts`): si cambia una, cambia la otra.
 */
export function aBancos(p: CobroParaBanco): number {
  if (p.status !== TransactionStatus.COMPLETED) return 0
  const deAvoqado =
    p.fundsFlow != null
      ? p.fundsFlow === 'AVOQADO_PROCESSED'
      : !p.tenderCountsAsCash && p.method !== 'CASH' && !(p.tenderTypeId && p.method === 'OTHER')
  const enLinea = p.fundsFlow === 'AVOQADO_PROCESSED' || !!p.ecommerceMerchantId
  if (!deAvoqado || !(p.merchantAccountId || enLinea)) return 0

  const costo = p.transactionCost
  const comision = costo
    ? (Number(costo.venueChargeAmount) || 0) + (Number(costo.venueFixedFee) || 0)
    : enLinea
      ? Number(p.feeAmount) || 0
      : 0
  return (Number(p.amount) || 0) + (Number(p.tipAmount) || 0) - aCentavos(comision)
}
