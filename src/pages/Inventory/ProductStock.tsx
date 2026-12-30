import { PermissionGate } from '@/components/PermissionGate'
import { cn } from '@/lib/utils'
import { useVerCostos } from '@/hooks/use-ver-costos'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { PageTitleWithInfo } from '@/components/PageTitleWithInfo'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useUnitTranslation } from '@/hooks/use-unit-translation'
import { getProducts } from '@/services/menu.service'
import { Product } from '@/types'
import { useQuery } from '@tanstack/react-query'
import { ColumnDef } from '@tanstack/react-table'
import { DollarSign, Package, PackageX, Search, TrendingDown } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AdjustInventoryStockDialog } from './components/AdjustInventoryStockDialog'
import { InventoryMovementsDialog } from './components/InventoryMovementsDialog'
import { includesNormalized } from '@/lib/utils'
import { NombreDeFamilia, TablaConFamilias } from './components/TablaConFamilias'
import { familiaDeProducto, filasDeExistencias, sumaDe, type FilaConFamilia } from './stockFamilies'

/**
 * ProductStock Page
 *
 * Displays products with Quantity Tracking inventory (Inventory table).
 * This is for products tracked by unit count, NOT recipe-based products.
 *
 * ✅ WORLD-CLASS 3-TIER INVENTORY ARCHITECTURE:
 * ============================================
 * 1. NO INVENTORY (trackInventory = false)
 *    - Services, digital products, classes
 *    - No stock tracking at all
 *
 * 2. QUANTITY TRACKING (trackInventory = true + inventoryMethod = 'QUANTITY')
 *    - Count-based tracking (bottles, units, pieces)
 *    - Uses Inventory table OR RawMaterial table
 *    - This page shows these products
 *
 * 3. RECIPE-BASED (trackInventory = true + inventoryMethod = 'RECIPE')
 *    - Ingredient-based tracking with FIFO costing
 *    - Uses Recipe + RawMaterial tables
 *    - NOT shown on this page
 *
 * Filter Logic (✅ WORLD-CLASS):
 * =============
 * - Filter by: product.trackInventory === true AND product.inventoryMethod === 'QUANTITY'
 * - Uses dedicated column (NOT JSON externalData)
 * - Follows Toast/Square/Shopify patterns
 *
 * See Documentation:
 * - /docs/INVENTORY_WORKFLOW.md (3-tier architecture explanation)
 * - /docs/MANUAL_INVENTORY_CONFIGURATION.md (inventoryMethod column)
 */

interface ProductWithStock extends Product {
  // Stock data from Inventory table (Simple Stock system)
  currentStock: number
  reorderPoint: number
  costPerUnit: number
  unit: string
}

type FilaStock = FilaConFamilia<ProductWithStock>

// La fila de una familia suma las existencias y los puntos de reorden de sus variantes; costo y acciones son de cada variante.
const sumarStock = (rs: ProductWithStock[]): Partial<ProductWithStock> => ({
  currentStock: sumaDe(rs, r => r.currentStock) ?? 0,
  reorderPoint: sumaDe(rs, r => r.reorderPoint) ?? 0,
})

// Stock status helper function
const getStockStatus = (currentStock: number, reorderPoint: number, t: (key: string) => string) => {
  if (currentStock === 0) {
    return {
      label: t('productStock.status.outOfStock'),
      variant: 'destructive' as const,
      className: 'bg-destructive/10 border-destructive/20 text-destructive',
    }
  }
  if (currentStock <= reorderPoint) {
    return {
      label: t('productStock.status.lowStock'),
      variant: 'outline' as const,
      className: 'bg-yellow-50 dark:bg-yellow-950/50 border-yellow-200 dark:border-yellow-800 text-yellow-800 dark:text-yellow-200',
    }
  }
  return {
    label: t('productStock.status.inStock'),
    variant: 'outline' as const,
    className: 'bg-green-50 dark:bg-green-950/50 border-green-200 dark:border-green-800 text-green-800 dark:text-green-200',
  }
}

// El estado de una familia NO sale de su suma (una talla agotada se escondería en ella): si alguna variante está en o bajo su punto
// de reorden, la familia sale «Stock Bajo»; «Sin Stock» sólo si la suma es 0.
const estadoDeFila = (item: FilaStock, t: (key: string) => string) => {
  const familia = item.__familia
  if (!familia) return getStockStatus(item.currentStock, item.reorderPoint, t)
  const algunaBaja = familia.variantes.some(v => v.currentStock <= v.reorderPoint)
  return getStockStatus(item.currentStock, algunaBaja ? Infinity : -Infinity, t)
}

