import { Fragment, useLayoutEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { SummaryQueryBoundary } from '@/components/SummaryQueryBoundary'
import { falloDeCarga } from '@/lib/falloDeCarga'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { PageTitleWithInfo } from '@/components/PageTitleWithInfo'
import { Skeleton } from '@/components/ui/skeleton'
import { DateRangePicker } from '@/components/date-range-picker'
import { HORA_DE_CORTE, rangoParaArchivo } from '@/lib/diasDeNegocio'
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet'
import { RadioGroup } from '@/components/ui/radio-group'
import { RadioGroupItem } from '@/components/ui/radio-group'
import { Label } from '@/components/ui/label'
import { Separator } from '@/components/ui/separator'
import { cn } from '@/lib/utils'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useReportesAvanzados } from '@/hooks/use-reportes-avanzados'
import { reintentarSalvoSinPermiso } from '@/lib/reintentoSinPermiso'
import { FeatureGate } from '@/components/billing/FeatureGate'
import { useVerCostos } from '@/hooks/use-ver-costos'
import { Currency } from '@/utils/currency'
import { getLast7Days } from '@/utils/datetime'
import { useAuth } from '@/context/AuthContext'
import {
  fetchSalesByCategory,
  salesByCategoryKeys,
  type CategorySalesMetrics,
  type CostoDeLoVendido,
  type ReportType,
} from '@/services/reports/salesByCategory.service'
import { ChevronDown, ChevronUp, ChevronRight, ChevronLeft, Download, MoreVertical, Tags, Settings2, ArrowUpDown } from 'lucide-react'
import { AvisoDeHoras, LeyendaDelDia } from './components/AvisoDeHoras'
import { SalesByCategoryChart } from './components/SalesByCategoryChart'
import { agruparPorArea, ajusteDeRedondeo, csvDeVentasPorCategoria, hayAreas, margen, ordenarCategorias } from './salesByCategoryAreas'

// ============================================
// Types
// ============================================

type SortField = 'categoryName' | 'itemsSold' | 'unitsSold' | 'grossSales' | 'discounts' | 'cost' | 'grossProfit' | 'margin'
type SortDirection = 'asc' | 'desc'
type HoursFilter = 'all' | 'custom'
type ControlPanel = 'main' | 'reportType' | 'hoursFilter'

// Report types (same as sales summary)
const REPORT_TYPE_OPTIONS = {
  summaries: ['summary', 'hourlySum', 'dailySum'],
  increments: ['hours', 'days', 'weeks', 'months'],
}

const STORAGE_KEY = 'avoqado:salesByCategory:preferences'

interface SalesByCategoryPreferences {
  reportType: ReportType
  hoursFilter: HoursFilter
}

function loadPreferences(): Partial<SalesByCategoryPreferences> | null {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    return stored ? JSON.parse(stored) : null
  } catch {
    return null
  }
}

function savePreferences(prefs: Partial<SalesByCategoryPreferences>): void {
  try {
    const existing = loadPreferences() || {}
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...existing, ...prefs }))
  } catch {
    // Ignore storage errors
  }
}

// ============================================
// GlassCard Component
// ============================================
const GlassCard: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className }) => (
  <div
    className={cn(
      'relative rounded-2xl border border-border/50 bg-card/80 backdrop-blur-sm',
      'shadow-sm transition-all duration-300',
      className,
    )}
  >
    {children}
  </div>
)

// ============================================
// ControlOption Component
// ============================================
const ControlOption: React.FC<{ value: string; label: string; description: string; isSelected: boolean }> = ({
  value,
  label,
  description,
  isSelected,
}) => (
  <Label
    htmlFor={value}
    className={cn(
      'flex items-start gap-4 p-4 rounded-lg cursor-pointer transition-colors border border-transparent',
      'hover:bg-muted/50',
      isSelected && 'bg-muted/30 border-border',
    )}
  >
    <div className="flex-1 space-y-1 min-w-0">
      <p className="text-sm font-semibold leading-tight">{label}</p>
      <p className="text-xs text-muted-foreground leading-relaxed">{description}</p>
    </div>
    <RadioGroupItem value={value} id={value} className="mt-0.5 shrink-0" />
  </Label>
)

// ============================================
// ControlRow Component
// ============================================
const ControlRow: React.FC<{ label: string; description: string; value: string; onClick: () => void }> = ({
  label,
  description,
  value,
  onClick,
}) => (
  <button
    onClick={onClick}
    className="w-full flex items-center justify-between py-4 hover:bg-muted/30 rounded-lg transition-colors text-left px-2 cursor-pointer"
  >
    <div className="flex-1 space-y-1 min-w-0 pr-4">
      <p className="text-sm font-semibold">{label}</p>
      <p className="text-xs text-muted-foreground leading-relaxed">{description}</p>
    </div>
    <div className="flex items-center gap-2 shrink-0">
      <Badge variant="secondary" className="font-normal rounded-full px-3">
        {value}
      </Badge>
      <ChevronRight className="w-4 h-4 text-muted-foreground" />
    </div>
  </button>
)

