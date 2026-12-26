// src/pages/Orders.tsx

import api from '@/api'
import { AddToAIButton } from '@/components/AddToAIButton'
import DataTable from '@/components/data-table'
import { DateRangePicker } from '@/components/date-range-picker'
import { LeyendaDelCorte } from '@/components/LeyendaDelCorte'
import { diasEnteros, fechaDelNegocio } from '@/components/fechasDelSelector'
import { HORA_DE_CORTE } from '@/lib/diasDeNegocio'
import { ChannelBadge } from '@/components/delivery/ChannelBadge'
import {
  AmountFilterContent,
  CheckboxFilterContent,
  ColumnCustomizer,
  FilterPill,
  FilterPillBar,
  type AmountFilter,
} from '@/components/filters'
import { PageTitleWithInfo } from '@/components/PageTitleWithInfo'
import { SelectionSummaryBar } from '@/components/selection-summary-bar'
import { StatusFilterTabs, type StatusTab } from '@/components/StatusFilterTabs'
import { SummaryCards, type SummaryCardItem } from '@/components/SummaryCards'
import { SummaryQueryBoundary } from '@/components/SummaryQueryBoundary'
import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { falloDeCarga, reintentarCarga } from '@/lib/falloDeCarga'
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
import { ManualPaymentDialog } from '@/components/ManualPaymentDialog/ManualPaymentDialog'
import { useAuth } from '@/context/AuthContext'
import { useAccess } from '@/hooks/use-access'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useSocketEvents } from '@/hooks/use-socket-events'
import { useTerminology } from '@/hooks/use-terminology'
import { useToast } from '@/hooks/use-toast'
import { useDebounce } from '@/hooks/useDebounce'
import * as orderService from '@/services/order.service'
import { teamService, type TeamMember } from '@/services/team.service'
import { Order, OrderStatus, OrderType as OrderTypeEnum, StaffRole } from '@/types'
import { tiposQueSeFiltran, tiposQueSeOfrecen } from './tiposDeVenta'
import { Currency } from '@/utils/currency'
import { useVenueDateTime } from '@/utils/datetime'
import { ExportDialog, type ExportColumnOption } from '@/components/export-dialog'
import { formatOrderNumber } from '@/utils/orderStatus'
import { ItemsSection } from './components/sections/ItemsSection'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type QueryFunction } from '@tanstack/react-query'
import { InfiniteScrollFooter } from '@/components/infinite-scroll-footer'
import { type ColumnDef } from '@tanstack/react-table'
import { ArrowDown, ArrowUp, ArrowUpDown, Clock, Download, Pencil, Plus, Search, Trash2, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Sheet, SheetContent } from '@/components/ui/sheet'
import { conteoParaExportar } from '@/lib/conteoParaExportar'
import { OrderDrawerContent } from './OrderDrawerContent'
import {
  estadosQueSeOfrecen,
  filtroDeEstadoAlBorrar,
  numeroDeLaPestana,
  orderCardsForTab,
  orderTabCountsPorPestana,
  statusesDelListado,
  type OrdersSummaryData,
} from './orderSummary'
import { describeOrderMutationError } from './orderMutationError'
import { conAnuladosAlBorrar, conAnuladosEnLaConsulta, parametrosDePedidos, pedidosDesdeLaDireccion } from './pedidosDesdeLaDireccion'
import { resumenDeActivos, resumenDeCancelados, resumenDePedidos, type FiltrosDelResumen } from './resumenesDePedidos'
import { clienteDeLaVenta, nombreDelClienteDeLaVenta } from './clienteDeLaVenta'
import { cambiosDeLaVenta, fechaParaElCampo, type CambiosDeVenta, type ValoresDeEdicion } from './editarVenta'

// Table interface for dropdowns
interface Table {
  id: string
  number: string
  status: string
  areaId?: string
  area?: {
    id: string
    name: string
  }
}

/** Una página del listado. La primera trae el resumen leído junto con sus filas; sin él, ese resumen falló. */
type PaginaDePedidos = {
  data: Order[]
  meta?: { total?: number; totalPages?: number; page?: number }
  resumen?: OrdersSummaryData
}

/** Desde qué página las filas ya no van con las de antes: contó otro total o repite una cuenta. */
function dondeSeParten(paginas: PaginaDePedidos[] | undefined): number | undefined {
  const vistas = new Set<string>()
  const i = (paginas ?? []).findIndex(({ data, meta }) => {
    const noVa = meta?.total !== paginas![0].meta?.total || data.some(fila => vistas.has(fila.id))
    data.forEach(fila => vistas.add(fila.id))
    return noVa
  })
  return i > 0 ? i : undefined
}

