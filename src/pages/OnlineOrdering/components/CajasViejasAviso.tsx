import { useTranslation } from 'react-i18next'

import { Alert, AlertDescription } from '@/components/ui/alert'
import type { CajaVieja } from '@/types/onlineOrdering'

/** Cajas vistas en los últimos 7 días que no verán «Se prepara al llegar» hasta actualizarse. Es sólo un aviso: no frena nada. */
export function CajasViejasAviso({ cajas, hayMas }: { cajas: CajaVieja[]; hayMas: boolean }) {
  const { t } = useTranslation('onlineOrdering')
  return (
    <Alert role="status" data-tour="online-ordering-cajas-viejas">
      <AlertDescription className="space-y-1.5 text-xs">
        <p className="font-medium">{t('settings.alLlegar.viejas.title')}</p>
        <p className="text-muted-foreground">{t('settings.alLlegar.viejas.help')}</p>
        <ul className="space-y-1">
          {cajas.map(c => (
            <li key={c.deviceKey}>
              <span className="font-medium">{c.nombre ?? t(`settings.alLlegar.app.${c.app}`)}</span>
              {c.version && (
                <span className="text-muted-foreground"> · {t('settings.alLlegar.viejas.version', { version: c.version })}</span>
              )}
              <span className="block text-muted-foreground">{t(`settings.alLlegar.camino.${c.camino}`)}</span>
            </li>
          ))}
        </ul>
        {hayMas && <p className="text-muted-foreground">{t('settings.alLlegar.viejas.hayMas')}</p>}
      </AlertDescription>
    </Alert>
  )
}