// ============================================
// ControlPill Component
// ============================================
const ControlPill: React.FC<{ label: string; value: string; onClick: () => void }> = ({ label, value, onClick }) => (
  <Button
    variant="outline"
    size="sm"
    onClick={onClick}
    className="rounded-full h-8 px-3 text-xs font-medium border-border/60 hover:bg-muted/50 cursor-pointer"
  >
    <span className="text-muted-foreground mr-1">{label}</span>
    <span className="font-semibold">{value}</span>
  </Button>
)

// ============================================
// SortableHeader Component
// ============================================
const SortableHeader: React.FC<{
  label: string
  field: SortField
  currentSort: { field: SortField; direction: SortDirection }
  onSort: (field: SortField) => void
  align?: 'left' | 'right'
}> = ({ label, field, currentSort, onSort, align = 'left' }) => {
  const isActive = currentSort.field === field
  return (
    <button
      onClick={() => onSort(field)}
      className={cn(
        'flex items-center gap-1 hover:text-foreground transition-colors cursor-pointer',
        align === 'right' && 'justify-end',
        isActive ? 'text-foreground' : 'text-muted-foreground',
      )}
    >
      <span className="text-xs font-medium">{label}</span>
      {isActive ? (
        currentSort.direction === 'asc' ? (
          <ChevronUp className="w-3 h-3" />
        ) : (
          <ChevronDown className="w-3 h-3" />
        )
      ) : (
        <ArrowUpDown className="w-3 h-3 opacity-50" />
      )}
    </button>
  )
}

// ============================================
// Loading Skeleton
// ============================================
const SalesByCategorySkeleton = () => (
  <>
    <Skeleton className="h-48 w-full rounded-2xl" />
    <Skeleton className="h-96 w-full rounded-2xl" />
  </>
)

