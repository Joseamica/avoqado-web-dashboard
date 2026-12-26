import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Tabs, TabsContent } from '@/components/ui/tabs'
import DataTable from '@/components/data-table'

import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { TapTooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { FilterPill, FilterPillBar, CheckboxFilterContent, AmountFilterContent, type AmountFilter } from '@/components/filters'
import { YieldStatusHoverCard } from './components/YieldStatusHoverCard'
import { AdjustStockDialog } from './components/AdjustStockDialog'
import { PermissionGate } from '@/components/PermissionGate'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useTierFeatureAccess } from '@/hooks/use-tier-feature-access'
import { getProducts } from '@/services/menu.service'
import { productInventoryApi as inventoryApi, rawMaterialsApi, type AdjustInventoryStockDto, type RawMaterial } from '@/services/inventory.service'
import { supplierService, type Supplier } from '@/services/supplier.service'
import { SearchableSelect } from '@/components/ui/searchable-select'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { type ColumnDef } from '@tanstack/react-table'
import { AlertTriangle, ChevronDown, Download, HelpCircle, Loader2, MoreHorizontal, Printer, Search, Star, Upload, X } from 'lucide-react'
import { useStockAdjustmentTour } from '@/hooks/useStockAdjustmentTour'
import { useInventoryWelcomeTour } from '@/hooks/useInventoryWelcomeTour'
import { useUnitTranslation } from '@/hooks/use-unit-translation'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { useToast } from '@/hooks/use-toast'
import { useDebounce } from '@/hooks/useDebounce'
import { InventoryLabelModal } from './components/InventoryLabelModal'
import { FeatureGate } from '@/components/billing/FeatureGate'
import { SummaryQueryBoundary } from '@/components/SummaryQueryBoundary'
import { includesNormalized } from '@/lib/utils'
import { esSinPermiso, reintentarSalvoSinPermiso } from '@/lib/reintentoSinPermiso'
import { inventoryKeys, invalidateStockOverviewQueries, invalidateWasteQueries } from '@/lib/queryKeys/inventory'
import { formatWasteQuantity, previewAfterWaste, readWasteSummary } from '@/lib/inventoryWaste'
import { getIntlLocale } from '@/utils/i18n-locale'
import { buildSummaryAdjustment, isSummaryAmountValid, isSummaryLossAction, type SummaryStockAction } from './summaryAdjustment'
import { avisoEnDuda } from './ajusteEnDuda'
import { quedoPendiente, useEnvioUnico } from '@/pages/Commissions/envioUnico'
import { physicalRowsToExport, recipeRowsToExport } from './stockOverviewExport'
import { NombreDeFamilia, TablaConFamilias } from './components/TablaConFamilias'
import { familiaDeProducto, filasDeExistencias, sumarExistencias, type FilaConFamilia } from './stockFamilies'
import {
  isProductRow,
  productToStockOverviewRow,
  rawMaterialToStockOverviewRow,
  type InventoryProduct,
  type StockOverviewRow,
} from './types/stock-overview'

type FilaFisica = FilaConFamilia<StockOverviewRow>

const bajoMinimo = (r: StockOverviewRow) => r.minStock != null && r.stock <= r.minStock
// Una familia avisa «Stock Bajo» si ALGUNA variante lo está: una talla agotada no se esconde en la suma.
const estaBaja = (r: FilaFisica) => (r.__familia ? r.__familia.variantes.some(bajoMinimo) : bajoMinimo(r))

