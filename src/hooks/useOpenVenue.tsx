import { useContext } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { UNSAFE_DataRouterContext as DataRouterContext, useNavigate } from 'react-router-dom'
import { ToastAction } from '@/components/ui/toast'
import { useAuth } from '@/context/AuthContext'
import { useSocket } from '@/context/SocketContext'
import { useImpersonation } from '@/hooks/use-impersonation'
import { useToast } from '@/hooks/use-toast'
import * as authService from '@/services/auth.service'
import type { Venue } from '@/types'

export type DestinoEnSucursal = 'inicio' | 'dispositivos'

/** Una tras otra: si toca dos sucursales seguidas con la red lenta, la sesión se queda en la última. */
let cambioEnCurso: Promise<unknown> = Promise.resolve()
/** Cuál fue la última que abrió: el fallo de una anterior ya no se le cuenta. */
let ultima = 0

/**
 * Abrir una sucursal desde fuera de ella (varios negocios, o uno). Es navegar normal, para que «atrás» regrese, y no espera a la
 * red: las cifras salen de la sucursal de la dirección. Además cambia la sesión, que decide a qué sucursal llegan los avisos en vivo.
 */
export function useOpenVenue() {
  const { t } = useTranslation('sidebar')
  const { toast } = useToast()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { getVenueBySlug, getVenueBasePath } = useAuth()
  const { reconectar } = useSocket()
  const { isImpersonating } = useImpersonation()
  // El router y no `useLocation`: cuando falla el cambio, la pantalla que lo pidió ya no está montada.
  const router = useContext(DataRouterContext)?.router

  const cambiarSesion = (venue: Venue) => {
    const { id, name } = venue
    const esta = ++ultima
    const sigueEnElla = () => esta === ultima && !!router && `${router.state.location.pathname}/`.startsWith(`${getVenueBasePath(venue)}/`)
    cambioEnCurso = cambioEnCurso
      .then(() => authService.switchVenue(id, { timeout: 20_000 }))
      .then(reconectar, () => {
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
    if (!isImpersonating) cambiarSesion(venue) // «Ver como» es de sólo lectura: el SERVIDOR lo rechaza
  }
}
