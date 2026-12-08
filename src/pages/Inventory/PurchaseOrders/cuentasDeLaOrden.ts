/**
 * Las cuentas del asistente de órdenes de compra hechas IGUAL que el SERVIDOR, para que lo que se ve sea lo que se guarda.
 */

/** La tasa de impuesto que el asistente le manda al SERVIDOR (con IVA de monto fijo, la equivalente sobre el subtotal). */
export function tasaDeImpuestoQueSeManda(
  tax: { enabled?: boolean; type?: string; rate?: number; amount?: number } | undefined,
  subtotal: number,
): number {
  if (!tax?.enabled) return 0
  if (tax.type === 'percentage') return Number(tax.rate) || 0
  return Number(tax.amount) && subtotal > 0 ? Number(tax.amount) / subtotal : 0
}

type Dec = { v: bigint; e: number } // v × 10^-e, v ≥ 0

// Un número como lo lee el Decimal del SERVIDOR: por su texto JSON (String da el mismo).
function aDec(n: number): Dec {
  const [mantisa, exponente = '0'] = String(n).toLowerCase().split('e')
  const [entero, fraccion = ''] = mantisa.split('.')
  return { v: BigInt(entero + fraccion), e: fraccion.length - Number(exponente) }
}

// decimal.js (el Decimal de Prisma) redondea cada operación a 20 cifras significativas, mitad hacia arriba: hay que hacer lo
// mismo para llegar al mismo centavo (Codex r5 #3: a 20 cifras 10.095 queda en 10.095 y exacto en 10.09499…).
function a20(x: Dec): Dec {
  const cifras = x.v.toString().length
  if (cifras <= 20) return x
  const k = 10n ** BigInt(cifras - 20)
  return { v: x.v / k + (2n * (x.v % k) >= k ? 1n : 0n), e: x.e - (cifras - 20) }
}
const por = (a: Dec, b: Dec) => a20({ v: a.v * b.v, e: a.e + b.e })
function mas(a: Dec, b: Dec): Dec {
  const e = Math.max(a.e, b.e)
  return a20({ v: a.v * 10n ** BigInt(e - a.e) + b.v * 10n ** BigInt(e - b.e), e })
}

/**
 * `calcularTotalesDeOrden` del SERVIDOR (Σ precio × cantidad; total = subtotal + subtotal × IVA + subtotal × comisión) con su
 * misma aritmética (decimal.js a 20 cifras) y su mismo redondeo a centavos (columna `Decimal(…, 2)`, mitad hacia arriba).
 */
export function totalComoElServidor(
  renglones: Array<{ quantityOrdered?: unknown; unitPrice?: unknown }>,
  tasaDeImpuesto: number,
  tasaDeComision: number,
): number {
  // Un número fuera de rango (pegar «1e309») no tumba el formulario: sale «Infinity», como antes (Codex r6).
  const numeros = [...renglones.flatMap(r => [Number(r.unitPrice), Number(r.quantityOrdered)]), tasaDeImpuesto, tasaDeComision]
  if (!numeros.every(Number.isFinite)) return Infinity
  let sub: Dec = { v: 0n, e: 0 }
  for (const r of renglones) sub = mas(sub, por(aDec(Number(r.unitPrice)), aDec(Number(r.quantityOrdered))))
  const total = mas(mas(sub, por(sub, aDec(tasaDeImpuesto))), por(sub, aDec(tasaDeComision)))
  if (total.e <= 2) return Number(total.v * 10n ** BigInt(2 - total.e)) / 100
  const k = 10n ** BigInt(total.e - 2)
  return Number(total.v / k + (2n * (total.v % k) >= k ? 1n : 0n)) / 100
}
