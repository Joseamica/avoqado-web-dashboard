import type { QueryClient } from '@tanstack/react-query'
import api from '@/api'
import { accessQueryKey } from '@/hooks/access-query-key'
import type { UserAccess } from '@/services/access.service'

/**
 * El dueño quita o da «Ver costos y márgenes» con el panel abierto (hz:e255fb63:D1, Codex panel r1 y r2). Dos cosas no pueden pasar: pintar
 * «$0.00» donde el SERVIDOR mandó un costo vacío, y perder lo que la persona iba tecleando.
 *  · Al QUITARLO, el permiso se corrige antes de entregar la respuesta y las pantallas dejan de pintarlo. Lo ya guardado no se toca: es lo que
 *    la persona vio cuando sí podía.
 *  · Al DARLO (`antesDeEnsenarCostos`), primero se vuelve a leer lo guardado, que venía vacío, y después se enseña.
 */
const REVISAR_EN = 5_000

export function vigilarCostos(qc: QueryClient) {
  const ocultar = (url?: string) => {
    const venueId = url?.match(/\/venues\/([^/?]+)/)?.[1]
    if (!venueId) return
    const queryKey = accessQueryKey(venueId)
    const access = qc.getQueryData<UserAccess>(queryKey)
    if (!access || access.costosOcultos) return
    // Conserva su hora: los demás permisos se vuelven a leer cuando les toca.
    qc.setQueryData(queryKey, { ...access, costosOcultos: true }, { updatedAt: qc.getQueryState(queryKey)?.dataUpdatedAt })
    // El SERVIDOR también los tapa si por un momento no pudo leer el permiso: se le pregunta cuál es el de verdad.
    setTimeout(() => void qc.invalidateQueries({ queryKey, exact: true }), REVISAR_EN)
  }
  const interceptor = api.interceptors.response.use(
    r => {
      if (r.headers?.['x-costos-ocultos']) ocultar(r.config?.url)
      return r
    },
    e => {
      if (e?.response?.data?.code === 'COSTOS_OCULTOS') ocultar(e.config?.url)
      return Promise.reject(e)
    },
  )
  return () => api.interceptors.response.eject(interceptor)
}

/** El permiso recién leído, ya con los costos de esa sucursal al día si se los acaban de dar. Va dentro de la lectura del permiso. */
export async function antesDeEnsenarCostos(qc: QueryClient, venueId: string, leido: UserAccess): Promise<UserAccess> {
  if (leido.costosOcultos || !qc.getQueryData<UserAccess>(accessQueryKey(venueId))?.costosOcultos) return leido
  // Sólo lo de esta sucursal: ni la sesión ni otra tienda (Codex panel r2 #4 y #5). Las llaves de `user-access` son de permisos.
  const suyas = (q: { queryHash: string; queryKey: readonly unknown[] }) =>
    q.queryHash.includes(venueId) && q.queryKey[0] !== accessQueryKey(null)[0]
  qc.removeQueries({ predicate: suyas, type: 'inactive' })
  await qc.invalidateQueries({ predicate: suyas })
  // Si algo no se pudo releer sigue vacío: se quedan ocultos hasta la siguiente lectura del permiso.
  const vacias = qc
    .getQueryCache()
    .findAll({ type: 'active', predicate: q => suyas(q) && q.state.data !== undefined && q.state.isInvalidated })
  return vacias.length ? { ...leido, costosOcultos: true } : leido
}
