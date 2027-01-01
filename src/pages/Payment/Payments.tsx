// src/pages/Payments.tsx

import api from '@/api'
import { AddToAIButton } from '@/components/AddToAIButton'
import DataTable from '@/components/data-table'
import {
  AmountFilterContent,
  CheckboxFilterContent,
  ColumnCustomizer,
  ConOpcionesFrescas,
  FilterPill,
  FilterPillBar,
  type AmountFilter,
} from '@/components/filters'
import { DateRangePicker } from '@/components/date-range-picker'
import { LeyendaDelCorte } from '@/components/LeyendaDelCorte'
import { HORA_DE_CORTE } from '@/lib/diasDeNegocio'
import { PageTitleWithInfo } from '@/components/PageTitleWithInfo'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

import { SelectionSummaryBar } from '@/components/selection-summary-bar'
import { StatusFilterTabs, type StatusTab } from '@/components/StatusFilterTabs'
import { SummaryCards, type SummaryCardItem } from '@/components/SummaryCards'
import { SummaryQueryBoundary } from '@/components/SummaryQueryBoundary'
import { AvisoCobrosQrIncompletos } from '@/components/AvisoCobrosQrIncompletos'
import { falloDeCarga, reintentarCarga } from '@/lib/falloDeCarga'
import { useAuth } from '@/context/AuthContext'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { estaEnPausa, releerVentasYPagos, useSocketEvents } from '@/hooks/use-socket-events'
import { useUltimos12Meses } from '@/hooks/useUltimos12Meses'
import { useToast } from '@/hooks/use-toast'
import { useDebounce } from '@/hooks/useDebounce'
import { cn } from '@/lib/utils'
import { commissionService } from '@/services/commission.service'
import type { PaymentCommission } from '@/types/commission'
import { PaymentMethod, PaymentRecordType, PaymentStatus, Payment as PaymentType, StaffRole } from '@/types'
import { apiErrorDescription } from '@/utils/apiError'
import { Currency } from '@/utils/currency'
import { useVenueDateTime } from '@/utils/datetime'
import { ExportDialog, type ExportColumnOption } from '@/components/export-dialog'
import getIcon from '@/utils/getIcon'
import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { InfiniteScrollFooter } from '@/components/infinite-scroll-footer'
import { ListaEnPausa } from '@/components/lista-en-pausa'
import { type ColumnDef } from '@tanstack/react-table'
import { ArrowUpDown, Banknote, Bitcoin, Download, Pencil, Plus, RotateCcw, Search, Trash2, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { Sheet, SheetContent } from '@/components/ui/sheet'
import { NoCerrarMientras } from '@/components/ui/no-cerrar-mientras'
import { EncargoDelCobro } from './components/EncargoDelCobro'
import { PaymentDrawerContent } from './PaymentDrawerContent'
import { aBancos } from './aBancos'
import { ManualPaymentDialog } from '@/components/ManualPaymentDialog/ManualPaymentDialog'
import { PaymentSourceBadge } from '@/components/PaymentSourceBadge'
import { ChannelBadge } from '@/components/delivery/ChannelBadge'
import { useAccess } from '@/hooks/use-access'
import { useEncargosEnElMenu } from '@/hooks/use-work-orders'
import { useTerminology } from '@/hooks/use-terminology'
import {
  clientFilterParams,
  getPaymentFilterOptions,
  getPayments,
  getPaymentsSummary,
  SIN_APARATO,
  statusTabParams,
  type PaymentClientFilters,
  type PaymentListFilters,
} from '@/services/payment.service'
import { conteoParaExportar } from '@/lib/conteoParaExportar'
import { fallo, paymentCardsForTab, paymentTabCounts, type PaymentsSummaryData, type PaymentStatusTab } from './paymentSummary'
import { etiquetaDeMetodo } from './etiquetaDeMetodo'

// processorData.isInternational may arrive as boolean or as the string "true"/"false"
// depending on the provider/legacy row. Normalize to a strict boolean.
const isInternationalPayment = (payment: PaymentType): boolean => {
  const raw = (payment as any)?.processorData?.isInternational
  return raw === true || raw === 'true'
}

// Friendly label for the few brands we actually receive. Unknowns render as
// title-cased fallback (e.g. "CARNET" → "Carnet").
const formatCardBrandLabel = (brand: string): string => {
  switch (brand) {
    case 'VISA':
      return 'Visa'
    case 'MASTERCARD':
      return 'Mastercard'
    case 'AMERICAN_EXPRESS':
      return 'AMEX'
    case 'DISCOVER':
      return 'Discover'
    case 'JCB':
      return 'JCB'
    case 'DINERS_CLUB':
      return 'Diners Club'
    case 'UNIONPAY':
      return 'UnionPay'
    case 'CARNET':
      return 'Carnet'
    default:
      return brand.charAt(0) + brand.slice(1).toLowerCase().replace(/_/g, ' ')
  }
}

type PaginaDePagos = Awaited<ReturnType<typeof getPayments>> & {
  /** Los números de las pestañas y las tarjetas: sólo en la primera página. Sin ellos ahí, no se pudieron leer. */
  resumen?: PaymentsSummaryData
}

/** Lo que se relee solo con cada cobro (`useSocketEvents`): la tabla, con los números de arriba, y las comisiones. */
const LECTURAS_EN_VIVO = ['payments-infinite', 'commissions-batch']

export default function Payments() {
  const { t } = useTranslation('payment')
  const { t: tCommon } = useTranslation('common')
  const { term } = useTerminology() // «Mesero» en un restaurante, «Vendedor» en una tienda, «Especialista» en un salón
  const { toast } = useToast()
  const { venueId } = useCurrentVenue()
  const { enElMenu } = useEncargosEnElMenu(venueId, { refetchOnMount: false, retryOnMount: false }) // el menú ya los leyó
  const { can } = useAccess()
  const canCreateManualPayment = can('payment:create-manual')
  // Single-step: button opens the full ManualPaymentDialog which includes an
  // order selector inside. No more "paste order id" intermediate dialog.
  const [manualPaymentOpen, setManualPaymentOpen] = useState(false)
  const { user, checkFeatureAccess, activeVenue } = useAuth()
  const venueTimezone = activeVenue?.timezone || 'America/Mexico_City'
  const isSuperAdmin = user?.role === StaffRole.SUPERADMIN
  const hasChatbot = checkFeatureAccess('CHATBOT')
  const { formatDate: _formatDate } = useVenueDateTime()
  const location = useLocation()
  const navigate = useNavigate()
  const { paymentId: drawerPaymentId } = useParams<{ paymentId: string }>()
  const queryClient = useQueryClient()
  // Infinite-scroll pagination config — backend page size is fixed, frontend stitches pages.
  // Soft cap: stops auto-fetch on scroll; user clicks "Cargar más" to keep going.
  // Hard cap: stops loading entirely; user is steered to Exportar.
  const PAGE_SIZE = 100
  const SOFT_CAP = 500
  const HARD_CAP = 1000
  // Dummy pagination state for DataTable's manualPagination mode. We never advance it.
  const [pagination, setPagination] = useState({ pageIndex: 0, pageSize: PAGE_SIZE })
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false)
  const [paymentToDelete, setPaymentToDelete] = useState<PaymentType | null>(null)
  const [editDialogOpen, setEditDialogOpen] = useState(false)
  const [paymentToEdit, setPaymentToEdit] = useState<PaymentType | null>(null)
  const [editValues, setEditValues] = useState<{
    amount: number
    tipAmount: number
    method: PaymentMethod
    status: PaymentStatus
  }>({ amount: 0, tipAmount: 0, method: PaymentMethod.CASH, status: PaymentStatus.PAID })

  // Status tab filter
  const [activeStatusTab, setActiveStatusTab] = useState<PaymentStatusTab>('all')

  // Filter states (arrays for multi-select Stripe-style filters)
  const [merchantAccountFilter, setMerchantAccountFilter] = useState<string[]>([])
  const [methodFilter, setMethodFilter] = useState<string[]>([])
  const [sourceFilter, setSourceFilter] = useState<string[]>([])
  const [waiterFilter, setWaiterFilter] = useState<string[]>([])
  // Filtro «Aparato» (terminal o POS; SIN_APARATO = ligas de pago y panel): con él, las tarjetas dicen cuánto cobró ese aparato.
  const [deviceFilter, setDeviceFilter] = useState<string[]>([])
  // Date range state — defaults to last 365 days, en días de negocio (hz:117e7d39:D6: de las 4:00 a las 3:59:59.999).
  // Mientras no se elija otro, es el de fábrica, que avanza solo con el día.
  const rangoPorDefecto = useUltimos12Meses(venueTimezone)
  const [rangoElegido, setDateRange] = useState<{ from: Date; to: Date } | null>(null)
  const dateRange = rangoElegido ?? rangoPorDefecto
  const [subtotalFilter, setSubtotalFilter] = useState<AmountFilter | null>(null)
  const [tipFilter, setTipFilter] = useState<AmountFilter | null>(null)
  const [totalFilter, setTotalFilter] = useState<AmountFilter | null>(null)
  // International filter. Values: 'yes' | 'no'.
  const [internationalFilter, setInternationalFilter] = useState<string[]>([])
  // Card brand filter. Values: e.g. 'VISA', 'MASTERCARD', 'AMERICAN_EXPRESS'.
  const [cardBrandFilter, setCardBrandFilter] = useState<string[]>([])
  // Los mismos para el resumen, la lista y el archivo.
  const clientFilters = useMemo<PaymentClientFilters>(
    () => ({
      subtotal: subtotalFilter,
      tip: tipFilter,
      total: totalFilter,
      international: internationalFilter,
      cardBrands: cardBrandFilter,
    }),
    [subtotalFilter, tipFilter, totalFilter, internationalFilter, cardBrandFilter],
  )
  const [searchTerm, setSearchTerm] = useState('')
  const debouncedSearchTerm = useDebounce(searchTerm, 300)
  const [isSearchOpen, setIsSearchOpen] = useState(false)
  const [selectedPayments, setSelectedPayments] = useState<PaymentType[]>([])
  const [clearSelectionTrigger, setClearSelectionTrigger] = useState(0)
  const [exportOpen, setExportOpen] = useState(false)

  // Column visibility state. 'source' shows a badge — enabled by default
  // because manual-payment feature depends on it to display external
  // providers (BUQ, Clip...).
  const [visibleColumns, setVisibleColumns] = useState<string[]>([
    'createdAt',
    'waiterName',
    'merchantAccount',
    'method',
    'source',
    'device',
    'international',
    'amount',
    'totalTipAmount',
    'totalAmount',
  ])

  // Convert dateRange to startDate/endDate ISO strings for the API
  const dateParams = useMemo(() => {
    return {
      startDate: dateRange.from.toISOString(),
      endDate: dateRange.to.toISOString(),
    }
  }, [dateRange])

  // TODOS los filtros (también importes, internacional, marca y pestaña: hz:fe08a09c:D1) los aplica el SERVIDOR, para que la
  // tabla, su total y el archivo exportado traigan los mismos pagos que cuentan las tarjetas.
  // Infinite query: page 1 → 2 → 3 ... each backend page returns PAGE_SIZE rows.
  const filtrosDelServidor: PaymentListFilters = {
    ...dateParams,
    merchantAccountIds: merchantAccountFilter,
    methods: methodFilter,
    sources: sourceFilter,
    staffIds: waiterFilter,
    deviceIds: deviceFilter,
    search: debouncedSearchTerm || undefined,
  }
  const filtrosDeLaLlave = [
    dateParams,
    merchantAccountFilter,
    methodFilter,
    sourceFilter,
    waiterFilter,
    deviceFilter,
    debouncedSearchTerm,
    clientFilters,
  ]
  const llaveDelResumen = ['payments-summary', venueId, ...filtrosDeLaLlave]
  const llaveDeLaLista = ['payments-infinite', venueId, ...filtrosDeLaLlave, activeStatusTab]
  const marcando = selectedPayments.length > 0
  const listQuery = useInfiniteQuery({
    queryKey: llaveDeLaLista,
    // La página se pide por posición: las siguientes se cortan en el cobro más nuevo de la primera. Si no, uno que entra al bajar
    // recorre la lista y el último sale dos veces. 🔴 Sirve porque esta lista va por `createdAt`; la de ventas va por `updatedAt`.
    initialPageParam: { page: 1, hasta: undefined as string | undefined },
    queryFn: async ({ pageParam, signal, client, queryKey }): Promise<PaginaDePagos> => {
      const filas = getPayments(
        venueId,
        pageParam.page,
        PAGE_SIZE,
        { ...filtrosDelServidor, ...(pageParam.hasta && { endDate: pageParam.hasta }) },
        clientFilters,
        activeStatusTab,
      )
      // Al bajar, sólo filas: los números son los de la primera página y se quedan con ella (la lista está en pausa).
      if (pageParam.page > 1) return filas
      // 🔴 Las filas y los números de arriba son UNA lectura (founder, 26-dic, en Historial de ventas: «A: pedirlos juntos», hz:15ec4b14:D2):
      // pedidos por separado, con el negocio vendiendo, la tabla y las tarjetas eran de momentos distintos (Codex r5 · 1 a 3).
      const [pagina, resumen] = await Promise.all([
        filas,
        getPaymentsSummary(venueId, filtrosDelServidor, clientFilters).catch(() => undefined),
      ])
      signal.throwIfAborted()
      // Si sólo fallan los números, se repiten los dos una vez; si vuelven a fallar, las filas se ven igual y arriba dice «Reintentar».
      // Igual si entró un cobro entre las filas y sus números (con internet malo llegan segundos después): decía 41 abajo y 42 arriba. Se compara
      // con la pestaña y no con las tarjetas, que a propósito no cuentan los anticipos de reservas; con filtros de importe o de tarjeta la
      // pestaña cuenta otra cosa y no se compara.
      const parejos =
        !!resumen &&
        (Object.keys(clientFilterParams(clientFilters)).length > 0 ||
          paymentTabCounts(resumen.groups)[activeStatusTab] === pagina.meta?.total)
      if (!parejos && !client.getQueryState(queryKey)?.fetchFailureCount) throw new Error('resumen sin leer')
      if (resumen) client.setQueryData(llaveDelResumen, resumen)
      return { ...pagina, resumen }
    },
    getNextPageParam: (lastPage, allPages) => {
      const loadedSoFar = allPages.reduce((sum, p) => sum + (p.data?.length || 0), 0)
      const total = lastPage.meta?.total
      // Hard cap protects the DOM from runaway row counts — user must export past 1000.
      if (loadedSoFar >= HARD_CAP) return undefined
      if (total !== undefined && loadedSoFar >= total) return undefined
      if (!lastPage.data || lastPage.data.length < PAGE_SIZE) return undefined
      return { page: allPages.length + 1, hasta: allPages[0]?.data?.[0]?.createdAt }
    },
    // Sin esto, una falla sólo de los números (arriba) tiraría también la tabla.
    retry: 3,
    refetchOnWindowFocus: true,
    // También con casillas marcadas: quien suma pagos no los pierde porque entren otros (al desmarcar, sigue en vivo).
    enabled: query => !estaEnPausa(query.state) && !(marcando && query.state.data !== undefined),
    // Al volver a una pestaña o a un filtro se empieza por su primera página, recién leída: una guardada regresaba en pausa con lo de hace
    // rato. El detalle de un pago abre encima, así que cerrarlo no la suelta.
    gcTime: 0,
  })
  const enPausa = !listQuery.isEnabled
  const { data, isLoading, fetchNextPage, hasNextPage, isFetchingNextPage } = listQuery
  // En pausa lo único que falta es la página que sigue: «Reintentar» pide ésa, y no vuelve a leer las que ya se ven.
  // Sólo con casillas marcadas no falta ninguna: ahí sí se vuelve a leer la primera.
  const listaConReintento = estaEnPausa(queryClient.getQueryState(llaveDeLaLista)) ? { ...listQuery, refetch: fetchNextPage } : listQuery
  // Una relectura que ya venía en camino movería la tabla con las casillas marcadas: se deja, y al desmarcar se vuelve a pedir.
  useEffect(() => {
    if (marcando) void queryClient.cancelQueries({ queryKey: ['payments-infinite', venueId], predicate: q => !estaEnPausa(q.state) })
  }, [marcando, queryClient, venueId])
  const actualizar = () => releerVentasYPagos(queryClient, venueId)

  // Flat list of loaded payments across all pages — fed to DataTable.
  const paymentsLoaded = useMemo<PaymentType[]>(() => {
    return (data?.pages?.flatMap(p => p.data || []) as PaymentType[]) ?? []
  }, [data])

  const totalPayments = data?.pages?.slice(-1)[0]?.meta?.total || 0

  // La tabla y los números de arriba se ponen al día solos cuando entra un cobro o cambia una venta (hz:15ec4b14:D3).
  useSocketEvents(venueId, LECTURAS_EN_VIVO)

  // Delete mutation (SUPERADMIN only)
  const deletePaymentMutation = useMutation({
    mutationFn: (paymentId: string) => api.delete(`/api/v1/dashboard/venues/${venueId}/payments/${paymentId}`),
    onSuccess: () => {
      toast({
        title: tCommon('superadmin.delete.success'),
      })
      queryClient.invalidateQueries({ queryKey: ['payments', venueId] })
      actualizar()
      setDeleteDialogOpen(false)
      setPaymentToDelete(null)
    },
    // El motivo del server («Un cobro ya hecho no se borra. Para devolver dinero usa Reembolso.»), no el genérico de axios.
    onError: (error: Error) => {
      toast({
        title: tCommon('superadmin.delete.error'),
        description: apiErrorDescription(error),
        variant: 'destructive',
      })
    },
  })

  // Update mutation (SUPERADMIN only)
  const updatePaymentMutation = useMutation({
    mutationFn: (data: { paymentId: string; amount: number; tipAmount: number; method: PaymentMethod; status: PaymentStatus }) =>
      api.put(`/api/v1/dashboard/venues/${venueId}/payments/${data.paymentId}`, {
        amount: data.amount,
        tipAmount: data.tipAmount,
        method: data.method,
        status: data.status,
      }),
    onSuccess: () => {
      toast({
        title: tCommon('superadmin.edit.success'),
      })
      queryClient.invalidateQueries({ queryKey: ['payments', venueId] })
      actualizar()
      setEditDialogOpen(false)
      setPaymentToEdit(null)
    },
    onError: (error: Error) => {
      toast({
        title: tCommon('superadmin.edit.error'),
        description: apiErrorDescription(error),
        variant: 'destructive',
      })
    },
  })

  const handleDeleteClick = (e: React.MouseEvent, payment: PaymentType) => {
    e.stopPropagation()
    setPaymentToDelete(payment)
    setDeleteDialogOpen(true)
  }

  const confirmDelete = () => {
    if (paymentToDelete) {
      deletePaymentMutation.mutate(paymentToDelete.id)
    }
  }

  const handleEditClick = (e: React.MouseEvent, payment: PaymentType) => {
    e.stopPropagation()
    setPaymentToEdit(payment)
    setEditValues({
      amount: Number(payment.amount) || 0,
      tipAmount: Number(payment.tipAmount) || 0,
      method: payment.method || PaymentMethod.CASH,
      status: payment.status || PaymentStatus.PAID,
    })
    setEditDialogOpen(true)
  }

  const confirmEdit = () => {
    if (paymentToEdit) {
      updatePaymentMutation.mutate({
        paymentId: paymentToEdit.id,
        amount: editValues.amount,
        tipAmount: editValues.tipAmount,
        method: editValues.method,
        status: editValues.status,
      })
    }
  }

  // Opciones de las píldoras de filtro: valores DISTINTOS del venue, calculados en el servidor
  // (antes: las 500 filas más recientes del listado, con las que se deducían aquí).
  const filterOptionsQuery = useQuery({
    queryKey: ['payments-filter-options', venueId],
    queryFn: () => getPaymentFilterOptions(venueId),
    staleTime: 5 * 60 * 1000, // Cache for 5 minutes
    retry: 1,
    refetchOnWindowFocus: false,
  })
  const { data: filterOptionsData } = filterOptionsQuery

  // Resumen para las pestañas y las tarjetas (2026-09-01): el servidor agrega por estado×tipo
  // con TODOS los filtros menos la pestaña. `groups` va sin `clientFilters` (pestañas); `filteredGroups`, con ellos
  // (tarjetas). La pestaña activa se aplica sobre los grupos.
  // Vienen dentro de la primera página de la tabla (arriba, `listQuery`). Mientras llega la de otra pestaña se ven los que ya había con
  // estos mismos filtros.
  const paymentsSummary = data ? data.pages[0]?.resumen : queryClient.getQueryData<PaymentsSummaryData>(llaveDelResumen)
  // Sin leer no hay tarjetas en $0: sin internet la consulta se pausa sin marcar error, y al reintentar ya no «carga» aunque siga sin datos.
  const isSummaryError = paymentsSummary === undefined && (data !== undefined || falloDeCarga(listQuery))
  const isSummaryLoading = paymentsSummary === undefined && !isSummaryError

  const { merchantAccounts, methods, sources, waiters, cardBrands } = useMemo(
    () => ({
      merchantAccounts: filterOptionsData?.merchantAccounts ?? [],
      methods: filterOptionsData?.methods ?? [],
      sources: filterOptionsData?.sources ?? [],
      waiters: filterOptionsData?.waiters ?? [],
      cardBrands: filterOptionsData?.cardBrands ?? [],
    }),
    [filterOptionsData],
  )
  // Los aparatos que aparecen en los cobros, y siempre «Sin aparato» al final. Una terminal trasladada sale sin su nombre de allá,
  // con la cola de su id para distinguir dos (lo mismo que el archivo exportado).
  const deviceOptions = useMemo(
    () => [
      ...(filterOptionsData?.devices ?? []).map(d => ({ value: d.id, label: d.name ?? `${t('filters.movedDevice')} · ${d.id.slice(-4)}` })),
      { value: SIN_APARATO, label: t('filters.noDevice') },
    ],
    [filterOptionsData, t],
  )
  // Una caja nueva aparece en el selector sin recargar: se vuelve a pedir cada vez que se abre «Aparato» (ver `ConOpcionesFrescas`).
  const { refetch: refetchFilterOptions } = filterOptionsQuery
  // Reusa una lectura en curso: abrir y cerrar rápido no lanza dos veces la consulta de todo el historial.
  const refrescarOpciones = useCallback(() => refetchFilterOptions({ cancelRefetch: false }), [refetchFilterOptions])

  // Reset all filters
  const resetFilters = useCallback(() => {
    setMerchantAccountFilter([])
    setMethodFilter([])
    setSourceFilter([])
    setWaiterFilter([])
    setDeviceFilter([])
    setInternationalFilter([])
    setCardBrandFilter([])
    setSubtotalFilter(null)
    setTipFilter(null)
    setTotalFilter(null)
    setSearchTerm('')
  }, [])

  // Helper to get display label for active filters
  const getFilterDisplayLabel = (values: string[], options: { value: string; label: string }[]) => {
    if (values.length === 0) return null
    if (values.length === 1) {
      const option = options.find(o => o.value === values[0])
      return option?.label || values[0]
    }
    return `${values.length} seleccionados`
  }

  // Helper to get display label for amount filters
  const getAmountFilterLabel = (filter: AmountFilter | null): string | null => {
    if (!filter) return null
    switch (filter.operator) {
      case 'gt':
        return `> ${Currency(filter.value || 0)}`
      case 'lt':
        return `< ${Currency(filter.value || 0)}`
      case 'eq':
        return `= ${Currency(filter.value || 0)}`
      case 'between':
        return `${Currency(filter.value || 0)} - ${Currency(filter.value2 || 0)}`
      default:
        return null
    }
  }

  // Status tab counts — sobre TODOS los pagos del rango y los filtros del listado (no sólo la página
  // cargada): "Completados 450" significa 450 en todo el rango. Vienen agregados.
  const statusTabCounts = useMemo(() => paymentTabCounts(paymentsSummary?.groups), [paymentsSummary])

  const statusTabs = useMemo<StatusTab[]>(
    () => [
      { value: 'all', label: t('statusTabs.all'), count: statusTabCounts.all },
      { value: 'completed', label: t('statusTabs.completed'), count: statusTabCounts.completed },
      { value: 'pending', label: t('statusTabs.pending'), count: statusTabCounts.pending },
      { value: 'refunded', label: t('statusTabs.refunded'), count: statusTabCounts.refunded },
    ],
    [t, statusTabCounts],
  )

  // Summary cards — sobre TODOS los pagos filtrados (no sólo la página): `filteredGroups` del
  // servidor, con la pestaña activa aplicada aquí.
  // Los reembolsos llevan monto NEGATIVO, así que se restan solos de "Total cobrado" y de
  // "Ventas netas" — lo que espera quien mira una ventana filtrada por reembolsos.
  const summaryCards = useMemo<SummaryCardItem[]>(() => {
    const { count, totalCollected, netSales } = paymentCardsForTab(paymentsSummary?.filteredGroups, activeStatusTab)
    return [
      { label: t('summaryCards.transactions'), value: count, format: 'number' as const },
      { label: t('summaryCards.totalCollected'), value: totalCollected, format: 'currency' as const },
      { label: t('summaryCards.netSales'), value: netSales, format: 'currency' as const },
    ]
  }, [paymentsSummary, activeStatusTab, t])

  // Get unique payment IDs from the loaded payments to fetch their commissions
  const paymentIds = useMemo(() => {
    return paymentsLoaded.map((p: PaymentType) => p.id)
  }, [paymentsLoaded])

  // Fetch commissions for all payments in a single batch request
  const { data: commissionsData } = useQuery({
    queryKey: ['commissions-batch', venueId, paymentIds],
    queryFn: () => commissionService.getCommissionsByPaymentIds(venueId!, paymentIds),
    // En pausa tampoco se mueven; las de una página recién cargada sí se piden.
    enabled: query => !!venueId && paymentIds.length > 0 && (!enPausa || query.state.data === undefined),
    // Con cada cobro nuevo cambia la llave: mientras llega su comisión, las de los demás siguen a la vista (van por id de pago).
    placeholderData: keepPreviousData,
    staleTime: 5 * 60 * 1000,
    gcTime: 30 * 60 * 1000,
  })

  // Create lookup map from paymentId to its commission (the sum, when a payment earned several)
  const commissionByPaymentId = useMemo(() => {
    const map = new Map<string, PaymentCommission>()
    if (commissionsData) {
      for (const [paymentId, commission] of Object.entries(commissionsData)) {
        if (commission?.netCommission) {
          map.set(paymentId, commission)
        }
      }
    }
    return map
  }, [commissionsData])

  // ==================================================================
  // --- PRINCIPALES CAMBIOS EN LA DEFINICIÓN DE COLUMNAS ---
  // ==================================================================
  const columns = useMemo<ColumnDef<PaymentType, unknown>[]>(
    () => [
      // AI column - only show if venue has chatbot feature
      ...(hasChatbot
        ? [
            {
              id: 'ai',
              meta: { label: t('columns.ai', { defaultValue: 'AI' }) },
              header: () => <span className="sr-only">{t('columns.ai', { defaultValue: 'AI' })}</span>,
              cell: ({ row }: { row: { original: PaymentType } }) => (
                <div className="flex justify-center">
                  <AddToAIButton type="payment" data={row.original} variant="icon" />
                </div>
              ),
              size: 50,
              enableSorting: false,
              enableHiding: false,
            } as ColumnDef<PaymentType, unknown>,
          ]
        : []),
      {
        accessorKey: 'createdAt',
        meta: { label: t('columns.date') },
        header: t('columns.date'),
        cell: ({ cell, row }) => {
          const value = cell.getValue() as string
          // Format as "13 ene 14:30" - day, month abbrev, 24-hour time (no year, no AM/PM)
          const dateObj = new Date(value)
          const day = dateObj.getDate()
          const month = dateObj.toLocaleDateString('es-ES', { month: 'short' }).replace('.', '')
          const hours = dateObj.getHours().toString().padStart(2, '0')
          const minutes = dateObj.getMinutes().toString().padStart(2, '0')
          // Legacy QR payments are merged from the old avo-pwa system.
          // Backend sets `isLegacyQR: true` on every mapped row. Show a pill
          // so operators can distinguish legacy QR from regular payments.
          const isLegacyQR = (row.original as any)?.isLegacyQR === true
          return (
            <div className="flex items-center gap-2 whitespace-nowrap">
              <span className="text-sm text-muted-foreground dark:text-foreground">
                {day} {month} {hours}:{minutes}
              </span>
              {isLegacyQR && (
                <span
                  title="Pago realizado con QR desde el sistema anterior de Avoqado"
                  className="inline-flex items-center rounded-md border border-purple-300 bg-purple-50 px-1.5 py-0.5 text-[10px] font-medium text-purple-700 dark:border-purple-700/60 dark:bg-purple-900/30 dark:text-purple-300"
                >
                  QR
                </span>
              )}
            </div>
          )
        },
      },

      {
        // Merchant account information.
        // - In-person POS sales → row.merchantAccount (Banorte/Menta).
        // - Payment-link sales → row.ecommerceMerchant (Stripe/Blumon channel).
        // Show whichever is present; falls back to "-" only when neither is set.
        accessorFn: row =>
          row.merchantAccount?.displayName ||
          row.merchantAccount?.externalMerchantId ||
          (row as any).ecommerceMerchant?.channelName ||
          'N/A',
        id: 'merchantAccount',
        meta: { label: t('columns.merchantAccount') },
        header: t('columns.merchantAccount'),
        cell: ({ row }) => {
          const payment = row.original
          const merchant = payment.merchantAccount
          const ecommerce = (payment as any).ecommerceMerchant as
            { id: string; channelName: string; provider?: { name?: string; code?: string } } | undefined

          if (!merchant && !ecommerce) {
            return <span className="text-sm text-muted-foreground dark:text-foreground">-</span>
          }

          if (merchant) {
            return (
              <div className="flex flex-col">
                <span className="text-sm font-medium">{merchant.displayName || merchant.externalMerchantId}</span>
                {merchant.bankName && <span className="text-xs text-muted-foreground dark:text-foreground">{merchant.bankName}</span>}
              </div>
            )
          }

          // Payment-link / e-commerce case
          return (
            <div className="flex flex-col">
              <span className="text-sm font-medium">{ecommerce!.channelName}</span>
              {ecommerce!.provider?.name && (
                <span className="text-xs text-muted-foreground dark:text-foreground">{ecommerce!.provider.name}</span>
              )}
            </div>
          )
        },
      },
      {
        // Source column — renders PaymentSourceBadge, which shows the
        // externalSource text (e.g. "BUQ") when source=OTHER, or the matching
        // built-in icon/label otherwise (TPV, QR, WEB, App, etc.). ChannelBadge
        // adds a second pill for delivery-platform rows: payment.source only
        // ever carries the generic DELIVERY_PLATFORM value (PaymentSource enum
        // has no UBER_EATS/RAPPI/DIDI_FOOD members), so we prefer the parent
        // order's granular source when present, falling back to payment.source.
        // Renders null for non-delivery rows, so normal payments keep their
        // exact previous layout.
        accessorKey: 'source',
        id: 'source',
        meta: { label: t('columns.source') },
        header: t('columns.source'),
        cell: ({ row }) => {
          const payment = row.original as any
          return (
            <div className="flex items-center gap-1.5">
              <PaymentSourceBadge source={payment.source} externalSource={payment.externalSource} orderSource={payment.order?.source} />
              <ChannelBadge source={payment.order?.source ?? payment.source} />
            </div>
          )
        },
      },
      {
        // Aparato que hizo el cobro (terminal o POS), del servidor. Sin aparato: ligas de pago, el panel o ventas del POS de antes de que existiera el campo.
        accessorFn: row => row.device?.id ?? '',
        id: 'device',
        meta: { label: t('columns.device') },
        header: t('columns.device'),
        cell: ({ row }) => {
          const device = row.original.device
          return (
            <span className="text-sm text-muted-foreground dark:text-foreground">
              {device ? (device.name ?? `${t('filters.movedDevice')} · ${device.id.slice(-4)}`) : '—'}
            </span>
          )
        },
      },
      {
        // International column — reads processorData.isInternational. Shown
        // as a small badge (Sí / No). Useful for venues that price cross-border
        // card volume differently than domestic.
        accessorFn: row => (isInternationalPayment(row) ? 'yes' : 'no'),
        id: 'international',
        meta: { label: t('columns.international', { defaultValue: 'Internacional' }) },
        header: t('columns.international', { defaultValue: 'Internacional' }),
        cell: ({ row }) => {
          const intl = isInternationalPayment(row.original)
          return (
            <Badge
              variant="soft"
              className={cn(
                'border-transparent text-xs px-2 py-0.5',
                intl
                  ? 'bg-amber-100 dark:bg-amber-900/30 text-amber-800 dark:text-amber-300'
                  : 'bg-muted text-muted-foreground dark:text-foreground',
              )}
            >
              {intl ? t('international.yes', { defaultValue: 'Sí' }) : t('international.no', { defaultValue: 'No' })}
            </Badge>
          )
        },
      },
      {
        accessorKey: 'method',
        meta: { label: t('columns.method') },
        header: t('columns.method'),
        cell: ({ row }) => {
          const payment = row.original
          // ANTERIOR: 'CARD', AHORA: 'CREDIT_CARD', 'DEBIT_CARD'
          const isCard = payment.method === 'CREDIT_CARD' || payment.method === 'DEBIT_CARD'
          const isCrypto = (payment.method as string) === 'CRYPTOCURRENCY'
          const methodDisplay = etiquetaDeMetodo(payment.method, t, payment.tenderSystemKind)

          // CAMBIO: `last4` y `cardBrand` podrían estar en `processorData`.
          // Simplificamos si no están directamente disponibles.
          const cardBrand = payment.cardBrand || payment.processorData?.cardBrand || null
          const last4Raw =
            payment.last4 || (payment as any).maskedPan || payment.processorData?.last4 || payment.processorData?.maskedPan || ''
          const last4Digits = last4Raw ? String(last4Raw).replace(/\D/g, '').slice(-4) : ''
          const maskedLast4 = last4Digits || ''

          // Crypto payment details from processorData
          const cryptoCurrency = payment.processorData?.cryptoCurrency || payment.processorData?.currency || ''

          return (
            <div className="flex items-center gap-2">
              {isCard ? (
                <>
                  <div className="shrink-0"> {getIcon(cardBrand)}</div>
                  <span className="text-xs font-semibold text-muted-foreground dark:text-foreground">
                    {payment.method === 'CREDIT_CARD' ? 'TC' : 'TD'}
                  </span>
                  <span className="text-sm text-muted-foreground dark:text-foreground">{maskedLast4}</span>
                </>
              ) : isCrypto ? (
                <>
                  <div className="shrink-0 flex items-center justify-center w-6 h-6 rounded-md bg-orange-50 dark:bg-orange-950/50 border border-orange-200 dark:border-orange-800 shadow-sm">
                    <Bitcoin className="h-3 w-3 text-orange-600 dark:text-orange-400" />
                  </div>
                  <span className="text-sm text-muted-foreground dark:text-foreground">
                    {cryptoCurrency ? cryptoCurrency.toUpperCase() : methodDisplay}
                  </span>
                </>
              ) : (
                <>
                  <div className="shrink-0 flex items-center justify-center w-6 h-6 rounded-md bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 shadow-sm">
                    <Banknote className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                  </div>
                  <span className="text-sm text-muted-foreground dark:text-foreground">{methodDisplay}</span>
                </>
              )}
            </div>
          )
        },
      },
      {
        // CAMBIO: Accedemos al mesero a través de `processedBy`
        // Mostramos nombre + inicial del apellido (ej: "Jose Antonio A.")
        accessorFn: row => {
          if (!row.processedBy) return '-'
          const firstName = row.processedBy.firstName || ''
          const lastInitial = row.processedBy.lastName ? `${row.processedBy.lastName.charAt(0)}.` : ''
          return `${firstName} ${lastInitial}`.trim()
        },
        id: 'waiterName',
        meta: { label: term('waiter') },
        header: term('waiter'),
        cell: ({ getValue, row }) => {
          const waiterName = getValue() as string
          const commission = commissionByPaymentId.get(row.original.id)
          const commissionAmount = commission?.netCommission || 0

          return (
            <div className="flex flex-col items-start">
              <span className="text-sm text-muted-foreground dark:text-foreground">{waiterName}</span>
              {commissionAmount > 0 && (
                <Badge
                  variant="soft"
                  // De quién es: puede ser de otra persona que la de la columna, o de varias.
                  title={(commission?.breakdown ?? [commission])
                    .map(c => `${c?.staffName} (${c?.configName}): ${Currency(c?.netCommission ?? 0)}`)
                    .join(' · ')}
                  className="bg-purple-100 dark:bg-purple-900/30 text-purple-800 dark:text-purple-400 border-transparent text-xs px-2 py-0.5 mt-0.5"
                >
                  {Currency(commissionAmount)}
                </Badge>
              )}
            </div>
          )
        },
      },
      {
        // CAMBIO: `amount` ahora es el subtotal del pago. Es numérico.
        accessorKey: 'amount',
        meta: { label: t('columns.subtotal') },
        header: t('columns.subtotal'),
        cell: ({ cell, row }) => {
          const value = cell.getValue()
          return (
            <span className={cn('text-sm text-muted-foreground', fallo(row.original) ? 'line-through' : 'dark:text-foreground')}>
              {Currency(Math.abs(Number(value) || 0))}
            </span>
          )
        },
      },
      {
        // CAMBIO: La propina ahora es un campo numérico directo `tipAmount`
        // Usamos número para poder calcular porcentajes y ordenar correctamente
        accessorFn: row => Number(row.tipAmount) || 0,
        id: 'totalTipAmount',
        meta: { label: t('columns.tip') },
        header: ({ column }) => (
          <Button
            variant="ghost"
            size="sm"
            className="text-sm h-8 px-2"
            onClick={() => column.toggleSorting(column.getIsSorted() === 'asc')}
          >
            {t('columns.tip')}
            <ArrowUpDown className="w-3 h-3 ml-1" />
          </Button>
        ),
        cell: ({ cell, row }) => {
          const totalTip = (cell.getValue() as number) || 0
          if (fallo(row.original)) return <span className="text-sm text-muted-foreground line-through">{Currency(Math.abs(totalTip))}</span>
          // CAMBIO: El subtotal ahora es el campo `amount` (numérico)
          const subtotal = Number(row.original.amount) || 0
          const tipPercentage = subtotal > 0 ? (totalTip / subtotal) * 100 : 0

          // La lógica de colores no necesita cambios
          let tipClasses = {
            bg: 'bg-green-100 dark:bg-green-900/30',
            text: 'text-green-800 dark:text-green-400',
          }
          if (tipPercentage < 7) {
            tipClasses = { bg: 'bg-red-100 dark:bg-red-900/30', text: 'text-red-800 dark:text-red-400' }
          } else if (tipPercentage >= 7 && tipPercentage < 10) {
            tipClasses = { bg: 'bg-yellow-100 dark:bg-yellow-900/30', text: 'text-yellow-800 dark:text-yellow-400' }
          }

          return (
            <div className="flex flex-col items-start">
              <span className="text-sm text-muted-foreground dark:text-foreground">{tipPercentage.toFixed(1)}%</span>
              <Badge variant="soft" className={`${tipClasses.bg} ${tipClasses.text} border-transparent text-xs px-2 py-0.5`}>
                {Currency(totalTip)}
              </Badge>
            </div>
          )
        },
        sortingFn: 'basic',
      },
      // SUPERADMIN ONLY: Profit column showing Avoqado's earnings
      ...(isSuperAdmin
        ? [
            {
              accessorFn: (row: PaymentType) => {
                if (row.transactionCost) return Number(row.transactionCost.grossProfit) || 0
                // Stripe Connect / ecommerce: Avoqado's application_fee is
                // stored directly on Payment.feeAmount (1% + IVA baked in at
                // PaymentIntent creation). Stripe processing fees are paid by
                // the connected merchant, so gross = net for our side.
                return Number((row as any).feeAmount) || 0
              },
              id: 'avoqadoProfit',
              meta: { label: t('columns.profit') },
              header: ({ column }: any) => (
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-sm h-7 px-2"
                  onClick={() => column.toggleSorting(column.getIsSorted() === 'asc')}
                >
                  {t('columns.profit')}
                  <ArrowUpDown className="w-3 h-3 ml-1" />
                </Button>
              ),
              cell: ({ row }: any) => {
                const payment = row.original
                const isRefund = payment.type === PaymentRecordType.REFUND

                if (!payment.transactionCost) {
                  return (
                    <div className="flex">
                      <span className="text-sm text-muted-foreground dark:text-foreground">-</span>
                    </div>
                  )
                }

                const profit = Number(payment.transactionCost.grossProfit) || 0
                const txAmount = Number(payment.transactionCost.amount) || 0
                const realMargin = txAmount > 0 ? profit / Math.abs(txAmount) : 0
                const providerCost = Number(payment.transactionCost.providerCostAmount) || 0
                const providerFixed = Number(payment.transactionCost.providerFixedFee) || 0
                const venueCharge = Number(payment.transactionCost.venueChargeAmount) || 0
                const venueFixed = Number(payment.transactionCost.venueFixedFee) || 0

                // For refunds, always use red styling (negative profit)
                if (isRefund) {
                  return (
                    <div
                      className="flex flex-col items-start"
                      title={`${t('types.refund')} | Provider: ${Currency(Math.abs(providerCost + providerFixed))} | Venue: ${Currency(
                        Math.abs(venueCharge + venueFixed),
                      )}`}
                    >
                      <span className="text-xs text-red-500 dark:text-red-400">−{(Math.abs(realMargin) * 100).toFixed(2)}%</span>
                      <Badge
                        variant="outline"
                        className="bg-red-100 dark:bg-red-900/30 text-red-800 dark:text-red-400 border-red-200 dark:border-red-800 text-xs px-2 py-0.5"
                      >
                        −{Currency(Math.abs(profit))}
                      </Badge>
                    </div>
                  )
                }

                // Color based on real profit margin (% of transaction)
                let profitClasses = {
                  bg: 'bg-emerald-100 dark:bg-emerald-900/30',
                  text: 'text-emerald-800 dark:text-emerald-400',
                  border: 'border-emerald-200 dark:border-emerald-800',
                }
                if (realMargin < 0.002) {
                  // Less than 0.2% of transaction
                  profitClasses = {
                    bg: 'bg-red-100 dark:bg-red-900/30',
                    text: 'text-red-800 dark:text-red-400',
                    border: 'border-red-200 dark:border-red-800',
                  }
                } else if (realMargin < 0.005) {
                  // 0.2-0.5% of transaction
                  profitClasses = {
                    bg: 'bg-yellow-100 dark:bg-yellow-900/30',
                    text: 'text-yellow-800 dark:text-yellow-400',
                    border: 'border-yellow-200 dark:border-yellow-800',
                  }
                }

                return (
                  <div
                    className="flex flex-col items-start"
                    title={`Provider: ${Currency(providerCost + providerFixed)} | Venue: ${Currency(venueCharge + venueFixed)}`}
                  >
                    <span className="text-xs text-muted-foreground dark:text-foreground">{(realMargin * 100).toFixed(2)}%</span>
                    <Badge
                      variant="outline"
                      className={`${profitClasses.bg} ${profitClasses.text} ${profitClasses.border} text-xs px-2 py-0.5`}
                    >
                      {Currency(profit)}
                    </Badge>
                  </div>
                )
              },
              sortingFn: 'basic',
            } as ColumnDef<PaymentType, unknown>,
          ]
        : []),
      {
        // CAMBIO: El total es la suma de `amount` y `tipAmount`.
        accessorFn: row => {
          const amount = Number(row.amount) || 0
          const tipAmount = Number(row.tipAmount) || 0
          return amount + tipAmount
        },
        id: 'totalAmount',
        meta: { label: t('columns.total') },
        header: t('columns.total'),
        cell: ({ cell, row }) => {
          const value = cell.getValue()
          const isRefund = row.original.type === PaymentRecordType.REFUND
          if (fallo(row.original))
            return (
              <div className="flex flex-col text-muted-foreground">
                <span className="text-sm font-medium line-through">{Currency(Math.abs(Number(value) || 0))}</span>
                <span className="text-xs">{t(isRefund ? 'types.refundFailed' : 'statuses.failed')}</span>
                <EncargoDelCobro de={row.original} className="text-xs" />
              </div>
            )
          return (
            <div className="flex flex-col">
              <span className={cn('text-sm font-medium', isRefund && 'text-red-600 dark:text-red-400')}>
                {isRefund && '−'}
                {Currency(Math.abs(Number(value) || 0))}
              </span>
              {isRefund && (
                <span className="text-xs text-red-500 dark:text-red-400 flex items-center gap-0.5">
                  <RotateCcw className="h-2.5 w-2.5" />
                  {t('types.refund')}
                </span>
              )}
              <EncargoDelCobro de={row.original} className="text-xs" />
            </div>
          )
        },
      },
      // Superadmin actions column
      ...(isSuperAdmin
        ? [
            {
              id: 'actions',
              header: () => (
                <span className="text-sm font-medium bg-linear-to-r from-amber-400 to-pink-500 bg-clip-text text-transparent">
                  Superadmin
                </span>
              ),
              cell: ({ row }: { row: { original: PaymentType } }) => (
                <div className="flex items-center justify-end">
                  <div className="flex items-center gap-1 p-1 rounded-lg bg-linear-to-r from-amber-400 to-pink-500">
                    <Button
                      size="icon"
                      className="h-7 w-7 bg-background hover:bg-muted text-foreground border-0"
                      onClick={e => handleEditClick(e, row.original)}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      size="icon"
                      className="h-7 w-7 bg-background hover:bg-destructive/10 text-destructive border-0"
                      onClick={e => handleDeleteClick(e, row.original)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              ),
              size: 120,
            },
          ]
        : []),
    ],
    [t, term, isSuperAdmin, hasChatbot, commissionByPaymentId],
  )

  // Filter columns based on visibility settings
  const filteredColumns = useMemo(() => {
    // Columns that should always be visible (not customizable)
    const alwaysVisibleColumns = ['ai', 'actions', 'avoqadoProfit']
    return columns.filter(col => {
      // Get column id (either from 'id' or 'accessorKey')
      const colId = col.id || (col as any).accessorKey
      // Always show columns without id or special columns (AI, superadmin)
      if (!colId) return true
      if (alwaysVisibleColumns.includes(colId)) return true
      return visibleColumns.includes(colId)
    })
  }, [columns, visibleColumns])

  // Columns offered in the ExportDialog. Server resolves the value of each id.
  const exportColumns = useMemo<ExportColumnOption[]>(
    () => [
      { id: 'createdAt', label: t('columns.date'), defaultSelected: true, required: true },
      { id: 'waiterName', label: term('waiter'), defaultSelected: true },
      { id: 'merchantAccount', label: t('columns.merchantAccount'), defaultSelected: true },
      { id: 'method', label: t('columns.method'), defaultSelected: true },
      { id: 'source', label: t('columns.source'), defaultSelected: true },
      { id: 'device', label: t('columns.device'), defaultSelected: true },
      { id: 'international', label: t('columns.international', { defaultValue: 'Internacional' }), defaultSelected: false },
      { id: 'cardBrand', label: t('columns.cardBrand', { defaultValue: 'Marca' }), defaultSelected: false },
      { id: 'last4', label: t('columns.last4', { defaultValue: 'Últimos 4' }), defaultSelected: false },
      { id: 'amount', label: t('columns.subtotal'), defaultSelected: true },
      { id: 'tipAmount', label: t('columns.tip'), defaultSelected: true },
      { id: 'totalAmount', label: t('columns.total'), defaultSelected: true },
      // De fábrica: sin él, un cobro que falló se lee como bueno (hz:2949dded:D4).
      { id: 'status', label: t('columns.status', { defaultValue: 'Estatus' }), defaultSelected: true },
      ...(enElMenu ? [{ id: 'workOrder', label: t('columns.workOrder'), defaultSelected: false }] : []),
      { id: 'paymentId', label: 'ID', defaultSelected: false },
    ],
    [t, term, enElMenu],
  )

  // Filters to forward to the export endpoint — mirrors the listing query params.
  const exportBaseParams = useMemo(() => {
    return {
      ...(merchantAccountFilter.length > 0 && { merchantAccountIds: merchantAccountFilter.join(',') }),
      ...(methodFilter.length > 0 && { methods: methodFilter.join(',') }),
      ...(sourceFilter.length > 0 && { sources: sourceFilter.join(',') }),
      ...(waiterFilter.length > 0 && { staffIds: waiterFilter.join(',') }),
      ...(deviceFilter.length > 0 && { deviceIds: deviceFilter.join(',') }),
      ...(debouncedSearchTerm && { search: debouncedSearchTerm }),
      ...clientFilterParams(clientFilters),
      ...statusTabParams(activeStatusTab),
    }
  }, [merchantAccountFilter, methodFilter, sourceFilter, waiterFilter, deviceFilter, debouncedSearchTerm, clientFilters, activeStatusTab])

  // Read-only summary of active filters surfaced in the dialog.
  const exportFilterSummary = useMemo<Array<{ label: string; value: string }>>(() => {
    const out: Array<{ label: string; value: string }> = []
    if (merchantAccountFilter.length > 0) out.push({ label: t('columns.merchantAccount'), value: `${merchantAccountFilter.length}` })
    if (methodFilter.length > 0) out.push({ label: t('columns.method'), value: methodFilter.join(', ') })
    if (sourceFilter.length > 0) out.push({ label: t('columns.source'), value: sourceFilter.join(', ') })
    if (waiterFilter.length > 0) out.push({ label: term('waiter'), value: `${waiterFilter.length}` })
    if (deviceFilter.length > 0) {
      out.push({
        label: t('columns.device'),
        value: deviceFilter.map(id => deviceOptions.find(o => o.value === id)?.label ?? id).join(', '),
      })
    }
    if (debouncedSearchTerm) out.push({ label: t('search', { defaultValue: 'Búsqueda' }), value: debouncedSearchTerm })
    if (activeStatusTab !== 'all') out.push({ label: t('columns.status'), value: t(`statusTabs.${activeStatusTab}`) })
    if (internationalFilter.length > 0) {
      out.push({
        label: t('columns.international', { defaultValue: 'Internacional' }),
        value: internationalFilter
          .map(v => (v === 'yes' ? t('international.yes', { defaultValue: 'Sí' }) : t('international.no', { defaultValue: 'No' })))
          .join(', '),
      })
    }
    if (cardBrandFilter.length > 0) {
      out.push({ label: t('columns.cardBrand', { defaultValue: 'Marca' }), value: cardBrandFilter.map(formatCardBrandLabel).join(', ') })
    }
    if (subtotalFilter) out.push({ label: t('columns.subtotal'), value: getAmountFilterLabel(subtotalFilter)! })
    if (tipFilter) out.push({ label: t('columns.tip'), value: getAmountFilterLabel(tipFilter)! })
    if (totalFilter) out.push({ label: t('columns.total'), value: getAmountFilterLabel(totalFilter)! })
    return out
  }, [
    merchantAccountFilter,
    methodFilter,
    sourceFilter,
    waiterFilter,
    deviceFilter,
    deviceOptions,
    debouncedSearchTerm,
    activeStatusTab,
    internationalFilter,
    cardBrandFilter,
    subtotalFilter,
    tipFilter,
    totalFilter,
    t,
    term,
  ])

  return (
    <div className={`p-4 bg-background text-foreground`}>
      {/* Header */}
      <div className="mb-4 flex items-start justify-between gap-4">
        <div>
          <PageTitleWithInfo
            title={t('title')}
            className="text-xl font-semibold"
            tooltip={t('info.list', {
              defaultValue: 'Historial de pagos de la sucursal con filtros, estado y acceso al detalle.',
            })}
          />
          <p className="text-sm text-muted-foreground">
            {data !== undefined &&
              `${t('filters.showing')} ${paymentsLoaded.length} ${t('filters.of')} ${totalPayments} ${t('filters.payments')}`}
          </p>
        </div>
        {canCreateManualPayment && (
          <Button size="sm" className="h-9 gap-1.5 shrink-0" onClick={() => setManualPaymentOpen(true)}>
            <Plus className="h-4 w-4" />
            {tCommon('newManualPayment')}
          </Button>
        )}
      </div>

      {/* D15: al resumen o a la lista le pueden faltar cobros del sistema anterior de QR; un solo aviso para los dos. */}
      <AvisoCobrosQrIncompletos
        incompleto={paymentsSummary?.legacyUnavailable || data?.pages?.some(pagina => pagina.meta?.legacyUnavailable)}
        onRetry={actualizar}
      />
      <SummaryQueryBoundary
        isLoading={isSummaryLoading}
        isError={isSummaryError}
        message={t('summaryUnavailable')}
        retryLabel={tCommon('retry')}
        onRetry={actualizar}
      >
        <StatusFilterTabs
          tabs={statusTabs}
          activeTab={activeStatusTab}
          onTabChange={tab => setActiveStatusTab(tab as PaymentStatusTab)}
          className="mb-4"
        />
        <SummaryCards cards={summaryCards} className="mb-4" />
      </SummaryQueryBoundary>

      {/* No por una casilla marcada: la franja recorría la tabla con el botón abajo y se marcaba otro renglón (lo dice `SelectionSummaryBar`). */}
      {((data?.pages.length ?? 0) > 1 || isFetchingNextPage) && <ListaEnPausa onRefresh={actualizar} />}

      {/* Data Table — wrapper kept only for the tour anchor (live-demo venta-tpv tour, useDemoTour) */}
      <div data-tour="payments-table">
        <DataTable
          query={listaConReintento}
          data={paymentsLoaded}
          rowCount={totalPayments}
          columns={filteredColumns}
          isLoading={isLoading}
          tableId="payments:main"
          enableSearch={false}
          showColumnCustomizer={false}
          clickableRow={row => ({
            to: row.id,
            state: { from: location.pathname },
          })}
          pagination={pagination}
          setPagination={setPagination}
          hidePagination
          tableTabLeft={
            <>
              {/* Expandable Search Icon */}
              <div className="relative flex items-center">
                {isSearchOpen ? (
                  <div className="flex items-center gap-1 animate-in fade-in slide-in-from-left-2 duration-200">
                    <div className="relative">
                      <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        placeholder={t('filters.searchPlaceholder', { waiter: term('waiter').toLowerCase() })}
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
                    {searchTerm && <span className="sr-only">{t('filters.searchActive', { defaultValue: 'Búsqueda activa' })}</span>}
                  </Button>
                )}
                {/* Active search indicator dot */}
                {searchTerm && !isSearchOpen && <span className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-primary" />}
              </div>

              {/* Date Range Picker */}
              <DateRangePicker
                initialDateFrom={dateRange.from}
                initialDateTo={dateRange.to}
                showCompare={false}
                align="start"
                horaDeCorte={HORA_DE_CORTE}
                onUpdate={({ range }) => {
                  setDateRange({
                    from: range.from,
                    to: range.to ?? range.from,
                  })
                }}
              />
              <LeyendaDelCorte />

              <FilterPillBar onReset={resetFilters} resetLabel={t('filters.reset', { defaultValue: 'Borrar filtros' })}>
                {/* Merchant Account Filter Pill */}
                <FilterPill
                  label={t('columns.merchantAccount')}
                  activeValue={getFilterDisplayLabel(
                    merchantAccountFilter,
                    merchantAccounts.map(account => ({
                      value: account.id,
                      label: account.displayName || account.externalMerchantId,
                    })),
                  )}
                  isActive={merchantAccountFilter.length > 0}
                  onClear={() => setMerchantAccountFilter([])}
                >
                  <CheckboxFilterContent
                    fuente={filterOptionsQuery}
                    title={`Filtrar por: ${t('columns.merchantAccount').toLowerCase()}`}
                    options={merchantAccounts.map(account => ({
                      value: account.id,
                      label: account.displayName || account.externalMerchantId,
                    }))}
                    selectedValues={merchantAccountFilter}
                    onApply={setMerchantAccountFilter}
                    searchable={merchantAccounts.length > 5}
                    searchPlaceholder={t('filters.searchMerchant', { defaultValue: 'Buscar cuenta...' })}
                  />
                </FilterPill>

                {/* Method Filter Pill */}
                <FilterPill
                  label={t('columns.method')}
                  activeValue={getFilterDisplayLabel(
                    methodFilter,
                    methods.map((method: string) => ({ value: method, label: etiquetaDeMetodo(method, t) })),
                  )}
                  isActive={methodFilter.length > 0}
                  onClear={() => setMethodFilter([])}
                >
                  <CheckboxFilterContent
                    fuente={filterOptionsQuery}
                    title={`Filtrar por: ${t('columns.method').toLowerCase()}`}
                    options={methods.map((method: string) => ({ value: method, label: etiquetaDeMetodo(method, t) }))}
                    selectedValues={methodFilter}
                    onApply={setMethodFilter}
                  />
                </FilterPill>

                {/* Card Brand Filter Pill */}
                <FilterPill
                  label={t('columns.cardBrand', { defaultValue: 'Marca' })}
                  activeValue={getFilterDisplayLabel(
                    cardBrandFilter,
                    cardBrands.map((brand: string) => ({ value: brand, label: formatCardBrandLabel(brand) })),
                  )}
                  isActive={cardBrandFilter.length > 0}
                  onClear={() => setCardBrandFilter([])}
                >
                  <CheckboxFilterContent
                    fuente={filterOptionsQuery}
                    title={`Filtrar por: ${t('columns.cardBrand', { defaultValue: 'Marca' }).toLowerCase()}`}
                    options={cardBrands.map((brand: string) => ({ value: brand, label: formatCardBrandLabel(brand) }))}
                    selectedValues={cardBrandFilter}
                    onApply={setCardBrandFilter}
                    searchable={cardBrands.length > 5}
                    searchPlaceholder={t('filters.searchBrand', { defaultValue: 'Buscar marca...' })}
                  />
                </FilterPill>

                {/* Source Filter Pill */}
                <FilterPill
                  label={t('columns.source')}
                  activeValue={getFilterDisplayLabel(
                    sourceFilter,
                    sources.map((source: string) => ({
                      value: source,
                      label: t(`sources.${source}` as any),
                    })),
                  )}
                  isActive={sourceFilter.length > 0}
                  onClear={() => setSourceFilter([])}
                >
                  <CheckboxFilterContent
                    fuente={filterOptionsQuery}
                    title={`Filtrar por: ${t('columns.source').toLowerCase()}`}
                    options={sources.map((source: string) => ({
                      value: source,
                      label: t(`sources.${source}` as any),
                    }))}
                    selectedValues={sourceFilter}
                    onApply={setSourceFilter}
                  />
                </FilterPill>

                {/* International Filter Pill */}
                <FilterPill
                  label={t('columns.international', { defaultValue: 'Internacional' })}
                  activeValue={getFilterDisplayLabel(internationalFilter, [
                    { value: 'yes', label: t('international.yes', { defaultValue: 'Sí' }) },
                    { value: 'no', label: t('international.no', { defaultValue: 'No' }) },
                  ])}
                  isActive={internationalFilter.length > 0}
                  onClear={() => setInternationalFilter([])}
                >
                  <CheckboxFilterContent
                    fuente={filterOptionsQuery}
                    title={`Filtrar por: ${t('columns.international', { defaultValue: 'Internacional' }).toLowerCase()}`}
                    options={[
                      { value: 'yes', label: t('international.yes', { defaultValue: 'Sí' }) },
                      { value: 'no', label: t('international.no', { defaultValue: 'No' }) },
                    ]}
                    selectedValues={internationalFilter}
                    onApply={setInternationalFilter}
                  />
                </FilterPill>

                {/* Waiter Filter Pill */}
                <FilterPill
                  label={term('waiter')}
                  activeValue={getFilterDisplayLabel(
                    waiterFilter,
                    waiters.map((waiter: any) => ({
                      value: waiter.id,
                      label: `${waiter.firstName} ${waiter.lastName}`.trim(),
                    })),
                  )}
                  isActive={waiterFilter.length > 0}
                  onClear={() => setWaiterFilter([])}
                >
                  <CheckboxFilterContent
                    fuente={filterOptionsQuery}
                    title={`Filtrar por: ${term('waiter').toLowerCase()}`}
                    options={waiters.map((waiter: any) => ({
                      value: waiter.id,
                      label: `${waiter.firstName} ${waiter.lastName}`.trim(),
                    }))}
                    selectedValues={waiterFilter}
                    onApply={setWaiterFilter}
                    searchable={waiters.length > 5}
                    searchPlaceholder={t('filters.searchWaiter', { defaultValue: 'Buscar personal...' })}
                  />
                </FilterPill>

                {/* Device Filter Pill — terminal o POS; con él, las tarjetas de arriba dicen cuánto cobró ese aparato */}
                <FilterPill
                  label={t('columns.device')}
                  activeValue={getFilterDisplayLabel(deviceFilter, deviceOptions)}
                  isActive={deviceFilter.length > 0}
                  onClear={() => setDeviceFilter([])}
                >
                  <ConOpcionesFrescas refrescar={refrescarOpciones}>
                    <CheckboxFilterContent
                      fuente={filterOptionsQuery}
                      title={t('filters.filterByDevice')}
                      options={deviceOptions}
                      selectedValues={deviceFilter}
                      onApply={setDeviceFilter}
                      searchable={deviceOptions.length > 5}
                      searchPlaceholder={t('filters.searchDevice')}
                      applyLabel={tCommon('apply')}
                      clearLabel={tCommon('clear')}
                    />
                  </ConOpcionesFrescas>
                </FilterPill>

                {/* Subtotal Filter Pill */}
                <FilterPill
                  label={t('columns.subtotal')}
                  activeValue={getAmountFilterLabel(subtotalFilter)}
                  isActive={subtotalFilter !== null}
                  onClear={() => setSubtotalFilter(null)}
                >
                  <AmountFilterContent
                    title={`Filtrar por: ${t('columns.subtotal').toLowerCase()}`}
                    currentFilter={subtotalFilter}
                    onApply={setSubtotalFilter}
                  />
                </FilterPill>

                {/* Tip Filter Pill */}
                <FilterPill
                  label={t('columns.tip')}
                  activeValue={getAmountFilterLabel(tipFilter)}
                  isActive={tipFilter !== null}
                  onClear={() => setTipFilter(null)}
                >
                  <AmountFilterContent
                    title={`Filtrar por: ${t('columns.tip').toLowerCase()}`}
                    currentFilter={tipFilter}
                    onApply={setTipFilter}
                  />
                </FilterPill>

                {/* Total Filter Pill */}
                <FilterPill
                  label={t('columns.total')}
                  activeValue={getAmountFilterLabel(totalFilter)}
                  isActive={totalFilter !== null}
                  onClear={() => setTotalFilter(null)}
                >
                  <AmountFilterContent
                    title={`Filtrar por: ${t('columns.total').toLowerCase()}`}
                    currentFilter={totalFilter}
                    onApply={setTotalFilter}
                  />
                </FilterPill>
              </FilterPillBar>
            </>
          }
          tableTab={
            <>
              <ColumnCustomizer
                columns={[
                  // Order matches the actual table column order (see `columns` useMemo above).
                  { id: 'createdAt', label: t('columns.date'), visible: visibleColumns.includes('createdAt') },
                  { id: 'merchantAccount', label: t('columns.merchantAccount'), visible: visibleColumns.includes('merchantAccount') },
                  { id: 'source', label: t('columns.source'), visible: visibleColumns.includes('source') },
                  { id: 'device', label: t('columns.device'), visible: visibleColumns.includes('device') },
                  {
                    id: 'international',
                    label: t('columns.international', { defaultValue: 'Internacional' }),
                    visible: visibleColumns.includes('international'),
                  },
                  { id: 'method', label: t('columns.method'), visible: visibleColumns.includes('method') },
                  { id: 'waiterName', label: term('waiter'), visible: visibleColumns.includes('waiterName') },
                  { id: 'amount', label: t('columns.subtotal'), visible: visibleColumns.includes('amount') },
                  { id: 'totalTipAmount', label: t('columns.tip'), visible: visibleColumns.includes('totalTipAmount') },
                  { id: 'totalAmount', label: t('columns.total'), visible: visibleColumns.includes('totalAmount'), disabled: true },
                ]}
                onApply={setVisibleColumns}
                triggerVariant="ghost"
                triggerClassName="h-7 px-2 text-xs text-muted-foreground hover:text-foreground hover:bg-muted/60"
              />
              <span className="h-4 w-px bg-border" aria-hidden />
              <button
                type="button"
                onClick={() => setExportOpen(true)}
                data-tour="payments-export-btn"
                className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                {t('export.button')}
              </button>
            </>
          }
          footer={
            <InfiniteScrollFooter
              loadedCount={paymentsLoaded.length}
              totalCount={enPausa ? undefined : totalPayments || undefined}
              // Con una lectura detenida (sin internet) no se ofrece: ella sigue sola al volver.
              hasMore={!listQuery.isPaused && !!hasNextPage}
              isFetching={isFetchingNextPage}
              // Con la última lectura fallida «Cargar más» es a mano: solo, la pedía sin parar mientras el SERVIDOR fallaba.
              onLoadMore={() => (listQuery.isError ? reintentarCarga(listaConReintento) : void fetchNextPage())}
              softCap={listQuery.isError ? 0 : SOFT_CAP}
              hardCap={HARD_CAP}
              hidden={isLoading || paymentsLoaded.length === 0}
            />
          }
          getRowClassName={row =>
            row.type === PaymentRecordType.REFUND && !fallo(row)
              ? '!bg-red-50/50 dark:!bg-red-950/20 hover:!bg-red-100/50 dark:hover:!bg-red-950/30'
              : undefined
          }
          enableRowSelection
          onRowSelectionChange={setSelectedPayments}
          clearSelectionTrigger={clearSelectionTrigger}
        />
      </div>

      <SelectionSummaryBar
        selectedRows={selectedPayments}
        fields={[
          // Refunds carry a negative `amount`; keep the sign so selecting a refund row
          // subtracts from the total rather than inflating it. Lo que falló no suma ni resta.
          { label: t('columns.subtotal'), getValue: row => (fallo(row) ? 0 : Number(row.amount) || 0) },
          { label: t('columns.tip'), getValue: row => (fallo(row) ? 0 : Number(row.tipAmount) || 0) },
          { label: t('columns.total'), getValue: row => (fallo(row) ? 0 : (Number(row.amount) || 0) + (Number(row.tipAmount) || 0)) },
          { label: t('detail.summary.toBank'), getValue: aBancos },
        ]}
        onClear={() => {
          setSelectedPayments([])
          setClearSelectionTrigger(v => v + 1)
        }}
      />

      {/* Delete confirmation dialog (SUPERADMIN only) */}
      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tCommon('superadmin.delete.title')}</AlertDialogTitle>
            <AlertDialogDescription>
              {tCommon('superadmin.delete.description', { item: paymentToDelete?.id?.slice(-8) || '' })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tCommon('cancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={deletePaymentMutation.isPending}
            >
              {deletePaymentMutation.isPending ? tCommon('deleting') : tCommon('delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Edit dialog (SUPERADMIN only) */}
      <Dialog open={editDialogOpen} onOpenChange={setEditDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <NoCerrarMientras guarda={updatePaymentMutation.isPending} />
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Badge className="bg-linear-to-r from-amber-400 to-pink-500 text-primary-foreground border-0">
                {tCommon('superadmin.edit.editMode')}
              </Badge>
              {tCommon('superadmin.edit.title')}
            </DialogTitle>
            <DialogDescription>{t('editDialog.description', { id: paymentToEdit?.id?.slice(-8) || '' })}</DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-4">
            {/* Amount and Tip in a row */}
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="edit-amount">{t('columns.subtotal')}</Label>
                <Input
                  id="edit-amount"
                  type="number"
                  step="0.01"
                  value={editValues.amount}
                  onChange={e => setEditValues(prev => ({ ...prev, amount: parseFloat(e.target.value) || 0 }))}
                  className="border-amber-400/50 focus:border-amber-400 focus:ring-amber-400/20"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="edit-tip">{t('columns.tip')}</Label>
                <Input
                  id="edit-tip"
                  type="number"
                  step="0.01"
                  value={editValues.tipAmount}
                  onChange={e => setEditValues(prev => ({ ...prev, tipAmount: parseFloat(e.target.value) || 0 }))}
                  className="border-amber-400/50 focus:border-amber-400 focus:ring-amber-400/20"
                />
              </div>
            </div>

            {/* Method and Status in a row */}
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="edit-method">{t('columns.method')}</Label>
                <Select
                  value={editValues.method}
                  onValueChange={(value: PaymentMethod) => setEditValues(prev => ({ ...prev, method: value }))}
                >
                  <SelectTrigger className="border-amber-400/50 focus:border-amber-400 focus:ring-amber-400/20">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={PaymentMethod.CASH}>{t('methods.cash')}</SelectItem>
                    <SelectItem value={PaymentMethod.CREDIT_CARD}>{t('methods.creditCard')}</SelectItem>
                    <SelectItem value={PaymentMethod.DEBIT_CARD}>{t('methods.debitCard')}</SelectItem>
                    <SelectItem value={PaymentMethod.DIGITAL_WALLET}>{t('methods.digitalWallet')}</SelectItem>
                    <SelectItem value={PaymentMethod.BANK_TRANSFER}>{t('methods.bankTransfer')}</SelectItem>
                    <SelectItem value={PaymentMethod.OTHER}>{t('methods.other')}</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label htmlFor="edit-status">{t('columns.status')}</Label>
                <Select
                  value={editValues.status}
                  onValueChange={(value: PaymentStatus) => setEditValues(prev => ({ ...prev, status: value }))}
                >
                  <SelectTrigger className="border-amber-400/50 focus:border-amber-400 focus:ring-amber-400/20">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={PaymentStatus.PENDING}>{t('statuses.pending')}</SelectItem>
                    <SelectItem value={PaymentStatus.PARTIAL}>{t('statuses.partial')}</SelectItem>
                    <SelectItem value={PaymentStatus.PAID}>{t('statuses.paid')}</SelectItem>
                    <SelectItem value={PaymentStatus.REFUNDED}>{t('statuses.refunded')}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Total preview */}
            <div className="flex items-center justify-between p-3 bg-linear-to-r from-amber-500/10 to-pink-500/10 rounded-lg border border-amber-400/30">
              <span className="text-sm font-medium bg-linear-to-r from-amber-500 to-pink-500 bg-clip-text text-transparent">
                {t('columns.total')}
              </span>
              <span className="text-lg font-semibold">{Currency(editValues.amount + editValues.tipAmount)}</span>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setEditDialogOpen(false)} disabled={updatePaymentMutation.isPending}>
              {tCommon('cancel')}
            </Button>
            <Button
              onClick={confirmEdit}
              disabled={updatePaymentMutation.isPending}
              className="bg-linear-to-r from-amber-400 to-pink-500 hover:from-amber-500 hover:to-pink-600 text-primary-foreground border-0"
            >
              {updatePaymentMutation.isPending ? tCommon('saving') : tCommon('save')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Square-style drawer: URL /payments/:paymentId opens this Sheet over the list. */}
      <Sheet
        open={!!drawerPaymentId}
        onOpenChange={open => {
          if (!open) navigate('..', { relative: 'path' })
        }}
      >
        <SheetContent side="right" className="w-full sm:max-w-lg p-0 [&>button]:hidden">
          {drawerPaymentId && (
            <PaymentDrawerContent
              key={drawerPaymentId}
              paymentId={drawerPaymentId}
              venueTimezone={venueTimezone}
              onClose={() => navigate('..', { relative: 'path' })}
            />
          )}
        </SheetContent>
      </Sheet>

      {/* Single-step manual payment dialog — includes an embedded order
          selector, so the admin picks the order inside the same form. */}
      <ManualPaymentDialog open={manualPaymentOpen} onClose={() => setManualPaymentOpen(false)} venueId={venueId} />

      {/* Advanced export dialog — date range, columns, format. Backend streams the file. */}
      <ExportDialog
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        title={t('export.title', { defaultValue: 'Exportar pagos' })}
        endpoint={`/api/v1/dashboard/venues/${venueId}/payments/export`}
        baseParams={exportBaseParams}
        columns={exportColumns}
        initialDateFrom={dateRange.from}
        initialDateTo={dateRange.to}
        estimatedCount={conteoParaExportar(paymentsLoaded.length, totalPayments)}
        filenameStem="payments"
        segundoPlano={venueId ? { venueId, kind: 'cobros' } : undefined}
        activeFilterSummary={exportFilterSummary}
        horaDeCorte={HORA_DE_CORTE}
      />
    </div>
  )
}
