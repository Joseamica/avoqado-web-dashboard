import { Currency } from '@/utils/currency'

/**
 * Lo que movió un paso, dicho con su importe: la llave de su frase en `detail.history` y lo que lleva. La usan el historial de la ficha y la bitácora
 * del negocio. Sin el importe que la frase diría no hay frase: «un abono de $0.00» sería mentira.
 */
export function pasoConDinero(action: string, data: Record<string, unknown>): [llave: string, datos: Record<string, unknown>] | null {
  const deCuanto = (llave: string, importe = data.amount): [string, Record<string, unknown>] | null =>
    Number(importe) > 0 ? [llave, { amount: Currency(Number(importe)), reason: data.reason }] : null
  const cambio = (llave: string, siEsNull?: number): [string, Record<string, unknown>] | null => {
    const [before, after] = [data.before, data.after].map(x => Number(x === null ? siEsNull : x))
    return before >= 0 && after >= 0 ? [llave, { before: Currency(before), after: Currency(after) }] : null
  }
  switch (action) {
    case 'WORK_ORDER_PAYMENT_ADDED':
      return deCuanto('paymentAdded')
    case 'WORK_ORDER_REFUNDED':
      return deCuanto('refunded')
    case 'WORK_ORDER_PAYMENT_CORRECTED':
      return cambio('corrected')
    case 'WORK_ORDER_STILL_OWED':
      return deCuanto('stillOwed')
    case 'WORK_ORDER_DELIVERED':
      return deCuanto('deliveredOwing')
    case 'WORK_ORDER_FORGIVEN':
      return deCuanto('forgiven')
    case 'WORK_ORDER_CANCELLED':
      return deCuanto('cancelledKeeping', data.keep)
    case 'WORK_ORDER_RECEIVED_BEFORE_SET':
      // Aquí `null` es que no había nada.
      return cambio('receivedBeforeSet', 0)
    case 'WORK_ORDER_SENT_TO_TERMINAL':
      return deCuanto('sentToTerminal')
    default:
      return null
  }
}
