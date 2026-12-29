import { useEffect } from 'react'
import { useAuth } from '@/context/AuthContext'
import { quitarAvisoDeZona, useAvisoDeZona } from '@/hooks/useAvisoDeZona'

/**
 * Otra persona, u otra pestaña, cambió la zona horaria de la sucursal: al releer la sesión, ésta ofrece recargar (hz:5c5a6715:D9).
 * `activeVenue` conserva la zona con que se abrió; `allVenues` trae la que se releyó. A quien la guarda se lo dice su pantalla al momento.
 */
export function AvisoDeZonaHoraria() {
  const { user, activeVenue, allVenues } = useAuth()
  const avisarDeZona = useAvisoDeZona()
  const releida = allVenues.find(v => v.id === activeVenue?.id)
  const hay = !!releida
  const zona = releida?.timezone

  // `user?.id`: si entra otra persona en la misma pestaña, a ella también le sale aunque la anterior lo haya cerrado.
  useEffect(() => {
    if (hay) avisarDeZona(zona)
  }, [hay, zona, user?.id, avisarDeZona])
  useEffect(() => quitarAvisoDeZona, [])

  return null
}
