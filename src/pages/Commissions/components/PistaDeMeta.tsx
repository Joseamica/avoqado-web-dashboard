import { useTranslation } from 'react-i18next'
import type { TierPeriod, TierType } from '@/types/commission'

/** Qué meta cuenta en un nivel con «Meta del empleado»: la del mismo periodo y tipo que los niveles (hz:15ec4b14:D21). */
export default function PistaDeMeta({ periodo, tipo = 'BY_AMOUNT' }: { periodo: TierPeriod; tipo?: TierType }) {
  const { t } = useTranslation('commissions')
  const hayMetas = periodo === 'DAILY' || periodo === 'WEEKLY' || periodo === 'MONTHLY'
  return (
    <p className={hayMetas ? 'text-xs text-muted-foreground' : 'text-xs text-amber-600 dark:text-amber-400'}>
      {hayMetas
        ? t('wizard.advanced.tiers.goalHint', {
            periodo: t(`goals.periods.${periodo}`),
            tipo: t(`goals.goalTypes.${tipo === 'BY_QUANTITY' ? 'QUANTITY' : 'AMOUNT'}`),
          })
        : t('wizard.advanced.tiers.goalHintNoPeriod', { periodo: t(`tierPeriods.${periodo}`) })}
    </p>
  )
}
