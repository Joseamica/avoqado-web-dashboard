import DataTable from '@/components/data-table'
import { FeatureGate } from '@/components/billing/FeatureGate'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useTierFeatureAccess } from '@/hooks/use-tier-feature-access'
import { useUnitTranslation } from '@/hooks/use-unit-translation'
import { inventoryHistoryApi, GlobalInventoryMovement } from '@/services/inventory.service'
import { useQuery } from '@tanstack/react-query'
import { ColumnDef, PaginationState } from '@tanstack/react-table'
import { useDebounce } from '@/hooks/useDebounce'
import { format } from 'date-fns'
import { enUS, es } from 'date-fns/locale'
import { ArrowDown, ArrowUp, Minus, Search, X, Info, HelpCircle, Download } from 'lucide-react'
import { useHistoryReviewTour } from '@/hooks/useHistoryReviewTour'
import { TourDiscoveryBanner } from '@/components/onboarding/TourDiscoveryBanner'
import { useEffect, useMemo, useState } from 'react'
import type { TFunction } from 'i18next'
import { useTranslation } from 'react-i18next'
import { FilterPill } from '@/components/filters/FilterPill'
import { CheckboxFilterContent } from '@/components/filters/CheckboxFilterContent'
import { ColumnCustomizer } from '@/components/filters/ColumnCustomizer'
import { AmountFilterContent, DateFilterContent, type AmountFilter, type DateFilter } from '@/components/filters'
import { aCentavos, Currency } from '@/utils/currency'
import { aMilesimas } from '@/lib/existencia'
import { entroEnCero, isFolioWaste, wasteCostDisplay, wasteUnrecordedOf } from './historyWaste'
import { wasteReasonLabelKey } from '@/lib/inventoryWaste'
import { ExportDialog, type ExportColumnOption } from '@/components/export-dialog'
import { filtrosQueNoLleganAlArchivo, rangoInicialDelExporte } from './historyExport'
import { isCostCorrection, isShortfallCorrection, translateReason } from './movementReason'

/** Valor del filtro para un movimiento sin proveedor: no cambia con el idioma. */
const NO_SUPPLIER = '__none__'

const movementTypeLabel = (t: TFunction, type: string): string => t(`history.types.${type}`, { defaultValue: type })

export default function InventoryHistory() {
  return (
    <FeatureGate feature="INVENTORY_TRACKING">
      <Historial />
    </FeatureGate>
  )
}

