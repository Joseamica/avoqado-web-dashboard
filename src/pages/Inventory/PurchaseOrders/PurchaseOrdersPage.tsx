import { useMemo, useState, useCallback, useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { isAxiosError } from 'axios'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useDebounce } from '@/hooks/useDebounce'
import { useVerCostos } from '@/hooks/use-ver-costos'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { hoyParaArchivo } from '@/lib/diasDeNegocio'
import { FeatureGate } from '@/components/billing/FeatureGate'
import { useAuth } from '@/context/AuthContext'
import { useSocket } from '@/context/SocketContext'
import {
  purchaseOrderService,
  PurchaseOrder,
  PurchaseOrderStatus,
  PurchaseOrderFilters,
  getStatusBadgeColor,
  formatPrice,
} from '@/services/purchaseOrder.service'
import { supplierService } from '@/services/supplier.service'
import { StaffRole } from '@/types'
import DataTable from '@/components/data-table'
import { SummaryQueryBoundary } from '@/components/SummaryQueryBoundary'
import { falloDeCarga } from '@/lib/falloDeCarga'
import { esSinPermiso } from '@/lib/reintentoSinPermiso'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { FilterPill } from '@/components/filters/FilterPill'
import { CheckboxFilterContent } from '@/components/filters/CheckboxFilterContent'
import { ColumnCustomizer } from '@/components/filters/ColumnCustomizer'
import { DateFilterContent, type DateFilter } from '@/components/filters/DateFilterContent'
import { RangeFilterContent } from '@/components/filters/RangeFilterContent'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Plus, Search, MoreVertical, Pencil, Trash2, Eye, X, Copy, FileText, FileSpreadsheet, HelpCircle } from 'lucide-react'
import { useToast } from '@/hooks/use-toast'
import type { ColumnDef } from '@tanstack/react-table'
import { PurchaseOrderWizard } from './components/PurchaseOrderWizard'
import { PurchaseOrderOpening } from './components/PurchaseOrderOpening'
import { StandaloneInvoicesSection } from './components/StandaloneInvoicesSection'
import { usePurchaseOrderTour } from '@/hooks/usePurchaseOrderTour'
import { TourDiscoveryBanner } from '@/components/onboarding/TourDiscoveryBanner'
import { includesNormalized } from '@/lib/utils'
import { leerNumero } from '@/utils/leerNumero'
import { accionesDeLaLista, datosParaDuplicar, puedeEditarRenglones } from './duplicarOrden'
import { csvDeLaOrden } from './csvDeLaOrden'
import { cumpleFiltroDeFecha, diaDeLaOrden, formatoDelDia } from './fechasDeLaOrden'
import { zonaValida } from '@/utils/datetime'

type OrderListRow = Omit<PurchaseOrder, 'items'> & { items?: PurchaseOrder['items']; _count?: { items: number } }
type OrdersResponse = { data?: OrderListRow[]; pendingCount?: number; pagination?: { page: number; pageSize: number; total: number } }

const lineCount = (order: OrderListRow) => order._count?.items ?? order.items?.length ?? 0

