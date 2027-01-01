/**
 * StockControl - Serialized Inventory Management
 *
 * Features:
 * - Summary cards by category with coverage estimation
 * - Stock vs Sales chart
 * - Low stock alerts
 * - Movements table with search, filters, and export (CSV/Excel)
 * - Bulk CSV upload
 */

import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { falloDeCarga } from '@/lib/falloDeCarga'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DateRangePicker } from '@/components/date-range-picker'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { GlassCard } from '@/components/ui/glass-card'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { useAuth } from '@/context/AuthContext'
import { DateTime } from 'luxon'
import { useAccess } from '@/hooks/use-access'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { hoyParaArchivo } from '@/lib/diasDeNegocio'
import { getCategoryStock, getStockMetrics, getStockMovements, getStockResponsibles, type Responsible, type StockMovement } from '@/services/stockDashboard.service'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { Box, CheckCircle2, Download, FileSpreadsheet, FileText, Loader2, Package, Plus, Search, Settings2, Upload } from 'lucide-react'
import { Suspense, useCallback, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { lazyWithRetry } from '@/lib/lazyWithRetry'
import { useTranslation } from 'react-i18next'
import { Tabs, TabsContent } from '@/components/ui/tabs'
import { BulkUploadDialog, CategoryManagement, LowStockAlerts, StockVsSalesChart } from './components'
import { includesNormalized } from '@/lib/utils'

// Default window: last 365 days ending today. Matches OrgStockControlPage so
// the Supervisor sees the same timeframe across the platform. A 30-day default
// hides SIMs registered before that window even when they are still in
// Supervisor/Promoter custody — see custody data drift report 2026-05-04.
// Del inicio del día de hace un año al final de hoy, en la zona del NEGOCIO: es lo que pinta el selector de fechas.
function defaultRangeStart(timezone: string): Date {
  return DateTime.now().setZone(timezone).minus({ years: 1 }).startOf('day').toJSDate()
}

function todayEndOfDay(timezone: string): Date {
  return DateTime.now().setZone(timezone).endOf('day').toJSDate()
}

// `lazyWithRetry` instead of raw `lazy` so a stale chunk after a deploy triggers
// an automatic hard reload (fetching fresh chunk hashes) instead of bubbling a
// "Failed to fetch dynamically imported module" to the route-level error page.
const VenueSimCustodyPanel = lazyWithRetry(() =>
  import('./components/VenueSimCustodyPanel').then(m => ({ default: m.VenueSimCustodyPanel })),
)

// ─── Movement type config (Spanish labels + styling) ───
const MOVEMENT_TYPE_CONFIG: Record<string, { label: string; className: string }> = {
  REGISTERED: { label: 'Registro SIM', className: 'bg-green-500/10 text-green-600 border-green-500/20' },
  SOLD: { label: 'Vendido', className: 'bg-blue-500/10 text-blue-600 border-blue-500/20' },
  RETURNED: { label: 'Devuelto', className: 'bg-yellow-500/10 text-yellow-600 border-yellow-500/20' },
  DAMAGED: { label: 'Dañado', className: 'bg-red-500/10 text-red-600 border-red-500/20' },
  BULK_UPLOAD: { label: 'Carga masiva', className: 'bg-purple-500/10 text-purple-600 border-purple-500/20' },
}
const FALLBACK_TYPE_CONFIG = { label: 'Desconocido', className: 'bg-muted text-muted-foreground' }

function getResponsibleText(value: Responsible): string {
  if (!value) return ''
  if (value.kind === 'admin_held') return 'En almacén'
  return `${value.firstName} ${value.lastName}`.trim()
}

function ResponsibleCell({ value }: { value: Responsible }) {
  if (!value) return <span className="text-muted-foreground">-</span>

  switch (value.kind) {
    case 'promoter':
      return (
        <span className="inline-flex items-center gap-2">
          <Badge data-testid="responsible-badge-promoter" variant="outline" className="bg-blue-500/10 text-blue-700 border-blue-500/20">
            P
          </Badge>
          <span>{value.firstName} {value.lastName}</span>
        </span>
      )
    case 'supervisor':
      return (
        <span className="inline-flex items-center gap-2">
          <Badge data-testid="responsible-badge-supervisor" variant="outline" className="bg-purple-500/10 text-purple-700 border-purple-500/20">
            S
          </Badge>
          <span>{value.firstName} {value.lastName}</span>
        </span>
      )
    case 'admin_held':
      return (
        <span className="inline-flex items-center gap-2">
          <Badge data-testid="responsible-badge-admin" variant="outline" className="bg-muted text-muted-foreground border-border">
            ADMIN
          </Badge>
          <span>En almacén</span>
        </span>
      )
    case 'sold':
      return (
        <span className="inline-flex items-center gap-2" title="Último responsable antes de la venta">
          <Badge data-testid="responsible-badge-sold" variant="outline" className="bg-amber-500/10 text-amber-700 border-amber-500/20">
            Vendido
          </Badge>
          <span>{value.firstName} {value.lastName}</span>
        </span>
      )
  }
}

// ─── Export helpers ───
function escapeCSV(val: string): string {
  if (val.includes(',') || val.includes('"') || val.includes('\n')) {
    return `"${val.replace(/"/g, '""')}"`
  }
  return val
}

function downloadFile(content: string, filename: string, mimeType: string) {
  const BOM = '\uFEFF'
  const blob = new Blob([BOM + content], { type: `${mimeType};charset=utf-8` })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

export function StockControl() {
  const { t } = useTranslation(['playtelecom', 'common'])
  const { venueId } = useCurrentVenue()
  const { activeVenue } = useAuth()
  const { can } = useAccess()
  const [searchParams, setSearchParams] = useSearchParams()
  const venueTimezone = activeVenue?.timezone || 'America/Mexico_City'
  const canUploadStock = can('serialized-inventory:create')
  const responsibleStaffId = searchParams.get('responsibleStaffId') ?? undefined

  // Custody tab: visible to any role that can assign SIMs to a Promoter. The
  // tab itself filters to "my SIMs" so Supervisors see their own inventory
  // first. OWNER/SUPERADMIN also see the tab but with empty state unless they
  // happen to own SIMs (rare — they're typically upstream).
  const canSeeCustody = can('sim-custody:assign-to-promoter') || can('sim-custody:collect-from-promoter')
  const orgIdFromVenue = activeVenue?.organizationId ?? null
  const [activeTab, setActiveTab] = useState<'inventario' | 'custodia'>('inventario')

  // Dialog state
  const [showCategoryManagement, setShowCategoryManagement] = useState(false)
  const [showBulkUpload, setShowBulkUpload] = useState(false)
  const [bulkDetailMovement, setBulkDetailMovement] = useState<StockMovement | null>(null)

  // Movements filters
  const [movementSearch, setMovementSearch] = useState('')
  const [movementTypeFilter, setMovementTypeFilter] = useState<string>('all')
  const [movementCategoryFilter, setMovementCategoryFilter] = useState<string>('all')

  // Shared date range — drives BOTH the Movimientos query and the Custodia
  // panel so Supervisor sees one consistent window across the page.
  const [selectedRange, setSelectedRange] = useState<{ from: Date; to: Date }>(() => ({
    from: defaultRangeStart(venueTimezone),
    to: todayEndOfDay(venueTimezone),
  }))

  // DateRangePicker re-emits onUpdate with a fresh `to = new Date()` on every
  // open — compare by calendar day to avoid an update loop.
  const handleDateRangeUpdate = useCallback(({ range }: { range: { from: Date; to?: Date } }) => {
    const nextFrom = range.from
    const nextTo = range.to ?? range.from
    const sameDay = (a: Date, b: Date) =>
      a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
    setSelectedRange(prev => {
      if (sameDay(prev.from, nextFrom) && sameDay(prev.to, nextTo)) return prev
      return { from: nextFrom, to: nextTo }
    })
  }, [])

  const dateRangeIsoParams = useMemo(
    () => ({ dateFrom: selectedRange.from.toISOString(), dateTo: selectedRange.to.toISOString() }),
    [selectedRange],
  )

  // ─── Queries ───
  const metricsQuery = useQuery({
    queryKey: ['stock', 'metrics', venueId],
    queryFn: () => getStockMetrics(venueId!),
    enabled: !!venueId,
  })
  const { data: metricsData } = metricsQuery

  const categoriesQuery = useQuery({
    queryKey: ['stock', 'categories', venueId],
    queryFn: () => getCategoryStock(venueId!),
    enabled: !!venueId,
  })
  const { data: categoryData } = categoriesQuery

  const movementsQuery = useInfiniteQuery({
    queryKey: ['stock', 'movements', venueId, dateRangeIsoParams.dateFrom, dateRangeIsoParams.dateTo, responsibleStaffId],
    queryFn: ({ pageParam }) =>
      getStockMovements(venueId!, { limit: 100, page: Number(pageParam), ...dateRangeIsoParams, responsibleStaffId }),
    initialPageParam: 1,
    getNextPageParam: lastPage => (lastPage.pagination?.hasMore ? lastPage.pagination.page + 1 : undefined),
    enabled: !!venueId,
    staleTime: 30_000,
    retry: 1,
    refetchOnWindowFocus: false,
  })
  const {
    data: movementsData,
    hasNextPage: hasMoreMovements,
    isFetchingNextPage: isFetchingMoreMovements,
    fetchNextPage: fetchMoreMovements,
  } = movementsQuery

  const { data: responsibles } = useQuery({
    queryKey: ['stock', 'responsibles', venueId],
    queryFn: () => getStockResponsibles(venueId!),
    enabled: !!venueId,
  })

  const categories = categoryData?.categories || []
  const movements = useMemo(() => movementsData?.pages.flatMap(page => page.movements) ?? [], [movementsData?.pages])

  // Totals
  const totals = useMemo(
    () => ({
      available: metricsData?.availablePieces || 0,
      sold: metricsData?.soldToday || 0,
      total: metricsData?.totalPieces || 0,
    }),
    [metricsData],
  )

  // ─── Filtered movements ───
  const filteredMovements = useMemo(() => {
    let result = movements
    if (movementSearch.trim()) {
      result = result.filter(
        m =>
          includesNormalized(m.serialNumber ?? '', movementSearch) ||
          includesNormalized(m.categoryName ?? '', movementSearch) ||
          (m.userName != null && includesNormalized(m.userName, movementSearch)) ||
          includesNormalized(getResponsibleText(m.responsible), movementSearch) ||
          (m.venueName != null && includesNormalized(m.venueName, movementSearch)),
      )
    }
    if (movementTypeFilter !== 'all') {
      result = result.filter(m => m.type === movementTypeFilter)
    }
    if (movementCategoryFilter !== 'all') {
      result = result.filter(m => m.categoryName === movementCategoryFilter)
    }
    return result
  }, [movements, movementSearch, movementTypeFilter, movementCategoryFilter])

  // Unique category names for filter
  const uniqueCategories = useMemo(() => {
    const names = new Set(movements.map(m => m.categoryName))
    return [...names].sort()
  }, [movements])

  // ─── Format helpers ───
  const formatDate = useCallback(
    (ts: string) => {
      return new Date(ts).toLocaleString('es-MX', {
        dateStyle: 'short',
        timeStyle: 'short',
        timeZone: venueTimezone,
      })
    },
    [venueTimezone],
  )

  const getTypeLabel = (type: string) => MOVEMENT_TYPE_CONFIG[type]?.label || type

  // ─── Export ───
  const buildExportRows = useCallback(() => {
    const headers = ['SIM ID', 'Categoría', 'Tipo', 'Fecha', 'Usuario', 'Registrado desde', 'Vendido por', 'Vendido en']
    const rows: string[][] = []
    for (const m of filteredMovements) {
      const soldBy = m.soldByName || '-'
      const soldAt = m.soldAtVenueName || '-'
      if (m.type === 'BULK_UPLOAD' && m.serialNumbers && m.serialNumbers.length > 0) {
        for (const sn of m.serialNumbers) {
          rows.push([
            sn,
            m.categoryName,
            getTypeLabel(m.type),
            formatDate(m.timestamp),
            m.userName || '-',
            m.registeredFromVenueName || '-',
            soldBy,
            soldAt,
          ])
        }
      } else {
        rows.push([
          m.serialNumber,
          m.categoryName,
          getTypeLabel(m.type),
          formatDate(m.timestamp),
          m.userName || '-',
          m.registeredFromVenueName || '-',
          soldBy,
          soldAt,
        ])
      }
    }
    return { headers, rows }
  }, [filteredMovements, formatDate])

  const handleExportCSV = useCallback(() => {
    const { headers, rows } = buildExportRows()
    const lines = [headers.map(escapeCSV).join(','), ...rows.map(r => r.map(escapeCSV).join(','))]
    downloadFile(lines.join('\n'), `movimientos_stock_${hoyParaArchivo(venueTimezone)}.csv`, 'text/csv')
  }, [buildExportRows, venueTimezone])

  const handleExportExcel = useCallback(() => {
    // Generate a simple XML-based Excel file (compatible with Excel, LibreOffice, Numbers)
    const { headers, rows } = buildExportRows()
    const escXml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    const headerCells = headers.map(h => `<Cell><Data ss:Type="String">${escXml(h)}</Data></Cell>`).join('')
    const dataRows = rows
      .map(r => {
        const cells = r.map(c => `<Cell><Data ss:Type="String">${escXml(c)}</Data></Cell>`).join('')
        return `<Row>${cells}</Row>`
      })
      .join('')
    const xml = `<?xml version="1.0"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
<Worksheet ss:Name="Movimientos"><Table>
<Row>${headerCells}</Row>
${dataRows}
</Table></Worksheet></Workbook>`
    downloadFile(xml, `movimientos_stock_${hoyParaArchivo(venueTimezone)}.xls`, 'application/vnd.ms-excel')
  }, [buildExportRows, venueTimezone])

  // ─── Stock request handler ───
  const handleRequestStock = (productId: string) => {
    console.log('Requesting stock for product:', productId)
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-xl font-semibold">{t('playtelecom:stock.title', { defaultValue: 'Control de Inventario' })}</h2>
          <p className="text-sm text-muted-foreground">
            {t('playtelecom:stock.subtitle', { defaultValue: 'Gestiona categorías y números de serie' })}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <DateRangePicker
            showCompare={false}
            initialDateFrom={selectedRange.from}
            initialDateTo={selectedRange.to}
            onUpdate={handleDateRangeUpdate}
          />
          <Button variant="outline" onClick={() => setShowCategoryManagement(true)}>
            <Settings2 className="w-4 h-4 mr-2" />
            {t('playtelecom:stock.manageCategories', { defaultValue: 'Configurar Categorías' })}
          </Button>
          {canUploadStock && (
            <Button onClick={() => setShowBulkUpload(true)}>
              <Upload className="w-4 h-4 mr-2" />
              {t('playtelecom:stock.uploadItems', { defaultValue: 'Cargar Items' })}
            </Button>
          )}
        </div>
      </div>

      {/* Tabs: Inventario (todo lo existente) + Custodia (panel del Supervisor) */}
      <Tabs value={activeTab} onValueChange={v => setActiveTab(v as 'inventario' | 'custodia')}>
        {canSeeCustody && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('inventario')}
              className={`rounded-full px-4 py-1.5 text-sm font-medium transition-colors ${
                activeTab === 'inventario' ? 'bg-foreground text-background' : 'bg-muted/60 text-muted-foreground hover:bg-muted'
              }`}
            >
              {t('playtelecom:stock.tabs.inventario', { defaultValue: 'Inventario' })}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('custodia')}
              className={`rounded-full px-4 py-1.5 text-sm font-medium transition-colors ${
                activeTab === 'custodia' ? 'bg-foreground text-background' : 'bg-muted/60 text-muted-foreground hover:bg-muted'
              }`}
            >
              {t('playtelecom:stock.tabs.custodia', { defaultValue: 'Custodia de SIMs' })}
            </button>
          </div>
        )}

        <TabsContent value="inventario" className="mt-4 space-y-6">
          {/* Category Summary Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {categoryData === undefined ? (
              falloDeCarga(categoriesQuery) ? (
                <div className="col-span-full">
                  <AvisoDeCarga query={categoriesQuery} hayDatos={false} />
                </div>
              ) : (
                [...Array(4)].map((_, i) => <Skeleton key={i} className="h-32 rounded-xl" />)
              )
            ) : categories.length > 0 ? (
              categories.slice(0, 4).map(category => (
                <GlassCard key={category.id} className="p-4" hover>
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="font-medium text-sm">{category.name}</h3>
                    <Package className="w-4 h-4 text-muted-foreground" />
                  </div>
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-muted-foreground">{t('playtelecom:stock.available', { defaultValue: 'Disponible' })}</span>
                      <span className="font-semibold text-green-600 dark:text-green-400">{category.available}</span>
                    </div>
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-muted-foreground">{t('playtelecom:stock.sold7d', { defaultValue: 'Vendidos 7d' })}</span>
                      <span className="font-medium">{category.sold7d}</span>
                    </div>
                    <div className="h-px bg-border/50" />
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-muted-foreground">{t('playtelecom:stock.coverage', { defaultValue: 'Cobertura' })}</span>
                      <span
                        className={`font-bold ${
                          (category.coverage || 0) < 7 ? 'text-red-600 dark:text-red-400' : 'text-green-600 dark:text-green-400'
                        }`}
                      >
                        {category.coverage !== null ? `${category.coverage} días` : '-'}
                      </span>
                    </div>
                  </div>
                </GlassCard>
              ))
            ) : (
              <GlassCard className="col-span-full p-8 text-center">
                <Package className="w-10 h-10 mx-auto mb-2 text-muted-foreground opacity-50" />
                <p className="text-muted-foreground mb-4">
                  {t('playtelecom:stock.noCategories', { defaultValue: 'No hay categorías de stock configuradas' })}
                </p>
                <Button onClick={() => setShowCategoryManagement(true)}>
                  <Plus className="w-4 h-4 mr-2" />
                  {t('playtelecom:stock.createFirstCategory', { defaultValue: 'Crear Primera Categoría' })}
                </Button>
              </GlassCard>
            )}
          </div>

          {categoryData !== undefined && <AvisoDeCarga query={categoriesQuery} hayDatos />}

          {/* Summary Bar: sin leer las métricas no hay «0 disponibles». */}
          <AvisoDeCarga query={metricsQuery} hayDatos={metricsData !== undefined} />
          {metricsData === undefined && !falloDeCarga(metricsQuery) && <Skeleton className="h-20 rounded-xl" />}
          {metricsData !== undefined && (
          <GlassCard className="p-4">
            <div className="flex flex-wrap items-center gap-6">
              <div className="flex items-center gap-2">
                <div className="p-2 rounded-xl bg-linear-to-br from-green-500/20 to-green-500/5">
                  <CheckCircle2 className="w-4 h-4 text-green-600 dark:text-green-400" />
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">
                    {t('playtelecom:stock.totalAvailable', { defaultValue: 'Total Disponible' })}
                  </p>
                  <p className="text-lg font-semibold">{totals.available}</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <div className="p-2 rounded-xl bg-linear-to-br from-blue-500/20 to-blue-500/5">
                  <Package className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">{t('playtelecom:stock.soldToday', { defaultValue: 'Vendido Hoy' })}</p>
                  <p className="text-lg font-semibold">{totals.sold}</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <div className="p-2 rounded-xl bg-linear-to-br from-purple-500/20 to-purple-500/5">
                  <Box className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">
                    {t('playtelecom:stock.totalInventory', { defaultValue: 'Inventario Total' })}
                  </p>
                  <p className="text-lg font-semibold">{totals.total}</p>
                </div>
              </div>
            </div>
          </GlassCard>
          )}

          {/* Stock vs Sales Chart & Low Stock Alerts */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <StockVsSalesChart />
            <LowStockAlerts onRequestStock={handleRequestStock} />
          </div>

          {/* ─── Movimientos Recientes ─── */}
          <GlassCard className="p-6">
            {/* Header + Export */}
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 mb-4">
              <div>
                <h3 className="text-lg font-semibold">Movimientos Recientes</h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Mostrando del{' '}
                  {selectedRange.from.toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric', timeZone: venueTimezone })}{' '}
                  al {selectedRange.to.toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric', timeZone: venueTimezone })}
                </p>
              </div>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="sm" disabled={movementsData === undefined}>
                    <Download className="w-4 h-4 mr-2" />
                    {t('playtelecom:stock.export', { defaultValue: 'Exportar' })}
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onClick={handleExportCSV}>
                    <FileText className="w-4 h-4 mr-2" />
                    CSV
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={handleExportExcel}>
                    <FileSpreadsheet className="w-4 h-4 mr-2" />
                    Excel (.xls)
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>

            {/* Filters */}
            <div className="flex flex-col sm:flex-row gap-3 mb-4">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <Input
                  value={movementSearch}
                  onChange={e => setMovementSearch(e.target.value)}
                  placeholder={t('playtelecom:stock.searchPlaceholder', { defaultValue: 'Buscar por SIM ID, categoría, usuario...' })}
                  className="pl-9 h-9"
                />
              </div>
              <Select value={movementTypeFilter} onValueChange={setMovementTypeFilter}>
                <SelectTrigger className="w-full sm:w-[160px] h-9">
                  <SelectValue placeholder={t('playtelecom:stock.filterType', { defaultValue: 'Tipo' })} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t('playtelecom:stock.allTypes', { defaultValue: 'Todos los tipos' })}</SelectItem>
                  <SelectItem value="REGISTERED">Registro SIM</SelectItem>
                  <SelectItem value="SOLD">Vendido</SelectItem>
                  <SelectItem value="RETURNED">Devuelto</SelectItem>
                  <SelectItem value="DAMAGED">Dañado</SelectItem>
                  <SelectItem value="BULK_UPLOAD">Carga masiva</SelectItem>
                </SelectContent>
              </Select>
              {uniqueCategories.length > 1 && (
                <Select value={movementCategoryFilter} onValueChange={setMovementCategoryFilter}>
                  <SelectTrigger className="w-full sm:w-[180px] h-9">
                    <SelectValue placeholder={t('playtelecom:stock.filterCategory', { defaultValue: 'Categoría' })} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{t('playtelecom:stock.allCategories', { defaultValue: 'Todas las categorías' })}</SelectItem>
                    {uniqueCategories.map(cat => (
                      <SelectItem key={cat} value={cat}>
                        {cat}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
              <Select
                value={responsibleStaffId ?? 'all'}
                onValueChange={value => {
                  const next = new URLSearchParams(searchParams)
                  if (value === 'all') next.delete('responsibleStaffId')
                  else next.set('responsibleStaffId', value)
                  setSearchParams(next)
                }}
              >
                <SelectTrigger aria-label="Responsable" className="w-full sm:w-[220px] h-9">
                  <SelectValue placeholder="Responsable" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Todos</SelectItem>
                  <SelectItem value="__admin_held__">En almacén (ADMIN){responsibles ? ` · ${responsibles.adminHeld.simsCount}` : ''}</SelectItem>
                  {responsibles?.supervisors.map(supervisor => (
                    <SelectItem key={supervisor.staffId} value={supervisor.staffId}>
                      {supervisor.firstName} {supervisor.lastName} · {supervisor.ownSimsCount} (+ {supervisor.teamSimsCount} de su equipo)
                    </SelectItem>
                  ))}
                  {responsibles?.promoters.map(promoter => (
                    <SelectItem key={promoter.staffId} value={promoter.staffId}>
                      {promoter.firstName} {promoter.lastName} · {promoter.simsCount}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <AvisoDeCarga query={movementsQuery} hayDatos={movementsData !== undefined} />

            {/* Results count */}
            {movementsData !== undefined && (movementSearch || movementTypeFilter !== 'all' || movementCategoryFilter !== 'all' || responsibleStaffId) && (
              <p className="text-xs text-muted-foreground mb-3">
                {filteredMovements.length} {filteredMovements.length === 1 ? 'resultado' : 'resultados'}
              </p>
            )}

            {/* Table — desktop */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-border/50">
                    <th className="text-left py-3 px-2 text-xs font-medium text-muted-foreground uppercase tracking-wider">SIM ID</th>
                    <th className="text-left py-3 px-2 text-xs font-medium text-muted-foreground uppercase tracking-wider">
                      {t('playtelecom:stock.category', { defaultValue: 'Categoría' })}
                    </th>
                    <th className="text-left py-3 px-2 text-xs font-medium text-muted-foreground uppercase tracking-wider">
                      {t('playtelecom:stock.type', { defaultValue: 'Tipo' })}
                    </th>
                    <th className="text-left py-3 px-2 text-xs font-medium text-muted-foreground uppercase tracking-wider">
                      {t('playtelecom:stock.timestamp', { defaultValue: 'Fecha' })}
                    </th>
                    <th className="text-left py-3 px-2 text-xs font-medium text-muted-foreground uppercase tracking-wider">
                      {t('playtelecom:stock.user', { defaultValue: 'Usuario' })}
                    </th>
                    <th className="text-left py-3 px-2 text-xs font-medium text-muted-foreground uppercase tracking-wider">Responsable</th>
                    <th className="text-left py-3 px-2 text-xs font-medium text-muted-foreground uppercase tracking-wider">
                      Registrado desde
                    </th>
                    <th className="text-left py-3 px-2 text-xs font-medium text-muted-foreground uppercase tracking-wider">Vendido por</th>
                    <th className="text-left py-3 px-2 text-xs font-medium text-muted-foreground uppercase tracking-wider">Vendido en</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredMovements.length > 0 ? (
                    filteredMovements.map(movement => {
                      const typeConfig = MOVEMENT_TYPE_CONFIG[movement.type] || FALLBACK_TYPE_CONFIG
                      return (
                        <tr
                          key={movement.id}
                          className={`border-b border-border/30 hover:bg-muted/30 transition-colors ${movement.type === 'BULK_UPLOAD' ? 'cursor-pointer' : ''}`}
                          onClick={movement.type === 'BULK_UPLOAD' ? () => setBulkDetailMovement(movement) : undefined}
                        >
                          <td className="py-3 px-2">
                            {movement.type === 'BULK_UPLOAD' ? (
                              <span className="text-xs font-medium text-purple-600 dark:text-purple-400">
                                {movement.itemCount ?? movement.serialNumber} items
                              </span>
                            ) : (
                              <code className="text-xs bg-muted/50 px-2 py-1 rounded font-mono">{movement.serialNumber}</code>
                            )}
                          </td>
                          <td className="py-3 px-2 text-sm">{movement.categoryName}</td>
                          <td className="py-3 px-2">
                            <Badge variant="outline" className={`text-xs ${typeConfig.className}`}>
                              {typeConfig.label}
                            </Badge>
                          </td>
                          <td className="py-3 px-2 text-sm text-muted-foreground whitespace-nowrap">{formatDate(movement.timestamp)}</td>
                          <td className="py-3 px-2 text-sm">{movement.userName || <span className="text-muted-foreground">-</span>}</td>
                          <td className="py-3 px-2 text-sm">
                            <ResponsibleCell value={movement.responsible} />
                          </td>
                          <td className="py-3 px-2 text-sm">
                            {movement.registeredFromVenueName || <span className="text-muted-foreground">-</span>}
                          </td>
                          <td className="py-3 px-2 text-sm">{movement.soldByName || <span className="text-muted-foreground">-</span>}</td>
                          <td className="py-3 px-2 text-sm">
                            {movement.soldAtVenueName || <span className="text-muted-foreground">-</span>}
                          </td>
                        </tr>
                      )
                    })
                  ) : movementsData === undefined ? (
                    !falloDeCarga(movementsQuery) && (
                      <tr>
                        <td colSpan={9} className="py-4">
                          <Skeleton className="h-32 w-full rounded-xl" />
                        </td>
                      </tr>
                    )
                  ) : (
                    <tr>
                      <td colSpan={9} className="py-8 text-center text-muted-foreground">
                        {movementSearch || movementTypeFilter !== 'all' || movementCategoryFilter !== 'all' || responsibleStaffId
                          ? t('playtelecom:stock.noResults', { defaultValue: 'No se encontraron movimientos con esos filtros' })
                          : t('playtelecom:stock.noMovements', { defaultValue: 'No hay movimientos recientes' })}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Mobile card list */}
            <div className="md:hidden space-y-2">
              {filteredMovements.length > 0 ? (
                filteredMovements.map(movement => {
                  const typeConfig = MOVEMENT_TYPE_CONFIG[movement.type] || FALLBACK_TYPE_CONFIG
                  return (
                    <div
                      key={movement.id}
                      className={`rounded-lg border border-border/50 p-3 space-y-2 ${movement.type === 'BULK_UPLOAD' ? 'cursor-pointer active:bg-muted/50' : ''}`}
                      onClick={movement.type === 'BULK_UPLOAD' ? () => setBulkDetailMovement(movement) : undefined}
                    >
                      <div className="flex items-center justify-between gap-2">
                        {movement.type === 'BULK_UPLOAD' ? (
                          <span className="text-xs font-medium text-purple-600 dark:text-purple-400">
                            {movement.itemCount ?? movement.serialNumber} items
                          </span>
                        ) : (
                          <code className="text-xs bg-muted/50 px-2 py-1 rounded font-mono truncate">{movement.serialNumber}</code>
                        )}
                        <Badge variant="outline" className={`text-xs shrink-0 ${typeConfig.className}`}>
                          {typeConfig.label}
                        </Badge>
                      </div>
                      <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
                        <span className="text-muted-foreground">Categoría</span>
                        <span className="truncate">{movement.categoryName}</span>
                        <span className="text-muted-foreground">Fecha</span>
                        <span>{formatDate(movement.timestamp)}</span>
                        <span className="text-muted-foreground">Usuario</span>
                        <span>{movement.userName || '-'}</span>
                        <span className="text-muted-foreground">Responsable</span>
                        <span className="truncate">
                          <ResponsibleCell value={movement.responsible} />
                        </span>
                        {movement.registeredFromVenueName && (
                          <>
                            <span className="text-muted-foreground">Registrado desde</span>
                            <span className="truncate">{movement.registeredFromVenueName}</span>
                          </>
                        )}
                        {movement.soldByName && (
                          <>
                            <span className="text-muted-foreground">Vendido por</span>
                            <span className="truncate">{movement.soldByName}</span>
                          </>
                        )}
                        {movement.soldAtVenueName && (
                          <>
                            <span className="text-muted-foreground">Vendido en</span>
                            <span className="truncate">{movement.soldAtVenueName}</span>
                          </>
                        )}
                      </div>
                    </div>
                  )
                })
              ) : movementsData === undefined ? (
                !falloDeCarga(movementsQuery) && <Skeleton className="h-32 w-full rounded-xl" />
              ) : (
                <p className="py-8 text-center text-sm text-muted-foreground">
                  {movementSearch || movementTypeFilter !== 'all' || movementCategoryFilter !== 'all' || responsibleStaffId
                    ? t('playtelecom:stock.noResults', { defaultValue: 'No se encontraron movimientos con esos filtros' })
                    : t('playtelecom:stock.noMovements', { defaultValue: 'No hay movimientos recientes' })}
                </p>
              )}
            </div>
            {hasMoreMovements && (
              <div className="mt-4 flex justify-center">
                <Button variant="outline" size="sm" disabled={isFetchingMoreMovements} onClick={() => void fetchMoreMovements()}>
                  {isFetchingMoreMovements ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                  Cargar más movimientos
                </Button>
              </div>
            )}
          </GlassCard>
        </TabsContent>

        {/* Custodia de SIMs — panel del Supervisor (o filtrado a su inventario) */}
        <TabsContent value="custodia" className="mt-4">
          {orgIdFromVenue && venueId ? (
            <Suspense fallback={<Skeleton className="h-96 w-full rounded-xl" />}>
              <VenueSimCustodyPanel orgId={orgIdFromVenue} venueId={venueId} dateRange={selectedRange} timeZone={venueTimezone} />
            </Suspense>
          ) : (
            <div className="text-sm text-muted-foreground py-8 text-center">No se pudo determinar la organización del venue activo.</div>
          )}
        </TabsContent>
      </Tabs>

      {/* Dialogs */}
      <CategoryManagement open={showCategoryManagement} onOpenChange={setShowCategoryManagement} />
      <BulkUploadDialog open={showBulkUpload} onOpenChange={setShowBulkUpload} />

      {/* Bulk upload detail dialog */}
      <Dialog open={!!bulkDetailMovement} onOpenChange={() => setBulkDetailMovement(null)}>
        <DialogContent className="max-w-md max-h-[80vh]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Badge variant="outline" className="bg-purple-500/10 text-purple-600 border-purple-500/20">
                Carga masiva
              </Badge>
              {bulkDetailMovement?.itemCount} items
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-muted-foreground">
              <span>Categoría</span>
              <span className="text-foreground">{bulkDetailMovement?.categoryName}</span>
              <span>Fecha</span>
              <span className="text-foreground">{bulkDetailMovement && formatDate(bulkDetailMovement.timestamp)}</span>
              <span>Usuario</span>
              <span className="text-foreground">{bulkDetailMovement?.userName || '-'}</span>
              {bulkDetailMovement?.registeredFromVenueName && (
                <>
                  <span>Registrado desde</span>
                  <span className="text-foreground">{bulkDetailMovement.registeredFromVenueName}</span>
                </>
              )}
            </div>
            <div className="border-t border-border pt-3">
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2">Números de serie</p>
              <div className="max-h-[40vh] overflow-y-auto space-y-1">
                {bulkDetailMovement?.serialNumbers?.map((sn, i) => (
                  <div key={sn} className="flex items-center gap-2 py-1 px-2 rounded hover:bg-muted/50">
                    <span className="text-xs text-muted-foreground w-6 text-right">{i + 1}</span>
                    <code className="text-xs bg-muted/50 px-2 py-0.5 rounded font-mono">{sn}</code>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}

export default StockControl
