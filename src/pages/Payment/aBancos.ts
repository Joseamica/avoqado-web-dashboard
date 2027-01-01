import { aCentavos } from '@/utils/currency'
import { PaymentRecordType, TransactionStatus, type Payment } from '@/types'

/** Lo que decide a dónde va el dinero de un cobro. Vienen en la lista desde siempre; opcionales porque el QR viejo no los trae. */
export type CobroParaBanco = Pick<Payment, 'amount' | 'tipAmount' | 'method' | 'type' | 'source' | 'merchantAccountId' | 'transactionCost'> & {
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
  if (!vaAlBanco(p)) return 0
  const costo = p.transactionCost
  const comision = costo
    ? (Number(costo.venueChargeAmount) || 0) + (Number(costo.venueFixedFee) || 0)
    : esEnLinea(p)
      ? Number(p.feeAmount) || 0
      : 0
  return (Number(p.amount) || 0) + (Number(p.tipAmount) || 0) - aCentavos(Number(comision.toFixed(4)))
}

const esEnLinea = (p: CobroParaBanco) => p.fundsFlow === 'AVOQADO_PROCESSED' || !!p.ecommerceMerchantId

function vaAlBanco(p: CobroParaBanco): boolean {
  if (p.status !== TransactionStatus.COMPLETED) return false
  const deAvoqado =
    p.fundsFlow != null
      ? p.fundsFlow === 'AVOQADO_PROCESSED'
      : !p.tenderCountsAsCash && p.method !== 'CASH' && !(p.tenderTypeId && p.method === 'OTHER')
  // La devolución de un cobro en línea de antes del sello sólo copia su origen y su forma (siempre tarjeta); allá miran el cobro original.
  // ponytail: una tarjeta anotada a mano con origen «Web» antes del sello, y devuelta, pasa por en línea; si importa, que el SERVIDOR lo diga.
  const conTarjeta = p.method === 'CREDIT_CARD' || p.method === 'DEBIT_CARD'
  const devuelveEnLinea = p.type === PaymentRecordType.REFUND && p.source === 'WEB' && conTarjeta
  return deAvoqado && !!(p.merchantAccountId || esEnLinea(p) || devuelveEnLinea)
}

/**
 * hz:15ec4b14:D24 · Si el detalle puede decir «Comisión por tarjeta» y «Llega a tu banco»: tarjeta en una terminal de Avoqado con su comisión
 * ya calculada. Fuera: en línea (la comisión de Stripe o Mercado Pago la ve en su cuenta) y el reembolso que hizo el panel o el POS
 * (`processor: 'dashboard'`), que sólo se anota: el banco no movió nada.
 */
export function diceSuComision(p: CobroParaBanco & { processor?: string | null }): boolean {
  const deTarjeta = p.method === 'CREDIT_CARD' || p.method === 'DEBIT_CARD' || p.method === 'DIGITAL_WALLET'
  const soloSeAnoto = p.type === PaymentRecordType.REFUND && p.processor === 'dashboard'
  return !!p.transactionCost && !!p.merchantAccountId && !p.ecommerceMerchantId && deTarjeta && !soloSeAnoto && vaAlBanco(p)
}
