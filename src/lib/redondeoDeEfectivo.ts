import { Currency } from '@/utils/currency'

/**
 * Redondeo de efectivo (27-nov): la venta queda exacta y lo que el POS redondeó al $0.50 viaja aparte, en pesos y con signo
 * (`Payment.cashRoundingAmount`, `cashRounding` del resumen y de la caja). El SERVIDOR lo manda como número o como Decimal en
 * texto; sin el campo (servidor viejo, cobro sin redondeo) es 0 y la pantalla queda como siempre.
 */
export function redondeoDe(valor: unknown): number {
  const n = Number(valor ?? 0)
  return Number.isFinite(n) ? Math.round(n * 100) / 100 || 0 : 0 // `|| 0`: nunca −0, que se pinta «-$0.00»
}

/** «+$0.08» o «−$0.42»: el redondeo siempre con su signo. */
export function conSigno(pesos: number): string {
  return `${pesos > 0 ? '+' : pesos < 0 ? '−' : ''}${Currency(Math.abs(pesos))}`
}

/** Una comisión como lo que le hace al dinero: cobrada resta («−$3.00»), devuelta suma («+$3.00») y sin comisión «—» (hz:1764cda1:D2). */
export function comisionConSigno(comision: number): string {
  const pesos = redondeoDe(comision)
  return pesos === 0 ? '—' : conSigno(-pesos)
}
