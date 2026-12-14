/**
 * El plazo que la persona eligió en la página de precios (avoqado.io/pricing manda `?pago=mensual` al registro). Sólo una
 * preferencia de pantalla, como `hybridIntent`: el plazo que se cobra lo firma el SERVIDOR al empezar la prueba.
 * Se recuerda 24 h; sin él, «Anual» (el default de la página y del alta, founder 10-dic).
 */
const LLAVE = 'avq_plazo_de_la_landing_v1'
const DIA_MS = 86_400_000

export function capturarPlazoDeLaLanding(search = window.location.search, ahora = Date.now()) {
  const pago = new URLSearchParams(search).get('pago')
  try {
    if (pago === 'mensual') localStorage.setItem(LLAVE, JSON.stringify({ savedAt: ahora }))
    else if (pago === 'anual') localStorage.removeItem(LLAVE)
  } catch {
    /* una preferencia nunca frena el registro */
  }
}

export function leerPlazoDeLaLanding(ahora = Date.now()): 'monthly' | 'annual' {
  try {
    const guardado = JSON.parse(localStorage.getItem(LLAVE) ?? 'null')
    const vigente = typeof guardado?.savedAt === 'number' && guardado.savedAt <= ahora && ahora - guardado.savedAt < DIA_MS
    return vigente ? 'monthly' : 'annual'
  } catch {
    return 'annual'
  }
}