// ============================================
// Main Component
// ============================================
export default function SalesByCategory() {
  const { t, i18n } = useTranslation('reports')
  const { t: tCommon } = useTranslation('common')
  const { venueId } = useCurrentVenue()
  const veCostos = useVerCostos()
  const { activeVenue } = useAuth()
  const { abierto, alFallar } = useReportesAvanzados()
  const venueTimezone = activeVenue?.timezone || 'America/Mexico_City'

  // Date range state
  const defaultDateRange = useMemo(() => getLast7Days(venueTimezone, HORA_DE_CORTE), [venueTimezone])
  const [dateRange, setDateRange] = useState<{ from: Date; to: Date }>({
    from: defaultDateRange.from,
    to: defaultDateRange.to,
  })

  // Load saved preferences
  const savedPrefs = useMemo(() => loadPreferences(), [])

  // Controls state - applied values
  const [reportType, setReportType] = useState<ReportType>(() => (savedPrefs?.reportType as ReportType) || 'summary')
  const [hoursFilter, setHoursFilter] = useState<HoursFilter>(() => (savedPrefs?.hoursFilter as HoursFilter) || 'all')
  const [customStartHour, setCustomStartHour] = useState<string>('00:00')
  const [customEndHour, setCustomEndHour] = useState<string>('23:59')

  // Pending values (before applying)
  const [pendingReportType, setPendingReportType] = useState<ReportType>('summary')
  const [pendingHoursFilter, setPendingHoursFilter] = useState<HoursFilter>('all')
  const [pendingStartHour, setPendingStartHour] = useState<string>('00:00')
  const [pendingEndHour, setPendingEndHour] = useState<string>('23:59')

  // Controls drawer state
  const [controlsOpen, setControlsOpen] = useState(false)
  const [activePanel, setActivePanel] = useState<ControlPanel>('main')

  // Sorting state
  const [sort, setSort] = useState<{ field: SortField; direction: SortDirection }>({
    field: 'grossSales',
    direction: 'desc',
  })

  const handleSort = (field: SortField) => {
    setSort(prev => ({
      field,
      direction: prev.field === field && prev.direction === 'desc' ? 'asc' : 'desc',
    }))
  }

  const getReportTypeLabel = (value: string) => t(`salesSummary.controls.reportType.options.${value}`, value)

  const getHoursFilterLabel = (value: HoursFilter) => {
    if (value === 'all') return t('salesByCategory.controls.hoursFilter.options.all')
    return `${customStartHour} - ${customEndHour}`
  }

  // Pending change detection
  const hasReportTypeChange = pendingReportType !== reportType
  const hasHoursFilterChange =
    pendingHoursFilter !== hoursFilter ||
    (pendingHoursFilter === 'custom' && (pendingStartHour !== customStartHour || pendingEndHour !== customEndHour))
  // Con una hora vacía el SERVIDOR no filtra y saldría el día entero: no se deja aplicar.
  const faltaUnaHora = pendingHoursFilter === 'custom' && (!pendingStartHour || !pendingEndHour)

  const openControlPanel = (panel: ControlPanel) => {
    setPendingReportType(reportType)
    setPendingHoursFilter(hoursFilter)
    setPendingStartHour(customStartHour)
    setPendingEndHour(customEndHour)
    setActivePanel(panel)
    setControlsOpen(true)
  }

  const applyReportType = () => {
    setReportType(pendingReportType)
    savePreferences({ reportType: pendingReportType })
    setControlsOpen(false)
    setActivePanel('main')
  }

  const applyHoursFilter = () => {
    setHoursFilter(pendingHoursFilter)
    if (pendingHoursFilter === 'custom') {
      setCustomStartHour(pendingStartHour)
      setCustomEndHour(pendingEndHour)
    }
    savePreferences({ hoursFilter: pendingHoursFilter })
    setControlsOpen(false)
    setActivePanel('main')
  }

  // Build API filters
  const apiFilters = useMemo(
    () => ({
      venueId,
      startDate: dateRange.from.toISOString(),
      endDate: dateRange.to.toISOString(),
      reportType,
      ...(hoursFilter === 'custom' && { startHour: customStartHour, endHour: customEndHour }),
    }),
    [venueId, dateRange.from, dateRange.to, reportType, hoursFilter, customStartHour, customEndHour],
  )

  const reportQuery = useQuery({
    queryKey: salesByCategoryKeys.report(apiFilters),
    queryFn: () => fetchSalesByCategory(apiFilters),
    enabled: abierto,
    retry: reintentarSalvoSinPermiso,
    staleTime: 1000 * 60 * 5,
  })
  useLayoutEffect(() => alFallar(reportQuery.error), [reportQuery.error, alFallar])
  const { data: apiResponse } = reportQuery
  const isLoading = apiResponse === undefined && !(abierto && falloDeCarga(reportQuery))

  // Sort categories
  const sortedCategories = useMemo(() => ordenarCategorias(apiResponse?.categories ?? [], sort), [apiResponse?.categories, sort])

  // Área de reportes (hz:5fad4f26:D1): si ALGUNA categoría tiene área, van juntas bajo su área con su subtotal y «Sin área» al
  // final. Si ninguna tiene (`null`), la tabla es la de siempre.
  const gruposPorArea = useMemo(() => {
    const categorias = apiResponse?.categories ?? []
    return hayAreas(categorias) ? agruparPorArea(categorias, sort) : null
  }, [apiResponse?.categories, sort])
  // Con áreas, lo que por centavos le falta a la suma de los subtotales para dar el total del SERVIDOR (casi siempre, nada).
  const ajuste = useMemo(
    () => (gruposPorArea && apiResponse ? ajusteDeRedondeo(apiResponse.categories, apiResponse.totals) : null),
    [gruposPorArea, apiResponse],
  )

  const handleDateRangeUpdate = (values: { range: { from: Date; to: Date | undefined } }) => {
    if (values.range.from && values.range.to) {
      setDateRange({ from: values.range.from, to: values.range.to })
    }
  }

  // Export CSV
  const handleExportCSV = () => {
    if (!apiResponse) return

    // Sin áreas es el archivo de siempre; con áreas lleva la columna «Área» al final y un subtotal por área.
    const encabezados = {
      categoria: t('salesByCategory.columns.category'),
      articulos: t('salesByCategory.columns.itemsSold'),
      unidades: t('salesByCategory.columns.unitsSold'),
      brutas: t('salesByCategory.columns.grossSales'),
      descuentos: t('salesByCategory.columns.discounts'),
      participacion: t('salesByCategory.columns.share'),
      total: t('salesByCategory.totals.label'),
      area: t('salesByCategory.areas.column'),
      sinArea: t('salesByCategory.areas.none'),
      subtotal: t('salesByCategory.areas.subtotal'),
      ajuste: t('salesByCategory.areas.rounding'),
      costo: t('salesByCategory.cost.columns.cost'),
      ganancia: t('salesByCategory.cost.columns.grossProfit'),
      margen: t('salesByCategory.cost.columns.margin'),
      costoEstimado: t('salesByCategory.cost.columns.estimatedCost'),
      articulosSinCosto: t('salesByCategory.cost.columns.itemsWithoutCost'),
      sinCosto: t('salesByCategory.cost.noCost'),
    }
    const csv = csvDeVentasPorCategoria(apiResponse.categories, apiResponse.totals, sort, encabezados, veCostos)
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = `sales-by-category-${rangoParaArchivo(dateRange, venueTimezone)}.csv`
    link.click()
    URL.revokeObjectURL(link.href)
  }

  const totalGross = apiResponse?.totals.grossSales || 0
  // Costo, ganancia y margen (hz:5fad4f26:D19): sólo si el SERVIDOR los mandó (la persona ve el inventario).
  const conCosto = veCostos && !!apiResponse?.costIncluded

  // Las tres celdas del costo de un renglón, de un subtotal o del total. Sin costo lo dice con texto, nunca $0 con 100 % de margen;
  // lo estimado y los artículos sin costo se avisan junto al importe.
  const celdasDelCosto = (c: CostoDeLoVendido & { netSales: number }) => {
    if (!conCosto) return null
    if (c.cost === null || c.cost === undefined) {
      return (
        <>
          <td className="px-4 py-3 text-right hidden md:table-cell">
            <span className="text-xs text-muted-foreground" title={t('salesByCategory.cost.noCostHint')}>
              {t('salesByCategory.cost.noCost')}
            </span>
          </td>
          <td className="px-4 py-3 text-right">
            <span className="text-sm font-mono text-muted-foreground">—</span>
          </td>
          <td className="px-4 py-3 text-right hidden sm:table-cell">
            <span className="text-sm font-mono text-muted-foreground">—</span>
          </td>
        </>
      )
    }
    const m = margen(c)
    const estimado = (c.estimatedCost ?? 0) > 0
    const faltan = c.itemsWithoutCost ?? 0
    return (
      <>
        <td className="px-4 py-3 text-right hidden md:table-cell">
          <span className="text-sm font-mono">{Currency(c.cost)}</span>
          {(estimado || faltan > 0) && (
            <div className="flex flex-col items-end gap-0.5 mt-0.5">
              {estimado && (
                <span
                  data-costo-estimado
                  className="text-[11px] text-muted-foreground"
                  title={t('salesByCategory.cost.estimatedHint', { amount: Currency(c.estimatedCost ?? 0) })}
                >
                  {t('salesByCategory.cost.estimated', { amount: Currency(c.estimatedCost ?? 0) })}
                </span>
              )}
              {faltan > 0 && (
                <span
                  data-sin-costo
                  className="text-[11px] text-amber-600 dark:text-amber-400"
                  title={t('salesByCategory.cost.missingHint')}
                >
                  {t('salesByCategory.cost.missing', { count: faltan })}
                </span>
              )}
            </div>
          )}
        </td>
        <td className="px-4 py-3 text-right">
          <span className={cn('text-sm font-mono', (c.grossProfit ?? 0) < 0 && 'text-destructive')}>{Currency(c.grossProfit ?? 0)}</span>
        </td>
        <td className="px-4 py-3 text-right hidden sm:table-cell">
          <span className="text-sm font-mono tabular-nums">{m === null ? '—' : `${m.toFixed(1)}%`}</span>
        </td>
      </>
    )
  }

  // Un renglón de categoría: el de siempre. `bajoArea` sólo lo recorre a la derecha cuando va debajo del renglón de su área.
  const renglonDeCategoria = (cat: CategorySalesMetrics, key: string, bajoArea: boolean) => {
    const share = totalGross > 0 ? (cat.grossSales / totalGross) * 100 : 0
    return (
      <tr key={key} className="border-b border-border/30 hover:bg-muted/20 transition-colors">
        <td className={cn('px-4 py-3', bajoArea && 'pl-8')}>
          <span className="text-sm font-medium">{cat.categoryName}</span>
        </td>
        <td className="px-4 py-3 text-right">
          <span className="text-sm font-mono">{cat.itemsSold}</span>
        </td>
        <td className="px-4 py-3 text-right hidden sm:table-cell">
          <span className="text-sm font-mono">{cat.unitsSold}</span>
        </td>
        <td className="px-4 py-3 text-right">
          <span className="text-sm font-mono">{Currency(cat.grossSales)}</span>
        </td>
        <td className="px-4 py-3 text-right hidden md:table-cell">
          <span className="text-sm font-mono text-muted-foreground">{cat.discounts > 0 ? `-${Currency(cat.discounts)}` : '—'}</span>
        </td>
        <td className="px-4 py-3 hidden lg:table-cell">
          <div className="flex items-center gap-2 justify-end">
            <div className="h-1.5 w-20 rounded-full bg-muted overflow-hidden">
              <div className="h-full rounded-full bg-emerald-500/70" style={{ width: `${Math.min(share, 100)}%` }} />
            </div>
            <span className="text-xs font-mono text-muted-foreground tabular-nums w-10 text-right">{share.toFixed(1)}%</span>
          </div>
        </td>
        {celdasDelCosto(cat)}
      </tr>
    )
  }

  return (
    <FeatureGate feature="ADVANCED_REPORTS" cerrado={!abierto}>
    <div className="p-4 md:p-6 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <PageTitleWithInfo
            title={t('salesByCategory.title')}
            className="text-2xl font-bold"
            tooltip={t('info.salesByCategory', {
              defaultValue: 'Reporte de ventas agrupadas por categoría para ver qué familias de productos generan más ingresos.',
            })}
          />
          <Badge variant="outline" className="text-xs font-normal">
            Beta
          </Badge>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="icon" className="h-9 w-9 cursor-pointer" onClick={handleExportCSV} disabled={!apiResponse}>
            <Download className="w-4 h-4" />
          </Button>

          {/* Controls Sheet */}
          <Sheet
            open={controlsOpen}
            onOpenChange={open => {
              setControlsOpen(open)
              if (!open) setActivePanel('main')
            }}
          >
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" className="h-9 w-9 cursor-pointer">
                <MoreVertical className="w-4 h-4" />
              </Button>
            </SheetTrigger>
            <SheetContent className="w-[400px] sm:w-[450px] p-0 overflow-hidden">
              {/* Main Panel */}
              <div
                className={cn(
                  'absolute inset-0 transition-all duration-300 ease-in-out bg-background',
                  activePanel === 'main' ? 'translate-x-0 opacity-100 visible z-20' : '-translate-x-full opacity-0 invisible z-0',
                )}
              >
                <SheetHeader className="p-4 border-b">
                  <SheetTitle className="flex items-center gap-2">
                    <Settings2 className="w-5 h-5" />
                    {t('salesByCategory.controls.title')}
                  </SheetTitle>
                </SheetHeader>
                <div className="p-2 space-y-1">
                  <ControlRow
                    label={t('salesByCategory.controls.hoursFilter.label')}
                    description={t('salesByCategory.controls.hoursFilter.description')}
                    value={getHoursFilterLabel(hoursFilter)}
                    onClick={() => setActivePanel('hoursFilter')}
                  />
                  <Separator className="my-2" />
                  <ControlRow
                    label={t('salesSummary.controls.reportType.label')}
                    description={t('salesSummary.controls.reportType.description')}
                    value={getReportTypeLabel(reportType)}
                    onClick={() => setActivePanel('reportType')}
                  />
                </div>
              </div>

              {/* Hours Filter Panel */}
              <div
                className={cn(
                  'absolute inset-0 transition-all duration-300 ease-in-out bg-background flex flex-col',
                  activePanel === 'hoursFilter' ? 'translate-x-0 opacity-100 visible z-20' : 'translate-x-full opacity-0 invisible z-0',
                )}
              >
                <div className="flex items-center justify-between p-4 border-b">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-10 w-10 rounded-full cursor-pointer"
                    onClick={() => setActivePanel('main')}
                  >
                    <ChevronLeft className="w-5 h-5" />
                  </Button>
                  <Button
                    className="rounded-full px-6 cursor-pointer"
                    disabled={!hasHoursFilterChange || faltaUnaHora}
                    onClick={applyHoursFilter}
                  >
                    {t('salesByCategory.controls.apply')}
                  </Button>
                </div>
                <div className="flex-1 overflow-y-auto p-6 space-y-6">
                  <div className="space-y-3">
                    <h2 className="text-2xl font-bold">{t('salesByCategory.controls.hoursFilter.label')}</h2>
                    <p className="text-sm text-muted-foreground leading-relaxed">
                      {t('salesByCategory.controls.hoursFilter.longDescription')}
                    </p>
                  </div>
                  <RadioGroup value={pendingHoursFilter} onValueChange={v => setPendingHoursFilter(v as HoursFilter)} className="space-y-1">
                    <ControlOption
                      value="all"
                      label={t('salesByCategory.controls.hoursFilter.options.all')}
                      description={t('salesByCategory.controls.hoursFilter.options.allDesc')}
                      isSelected={pendingHoursFilter === 'all'}
                    />
                    <ControlOption
                      value="custom"
                      label={t('salesByCategory.controls.hoursFilter.options.custom')}
                      description={t('salesByCategory.controls.hoursFilter.options.customDesc')}
                      isSelected={pendingHoursFilter === 'custom'}
                    />
                  </RadioGroup>

                  {pendingHoursFilter === 'custom' && (
                    <div className="space-y-4 pt-4 border-t border-border/50">
                      <div className="space-y-2">
                        <Label htmlFor="startHour" className="text-sm font-medium">
                          {t('salesByCategory.controls.hoursFilter.start')}
                        </Label>
                        <input
                          id="startHour"
                          type="time"
                          value={pendingStartHour}
                          onChange={e => setPendingStartHour(e.target.value)}
                          className="w-full px-3 py-2 rounded-lg border border-border bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="endHour" className="text-sm font-medium">
                          {t('salesByCategory.controls.hoursFilter.end')}
                        </Label>
                        <input
                          id="endHour"
                          type="time"
                          value={pendingEndHour}
                          onChange={e => setPendingEndHour(e.target.value)}
                          className="w-full px-3 py-2 rounded-lg border border-border bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                        />
                      </div>
                      <AvisoDeHoras inicio={pendingStartHour} fin={pendingEndHour} />
                    </div>
                  )}
                </div>
              </div>

              {/* Report Type Panel */}
              <div
                className={cn(
                  'absolute inset-0 transition-all duration-300 ease-in-out bg-background flex flex-col',
                  activePanel === 'reportType' ? 'translate-x-0 opacity-100 visible z-20' : 'translate-x-full opacity-0 invisible z-0',
                )}
              >
                <div className="flex items-center justify-between p-4 border-b">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-10 w-10 rounded-full cursor-pointer"
                    onClick={() => setActivePanel('main')}
                  >
                    <ChevronLeft className="w-5 h-5" />
                  </Button>
                  <Button className="rounded-full px-6 cursor-pointer" disabled={!hasReportTypeChange} onClick={applyReportType}>
                    {t('salesByCategory.controls.apply')}
                  </Button>
                </div>
                <div className="flex-1 overflow-y-auto p-6 space-y-6">
                  <div className="space-y-3">
                    <h2 className="text-2xl font-bold">{t('salesSummary.controls.reportType.label')}</h2>
                    <p className="text-sm text-muted-foreground leading-relaxed">{t('salesSummary.controls.reportType.longDescription')}</p>
                  </div>
                  <RadioGroup value={pendingReportType} onValueChange={v => setPendingReportType(v as ReportType)} className="space-y-6">
                    <div className="space-y-2">
                      <h3 className="text-sm font-semibold text-foreground">{t('salesSummary.controls.reportType.summariesSection')}</h3>
                      <div className="space-y-1">
                        {REPORT_TYPE_OPTIONS.summaries.map(key => (
                          <ControlOption
                            key={key}
                            value={key}
                            label={t(`salesSummary.controls.reportType.options.${key}`)}
                            description={t(`salesSummary.controls.reportType.options.${key}Desc`)}
                            isSelected={pendingReportType === key}
                          />
                        ))}
                      </div>
                    </div>
                    <div className="space-y-2">
                      <h3 className="text-sm font-semibold text-foreground">{t('salesSummary.controls.reportType.incrementsSection')}</h3>
                      <div className="space-y-1">
                        {REPORT_TYPE_OPTIONS.increments.map(key => (
                          <ControlOption
                            key={key}
                            value={key}
                            label={t(`salesSummary.controls.reportType.options.${key}`)}
                            description={t(`salesSummary.controls.reportType.options.${key}Desc`)}
                            isSelected={pendingReportType === key}
                          />
                        ))}
                      </div>
                    </div>
                  </RadioGroup>
                </div>
              </div>
            </SheetContent>
          </Sheet>
        </div>
      </div>

      {/* Date Range Picker */}
      <div className="flex flex-wrap items-center gap-3">
        <DateRangePicker
          initialDateFrom={dateRange.from}
          initialDateTo={dateRange.to}
          onUpdate={handleDateRangeUpdate}
          align="start"
          locale={i18n.language}
          showCompare={false}
          horaDeCorte={HORA_DE_CORTE}
        />
        <LeyendaDelDia {...(hoursFilter === 'custom' && { inicio: customStartHour, fin: customEndHour })} />
      </div>

      {/* Control Pills */}
      <div className="flex flex-wrap gap-2">
        <ControlPill
          label={t('salesByCategory.controls.hoursFilter.label')}
          value={getHoursFilterLabel(hoursFilter)}
          onClick={() => openControlPanel('hoursFilter')}
        />
        <ControlPill
          label={t('salesSummary.controls.reportType.label')}
          value={getReportTypeLabel(reportType)}
          onClick={() => openControlPanel('reportType')}
        />
      </div>

      {/* Debajo de los filtros: sin red son la salida a un periodo ya leído. */}
      {abierto && <AvisoDeCarga query={reportQuery} hayDatos={apiResponse !== undefined} />}
      {/* Las ventas llegaron pero el SERVIDOR no pudo leer las áreas: se dice, para que la tabla plana no parezca la de un negocio sin áreas. */}
      {apiResponse?.reportAreasUnavailable && (
        <SummaryQueryBoundary
          isError
          message={t('salesByCategory.areas.unavailable')}
          retryLabel={tCommon('retry')}
          onRetry={() => reportQuery.refetch()}
        >
          {null}
        </SummaryQueryBoundary>
      )}
      {isLoading && <SalesByCategorySkeleton />}

      {/* Chart - Only show for time-based reports */}
      {apiResponse && reportType !== 'summary' && apiResponse.byPeriod && apiResponse.byPeriod.length > 0 && (
        <SalesByCategoryChart data={apiResponse.byPeriod} />
      )}

      {/* Summary Stats */}
      {apiResponse && (
        <GlassCard className="p-6">
          <div className="flex items-start gap-4">
            <div className="p-3 rounded-xl bg-emerald-500/10">
              <Tags className="w-6 h-6 text-emerald-600 dark:text-emerald-400" />
            </div>
            <div className="flex-1">
              <p className="text-sm text-muted-foreground mb-1">{t('salesByCategory.title')}</p>
              <div className="flex flex-wrap gap-6">
                <div>
                  <p className="text-2xl font-bold tracking-tight">{Currency(apiResponse.totals.grossSales)}</p>
                  <p className="text-xs text-muted-foreground">{t('salesByCategory.columns.grossSales')}</p>
                </div>
                <div>
                  <p className="text-2xl font-bold tracking-tight">{apiResponse.categories.length}</p>
                  <p className="text-xs text-muted-foreground">{t('salesByCategory.summary.categories')}</p>
                </div>
                <div>
                  <p className="text-2xl font-bold tracking-tight">{apiResponse.totals.itemsSold}</p>
                  <p className="text-xs text-muted-foreground">{t('salesByCategory.columns.itemsSold')}</p>
                </div>
                {conCosto && (
                  <div data-resumen-ganancia>
                    <p className="text-2xl font-bold tracking-tight">
                      {apiResponse.totals.grossProfit === null || apiResponse.totals.grossProfit === undefined
                        ? '—'
                        : Currency(apiResponse.totals.grossProfit)}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {t('salesByCategory.cost.columns.grossProfit')}
                      {(() => {
                        const m = margen(apiResponse.totals)
                        return m === null ? '' : ` · ${t('salesByCategory.cost.columns.margin')} ${m.toFixed(1)}%`
                      })()}
                    </p>
                  </div>
                )}
              </div>
              {/* Si parte del costo es estimado o hay artículos sin costo, la ganancia no es exacta: se dice debajo de las cifras. */}
              {conCosto && ((apiResponse.totals.estimatedCost ?? 0) > 0 || (apiResponse.totals.itemsWithoutCost ?? 0) > 0) && (
                <p data-aviso-costo className="mt-3 text-xs text-muted-foreground">
                  {[
                    (apiResponse.totals.estimatedCost ?? 0) > 0
                      ? t('salesByCategory.cost.summaryEstimated', { estimated: Currency(apiResponse.totals.estimatedCost ?? 0) })
                      : null,
                    (apiResponse.totals.itemsWithoutCost ?? 0) > 0
                      ? t('salesByCategory.cost.summaryMissing', { count: apiResponse.totals.itemsWithoutCost ?? 0 })
                      : null,
                  ]
                    .filter(Boolean)
                    .join(' ')}
                </p>
              )}
            </div>
          </div>
        </GlassCard>
      )}

      {/* Categories Table */}
      {apiResponse && apiResponse.categories.length > 0 && (
        <GlassCard className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-border/50 bg-muted/30">
                  <th className="px-4 py-3 text-left">
                    <SortableHeader
                      label={t('salesByCategory.columns.category')}
                      field="categoryName"
                      currentSort={sort}
                      onSort={handleSort}
                    />
                  </th>
                  <th className="px-4 py-3 text-right">
                    <SortableHeader
                      label={t('salesByCategory.columns.itemsSold')}
                      field="itemsSold"
                      currentSort={sort}
                      onSort={handleSort}
                      align="right"
                    />
                  </th>
                  <th className="px-4 py-3 text-right hidden sm:table-cell">
                    <SortableHeader
                      label={t('salesByCategory.columns.unitsSold')}
                      field="unitsSold"
                      currentSort={sort}
                      onSort={handleSort}
                      align="right"
                    />
                  </th>
                  <th className="px-4 py-3 text-right">
                    <SortableHeader
                      label={t('salesByCategory.columns.grossSales')}
                      field="grossSales"
                      currentSort={sort}
                      onSort={handleSort}
                      align="right"
                    />
                  </th>
                  <th className="px-4 py-3 text-right hidden md:table-cell">
                    <SortableHeader
                      label={t('salesByCategory.columns.discounts')}
                      field="discounts"
                      currentSort={sort}
                      onSort={handleSort}
                      align="right"
                    />
                  </th>
                  <th className="px-4 py-3 text-right hidden lg:table-cell w-[160px]">
                    <span className="text-xs font-medium text-muted-foreground">{t('salesByCategory.columns.share')}</span>
                  </th>
                  {conCosto && (
                    <>
                      <th className="px-4 py-3 text-right hidden md:table-cell">
                        <SortableHeader
                          label={t('salesByCategory.cost.columns.cost')}
                          field="cost"
                          currentSort={sort}
                          onSort={handleSort}
                          align="right"
                        />
                      </th>
                      <th className="px-4 py-3 text-right">
                        <SortableHeader
                          label={t('salesByCategory.cost.columns.grossProfit')}
                          field="grossProfit"
                          currentSort={sort}
                          onSort={handleSort}
                          align="right"
                        />
                      </th>
                      <th className="px-4 py-3 text-right hidden sm:table-cell">
                        <SortableHeader
                          label={t('salesByCategory.cost.columns.margin')}
                          field="margin"
                          currentSort={sort}
                          onSort={handleSort}
                          align="right"
                        />
                      </th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {gruposPorArea
                  ? gruposPorArea.map(grupo => {
                      const share = totalGross > 0 ? (grupo.subtotal.grossSales / totalGross) * 100 : 0
                      return (
                        <Fragment key={grupo.area ?? '__sin-area__'}>
                          {/* El renglón del área lleva su subtotal; debajo, sus categorías. */}
                          <tr data-area-row className="border-b border-border/40 bg-muted/20 font-semibold">
                            <td className="px-4 py-3">
                              <span className="text-sm">{grupo.area ?? t('salesByCategory.areas.none')}</span>
                              <span className="ml-2 text-xs font-normal text-muted-foreground">
                                {t('salesByCategory.areas.categoryCount', { count: grupo.categorias.length })}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-right">
                              <span className="text-sm font-mono">{grupo.subtotal.itemsSold}</span>
                            </td>
                            <td className="px-4 py-3 text-right hidden sm:table-cell">
                              <span className="text-sm font-mono">{grupo.subtotal.unitsSold}</span>
                            </td>
                            <td className="px-4 py-3 text-right">
                              <span className="text-sm font-mono">{Currency(grupo.subtotal.grossSales)}</span>
                            </td>
                            <td className="px-4 py-3 text-right hidden md:table-cell">
                              <span className="text-sm font-mono">
                                {grupo.subtotal.discounts > 0 ? `-${Currency(grupo.subtotal.discounts)}` : '—'}
                              </span>
                            </td>
                            <td className="px-4 py-3 hidden lg:table-cell">
                              <div className="flex items-center gap-2 justify-end">
                                <span className="text-xs font-mono tabular-nums w-10 text-right">{share.toFixed(1)}%</span>
                              </div>
                            </td>
                            {celdasDelCosto(grupo.subtotal)}
                          </tr>
                          {grupo.categorias.map((cat, index) =>
                            renglonDeCategoria(cat, `${grupo.area ?? ''}-${cat.categoryName}-${index}`, true),
                          )}
                        </Fragment>
                      )
                    })
                  : sortedCategories.map((cat, index) => renglonDeCategoria(cat, `${cat.categoryName}-${index}`, false))}
                {/* Renglones → subtotales → ajuste → total: con él, todo lo que se ve suma el total del SERVIDOR. */}
                {ajuste && (
                  <tr data-rounding-row className="border-b border-border/40 text-muted-foreground">
                    <td className="px-4 py-3">
                      <span className="text-sm">{t('salesByCategory.areas.rounding')}</span>
                    </td>
                    <td className="px-4 py-3" />
                    <td className="px-4 py-3 hidden sm:table-cell" />
                    <td className="px-4 py-3 text-right">
                      <span className="text-sm font-mono">{Currency(ajuste.grossSales)}</span>
                    </td>
                    <td className="px-4 py-3 text-right hidden md:table-cell">
                      {/* La columna enseña los descuentos con signo de menos: el ajuste lleva el mismo sentido. */}
                      <span className="text-sm font-mono">{ajuste.discounts === 0 ? '—' : Currency(-ajuste.discounts)}</span>
                    </td>
                    <td className="px-4 py-3 hidden lg:table-cell" />
                    {conCosto && (
                      <>
                        {/* El costo y la ganancia también se ven por renglón y se redondean una vez en el total. */}
                        <td className="px-4 py-3 text-right hidden md:table-cell">
                          {ajuste.cost ? <span className="text-sm font-mono">{Currency(ajuste.cost)}</span> : null}
                        </td>
                        <td className="px-4 py-3 text-right">
                          {ajuste.grossProfit ? <span className="text-sm font-mono">{Currency(ajuste.grossProfit)}</span> : null}
                        </td>
                        <td className="px-4 py-3 hidden sm:table-cell" />
                      </>
                    )}
                  </tr>
                )}
              </tbody>
              <tfoot>
                <tr className="bg-muted/40 font-semibold">
                  <td className="px-4 py-3">
                    <span className="text-sm">{t('salesByCategory.totals.label')}</span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <span className="text-sm font-mono">{apiResponse.totals.itemsSold}</span>
                  </td>
                  <td className="px-4 py-3 text-right hidden sm:table-cell">
                    <span className="text-sm font-mono">{apiResponse.totals.unitsSold}</span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <span className="text-sm font-mono">{Currency(apiResponse.totals.grossSales)}</span>
                  </td>
                  <td className="px-4 py-3 text-right hidden md:table-cell">
                    <span className="text-sm font-mono">
                      {apiResponse.totals.discounts > 0 ? `-${Currency(apiResponse.totals.discounts)}` : '—'}
                    </span>
                  </td>
                  <td className="px-4 py-3 hidden lg:table-cell" />
                  {celdasDelCosto(apiResponse.totals)}
                </tr>
              </tfoot>
            </table>
          </div>
        </GlassCard>
      )}

      {/* Empty State */}
      {apiResponse && apiResponse.categories.length === 0 && (
        <GlassCard className="p-12 text-center">
          <Tags className="w-12 h-12 mx-auto text-muted-foreground/50 mb-4" />
          <p className="text-muted-foreground">{t('salesByCategory.noData')}</p>
        </GlassCard>
      )}
    </div>
    </FeatureGate>
  )
}
