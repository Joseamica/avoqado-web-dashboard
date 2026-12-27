import { useContext } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { UNSAFE_DataRouterContext as DataRouterContext, useNavigate } from 'react-router-dom'
import { ToastAction } from '@/components/ui/toast'
import { useAuth } from '@/context/AuthContext'
import { useSocket } from '@/context/SocketContext'
import { impersonationStatusQuery, impersonationStatusQueryKey } from '@/hooks/use-impersonation'
import { useToast } from '@/hooks/use-toast'
import * as authService from '@/services/auth.service'
import type { ImpersonationState } from '@/services/impersonation.service'
import type { Venue } from '@/types'

export type DestinoEnSucursal = 'inicio' | 'dispositivos'

/** Una tras otra: si toca dos sucursales seguidas con la red lenta, la sesión se queda en la última. */
let cambioEnCurso: Promise<unknown> = Promise.resolve()
/** Cuál fue la última que abrió: el fallo de una anterior ya no se le cuenta. */
let ultima = 0

/**
 * Abrir una sucursal desde fuera de ella (varios negocios, o uno). Es navegar normal, para que «atrás» regrese, y no espera a la
 * red: las cifras y los avisos en vivo salen de la sucursal de la dirección. Además cambia la sesión, que decide de cuál contesta el
 * Asistente Avoqado.
 */
export function useOpenVenue() {
  const { t } = useTranslation('sidebar')
  const { toast } = useToast()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { getVenueBySlug, getVenueBasePath } = useAuth()
  const { asegurarConexion } = useSocket()
  // El router y no `useLocation`: cuando falla el cambio, la pantalla que lo pidió ya no está montada.
  const router = useContext(DataRouterContext)?.router

  /**
   * «Ver como» es de sólo lectura: el SERVIDOR rechaza el cambio de sesión. Es la misma lectura que hace la sucursal al abrirse, no
   * una más. Si falla o en 5 s no contesta, vale lo último que se supo, y si no se sabía nada se intenta el cambio: así no detiene a
   * las que siguen.
   */
  const enVerComo = () => {
    const loUltimoSabido = () => queryClient.getQueryData<ImpersonationState>(impersonationStatusQueryKey)?.isImpersonating ?? false
    return Promise.race([
      queryClient.fetchQuery(impersonationStatusQuery).then(estado => estado.isImpersonating, loUltimoSabido),
      new Promise<boolean>(sigue => setTimeout(() => sigue(loUltimoSabido()), 5_000)),
    ])
  }

  const cambiarSesion = (venue: Venue) => {
    const { id, name } = venue
    const esta = ++ultima
    const sigueEnElla = () => esta === ultima && !!router && `${router.state.location.pathname}/`.startsWith(`${getVenueBasePath(venue)}/`)
    cambioEnCurso = cambioEnCurso
      .then(enVerComo)
      .then(async soloVer => {
        if (soloVer) return
        await authService.switchVenue(id, { timeout: 20_000 })
        asegurarConexion()
      })
      .catch(() => {
        if (!sigueEnElla()) return
        const reintentar = t('businesses:retry')
        const { dismiss } = toast({
          title: t('businessSwitcher.sessionFailed', { name }),
          description: t('businessSwitcher.sessionFailedHint', { name }),
          action: (
            <ToastAction altText={reintentar} onClick={() => sigueEnElla() && cambiarSesion(venue)}>
              {reintentar}
            </ToastAction>
          ),
        })
        const dejarDeVer = router!.subscribe(() => {
          if (sigueEnElla()) return
          dejarDeVer()
          dismiss()
        })
      })
  }

  return (slug: string, destino: DestinoEnSucursal = 'inicio') => {
    const venue = getVenueBySlug(slug)
    if (!venue) {
      // El panel ya la trae y la sesión no (recién creada): si navega, el AuthContext la manda a OTRA sucursal.
      toast({ title: t('businessSwitcher.notYet'), description: t('businessSwitcher.notYetHint') })
      void queryClient.refetchQueries({ queryKey: authService.AUTH_STATUS_QUERY_KEY })
      return
    }
    navigate(`${getVenueBasePath(venue)}/${destino === 'dispositivos' ? 'devices' : 'home'}`)
    cambiarSesion(venue)
  }
}
