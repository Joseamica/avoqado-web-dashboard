/**
 * D43 (hz:77bc0e80:D43): las cuentas de una orden de compra tal como las hace el SERVIDOR (`calcularTotalesDeOrden`), para que el
 * resumen, el aviso del impuesto y lo que se manda digan lo mismo que lo que se guarda:
 * - la tasa vive con 4 decimales (16.5 % = 0.165); un importe fijo se manda ya convertido a esa tasa (Codex r1 #6);
 * - el impuesto es subtotal × tasa y el total es subtotal + impuesto + comisión, SIN redondear antes de sumar; cada columna se
 *   guarda redondeada a centavos por separado (Codex r2 #4: redondear el impuesto antes de sumar daba un centavo menos).
 */
export const tasaDeCuatroDecimales = (fraccion: number) => Number(fraccion.toFixed(4))

export const tasaDeImporteFijo = (importe: number, subtotal: number) => (subtotal > 0 ? tasaDeCuatroDecimales(importe / subtotal) : 0)

/** A centavos como la base (la mitad sube), sin el ruido del punto flotante: 1.005 × 100 = 100.49999999999999 → 101. */
// ponytail: 12 cifras significativas bastan hasta órdenes de millones; un precio de 8 decimales justo en medio centavo en una
// orden de más de $1,000,000 podría redondear distinto que el Decimal del SERVIDOR.
export const aCentavos = (n: number) => Math.sign(n) * (Math.round(Number((Math.abs(n) * 100).toPrecision(12))) / 100)

type Impuesto = { enabled?: boolean; type?: 'percentage' | 'fixed'; rate?: number; amount?: number } | undefined

/** La tasa que se manda al SERVIDOR (0 si el impuesto está apagado). */
export function tasaDelImpuesto(impuesto: Impuesto, subtotal: number): number {
  if (!impuesto?.enabled) return 0
  return impuesto.type === 'fixed'
    ? tasaDeImporteFijo(Number(impuesto.amount) || 0, subtotal)
    : tasaDeCuatroDecimales(Number(impuesto.rate) || 0)
}

/** Lo que guardará el SERVIDOR en subtotal, impuesto, comisión y total. */
export function totalesDeLaOrden(subtotal: number, tasa: number, comision = 0) {
  return {
    subtotal: aCentavos(subtotal),
    impuesto: aCentavos(subtotal * tasa),
    comision: aCentavos(subtotal * comision),
    total: aCentavos(subtotal + subtotal * tasa + subtotal * comision),
  }
}
