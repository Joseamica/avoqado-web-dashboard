import { useAuth } from '@/context/AuthContext'
import { useAvisoDeRecargar } from '@/hooks/use-aviso-de-recargar'
import { AUTH_STATUS_QUERY_KEY } from '@/services/auth.service'

const SIN_ZONA = 'America/Mexico_City'

/**
 * Cambió la zona horaria de la sucursal y esta pestaña sigue con la de antes (hz:5c5a6715:D9). Casi todas las pantallas arman su rango con la
 * zona al abrirse: hay que recargar. Se ofrece y no se hace sola, ni se cambia la zona por debajo: caería encima de algo a medio capturar
 * (hz:d3ef4279:D5). `activeVenue` conserva la zona con que se abrió; `allVenues` trae la que se releyó.
 *
 * Pone y quita SÓLO el suyo. La pantalla que guarda la zona da su propio aviso al momento, y a veces se ven los dos (founder, 29-dic): cuando
 * compartían uno, cada parte le borraba el aviso a la otra (docs/audit/2026-12-29-hoy-del-negocio/direccion.md, en el workspace).
 */
export function AvisoDeZonaHoraria() {
  const { activeVenue, allVenues } = useAuth()
  const releida = allVenues.find(v => v.id === activeVenue?.id)
  const esOtra = !!releida && (releida.timezone || SIN_ZONA) !== (activeVenue?.timezone || SIN_ZONA)

  useAvisoDeRecargar(esOtra, 'timezoneChanged', AUTH_STATUS_QUERY_KEY)
  return null
}
