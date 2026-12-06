import { useTranslation } from 'react-i18next'

/**
 * hz:117e7d39:D6 — junto al selector de fechas de las pantallas de la fase 1 (las que cortan el día en `HORA_DE_CORTE`): dice a qué
 * hora empieza y termina cada día. El texto trae la hora escrita; si `HORA_DE_CORTE` cambia, cambia también aquí (es y en).
 */
export function LeyendaDelCorte() {
  const { t } = useTranslation()
  return <p className="text-xs text-muted-foreground">{t('dateRange.leyendaDelCorte')}</p>
}
