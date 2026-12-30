import type { Query, QueryClient } from '@tanstack/react-query'
import api from '@/api'
import { accessQueryKey } from '@/hooks/access-query-key'
import type { UserAccess } from '@/services/access.service'

/**
 * El dueño quita (o da) «Ver costos y márgenes» con el panel abierto (hz:e255fb63:D1, Codex panel r1 #1-#5). Los permisos se leen cada 5 min y
 * cada pantalla guarda lo suyo, así que un rato podían contradecirse. Dos reglas, en un solo lugar:
 *  1. el SERVIDOR marca la respuesta en la que tapó costos (o la niega con `COSTOS_OCULTOS`): el permiso se corrige ANTES de entregarla, y
 *     ninguna pantalla pinta «$0.00» con un `null`;
 *  2. al cambiar el permiso, lo que ya estaba guardado se vuelve a pedir. Lo que la persona iba tecleando no se toca.
 */
export function vigilarCostos(qc: QueryClient) {
  const ocultar = (url?: string) => {
    const venueId = url?.match(/\/venues\/([^/?]+)/)?.[1]
    if (!venueId) return
    const clave = accessQueryKey(venueId)
    const access = qc.getQueryData<UserAccess>(clave)
    // Conserva su hora: los demás permisos se vuelven a leer cuando les toca.
    if (access && !access.costosOcultos)
      qc.setQueryData(clave, { ...access, costosOcultos: true }, { updatedAt: qc.getQueryState(clave)?.dataUpdatedAt })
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

  const ocultos = new Map<unknown, boolean>()
  const deCostos = { predicate: (q: Query) => q.queryKey[0] !== accessQueryKey(null)[0] }
  const dejar = qc.getQueryCache().subscribe(e => {
    if (e.type !== 'updated' || e.action.type !== 'success' || e.query.queryKey[0] !== accessQueryKey(null)[0]) return
    const venueId = e.query.queryKey[1]
    const antes = ocultos.get(venueId)
    const ahora = !!(e.query.state.data as UserAccess | undefined)?.costosOcultos
    ocultos.set(venueId, ahora)
    if (antes === undefined || antes === ahora) return
    qc.removeQueries({ ...deCostos, type: 'inactive' })
    // Al quitarlo las pantallas ya no los pintan: basta pedir otra vez. Al darlo, lo guardado trae `null`: se vacía para no pintar ceros.
    if (ahora) void qc.invalidateQueries(deCostos)
    else void qc.resetQueries(deCostos)
  })
  return () => {
    dejar()
    api.interceptors.response.eject(interceptor)
  }
}
