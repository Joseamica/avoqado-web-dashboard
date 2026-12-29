import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { ToastAction } from '@/components/ui/toast'
import { useAuth } from '@/context/AuthContext'
import { toast } from '@/hooks/use-toast'

const SIN_ZONA = 'America/Mexico_City'

/**
 * Cambió la zona horaria de la sucursal y esta pestaña sigue con la de antes, la haya cambiado esta persona u otra (hz:5c5a6715:D9). Casi todas
 * las pantallas arman su rango con la zona al abrirse: hay que recargar. Se ofrece y no se hace sola, ni se cambia la zona por debajo: caería
 * encima de algo a medio capturar (hz:d3ef4279:D5). `activeVenue` conserva la zona con que se abrió; `allVenues` trae la que se releyó.
 *
 * Como aviso fijo y no en una franja arriba: quien guarda la zona está a media página y no la vería.
 */
export function AvisoDeZonaHoraria() {
  const { t } = useTranslation('common')
  const { user, activeVenue, allVenues } = useAuth()
  const releida = allVenues.find(v => v.id === activeVenue?.id)
  const zona = releida?.timezone || SIN_ZONA
  // La zona nueva, no un sí o no: si la vuelven a cambiar, se avisa otra vez aunque ya hayan cerrado el primer aviso. Y a cada persona.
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
  }, [nueva, user?.id, t])

  return null
}
