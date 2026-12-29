import { useEffect, useState, useSyncExternalStore } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ToastAction } from '@/components/ui/toast'
import { useAuth } from '@/context/AuthContext'
import { toast } from '@/hooks/use-toast'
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
  const { t } = useTranslation('common')
  const { activeVenue, allVenues } = useAuth()
  const qc = useQueryClient()
  const releida = allVenues.find(v => v.id === activeVenue?.id)
  const esOtra = !!releida && (releida.timezone || SIN_ZONA) !== (activeVenue?.timezone || SIN_ZONA)

  // Cerrarlo vale hasta la siguiente lectura de la sesión: si la zona sigue siendo otra, vuelve. Recordarlo por más tiempo callaba un cambio
  // posterior que en la sesión se ve igual (Codex r5). Aunque la lectura traiga lo mismo cuenta, y eso `useAuth` no lo dice.
  const leida = () => qc.getQueryState(AUTH_STATUS_QUERY_KEY)?.dataUpdatedAt ?? 0
  const lectura = useSyncExternalStore(avisa => qc.getQueryCache().subscribe(avisa), leida)
  const [cerradoEn, setCerradoEn] = useState(-1)
  const va = esOtra && cerradoEn !== lectura

  useEffect(() => {
    if (!va) return
    return toast({
      title: t('timezoneChanged.title'),
      description: t('timezoneChanged.description'),
      duration: Infinity,
      fijo: true,
      onOpenChange: abierto => {
        if (!abierto) setCerradoEn(qc.getQueryState(AUTH_STATUS_QUERY_KEY)?.dataUpdatedAt ?? 0)
      },
      action: (
        <ToastAction altText={t('timezoneChanged.reload')} data-tour="timezone-changed-reload" onClick={() => window.location.reload()}>
          {t('timezoneChanged.reload')}
        </ToastAction>
      ),
    }).dismiss
  }, [va, t, qc])

  return null
}