function Historial() {
  const { t, i18n } = useTranslation('inventory')
  const dateLocale = i18n.language.startsWith('es') ? es : enUS
  const { venueId, venue } = useCurrentVenue()
  const { hasAccess } = useTierFeatureAccess('INVENTORY_TRACKING')
  const { formatUnitWithQuantity: _formatUnitWithQuantity } = useUnitTranslation()
  const { start: startHistoryTour } = useHistoryReviewTour()

  // Detail dialog state
  const [selectedMovement, setSelectedMovement] = useState<GlobalInventoryMovement | null>(null)
  const [detailDialogOpen, setDetailDialogOpen] = useState(false)

  // Filters State - Multi-select arrays (ordered by column position)
  const [searchQuery, setSearchQuery] = useState('')
  const [isSearchOpen, setIsSearchOpen] = useState(false)
  const [dateFilter, setDateFilter] = useState<DateFilter | null>(null)
  const [skuFilter, setSkuFilter] = useState<string[]>([])
  const [providerFilter, setProviderFilter] = useState<string[]>([])
  const [totalCostFilter, setTotalCostFilter] = useState<AmountFilter | null>(null)
  const [typeFilter, setTypeFilter] = useState<string[]>([])

  // Exportar: el archivo se arma en el SERVIDOR (carril en segundo plano), con búsqueda, un tipo y fechas.
  const [exportOpen, setExportOpen] = useState(false)

  // Column visibility state
  const [visibleColumns, setVisibleColumns] = useState<string[]>(['createdAt', 'name', 'sku', 'provider', 'totalCost', 'adjustment'])

  // Paginación REAL contra el servidor. Antes se pedía una sola página sin
  // parámetros → el backend devolvía sus 50 más recientes y la pantalla no
  // tenía forma de llegar al resto: un conteo hecho hace unas horas
  // simplemente no aparecía, y los filtros —que corren en el navegador—
  // filtraban sobre esos 50, así que tampoco lo encontraban.
  const [pagination, setPagination] = useState<PaginationState>({ pageIndex: 0, pageSize: 50 })

  // La búsqueda viaja al SERVIDOR (por eso encuentra en todo el historial, no
  // sólo en la página cargada). 300ms de debounce, como el resto del dashboard.
  const debouncedSearch = useDebounce(searchQuery, 300)

  // El backend acepta UN tipo. Con varios seleccionados el filtrado sigue
  // siendo en cliente sobre la página visible (limitación conocida).
  const serverTypeFilter = typeFilter.length === 1 ? typeFilter[0] : undefined

  // Volver a la primera página cuando cambia un filtro: si no, se queda en la
  // página 7 de un resultado que ahora tiene 2.
  useEffect(() => {
    setPagination(prev => (prev.pageIndex === 0 ? prev : { ...prev, pageIndex: 0 }))
  }, [debouncedSearch, serverTypeFilter, dateFilter])

  // Fetch History Query
  const listQuery = useQuery({
    queryKey: ['inventory-history', venueId, pagination.pageIndex, pagination.pageSize, debouncedSearch, serverTypeFilter],
    queryFn: async () => {
      const response = await inventoryHistoryApi.getGlobalMovements(venueId!, {
        page: pagination.pageIndex + 1,
        limit: pagination.pageSize,
        search: debouncedSearch || undefined,
        type: serverTypeFilter,
      })
      return response.data
    },
    enabled: !!venueId && hasAccess,
  })
  const { data, isLoading } = listQuery

  const movements = useMemo(() => (data as any)?.data || [], [data])
  /** Total REAL del servidor (antes venía el literal 1000). */
  const totalMovements = (data as any)?.meta?.total ?? movements.length

  // Extract unique filter options from data (ordered by column position)
  const typeOptions = useMemo(() => {
    const uniqueTypes = [...new Set(movements.map((m: GlobalInventoryMovement) => m.type))]
    return uniqueTypes.map(type => ({
      value: type as string,
      label: movementTypeLabel(t, type as string),
    }))
  }, [movements, t])

  const skuOptions = useMemo(() => {
    const uniqueSkus = [...new Set(movements.map((m: any) => m.sku).filter(Boolean))]
    return uniqueSkus.map(sku => ({
      value: sku as string,
      label: sku as string,
    }))
  }, [movements])

  const providerOptions = useMemo(() => {
    const uniqueProviders = [...new Set(movements.map((m: any) => m.supplierName || NO_SUPPLIER))]
    return uniqueProviders.map(provider => ({
      value: provider as string,
      label: provider === NO_SUPPLIER ? t('history.noSupplier') : (provider as string),
    }))
  }, [movements, t])

  // Apply filters to data
  const filteredData = useMemo(() => {
    return movements.filter((movement: any) => {
      // Date filter (first - most common)
      if (dateFilter) {
        const movementDate = new Date(movement.createdAt)
        const now = new Date()

        switch (dateFilter.operator) {
          case 'last': {
            const value = typeof dateFilter.value === 'number' ? dateFilter.value : parseInt(dateFilter.value as string) || 0
            const cutoffDate = new Date()
            switch (dateFilter.unit) {
              case 'hours':
                cutoffDate.setHours(now.getHours() - value)
                break
              case 'days':
                cutoffDate.setDate(now.getDate() - value)
                break
              case 'weeks':
                cutoffDate.setDate(now.getDate() - value * 7)
                break
              case 'months':
                cutoffDate.setMonth(now.getMonth() - value)
                break
            }
            if (movementDate < cutoffDate) return false
            break
          }
          case 'before': {
            const targetDate = new Date(dateFilter.value as string)
            if (movementDate >= targetDate) return false
            break
          }
          case 'after': {
            const targetDate = new Date(dateFilter.value as string)
            if (movementDate <= targetDate) return false
            break
          }
          case 'between': {
            const startDate = new Date(dateFilter.value as string)
            const endDate = new Date(dateFilter.value2 as string)
            endDate.setHours(23, 59, 59, 999)
            if (movementDate < startDate || movementDate > endDate) return false
            break
          }
          case 'on': {
            const targetDate = new Date(dateFilter.value as string)
            if (
              movementDate.getFullYear() !== targetDate.getFullYear() ||
              movementDate.getMonth() !== targetDate.getMonth() ||
              movementDate.getDate() !== targetDate.getDate()
            ) {
              return false
            }
            break
          }
        }
      }

      // SKU filter
      if (skuFilter.length > 0) {
        const sku = movement.sku || ''
        if (!skuFilter.includes(sku)) {
          return false
        }
      }

      // Provider filter
      if (providerFilter.length > 0) {
        const supplier = movement.supplierName || NO_SUPPLIER
        if (!providerFilter.includes(supplier)) {
          return false
        }
      }

      // Filtro «Costo total»: compras/recepciones/conteos como siempre. Una MERMA con folio compara la
      // magnitud de su costo real (del lote); sin costo conocido no entra: no se le inventa uno.
      if (totalCostFilter) {
        let totalCost: number
        const wasteCost = wasteCostDisplay(movement)
        if (wasteCost) {
          if (wasteCost.kind !== 'amount') return false
          totalCost = Math.abs(wasteCost.amount)
        } else if (isCostCorrection(movement)) {
          totalCost = Math.abs(movement.totalCost ?? 0)
        } else {
          const movementType = (movement.type || '').toUpperCase()
          const showCostTypes = ['PURCHASE', 'RECEIVED', 'COUNT']
          if (!showCostTypes.includes(movementType)) {
            return false // Exclude movements that don't show cost
          }
          const unitCost = movement.unitCost ?? movement.cost ?? 0
          if (!unitCost && !entroEnCero(movement)) {
            return false
          }
          const qty = movement.quantity ? Math.abs(movement.quantity) : Math.abs(movement.newStock - movement.previousStock)
          totalCost = movement.totalCost || qty * unitCost || 0
        }
        // A centavos, como se lee: 0.300 kg a $25.01 dice «$7.50» y se encuentra con 7.50 (hz:5b427945:D3).
        totalCost = aCentavos(totalCost)
        switch (totalCostFilter.operator) {
          case 'gt':
            if (totalCost <= (totalCostFilter.value || 0)) return false
            break
          case 'lt':
            if (totalCost >= (totalCostFilter.value || 0)) return false
            break
          case 'eq':
            if (totalCost !== (totalCostFilter.value || 0)) return false
            break
          case 'between':
            if (totalCost < (totalCostFilter.value || 0) || totalCost > (totalCostFilter.value2 || 0)) return false
            break
        }
      }

      // Type filter
      if (typeFilter.length > 0 && !typeFilter.includes(movement.type)) {
        return false
      }

      // La BÚSQUEDA ya la resolvió el servidor sobre TODO el historial.
      // Filtrarla otra vez aquí sólo podía quitar resultados buenos: leía
      // `movement.productName` / `movement.rawMaterialName`, campos que el
      // backend NUNCA envió (manda `itemName`), así que buscar por nombre
      // devolvía vacío salvo que el texto coincidiera con el SKU.

      return true
    })
  }, [movements, dateFilter, skuFilter, providerFilter, totalCostFilter, typeFilter])

  // Reset filters
  const resetFilters = () => {
    setDateFilter(null)
    setSkuFilter([])
    setProviderFilter([])
    setTotalCostFilter(null)
    setTypeFilter([])
    setSearchQuery('')
    setIsSearchOpen(false)
  }

  const activeFiltersCount = [
    dateFilter !== null,
    skuFilter.length > 0,
    providerFilter.length > 0,
    totalCostFilter !== null,
    typeFilter.length > 0,
    searchQuery !== '',
  ].filter(Boolean).length

  // Helper to get display label for active filters
  const getFilterDisplayLabel = (values: string[], options: { value: string; label: string }[]) => {
    if (values.length === 0) return null
    if (values.length === 1) {
      const option = options.find(o => o.value === values[0])
      return option?.label || values[0]
    }
    return t('history.selected', { count: values.length })
  }

  // Helper functions for filter labels
  const getAmountFilterLabel = (filter: AmountFilter | null) => {
    if (!filter) return null
    const value = Currency(filter.value || 0)
    switch (filter.operator) {
      case 'gt':
        return `> ${value}`
      case 'lt':
        return `< ${value}`
      case 'eq':
        return `= ${value}`
      case 'between':
        return `${value} - ${Currency(filter.value2 || 0)}`
      default:
        return value
    }
  }

  const getDateFilterLabel = (filter: DateFilter | null) => {
    if (!filter) return null
    switch (filter.operator) {
      case 'last': {
        return t('history.dateFilter.last', { value: filter.value, unit: t(`history.dateFilter.units.${filter.unit || 'days'}`) })
      }
      case 'before':
        return t('history.dateFilter.before', { value: filter.value })
      case 'after':
        return t('history.dateFilter.after', { value: filter.value })
      case 'between':
        return `${filter.value} - ${filter.value2}`
      case 'on':
        return t('history.dateFilter.on', { value: filter.value })
      default:
        return null
    }
  }

  // Table Columns
  const columns = useMemo<ColumnDef<GlobalInventoryMovement, unknown>[]>(
    () => [
      {
        id: 'createdAt',
        accessorKey: 'createdAt',
        header: t('history.date', { defaultValue: 'Fecha' }),
        cell: ({ row }) => <span className="font-semibold">{format(new Date(row.original.createdAt), 'dd/MM/yy, HH:mm')}</span>,
      },
      {
        id: 'name',
        accessorKey: 'name',
        header: t('history.name', { defaultValue: 'Nombre' }),
        cell: ({ row }) => (
          <div>
            <p className="font-medium text-foreground">{row.original.itemName || t('history.noName')}</p>
          </div>
        ),
      },
      {
        id: 'sku',
        accessorKey: 'sku',
        header: t('history.sku', { defaultValue: 'SKU' }),
        cell: ({ row }) => <span className="text-muted-foreground">{row.original.sku || '-'}</span>,
      },
      {
        id: 'provider',
        accessorKey: 'provider',
        header: t('history.provider', { defaultValue: 'Proveedor' }),
        cell: ({ row }) => <span className="text-muted-foreground">{(row.original as any).supplierName || '-'}</span>,
      },
      {
        id: 'totalCost',
        accessorKey: 'totalCost',
        header: t('history.totalCost', { defaultValue: 'Costo total' }),
        cell: ({ row }) => {
          const movement = row.original as any
          // Merma con folio: costo real del lote o «Sin valorar» (nunca el costo actual inventado).
          const wasteCost = wasteCostDisplay(movement)
          if (wasteCost) {
            if (wasteCost.kind === 'unvalued') {
              return <span className="text-muted-foreground">{t('history.waste.unvalued')}</span>
            }
            const salidaMerma = wasteCost.amount < 0
            return (
              <span className={salidaMerma ? 'font-medium text-destructive' : 'font-medium'}>
                {salidaMerma ? `−${Currency(Math.abs(wasteCost.amount))}` : Currency(wasteCost.amount)}
              </span>
            )
          }
          const movementType = (movement.type || '').toUpperCase()

          // Only show cost for:
          // - PURCHASE/RECEIVED: acquisition cost
          // - COUNT: value impact of recount adjustment
          const showCostTypes = ['PURCHASE', 'RECEIVED', 'COUNT']
          if (!showCostTypes.includes(movementType) && !isCostCorrection(movement)) {
            return <span className="text-muted-foreground">-</span>
          }

          // Una corrección de costo trae su diferencia en pesos y no tiene precio por unidad.
          const unitCost = movement.unitCost ?? movement.cost ?? 0
          if (!unitCost && !isCostCorrection(movement) && !entroEnCero(movement)) {
            return <span className="text-muted-foreground">-</span>
          }

          // El costo del backend ya viene CON SIGNO (negativo = salió valor del
          // inventario). Antes se tomaba en valor absoluto y además se ocultaba
          // todo lo que no fuera positivo: una merma de $200 se veía igual que
          // una compra de $200, o directamente como "-".
          const fallback = (movement.newStock - movement.previousStock) * unitCost
          const totalCost = typeof movement.totalCost === 'number' ? movement.totalCost : fallback
          if (!totalCost && !entroEnCero(movement)) {
            return <span className="text-muted-foreground">-</span>
          }

          const salida = totalCost < 0
          return (
            <span className={salida ? 'font-medium whitespace-nowrap text-destructive' : 'font-medium whitespace-nowrap'}>
              {salida ? `−${Currency(Math.abs(totalCost))}` : Currency(totalCost)}
            </span>
          )
        },
      },
      {
        id: 'adjustment',
        accessorKey: 'adjustment',
        header: t('history.adjustment', { defaultValue: 'Ajuste' }),
        cell: ({ row }) => {
          const type = row.original.type
          const rawQty = Math.abs(row.original.previousStock - row.original.newStock)
          const qty = aMilesimas(rawQty)

          // Determine arrow direction based on type and stock change
          let isPositive: boolean
          if (type === 'PURCHASE') {
            // Purchases always add to stock
            isPositive = true
          } else if (type === 'LOSS' || type === 'USAGE' || type === 'SPOILAGE') {
            // Losses, usage and waste always reduce stock
            isPositive = false
          } else {
            // For COUNT and ADJUSTMENT, check actual stock change
            isPositive = row.original.newStock > row.original.previousStock
          }

          // Una merma con folio se nombra por su CÓDIGO (el texto del kardex viene en español del servidor).
          const wasteLabelKey = isFolioWaste(row.original) ? wasteReasonLabelKey(row.original.wasteReasonCode) : null
          // Priority: Use specific reason from backend, fallback to type-based label
          let reasonLabel = row.original.reason
          if (wasteLabelKey) {
            reasonLabel = t(wasteLabelKey).toLowerCase()
          } else if (!reasonLabel) {
            // Only apply generic labels if no specific reason was provided
            reasonLabel = movementTypeLabel(t, type).toLowerCase()
          } else {
            reasonLabel = translateReason(t, reasonLabel, qty)
          }
          const unrecorded = wasteUnrecordedOf(row.original)

          return (
            <div className="flex items-center gap-2">
              {/* Un renglón que no movió el disponible (p. ej. piezas que regresan a un lote retenido) no sube ni baja. */}
              {qty === 0 ? (
                <Minus className="h-4 w-4 text-muted-foreground" />
              ) : isPositive ? (
                <ArrowUp className="h-4 w-4 text-foreground" />
              ) : (
                <ArrowDown className="h-4 w-4 text-foreground" />
              )}
              <span className="text-muted-foreground">
                {isCostCorrection(row.original) ? reasonLabel : `${qty} ${reasonLabel}`}
              </span>
              {unrecorded !== null && (
                <span className="text-xs text-muted-foreground">{t('history.waste.unrecorded', { quantity: aMilesimas(unrecorded) })}</span>
              )}
            </div>
          )
        },
      },
    ],
    [t],
  )

  // Column options for customizer
  const columnOptions = useMemo(
    () => [
      { id: 'createdAt', label: t('history.date', { defaultValue: 'Fecha' }), visible: visibleColumns.includes('createdAt') },
      { id: 'name', label: t('history.name', { defaultValue: 'Nombre' }), visible: visibleColumns.includes('name') },
      { id: 'sku', label: t('history.sku', { defaultValue: 'SKU' }), visible: visibleColumns.includes('sku') },
      { id: 'provider', label: t('history.provider', { defaultValue: 'Proveedor' }), visible: visibleColumns.includes('provider') },
      { id: 'totalCost', label: t('history.totalCost', { defaultValue: 'Costo total' }), visible: visibleColumns.includes('totalCost') },
      { id: 'adjustment', label: t('history.adjustment', { defaultValue: 'Ajuste' }), visible: visibleColumns.includes('adjustment') },
    ],
    [t, visibleColumns],
  )

  // ── Exportar ────────────────────────────────────────────────────────────
  // Columnas del archivo: los ids los resuelve el SERVIDOR (exportador `historial-inventario`).
  const exportColumns = useMemo<ExportColumnOption[]>(
    () => [
      { id: 'createdAt', label: t('history.date', { defaultValue: 'Fecha' }), required: true },
      { id: 'itemName', label: t('history.name', { defaultValue: 'Nombre' }), required: true },
      { id: 'category', label: t('history.export.columns.category', { defaultValue: 'Producto o insumo' }) },
      { id: 'sku', label: t('history.sku', { defaultValue: 'SKU' }) },
      { id: 'type', label: t('history.type', { defaultValue: 'Tipo' }) },
      { id: 'quantity', label: t('history.adjustment', { defaultValue: 'Ajuste' }) },
      { id: 'unit', label: t('history.export.columns.unit', { defaultValue: 'Unidad' }) },
      { id: 'previousStock', label: t('history.export.columns.previousStock', { defaultValue: 'Existencia anterior' }) },
      { id: 'newStock', label: t('history.export.columns.newStock', { defaultValue: 'Existencia nueva' }) },
      { id: 'cost', label: t('history.export.columns.unitCost', { defaultValue: 'Costo unitario' }) },
      { id: 'totalCost', label: t('history.totalCost', { defaultValue: 'Costo total' }) },
      { id: 'supplierName', label: t('history.provider', { defaultValue: 'Proveedor' }) },
      { id: 'reason', label: t('history.export.columns.reason', { defaultValue: 'Motivo' }) },
      { id: 'reference', label: t('history.export.columns.reference', { defaultValue: 'Referencia' }) },
      { id: 'staffName', label: t('history.export.columns.staff', { defaultValue: 'Responsable' }) },
      {
        id: 'wasteReportId',
        label: t('history.export.columns.wasteReport', { defaultValue: 'Folio de merma' }),
        defaultSelected: false,
      },
      {
        id: 'wasteReasonCode',
        label: t('history.export.columns.wasteReason', { defaultValue: 'Código de motivo' }),
        defaultSelected: false,
      },
      {
        id: 'wasteUnrecorded',
        label: t('history.export.columns.wasteUnrecorded', { defaultValue: 'Sin existencia' }),
        defaultSelected: false,
      },
      { id: 'movementId', label: 'ID', defaultSelected: false },
    ],
    [t],
  )

  // Lo que el servidor sabe filtrar: la búsqueda y UN tipo (las fechas las pone el diálogo).
  const exportBaseParams = useMemo(
    () => ({
      ...(debouncedSearch ? { search: debouncedSearch } : {}),
      ...(serverTypeFilter ? { type: serverTypeFilter } : {}),
    }),
    [debouncedSearch, serverTypeFilter],
  )

  // Rango con el que abre el diálogo: el filtro de fecha de la página, o los últimos 30 días. El diálogo se monta
  // al abrirlo, así que toma el filtro (y la hora) de ese momento; un exporte que ya se arma lo retoma solo.
  const exportRange = exportOpen ? rangoInicialDelExporte(dateFilter) : null

  const exportFilterSummary = useMemo(() => {
    const resumen: Array<{ label: string; value: string }> = []
    if (debouncedSearch) {
      resumen.push({ label: t('history.export.filters.search', { defaultValue: 'Búsqueda' }), value: debouncedSearch })
    }
    if (serverTypeFilter) {
      resumen.push({ label: t('history.type', { defaultValue: 'Tipo' }), value: movementTypeLabel(t, serverTypeFilter) })
    }
    const fuera = filtrosQueNoLleganAlArchivo({
      sku: skuFilter,
      proveedor: providerFilter,
      costeTotal: totalCostFilter,
      tipos: typeFilter,
    })
    if (fuera.length > 0) {
      const nombres: Record<(typeof fuera)[number], string> = {
        sku: t('history.sku', { defaultValue: 'SKU' }),
        provider: t('history.provider', { defaultValue: 'Proveedor' }),
        totalCost: t('history.totalCost', { defaultValue: 'Costo total' }),
        type: t('history.export.filters.severalTypes', { defaultValue: 'Varios tipos' }),
      }
      resumen.push({
        label: t('history.export.filters.notApplied', { defaultValue: 'No se aplican al archivo' }),
        value: fuera.map(f => nombres[f]).join(', '),
      })
    }
    return resumen
  }, [debouncedSearch, serverTypeFilter, skuFilter, providerFilter, totalCostFilter, typeFilter, t])

  // Filter columns based on visibility
  const filteredColumns = useMemo(() => columns.filter(col => visibleColumns.includes(col.id as string)), [columns, visibleColumns])

  return (
    <div className="p-6 space-y-4">
      {/* Discovery banner for first-time admins — dismissable */}
      <TourDiscoveryBanner
        storageKey="inventory-history"
        title={t('tourHistory.discoveryBanner.title', {
          defaultValue: '🎓 ¿Cómo investigar qué pasó con tu inventario?',
        })}
        description={t('tourHistory.discoveryBanner.description', {
          defaultValue:
            'El Historial es tu auditoría. Te enseñamos a usar filtros para encontrar cualquier movimiento.',
        })}
        ctaLabel={t('tour.discoveryBanner.cta', { defaultValue: 'Ver tour guiado' })}
        onStart={startHistoryTour}
      />

      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-bold">{t('history.title', { defaultValue: 'Historial' })}</h1>
          <Badge
            variant="secondary"
            className="bg-blue-100 text-blue-700 hover:bg-blue-100 p-0 h-5 w-5 flex items-center justify-center rounded-full"
          >
            <span className="text-xs">★</span>
          </Badge>
        </div>
        <Button variant="outline" size="sm" onClick={startHistoryTour} className="gap-1.5">
          <HelpCircle className="h-4 w-4" />
          <span className="hidden sm:inline">
            {t('tourHistory.launchButton', { defaultValue: '¿Cómo leer el historial?' })}
          </span>
        </Button>
      </div>

      {/* Filters Row */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-3" data-tour="history-filters">
          {/* Expandable Search Icon */}
          <div className="relative flex items-center">
            {isSearchOpen ? (
              <div className="flex items-center gap-1 animate-in fade-in slide-in-from-left-2 duration-200">
                <div className="relative">
                  <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    placeholder={t('history.searchPlaceholder')}
                    value={searchQuery}
                    onChange={e => setSearchQuery(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === 'Escape') {
                        if (!searchQuery) setIsSearchOpen(false)
                      }
                    }}
                    className="h-8 w-[200px] pl-8 pr-8 text-sm rounded-full"
                    autoFocus
                  />
                  {searchQuery && (
                    <button
                      onClick={() => setSearchQuery('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 rounded-full"
                  onClick={() => {
                    setSearchQuery('')
                    setIsSearchOpen(false)
                  }}
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
            ) : (
              <Button
                variant={searchQuery ? 'secondary' : 'ghost'}
                size="icon"
                className="h-8 w-8 rounded-full"
                onClick={() => setIsSearchOpen(true)}
              >
                <Search className="h-4 w-4" />
              </Button>
            )}
            {/* Active search indicator dot */}
            {searchQuery && !isSearchOpen && <span className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-primary" />}
          </div>

          {/* Filter Pills - Ordered by column position */}
          {/* 1. Date (Column 1) */}
          <FilterPill
            label={t('history.date', { defaultValue: 'Fecha' })}
            activeValue={getDateFilterLabel(dateFilter)}
            isActive={dateFilter !== null}
            onClear={() => setDateFilter(null)}
          >
            <DateFilterContent value={dateFilter} onApply={setDateFilter} />
          </FilterPill>

          {/* 2. SKU (Column 3) */}
          <FilterPill
            label={t('history.sku', { defaultValue: 'SKU' })}
            activeValue={getFilterDisplayLabel(skuFilter, skuOptions)}
            isActive={skuFilter.length > 0}
            onClear={() => setSkuFilter([])}
          >
            <CheckboxFilterContent
              title={t('history.sku', { defaultValue: 'SKU' })}
              options={skuOptions}
              fuente={listQuery}
              selectedValues={skuFilter}
              onApply={setSkuFilter}
              searchable
              searchPlaceholder={t('history.skuSearchPlaceholder')}
            />
          </FilterPill>

          {/* 3. Provider (Column 4) */}
          <FilterPill
            label={t('history.provider', { defaultValue: 'Proveedor' })}
            activeValue={getFilterDisplayLabel(providerFilter, providerOptions)}
            isActive={providerFilter.length > 0}
            onClear={() => setProviderFilter([])}
          >
            <CheckboxFilterContent
              title={t('history.provider', { defaultValue: 'Proveedor' })}
              options={providerOptions}
              fuente={listQuery}
              selectedValues={providerFilter}
              onApply={setProviderFilter}
            />
          </FilterPill>

          {/* 4. Total Cost (Column 5) */}
          <FilterPill
            label={t('history.totalCost', { defaultValue: 'Costo total' })}
            activeValue={getAmountFilterLabel(totalCostFilter)}
            isActive={totalCostFilter !== null}
            onClear={() => setTotalCostFilter(null)}
          >
            <AmountFilterContent value={totalCostFilter} onApply={setTotalCostFilter} />
          </FilterPill>

          {/* 5. Type (Adjustment column - last) */}
          <div data-tour="history-filter-type">
          <FilterPill
            label={t('history.type', { defaultValue: 'Tipo' })}
            activeValue={getFilterDisplayLabel(typeFilter, typeOptions)}
            isActive={typeFilter.length > 0}
            onClear={() => setTypeFilter([])}
          >
            <CheckboxFilterContent
              title={t('history.type', { defaultValue: 'Tipo' })}
              options={typeOptions}
              selectedValues={typeFilter}
              onApply={setTypeFilter}
            />
          </FilterPill>
          </div>

          {/* Clear Filters Button */}
          {activeFiltersCount > 0 && (
            <Button variant="outline" size="sm" onClick={resetFilters} className="h-8 gap-1.5 rounded-full">
              <X className="h-3.5 w-3.5" />
              {t('filters.reset', { defaultValue: 'Borrar filtros' })}
            </Button>
          )}

          {/* Action Buttons - Right Side */}
          <div className="ml-auto flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setExportOpen(true)}
              className="gap-1.5"
              data-tour="history-export-btn"
              disabled={!venueId}
            >
              <Download className="h-4 w-4" />
              {t('history.export.button', { defaultValue: 'Exportar' })}
            </Button>
            <ColumnCustomizer columns={columnOptions} onApply={setVisibleColumns} />
          </div>
        </div>

      {/* Table */}
      <div className="rounded-none border-border" data-tour="history-table">
        {isLoading ? (
          <div className="space-y-4 py-4">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : (
          <DataTable
            // Sin plan, el aviso del SERVIDOR (403 → «No tienes permiso») se alcanzaba a leer detrás del cartel.
            query={hasAccess ? listQuery : null}
            columns={filteredColumns}
            data={filteredData}
            rowCount={totalMovements}
            pagination={pagination}
            setPagination={setPagination}
            onRowClick={(movement) => {
              setSelectedMovement(movement)
              setDetailDialogOpen(true)
            }}
          />
        )}
      </div>

      {/* Movement Detail Dialog - Square Style */}
      <Dialog open={detailDialogOpen} onOpenChange={setDetailDialogOpen}>
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle className="text-center text-lg font-semibold">
              {selectedMovement
                ? t('history.detail.title', { type: movementTypeLabel(t, selectedMovement.type).toLowerCase() })
                : t('history.detail.fallbackTitle')}
            </DialogTitle>
          </DialogHeader>

          {selectedMovement && (
            <div className="space-y-6 pt-2">
              {/* Details Grid */}
              <div className="space-y-4">
                {/* Fecha */}
                <div className="flex justify-between">
                  <span className="text-sm font-medium text-muted-foreground">{t('history.date')}</span>
                  <span className="text-sm text-foreground">
                    {format(new Date(selectedMovement.createdAt), 'PPPP, HH:mm', { locale: dateLocale })}
                  </span>
                </div>

                {/* Nombre */}
                <div className="flex justify-between">
                  <span className="text-sm font-medium text-muted-foreground">{t('history.name')}</span>
                  <span className="text-sm text-foreground">
                    {selectedMovement.itemName || t('history.noName')}
                  </span>
                </div>

                {/* SKU */}
                <div className="flex justify-between">
                  <span className="text-sm font-medium text-muted-foreground">SKU</span>
                  <span className="text-sm text-foreground">
                    {selectedMovement.sku || '-'}
                  </span>
                </div>

                {/* Punto de venta */}
                <div className="flex justify-between">
                  <span className="text-sm font-medium text-muted-foreground">{t('history.detail.pointOfSale')}</span>
                  <span className="text-sm text-foreground">
                    {venue?.name || '-'}
                  </span>
                </div>

                {/* Ajuste */}
                <div className="flex justify-between gap-4">
                  <span className="text-sm font-medium text-muted-foreground">{t('history.adjustment')}</span>
                  <span className="text-sm text-foreground text-right">
                    {(() => {
                      const qty = aMilesimas(Math.abs(selectedMovement.previousStock - selectedMovement.newStock))
                      const isPositive = selectedMovement.newStock > selectedMovement.previousStock ||
                        selectedMovement.type === 'PURCHASE'
                      const reasonLabel = selectedMovement.reason
                        ? translateReason(t, selectedMovement.reason, qty)
                        : movementTypeLabel(t, selectedMovement.type).toLowerCase()

                      if (isShortfallCorrection(selectedMovement)) return reasonLabel
                      // Un renglón que no movió el disponible (p. ej. piezas que regresan a un lote retenido) no es «más» ni «menos».
                      if (qty === 0) return t('history.detail.unchanged', { label: reasonLabel, value: selectedMovement.previousStock })

                      // Format like Square: "10 recontado (menos que 42)"
                      return t(isPositive ? 'history.detail.moreThan' : 'history.detail.lessThan', {
                        quantity: qty,
                        label: reasonLabel,
                        value: selectedMovement.previousStock,
                      })
                    })()}
                  </span>
                </div>

                {/* Costo total - Only for PURCHASE/RECEIVED/COUNT */}
                {['PURCHASE', 'RECEIVED', 'COUNT'].includes(selectedMovement.type.toUpperCase()) && (
                  <div className="flex justify-between">
                    <span className="text-sm font-medium text-muted-foreground">{t('history.totalCost')}</span>
                    <span className="text-sm text-foreground">
                      {(() => {
                        const movement = selectedMovement as any
                        if (entroEnCero(movement)) return Currency(0)
                        const unitCost = movement.unitCost ?? movement.cost ?? 0
                        if (!unitCost) return '-'
                        const qty = movement.quantity
                          ? Math.abs(movement.quantity)
                          : Math.abs(movement.newStock - movement.previousStock)
                        const totalCost = movement.totalCost || (qty * unitCost)
                        return totalCost > 0 ? Currency(totalCost) : '-'
                      })()}
                    </span>
                  </div>
                )}

                {/* Corrección de costo: cuánto cambió lo que había */}
                {isShortfallCorrection(selectedMovement) ? (
                  <div className="flex justify-between">
                    <span className="text-sm font-medium text-muted-foreground">{t('history.detail.costOfSales')}</span>
                    <span className="text-sm text-foreground">
                      {t((selectedMovement.totalCost ?? 0) < 0 ? 'history.detail.costOfSalesUp' : 'history.detail.costOfSalesDown', {
                        amount: Currency(Math.abs(selectedMovement.totalCost ?? 0)),
                      })}
                    </span>
                  </div>
                ) : isCostCorrection(selectedMovement) && (
                  <div className="flex justify-between">
                    <span className="text-sm font-medium text-muted-foreground">{t('history.detail.valueChange')}</span>
                    <span className="text-sm text-foreground">
                      {(selectedMovement.totalCost ?? 0) < 0 ? '−' : '+'}
                      {Currency(Math.abs(selectedMovement.totalCost ?? 0))}
                    </span>
                  </div>
                )}

                {/* Merma con folio: motivo por código, costo real y «sin existencia» */}
                {isFolioWaste(selectedMovement) && (
                  <>
                    <div className="flex justify-between">
                      <span className="text-sm font-medium text-muted-foreground">{t('history.waste.reason')}</span>
                      <span className="text-sm text-foreground">
                        {(() => {
                          const key = wasteReasonLabelKey(selectedMovement.wasteReasonCode)
                          return key ? t(key) : selectedMovement.wasteReasonCode || '-'
                        })()}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-sm font-medium text-muted-foreground">{t('history.totalCost', { defaultValue: 'Costo total' })}</span>
                      <span className="text-sm text-foreground">
                        {(() => {
                          const cost = wasteCostDisplay(selectedMovement)
                          if (!cost || cost.kind === 'unvalued') return t('history.waste.unvalued')
                          return cost.amount < 0 ? `−${Currency(Math.abs(cost.amount))}` : Currency(cost.amount)
                        })()}
                      </span>
                    </div>
                    {wasteUnrecordedOf(selectedMovement) !== null && (
                      <div className="flex justify-between">
                        <span className="text-sm font-medium text-muted-foreground">{t('history.waste.unrecordedLabel')}</span>
                        <span className="text-sm text-foreground">{wasteUnrecordedOf(selectedMovement)}</span>
                      </div>
                    )}
                  </>
                )}

                {selectedMovement.staffName && (
                  <div className="flex justify-between">
                    <span className="text-sm font-medium text-muted-foreground">{t('history.export.columns.staff')}</span>
                    <span className="text-sm text-foreground">{selectedMovement.staffName}</span>
                  </div>
                )}

                {/* Proveedor - if available */}
                {(selectedMovement as any).supplierName && (
                  <div className="flex justify-between">
                    <span className="text-sm font-medium text-muted-foreground">{t('history.provider')}</span>
                    <span className="text-sm text-foreground">
                      {(selectedMovement as any).supplierName}
                    </span>
                  </div>
                )}
              </div>

              {/* Info Alert - For COUNT movements */}
              {selectedMovement.type === 'COUNT' && (
                <Alert className="bg-muted/50 border-muted">
                  <Info className="h-4 w-4" />
                  <AlertDescription className="text-sm">
                    {t('history.detail.countNotice')}
                  </AlertDescription>
                </Alert>
              )}

              {/* Footer Button */}
              <div className="flex justify-end pt-2">
                <Button
                  onClick={() => setDetailDialogOpen(false)}
                  className="px-6"
                >
                  {t('history.detail.done')}
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Exportar: lo chico baja al momento; lo grande se arma en el servidor con barra y aviso en la campanita. */}
      {venueId && exportRange && (
        <ExportDialog
          open={exportOpen}
          onClose={() => setExportOpen(false)}
          title={t('history.export.title', { defaultValue: 'Exportar historial' })}
          // Sin PDF (`formatos`), el diálogo nunca usa el GET: todo va por el carril en segundo plano.
          endpoint={`/api/v1/dashboard/venues/${venueId}/inventory/movements`}
          baseParams={exportBaseParams}
          columns={exportColumns}
          initialDateFrom={exportRange.from}
          initialDateTo={exportRange.to}
          filenameStem="historial-inventario"
          segundoPlano={{ venueId, kind: 'historial-inventario' }}
          formatos={['csv', 'xlsx']}
          activeFilterSummary={exportFilterSummary}
        />
      )}
    </div>
  )
}
