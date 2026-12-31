import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { type QueryKey, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ToastAction } from '@/components/ui/toast'
import { toast } from '@/hooks/use-toast'

const DATA_TOUR = { timezoneChanged: 'timezone-changed-reload', costsGranted: 'costs-granted-reload' }

/**
 * Ofrece recargar mientras `hayQue`. `lectura` es lo que se vuelve a leer del SERVIDOR y puede decir otra cosa.
 */
export function useAvisoDeRecargar(hayQue: boolean, textos: 'timezoneChanged' | 'costsGranted', lectura: QueryKey) {
  const { t } = useTranslation('common')
  const qc = useQueryClient()
  // Cerrarlo vale hasta la siguiente lectura: si sigue haciendo falta, vuelve. Recordarlo por más tiempo callaba un cambio
  // posterior que en la sesión se ve igual (Codex r5). Aunque la lectura traiga lo mismo cuenta, y eso `useAuth` no lo dice.
  const llave = JSON.stringify(lectura)
  const leida = useCallback(() => qc.getQueryState(JSON.parse(llave))?.dataUpdatedAt ?? 0, [qc, llave])
  const ultima = useSyncExternalStore(avisa => qc.getQueryCache().subscribe(avisa), leida)
  const [cerradoEn, setCerradoEn] = useState(-1)
  const va = hayQue && cerradoEn !== ultima

  useEffect(() => {
    if (!va) return
    return toast({
      title: t(`${textos}.title`),
      description: t(`${textos}.description`),
      duration: Infinity,
      fijo: true,
      onOpenChange: abierto => {
        if (!abierto) setCerradoEn(leida())
      },
      action: (
        <ToastAction altText={t('timezoneChanged.reload')} data-tour={DATA_TOUR[textos]} onClick={() => window.location.reload()}>
          {t('timezoneChanged.reload')}
        </ToastAction>
      ),
    }).dismiss
  }, [va, t, textos, leida])
}
