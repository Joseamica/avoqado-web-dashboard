/**
 * Lee un número escrito o pegado en el panel, con la costumbre de México (punto decimal, coma de miles). Nunca recorta: lo
 * que no se puede leer sin adivinar da `null`, y el campo lo dice. D43 (hz:77bc0e80:D43): `parseFloat('12,50')` daba 12 sin
 * avisar y la orden de compra se guardaba con otro precio.
 *  · «1250.50», «$1,250.50», «1,250,000» → miles con coma.
 *  · «12,50», «1,5» → coma decimal: con 1 o 2 cifras después no puede ser de miles.
 *  · «1,500» → `null`: ¿mil quinientos o uno y medio?
 * Devuelve el número escrito en forma canónica («1250.50»), o `null`.
 */
export function normalizarNumero(texto: string): string | null {
  const t = texto.replace(/[\s$]/g, '')
  if (/^(\d+\.?\d*|\.\d+)$/.test(t)) return t
  if (/^\d{1,3}(,\d{3})+\.\d+$/.test(t) || /^\d{1,3}(,\d{3}){2,}$/.test(t)) return t.replace(/,/g, '')
  if (/^\d+,\d{1,2}$/.test(t)) return t.replace(',', '.')
  return null
}

export const leerNumero = (texto: string): number | null => {
  const t = normalizarNumero(texto)
  return t === null ? null : Number(t)
}