export default function Orders() {
  const { t } = useTranslation('orders')
  const { t: tCommon } = useTranslation('common')
  const { toast } = useToast()
  const { venueId, fullBasePath } = useCurrentVenue()
  const { formatTime: _formatTime, formatDate: _formatDate, venueTimezoneShort: _venueTimezoneShort } = useVenueDateTime()
  const location = useLocation()
  const navigate = useNavigate()
  const { orderId: drawerOrderId } = useParams<{ orderId: string }>()
  const queryClient = useQueryClient()
  const { user, checkFeatureAccess, activeVenue } = useAuth()
  const { category, term } = useTerminology()
  const venueTimezone = activeVenue?.timezone || 'America/Mexico_City'
  const isSuperAdmin = user?.role === StaffRole.SUPERADMIN
  const hasChatbot = checkFeatureAccess('CHATBOT')
  const isNonFoodService = category !== 'FOOD_SERVICE'

  const getOrderTypeDisplayLabel = (type?: string | null, orderNumber?: string | null) => {
    const normalizedType = (type || '').toUpperCase()
    const isFastSale = (orderNumber || '').startsWith('FAST-')

    if (isFastSale) {
      return t('types.FAST', { defaultValue: 'Venta sin productos' })
    }

    // Non-restaurant sectors: DINE_IN/TAKEOUT lose meaning → use sector-aware term
    // (RETAIL → "Venta", SERVICES → "Cita/Orden", HOSPITALITY → "Reservacion", ENTERTAINMENT → "Entrada")
    if (isNonFoodService && (normalizedType === 'DINE_IN' || normalizedType === 'TAKEOUT')) {
      return term('order')
    }

    if (!normalizedType) return '-'
    return t(`types.${normalizedType}` as any, { defaultValue: normalizedType })
  }

  // Infinite-scroll pagination config — backend page size is fixed, frontend stitches pages.
  // Soft cap: stops auto-fetch on scroll; user clicks "Cargar más" to keep going.
  // Hard cap: stops loading entirely; user is steered to Exportar.
  const PAGE_SIZE = 100
  const SOFT_CAP = 500
  const HARD_CAP = 1000
  // Dummy pagination state for DataTable's manualPagination mode. We never advance it.
  const [pagination, setPagination] = useState({ pageIndex: 0, pageSize: PAGE_SIZE })

  // Filter states (arrays for multi-select Stripe-style filters)
  const [statusFilter, setStatusFilter] = useState<string[]>([])
  const [typeFilter, setTypeFilter] = useState<string[]>([])
  const [tableFilter, setTableFilter] = useState<string[]>([])
  const [waiterFilter, setWaiterFilter] = useState<string[]>([])
  const [totalFilter, setTotalFilter] = useState<AmountFilter | null>(null)
  const [tipFilter, setTipFilter] = useState<AmountFilter | null>(null)
  // hz:e9a77248:A (2-dic-2026): la DIRECCIÓN es el estado de la pestaña «Cancelados», de las fechas y de «Con productos anulados»
  // (`?tab=cancelled&from=…&to=…&withVoids=1`): el renglón de cancelaciones del Resumen de ventas llega aquí con ellas. Se leen
  // al entrar y cada cambio las reescribe (`replace`, sin llenar el historial); la dirección sólo lleva lo que difiere del default
  // (365 días, «Todos», sin filtro) y abrir o cerrar una cuenta la conserva. Lo ajeno que traiga se respeta.
  const [searchParams, setSearchParams] = useSearchParams()
  const desdeLaDireccion = useMemo(() => pedidosDesdeLaDireccion(searchParams), [searchParams])
  // «Activos» y «Completados» no viajan en la dirección (sólo «Cancelados», a donde lleva el Resumen): se quedan aquí.
  const [otraPestana, setOtraPestana] = useState<'all' | 'active' | 'completed'>('all')
  const activeStatusTab: string = desdeLaDireccion.tab ?? otraPestana
  // Default de las fechas: los últimos 12 meses, en días de negocio (hz:117e7d39:D6: de las 4:00 a las 3:59:59.999). Es el mismo rango
  // que entrega el selector con `HORA_DE_CORTE`: así `escribirDireccion` lo reconoce y no lo escribe en la dirección.
  const rangoPorDefecto = useMemo(() => {
    const hoy = fechaDelNegocio(new Date(), venueTimezone, HORA_DE_CORTE)
    return diasEnteros(hoy.minus({ days: 365 }), hoy, HORA_DE_CORTE)
  }, [venueTimezone])
  const dateRange = useMemo(
    () => (desdeLaDireccion.from && desdeLaDireccion.to ? { from: desdeLaDireccion.from, to: desdeLaDireccion.to } : rangoPorDefecto),
    [desdeLaDireccion, rangoPorDefecto],
  )
  // Lo que pide la dirección. En «Cancelados» manda la pestaña (como «Estado»): ahí `conAnulados` no se manda (ni listado, ni resumen
  // general, ni exporte; el resumen de canceladas no lo lleva nunca); sigue en la dirección y al volver a otra pestaña regresa.
  const withVoidsPedido = desdeLaDireccion.withVoids
  const conAnulados = conAnuladosEnLaConsulta(activeStatusTab, withVoidsPedido)
  // Un SERVIDOR viejo ignora `withVoids`: si su resumen no lo confirma se quita el filtro y la píldora deja de ofrecerse.
  const [anuladosNoDisponible, setAnuladosNoDisponible] = useState(false)

  const escribirDireccion = useCallback(
    (cambio: { soloCanceladas?: boolean; rango?: { from: Date; to: Date }; withVoids?: boolean }) => {
      const actual = pedidosDesdeLaDireccion(searchParams)
      const rango = cambio.rango ?? (actual.from && actual.to ? { from: actual.from, to: actual.to } : undefined)
      const distinto =
        !!rango && (rango.from.getTime() !== rangoPorDefecto.from.getTime() || rango.to.getTime() !== rangoPorDefecto.to.getTime())
      setSearchParams(
        parametrosDePedidos(
          {
            tab: (cambio.soloCanceladas ?? actual.tab === 'cancelled') ? 'cancelled' : undefined,
            ...(distinto ? rango : {}),
            withVoids: cambio.withVoids ?? actual.withVoids,
          },
          searchParams,
        ),
        { replace: true, state: location.state },
      )
    },
    [searchParams, setSearchParams, rangoPorDefecto, location.state],
  )
  const setActiveStatusTab = (valor: string) => {
    if (valor === 'cancelled') return escribirDireccion({ soloCanceladas: true })
    setOtraPestana(valor as 'all' | 'active' | 'completed')
    if (desdeLaDireccion.tab) escribirDireccion({ soloCanceladas: false })
  }
  const setDateRange = (rango: { from: Date; to: Date }) => escribirDireccion({ rango })
  const [searchTerm, setSearchTerm] = useState('')
  const debouncedSearchTerm = useDebounce(searchTerm, 300)
  const [isSearchOpen, setIsSearchOpen] = useState(false)
  const [selectedOrders, setSelectedOrders] = useState<Order[]>([])
  const [clearSelectionTrigger, setClearSelectionTrigger] = useState(0)
  const [exportOpen, setExportOpen] = useState(false)

  // Column visibility state
  const [visibleColumns, setVisibleColumns] = useState<string[]>([
    'createdAt',
    'orderNumber',
    'customerName',
    'productsCount',
    'tableName',
    'waiterName',
    'status',
    'tipAmount',
    'total',
  ])

  // Products dialog — clicking the "N productos" cell opens this without triggering row navigation
  const [productsDialogOrder, setProductsDialogOrder] = useState<Order | null>(null)
  const { data: productsDialogFullOrder, isLoading: productsDialogLoading } = useQuery({
    queryKey: ['order', venueId, productsDialogOrder?.id],
    queryFn: () => orderService.getOrder(venueId, productsDialogOrder!.id),
    enabled: !!productsDialogOrder?.id,
  })

  const [sortField, setSortField] = useState<string | null>(null)
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc')
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false)
  const [orderToDelete, setOrderToDelete] = useState<Order | null>(null)
  const [editDialogOpen, setEditDialogOpen] = useState(false)
  const [orderToEdit, setOrderToEdit] = useState<Order | null>(null)
  // Manual payment is standalone — no order context — so just track open/closed.
  const [manualPaymentOpen, setManualPaymentOpen] = useState(false)
  const { can } = useAccess()
  const canCreateManualPayment = can('payment:create-manual')
  // Los mismos permisos que piden esas páginas: sin ellos llevaban a «Acceso denegado» (hz:828283a6:D9).
  const puedeVerPorCobrar = can('tpv-reports:pay-later-aging')
  const puedeVerClientes = can('customers:read')
  // tipAmount/total widened to allow `undefined` so the inline edit inputs
  // can be cleared (the previous `parseFloat(...) || 0` fallback locked the
  // field to 0 on every keystroke). We coerce back to a number at submit.
  // D70: cómo se abrió el diálogo, para mandar sólo lo que cambió.
  const [editInitial, setEditInitial] = useState<ValoresDeEdicion | null>(null)
  const [editValues, setEditValues] = useState<{
    status: OrderStatus
    customerName: string
    tableId: string
    servedById: string
    tipAmount: number | undefined
    total: number | undefined
    createdAt: string
    orderNumber: string
    type: OrderTypeEnum
  }>({
    status: OrderStatus.PENDING,
    customerName: '',
    tableId: '',
    servedById: '',
    tipAmount: 0,
    total: 0,
    createdAt: '',
    orderNumber: '',
    type: OrderTypeEnum.DINE_IN,
  })

  // Resumen para las pestañas y las tarjetas (2026-09-01): el servidor agrega por estado con
  // TODOS los filtros — los del listado y los de monto (total/propina) que antes se aplicaban
  // aquí sobre 10,000 filas. `groups` = sólo los del listado (pestañas); `filteredGroups` =
  // también los de monto (tarjetas). La pestaña activa se aplica sobre los grupos.
  // La clave y la petición salen de `resumenesDePedidos`: el renglón «Cancelaciones» del Resumen de ventas lee la MISMA entrada
  // (Codex A r2 · R1). Lleva el filtro donde se aplica: en «Cancelados» la pestaña lo suspende también aquí (Codex A r1 #3), así que
  // ahí no hace falta confirmarlo y una falla de esta lectura no depende de él. Fuera de ella es el que confirma que el SERVIDOR lo
  // entiende.
  const filtrosDelResumen: FiltrosDelResumen = {
    statusFilter,
    typeFilter,
    tableFilter,
    waiterFilter,
    dateRange,
    search: debouncedSearchTerm,
    totalFilter,
    tipFilter,
  }
  // 🔴 El resumen de la pestaña ABIERTA lo trae su lista, en la misma lectura que las filas (abajo, `listQuery`): pedidos por separado, una
  // cuenta cobrada en medio dejaba «1» arriba y la lista vacía (founder, 26-dic: «A: pedirlos juntos»). Aquí se piden solos los de las
  // demás pestañas; el general, además, siempre que confirme «Con productos anulados».
  // `meta`: con tiempo máximo; sin él, una confirmación que no llega nunca dejaba la tabla cargando para siempre (Codex D2 r6 · H4).
  const meta = { repetible: false }
  const opcionesDelGeneral = { ...resumenDePedidos(venueId, filtrosDelResumen, conAnulados), meta }
  const opcionesDeCancelados = { ...resumenDeCancelados(venueId, filtrosDelResumen), meta }
  const opcionesDeActivos = { ...resumenDeActivos(venueId, filtrosDelResumen, conAnulados), meta }
  const summaryQuery = useQuery({
    ...opcionesDelGeneral,
    enabled: conAnulados || activeStatusTab === 'active' || activeStatusTab === 'cancelled',
    // Con el filtro, la confirmación sale de una respuesta de AHORA (abajo): una llave ya guardada se vuelve a preguntar siempre.
    staleTime: conAnulados ? 0 : 30 * 1000,
    retry: 1,
    refetchOnWindowFocus: false,
  })
  const { data: ordersSummary } = summaryQuery
  // Lo que se PINTA (números de las pestañas y tarjetas). Con el filtro, una respuesta sin la marca `withVoids: true` (un SERVIDOR
  // anterior lo ignora; el Resumen de ventas pudo guardarla en esta misma entrada) traería los números de TODAS las cuentas: no se
  // pinta, se ve como mientras carga (Codex A r3 · R1). Con la marca sí, aunque venga guardada: es el número que el renglón enseñó.
  const resumenMostrable = conAnulados && ordersSummary?.withVoids !== true ? undefined : ordersSummary
  // «Con productos anulados» sólo se aplica con la confirmación del SERVIDOR (`withVoids: true` en este resumen): hasta entonces el
  // listado con el filtro no se pide ni se exporta, y la tabla espera (hz:e9a77248:A). Sin la marca (SERVIDOR viejo) se quita el
  // filtro de la vista y de la dirección, con un aviso, y se conserva el rango.
  // 🔴 Sólo cuenta la respuesta de AHORA a esta llave (leída desde que la pantalla la usa, y la última lectura salió bien), nunca una
  // guardada de antes: un SERVIDOR que regresó a una versión anterior ignora el filtro, y con una confirmación vieja se pediría la lista
  // «filtrada» (que trae todas) y se dejaría exportar (Codex A r1 #2).
  const resumenVigente = summaryQuery.isFetchedAfterMount && summaryQuery.status === 'success' ? ordersSummary : undefined
  const esperandoAnulados = conAnulados && resumenVigente?.withVoids !== true
  const listStatuses = useMemo(() => statusesDelListado(activeStatusTab, statusFilter), [activeStatusTab, statusFilter])
  // La pestaña y el filtro de estado no comparten ninguno («Activos» + «Completado»): no hay ventas que pedir ni que exportar.
  const ningunaVenta = listStatuses?.length === 0
  useEffect(() => {
    if (!conAnulados || resumenVigente === undefined) return
    if (resumenVigente.withVoids === true) {
      setAnuladosNoDisponible(false)
      return
    }
    setAnuladosNoDisponible(true)
    escribirDireccion({ withVoids: false })
    toast({ title: t('filters.withVoidsUnavailable') })
    // Sólo cuando llega el resumen o cambia lo pedido: `escribirDireccion` y `toast` cambian de identidad en cada lectura.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conAnulados, resumenVigente])

  // hz:e9a77248:D4: los `groups` de arriba nunca traen CANCELLED (el SERVIDOR las deja fuera sin estados): el número y las
  // tarjetas de «Cancelados» salen de este resumen, con los mismos filtros salvo el de estado (en esa pestaña manda la pestaña).
  // La llave empieza con ['orders-summary', venueId]: las mutaciones de esta página ya la refrescan.
  // 🔴 Nunca lleva `withVoids` (hz:e9a77248:A): la pestaña «Cancelados» suspende ese filtro, así que su número es el mismo que enseña
  // al tocarla, desde cualquier pestaña y con el filtro prendido o no.
  const cancelledSummaryQuery = useQuery({
    ...opcionesDeCancelados,
    enabled: activeStatusTab !== 'cancelled',
    staleTime: 30 * 1000,
    retry: 1,
    refetchOnWindowFocus: false,
  })
  const { data: cancelledSummary } = cancelledSummaryQuery
  // hz:15ec4b14:D2: lo mismo con «Activos» y las cuentas en «Pendiente». Éste sí lleva `withVoids` (ahí el filtro se aplica) y, sin la
  // marca del SERVIDOR, no se pinta, igual que el general.
  const activeSummaryQuery = useQuery({
    ...opcionesDeActivos,
    enabled: activeStatusTab !== 'active',
    staleTime: 30 * 1000,
    retry: 1,
    refetchOnWindowFocus: false,
  })
  const activeSummary = conAnulados && activeSummaryQuery.data?.withVoids !== true ? undefined : activeSummaryQuery.data
  // El resumen de la pestaña abierta. Se guarda en la misma entrada que leen las demás pestañas y el Resumen de ventas.
  const [opcionesDeLaPestana, guardadoDeLaPestana] =
    activeStatusTab === 'cancelled'
      ? ([opcionesDeCancelados, cancelledSummary] as const)
      : activeStatusTab === 'active'
        ? ([opcionesDeActivos, activeSummary] as const)
        : ([opcionesDelGeneral, resumenMostrable] as const)

  // TODOS los filtros (también la pestaña, el importe y la propina: hz:0dc01bdd:D7) los aplica el SERVIDOR, para que la lista, su
  // total y el archivo exportado traigan las mismas ventas. Infinite query stitches pages 1, 2, 3... on scroll/load-more.
  const listQuery = useInfiniteQuery({
    queryKey: [
      'orders-infinite',
      venueId,
      listStatuses,
      typeFilter,
      tableFilter,
      waiterFilter,
      dateRange,
      debouncedSearchTerm,
      conAnulados,
      totalFilter,
      tipFilter,
    ],
    initialPageParam: 1,
    queryFn: async ({ pageParam, signal, client, queryKey }): Promise<PaginaDePedidos> => {
      const filas: Promise<PaginaDePedidos> = ningunaVenta
        ? Promise.resolve({ data: [], meta: { total: 0 } })
        : orderService.getOrders(
            venueId,
            { pageIndex: (pageParam as number) - 1, pageSize: PAGE_SIZE },
            {
              statuses: listStatuses,
              types: typeFilter.length > 0 ? typeFilter : undefined,
              tableIds: tableFilter.length > 0 ? tableFilter : undefined,
              staffIds: waiterFilter.length > 0 ? waiterFilter : undefined,
              search: debouncedSearchTerm || undefined,
              startDate: dateRange.from.toISOString(),
              endDate: dateRange.to.toISOString(),
              withVoids: conAnulados || undefined,
              total: totalFilter,
              tip: tipFilter,
            },
            false,
          )
      // Con «Con productos anulados» cada página se confirma: una sin filtrar traería el mismo total y ninguna repetida (Codex D2 r6 · H2).
      if (pageParam !== 1 && !conAnulados) return filas
      // 🔴 Las filas y sus números son UNA lectura: si falla una de las dos se repiten las dos, y al salir de la pestaña (`signal`) se
      // abandona entera. Repetir o cambiar sólo una juntaba filas de antes con números de después (Codex D2 r4 · H1 y H2).
      const leerResumen = opcionesDeLaPestana.queryFn as QueryFunction<OrdersSummaryData>
      const contexto = { client, signal, queryKey: opcionesDeLaPestana.queryKey, meta }
      const [pagina, resumen] = await Promise.all([filas, Promise.resolve(leerResumen(contexto)).catch(() => undefined)])
      signal.throwIfAborted()
      if (resumen) {
        // Es también el número que leen las demás pestañas y el Resumen de ventas; uno que ya iba en camino contó antes: se deja.
        void client.cancelQueries({ queryKey: opcionesDeLaPestana.queryKey, exact: true })
        client.setQueryData<OrdersSummaryData>(opcionesDeLaPestana.queryKey, resumen)
      }
      if (conAnulados && resumen?.withVoids !== true) {
        // Sin confirmar, estas filas pueden ser todas: no se enseñan. Si el SERVIDOR ya no entiende el filtro, se le vuelve a preguntar al
        // general, que es quien lo quita (Codex D2 r3 · H5, r4 · H4).
        if (resumen) void client.invalidateQueries({ queryKey: opcionesDelGeneral.queryKey, exact: true })
        throw new Error('withVoids sin confirmar')
      }
      if (!resumen) {
        if (!client.getQueryState(queryKey)?.fetchFailureCount) throw new Error('resumen sin leer')
        // Falló otra vez: las filas se ven igual y las tarjetas dicen «Reintentar». Ningún número de antes se queda como bueno.
        void client.resetQueries({ queryKey: opcionesDeLaPestana.queryKey, exact: true })
      }
      return { ...pagina, resumen }
    },
    getNextPageParam: (lastPage, allPages) => {
      const loadedSoFar = allPages.reduce((sum, p) => sum + (p.data?.length || 0), 0)
      const total = lastPage.meta?.total
      if (loadedSoFar >= HARD_CAP) return undefined
      if (total !== undefined && loadedSoFar >= total) return undefined
      if (!lastPage.data || lastPage.data.length < PAGE_SIZE) return undefined
      return allPages.length + 1
    },
    retry: 3,
    refetchOnWindowFocus: true,
    enabled: !esperandoAnulados,
  })
  const { data, isLoading, refetch, fetchNextPage, hasNextPage, isFetchingNextPage } = listQuery

  /** Las tarjetas de un resumen, sólo con los estados que pide la lista. */
  const tarjetasDe = useCallback(
    (resumen: OrdersSummaryData | undefined) =>
      orderCardsForTab(
        resumen?.filteredGroups.filter(g => !listStatuses || listStatuses.includes(g.status)),
        'all',
      ),
    [listStatuses],
  )
  // Una lista guardada de antes, mientras se relee (o si no se pudo), sólo se enseña si cuenta lo mismo que la pestaña: «Activos 1» volvía
  // a 0 al tocarla (Codex D2 r3 · H3). Ya releída, manda ella.
  const listaVieja =
    data !== undefined &&
    guardadoDeLaPestana !== undefined &&
    (!listQuery.isFetchedAfterMount || listQuery.isError) &&
    data.pages[0]?.meta?.total !== tarjetasDe(guardadoDeLaPestana).count
  // Una venta que entra o sale recorre las filas entre una página y otra: las que ya no van con las anteriores no se juntan (faltaría o se
  // repetiría una cuenta), y se relee desde la primera, a lo más 3 veces seguidas; después, con «Cargar más» (Codex D2 r4 · H3, r5 · H1 y H2).
  const cortarEn = useMemo(() => dondeSeParten(data?.pages), [data])
  const relecturas = useRef(0)
  useEffect(() => {
    if (cortarEn === undefined) relecturas.current = 0
    else if (relecturas.current < 3) {
      relecturas.current += 1
      void refetch()
    }
  }, [cortarEn, data, refetch])
  const paginas = useMemo(
    () => (esperandoAnulados || listaVieja ? undefined : data?.pages.slice(0, cortarEn)),
    [esperandoAnulados, listaVieja, cortarEn, data],
  )
  const primeraPagina = paginas?.[0]
  const hayQueReleer = cortarEn !== undefined || listQuery.isError

  // Flat list of loaded orders across all pages — fed to DataTable.
  const ordersLoaded = useMemo<Order[]>(() => {
    return (paginas?.flatMap(p => p.data || []) as Order[]) ?? []
  }, [paginas])

  // «Exportar» con «Con productos anulados»: sólo con la confirmación de ESTA lista en su última lectura, y sin otra en camino, que puede
  // quitarla (Codex A r2 · R2, D2 r4 · H4). `fetchStatus` y no `isFetching`: sin red la relectura queda en `paused` (Codex A r3 · R2).
  const exportarBloqueado =
    ningunaVenta ||
    esperandoAnulados ||
    (conAnulados &&
      (summaryQuery.fetchStatus !== 'idle' ||
        listQuery.fetchStatus !== 'idle' ||
        listQuery.isError ||
        primeraPagina?.resumen?.withVoids !== true))

  const totalDeLaLista = primeraPagina?.meta?.total
  const totalOrders = totalDeLaLista || 0

  // Query for tables (SUPERADMIN edit dropdown)
  const { data: tablesData } = useQuery({
    queryKey: ['tables', venueId],
    queryFn: async () => {
      // /mobile y no /tpv: la ruta TPV exige que el venue de la URL sea EL del token (una terminal
      // está atada a un solo local), así que al superadmin —cuyo token trae su venue "de casa"—
      // le contestaba 403 y el desplegable quedaba vacío (/full-testing 2026-08-18). La ruta
      // mobile devuelve el MISMO payload (getTablesWithStatus) bajo checkPermission('tables:read'),
      // que resuelve el rol para el venue de la URL (superadmin y OWNER multi-venue incluidos).
      const response = await api.get<{ success: boolean; data: Table[] }>(`/api/v1/mobile/venues/${venueId}/tables`)
      return response.data.data
    },
    enabled: isSuperAdmin && editDialogOpen,
  })

  // Query for staff (SUPERADMIN edit dropdown)
  const { data: staffData } = useQuery({
    queryKey: ['team', venueId],
    queryFn: () => teamService.getTeamMembers(venueId, 1, 100),
    enabled: isSuperAdmin && editDialogOpen,
  })

  // Query for pay-later summary (for the banner)
  const { data: payLaterSummary } = useQuery({
    queryKey: ['pay-later-summary', venueId],
    queryFn: async () => {
      const response = await api.get<{
        success: boolean
        data: {
          summary: {
            total_balance: number
            total_count: number
          }
        }
      }>(`/api/v1/dashboard/reports/venues/${venueId}/pay-later-aging`)
      return response.data.data.summary
    },
    staleTime: 60000, // Cache for 1 minute
    enabled: puedeVerPorCobrar,
  })

  // Opciones de las píldoras de filtro: valores DISTINTOS del venue, calculados en el servidor
  // (antes: las 500 órdenes más recientes del listado, con las que se deducían aquí).
  const filterOptionsQuery = useQuery({
    queryKey: ['orders-filter-options', venueId],
    queryFn: () => orderService.getOrderFilterOptions(venueId),
    staleTime: 5 * 60 * 1000, // Cache for 5 minutes
    retry: 1,
    refetchOnWindowFocus: false,
  })
  const { data: filterOptionsData } = filterOptionsQuery

  const {
    statuses,
    typeOptions,
    tables,
    waiters: waiterOptions,
  } = useMemo(() => {
    const orderTypesSet = new Set<string>(filterOptionsData?.types ?? [])
    // Order types + fast sales (FAST prefix = venta sin productos)
    const preferredOrderTypes = ['DINE_IN', 'TAKEOUT', 'DELIVERY', 'PICKUP']
    const orderedTypes = preferredOrderTypes.filter(type => orderTypesSet.has(type))
    const extraTypes = Array.from(orderTypesSet).filter(type => !preferredOrderTypes.includes(type))
    const typeOptions = [...orderedTypes, ...extraTypes]
    if (filterOptionsData?.hasFastSales) {
      typeOptions.push('FAST')
    }
    return {
      statuses: estadosQueSeOfrecen(filterOptionsData?.statuses ?? []),
      typeOptions,
      tables: filterOptionsData?.tables ?? [],
      waiters: filterOptionsData?.waiters ?? [],
    }
  }, [filterOptionsData])

  // Reset all filters
  const resetFilters = useCallback(() => {
    setStatusFilter(filtroDeEstadoAlBorrar(activeStatusTab, statusFilter))
    setTypeFilter([])
    setTableFilter([])
    setWaiterFilter([])
    setTotalFilter(null)
    setTipFilter(null)
    setSearchTerm('')
    // Fechas al default y «Con productos anulados» apagado (salvo en «Cancelados», donde está oculto: como «Estado»), en un solo
    // cambio de la dirección.
    escribirDireccion({ rango: rangoPorDefecto, withVoids: conAnuladosAlBorrar(activeStatusTab, withVoidsPedido) })
  }, [escribirDireccion, rangoPorDefecto, activeStatusTab, statusFilter, withVoidsPedido])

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

  // Helper to get display label for date filters
  useSocketEvents(venueId, socketData => {
    console.log('Received dashboard update via socket:', socketData)
    // La lógica de refetch sigue siendo válida. Con «Con productos anulados» sin confirmar el listado no se pide (un `refetch()`
    // ignora `enabled`).
    if (!esperandoAnulados) refetch()
    // Las pestañas y tarjetas viven en su propia consulta: sin esto se quedan 30 s atrás de la tabla.
    queryClient.invalidateQueries({ queryKey: ['orders-summary', venueId] })
  })

  // Delete mutation (SUPERADMIN only)
  const deleteOrderMutation = useMutation({
    mutationFn: (orderId: string) => orderService.deleteOrder(venueId, orderId),
    onSuccess: () => {
      toast({
        title: tCommon('superadmin.delete.success'),
      })
      queryClient.invalidateQueries({ queryKey: ['orders', venueId] })
      queryClient.invalidateQueries({ queryKey: ['orders-infinite', venueId] })
      queryClient.invalidateQueries({ queryKey: ['orders-summary', venueId] })
      setDeleteDialogOpen(false)
      setOrderToDelete(null)
    },
    onError: (error: Error) => {
      toast({
        title: tCommon('superadmin.delete.error'),
        description: describeOrderMutationError(error, t),
        variant: 'destructive',
      })
    },
  })

  // Update mutation (SUPERADMIN only)
  const updateOrderMutation = useMutation({
    // D70: sólo viaja lo que cambió (`cambiosDeLaVenta`); total / tipAmount nunca (se derivan de renglones y pagos).
    mutationFn: (data: { orderId: string; cambios: CambiosDeVenta }) =>
      orderService.updateOrder(venueId, data.orderId, data.cambios as Partial<Order>),
    onSuccess: () => {
      toast({
        title: tCommon('superadmin.edit.success'),
      })
      queryClient.invalidateQueries({ queryKey: ['orders', venueId] })
      queryClient.invalidateQueries({ queryKey: ['orders-infinite', venueId] })
      queryClient.invalidateQueries({ queryKey: ['orders-summary', venueId] })
      setEditDialogOpen(false)
      setOrderToEdit(null)
    },
    onError: (error: Error) => {
      toast({
        title: tCommon('superadmin.edit.error'),
        description: describeOrderMutationError(error, t),
        variant: 'destructive',
      })
    },
  })

  const handleDeleteClick = (e: React.MouseEvent, order: Order) => {
    e.stopPropagation()
    setOrderToDelete(order)
    setDeleteDialogOpen(true)
  }

  const handleEditClick = (e: React.MouseEvent, order: Order) => {
    e.stopPropagation()
    setOrderToEdit(order)
    const inicial = {
      status: order.status || OrderStatus.PENDING,
      customerName: order.customerName || '',
      tableId: order.tableId || '',
      servedById: order.servedById || '',
      createdAt: fechaParaElCampo(order.createdAt),
      orderNumber: order.orderNumber || '',
      type: order.type || OrderTypeEnum.DINE_IN,
    }
    setEditInitial(inicial)
    setEditValues({ ...inicial, tipAmount: Number(order.tipAmount) || 0, total: Number(order.total) || 0 })
    setEditDialogOpen(true)
  }

  const confirmDelete = () => {
    if (orderToDelete) {
      deleteOrderMutation.mutate(orderToDelete.id)
    }
  }

  const confirmEdit = () => {
    if (orderToEdit && editInitial) {
      const cambios = cambiosDeLaVenta(editInitial, editValues)
      if (Object.keys(cambios).length === 0) {
        setEditDialogOpen(false)
        setOrderToEdit(null)
        return
      }
      updateOrderMutation.mutate({ orderId: orderToEdit.id, cambios })
    }
  }

  // Handle sorting — wrapped in useCallback for stable identity (consumed by renderSortableHeader memo)
  const handleSort = useCallback(
    (field: string) => {
      if (sortField === field) {
        setSortOrder(prev => (prev === 'asc' ? 'desc' : 'asc'))
      } else {
        setSortField(field)
        setSortOrder('desc')
      }
    },
    [sortField],
  )

  // Render sortable header — wrapped in useCallback so it doesn't change on every render
  // (otherwise the columns useMemo would recompute on every render).
  const renderSortableHeader = useCallback(
    (label: string | JSX.Element, field: string) => {
      const isSorted = sortField === field
      return (
        <div className="flex items-center gap-2 cursor-pointer select-none hover:text-foreground" onClick={() => handleSort(field)}>
          {label}
          <span className="flex items-center">
            {isSorted && sortOrder === 'asc' && <ArrowUp className="h-4 w-4" />}
            {isSorted && sortOrder === 'desc' && <ArrowDown className="h-4 w-4" />}
            {!isSorted && <ArrowUpDown className="h-4 w-4 opacity-50" />}
          </span>
        </div>
      )
    },
    [sortField, sortOrder, handleSort],
  )

  const columns = useMemo<ColumnDef<Order, unknown>[]>(
    () => [
      // AI column - only show if venue has chatbot feature
      ...(hasChatbot
        ? [
            {
              id: 'ai',
              header: () => <span className="sr-only">{tCommon('screenReaderOnly.ai')}</span>,
              cell: ({ row }: { row: { original: Order } }) => (
                <div className="flex justify-center">
                  <AddToAIButton type="order" data={row.original} variant="icon" />
                </div>
              ),
              size: 50,
              enableSorting: false,
            } as ColumnDef<Order, unknown>,
          ]
        : []),
      {
        accessorKey: 'createdAt',
        meta: { label: t('columns.date') },
        header: () => renderSortableHeader(t('columns.date'), 'createdAt'),
        cell: ({ cell }) => {
          const value = cell.getValue() as string
          // Format as "13 ene 14:30" - day, month abbrev, 24-hour time (no year, no AM/PM)
          const dateObj = new Date(value)
          const day = dateObj.getDate()
          const month = dateObj.toLocaleDateString('es-ES', { month: 'short' }).replace('.', '')
          const hours = dateObj.getHours().toString().padStart(2, '0')
          const minutes = dateObj.getMinutes().toString().padStart(2, '0')
          return (
            <span className="text-sm text-foreground whitespace-nowrap">
              {day} {month} {hours}:{minutes}
            </span>
          )
        },
      },
      {
        // CAMBIO: `folio` ahora es `orderNumber`
        accessorKey: 'orderNumber',
        meta: { label: t('columns.orderNumber') },
        header: t('columns.orderNumber'),
        cell: ({ row }) => {
          const orderNumber = row.original.orderNumber || '-'

          // Show last 6 digits for ALL orders: "ORD-1767664106975" → "#106975", "FAST-1766069887997" → "#887997"
          const numberEl =
            orderNumber !== '-' && orderNumber.length > 6 ? (
              <span className="font-mono text-sm text-foreground">#{orderNumber.slice(-6)}</span>
            ) : (
              <span className="text-sm">{orderNumber}</span>
            )

          // ChannelBadge renders null for non-delivery sources (TPV, QR, WEB...),
          // so normal rows keep their exact previous layout — only delivery-sourced
          // orders (UBER_EATS/RAPPI/DIDI_FOOD/DELIVERY_PLATFORM) show the extra pill.
          return (
            <div className="flex items-center gap-1.5">
              {numberEl}
              <ChannelBadge source={row.original.source} />
            </div>
          )
        },
      },
      {
        // Cliente: la de la lista o la que el POS le puso a la mesa (`clienteDeLaVenta`)
        accessorFn: row => nombreDelClienteDeLaVenta(row) || null,
        id: 'customerName',
        meta: { label: t('columns.customer', { defaultValue: 'Cliente' }) },
        header: t('columns.customer', { defaultValue: 'Cliente' }),
        cell: ({ row }) => {
          const customer = clienteDeLaVenta(row.original)
          if (!customer) {
            return <span className="text-sm text-muted-foreground">—</span>
          }

          const customerName = nombreDelClienteDeLaVenta(row.original) || t('customerWithoutName')
          // «Por cobrar» sigue siendo sólo de las ventas con lista de clientes, como en el reporte por cobrar del servidor: una mesa
          // abierta con su clienta puesta en el POS todavía no es una deuda.
          const isPayLater =
            (row.original.orderCustomers?.length ?? 0) > 0 &&
            (row.original.paymentStatus === 'PENDING' || row.original.paymentStatus === 'PARTIAL') &&
            Number(row.original.remainingBalance ?? 0) > 0

          const nombre = puedeVerClientes ? (
            <Button
              variant="ghost"
              size="sm"
              className="h-auto p-0 text-sm font-medium text-foreground underline decoration-dotted decoration-muted-foreground underline-offset-4 hover:bg-transparent hover:text-primary hover:decoration-primary"
              onClick={e => {
                e.stopPropagation()
                e.preventDefault()
                navigate(`${fullBasePath}/customers/${customer.id}`)
              }}
            >
              {customerName}
            </Button>
          ) : (
            <span className="text-sm font-medium">{customerName}</span>
          )

          if (isPayLater) {
            return (
              <div className="flex items-center gap-1.5">
                {nombre}
                <Badge
                  variant="outline"
                  className="text-xs px-1.5 py-0.5 bg-red-50 text-red-700 border-red-200 dark:bg-red-900/20 dark:text-red-400 dark:border-red-800"
                >
                  <Clock className="h-3 w-3 mr-0.5" />
                  {t('payLater.badge', { defaultValue: 'Por cobrar' })}
                </Badge>
              </div>
            )
          }

          return nombre
        },
      },
      {
        accessorKey: 'type',
        meta: { label: t('columns.type') },
        header: () => <div className="flex justify-center">{t('columns.type')}</div>,
        cell: ({ row }) => {
          const displayText = getOrderTypeDisplayLabel(row.original.type, row.original.orderNumber)
          return <span className="text-sm text-foreground">{displayText}</span>
        },
      },
      {
        id: 'productsCount',
        meta: { label: t('columns.products') },
        header: () => <div className="flex justify-center">{t('columns.products')}</div>,
        cell: ({ row }) => {
          const count = row.original._count?.items ?? row.original.items?.length ?? 0
          if (count === 0) {
            return (
              <div className="flex justify-center">
                <span className="text-sm text-muted-foreground">—</span>
              </div>
            )
          }
          return (
            <div className="flex justify-center">
              <Button
                variant="ghost"
                size="sm"
                className="h-auto p-0 text-sm font-normal text-foreground underline decoration-dotted decoration-muted-foreground underline-offset-4 hover:bg-transparent hover:text-primary hover:decoration-primary"
                onClick={e => {
                  e.stopPropagation()
                  e.preventDefault()
                  setProductsDialogOrder(row.original)
                }}
              >
                {t('columns.productsCount', { count, defaultValue: `${count} productos` })}
              </Button>
            </div>
          )
        },
      },
      {
        // Mesa (Table)
        accessorFn: row => row.table?.number || '-',
        id: 'tableName',
        meta: { label: term('table') },
        header: term('table'),
        cell: info => <span className="text-sm text-foreground">{info.getValue() as string}</span>,
      },
      {
        // Waiter: use servedBy (who served the table) or fallback to createdBy
        // Mostramos nombre + inicial del apellido (ej: "Jose Antonio A.")
        accessorFn: row => {
          const waiter = row.servedBy || row.createdBy
          if (!waiter) return '-'
          const firstName = waiter.firstName || ''
          const lastInitial = waiter.lastName ? `${waiter.lastName.charAt(0)}.` : ''
          return `${firstName} ${lastInitial}`.trim() || '-'
        },
        id: 'waiterName',
        meta: { label: term('waiter') },
        header: () => renderSortableHeader(term('waiter'), 'waiterName'),
        cell: info => <span className="text-sm text-foreground">{info.getValue() as string}</span>,
      },
      {
        // CAMBIO: Los valores de `status` provienen del enum `OrderStatus`
        accessorKey: 'status',
        meta: { label: t('columns.status') },
        header: () => renderSortableHeader(t('columns.status'), 'status'),
        cell: ({ cell }) => {
          const status = cell.getValue() as string

          // Lógica de clases adaptada a los nuevos estados
          let statusClasses = { bg: 'bg-secondary dark:bg-secondary', text: 'text-secondary-foreground' }
          if (status === 'COMPLETED') {
            statusClasses = { bg: 'bg-green-100 dark:bg-green-900/30', text: 'text-green-800 dark:text-green-400' }
          } else if (status === 'PENDING' || status === 'CONFIRMED' || status === 'PREPARING') {
            statusClasses = { bg: 'bg-yellow-100 dark:bg-yellow-900/30', text: 'text-yellow-800 dark:text-yellow-400' }
          } else if (status === 'CANCELLED') {
            statusClasses = { bg: 'bg-red-100 dark:bg-red-900/30', text: 'text-red-800 dark:text-red-400' }
          }

          // Mapa de traducción para los nuevos estados
          const statusMap: Record<string, string> = {
            PENDING: t('statuses.PENDING'),
            CONFIRMED: t('statuses.CONFIRMED'),
            PREPARING: t('statuses.PREPARING'),
            READY: t('statuses.READY'),
            COMPLETED: t('statuses.COMPLETED'),
            CANCELLED: t('statuses.CANCELLED'),
          }

          return (
            <Badge variant="soft" className={`${statusClasses.bg} ${statusClasses.text} border-transparent text-xs px-2 py-0.5`}>
              {statusMap[status] || status}
            </Badge>
          )
        },
      },
      {
        accessorKey: 'tipAmount',
        meta: { label: t('columns.tip') },
        header: () => renderSortableHeader(t('columns.tip'), 'tipAmount'),
        cell: ({ cell }) => {
          const value = (cell.getValue() as number) || 0
          return <span className="text-sm text-foreground">{Currency(value)}</span>
        },
      },
      {
        // CAMBIO: El total es un campo numérico directo, no un string.
        accessorKey: 'total',
        meta: { label: t('columns.total') },
        header: () => renderSortableHeader(t('columns.total'), 'total'),
        cell: ({ cell }) => {
          const value = (cell.getValue() as number) || 0
          return <span className="text-sm font-medium">{Currency(value)}</span>
        },
      },
      // Manual payment is always standalone (external service, no related Avoqado order),
      // so we expose ONE entry point in the page header — no per-row shortcut.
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
              cell: ({ row }: { row: { original: Order } }) => (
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
    // formatDate/formatTime/venueTimezoneShort/sortField/sortOrder are captured transitively
    // through renderSortableHeader, so they are not direct deps of this useMemo.
    [t, term, tCommon, isSuperAdmin, hasChatbot, renderSortableHeader, canCreateManualPayment, puedeVerClientes, navigate, fullBasePath],
  )

  // Filter columns based on visibility settings
  const filteredColumns = useMemo(() => {
    // Columns that should always be visible (not customizable)
    const alwaysVisibleColumns = ['ai', 'actions', 'row-actions']
    return columns.filter(col => {
      // Get column id (either from 'id' or 'accessorKey')
      const colId = col.id || (col as any).accessorKey
      // Always show columns without id
      if (!colId) return true
      // Always show AI and superadmin actions columns (they have their own visibility logic)
      if (alwaysVisibleColumns.includes(colId)) return true
      return visibleColumns.includes(colId)
    })
  }, [columns, visibleColumns])

  // Sólo ordena lo cargado: los filtros los aplica el SERVIDOR (arriba, en `listQuery`).
  const sortedData = useMemo(() => {
    if (!sortField) return ordersLoaded

    return [...ordersLoaded].sort((a: any, b: any) => {
      let aValue: any
      let bValue: any

      switch (sortField) {
        case 'createdAt':
          aValue = new Date(a.createdAt).getTime()
          bValue = new Date(b.createdAt).getTime()
          break
        case 'waiterName': {
          const aWaiter = a.servedBy || a.createdBy
          const bWaiter = b.servedBy || b.createdBy
          aValue = aWaiter ? aWaiter.firstName.toLowerCase() : ''
          bValue = bWaiter ? bWaiter.firstName.toLowerCase() : ''
          break
        }
        case 'status':
          aValue = a.status || ''
          bValue = b.status || ''
          break
        case 'tipAmount':
          // Los importes llegan como texto («90» > «100»): se comparan como números.
          aValue = Number(a.tipAmount) || 0
          bValue = Number(b.tipAmount) || 0
          break
        case 'total':
          aValue = Number(a.total) || 0
          bValue = Number(b.total) || 0
          break
        default:
          return 0
      }

      if (aValue < bValue) return sortOrder === 'asc' ? -1 : 1
      if (aValue > bValue) return sortOrder === 'asc' ? 1 : -1
      return 0
    })
  }, [ordersLoaded, sortField, sortOrder])

  // Status tab counts — sobre TODAS las órdenes filtradas por el servidor (no sólo la página
  // cargada): "Activos 12" significa 12 en todo el rango. Vienen agregadas.
  const statusTabCounts = useMemo(
    () =>
      orderTabCountsPorPestana(resumenMostrable?.filteredGroups, {
        active: activeSummary?.filteredGroups,
        cancelled: cancelledSummary?.filteredGroups,
      }),
    [resumenMostrable, activeSummary, cancelledSummary],
  )

  // La pestaña ACTIVA dice el total de la MISMA respuesta que trae sus filas (el del pie). Mientras no llega (o con «Con productos
  // anulados» sin confirmar, cuando la tabla espera), el número de la caché compartida (Codex A r4 · R1). Con «Estado» elegido, dos
  // pestañas pueden pedir la misma lista: su número es uno solo, el de la abierta o el de «Todos» (Codex D2 r5 · H4, r6 · H3).
  const orderStatusTabs = useMemo<StatusTab[]>(() => {
    const listaDe = (tab: string) => `${conAnuladosEnLaConsulta(tab, withVoidsPedido)} ${statusesDelListado(tab, statusFilter)}`
    // Sin el resumen general todavía, sin número (las pestañas ya no esperan a que cargue: Codex A r2 · R3).
    const delGeneral = (cuenta: number) => (resumenMostrable !== undefined ? cuenta : undefined)
    // Sin su resumen todavía, o si su última lectura falló, sin número: un «0» o uno viejo mentirían (hz:e9a77248:D4).
    const propios = {
      all: delGeneral(statusTabCounts.all),
      active: numeroDeLaPestana(statusTabCounts.active, activeSummary !== undefined, activeSummaryQuery.isError),
      completed: delGeneral(statusTabCounts.completed),
      cancelled: numeroDeLaPestana(statusTabCounts.cancelled, cancelledSummary !== undefined, cancelledSummaryQuery.isError),
    }
    return (['all', 'active', 'completed', 'cancelled'] as const).map(value => ({
      value,
      label: t(`statusTabs.${value}`),
      count:
        totalDeLaLista !== undefined && listaDe(value) === listaDe(activeStatusTab)
          ? totalDeLaLista
          : listaDe(value) === listaDe('all')
            ? propios.all
            : propios[value],
    }))
  }, [
    t,
    withVoidsPedido,
    statusFilter,
    activeStatusTab,
    statusTabCounts,
    resumenMostrable,
    activeSummary,
    activeSummaryQuery.isError,
    cancelledSummary,
    cancelledSummaryQuery.isError,
    totalDeLaLista,
  ])

  // Summary cards — sobre TODAS las órdenes filtradas (no sólo la página), con los filtros de monto ya aplicados por el servidor
  // (`filteredGroups`): el resumen que llegó con las filas que se ven o, mientras no hay filas, el guardado.
  const resumenDeLasTarjetas = primeraPagina ? primeraPagina.resumen : guardadoDeLaPestana
  // Sin leer no hay tarjetas en $0: sin internet la consulta se pausa sin marcar error, y al reintentar ya no «carga» aunque siga sin datos.
  const consultaDeLaTabla = esperandoAnulados ? summaryQuery : listQuery
  // Sin filas que enseñar (una lista vieja que no se pudo releer, o el filtro sin confirmar), si falla dice que no cargó, no «sin
  // resultados»; y mientras se confirma el filtro, la que falla es esa consulta (Codex D2 r6 · H5).
  const consultaDelAviso = esperandoAnulados || listaVieja ? { ...consultaDeLaTabla, data: undefined } : consultaDeLaTabla
  const tarjetasSinLeer =
    resumenDeLasTarjetas === undefined && (primeraPagina ? !listQuery.isFetching || isFetchingNextPage : falloDeCarga(consultaDeLaTabla))
  const orderSummaryCards = useMemo<SummaryCardItem[]>(() => {
    const { count, total, avgTicket } = tarjetasDe(resumenDeLasTarjetas)
    return [
      { label: t('summaryCards.orders'), value: count, format: 'number' as const },
      { label: t('summaryCards.total'), value: total, format: 'currency' as const },
      { label: t('summaryCards.avgTicket'), value: avgTicket, format: 'currency' as const },
    ]
  }, [resumenDeLasTarjetas, tarjetasDe, t])

  // Columns offered in the ExportDialog. Server resolves each id to a value.
  const exportColumns = useMemo<ExportColumnOption[]>(
    () => [
      { id: 'createdAt', label: t('columns.date'), defaultSelected: true, required: true },
      { id: 'orderNumber', label: t('columns.orderNumber'), defaultSelected: true, required: true },
      { id: 'type', label: t('columns.type'), defaultSelected: true },
      { id: 'customerName', label: t('columns.customer', { defaultValue: 'Cliente' }), defaultSelected: false },
      { id: 'tableName', label: term('table'), defaultSelected: true },
      { id: 'waiterName', label: term('waiter'), defaultSelected: true },
      { id: 'status', label: t('columns.status'), defaultSelected: true },
      { id: 'productsCount', label: t('columns.products', { defaultValue: 'Productos' }), defaultSelected: false },
      { id: 'tipAmount', label: t('columns.tip'), defaultSelected: true },
      { id: 'total', label: t('columns.total'), defaultSelected: true },
      { id: 'orderId', label: 'ID', defaultSelected: false },
    ],
    [t, term],
  )

  // Filters forwarded to the export endpoint — mirrors the listing query params.
  const exportBaseParams = useMemo(() => {
    return {
      ...(listStatuses && { statuses: listStatuses.join(',') }),
      ...(typeFilter.length > 0 && { types: typeFilter.join(',') }),
      ...(tableFilter.length > 0 && { tableIds: tableFilter.join(',') }),
      ...(waiterFilter.length > 0 && { staffIds: waiterFilter.join(',') }),
      ...(debouncedSearchTerm && { search: debouncedSearchTerm }),
      ...(conAnulados && { withVoids: '1' }),
      ...orderService.orderAmountFilterParams('total', totalFilter),
      ...orderService.orderAmountFilterParams('tip', tipFilter),
    }
  }, [listStatuses, typeFilter, tableFilter, waiterFilter, debouncedSearchTerm, conAnulados, totalFilter, tipFilter])

  // Read-only summary of active filters surfaced in the dialog.
  const exportFilterSummary = useMemo<Array<{ label: string; value: string }>>(() => {
    const out: Array<{ label: string; value: string }> = []
    if (listStatuses)
      out.push({ label: t('columns.status'), value: listStatuses.map(s => t(`statuses.${s}`, { defaultValue: s })).join(', ') })
    if (typeFilter.length > 0) out.push({ label: t('columns.type'), value: typeFilter.join(', ') })
    if (tableFilter.length > 0) out.push({ label: term('table'), value: `${tableFilter.length}` })
    if (waiterFilter.length > 0) out.push({ label: term('waiter'), value: `${waiterFilter.length}` })
    if (debouncedSearchTerm) out.push({ label: t('search', { defaultValue: 'Búsqueda' }), value: debouncedSearchTerm })
    if (conAnulados) out.push({ label: t('filters.withVoids'), value: t('filters.withVoidsOn') })
    if (tipFilter) out.push({ label: t('columns.tip'), value: getAmountFilterLabel(tipFilter)! })
    if (totalFilter) out.push({ label: t('columns.total'), value: getAmountFilterLabel(totalFilter)! })
    return out
  }, [listStatuses, typeFilter, tableFilter, waiterFilter, debouncedSearchTerm, conAnulados, tipFilter, totalFilter, t, term])

  return (
    <div className={`p-4 bg-background text-foreground`}>
      <div className="flex flex-wrap lg:flex-nowrap items-start justify-between gap-4 mb-6">
        <PageTitleWithInfo
          title={t('title')}
          className="text-xl font-semibold"
          tooltip={t('info.list', {
            defaultValue: 'Consulta y filtra las ventas de la sucursal, con acceso al detalle y exportación.',
          })}
        />
        <div className="flex flex-wrap items-center gap-2 lg:shrink-0">
          {puedeVerPorCobrar && (
            <Button variant="outline" size="sm" className="h-9 gap-2" onClick={() => navigate('../reports/pay-later-aging')}>
              <Clock className="h-4 w-4" />
              {t('payLater.button', { defaultValue: 'Cuentas por cobrar' })}
            </Button>
          )}
          {canCreateManualPayment && (
            <Button size="sm" className="h-9 gap-1.5" onClick={() => setManualPaymentOpen(true)}>
              <Plus className="h-4 w-4" />
              {tCommon('newManualPayment')}
            </Button>
          )}
        </div>
      </div>

      {(activeStatusTab === 'active' || activeStatusTab === 'cancelled') && resumenMostrable !== undefined && (
        <AvisoDeCarga query={summaryQuery} hayDatos />
      )}
      {/* Las pestañas NUNCA esperan al resumen general (cargando o con «Reintentar»): sólo sus números (Codex A r2 · R3). */}
      <StatusFilterTabs tabs={orderStatusTabs} activeTab={activeStatusTab} onTabChange={setActiveStatusTab} className="mb-4" />
      <SummaryQueryBoundary
        isLoading={resumenDeLasTarjetas === undefined && !tarjetasSinLeer}
        isError={tarjetasSinLeer}
        message={t('summaryUnavailable')}
        retryLabel={tCommon('retry')}
        onRetry={() => void consultaDeLaTabla.refetch()}
      >
        <SummaryCards cards={orderSummaryCards} className="mb-4" />
      </SummaryQueryBoundary>

      {/* Pay-Later Alert Banner - Uses backend data for accurate counts */}
      {puedeVerPorCobrar && payLaterSummary && payLaterSummary.total_count > 0 && (
        <div
          className="mb-4 p-4 rounded-lg bg-red-50 dark:bg-red-900/20 cursor-pointer hover:bg-red-100 dark:hover:bg-red-900/30 transition-colors"
          onClick={() => navigate('../reports/pay-later-aging')}
        >
          <div className="flex items-center gap-3">
            <Clock className="h-5 w-5 text-red-600 dark:text-red-400" />
            <div className="flex-1">
              <p className="font-semibold text-red-900 dark:text-red-200">
                {t('payLater.banner.title', { defaultValue: '⚠️ Cuentas por cobrar pendientes' })}
              </p>
              <p className="text-sm text-red-700 dark:text-red-300">
                {payLaterSummary.total_count} {payLaterSummary.total_count === 1 ? 'cuenta' : 'cuentas'} pendiente
                {payLaterSummary.total_count === 1 ? '' : 's'} de pago - {Currency(payLaterSummary.total_balance)}
              </p>
            </div>
            <span className="text-xs text-red-600 dark:text-red-400">
              {t('payLater.banner.viewDetails', { defaultValue: 'Ver reporte →' })}
            </span>
          </div>
        </div>
      )}

      <DataTable
        // Esperando la confirmación de «Con productos anulados»: la tabla carga; si el resumen falló, el aviso (con «Reintentar»)
        // es el suyo y no un «sin resultados».
        query={consultaDelAviso}
        data={sortedData}
        rowCount={totalOrders}
        columns={filteredColumns}
        isLoading={isLoading || ((esperandoAnulados || listaVieja) && !falloDeCarga(consultaDeLaTabla))}
        enableSearch={false}
        showColumnCustomizer={false}
        tableId="orders:main"
        // Abrir una cuenta conserva la dirección (pestaña, fechas y filtro): al cerrarla se vuelve a lo mismo.
        clickableRow={row => ({
          to: `${row.id}${location.search}`,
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
                      placeholder={t('searchPlaceholder', { table: term('table').toLowerCase(), waiter: term('waiter').toLowerCase() })}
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
              {/* Type Filter Pill */}
              <FilterPill
                label={t('columns.type')}
                activeValue={getFilterDisplayLabel(
                  typeFilter.filter(type => tiposQueSeOfrecen(typeOptions, !isNonFoodService).includes(type)),
                  tiposQueSeOfrecen(typeOptions, !isNonFoodService).map(type => ({
                    value: type,
                    label: getOrderTypeDisplayLabel(type),
                  })),
                )}
                isActive={typeFilter.length > 0}
                onClear={() => setTypeFilter([])}
              >
                <CheckboxFilterContent
                  fuente={filterOptionsQuery}
                  title={`Filtrar por: ${t('columns.type').toLowerCase()}`}
                  options={tiposQueSeOfrecen(typeOptions, !isNonFoodService).map(type => ({
                    value: type,
                    label: getOrderTypeDisplayLabel(type),
                  }))}
                  selectedValues={typeFilter.filter(type => tiposQueSeOfrecen(typeOptions, !isNonFoodService).includes(type))}
                  onApply={elegidos => setTypeFilter(tiposQueSeFiltran(elegidos, typeOptions, !isNonFoodService))}
                />
              </FilterPill>

              {/* Table Filter Pill */}
              <FilterPill
                label={term('table')}
                activeValue={getFilterDisplayLabel(
                  tableFilter,
                  tables.map((tb: any) => ({
                    value: tb.id,
                    label: tb.area?.name ? `${tb.area.name} - ${tb.number}` : tb.number,
                  })),
                )}
                isActive={tableFilter.length > 0}
                onClear={() => setTableFilter([])}
              >
                <CheckboxFilterContent
                  fuente={filterOptionsQuery}
                  title={`Filtrar por: ${term('table').toLowerCase()}`}
                  options={tables.map((tb: any) => ({
                    value: tb.id,
                    label: tb.area?.name ? `${tb.area.name} - ${tb.number}` : tb.number,
                  }))}
                  selectedValues={tableFilter}
                  onApply={setTableFilter}
                  searchable={tables.length > 5}
                  searchPlaceholder={`Buscar ${term('table').toLowerCase()}...`}
                />
              </FilterPill>

              {/* Waiter Filter Pill */}
              <FilterPill
                label={term('waiter')}
                activeValue={getFilterDisplayLabel(
                  waiterFilter,
                  waiterOptions.map((w: any) => ({
                    value: w.id,
                    label: `${w.firstName} ${w.lastName}`.trim(),
                  })),
                )}
                isActive={waiterFilter.length > 0}
                onClear={() => setWaiterFilter([])}
              >
                <CheckboxFilterContent
                  fuente={filterOptionsQuery}
                  title={`Filtrar por: ${term('waiter').toLowerCase()}`}
                  options={waiterOptions.map((w: any) => ({
                    value: w.id,
                    label: `${w.firstName} ${w.lastName}`.trim(),
                  }))}
                  selectedValues={waiterFilter}
                  onApply={setWaiterFilter}
                  searchable={waiterOptions.length > 5}
                  searchPlaceholder="Buscar personal..."
                />
              </FilterPill>

              {/* Status Filter Pill — no en «Cancelados»: ahí manda la pestaña y el filtro no haría nada (hz:e9a77248:D4). */}
              {activeStatusTab !== 'cancelled' && (
                <FilterPill
                  label={t('columns.status')}
                  activeValue={getFilterDisplayLabel(
                    statusFilter,
                    statuses.map(s => ({ value: s, label: t(`statuses.${s}`, { defaultValue: s }) })),
                  )}
                  isActive={statusFilter.length > 0}
                  onClear={() => setStatusFilter([])}
                >
                  <CheckboxFilterContent
                    fuente={filterOptionsQuery}
                    title={`Filtrar por: ${t('columns.status').toLowerCase()}`}
                    options={statuses.map(s => ({ value: s, label: t(`statuses.${s}`, { defaultValue: s }) }))}
                    selectedValues={statusFilter}
                    onApply={setStatusFilter}
                  />
                </FilterPill>
              )}

              {/* «Con productos anulados»: ni en «Cancelados» (manda la pestaña, como «Estado») ni con un SERVIDOR viejo. */}
              {activeStatusTab !== 'cancelled' && !anuladosNoDisponible && (
                <FilterPill
                  label={t('filters.withVoids')}
                  activeValue={withVoidsPedido ? t('filters.withVoidsOn') : null}
                  isActive={withVoidsPedido}
                  onClear={() => escribirDireccion({ withVoids: false })}
                >
                  <CheckboxFilterContent
                    title={t('filters.withVoids')}
                    options={[{ value: '1', label: t('filters.withVoids') }]}
                    selectedValues={withVoidsPedido ? ['1'] : []}
                    onApply={valores => escribirDireccion({ withVoids: valores.includes('1') })}
                  />
                </FilterPill>
              )}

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
                { id: 'createdAt', label: t('columns.date'), visible: visibleColumns.includes('createdAt') },
                { id: 'orderNumber', label: t('columns.orderNumber'), visible: visibleColumns.includes('orderNumber'), disabled: true },
                { id: 'customerName', label: t('columns.customer'), visible: visibleColumns.includes('customerName') },
                { id: 'type', label: t('columns.type'), visible: visibleColumns.includes('type') },
                { id: 'productsCount', label: t('columns.products'), visible: visibleColumns.includes('productsCount') },
                { id: 'tableName', label: term('table'), visible: visibleColumns.includes('tableName') },
                { id: 'waiterName', label: term('waiter'), visible: visibleColumns.includes('waiterName') },
                { id: 'status', label: t('columns.status'), visible: visibleColumns.includes('status') },
                { id: 'tipAmount', label: t('columns.tip'), visible: visibleColumns.includes('tipAmount') },
                { id: 'total', label: t('columns.total'), visible: visibleColumns.includes('total'), disabled: true },
              ]}
              onApply={setVisibleColumns}
              label={t('filters.columns', { defaultValue: 'Columnas' })}
              title={t('filters.editColumns', { defaultValue: 'Editar columnas' })}
              triggerVariant="ghost"
              triggerClassName="h-7 px-2 text-xs text-muted-foreground hover:text-foreground hover:bg-muted/60"
            />
            <span className="h-4 w-px bg-border" aria-hidden />
            <button
              type="button"
              onClick={() => setExportOpen(true)}
              // Con «Con productos anulados» sin confirmar el SERVIDOR podría exportar la lista sin filtrar (hz:e9a77248:A).
              disabled={exportarBloqueado}
              data-tour="orders-export-btn"
              className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent disabled:hover:text-muted-foreground"
            >
              <Download className="h-3.5 w-3.5" />
              {t('export.button')}
            </button>
          </>
        }
        footer={
          <InfiniteScrollFooter
            loadedCount={sortedData.length}
            totalCount={totalOrders || undefined}
            // Con una lectura en pausa (sin internet) no se ofrece: ese toque se perdería, y ella sigue sola al volver (Codex D2 r6 · H6).
            hasMore={!listQuery.isPaused && (!!hasNextPage || cortarEn !== undefined)}
            isFetching={listQuery.isFetching}
            // Con la última lectura fallida o páginas que no van, «Cargar más» es a mano y relee: una página más no la da por buena (Codex
            // D2 r5 · H1 y H3). Y sin cortar una relectura que ya va: seguiría desde las páginas de antes.
            onLoadMore={() => (hayQueReleer ? reintentarCarga(listQuery) : void fetchNextPage({ cancelRefetch: false }))}
            // Al tope de filas, las que no caben se ofrecen por «Exportar» (el mismo diálogo), nunca se truncan en silencio.
            onExportClick={exportarBloqueado ? undefined : () => setExportOpen(true)}
            softCap={hayQueReleer ? 0 : SOFT_CAP}
            hardCap={HARD_CAP}
            hidden={isLoading || sortedData.length === 0}
          />
        }
        enableRowSelection
        onRowSelectionChange={setSelectedOrders}
        clearSelectionTrigger={clearSelectionTrigger}
      />

      <SelectionSummaryBar
        selectedRows={selectedOrders}
        fields={[
          { label: t('columns.subtotal', { defaultValue: 'Subtotal' }), getValue: row => Number(row.subtotal) || 0 },
          { label: t('columns.tip'), getValue: row => Number(row.tipAmount) || 0 },
          { label: t('columns.total'), getValue: row => Number(row.total) || 0 },
        ]}
        onClear={() => {
          setSelectedOrders([])
          setClearSelectionTrigger(v => v + 1)
        }}
      />

      {/* Delete confirmation dialog (SUPERADMIN only) */}
      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tCommon('superadmin.delete.title')}</AlertDialogTitle>
            <AlertDialogDescription>
              {tCommon('superadmin.delete.description', { item: orderToDelete?.orderNumber || '' })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tCommon('cancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={deleteOrderMutation.isPending}
            >
              {deleteOrderMutation.isPending ? tCommon('deleting') : tCommon('delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Edit dialog (SUPERADMIN only) */}
      <Dialog open={editDialogOpen} onOpenChange={setEditDialogOpen}>
        <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Badge className="bg-linear-to-r from-amber-400 to-pink-500 text-primary-foreground border-0">
                {tCommon('superadmin.edit.editMode')}
              </Badge>
              {tCommon('superadmin.edit.title')}
            </DialogTitle>
            <DialogDescription>{t('editDialog.description', { id: orderToEdit?.orderNumber || '' })}</DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-4">
            {/* Row 1: Order Number and Status */}
            <div className="grid grid-cols-2 gap-4">
              {/* Order Number (Folio) */}
              <div className="space-y-2">
                <Label htmlFor="edit-orderNumber">{t('columns.orderNumber')}</Label>
                <Input
                  id="edit-orderNumber"
                  value={editValues.orderNumber}
                  onChange={e => setEditValues(prev => ({ ...prev, orderNumber: e.target.value }))}
                  className="border-amber-400/50 focus:border-amber-400 focus:ring-amber-400/20"
                />
              </div>

              {/* Status field */}
              <div className="space-y-2">
                <Label htmlFor="edit-status">{t('columns.status')}</Label>
                <Select
                  value={editValues.status}
                  onValueChange={(value: OrderStatus) => setEditValues(prev => ({ ...prev, status: value }))}
                >
                  <SelectTrigger className="border-amber-400/50 focus:border-amber-400 focus:ring-amber-400/20">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={OrderStatus.PENDING}>{t('statuses.PENDING')}</SelectItem>
                    <SelectItem value={OrderStatus.CONFIRMED}>{t('statuses.CONFIRMED')}</SelectItem>
                    <SelectItem value={OrderStatus.PREPARING}>{t('statuses.PREPARING')}</SelectItem>
                    <SelectItem value={OrderStatus.READY}>{t('statuses.READY')}</SelectItem>
                    <SelectItem value={OrderStatus.COMPLETED}>{t('statuses.COMPLETED')}</SelectItem>
                    <SelectItem value={OrderStatus.CANCELLED}>{t('statuses.CANCELLED')}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Row 2: Type and Date */}
            <div className="grid grid-cols-2 gap-4">
              {/* Type field */}
              <div className="space-y-2">
                <Label htmlFor="edit-type">{t('columns.type')}</Label>
                <Select value={editValues.type} onValueChange={(value: OrderTypeEnum) => setEditValues(prev => ({ ...prev, type: value }))}>
                  <SelectTrigger className="border-amber-400/50 focus:border-amber-400 focus:ring-amber-400/20">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {tiposQueSeOfrecen(Object.values(OrderTypeEnum), !isNonFoodService, editInitial?.type).map(tipo => (
                      <SelectItem key={tipo} value={tipo}>
                        {getOrderTypeDisplayLabel(tipo)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* Date field */}
              <div className="space-y-2">
                <Label htmlFor="edit-createdAt">{t('columns.date')}</Label>
                <Input
                  id="edit-createdAt"
                  type="datetime-local"
                  value={editValues.createdAt}
                  onChange={e => setEditValues(prev => ({ ...prev, createdAt: e.target.value }))}
                  className="border-amber-400/50 focus:border-amber-400 focus:ring-amber-400/20"
                />
              </div>
            </div>

            {/* Row 3: Table and Waiter */}
            <div className="grid grid-cols-2 gap-4">
              {/* Table dropdown */}
              <div className="space-y-2">
                <Label htmlFor="edit-table">{term('table')}</Label>
                <Select
                  value={editValues.tableId || 'none'}
                  onValueChange={value => setEditValues(prev => ({ ...prev, tableId: value === 'none' ? '' : value }))}
                >
                  <SelectTrigger className="border-amber-400/50 focus:border-amber-400 focus:ring-amber-400/20">
                    <SelectValue placeholder={t('detail.fields.noTable', { table: term('table').toLowerCase() })} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">{t('detail.fields.noTable', { table: term('table').toLowerCase() })}</SelectItem>
                    {tablesData?.map((table: Table) => (
                      <SelectItem key={table.id} value={table.id}>
                        {table.area?.name ? `${table.area.name} - ${table.number}` : table.number}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* Waiter dropdown */}
              <div className="space-y-2">
                <Label htmlFor="edit-waiter">{term('waiter')}</Label>
                <Select
                  value={editValues.servedById || 'none'}
                  onValueChange={value => setEditValues(prev => ({ ...prev, servedById: value === 'none' ? '' : value }))}
                >
                  <SelectTrigger className="border-amber-400/50 focus:border-amber-400 focus:ring-amber-400/20">
                    <SelectValue placeholder={t('detail.fields.noWaiter', { waiter: term('waiter').toLowerCase() })} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">{t('detail.fields.noWaiter', { waiter: term('waiter').toLowerCase() })}</SelectItem>
                    {staffData?.data?.map((staff: TeamMember) => (
                      <SelectItem key={staff.id} value={staff.staffId}>
                        {staff.firstName} {staff.lastName}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Row 4: Tip and Total — sólo lectura. El dinero de la orden se deriva de
                los renglones y de los pagos (propina = Payment.tipAmount); editarlo a
                mano dejaba números que ningún reporte podía cuadrar (rebanada 0 de
                "propina fuera del total", 2026-08-18). El server ignora estos campos. */}
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="edit-tip">{t('columns.tip')}</Label>
                <Input id="edit-tip" type="number" step="0.01" value={editValues.tipAmount ?? ''} readOnly disabled />
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit-total">{t('columns.total')}</Label>
                <Input id="edit-total" type="number" step="0.01" value={editValues.total ?? ''} readOnly disabled />
              </div>
              <p className="col-span-2 text-xs text-muted-foreground">
                El total y la propina se calculan de los renglones y de los pagos registrados; no se editan a mano. Para corregir dinero:
                ajusta los renglones, registra un pago o un reembolso.
              </p>
            </div>

            {/* Row 5: Customer Name */}
            <div className="space-y-2">
              <Label htmlFor="edit-customerName">{t('columns.customer')}</Label>
              <Input
                id="edit-customerName"
                value={editValues.customerName}
                onChange={e => setEditValues(prev => ({ ...prev, customerName: e.target.value }))}
                className="border-amber-400/50 focus:border-amber-400 focus:ring-amber-400/20"
                placeholder={t('detail.fields.customerPlaceholder')}
              />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setEditDialogOpen(false)}>
              {tCommon('cancel')}
            </Button>
            <Button
              onClick={confirmEdit}
              disabled={updateOrderMutation.isPending}
              className="bg-linear-to-r from-amber-400 to-pink-500 hover:from-amber-500 hover:to-pink-600 text-primary-foreground border-0"
            >
              {updateOrderMutation.isPending ? tCommon('saving') : tCommon('save')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Products-only dialog — opens when user clicks "N productos" in the list */}
      <Dialog open={!!productsDialogOrder} onOpenChange={open => !open && setProductsDialogOrder(null)}>
        <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {productsDialogOrder?.orderNumber
                ? t('productsDialog.title', { number: formatOrderNumber(productsDialogOrder.orderNumber) })
                : t('productsDialog.title', { number: '' })}
            </DialogTitle>
          </DialogHeader>
          {productsDialogLoading ? (
            <p className="py-6 text-center text-sm text-muted-foreground">{t('productsDialog.loading')}</p>
          ) : productsDialogFullOrder ? (
            <ItemsSection order={productsDialogFullOrder} />
          ) : (
            <p className="py-6 text-center text-sm text-muted-foreground">{t('productsDialog.empty')}</p>
          )}
        </DialogContent>
      </Dialog>

      {/* Square-style drawer: URL /orders/:orderId opens this Sheet over the list.
          OrderDrawerContent renders its own header (with X) and handles its own scroll. */}
      <Sheet
        open={!!drawerOrderId}
        onOpenChange={open => {
          if (!open) navigate(`${fullBasePath}/orders${location.search}`)
        }}
      >
        <SheetContent side="right" className="w-full sm:max-w-2xl p-0 [&>button]:hidden">
          {drawerOrderId && (
            <OrderDrawerContent orderId={drawerOrderId} onClose={() => navigate(`${fullBasePath}/orders${location.search}`)} />
          )}
        </SheetContent>
      </Sheet>

      <ManualPaymentDialog open={manualPaymentOpen} onClose={() => setManualPaymentOpen(false)} venueId={venueId} />

      {/* Advanced export dialog — date range, columns, format. Backend streams the file. */}
      <ExportDialog
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        title={t('export.title', { defaultValue: 'Exportar ventas' })}
        endpoint={`/api/v1/dashboard/venues/${venueId}/orders/export`}
        baseParams={exportBaseParams}
        columns={exportColumns}
        initialDateFrom={dateRange.from}
        initialDateTo={dateRange.to}
        estimatedCount={conteoParaExportar(sortedData.length, totalOrders)}
        filenameStem="orders"
        segundoPlano={venueId ? { venueId, kind: 'ordenes' } : undefined}
        activeFilterSummary={exportFilterSummary}
        envioBloqueado={exportarBloqueado}
        horaDeCorte={HORA_DE_CORTE}
      />
    </div>
  )
}
