import { useTranslation } from 'react-i18next'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import type { Cambio } from '@/lib/cambioDeCifra'

export const MetricCard = ({
  title,
  value,
  isLoading,
  icon,
  percentage = null,
  comparisonLabel = '',
  isPercentageLoading = false,
  nota,
}: {
  title: string
  /** `null` = no hay dato: se pinta «—», nunca 0 (hz:117e7d39:D1). */
  value: string | number | null
  /** Por qué dice «—» cuando el periodo de verdad no tiene ese dato. */
  nota?: string
  isLoading: boolean
  icon: React.ReactNode
  /** `'nuevo'` = antes era 0 (hz:117e7d39:D8); `null` = sin flecha. */
  percentage?: Cambio
  comparisonLabel?: string
  isPercentageLoading?: boolean
}) => {
  const { t } = useTranslation('home')
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-sm font-medium">{title}</CardTitle>
        <div className="h-4 w-4 text-muted-foreground">{icon}</div>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <div className="h-7 w-20 bg-muted rounded animate-pulse"></div>
        ) : (
          <div className="space-y-1">
            <div className="text-2xl font-bold text-foreground">{value ?? '—'}</div>
            {nota && <p className="text-xs text-muted-foreground">{nota}</p>}
            {isPercentageLoading ? (
              <div className="h-4 w-24 bg-muted rounded animate-pulse mt-1"></div>
            ) : (
              percentage !== null && (
                <div
                  className={`text-xs flex items-center ${
                    percentage === 'nuevo' || percentage > 0
                      ? 'text-green-600 dark:text-green-400'
                      : percentage < 0
                        ? 'text-red-600 dark:text-red-400'
                        : 'text-muted-foreground'
                  }`}
                >
                  {percentage === 'nuevo' ? (
                    <span>
                      {t('comparison.new')} vs {comparisonLabel}
                    </span>
                  ) : percentage > 0 ? (
                    <>
                      <svg
                        xmlns="http://www.w3.org/2000/svg"
                        className="h-3 w-3 mr-1"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                      >
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 15l7-7 7 7" />
                      </svg>
                      <span>
                        {percentage}% vs {comparisonLabel}
                      </span>
                    </>
                  ) : percentage < 0 ? (
                    <>
                      <svg
                        xmlns="http://www.w3.org/2000/svg"
                        className="h-3 w-3 mr-1"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                      >
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                      </svg>
                      <span>
                        {Math.abs(percentage)}% vs {comparisonLabel}
                      </span>
                    </>
                  ) : (
                    <span>
                      {t('noChange', { defaultValue: 'Sin cambios' })} vs {comparisonLabel}
                    </span>
                  )}
                </div>
              )
            )}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
