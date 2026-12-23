/**
 * Dashboard Renderer
 *
 * Data-driven layout engine. Takes a ResolvedDashboard and renders
 * hero KPIs + chart rows using progressive loading.
 */

import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { AvisoCobrosQrIncompletos } from '@/components/AvisoCobrosQrIncompletos'
import { falloDeCarga } from '@/lib/falloDeCarga'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { reintentarSalvoSinPermiso } from '@/lib/reintentoSinPermiso'
import { DateTime } from 'luxon'
import { TrendingUp } from 'lucide-react'
import { Skeleton } from '@/components/ui/skeleton'
import { Pie, PieChart, Label } from 'recharts'

import { Card, CardContent, CardFooter, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { ChartContainer, ChartTooltip, ChartTooltipContent } from '@/components/ui/chart'
import {
  ChartSkeleton,
  ProductListSkeleton,
  ProgressiveSection,
  StaffPerformanceSkeleton,
  TablePerformanceSkeleton,
  TableSkeleton,
} from '@/components/skeleton/DashboardSkeleton'
import { useProgressiveLoader } from '@/hooks/use-intersection-observer'
import { DashboardProgressiveService } from '@/services/dashboard.progressive.service'
import { Currency } from '@/utils/currency'
import { useVenueDateTime } from '@/utils/datetime'

import { DashboardMetrics } from '@/components/home/sections/DashboardMetrics'
import {
  BestSellingProductsChart,
  PeakHoursChart,
  TipsOverTimeChart,
  RevenueTrendsChart,
  AOVTrendsChart,
  OrderFrequencyChart,
  CustomerSatisfactionChart,
  KitchenPerformanceChart,
  SalesByWeekdayChart,
  CategoryMixChart,
  ChannelMixChart,
  SalesHeatmapChart,
  DiscountAnalysisChart,
  ReservationOverviewChart,
  StaffRankingTable,
} from '@/components/home/charts'
import { StaffEfficiencyMetrics, TableEfficiencyMetrics, ProductAnalyticsMetrics } from '@/components/home/metrics'

import type { ResolvedDashboard, ResolvedRow, ChartDefinition } from '@/config/dashboard-engine'
import type { useDashboardData } from '@/hooks/useDashboardData'

// ==========================================
// Component Map
// ==========================================

const CHART_COMPONENT_MAP: Record<string, React.ComponentType<{ data: any }>> = {
  BestSellingProductsChart,
  PeakHoursChart,
  TipsOverTimeChart,
  RevenueTrendsChart,
  AOVTrendsChart,
  OrderFrequencyChart,
  CustomerSatisfactionChart,
  KitchenPerformanceChart,
  StaffEfficiencyMetrics,
  TableEfficiencyMetrics,
  ProductAnalyticsMetrics,
  SalesByWeekdayChart,
  CategoryMixChart,
  ChannelMixChart,
  SalesHeatmapChart,
  DiscountAnalysisChart,
  ReservationOverviewChart,
  StaffRankingTable,
}

// ==========================================
// Skeleton Map
// ==========================================

function getSkeletonForType(skeletonType: string) {
  switch (skeletonType) {
    case 'product-list':
      return <ProductListSkeleton />
    case 'staff':
      return <StaffPerformanceSkeleton />
    case 'table-perf':
      return <TablePerformanceSkeleton />
    case 'table':
      return <TableSkeleton />
    case 'chart':
    default:
      return <ChartSkeleton />
  }
}

// ==========================================
// Progressive Chart Section
// ==========================================

const ProgressiveChartSection = ({
  venueId,
  venueTimezone,
  chartDef,
  selectedRange,
  className = '',
}: {
  venueId: string
  venueTimezone: string
  chartDef: ChartDefinition
  selectedRange: { from: Date; to: Date }
  className?: string
}) => {
  const [ref, isVisible] = useProgressiveLoader()
  const dashboardService = useMemo(() => new DashboardProgressiveService(venueId), [venueId])
  const { t } = useTranslation('home')

  const endpoint = chartDef.dataSource.endpoint
  const effectiveRange = useMemo(() => {
    const policy = chartDef.rangePolicy
    if (!policy || policy.mode === 'selected') return selectedRange

    const windowDays = Math.max(2, policy.days || 30)
    const to = DateTime.fromJSDate(selectedRange.to).setZone(venueTimezone).endOf('day')
    const from = to.minus({ days: windowDays - 1 }).startOf('day')

    return {
      from: from.toJSDate(),
      to: to.toJSDate(),
    }
  }, [chartDef.rangePolicy, selectedRange, venueTimezone])

  const chartQuery = useQuery({
    queryKey: [chartDef.dataSource.type, endpoint, venueId, effectiveRange.from.toISOString(), effectiveRange.to.toISOString()],
    queryFn: async () => {
      if (chartDef.dataSource.type === 'metric') {
        return await dashboardService.getExtendedMetrics(endpoint as any, effectiveRange)
      }
      return await dashboardService.getChartData(endpoint as any, effectiveRange)
    },
    enabled: isVisible,
    staleTime: 5 * 60 * 1000,
    // Un 403 no se arregla reintentando: el aviso de permiso sale de inmediato, no tras ~7 s de esqueleto (hz:117e7d39:D3).
    retry: reintentarSalvoSinPermiso,
  })
  const { data, isLoading } = chartQuery

  const Component = CHART_COMPONENT_MAP[chartDef.componentId]

  return (
    <div ref={ref} className={className}>
      <ProgressiveSection
        isLoading={!isVisible || isLoading}
        skeleton={getSkeletonForType(chartDef.skeletonType)}
      >
        {data && Component ? (
          <>
            <AvisoDeCarga query={chartQuery} hayDatos />
            {/* D15: la serie de ESTA gráfica (p. ej. propinas) puede venir marcada aunque las tarjetas hayan llegado sanas. */}
            <AvisoCobrosQrIncompletos incompleto={data.legacyUnavailable} onRetry={() => void chartQuery.refetch()} />
            <Component data={data} />
          </>
        ) : falloDeCarga(chartQuery) ? (
          <AvisoDeCarga query={chartQuery} hayDatos={false} />
        ) : (
          <div>{t('noData')}</div>
        )}
      </ProgressiveSection>
    </div>
  )
}

// ==========================================
// Payment Methods Pie (basic data, not a chart endpoint)
// ==========================================

const PaymentMethodsPieSection = ({
  dashboardData,
  className = '',
}: {
  dashboardData: ReturnType<typeof useDashboardData>
  className?: string
}) => {
  const { t } = useTranslation('home')
  const { formatDate } = useVenueDateTime()
  const {
    isBasicLoading,
    paymentMethodsData,
    totalAmount,
    amountChangePercentage,
    compareType,
    comparisonLabel,
    selectedRange,
  } = dashboardData

  return (
    <Card className={`flex flex-col ${className}`}>
      <CardHeader className="items-center pb-0">
        <CardTitle>{t('sections.paymentMethods')}</CardTitle>
        <CardDescription>
          {selectedRange.from && selectedRange.to
            ? `${formatDate(selectedRange.from)} - ${formatDate(selectedRange.to)}`
            : t('currentPeriod')}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex-1 pb-0">
        {isBasicLoading ? (
          <div className="animate-pulse flex h-full w-full flex-col space-y-4">
            <div className="h-6 bg-muted rounded w-1/2 mx-auto"></div>
            <div className="h-64 bg-muted rounded-full w-64 mx-auto"></div>
          </div>
        ) : dashboardData.basicData === undefined && falloDeCarga(dashboardData.basicQuery) ? (
          <AvisoDeCarga query={dashboardData.basicQuery} hayDatos={false} />
        ) : !paymentMethodsData || paymentMethodsData.length === 0 ? (
          <div className="flex items-center justify-center h-full">
            <p className="text-muted-foreground">{t('noData')}</p>
          </div>
        ) : (
          <ChartContainer
            config={{
              total: { label: t('total') },
              ...paymentMethodsData.reduce((acc: any, item: any, index: number) => {
                const methodKey = normalizePaymentMethod(item.method, t)
                return {
                  ...acc,
                  [methodKey]: {
                    label: t(`payments.methods.${methodKey}`),
                    color: `var(--chart-${(index % 5) + 1})`,
                  },
                }
              }, {}),
            }}
            className="mx-auto aspect-square max-h-[250px]"
          >
            <PieChart>
              <ChartTooltip
                cursor={false}
                content={
                  <ChartTooltipContent
                    hideLabel
                    formatter={(value, _name, item: any) => {
                      const methodKey = item?.payload?.method
                      const color = item?.color || item?.payload?.fill
                      return (
                        <div className="flex w-full items-center justify-between gap-3">
                          <div className="flex items-center gap-2">
                            <span className="h-2.5 w-2.5 shrink-0 rounded-[2px]" style={{ backgroundColor: color }} />
                            <span className="text-muted-foreground">{t(`payments.methods.${methodKey}`)}</span>
                          </div>
                          <span className="font-mono font-medium tabular-nums text-foreground">
                            {Currency(Number(value), false)}
                          </span>
                        </div>
                      )
                    }}
                  />
                }
              />
              <Pie
                data={paymentMethodsData.map((item: any, index: number) => {
                  const methodKey = normalizePaymentMethod(item.method, t)
                  return {
                    ...item,
                    method: methodKey,
                    fill: `var(--chart-${(index % 5) + 1})`,
                  }
                })}
                dataKey="total"
                nameKey="method"
                innerRadius={60}
                strokeWidth={5}
              >
                <Label
                  content={({ viewBox }) => {
                    if (viewBox && 'cx' in viewBox && 'cy' in viewBox) {
                      return (
                        <text x={viewBox.cx} y={viewBox.cy} textAnchor="middle" dominantBaseline="middle">
                          <tspan x={viewBox.cx} y={(viewBox.cy || 0) - 6} className="fill-foreground text-base font-bold">
                            {Currency(totalAmount, false)}
                          </tspan>
                          <tspan x={viewBox.cx} y={(viewBox.cy || 0) + 14} className="fill-muted-foreground text-xs">
                            {t('total')}
                          </tspan>
                        </text>
                      )
                    }
                  }}
                />
              </Pie>
            </PieChart>
          </ChartContainer>
        )}
      </CardContent>
      {!isBasicLoading && paymentMethodsData && paymentMethodsData.length > 0 && compareType && dashboardData.comparacionLista && (
        <CardFooter className="flex-col gap-2 text-sm">
          <div className="flex items-center gap-2 font-medium leading-none">
            {amountChangePercentage === null ? null : amountChangePercentage === 'nuevo' ? (
              t('comparison.new')
            ) : amountChangePercentage > 0 ? (
              <>
                {t('comparison.trending')} {amountChangePercentage}%{' '}
                <TrendingUp className="h-4 w-4" />
              </>
            ) : amountChangePercentage < 0 ? (
              <>
                {t('comparison.trending')} {Math.abs(amountChangePercentage)}%{' '}
                <TrendingUp className="h-4 w-4 rotate-180" />
              </>
            ) : (
              t('comparison.noChange')
            )}
          </div>
          <div className="leading-none text-muted-foreground">
            {t('comparison.showingTotal')} vs {comparisonLabel}
          </div>
        </CardFooter>
      )}
      {/* Founder «A» (hz:117e7d39:D8, Codex r4 #3): mientras se vuelven a pedir los números, la tendencia espera con un pulso. */}
      {!isBasicLoading && paymentMethodsData && paymentMethodsData.length > 0 && compareType && dashboardData.comparacionCargando && (
        <CardFooter className="flex-col gap-2 text-sm">
          <Skeleton data-testid="tendencia-esperando" className="h-4 w-40" />
        </CardFooter>
      )}
    </Card>
  )
}

function normalizePaymentMethod(method: unknown, t: (key: string) => string): string {
  const raw = typeof method === 'string' ? method : String(method)
  const lower = raw.trim().toLowerCase()
  const candidates = ['card', 'cash'] as const
  const matchedKey = candidates.find(k => t(`payments.methods.${k}`) === raw)
  const norm =
    matchedKey ||
    (['card', 'tarjeta', 'credito', 'crédito', 'tc', 'visa', 'mastercard'].some(alias => lower.includes(alias))
      ? 'card'
      : undefined) ||
    (['cash', 'efectivo', 'contado'].some(alias => lower.includes(alias)) ? 'cash' : undefined)
  return (norm || lower) as string
}

// ==========================================
// Row Renderer
// ==========================================

const DashboardRowRenderer = ({
  row,
  venueId,
  venueTimezone,
  selectedRange,
  dashboardData,
}: {
  row: ResolvedRow
  venueId: string
  venueTimezone: string
  selectedRange: { from: Date; to: Date }
  dashboardData: ReturnType<typeof useDashboardData>
}) => {
  const layoutClasses: Record<string, string> = {
    full: 'grid grid-cols-1 gap-6',
    split: 'grid grid-cols-1 lg:grid-cols-2 gap-6',
    weighted: 'grid grid-cols-1 lg:grid-cols-7 gap-6',
  }

  const gridClass = layoutClasses[row.layout] || layoutClasses.full

  return (
    <div className={gridClass}>
      {row.items.map((chartDef, index) => {
        if (chartDef.dataSource.type === 'basic') {
          const colSpan = row.layout === 'weighted'
            ? (index === 0 ? 'lg:col-span-4' : 'lg:col-span-3')
            : ''
          return (
            <PaymentMethodsPieSection
              key={chartDef.id}
              dashboardData={dashboardData}
              className={colSpan}
            />
          )
        }

        const colSpan = row.layout === 'weighted'
          ? (index === 0 ? 'lg:col-span-4' : 'lg:col-span-3')
          : ''

        return (
          <ProgressiveChartSection
            key={chartDef.id}
            venueId={venueId}
            venueTimezone={venueTimezone}
            chartDef={chartDef}
            selectedRange={selectedRange}
            className={colSpan}
          />
        )
      })}
    </div>
  )
}

// ==========================================
// Main DashboardRenderer
// ==========================================

interface DashboardRendererProps {
  resolvedDashboard: ResolvedDashboard
  dashboardData: ReturnType<typeof useDashboardData>
}

export const DashboardRenderer = ({
  resolvedDashboard,
  dashboardData,
}: DashboardRendererProps) => {
  const { venueId, selectedRange, activeVenue } = dashboardData
  const venueTimezone = activeVenue?.timezone || 'America/Mexico_City'

  // Single-day ranges turn time-series charts into one lonely point.
  // Drop charts marked hidesOnSingleDay; collapse split/weighted rows that
  // lose an item to keep the layout intact (mirrors resolveRows behavior).
  const visibleRows = useMemo(() => {
    const isSingleDay =
      !!selectedRange?.from &&
      !!selectedRange?.to &&
      selectedRange.from.toDateString() === selectedRange.to.toDateString()
    if (!isSingleDay) return resolvedDashboard.rows

    return resolvedDashboard.rows.reduce<typeof resolvedDashboard.rows>((acc, row) => {
      const items = row.items.filter(chart => !chart.hidesOnSingleDay)
      if (items.length === 0) return acc
      const layout =
        items.length === 1 && (row.layout === 'split' || row.layout === 'weighted')
          ? 'full'
          : row.layout
      acc.push({ ...row, layout, items })
      return acc
    }, [])
  }, [resolvedDashboard, selectedRange])

  return (
    <>
      {/* Hero KPI Cards — driven by engine metric definitions */}
      <DashboardMetrics
        metricDefinitions={resolvedDashboard.heroKpis}
        dashboardData={dashboardData}
        isBasicLoading={dashboardData.isBasicLoading}
        compareType={dashboardData.compareType}
        comparisonLabel={dashboardData.comparisonLabel}
        isCompareLoading={dashboardData.comparacionCargando}
      />

      {/* Dashboard Rows */}
      {visibleRows.map(row => (
        <DashboardRowRenderer
          key={row.id}
          row={row}
          venueId={venueId}
          venueTimezone={venueTimezone}
          selectedRange={selectedRange}
          dashboardData={dashboardData}
        />
      ))}
    </>
  )
}
