import { useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { ToastAction } from '@/components/ui/toast'
import { useAuth } from '@/context/AuthContext'
import { useSocket } from '@/context/SocketContext'
import { useToast } from '@/hooks/use-toast'
import type { DestinoEnSucursal } from '@/pages/Businesses/components/VenueLink'
import * as authService from '@/services/auth.service'
import type { Venue } from '@/types'

/** Una tras otra: si toca dos sucursales seguidas con la red lenta, la sesión se queda en la última. */
let cambioEnCurso: Promise<unknown> = Promise.resolve()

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

  const cambiarSesion = ({ id, name }: Pick<Venue, 'id' | 'name'>) => {
    cambioEnCurso = cambioEnCurso
      .then(() => authService.switchVenue(id, { timeout: 20_000 }))
      .then(reconectar, () => {
        const reintentar = t('businesses:retry')
        toast({
          title: t('businessSwitcher.sessionFailed', { name }),
          description: t('businessSwitcher.sessionFailedHint', { name }),
          action: (
            <ToastAction altText={reintentar} onClick={() => cambiarSesion({ id, name })}>
              {reintentar}
            </ToastAction>
          ),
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