export default function PurchaseOrdersPage() {
  const { t } = useTranslation(['purchaseOrders', 'common', 'inventory'])
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const pendingRequested = searchParams.get('pendientes') === '1'
  const [pendingPage, setPendingPage] = useState(1)
  const [pendingUnavailable, setPendingUnavailable] = useState(false)
  const queryClient = useQueryClient()
  const { venue, fullBasePath } = useCurrentVenue()
  const zona = zonaValida(venue?.timezone)
  const { staffInfo } = useAuth()
  const { socket } = useSocket()
  const { toast } = useToast()
  // D43 (Codex r2, filtros): un límite que no se puede leer («1,500») no se aplica a medias: avisa y deja el filtro como estaba.
  const rangoLegible = (range: { min: string; max: string }) => {
    const legible = [range.min, range.max].every(v => !v?.trim() || leerNumero(v) !== null)
    if (!legible) toast({ description: t('validation.unreadableNumber'), variant: 'destructive' })
    return legible
  }
  const isSuperAdmin = staffInfo?.role === StaffRole.SUPERADMIN
  const { start: startPurchaseOrderTour } = usePurchaseOrderTour()

  // Filters state
  const [orderNumberFilter, setOrderNumberFilter] = useState('')
  const [selectedStatuses, setSelectedStatuses] = useState<PurchaseOrderStatus[]>([])
  const [selectedSuppliers, setSelectedSuppliers] = useState<string[]>([])
  const [searchTerm, setSearchTerm] = useState('')
  const [isSearchOpen, setIsSearchOpen] = useState(false)
  const [dateFilter, setDateFilter] = useState<DateFilter | null>(null)
  const [deliveryDateFilter, setDeliveryDateFilter] = useState<DateFilter | null>(null)
  const [totalRange, setTotalRange] = useState<{ min: string; max: string } | null>(null)
  const [itemsRange, setItemsRange] = useState<{ min: number; max: number } | null>(null)
  const debouncedSearchTerm = useDebounce(searchTerm, 300)
  const debouncedOrderNumber = useDebounce(orderNumberFilter, 300)

  // Column visibility state
  const [hiddenColumns, setHiddenColumns] = useState<string[]>([])

  // Delete confirmation state
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false)
  const [poToDelete, setPoToDelete] = useState<OrderListRow | null>(null)

  // Wizard state: «Nueva orden», y «Editar» / «Duplicar» de la fila, que abren con la orden leída otra vez por su id
  const [wizardOpen, setWizardOpen] = useState(false)
  const veCostos = useVerCostos()
  const [apertura, setApertura] = useState<{ accion: 'editar' | 'duplicar'; orderId: string }>()

  const filters: PurchaseOrderFilters = useMemo(
    () => ({
      ...(selectedStatuses.length > 0 && { status: selectedStatuses }),
      ...(debouncedSearchTerm && { search: debouncedSearchTerm }),
    }),
    [selectedStatuses, debouncedSearchTerm],
  )

  const venueId = venue?.id
  const showPending = !!venueId && !pendingUnavailable
  const pendingOnly = pendingRequested && showPending
  const historyQuery = useQuery<OrdersResponse>({
    queryKey: ['purchase-orders', venueId, filters],
    queryFn: () => purchaseOrderService.getPurchaseOrders(venueId!, filters),
    enabled: !!venueId && !pendingOnly,
    placeholderData: (previous, previousQuery) => (previousQuery?.queryKey[1] === venueId ? previous : undefined),
  })
  const pendingQuery = useQuery<OrdersResponse>({
    queryKey: pendingOnly
      ? ['purchase-orders', venueId, 'pending-page', pendingPage, debouncedSearchTerm]
      : ['purchase-orders', venueId, 'pending-count'],
    queryFn: async () => {
      try {
        return await purchaseOrderService.getPendingPurchaseOrders(
          venueId!,
          pendingOnly ? { page: pendingPage, search: debouncedSearchTerm } : { countOnly: true },
        )
      } catch (error) {
        const response = isAxiosError(error) ? error.response : undefined
        // El router anterior trata «pending» como un purchaseOrderId y lo rechaza al validar el CUID.
        if (
          response?.status === 404 ||
          (response?.status === 400 && response.data?.message === 'Error de validación: El identificador no es válido')
        ) {
          setPendingUnavailable(true)
        }
        throw error
      }
    },
    enabled: showPending,
    placeholderData: (previous, previousQuery) =>
      pendingOnly && previousQuery?.queryKey[1] === venueId && previousQuery.queryKey[2] === 'pending-page' ? previous : undefined,
    // A socket follows the signed-in venue, which can differ from the open page.
    refetchInterval: query => (showPending && query.state.status === 'success' ? 5_000 : false),
    retry: false,
  })
  const listQuery = pendingOnly ? pendingQuery : historyQuery
  const { data: purchaseOrders, isLoading } = listQuery
  const pendingCount = pendingQuery.data?.pendingCount
  const pendingForbidden = esSinPermiso(pendingQuery.error)
  useEffect(() => {
    if (!venueId || !socket) return
    const refresh = async () => {
      const queryKey = ['purchase-orders', venueId]
      await queryClient.cancelQueries({ queryKey })
      await queryClient.invalidateQueries({ queryKey })
    }
    const onOrderUpdated = (event?: { venueId: string }) => {
      if (event?.venueId === venueId) void refresh()
    }
    socket.on('auto_reorder_order_updated', onOrderUpdated)
    socket.on('connect', refresh)
    return () => {
      socket.off('auto_reorder_order_updated', onOrderUpdated)
      socket.off('connect', refresh)
    }
  }, [venueId, socket, queryClient])
  const pagination = purchaseOrders?.pagination
  const pendingPages = Math.max(1, Math.ceil((pagination?.total ?? 0) / (pagination?.pageSize ?? 20)))
  useEffect(() => {
    if (pendingOnly && pagination && !listQuery.isPlaceholderData && pendingPage > pendingPages) setPendingPage(pendingPages)
  }, [pendingOnly, pagination, listQuery.isPlaceholderData, pendingPage, pendingPages])
  useEffect(() => setPendingPage(1), [venueId, pendingOnly, debouncedSearchTerm])

  // Fetch suppliers for filter
  const suppliersQuery = useQuery({
    queryKey: ['suppliers', venue?.id],
    queryFn: () => supplierService.getSuppliers(venue!.id),
    enabled: !!venue,
  })
  const { data: suppliers } = suppliersQuery

  // Apply filters in frontend
  const filteredPurchaseOrders = useMemo(() => {
    let orders = purchaseOrders?.data || []
    if (pendingOnly) return orders.filter((po: OrderListRow) => po.autoGenerated && po.status === PurchaseOrderStatus.DRAFT)

    // General search filter (searches across multiple fields)
    if (debouncedSearchTerm) {
      orders = orders.filter(po => {
        return (
          includesNormalized(po.orderNumber ?? '', debouncedSearchTerm) ||
          includesNormalized(po.supplier?.name ?? '', debouncedSearchTerm) ||
          (veCostos && po.total?.toString().includes(debouncedSearchTerm)) ||
          includesNormalized(po.status ?? '', debouncedSearchTerm) ||
          includesNormalized(po.notes ?? '', debouncedSearchTerm)
        )
      })
    }

    // Order number filter
    if (debouncedOrderNumber) {
      orders = orders.filter(po => includesNormalized(po.orderNumber ?? '', debouncedOrderNumber))
    }

    // Supplier filter
    if (selectedSuppliers.length > 0) {
      orders = orders.filter(po => selectedSuppliers.includes(po.supplier.id))
    }

    // Fecha de orden y de entrega: el día que enseña la lista, en la zona del negocio (D48, Codex r1 #5).
    if (dateFilter) orders = orders.filter(po => cumpleFiltroDeFecha(po.orderDate, dateFilter, zona))
    if (deliveryDateFilter) orders = orders.filter(po => cumpleFiltroDeFecha(po.expectedDeliveryDate, deliveryDateFilter, zona))

    // Total range filter
    if (veCostos && totalRange) {
      orders = orders.filter(po => {
        const total = parseFloat(po.total)
        // D43 (Codex r1 #8): «1,500» ya no filtra con 1; un límite que no se puede leer ni siquiera se aplica (`aplicarRango`).
        const min = (totalRange.min ? leerNumero(totalRange.min) : null) ?? -Infinity
        const max = (totalRange.max ? leerNumero(totalRange.max) : null) ?? Infinity
        return total >= min && total <= max
      })
    }

    // Items count range filter
    if (itemsRange) {
      orders = orders.filter(po => {
        const itemCount = lineCount(po)
        const min = itemsRange.min ?? -Infinity
        const max = itemsRange.max ?? Infinity
        return itemCount >= min && itemCount <= max
      })
    }

    return orders
  }, [
    purchaseOrders?.data,
    pendingOnly,
    debouncedSearchTerm,
    debouncedOrderNumber,
    selectedSuppliers,
    dateFilter,
    deliveryDateFilter,
    totalRange,
    itemsRange,
    zona,
    veCostos,
  ])

  // Delete mutation
  const deleteMutation = useMutation({
    networkMode: 'always',
    retry: false,
    mutationFn: (poId: string) => purchaseOrderService.cancelPurchaseOrder(venue!.id, poId, 'Deleted by admin'),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['purchase-orders'] })
      toast({ description: t('delete.success') })
      setDeleteDialogOpen(false)
      setPoToDelete(null)
    },
    onError: error => {
      const offline = isAxiosError(error) && error.code === 'ERR_INTERNET_DISCONNECTED'
      toast({ description: t(offline ? 'common:errors.offline' : 'delete.error'), variant: 'destructive' })
    },
  })

  // Status filter options
  const statusOptions = useMemo(
    () => [
      { value: PurchaseOrderStatus.DRAFT, label: t('statuses.DRAFT') },
      { value: PurchaseOrderStatus.PENDING_APPROVAL, label: t('statuses.PENDING_APPROVAL') },
      { value: PurchaseOrderStatus.REJECTED, label: t('statuses.REJECTED') },
      { value: PurchaseOrderStatus.APPROVED, label: t('statuses.APPROVED') },
      { value: PurchaseOrderStatus.SENT, label: t('statuses.SENT') },
      { value: PurchaseOrderStatus.CONFIRMED, label: t('statuses.CONFIRMED') },
      { value: PurchaseOrderStatus.SHIPPED, label: t('statuses.SHIPPED') },
      { value: PurchaseOrderStatus.PARTIAL, label: t('statuses.PARTIAL') },
      { value: PurchaseOrderStatus.RECEIVED, label: t('statuses.RECEIVED') },
      { value: PurchaseOrderStatus.CANCELLED, label: t('statuses.CANCELLED') },
    ],
    [t],
  )

  // Supplier filter options
  const supplierOptions = useMemo(() => (suppliers?.data || []).map(s => ({ value: s.id, label: s.name })), [suppliers])

  // Helper to get display label for date filters
  const getDateFilterLabel = useCallback(
    (filter: DateFilter | null) => {
      if (!filter) return null
      switch (filter.operator) {
        case 'last': {
          const unitLabels: Record<string, string> = {
            hours: t('filters.dateUnits.hours', { defaultValue: 'horas' }),
            days: t('filters.dateUnits.days', { defaultValue: 'días' }),
            weeks: t('filters.dateUnits.weeks', { defaultValue: 'semanas' }),
            months: t('filters.dateUnits.months', { defaultValue: 'meses' }),
          }
          return `${t('filters.dateLabels.last', { defaultValue: 'Últimos' })} ${filter.value} ${unitLabels[filter.unit || 'days']}`
        }
        case 'before':
          return `${t('filters.dateLabels.before', { defaultValue: 'Antes de' })} ${filter.value}`
        case 'after':
          return `${t('filters.dateLabels.after', { defaultValue: 'Después de' })} ${filter.value}`
        case 'between':
          return `${filter.value} - ${filter.value2}`
        case 'on':
          return `${t('filters.dateLabels.on', { defaultValue: 'En' })} ${filter.value}`
        default:
          return null
      }
    },
    [t],
  )

  // Helper to get display label for multi-select filters
  const getFilterDisplayLabel = useCallback(
    (selectedValues: string[], options: { value: string; label: string }[]) => {
      if (selectedValues.length === 0) return null
      if (selectedValues.length === 1) {
        return options.find(o => o.value === selectedValues[0])?.label || null
      }
      return `${selectedValues.length} ${t('filters.selected', { defaultValue: 'seleccionados' })}`
    },
    [t],
  )

  // Handlers
  const handleDeleteClick = useCallback((po: OrderListRow) => {
    setPoToDelete(po)
    setDeleteDialogOpen(true)
  }, [])

  const handleDeleteConfirm = useCallback(() => {
    if (poToDelete) {
      deleteMutation.mutate(poToDelete.id)
    }
  }, [poToDelete, deleteMutation])

  const handleRowClick = useCallback(
    (po: OrderListRow) => {
      navigate(`${fullBasePath}/inventory/purchase-orders/${po.id}`)
    },
    [navigate, fullBasePath],
  )

  const handleCreateClick = useCallback(() => {
    setWizardOpen(true)
  }, [])

  /** La orden con sus renglones: la fila de «Por enviar» no los trae, y entonces los totales también son los recién leídos. */
  const conRenglones = useCallback(
    async (po: OrderListRow): Promise<PurchaseOrder | undefined> => {
      if (po.items) return po as PurchaseOrder
      try {
        const response = await purchaseOrderService.getPurchaseOrder(venue!.id, po.id)
        return response.data
      } catch {
        toast({ description: t('autoReview.reload'), variant: 'destructive' })
      }
    },
    [venue, toast, t],
  )

  // Nada se arma con la fila de la lista: el asistente lee la orden vigente por su id (D8, hz:b269897f:D8).
  const handleDuplicate = useCallback((po: OrderListRow) => setApertura({ accion: 'duplicar', orderId: po.id }), [])
  const handleEdit = useCallback((po: OrderListRow) => setApertura({ accion: 'editar', orderId: po.id }), [])

  const handleSaveAsPDF = useCallback(
    async (po: OrderListRow) => {
      try {
        const blob = await purchaseOrderService.generatePDF(venue!.id, po.id)
        const url = URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.href = url
        link.download = `orden-compra-${po.orderNumber}.pdf`
        link.click()
        URL.revokeObjectURL(url)
        toast({ description: t('actions.pdfDownloaded', { defaultValue: 'PDF descargado' }) })
      } catch (_error) {
        toast({
          description: t('actions.pdfError', { defaultValue: 'Error al generar PDF' }),
          variant: 'destructive',
        })
      }
    },
    [t, toast, venue],
  )

  const handleSaveAsCSV = useCallback(
    async (po: OrderListRow) => {
      const orden = await conRenglones(po)
      if (!orden) return
      // `total` vacío: le quitaron «Ver costos» mientras se pedía (hz:e255fb63:D1).
      const csvContent = csvDeLaOrden(orden, orden.items, t('closeRemaining.closedColumn'), veCostos && orden.total != null)

      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `PO-${po.orderNumber}-${hoyParaArchivo(zona)}.csv`
      link.click()
      URL.revokeObjectURL(url)
      toast({ description: t('actions.csvDownloaded', { defaultValue: 'CSV descargado' }) })
    },
    [t, toast, conRenglones, zona, veCostos],
  )

  // Columns definition
  const columns = useMemo<ColumnDef<OrderListRow>[]>(
    () => [
      {
        id: 'orderNumber',
        accessorKey: 'orderNumber',
        header: t('columns.orderNumber'),
        cell: ({ row }) => (
          <div className="flex items-center font-medium">
            {row.original.orderNumber}
            {row.original.autoGenerated && (
              <Badge variant="outline" className="ml-2 text-[10px]">
                {t('autoReorder.autoBadge', { ns: 'inventory' })}
              </Badge>
            )}
          </div>
        ),
      },
      {
        id: 'supplier',
        accessorKey: 'supplier.name',
        header: t('columns.supplier'),
        cell: ({ row }) => (
          <div>
            <div className="font-medium">{row.original.supplier.name}</div>
            {row.original.supplier.contactName && <div className="text-sm text-muted-foreground">{row.original.supplier.contactName}</div>}
          </div>
        ),
      },
      {
        id: 'items',
        accessorFn: lineCount,
        header: t('columns.items'),
        cell: ({ row }) => <div className="text-sm">{t('items.count', { count: lineCount(row.original) })}</div>,
      },
      ...(veCostos
        ? ([
            {
              id: 'total',
              accessorKey: 'total',
              header: t('columns.total'),
              cell: ({ row }) => <div className="font-medium">{formatPrice(row.original.total)}</div>,
            },
          ] satisfies ColumnDef<OrderListRow>[])
        : []),
      {
        id: 'status',
        accessorKey: 'status',
        header: t('columns.status'),
        cell: ({ row }) => {
          const { variant, className } = getStatusBadgeColor(row.original.status)
          const email = row.original.autoReorderReview
          const emailState = email?.state
          return (
            <div>
              <Badge variant={variant} className={className}>
                {row.original.autoGenerated && row.original.status === PurchaseOrderStatus.DRAFT
                  ? t('autoReview.pending')
                  : t(`statuses.${row.original.status}`)}
              </Badge>
              {emailState && emailState !== 'PENDING' && (emailState === 'SENT' || row.original.status === PurchaseOrderStatus.SENT) && (
                <div className="mt-1 text-sm text-muted-foreground">
                  {emailState === 'SENDING'
                    ? t('autoReview.sending')
                    : emailState === 'SENT'
                      ? t('autoReview.emailSent')
                      : email?.state === 'FAILED' && email.uncertain
                        ? t('autoReview.emailUncertain')
                        : t('autoReview.emailFailed')}
                </div>
              )}
            </div>
          )
        },
      },
      {
        id: 'orderDate',
        accessorKey: 'orderDate',
        header: t('columns.orderDate'),
        cell: ({ row }) => <div className="text-sm">{formatoDelDia(diaDeLaOrden(row.original.orderDate, zona))}</div>,
      },
      {
        id: 'expectedDeliveryDate',
        accessorKey: 'expectedDeliveryDate',
        header: t('columns.expectedDeliveryDate'),
        cell: ({ row }) => <div className="text-sm">{formatoDelDia(diaDeLaOrden(row.original.expectedDeliveryDate, zona))}</div>,
      },
      {
        id: 'actions',
        header: t('common:actions'),
        cell: ({ row }) => {
          const po = row.original
          const { editar: canEdit, eliminar: canDelete } = accionesDeLaLista(po)

          return (
            <div className="flex items-center gap-2">
              <DropdownMenu>
                <DropdownMenuTrigger asChild onClick={e => e.stopPropagation()}>
                  <Button variant="ghost" size="icon">
                    <MoreVertical className="h-4 w-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem
                    onClick={e => {
                      e.stopPropagation()
                      handleRowClick(po)
                    }}
                  >
                    <Eye className="mr-2 h-4 w-4" />
                    {t('actions.details', { defaultValue: 'Detalles' })}
                  </DropdownMenuItem>
                  {/* Duplicar y el PDF llevan los precios de compra. */}
                  {veCostos && <DropdownMenuItem
                    onClick={e => {
                      e.stopPropagation()
                      handleDuplicate(po)
                    }}
                  >
                    <Copy className="mr-2 h-4 w-4" />
                    {t('actions.duplicate')}
                  </DropdownMenuItem>}
                  {veCostos && <DropdownMenuItem
                    onClick={e => {
                      e.stopPropagation()
                      void handleSaveAsPDF(po)
                    }}
                  >
                    <FileText className="mr-2 h-4 w-4" />
                    {t('actions.saveAsPDF')}
                  </DropdownMenuItem>}
                  <DropdownMenuItem
                    onClick={e => {
                      e.stopPropagation()
                      void handleSaveAsCSV(po)
                    }}
                  >
                    <FileSpreadsheet className="mr-2 h-4 w-4" />
                    {t('actions.saveAsCSV')}
                  </DropdownMenuItem>

                  {isSuperAdmin && (
                    <>
                      <DropdownMenuSeparator />
                      {veCostos && canEdit && (
                        <DropdownMenuItem
                          onClick={e => {
                            e.stopPropagation()
                            handleEdit(po)
                          }}
                        >
                          <Pencil className="mr-2 h-4 w-4" />
                          {t('common:edit')}
                        </DropdownMenuItem>
                      )}
                      {canDelete && (
                        <DropdownMenuItem
                          onClick={e => {
                            e.stopPropagation()
                            handleDeleteClick(po)
                          }}
                          className="text-destructive"
                        >
                          <Trash2 className="mr-2 h-4 w-4" />
                          {t('common:delete')}
                        </DropdownMenuItem>
                      )}
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          )
        },
      },
    ],
    [t, isSuperAdmin, handleDeleteClick, handleRowClick, handleDuplicate, handleEdit, handleSaveAsPDF, handleSaveAsCSV, zona, veCostos],
  )

  // Filter visible columns
  const visibleColumns = useMemo(() => {
    return columns.filter(col => !hiddenColumns.includes(col.id || ''))
  }, [columns, hiddenColumns])

  // Available columns for customizer
  const availableColumns = useMemo(() => {
    return columns.map(col => ({
      id: col.id || '',
      label: typeof col.header === 'string' ? col.header : col.id || '',
      visible: !hiddenColumns.includes(col.id || ''),
    }))
  }, [columns, hiddenColumns])

  return (
    <FeatureGate feature="INVENTORY_TRACKING">
      <div className="p-6 space-y-3">
        {/* Discovery banner for first-time admins — dismissable */}
        {veCostos && <TourDiscoveryBanner
          storageKey="inventory-purchase-orders"
          title={t('tourPurchaseOrder.discoveryBanner.title', {
            defaultValue: '🎓 ¿Cómo pedir mercancía a un proveedor?',
          })}
          description={t('tourPurchaseOrder.discoveryBanner.description', {
            defaultValue: 'Las órdenes de compra alimentan tu inventario y el costo real de cada receta. Te guiamos paso a paso.',
          })}
          ctaLabel={t('tour.discoveryBanner.cta', { defaultValue: 'Ver tour guiado' })}
          onStart={startPurchaseOrderTour}
        />}

        {/* Header */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold">{t('title')}</h1>
            <p className="text-muted-foreground">{t('subtitle')}</p>
          </div>
          <div className="flex items-center gap-2">
            {veCostos && <Button variant="outline" size="sm" onClick={startPurchaseOrderTour} className="gap-1.5">
              <HelpCircle className="h-4 w-4" />
              <span className="hidden sm:inline">{t('tourPurchaseOrder.launchButton', { defaultValue: '¿Cómo crear una orden?' })}</span>
            </Button>}
            {veCostos && <Button onClick={handleCreateClick} data-tour="po-new-btn">
              <Plus className="mr-2 h-4 w-4" />
              {t('create')}
            </Button>}
          </div>
        </div>

        {/* Filters - All in one row */}
        <div className="flex flex-wrap items-center gap-3">
          {/* Expandable Search */}
          <div className="relative flex items-center">
            {isSearchOpen ? (
              <div className="flex items-center gap-1 animate-in fade-in slide-in-from-left-2 duration-200">
                <div className="relative">
                  <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    placeholder={t('search.placeholder')}
                    value={searchTerm}
                    onChange={e => { setSearchTerm(e.target.value); setPendingPage(1) }}
                    onKeyDown={e => {
                      if (e.key === 'Escape') {
                        if (!searchTerm) setIsSearchOpen(false)
                      }
                    }}
                    className="h-8 w-[200px] pl-8 pr-8 text-sm rounded-full"
                    autoFocus
                  />
                  {searchTerm && (
                    <button
                      onClick={() => { setSearchTerm(''); setPendingPage(1) }}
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
                    setSearchTerm('')
                    setPendingPage(1)
                    setIsSearchOpen(false)
                  }}
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
            ) : (
              <Button
                variant={searchTerm ? 'secondary' : 'ghost'}
                size="icon"
                className="h-8 w-8 rounded-full"
                onClick={() => setIsSearchOpen(true)}
              >
                <Search className="h-4 w-4" />
                {searchTerm && <span className="sr-only">{t('filters.searchActive')}</span>}
              </Button>
            )}
            {/* Active search indicator dot */}
            {searchTerm && !isSearchOpen && <span className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-primary" />}
          </div>

          {showPending && (
            <Button
              variant={pendingOnly ? 'secondary' : 'outline'}
              className="rounded-full"
              size="sm"
              aria-pressed={pendingOnly}
              onClick={() => {
                const params = new URLSearchParams(searchParams)
                if (pendingOnly) params.delete('pendientes')
                else params.set('pendientes', '1')
                setSearchParams(params)
              }}
            >
              {pendingCount == null ? t('autoReview.pending') : t('autoReview.filter', { count: pendingCount })}
            </Button>
          )}
          {!pendingOnly && <>
          {/* Order Number Filter */}
          <FilterPill
            label={t('columns.orderNumber')}
            activeValue={orderNumberFilter}
            isActive={!!orderNumberFilter}
            onClear={() => setOrderNumberFilter('')}
          >
            <div className="w-[280px] p-4">
              <h4 className="font-medium text-sm mb-3">{t('columns.orderNumber')}</h4>
              <Input
                value={orderNumberFilter}
                onChange={e => setOrderNumberFilter(e.target.value)}
                placeholder={t('search.placeholder', { defaultValue: 'Buscar...' })}
                autoFocus
              />
            </div>
          </FilterPill>

          {/* Supplier filter */}
          <FilterPill
            label={t('filters.supplier')}
            activeValue={getFilterDisplayLabel(selectedSuppliers, supplierOptions)}
            isActive={selectedSuppliers.length > 0}
            onClear={() => setSelectedSuppliers([])}
          >
            <CheckboxFilterContent
              title={t('filters.supplier')}
              options={supplierOptions}
              fuente={suppliersQuery}
              selectedValues={selectedSuppliers}
              onApply={setSelectedSuppliers}
            />
          </FilterPill>

          {/* Items Count Range Filter */}
          <FilterPill
            label={t('columns.items')}
            activeValue={itemsRange ? `${itemsRange.min || '0'} - ${itemsRange.max || '∞'}` : undefined}
            isActive={itemsRange !== null}
            onClear={() => setItemsRange(null)}
          >
            <RangeFilterContent
              title={`${t('filters.filterBy', { defaultValue: 'Filtrar por' })}: ${t('columns.items').toLowerCase()}`}
              // D43 (Codex r3 #7): el máximo vacío se guarda como Infinity; al reabrir vuelve vacío, no como «Infinity» que el lector rechaza.
              currentRange={
                itemsRange
                  ? { min: itemsRange.min?.toString() || '', max: Number.isFinite(itemsRange.max) ? String(itemsRange.max) : '' }
                  : null
              }
              onApply={range => {
                if (!range) {
                  setItemsRange(null)
                } else if (rangoLegible(range)) {
                  setItemsRange({
                    min: (range.min ? leerNumero(range.min) : null) ?? 0,
                    max: (range.max ? leerNumero(range.max) : null) ?? Infinity,
                  })
                }
              }}
              placeholder="0"
            />
          </FilterPill>

          {/* Total Range Filter */}
          {veCostos && <FilterPill
            label={t('columns.total')}
            activeValue={totalRange ? `$${totalRange.min || '0'} - $${totalRange.max || '∞'}` : undefined}
            isActive={totalRange !== null}
            onClear={() => setTotalRange(null)}
          >
            <RangeFilterContent
              title={`${t('filters.filterBy', { defaultValue: 'Filtrar por' })}: ${t('columns.total').toLowerCase()}`}
              currentRange={totalRange}
              onApply={range => {
                if (!range || rangoLegible(range)) setTotalRange(range)
              }}
              prefix="$"
              placeholder="0.00"
            />
          </FilterPill>}

          {/* Status filter */}
          <FilterPill
            label={t('filters.status')}
            activeValue={getFilterDisplayLabel(selectedStatuses as string[], statusOptions)}
            isActive={selectedStatuses.length > 0}
            onClear={() => setSelectedStatuses([])}
          >
            <CheckboxFilterContent
              title={t('filters.status')}
              options={statusOptions}
              selectedValues={selectedStatuses as string[]}
              onApply={values => setSelectedStatuses(values as PurchaseOrderStatus[])}
            />
          </FilterPill>

          {/* Date Filter Pill */}
          <FilterPill
            label={t('columns.orderDate')}
            activeValue={getDateFilterLabel(dateFilter)}
            isActive={dateFilter !== null}
            onClear={() => setDateFilter(null)}
          >
            <DateFilterContent
              title={`${t('filters.filterBy', { defaultValue: 'Filtrar por' })}: ${t('columns.orderDate').toLowerCase()}`}
              currentFilter={dateFilter}
              onApply={setDateFilter}
            />
          </FilterPill>

          {/* Expected Delivery Date Filter */}
          <FilterPill
            label={t('columns.expectedDeliveryDate')}
            activeValue={getDateFilterLabel(deliveryDateFilter)}
            isActive={deliveryDateFilter !== null}
            onClear={() => setDeliveryDateFilter(null)}
          >
            <DateFilterContent
              title={`${t('filters.filterBy', { defaultValue: 'Filtrar por' })}: ${t('columns.expectedDeliveryDate').toLowerCase()}`}
              currentFilter={deliveryDateFilter}
              onApply={setDeliveryDateFilter}
            />
          </FilterPill>

          {/* Clear all filters */}
          {(orderNumberFilter ||
            selectedStatuses.length > 0 ||
            selectedSuppliers.length > 0 ||
            searchTerm ||
            dateFilter ||
            deliveryDateFilter ||
            totalRange ||
            itemsRange) && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setOrderNumberFilter('')
                setSelectedStatuses([])
                setSelectedSuppliers([])
                setSearchTerm('')
                setIsSearchOpen(false)
                setDateFilter(null)
                setDeliveryDateFilter(null)
                setTotalRange(null)
                setItemsRange(null)
              }}
            >
              {t('filters.clearAll')}
            </Button>
          )}

          </>}
          <div className="flex-1" />

          {/* Column customizer */}
          <ColumnCustomizer
            columns={availableColumns}
            onApply={visibleColumnIds => {
              const allColumnIds = columns.map(col => col.id || '')
              const hidden = allColumnIds.filter(id => !visibleColumnIds.includes(id))
              setHiddenColumns(hidden)
            }}
          />
        </div>

        {showPending && !pendingOnly && falloDeCarga(pendingQuery) && (
          <SummaryQueryBoundary
            isError
            message={pendingForbidden ? t('common:loadFailure.forbidden') : t('autoReview.pendingLoadError')}
            retryLabel={t('common:retry')}
            onRetry={pendingForbidden ? undefined : () => void pendingQuery.refetch()}
          >
            {null}
          </SummaryQueryBoundary>
        )}
        {/* Table */}
        <DataTable<OrderListRow>
          query={listQuery}
          columns={visibleColumns}
          data={filteredPurchaseOrders}
          rowCount={filteredPurchaseOrders.length}
          pagination={pendingOnly ? { pageIndex: 0, pageSize: pagination?.pageSize ?? 20 } : undefined}
          isLoading={isLoading}
          hidePagination={pendingOnly}
          onRowClick={handleRowClick}
        />

        {pendingOnly && pendingPages > 1 && (
          <div className="flex flex-wrap items-center justify-end gap-3">
            <Button
              variant="outline"
              size="sm"
              disabled={pendingPage <= 1 || listQuery.isFetching}
              onClick={() => setPendingPage(pendingPage - 1)}
            >
              {t('common:previous')}
            </Button>
            <span className="text-sm text-muted-foreground">
              {t('autoReview.page', { page: pendingPage, pages: pendingPages, count: pagination?.total ?? 0 })}
            </span>
            <Button
              variant="outline"
              size="sm"
              disabled={pendingPage >= pendingPages || listQuery.isFetching}
              onClick={() => setPendingPage(pendingPage + 1)}
            >
              {t('common:next')}
            </Button>
          </div>
        )}

        {/* Delete confirmation dialog */}
        <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{t('delete.confirm.title')}</AlertDialogTitle>
              <AlertDialogDescription>{t('delete.confirm.description', { orderNumber: poToDelete?.orderNumber })}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{t('common:cancel')}</AlertDialogCancel>
              <Button variant="destructive" onClick={handleDeleteConfirm} disabled={deleteMutation.isPending}>
                {t('delete.confirm.action')}
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        {/* Fase 2 de la factura: las que llegaron SIN orden. */}
        {veCostos && <FeatureGate feature="CFDI" sinToque>
          <StandaloneInvoicesSection venueId={venue?.id ?? ''} />
        </FeatureGate>}

        {/* Purchase Order Wizard */}
        <PurchaseOrderWizard
          open={wizardOpen}
          onClose={() => setWizardOpen(false)}
          mode="create"
        />

        {venue && apertura && (
          <PurchaseOrderOpening
            target={{ venueId: venue.id, orderId: apertura.orderId }}
            title={t(apertura.accion === 'duplicar' ? 'actions.duplicate' : 'edit')}
            onClose={() => setApertura(undefined)}
            canEdit={apertura.accion === 'duplicar' ? () => true : puedeEditarRenglones}
          >
            {(order, operationId) =>
              apertura.accion === 'duplicar' ? (
                <PurchaseOrderWizard
                  open
                  operationId={operationId}
                  onClose={() => setApertura(undefined)}
                  duplicateFrom={datosParaDuplicar(order)}
                  mode="create"
                />
              ) : (
                <PurchaseOrderWizard open operationId={operationId} onClose={() => setApertura(undefined)} purchaseOrder={order} mode="edit" />
              )
            }
          </PurchaseOrderOpening>
        )}
      </div>
    </FeatureGate>
  )
}
