/**
 * D43 (hz:77bc0e80:D43): las cuentas de una orden de compra tal como las hace el SERVIDOR (`calcularTotalesDeOrden`), para que el
 * resumen, el aviso del impuesto y lo que se manda digan lo mismo que lo que se guarda:
 * - la tasa vive con 4 decimales (16.5 % = 0.165); un importe fijo se manda ya convertido a esa tasa (Codex r1 #6);
 * - cada parte va al centavo y el total es su SUMA, como el CFDI (D51, Codex r3): subtotal al centavo, impuesto y comisión al
 *   centavo sobre ese subtotal, total = subtotal + impuesto + comisión. Lo que se ve en el resumen suma lo que se guarda.
 */
export const tasaDeCuatroDecimales = (fraccion: number) => Number(fraccion.toFixed(4))

export const tasaDeImporteFijo = (importe: number, subtotal: number) => (subtotal > 0 ? tasaDeCuatroDecimales(importe / subtotal) : 0)

/** A centavos como la base (la mitad sube), sin el ruido del punto flotante: 1.005 × 100 = 100.49999999999999 → 101. */
// Al centavo como Postgres guarda lo que calcula el SERVIDOR: mitad hacia arriba sobre el número DECIMAL (la forma más corta que
// lo escribe), no sobre su aproximación binaria: 1.005 → 1.01 y 1600.0049999984 → 1600.00 (Codex D43 r3 #2: `toPrecision(12)`
// subía ése a 1600.01). La notación científica sólo sale abajo de 0.000001 (→ 0) o arriba de 1e21 (no es una compra).
export const aCentavos = (n: number) => {
  const texto = String(Math.abs(n))
  if (texto.includes('e')) return Math.abs(n) < 1 ? 0 : n
  const [entero, decimales = ''] = texto.split('.')
  const centavos = Number(entero + (decimales + '00').slice(0, 2)) + (Number(decimales[2] ?? 0) >= 5 ? 1 : 0)
  return (Math.sign(n) * centavos) / 100
}

type Impuesto = { enabled?: boolean; type?: 'percentage' | 'fixed'; rate?: number; amount?: number } | undefined

/** La tasa que se manda al SERVIDOR (0 si el impuesto está apagado). */
export function tasaDelImpuesto(impuesto: Impuesto, subtotal: number): number {
  if (!impuesto?.enabled) return 0
  return impuesto.type === 'fixed'
    ? tasaDeImporteFijo(Number(impuesto.amount) || 0, subtotal)
    : tasaDeCuatroDecimales(Number(impuesto.rate) || 0)
}

/** Lo que guardará el SERVIDOR en subtotal, impuesto, comisión y total. En centavos enteros: sin el ruido del punto flotante. */
export function totalesDeLaOrden(subtotal: number, tasa: number | string, comision: number | string = 0) {
  const base = Math.round(aCentavos(subtotal) * 100)
  const impuesto = deLaTasa(base, tasa)
  const deComision = deLaTasa(base, comision)
  return { subtotal: base / 100, impuesto: impuesto / 100, comision: deComision / 100, total: (base + impuesto + deComision) / 100 }
}

/**
 * Centavos × tasa de 4 decimales, al centavo con la mitad hacia arriba, como el SERVIDOR (enteros exactos). La tasa de una orden
 * guardada llega como texto («0.1600»): se lee como número; lo que no se puede leer cuenta como 0.
 */
function deLaTasa(centavos: number, tasa: number | string) {
  const leida = Number(tasa)
  const producto = centavos * Math.round(tasaDeCuatroDecimales(Number.isFinite(leida) ? leida : 0) * 10000)
  return Math.sign(producto) * Math.floor((Math.abs(producto) + 5000) / 10000)
}

/** Los estados en que el SERVIDOR acepta «Editar tarifas» (`updatePurchaseOrderFees`): borrador y enviada. */
export const tarifasEditables = (status: string | undefined) => status === 'DRAFT' || status === 'SENT'
