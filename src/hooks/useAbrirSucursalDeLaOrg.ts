import { useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/context/AuthContext'
import { useToast } from '@/hooks/use-toast'

/**
 * Abrir una sucursal desde las pantallas de la organización. Las listas enseñan TODAS las sucursales de la org, pero la dueña
 * por membresía sólo entra a las que tienen su ficha: antes el tablero la regresaba en silencio a su última sucursal. Ahora
 * se le dice por qué no se abre (Codex r7 #3, hz:f65dda20:D4).
 */
export function useAbrirSucursalDeLaOrg() {
  const navigate = useNavigate()
  const { t } = useTranslation('organization')
  const { toast } = useToast()
  const { checkVenueAccess } = useAuth()

  return useCallback(
    (venue: { slug: string; name?: string | null }, ruta: string) => {
      if (checkVenueAccess(venue.slug)) {
        navigate(ruta)
        return
      }
      toast({
        title: t('sinPuestoEnSucursal.title', { name: venue.name || venue.slug }),
        description: t('sinPuestoEnSucursal.description'),
      })
    },
    [checkVenueAccess, navigate, t, toast],
  )
}
