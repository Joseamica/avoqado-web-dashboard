import type { ReactNode } from 'react'
import { Lock } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { LeyendaDelCorte } from '@/components/LeyendaDelCorte'
import { Button } from '@/components/ui/button'
import { useAccess } from '@/hooks/use-access'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { usePlanQueTrae } from '@/hooks/usePlanQueTrae'

/** En el lugar del selector de fechas, en el plan Gratis: «Hoy» con candado y qué plan trae el histórico. Va con `useRangoDeReporte`. */
export function SoloHoy({ children }: { children?: ReactNode }) {
  const { t } = useTranslation('reports')
  const { fullBasePath } = useCurrentVenue()
  // Quien no contrata lee a quién pedírselo, igual que en el candado: la liga lo llevaba a una pantalla que no puede abrir.
  const puedeContratar = useAccess().can('billing:subscriptions:manage')
  // Codex D1 código r2 #1: el plan que trae los reportes completos, no «Pro» escrito a mano; `null` = ya ningún plan los trae.
  const reportesEn = usePlanQueTrae()('ADVANCED_REPORTS')
  return (
    <div className="flex flex-wrap items-center gap-3">
      {/* Disabled "Hoy" pill — looks like the picker but can't be opened. */}
      <Button
        type="button"
        variant="outline"
        disabled
        aria-disabled
        className="h-9 gap-2 rounded-lg opacity-100 disabled:opacity-100 cursor-not-allowed"
      >
        <Lock className="h-3.5 w-3.5 text-muted-foreground" />
        <span className="font-medium">{t('salesSummary.basic.today')}</span>
      </Button>
      {children}
      <LeyendaDelCorte />
      <span className="text-xs text-muted-foreground">
        {reportesEn ? t('salesSummary.basic.historyLocked', { plan: reportesEn.plan }) : t('salesSummary.basic.historyLockedFuera')}
        {reportesEn && ' '}
        {reportesEn && !puedeContratar && t('billing:featureGate.askOwner')}
        {reportesEn && puedeContratar && (
          <Link
            to={`${fullBasePath}/settings/billing/subscriptions`}
            className="font-medium text-foreground underline underline-offset-2 hover:text-foreground/80"
          >
            {t('salesSummary.basic.historyCta')}
          </Link>
        )}
      </span>
    </div>
  )
}
