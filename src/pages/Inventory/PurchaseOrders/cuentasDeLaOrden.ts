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

// A centavos, mitad hacia arriba: `toDecimalPlaces(2, ROUND_HALF_UP)` de decimal.js, que es lo que hace el SERVIDOR.
function aCentavos(x: Dec): bigint {
  if (x.e <= 2) return x.v * 10n ** BigInt(2 - x.e)
  const k = 10n ** BigInt(x.e - 2)
  return x.v / k + (2n * (x.v % k) >= k ? 1n : 0n)
}

/**
 * `calcularTotalesDeOrden` del SERVIDOR con su misma aritmética (decimal.js a 20 cifras): el subtotal (Σ precio × cantidad), el
 * IVA y la comisión van cada uno a centavos (mitad hacia arriba, sobre el subtotal ya redondeado) y el total es la SUMA de los
 * tres, como el CFDI (hz:7b93121d:D3). Antes el total era «subtotal + IVA + comisión» redondeado de una vez y le salía al
 * proveedor un centavo distinto de la suma: $100.10 → $16.02 + $5.01 y total $121.12.
 */
export function cuentasComoElServidor(
  renglones: Array<{ quantityOrdered?: unknown; unitPrice?: unknown }>,
  tasaDeImpuesto: number,
  tasaDeComision: number,
): { subtotal: number; taxAmount: number; commission: number; total: number } {
  // Un número fuera de rango (pegar «1e309») no tumba el formulario: sale «Infinity», como antes (Codex r6).
  const numeros = [...renglones.flatMap(r => [Number(r.unitPrice), Number(r.quantityOrdered)]), tasaDeImpuesto, tasaDeComision]
  if (!numeros.every(Number.isFinite)) return { subtotal: Infinity, taxAmount: Infinity, commission: Infinity, total: Infinity }
  let suma: Dec = { v: 0n, e: 0 }
  for (const r of renglones) suma = mas(suma, por(aDec(Number(r.unitPrice)), aDec(Number(r.quantityOrdered))))
  const sub: Dec = { v: aCentavos(suma), e: 2 }
  const iva = aCentavos(por(sub, aDec(tasaDeImpuesto)))
  const comision = aCentavos(por(sub, aDec(tasaDeComision)))
  return {
    subtotal: Number(sub.v) / 100,
    taxAmount: Number(iva) / 100,
    commission: Number(comision) / 100,
    total: Number(sub.v + iva + comision) / 100,
  }
}

/** El total que guarda el SERVIDOR (ver `cuentasComoElServidor`). */
export function totalComoElServidor(
  renglones: Array<{ quantityOrdered?: unknown; unitPrice?: unknown }>,
  tasaDeImpuesto: number,
  tasaDeComision: number,
): number {
  return cuentasComoElServidor(renglones, tasaDeImpuesto, tasaDeComision).total
}
