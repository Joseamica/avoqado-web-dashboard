import type { QueryClient } from '@tanstack/react-query'
import api from '@/api'
import { accessQueryKey } from '@/hooks/access-query-key'
import type { UserAccess } from '@/services/access.service'

/**
 * El dueño quita o da «Ver costos y márgenes» con el panel abierto (hz:e255fb63:D1, Codex panel r1 y r2). Dos cosas no pueden pasar: pintar
 * «$0.00» donde el SERVIDOR mandó un costo vacío, y perder lo que la persona iba tecleando.
 *  · Al QUITARLO, el permiso se corrige antes de entregar la respuesta y las pantallas dejan de pintarlo. Lo ya guardado no se toca: es lo que
 *    la persona vio cuando sí podía.
 *  · Al DARLO (`sinEnsenarlosAMedias`) no se enseñan sobre lo que ya estaba abierto: se ofrece recargar. Releer lo abierto y enseñarlo después
 *    dejó tres huecos en una ronda (Codex panel r3 #1 a #3).
 */
const REVISAR_EN = 5_000
/**
 * En esta sucursal ya llegó algo tapado ANTES que el permiso: al recargar se piden a la vez y puede ganar cualquiera (Codex panel r4 #1). Se guarda
 * con lo demás de la sesión, que se borra al salir, y no se gasta al leerla: un permiso tardío de la persona anterior se la quitaba a la nueva (r5 H1).
 * Dura toda la sesión: si caducara a los 5 min, como lo que nadie mira, un permiso que llega tarde pintaría «$0.00» (cierre r1 #2).
 */
const llegoTapado = (venueId: string) => ['costos-llego-tapado', venueId]

export function vigilarCostos(qc: QueryClient) {
  qc.setQueryDefaults(['costos-llego-tapado'], { gcTime: Infinity })
  const ocultar = (url?: string) => {
    const venueId = url?.match(/\/venues\/([^/?]+)/)?.[1]
    if (!venueId) return
    const queryKey = accessQueryKey(venueId)
    const access = qc.getQueryData<UserAccess>(queryKey)
    if (access ? access.costosOcultos && !access.costosAlRecargar : qc.getQueryData(llegoTapado(venueId))) return
    if (!access) qc.setQueryData(llegoTapado(venueId), true)
    // Si ya se le ofrecía recargar, se los quitaron otra vez: el aviso se va (r4 #3). Conserva su hora: los demás permisos se vuelven a leer cuando les toca.
    else
      qc.setQueryData(
        queryKey,
        { ...access, costosOcultos: true, costosAlRecargar: undefined },
        { updatedAt: qc.getQueryState(queryKey)?.dataUpdatedAt },
      )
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

/**
 * El permiso recién leído. Si aquí estaban ocultos y ya los puede ver, siguen ocultos hasta que recargue: lo abierto trae los costos vacíos, a
 * veces copiado dentro de una ventana, y se pintaría «$0.00». Lo ofrece `AvisoDeCostos`.
 */
export function sinEnsenarlosAMedias(qc: QueryClient, venueId: string, leido: UserAccess): UserAccess {
  const yaLlegoTapado = qc.getQueryData(llegoTapado(venueId)) || qc.getQueryData<UserAccess>(accessQueryKey(venueId))?.costosOcultos
  return yaLlegoTapado && !leido.costosOcultos ? { ...leido, costosOcultos: true, costosAlRecargar: true } : leido
}
