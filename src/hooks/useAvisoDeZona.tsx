import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { ToastAction } from '@/components/ui/toast'
import { useAuth } from '@/context/AuthContext'
import { useToast } from '@/hooks/use-toast'

const SIN_ZONA = 'America/Mexico_City'

/** Uno para todo el panel: lo pide directo quien guarda la zona y lo pide `AvisoDeZonaHoraria` al releer la sesión. */
let puesto: { dismiss: () => void } | undefined
export const quitarAvisoDeZona = () => {
  puesto?.dismiss()
  puesto = undefined
}

/**
 * Ofrece recargar si `zona`, la que tiene ahora la sucursal, no es con la que se abrió esta pestaña; si es la misma, quita el aviso. Casi
 * todas las pantallas arman su rango con la zona al abrirse: hay que recargar. Se ofrece y no se hace sola, ni se cambia la zona por debajo:
 * caería encima de algo a medio capturar (hz:d3ef4279:D5). Se queda hasta que la persona recargue o lo cierre.
 */
export function useAvisoDeZona() {
  const { t } = useTranslation('common')
  const { toast } = useToast()
  const { activeVenue } = useAuth()
  const enUso = activeVenue?.timezone || SIN_ZONA

  return useCallback(
    (zona: string | null | undefined) => {
      quitarAvisoDeZona()
      if ((zona || SIN_ZONA) === enUso) return
      puesto = toast({
        title: t('timezoneChanged.title'),
        description: t('timezoneChanged.description'),
        duration: Infinity,
        fijo: true,
        action: (
          <ToastAction altText={t('timezoneChanged.reload')} data-tour="timezone-changed-reload" onClick={() => window.location.reload()}>
            {t('timezoneChanged.reload')}
          </ToastAction>
        ),
      })
    },
    [enUso, t, toast],
  )
}
