import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { AvisoCobrosQrIncompletos } from '@/components/AvisoCobrosQrIncompletos'
import { falloDeCarga } from '@/lib/falloDeCarga'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { SummaryQueryBoundary } from '@/components/SummaryQueryBoundary'
import { KYCStatusBanner } from '@/components/KYCStatusBanner'

import { useDashboardData } from '@/hooks/useDashboardData'
import { useDashboardExport } from '@/hooks/useDashboardExport'
import { useDashboardPack } from '@/hooks/use-dashboard-pack'

import { DashboardHeader } from '@/components/home/sections/DashboardHeader'
import { DashboardRenderer } from '@/components/home/DashboardRenderer'

export default function HomeDashboardCharts() {
  const { t } = useTranslation('home')

  const { resolvedDashboard } = useDashboardPack()
  // hz:117e7d39:D1: sólo se piden las lecturas aparte que las tarjetas de ESTE tablero usan.
  const fuentesDelTablero = new Set(resolvedDashboard.heroKpis.map(metric => metric.fuente))
  const dashboardData = useDashboardData({
    conDesglose: fuentesDelTablero.has('ventas'),
    conIndicadores: fuentesDelTablero.has('indicadores'),
  })
  const { isBasicLoading, isBasicError, basicError, refetchBasicData, compareType, refetchCompareData } = dashboardData

  const { exportLoading, exportToJSON, exportToCSV } = useDashboardExport(dashboardData)
  // Las lecturas aparte de las tarjetas que este tablero enseña, con su periodo anterior.
  const lecturas = (['indicadores', 'ventas'] as const)
    .filter(f => fuentesDelTablero.has(f))
    .map(f =>
      f === 'indicadores'
        ? {
            fuente: dashboardData.fuentes.indicadores,
            actual: dashboardData.indicadoresQuery,
            anterior: dashboardData.compareIndicadoresQuery,
          }
        : { fuente: dashboardData.fuentes.ventas, actual: dashboardData.ventasQuery, anterior: dashboardData.compareVentasQuery },
    )
  // hz:117e7d39:D8 (Codex r6 #1): cada aviso culpa a la lectura que de verdad se detuvo (falló o quedó en pausa sin red), y su
  // «Reintentar» pide sólo esa: no cancela otra que sigue en camino.
  const detenida = (q: { isError: boolean; isPaused: boolean }) => q.isError || q.isPaused
  const actualCaida = lecturas.filter(l => l.fuente.estado === 'caido' || l.actual.isPaused)
  // Si cayó el periodo anterior de `basic-metrics`, ninguna tarjeta se compara: lo dice su propio aviso (Codex r1 #3).
  const anteriorCaida = dashboardData.comparacionCaida ? [] : lecturas.filter(l => !actualCaida.includes(l) && detenida(l.anterior))

  return (
    <div className="flex flex-col min-h-screen bg-background">
      <DashboardHeader
        {...dashboardData}
        isBasicLoading={isBasicLoading}
        exportLoading={exportLoading}
        isBasicError={isBasicError || (dashboardData.basicData === undefined && falloDeCarga(dashboardData.basicQuery))}
        exportToJSON={exportToJSON}
        exportToCSV={exportToCSV}
      />

      <div className="px-2 md:px-4 pt-4">
        <KYCStatusBanner />
      </div>

      <div className="flex-1 p-2 md:p-4 space-y-4 mx-auto w-full section-soft cards-tinted">
        {dashboardData.basicData === undefined && falloDeCarga(dashboardData.basicQuery) ? (
          <Card className="p-6">
            <div className="text-center space-y-4">
              <h2 className="text-xl font-semibold text-destructive">{t('error.failedTitle')}</h2>
              <p className="text-muted-foreground">{basicError?.message || t('error.unknown')}</p>
              <Button
                onClick={() => {
                  refetchBasicData()
                  if (compareType) refetchCompareData()
                }}
              >
                {t('common:tryAgain')}
              </Button>
            </div>
          </Card>
        ) : (
          <>
            <AvisoDeCarga query={dashboardData.basicQuery} hayDatos />
            {dashboardData.comparacionCaida && (
              <SummaryQueryBoundary
                isError
                message={t('newHome.performance.compareFailed')}
                retryLabel={t('common:retry')}
                onRetry={() => void refetchCompareData()}
              >
                {null}
              </SummaryQueryBoundary>
            )}
            {/* Una tarjeta cuya lectura falló dice «—»; aquí dice por qué y deja reintentar sólo esas. */}
            {actualCaida.length > 0 && (
              <SummaryQueryBoundary
                isError
                message={t('cards.lecturaCaida')}
                retryLabel={t('common:retry')}
                onRetry={() =>
                  actualCaida.forEach(l => {
                    void l.actual.refetch()
                    if (detenida(l.anterior)) void l.anterior.refetch()
                  })
                }
              >
                {null}
              </SummaryQueryBoundary>
            )}
            {anteriorCaida.length > 0 && (
              <SummaryQueryBoundary
                isError
                message={t('cards.comparacionCaida')}
                retryLabel={t('common:retry')}
                onRetry={() => anteriorCaida.forEach(l => void l.anterior.refetch())}
              >
                {null}
              </SummaryQueryBoundary>
            )}
            <AvisoCobrosQrIncompletos
              incompleto={dashboardData.cobrosQrIncompletos}
              onRetry={() => {
                void refetchBasicData()
                if (compareType) void refetchCompareData()
              }}
            />
            <DashboardRenderer resolvedDashboard={resolvedDashboard} dashboardData={dashboardData} />
          </>
        )}
      </div>
    </div>
  )
}