export default function InventorySummary() {
  const { t: _t } = useTranslation() // Prefixed with _ to mark as intentionally unused (will be used for i18n later)
  const { t: tInventory } = useTranslation('inventory')
  const { t: tCommon } = useTranslation('common')
  const navigate = useNavigate()
  const { venueId, venueSlug, fullBasePath } = useCurrentVenue()
  const { hasAccess, isLoading: isLoadingAccess } = useTierFeatureAccess('INVENTORY_TRACKING')
  const { toast } = useToast()
  const { getShortLabel } = useUnitTranslation()

  // Interactive onboarding tour
  const { start: startStockAdjustmentTour } = useStockAdjustmentTour()
  const { start: startWelcomeTour } = useInventoryWelcomeTour()

  // Search state - expandable pattern
  const [searchTerm, setSearchTerm] = useState('')
  const [isSearchOpen, setIsSearchOpen] = useState(false)
  const debouncedSearchTerm = useDebounce(searchTerm, 300)

  // Filter state - array for multi-select pattern
  const [stockFilter, setStockFilter] = useState<string[]>([])
  const [disponibleFilter, setDisponibleFilter] = useState<string[]>([])
  const [priceFilter, setPriceFilter] = useState<AmountFilter | null>(null)
  const [activeTab, setActiveTab] = useState('physical')
  const [labelModalOpen, setLabelModalOpen] = useState(false)
  const [adjustIngredient, setAdjustIngredient] = useState<RawMaterial | null>(null)
  // El producto que se está ajustando. Su ventanita vive aquí y no en el renglón: al releer la lista el renglón puede irse (otro filtro,
  // otra página), y con él se iba la ventana que pide tocar «Guardar» otra vez (hz:5b427945:D2).
  const [ajustando, setAjustando] = useState<{ apertura: string; fila: StockOverviewRow } | null>(null)
  const [isExporting, setIsExporting] = useState(false)

  // Fetch real products with inventory data
  const { data: products, isLoading: isLoadingProducts, isFetching: isFetchingProducts, isError: productsFailed, error: productsError, isPaused: isProductsPaused, refetch: refetchProducts } = useQuery({
    queryKey: inventoryKeys.productsSummary(venueId ?? ''),
    queryFn: () => getProducts(venueId!),
    enabled: !!venueId && !isLoadingAccess && hasAccess,
    retry: (failureCount, error) => failureCount < 1 && reintentarSalvoSinPermiso(failureCount, error),
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  })

  // Fetch raw materials (ingredients) to merge into the physical tab
  const { data: rawMaterialsResponse, isLoading: isLoadingRawMaterials, isFetching: isFetchingRawMaterials, isPaused: isRawMaterialsPaused, error: rawMaterialsError, refetch: refetchRawMaterials } = useQuery({
    queryKey: inventoryKeys.rawMaterials(venueId ?? ''),
    queryFn: () => rawMaterialsApi.getAll(venueId!, { active: true }),
    enabled: !!venueId && !isLoadingAccess && hasAccess,
    retry: (failureCount, error) => failureCount < 1 && reintentarSalvoSinPermiso(failureCount, error),
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  })

  const rawMaterials: RawMaterial[] = useMemo(() => {
    const payload = (rawMaterialsResponse as any)?.data
    if (Array.isArray(payload)) return payload
    if (Array.isArray(payload?.data)) return payload.data
    return []
  }, [rawMaterialsResponse])

  const isLoading = isLoadingAccess || isLoadingProducts || isLoadingRawMaterials

  // Una lista vacía por un fallo no es un negocio sin artículos. Sin internet la consulta se pausa en vez de fallar, y vuelve
  // sola con la red. Mientras se reintenta no se avisa: si vuelve a fallar, regresa.
  const recipesLoadFailed = (productsFailed && !isFetchingProducts) || isProductsPaused
  // Sin permiso de ingredientes no es un fallo: ese rol tampoco los ve en la tabla.
  const ingredientsLoadFailed =
    (rawMaterialsError != null && !esSinPermiso(rawMaterialsError) && !isFetchingRawMaterials) || isRawMaterialsPaused
  // Esta pestaña espera las dos consultas: antes de avisar hay que saber qué llegó.
  const physicalLoadFailed = !isLoading && (recipesLoadFailed || ingredientsLoadFailed)
  const retryLoad = () => {
    if (recipesLoadFailed) void refetchProducts()
    if (ingredientsLoadFailed) void refetchRawMaterials()
  }

  // Stock filter options
  const stockFilterOptions = useMemo(() => [{ value: 'low_stock', label: tInventory('stockOverview.filters.lowStockOption') }], [tInventory])

  // Disponible (available quantity) filter options
  const disponibleFilterOptions = useMemo(
    () => [
      { value: 'sin_stock', label: tInventory('stockOverview.filters.outOfStock') },
      { value: '1_10', label: '1 - 10' },
      { value: '11_50', label: '11 - 50' },
      { value: '50_plus', label: '50+' },
    ],
    [tInventory],
  )

  // Helper for filter display label
  const getFilterDisplayLabel = (selectedValues: string[], options: { value: string; label: string }[]): string | undefined => {
    if (selectedValues.length === 0) return undefined
    if (selectedValues.length === 1) {
      return options.find(o => o.value === selectedValues[0])?.label
    }
    return tInventory('stockOverview.filters.selected', { count: selectedValues.length })
  }

  // Helper for price filter display label
  const getPriceFilterLabel = (filter: AmountFilter | null): string | undefined => {
    if (!filter || filter.value === null) return undefined
    const operators: Record<string, string> = {
      gt: '>',
      lt: '<',
      eq: '=',
      between: '',
    }
    if (filter.operator === 'between' && filter.value2 !== undefined) {
      return `$${filter.value} - $${filter.value2}`
    }
    return `${operators[filter.operator]} $${filter.value}`
  }

  // Normalize products into StockOverviewRow shape (physical + recipe both flow through here)
  const productPhysicalRows = useMemo<StockOverviewRow[]>(() => {
    return (
      products
        ?.filter(
          (p: InventoryProduct) =>
            p.inventoryMethod === 'QUANTITY' || (!p.inventoryMethod && p.trackInventory),
        )
        .map(productToStockOverviewRow) ?? []
    )
  }, [products])

  // Normalize raw materials into the same row shape
  const ingredientRows = useMemo<StockOverviewRow[]>(
    () => rawMaterials.map(rawMaterialToStockOverviewRow),
    [rawMaterials],
  )

  // Recipe items stay as raw InventoryProduct in their own tab (calculated, info-only)
  const recipeItems = useMemo<InventoryProduct[]>(
    () =>
      products?.filter((p: InventoryProduct) => p.inventoryMethod === 'RECIPE') ?? [],
    [products],
  )

  // Sin contar filtros: que una búsqueda no encuentre nada no quiere decir que no haya llegado nada.
  const physicalIsEmpty = productPhysicalRows.length === 0 && ingredientRows.length === 0
  const recipesAreEmpty = recipeItems.length === 0

  // Apply filters/search uniformly across product + ingredient rows
  const filteredPhysicalRows = useMemo<StockOverviewRow[]>(() => {
    const merged = [...productPhysicalRows, ...ingredientRows]
    return merged.filter(row => {
      // 1. Search (name or SKU)
      const matchesSearch =
        includesNormalized(row.name, debouncedSearchTerm) ||
        includesNormalized(row.sku ?? '', debouncedSearchTerm)

      // 2. Stock status (low-stock)
      let matchesStockFilter = true
      if (stockFilter.includes('low_stock')) {
        matchesStockFilter =
          row.minStock != null && row.stock <= row.minStock
      }

      // 3. Disponible quantity
      let matchesDisponibleFilter = true
      if (disponibleFilter.length > 0) {
        const stock = row.stock
        matchesDisponibleFilter = disponibleFilter.some(filter => {
          if (filter === 'sin_stock') return stock === 0
          if (filter === '1_10') return stock >= 1 && stock <= 10
          if (filter === '11_50') return stock >= 11 && stock <= 50
          if (filter === '50_plus') return stock > 50
          return true
        })
      }

      // 4. Price filter — only applies to products (ingredients have no price)
      let matchesPriceFilter = true
      if (priceFilter && priceFilter.value !== null) {
        if (row.price == null) {
          // Skip ingredient rows when a price filter is active
          matchesPriceFilter = false
        } else {
          const price = row.price
          switch (priceFilter.operator) {
            case 'gt':
              matchesPriceFilter = price > priceFilter.value
              break
            case 'lt':
              matchesPriceFilter = price < priceFilter.value
              break
            case 'eq':
              matchesPriceFilter = price === priceFilter.value
              break
            case 'between':
              matchesPriceFilter =
                price >= priceFilter.value && price <= (priceFilter.value2 ?? priceFilter.value)
              break
          }
        }
      }

      return matchesSearch && matchesStockFilter && matchesDisponibleFilter && matchesPriceFilter
    })
  }, [productPhysicalRows, ingredientRows, debouncedSearchTerm, stockFilter, disponibleFilter, priceFilter])

  // Cada familia, UNA fila con la suma de sus variantes (los filtros de arriba ya se evaluaron por variante). Sin familias es la
  // misma lista, objeto por objeto.
  const filasFisicas = useMemo(
    () => filasDeExistencias<StockOverviewRow>(filteredPhysicalRows, familiaDeProducto, sumarExistencias),
    [filteredPhysicalRows],
  )
  const hayFiltro =
    debouncedSearchTerm !== '' ||
    stockFilter.length > 0 ||
    disponibleFilter.length > 0 ||
    (priceFilter != null && priceFilter.value !== null)

  // Filter recipes by search only (other filters are irrelevant for calculated yields)
  const filteredRecipeItems = useMemo<InventoryProduct[]>(
    () =>
      recipeItems.filter(
        p =>
          includesNormalized(p.name ?? '', debouncedSearchTerm) ||
          includesNormalized(p.sku ?? '', debouncedSearchTerm),
      ),
    [recipeItems, debouncedSearchTerm],
  )

  // Column definitions for unified physical tab (products + ingredients)
  const physicalColumns = useMemo<ColumnDef<FilaFisica>[]>(
    () => [
      {
        accessorKey: 'name',
        header: tInventory('stockOverview.columns.item'),
        cell: ({ row }) => {
          const item = row.original
          const isLowStock = estaBaja(item)
          const avisoBajo = isLowStock && (
            <span className="text-xs text-amber-600 flex items-center font-semibold">
              <AlertTriangle className="w-3 h-3 mr-1" /> {tInventory('stockOverview.lowStock')}
            </span>
          )

          if (item.__familia) return <NombreDeFamilia familia={item.__familia}>{avisoBajo}</NombreDeFamilia>

          return (
            <div className="flex flex-col gap-1">
              <div className="flex items-center gap-2">
                <span className="font-medium">{item.name}</span>
                <Badge
                  variant="outline"
                  className={`text-[10px] h-4 px-1.5 font-normal ${
                    item.kind === 'ingredient'
                      ? 'border-blue-300 text-blue-700 dark:border-blue-700 dark:text-blue-300'
                      : 'border-emerald-300 text-emerald-700 dark:border-emerald-700 dark:text-emerald-300'
                  }`}
                >
                  {item.kind === 'ingredient' ? tInventory('stockOverview.kinds.ingredient') : tInventory('stockOverview.kinds.product')}
                </Badge>
              </div>
              {avisoBajo}
            </div>
          )
        },
        size: 320,
      },
      {
        accessorKey: 'sku',
        header: 'SKU',
        cell: ({ row }) => <span className="text-muted-foreground">{row.original.sku || '-'}</span>,
      },
      {
        id: 'disponible',
        header: tInventory('stockOverview.columns.available'),
        cell: ({ row }) => {
          const item = row.original
          const isLowStock = estaBaja(item)
          const unitSuffix = item.unitLabel ? ` ${getShortLabel(item.unitLabel)}` : ''
          return (
            <Badge variant={isLowStock ? 'destructive' : 'secondary'} className="min-w-[60px] justify-center">
              {item.stock}
              {unitSuffix}
            </Badge>
          )
        },
      },
      {
        id: 'minimo',
        header: tInventory('stockOverview.columns.minimum'),
        cell: ({ row }) => {
          const min = row.original.minStock
          return min != null ? min : '-'
        },
      },
      {
        id: 'confirmado',
        header: () => (
          <div className="flex items-center gap-1 cursor-help">
            <TooltipProvider>
              <TapTooltip>
                <TooltipTrigger asChild>
                  <span className="border-b border-dotted border-muted-foreground/50">{tInventory('stockOverview.columns.confirmed')}</span>
                </TooltipTrigger>
                <TooltipContent>
                  <p className="max-w-xs">
                    {tInventory('stockOverview.columns.confirmedHint')}
                  </p>
                </TooltipContent>
              </TapTooltip>
            </TooltipProvider>
          </div>
        ),
        cell: ({ row }) => (
          <Badge variant="secondary" className="min-w-[60px] justify-center bg-muted/50">
            {row.original.confirmedStock ?? 0}
          </Badge>
        ),
      },
      {
        id: 'existencias',
        header: tInventory('stockOverview.columns.physicalStock'),
        cell: ({ row }) => {
          const item = row.original

          // La fila de una familia sólo suma: cada variante se ajusta en su renglón al desplegarla.
          if (item.__familia) return <span className="text-muted-foreground">{item.stock}</span>

          if (isProductRow(item)) {
            return (
              <PermissionGate
                permission="inventory:adjust"
                fallback={<span className="text-muted-foreground">{item.stock}</span>}
              >
                <Button
                  data-tour="stock-edit-trigger"
                  data-stock-kind="product"
                  data-fila={item.id}
                  variant="outline"
                  size="sm"
                  aria-haspopup="dialog"
                  className="h-8 w-20 justify-between"
                  onClick={() => setAjustando(a => (a?.fila.id === item.id ? null : { apertura: crypto.randomUUID(), fila: item }))}
                >
                  {item.stock}
                  <ChevronDown className="h-3 w-3 opacity-50" />
                </Button>
              </PermissionGate>
            )
          }

          // Ingredient row → open the dialog
          const rawMaterial = (item as StockOverviewRow & { source: RawMaterial }).source
          return (
            <PermissionGate
              permission="inventory:adjust"
              fallback={<span className="text-muted-foreground">{item.stock}</span>}
            >
              <Button
                variant="outline"
                size="sm"
                className="h-8 min-w-[80px] justify-between"
                onClick={e => {
                  e.stopPropagation()
                  setAdjustIngredient(rawMaterial)
                }}
              >
                {item.stock}
                {item.unitLabel ? ` ${getShortLabel(item.unitLabel)}` : ''}
                <ChevronDown className="h-3 w-3 opacity-50 ml-1" />
              </Button>
            </PermissionGate>
          )
        },
      },
      {
        id: 'price',
        header: () => <span className="block text-right">{tInventory('stockOverview.columns.price')}</span>,
        cell: ({ row }) => {
          const price = row.original.price
          return (
            <span className="block text-right">
              {price != null ? `$${price.toFixed(2)}` : '-'}
            </span>
          )
        },
      },
      {
        id: 'actions',
        header: '',
        cell: () => (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" className="h-8 w-8 p-0">
                <span className="sr-only">{tInventory('stockOverview.menu.open')}</span>
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem disabled>
                <Star className="mr-2 h-4 w-4 text-blue-500" />
                <div className="flex flex-col">
                  <span>{tInventory('stockOverview.menu.createPurchaseOrder')}</span>
                  <span className="text-xs text-muted-foreground">{tInventory('stockOverview.menu.soon')}</span>
                </div>
              </DropdownMenuItem>
              <DropdownMenuItem disabled>
                <div className="flex flex-col">
                  <span>{tInventory('stockOverview.menu.editLowStockAlert')}</span>
                  <span className="text-xs text-muted-foreground">{tInventory('stockOverview.menu.soon')}</span>
                </div>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ),
        size: 50,
      },
    ],
    [getShortLabel, tInventory],
  )

  // Column definitions for recipe items
  const recipeColumns = useMemo<ColumnDef<InventoryProduct>[]>(
    () => [
      {
        accessorKey: 'name',
        header: tInventory('stockOverview.columns.product'),
        cell: ({ row }) => {
          const item = row.original
          const stock = Number(item.availableQuantity || 0)
          const minStock = Number(item.inventory?.minimumStock || 0)
          const isLowStock = item.trackInventory && stock <= minStock

          return (
            <div className="flex flex-col">
              <span className="font-medium">{item.name}</span>
              {isLowStock && (
                <span className="text-xs text-amber-600 flex items-center font-semibold mt-1">
                  <AlertTriangle className="w-3 h-3 mr-1" /> {tInventory('stockOverview.lowStock')}
                </span>
              )}
            </div>
          )
        },
        size: 300,
      },
      {
        accessorKey: 'sku',
        header: 'SKU',
        cell: ({ row }) => <span className="text-muted-foreground">{row.original.sku || '-'}</span>,
      },
      {
        id: 'disponibleTeorico',
        header: () => (
          <div className="flex items-center gap-1 cursor-help">
            <TooltipProvider>
              <TapTooltip>
                <TooltipTrigger asChild>
                  <span className="border-b border-dotted border-muted-foreground/50">{tInventory('stockOverview.columns.theoretical')}</span>
                </TooltipTrigger>
                <TooltipContent>
                  <p className="max-w-xs">{tInventory('stockOverview.columns.theoreticalHint')}</p>
                </TooltipContent>
              </TapTooltip>
            </TooltipProvider>
          </div>
        ),
        cell: ({ row }) => {
          const stock = Number(row.original.availableQuantity || 0)
          return <YieldStatusHoverCard productId={row.original.id} currentYield={stock} />
        },
      },
      {
        accessorKey: 'price',
        header: () => <span className="block text-right">{tInventory('stockOverview.columns.price')}</span>,
        cell: ({ row }) => <span className="block text-right">${Number(row.original.price).toFixed(2)}</span>,
      },
    ],
    [tInventory],
  )

  const resetFilters = () => {
    setSearchTerm('')
    setStockFilter([])
    setDisponibleFilter([])
    setPriceFilter(null)
    setIsSearchOpen(false)
  }

  // Filter row rendered inside each DataTable's tableTabLeft so it sits inline with the table chrome.
  const filterRow = (
    <>
      {/* Expandable Search */}
      <div className="relative flex items-center">
        {isSearchOpen ? (
          <div className="flex items-center gap-1 animate-in fade-in slide-in-from-left-2 duration-200">
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder={tInventory('stockOverview.search.placeholder')}
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Escape') {
                    if (!searchTerm) setIsSearchOpen(false)
                  }
                }}
                className="h-7 w-[180px] pl-8 pr-7 text-xs rounded-full"
                autoFocus
              />
              {searchTerm && (
                <button
                  onClick={() => setSearchTerm('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7 rounded-full"
              onClick={() => {
                setSearchTerm('')
                setIsSearchOpen(false)
              }}
            >
              <X className="h-3.5 w-3.5" />
            </Button>
          </div>
        ) : (
          <Button
            variant={searchTerm ? 'secondary' : 'ghost'}
            size="icon"
            className="h-7 w-7 rounded-full"
            onClick={() => setIsSearchOpen(true)}
          >
            <Search className="h-3.5 w-3.5" />
            {searchTerm && <span className="sr-only">{tInventory('stockOverview.search.active')}</span>}
          </Button>
        )}
        {searchTerm && !isSearchOpen && <span className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-primary" />}
      </div>

      <FilterPillBar onReset={resetFilters}>
        <FilterPill
          label={tInventory('stockOverview.filters.status')}
          activeValue={getFilterDisplayLabel(stockFilter, stockFilterOptions)}
          isActive={stockFilter.length > 0}
          onClear={() => setStockFilter([])}
        >
          <CheckboxFilterContent
            title={tInventory('stockOverview.filters.statusTitle')}
            options={stockFilterOptions}
            selectedValues={stockFilter}
            onApply={setStockFilter}
          />
        </FilterPill>
        <FilterPill
          label={tInventory('stockOverview.filters.available')}
          activeValue={getFilterDisplayLabel(disponibleFilter, disponibleFilterOptions)}
          isActive={disponibleFilter.length > 0}
          onClear={() => setDisponibleFilter([])}
        >
          <CheckboxFilterContent
            title={tInventory('stockOverview.filters.availableTitle')}
            options={disponibleFilterOptions}
            selectedValues={disponibleFilter}
            onApply={setDisponibleFilter}
          />
        </FilterPill>
        <FilterPill
          label={tInventory('stockOverview.filters.price')}
          activeValue={getPriceFilterLabel(priceFilter)}
          isActive={!!priceFilter}
          onClear={() => setPriceFilter(null)}
        >
          <AmountFilterContent title={tInventory('stockOverview.filters.priceTitle')} currentFilter={priceFilter} onApply={setPriceFilter} currency="$" />
        </FilterPill>
      </FilterPillBar>
    </>
  )

  // Sale lo mismo que se ve en la pestaña, con sus filtros. Las filas ya están en memoria: no le pide nada al servidor.
  const handleExport = async () => {
    const onRecipes = activeTab === 'recipes'
    // Sin esto, un fallo de carga bajaría un archivo incompleto que parece bueno.
    if (onRecipes ? recipesLoadFailed : physicalLoadFailed) {
      toast({ title: tInventory('stockExport.loadFailed'), description: tInventory('stockExport.loadFailedHint'), variant: 'destructive' })
      return
    }
    const rows = onRecipes
      ? recipeRowsToExport(filteredRecipeItems, tInventory)
      : physicalRowsToExport(filteredPhysicalRows, tInventory, getShortLabel)
    if (rows.length === 0) {
      toast({ title: tInventory('stockExport.empty') })
      return
    }
    setIsExporting(true)
    try {
      const { exportSheetsToExcel, generateFilename } = await import('@/utils/export')
      await exportSheetsToExcel(
        [{ name: tInventory('stockExport.sheetName'), rows }],
        generateFilename(onRecipes ? 'existencias-receta' : 'existencias', venueSlug ?? undefined),
      )
      toast({ title: tInventory('stockExport.done'), description: tInventory('stockExport.doneCount', { count: rows.length }) })
    } catch {
      toast({ title: tInventory('stockExport.failed'), description: tInventory('stockExport.failedHint'), variant: 'destructive' })
    } finally {
      setIsExporting(false)
    }
  }

  // Una recarga cuenta como carga: tras un ajuste, la lista vieja sigue en pantalla hasta que llega la nueva, y el archivo
  // saldría con los números de antes. Las recetas sólo dependen de los productos.
  const isExportDataLoading = isFetchingProducts || (activeTab !== 'recipes' && isFetchingRawMaterials)

  // Import / Export buttons live in the table tab on the right.
  const importExportTab = (
    <>
      <button
        type="button"
        disabled
        className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-muted-foreground cursor-not-allowed"
      >
        <Upload className="h-3.5 w-3.5" />
        {tInventory('stockImport.button')}
        <Badge variant="outline" className="text-[10px] h-4 px-1.5 font-normal">
          {tInventory('stockImport.soon')}
        </Badge>
      </button>
      <span className="h-4 w-px bg-border" aria-hidden />
      <button
        type="button"
        onClick={handleExport}
        disabled={isExportDataLoading || isExporting}
        className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
      >
        <Download className="h-3.5 w-3.5" />
        {isExporting ? tInventory('stockExport.exporting') : tInventory('stockExport.button')}
      </button>
    </>
  )

  return (
    <FeatureGate feature="INVENTORY_TRACKING">
    <Tabs value={activeTab} onValueChange={setActiveTab}>
      <div className="px-4 sm:px-6">
        {/* Title + Actions */}
        <div className="flex flex-wrap xl:flex-nowrap items-start justify-between gap-4 pt-6 pb-5">
          <h1 className="text-2xl font-bold text-foreground">{tInventory('stockOverview.title')}</h1>
          <div className="flex flex-wrap items-center gap-2 xl:shrink-0">
            <Button variant="outline" size="sm" onClick={startWelcomeTour} className="gap-1.5">
              <HelpCircle className="h-4 w-4" />
              <span className="hidden sm:inline">
                {tInventory('tourWelcome.launchButton', { defaultValue: 'Tour completo del inventario (3 min)' })}
              </span>
            </Button>
            <Button variant="outline" size="sm" onClick={startStockAdjustmentTour} className="gap-1.5">
              <HelpCircle className="h-4 w-4" />
              <span className="hidden sm:inline">
                {tInventory('tourStockAdjustment.launchButton', { defaultValue: '¿Cómo ajustar existencias?' })}
              </span>
            </Button>
            <Button size="sm" onClick={() => setLabelModalOpen(true)} className="gap-1.5">
              <Printer className="h-4 w-4" /> {tInventory('stockOverview.printLabels')}
            </Button>
          </div>
        </div>

        {/* Tab nav with underline — Stripe pattern */}
        <div className="border-b border-border">
          <nav className="flex items-center gap-6">
            <button
              onClick={() => setActiveTab('physical')}
              className={`relative pb-3 text-sm font-medium transition-colors ${
                activeTab === 'physical'
                  ? 'text-primary'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {tInventory('stockOverview.tabs.physical')}
              {!physicalLoadFailed && <span className="ml-1.5 text-xs opacity-60">{filteredPhysicalRows.length}</span>}
              {activeTab === 'physical' && (
                <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-primary rounded-full" />
              )}
            </button>
            <button
              onClick={() => setActiveTab('recipes')}
              className={`relative pb-3 text-sm font-medium transition-colors ${
                activeTab === 'recipes'
                  ? 'text-primary'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {tInventory('stockOverview.tabs.recipes')}
              {!recipesLoadFailed && <span className="ml-1.5 text-xs opacity-60">{filteredRecipeItems.length}</span>}
              {activeTab === 'recipes' && (
                <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-primary rounded-full" />
              )}
            </button>
          </nav>
        </div>
      </div>

      {/* Content */}
      <div className="px-4 sm:px-6 pt-5">

      <TabsContent value="physical" className="mt-4">
        <SummaryQueryBoundary
          isError={physicalLoadFailed}
          message={tInventory(physicalIsEmpty ? 'stockLoad.failed' : 'stockLoad.partial')}
          retryLabel={tCommon('retry')}
          onRetry={esSinPermiso(productsError) && !ingredientsLoadFailed ? undefined : retryLoad}
        >
          {null}
        </SummaryQueryBoundary>
        {!(physicalLoadFailed && physicalIsEmpty) && (
          <TablaConFamilias<StockOverviewRow>
            query={null}
            data={filasFisicas}
            columns={physicalColumns}
            conFiltro={hayFiltro}
            isLoading={isLoading}
            tableId="inventory:mixed"
            tableTabLeft={filterRow}
            tableTab={importExportTab}
          />
        )}
      </TabsContent>
      <TabsContent value="recipes" className="mt-4">
        <SummaryQueryBoundary
          isError={recipesLoadFailed}
          message={tInventory(recipesAreEmpty ? 'stockLoad.failed' : 'stockLoad.partial')}
          retryLabel={tCommon('retry')}
          onRetry={esSinPermiso(productsError) ? undefined : retryLoad}
        >
          {null}
        </SummaryQueryBoundary>
        {!(recipesLoadFailed && recipesAreEmpty) && (
          <DataTable
            query={null}
            data={filteredRecipeItems}
            rowCount={filteredRecipeItems.length}
            columns={recipeColumns}
            isLoading={isLoadingAccess || isLoadingProducts}
            enableSearch={false}
            showColumnCustomizer={false}
            tableId="inventory:recipes"
            tableTabLeft={filterRow}
            tableTab={importExportTab}
            onRowClick={row => {
              navigate(`${fullBasePath}/inventory/recipes?productId=${row.id}`)
            }}
          />
        )}
      </TabsContent>

      </div>

      {venueId && (
        <InventoryLabelModal
          open={labelModalOpen}
          onClose={() => setLabelModalOpen(false)}
          venueId={venueId}
        />
      )}

      {ajustando && (
        <StockEditPopover
          key={ajustando.apertura}
          apertura={ajustando.apertura}
          fila={productPhysicalRows.find(r => r.id === ajustando.fila.id) ?? ajustando.fila}
          onClose={() => setAjustando(a => (a?.apertura === ajustando.apertura ? null : a))}
        />
      )}

      <AdjustStockDialog
        open={!!adjustIngredient}
        onOpenChange={open => {
          if (!open) setAdjustIngredient(null)
        }}
        rawMaterial={adjustIngredient}
      />
    </Tabs>
    </FeatureGate>
  )
}

const triggerDe = (filaId: string) => document.querySelector(`[data-tour="stock-edit-trigger"][data-fila="${CSS.escape(filaId)}"]`)

/** El ajuste rápido de UN producto; cada vez que se abre es otra instancia (`key`), y se desmonta al cerrar. */
function StockEditPopover({ apertura, fila, onClose }: { apertura: string; fila: StockOverviewRow; onClose: () => void }) {
  const productId = (fila.source as InventoryProduct).id
  const currentStock = fila.stock
  const { t, i18n } = useTranslation('inventory')
  const { venueId } = useCurrentVenue()
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const [action, setAction] = useState<SummaryStockAction>('RECEIVE')
  const [amount, setAmount] = useState<string>('')
  const [unitCost, setUnitCost] = useState(fila.cost?.toString() || '')
  const [supplierId, setSupplierId] = useState('')

  // Pegada a su número mientras el renglón se vea; si ya no, se queda donde estaba.
  const [ancla] = useState(() => {
    let ultimo = new DOMRect()
    const getBoundingClientRect = () => (ultimo = triggerDe(fila.id)?.getBoundingClientRect() ?? ultimo)
    return { current: { getBoundingClientRect, contextElement: triggerDe(fila.id) ?? undefined } }
  })

  // Fetch suppliers for the venue
  const { data: suppliersResponse } = useQuery({
    queryKey: ['suppliers', venueId],
    queryFn: () => supplierService.getSuppliers(venueId!),
    enabled: !!venueId,
  })

  // Extract suppliers array from response (API returns { data: [...] })
  // Memoized to prevent dependency changes on every render
  const suppliers: Supplier[] = useMemo(
    () => Array.isArray(suppliersResponse) ? suppliersResponse : (suppliersResponse?.data || []),
    [suppliersResponse]
  )

  // Convert suppliers to SearchableSelect options
  const supplierOptions = useMemo(
    () => suppliers.map(s => ({ value: s.id, label: s.name })),
    [suppliers]
  )

  // Una llave por ventana abierta, como en `AdjustStockDialog` (hz:5b427945:D2). Se cierra cuando el SERVIDOR contesta que sí, no al tocar
  // «Guardar». Mientras se guarda o no se sabe si entró, lo capturado no se puede cambiar: sólo se repite lo mismo, que no entra dos veces,
  // o se cancela.
  const { enviar, enviando } = useEnvioUnico({ laDudaManda: true })
  const huella = `ajuste:${apertura}`
  // Lo que salió y quedó en duda se repite TAL CUAL: un recuento manda la diferencia contra la existencia que se veía (y ésa se relee), y
  // una merma estrena folio cada vez que se arma.
  const enviado = useRef<AdjustInventoryStockDto | null>(null)
  const [enDuda, setEnDuda] = useState(false)
  const cerrada = useRef(false)
  useEffect(() => {
    cerrada.current = false
    return () => {
      cerrada.current = true
    }
  }, [])
  const ajuste = useMutation({
    mutationFn: (payload: AdjustInventoryStockDto) =>
      enviar(huella, paso =>
        paso('ajuste', async clave => {
          const respuesta = await inventoryApi.adjustStock(venueId!, productId, payload, clave)
          // Un 200 que no trae la existencia no es del SERVIDOR (la página de una red de invitados): sin confirmar, queda en duda.
          if (typeof respuesta.data?.data?.currentStock !== 'number') throw new Error('Respuesta sin la existencia ajustada')
          return respuesta
        }),
      ),
    onSuccess: (respuesta, payload) => {
      if (respuesta === undefined) return // otro toque con el primero en vuelo: no es un «guardado»
      const waste = readWasteSummary(respuesta.data)
      const unrecorded = waste ? Number(waste.unrecorded) : 0
      toast({
        title: t('stockOverview.toast.updated'),
        ...(waste && unrecorded > 0
          ? { description: t('waste.unrecordedShort', { quantity: formatWasteQuantity(waste.unrecorded, getIntlLocale(i18n.language)) }) }
          : {}),
      })
      releerExistencias(payload)
      onClose()
    },
    onError: (error, payload) => {
      if (quedoPendiente(huella)) {
        setEnDuda(true)
        releerExistencias(payload)
        toast(avisoEnDuda(error, t, cerrada.current))
        return
      }
      enviado.current = null
      toast({ title: t('stockOverview.toast.updateFailed'), description: t('stockOverview.toast.tryAgain'), variant: 'destructive' })
    },
  })
  const releerExistencias = (payload: AdjustInventoryStockDto) => {
    const target = { kind: 'product' as const, id: productId }
    // Una merma también mueve el Historial y la lista de «Mermas».
    if (payload.type === 'LOSS') invalidateWasteQueries(queryClient, venueId!, target)
    else invalidateStockOverviewQueries(queryClient, venueId!, target)
  }

  // Calculate new total for preview
  const numAmount = parseFloat(amount) || 0
  let newTotal = currentStock

  // Add logic
  if (['RECEIVE', 'RETURN'].includes(action)) {
    newTotal += numAmount
  }
  // Subtract logic — merma (D4): nunca baja de 0 y una existencia negativa no se toca.
  const isLossAction = isSummaryLossAction(action)
  const lossPreview = previewAfterWaste(currentStock, numAmount)
  if (isLossAction) {
    newTotal = lossPreview.newStock
  }
  // Set logic
  if (action === 'COUNT') {
    newTotal = numAmount
  }

  // Check if unitCost is required for this action
  const requiresCost = ['RECEIVE', 'RETURN'].includes(action)
  const parsedUnitCost = unitCost ? parseFloat(unitCost) : undefined

  // For COUNT: allow 0 or any positive value. For others: require positive value
  const isValidAmount = isSummaryAmountValid(action, amount)
  const canSave = isValidAmount && (!requiresCost || parsedUnitCost !== undefined)

  const handleSave = () => {
    const qty = parseFloat(amount)
    if (isNaN(qty)) return
    // El mismo candado que apaga el botón, también aquí: una merma de 0 no puede salir.
    if (!isValidAmount) return
    if (requiresCost && !parsedUnitCost) return

    // Get supplier name from selected ID
    const selectedSupplier = suppliers.find(s => s.id === supplierId)
    const supplierName = selectedSupplier?.name || undefined

    // For COUNT: calculate delta (newTotal - currentStock) since backend treats quantity as delta
    // For other actions: send the quantity as-is (already represents delta)
    const finalQty = action === 'COUNT' ? qty - currentStock : qty

    enviado.current ??= buildSummaryAdjustment(action, finalQty, { unitCost: parsedUnitCost, supplier: supplierName })
    ajuste.mutate(enviado.current)
  }

  return (
    <Popover open onOpenChange={abierta => !abierta && onClose()}>
      <PopoverAnchor virtualRef={ancla} />
      <PopoverContent
        className="max-h-[var(--radix-popover-content-available-height)] w-80 overflow-y-auto p-4"
        data-tour="stock-edit-popover"
        data-en-duda={enDuda ? '' : undefined}
        onInteractOutside={e => {
          // El toque en su propio número la cierra ahí mismo (lo alterna su botón): cerrarla aquí también la volvería a abrir.
          if (triggerDe(fila.id)?.contains(e.target as Node)) e.preventDefault()
          // Keep popover open while an onboarding tour is active.
          // driver.js overlay clicks would otherwise close the Radix popover.
          // En duda tampoco se la lleva un toque perdido: se cierra con «Cancelar» o Escape.
          if (enDuda || document.body.classList.contains('tour-active')) {
            e.preventDefault()
          }
        }}
        onEscapeKeyDown={e => {
          if (document.body.classList.contains('tour-active')) {
            e.preventDefault()
          }
        }}
      >
        <div className="space-y-4">
          <fieldset disabled={enviando || enDuda} className="min-w-0 space-y-4">
            <div className="space-y-2" data-tour="stock-edit-action">
              <Label>{t('stockOverview.adjust.action')}</Label>
              {/* Con su `disabled`: Radix abre su menú con `pointerdown`, que un <fieldset disabled> no detiene. */}
              <Select value={action} disabled={enviando || enDuda} onValueChange={(v: any) => setAction(v)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="RECEIVE">{t('stockOverview.adjust.receive')}</SelectItem>
                  <SelectItem value="COUNT">{t('stockOverview.adjust.count')}</SelectItem>
                  <SelectItem value="DAMAGE">{t('stockOverview.adjust.damage')}</SelectItem>
                  <SelectItem value="THEFT">{t('stockOverview.adjust.theft')}</SelectItem>
                  <SelectItem value="LOSS">{t('stockOverview.adjust.loss')}</SelectItem>
                  <SelectItem value="RETURN">{t('stockOverview.adjust.return')}</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">{t('stockOverview.adjust.onHand')}</span>
              <span className="font-medium">{currentStock}</span>
            </div>

            <div className="space-y-2" data-tour="stock-edit-quantity">
              <Label>
                {action === 'COUNT'
                  ? t('stockOverview.adjust.newTotal')
                  : ['RECEIVE', 'RETURN'].includes(action)
                    ? t('stockOverview.adjust.toAdd')
                    : t('stockOverview.adjust.toSubtract')}
              </Label>
              <Input type="number" className="text-right" value={amount} onChange={e => setAmount(e.target.value)} placeholder="0" />
            </div>

            {/* For COUNT: show Diferencia. For others: show Nuevo total. En duda, ninguna: la existencia releída ya puede traer este ajuste. */}
            {enDuda ? null : action === 'COUNT' ? (
              <div className="flex justify-between text-sm pt-2 border-t">
                <span className="font-medium">{t('stockOverview.adjust.difference')}</span>
                <span className={`font-bold ${numAmount - currentStock >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                  {numAmount - currentStock >= 0 ? '+' : ''}{numAmount - currentStock}
                </span>
              </div>
            ) : (
              <div className="flex justify-between text-sm pt-2 border-t">
                <span className="font-medium">{t('stockOverview.adjust.newTotal')}</span>
                <span className="font-bold">{newTotal}</span>
              </div>
            )}

            {/* Es una vista PREVIA: todavía no se guardó nada. El texto va en futuro — el del
                resultado («quedaron registrados») sólo se usa cuando el servidor ya respondió. */}
            {isLossAction && !enDuda && lossPreview.unrecorded > 0 && (
              <p className="text-xs text-muted-foreground">{t('waste.unrecordedPreviewShort', { quantity: lossPreview.unrecorded })}</p>
            )}

            {/* Only show cost/supplier fields for RECEIVE and RETURN */}
            {['RECEIVE', 'RETURN'].includes(action) && (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-2">
                    <Label className="flex items-center gap-1">
                      {t('stockOverview.adjust.unitCost')} <span className="text-destructive">*</span>
                    </Label>
                    <Input
                      type="number"
                      placeholder="0.00"
                      value={unitCost}
                      onChange={e => setUnitCost(e.target.value)}
                      className={!unitCost ? 'border-destructive' : ''}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label className="flex items-center gap-1">
                      {t('stockOverview.adjust.supplier')} <Star className="h-3 w-3 text-blue-500 fill-blue-500" />
                    </Label>
                    <SearchableSelect
                      options={supplierOptions}
                      value={supplierId}
                      onValueChange={setSupplierId}
                      placeholder={t('stockOverview.adjust.select')}
                      searchPlaceholder={t('stockOverview.adjust.searchSupplier')}
                      emptyMessage={t('stockOverview.adjust.noSuppliers')}
                      searchThreshold={3}
                    />
                  </div>
                </div>

                {/* Show total cost when unit cost is provided */}
                {parsedUnitCost && numAmount > 0 && (
                  <div className="flex justify-between text-sm pt-2 border-t">
                    <span className="text-muted-foreground">{t('stockOverview.adjust.totalCost')}</span>
                    <span className="font-medium">${(numAmount * parsedUnitCost).toFixed(2)}</span>
                  </div>
                )}

                {!unitCost && (
                  <p className="text-xs text-destructive">{action === 'RETURN' ? t('stockOverview.adjust.costRequiredReturn') : t('stockOverview.adjust.costRequiredReceive')}</p>
                )}
              </>
            )}
          </fieldset>

          {/* Siempre a la vista: en un teléfono lo de arriba se desplaza por debajo. */}
          <div className="sticky -bottom-4 -mb-4 space-y-2 bg-popover pb-4 pt-2">
            {enDuda && <p className="text-xs text-destructive">{t('rawMaterials.messages.stockAdjustEnDuda')}</p>}
            <div className="flex justify-end gap-2">
              <Button variant="ghost" size="sm" onClick={onClose} disabled={enviando}>
                {t('stockOverview.adjust.cancel')}
              </Button>
              <Button data-tour="stock-edit-save" size="sm" onClick={handleSave} disabled={!canSave || enviando}>
                {enviando && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {t('stockOverview.adjust.save')}
              </Button>
            </div>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  )
}
