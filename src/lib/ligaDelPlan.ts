/**
 * Planes libres D2 (spec §3.6): la liga de un plan oculto (`/setup?plan=<token>` o `/signup?plan=<token>`). Se guarda al llegar, antes
 * del router, porque el alta cruza `/login?returnTo=`, la cuenta nueva y el código del correo, y vuelve por una URL limpia. Sólo es una
 * llave para PREGUNTAR: el SERVIDOR revisa la liga al cotizar y al aceptar, así que guardarla no abre nada (como `hybridIntent`).
 */
const LLAVE = 'avq_liga_del_plan_v1'
const VIGENCIA_MS = 7 * 86_400_000
// El SERVIDOR genera `base64url` de 16 bytes (22 caracteres) y acepta hasta 64.
export const LIGA = /^[A-Za-z0-9_-]{1,64}$/
const RUTAS = ['/setup', '/signup']

export function capturarLigaDelPlan(url: { pathname: string; search: string } = window.location, ahora = Date.now()) {
  if (!RUTAS.includes(url.pathname)) return
  const liga = new URLSearchParams(url.search).get('plan')
  if (!liga || !LIGA.test(liga)) return
  try {
    localStorage.setItem(LLAVE, JSON.stringify({ liga, savedAt: ahora }))
  } catch {
    /* una liga nunca frena el alta */
  }
}

/**
 * Codex D2 plan r2 #5: la reclama la primera alta (`orgId`) que la lee; otra organización en el mismo navegador ya no la ve. Llegar otra vez
 * con `?plan=` guarda una liga nueva, sin dueña. Sin `orgId` (al crear la cuenta) sólo se lee la que nadie ha reclamado, y no la reclama.
 */
export function leerLigaDelPlan(orgId?: string, ahora = Date.now()): string | null {
  try {
    const v = JSON.parse(localStorage.getItem(LLAVE) ?? 'null')
    const vigente = typeof v?.savedAt === 'number' && v.savedAt <= ahora && ahora - v.savedAt < VIGENCIA_MS
    if (!vigente || typeof v.liga !== 'string' || !LIGA.test(v.liga)) return null
    if (typeof v.orgId === 'string' && v.orgId !== orgId) return null
    if (orgId && !v.orgId) {
      try {
        localStorage.setItem(LLAVE, JSON.stringify({ ...v, orgId }))
      } catch {
        /* sin reclamar: la liga sigue sirviendo */
      }
    }
    return v.liga
  } catch {
    return null
  }
}

export function olvidarLigaDelPlan() {
  try {
    localStorage.removeItem(LLAVE)
  } catch {
    /* nada que hacer */
  }
}