export default function ProductStock() {
  const veCostos = useVerCostos()
  const { t } = useTranslation('inventory')
  const { venueId } = useCurrentVenue()
  const { formatUnitWithQuantity } = useUnitTranslation()

  const [searchQuery, setSearchQuery] = useState('')
  const [filterLowStock, setFilterLowStock] = useState(false)

  // Dialog states
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null)
  const [isAdjustStockDialogOpen, setIsAdjustStockDialogOpen] = useState(false)
  const [isMovementsDialogOpen, setIsMovementsDialogOpen] = useState(false)

  // Fetch all products (backend includes inventory relation)
  // ✅ WORLD-CLASS: Order by name (alphabetically) from backend for better performance
  const listQuery = useQuery<Product[]>({
    queryKey: ['products', venueId, 'orderBy:name'],
    queryFn: async () => {
      const data = await getProducts(venueId, { orderBy: 'name' })
      return data
    },
    enabled: !!venueId,
  })
  const { data: products = [], isLoading: isLoadingProducts } = listQuery

  // Filter and map products with Quantity Tracking inventory
  const productStockItems: ProductWithStock[] = useMemo(() => {
    // ✅ WORLD-CLASS FILTER: Based on dedicated inventoryMethod column
    // - No Inventory: trackInventory = false (services, digital products)
    // - Quantity Tracking: trackInventory = true + inventoryMethod = 'QUANTITY'
    // - Recipe-Based: trackInventory = true + inventoryMethod = 'RECIPE'
    const quantityTrackingProducts = products.filter(p => {
      // Filter: Must have quantity tracking AND inventory relation loaded
      return p.trackInventory === true && p.inventoryMethod === 'QUANTITY' && p.inventory
    })

    // Map products to include stock data from Inventory table
    // Products are already sorted by name from backend query
    return quantityTrackingProducts.map(product => {
      const inventory = product.inventory!

      return {
        ...product,
        currentStock: Number(inventory.currentStock),
        reorderPoint: Number(inventory.minimumStock),
        costPerUnit: Number(product.cost || 0),
        unit: (product.unit || 'UNIT').toUpperCase(),
      } as ProductWithStock
    })
  }, [products])

  const isLoading = isLoadingProducts

  // Apply filters (por variante: una familia aparece si alguna de sus variantes cumple)
  const filteredItems = useMemo(
    () =>
      productStockItems.filter(item => {
        const matchesSearch =
          includesNormalized(item.name ?? '', searchQuery) || includesNormalized(item.sku ?? '', searchQuery)
        const matchesLowStock = !filterLowStock || item.currentStock <= item.reorderPoint

        return matchesSearch && matchesLowStock
      }),
    [productStockItems, searchQuery, filterLowStock],
  )

  // Cada familia, UNA fila con la suma de sus variantes. Sin familias es la misma lista, objeto por objeto.
  const filas = useMemo(() => filasDeExistencias<ProductWithStock>(filteredItems, familiaDeProducto, sumarStock), [filteredItems])

  // Calculate stats
  const stats = useMemo(() => {
    const lowStockCount = filteredItems.filter(item => item.currentStock > 0 && item.currentStock <= item.reorderPoint).length

    const outOfStockCount = filteredItems.filter(item => item.currentStock === 0).length

    const totalValue = filteredItems.reduce((sum, item) => sum + item.currentStock * item.costPerUnit, 0)

    return {
      total: filteredItems.length,
      lowStock: lowStockCount,
      outOfStock: outOfStockCount,
      totalValue,
    }
  }, [filteredItems])

  // Table columns
  const columns = useMemo<ColumnDef<FilaStock, unknown>[]>(
    () => [
      {
        accessorKey: 'name',
        header: t('productStock.table.columns.product'),
        cell: ({ row }) =>
          row.original.__familia ? (
            <NombreDeFamilia familia={row.original.__familia} />
          ) : (
            <div className="flex items-center gap-2">
              <Package className="h-4 w-4 text-muted-foreground" />
              <div>
                <p className="font-medium">{row.original.name}</p>
                <p className="text-xs text-muted-foreground">SKU: {row.original.sku}</p>
              </div>
            </div>
          ),
      },
      {
        accessorKey: 'currentStock',
        header: t('productStock.table.columns.currentStock'),
        cell: ({ row }) => {
          const status = estadoDeFila(row.original, t)
          return (
            <div className="flex items-center gap-2">
              <span
                className={`font-semibold ${
                  status.className.includes('destructive')
                    ? 'text-destructive'
                    : status.className.includes('yellow')
                      ? 'text-yellow-600 dark:text-yellow-500'
                      : 'text-green-600 dark:text-green-500'
                }`}
              >
                {row.original.currentStock} {formatUnitWithQuantity(row.original.currentStock, row.original.unit)}
              </span>
            </div>
          )
        },
      },
      {
        accessorKey: 'reorderPoint',
        header: t('productStock.table.columns.reorderPoint'),
        cell: ({ row }) => (
          <span className="text-muted-foreground">
            {row.original.reorderPoint} {formatUnitWithQuantity(row.original.reorderPoint, row.original.unit)}
          </span>
        ),
      },
      {
        accessorKey: 'costPerUnit',
        header: t('productStock.table.columns.costPerUnit'),
        cell: ({ row }) =>
          row.original.__familia ? (
            <span className="text-muted-foreground">—</span>
          ) : (
            <span className="font-medium">${row.original.costPerUnit.toFixed(2)}</span>
          ),
      },
      {
        accessorKey: 'status',
        header: t('productStock.table.columns.status'),
        cell: ({ row }) => {
          const status = estadoDeFila(row.original, t)
          return (
            <Badge variant={status.variant} className={status.className}>
              {status.label}
            </Badge>
          )
        },
      },
      {
        id: 'actions',
        header: t('productStock.table.columns.actions'),
        // La fila de una familia no ajusta: cada variante se ajusta en su renglón al desplegarla.
        cell: ({ row }) =>
          row.original.__familia ? null : (
            <div className="flex items-center gap-2">
              <PermissionGate permission="inventory:update">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setSelectedProduct(row.original)
                    setIsAdjustStockDialogOpen(true)
                  }}
                >
                  {t('productStock.actions.adjustStock')}
                </Button>
              </PermissionGate>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSelectedProduct(row.original)
                  setIsMovementsDialogOpen(true)
                }}
              >
                {t('productStock.actions.viewMovements')}
              </Button>
            </div>
          ),
      },
    ],
    [t, formatUnitWithQuantity],
  )
  const columnasQueVe = useMemo(() => columns.filter(c => veCostos || !('accessorKey' in c) || c.accessorKey !== 'costPerUnit'), [columns, veCostos])

  return (
    <div className="p-6 space-y-6">
      {/* Header */}
      <div>
        <PageTitleWithInfo
          title={t('productStock.title')}
          className="text-3xl font-bold"
          tooltip={t('info.productStock', {
            defaultValue: veCostos ? 'Estado de stock por producto, alertas y valor total.' : 'Estado de stock por producto y alertas.',
          })}
        />
        <p className="text-muted-foreground">{t('productStock.subtitle')}</p>
      </div>

      {/* Stats Cards: sin leer los productos no hay 0 ni $0.00; el aviso sale en la tabla. */}
      {isLoading && (
        <div className={cn('grid grid-cols-1 gap-4', veCostos ? 'md:grid-cols-4' : 'md:grid-cols-3')}>
          {(veCostos ? [1, 2, 3, 4] : [1, 2, 3]).map(i => (
            <Skeleton key={i} className="h-24" />
          ))}
        </div>
      )}
      {listQuery.data !== undefined && (
      <div className={cn('grid grid-cols-1 gap-4', veCostos ? 'md:grid-cols-4' : 'md:grid-cols-3')}>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">{t('productStock.stats.totalProducts')}</CardTitle>
            <Package className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{stats.total}</div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">{t('productStock.stats.lowStock')}</CardTitle>
            <TrendingDown className="h-4 w-4 text-yellow-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-yellow-600">{stats.lowStock}</div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">{t('productStock.stats.outOfStock')}</CardTitle>
            <PackageX className="h-4 w-4 text-destructive" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-destructive">{stats.outOfStock}</div>
          </CardContent>
        </Card>

        {veCostos && <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">{t('productStock.stats.totalValue')}</CardTitle>
            <DollarSign className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">${stats.totalValue.toFixed(2)}</div>
          </CardContent>
        </Card>}
      </div>
      )}

      {/* Search and Filters */}
      <div className="flex items-center gap-4">
        <div className="relative flex-1">
          <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder={t('productStock.searchPlaceholder')}
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            className="pl-8"
          />
        </div>
        <Button variant={filterLowStock ? 'default' : 'outline'} onClick={() => setFilterLowStock(!filterLowStock)}>
          {t('productStock.stats.lowStock')}
        </Button>
      </div>

      {/* Data Table */}
      <div className="rounded-md border bg-card">
        <TablaConFamilias<ProductWithStock> query={listQuery} isLoading={isLoading} columns={columnasQueVe} data={filas} conFiltro={searchQuery !== '' || filterLowStock} />
      </div>

      {/* Dialogs */}
      <AdjustInventoryStockDialog open={isAdjustStockDialogOpen} onOpenChange={setIsAdjustStockDialogOpen} product={selectedProduct} />

      <InventoryMovementsDialog open={isMovementsDialogOpen} onOpenChange={setIsMovementsDialogOpen} product={selectedProduct} />
    </div>
  )
}
