/**
 * Lee un número escrito o pegado en el panel, con la costumbre de México (punto decimal, coma de miles). Nunca recorta: lo
 * que no se puede leer sin adivinar da `null`, y el campo lo dice. D43 (hz:77bc0e80:D43): `parseFloat('12,50')` daba 12 sin
 * avisar y la orden de compra se guardaba con otro precio.
 *  · «1250.50», «$1,250.50», «1,250,000» → miles con coma.
 *  · «12,50», «1,5», «0,125», «1234,125» → coma decimal: así no puede ser de miles.
 *  · «1,500», «12,500» → `null`: ¿mil quinientos o uno y medio?
 *  · Espacios o tabuladores en medio («12.50⇥2», dos celdas de Excel) → `null`: nunca se juntan las cifras (Codex D43 r1 #1).
 * Devuelve el número escrito en forma canónica («1250.50»), o `null`.
 */
export function normalizarNumero(texto: string): string | null {
  const t = texto.trim().replace(/^\$\s*/, '')
  if (/^(\d+\.?\d*|\.\d+)$/.test(t)) return t
  if (/^\d{1,3}(,\d{3})+\.\d+$/.test(t) || /^\d{1,3}(,\d{3}){2,}$/.test(t)) return t.replace(/,/g, '')
  const coma = /^(\d+),(\d+)$/.exec(t)
  // La coma es de miles sólo con 1 a 3 cifras sin cero adelante y justo 3 después: ahí no se adivina.
  if (coma && (coma[1].startsWith('0') || coma[1].length > 3 || coma[2].length !== 3)) return `${coma[1]}.${coma[2]}`
  return null
}

export const leerNumero = (texto: string): number | null => {
  const t = normalizarNumero(texto)
  return t === null ? null : Number(t)
}

/**
 * Un importe en pesos (reembolso, SPEI). Igual que `leerNumero`, salvo la única lectura dudosa: «1,500» o «$12,500» son MILES, como ya
 * lo lee el POS (hz:bbceb700:D14). Con `parseFloat`, «1,200» se anotaba como un reembolso de $1.20 (hz:866db0a4:D3).
 * Más de dos decimales («1234,567») no es un importe: `null`, en vez de recortarlo a otra cantidad.
 */
export const leerImporte = (texto: string): number | null => {
  const t = normalizarNumero(/^\s*(\$\s*)?[1-9]\d{0,2},\d{3}\s*$/.test(texto) ? texto.replace(',', '') : texto)
  return t === null || decimalesDe(t) > 2 ? null : Number(t)
}

/** ¿Se le avisa que ese importe no se puede leer? A media escritura («1,», «$») todavía no: el aviso parpadearía. */
export const importeIlegible = (texto: string) => /[^\s$.,]\s*$/.test(texto) && leerImporte(texto) === null

/** Cuántos decimales trae lo escrito, sin contar ceros al final («12.500» → 1). */
export const decimalesDe = (canonico: string) => (canonico.split('.')[1] ?? '').replace(/0+$/, '').length
