import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { ToastAction } from '@/components/ui/toast'
import { useAuth } from '@/context/AuthContext'
import { toast } from '@/hooks/use-toast'

const SIN_ZONA = 'America/Mexico_City'

/**
 * Cambió la zona horaria de la sucursal y esta pestaña sigue con la de antes (hz:5c5a6715:D9). Casi todas las pantallas arman su
 * rango con la zona al abrirse: hay que recargar. Se ofrece y no se hace sola, ni se cambia la zona por debajo: caería encima de algo a
 * medio capturar (hz:d3ef4279:D5). `activeVenue` conserva la zona con que se abrió; `allVenues` trae la que se releyó.
 *
 * Pone y quita SÓLO el suyo. La pantalla que guarda la zona da su propio aviso al momento, y a veces se ven los dos (founder, 29-dic): cuando
 * compartían uno, cada parte le borraba el aviso a la otra (docs/audit/2026-12-29-hoy-del-negocio/direccion.md, en el workspace).
 */
export function AvisoDeZonaHoraria() {
  const { t } = useTranslation('common')
  const { user, activeVenue, allVenues } = useAuth()
  const releida = allVenues.find(v => v.id === activeVenue?.id)
  const zona = releida?.timezone || SIN_ZONA
  // La zona nueva, no un sí o no: si la vuelven a cambiar, se avisa otra vez aunque ya hayan cerrado el primero. Igual a otra persona o sucursal.
  const nueva = releida && zona !== (activeVenue?.timezone || SIN_ZONA) ? zona : null

  useEffect(() => {
    if (!nueva) return
    return toast({
      title: t('timezoneChanged.title'),
      description: t('timezoneChanged.description'),
      duration: Infinity,
      fijo: true,
      action: (
        <ToastAction altText={t('timezoneChanged.reload')} data-tour="timezone-changed-reload" onClick={() => window.location.reload()}>
          {t('timezoneChanged.reload')}
        </ToastAction>
      ),
    }).dismiss
  }, [nueva, activeVenue?.id, user?.id, t])

  return null
}
