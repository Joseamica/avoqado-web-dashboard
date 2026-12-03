/**
 * hz:117e7d39:D8 — la ÚNICA regla de la flecha contra el periodo anterior en el Inicio, «Gráficas (Home)» y el archivo que se
 * descarga (la del Resumen de ventas la calcula el SERVIDOR con la misma idea).
 * - Falta un lado (no llegó, no hay dato): `null`, sin flecha.
 * - Antes 0 y ahora 0: `0` («sin cambio»).
 * - Antes 0 y ahora no: `'nuevo'` (como el Resumen de ventas, founder 23-nov), nunca un «+100 %» contra nada.
 * - Si no, el % con un decimal, como el Resumen de ventas (Codex r1 #7: $10,000 → $10,010 no es «sin cambio» sino +0.1 %); con una
 *   base negativa (más devoluciones que ventas) el signo sale del cambio real.
 */
export type Cambio = number | 'nuevo' | null

export function cambioDeCifra(actual: number | null | undefined, anterior: number | null | undefined): Cambio {
  if (actual == null || anterior == null || !Number.isFinite(actual) || !Number.isFinite(anterior)) return null
  if (anterior === 0) return actual === 0 ? 0 : 'nuevo'
  const pct = ((actual - anterior) / Math.abs(anterior)) * 100
  const redondeado = Math.round(pct * 10) / 10
  // Un cambio de verdad nunca sale como «sin cambio» (Codex r2 #3: $10,000 → $10,001 es +0.01 %, no 0).
  return redondeado === 0 && actual !== anterior ? Number(pct.toPrecision(1)) : redondeado
}
