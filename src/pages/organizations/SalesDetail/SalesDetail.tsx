/**
 * Org-level "Ventas — Detalle" view (PlayTelecom / Walmart).
 *
 * Back-office surface to approve or reject SIM-sale documentation across
 * ALL venues in the organization in a single screen. Each row is one sale
 * verification; clicking a row opens approve/reject dialogs that hit the
 * org-scoped backend endpoint. The TPV gets a socket event on success.
 *
 * Patterns followed (mandatory per .claude/rules/ui-patterns.md):
 *   - FilterPill for filters
 *   - Expandable search bar (300ms debounce)
 *   - DataTable with memoized columns
 *   - Receipt photo zoom via Dialog (image preview)
 */

import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Search,
  ImageIcon,
  CheckCircle2,
  XCircle,
  Ban,
  ChevronLeft,
  ChevronRight,
  Download,
  Loader2,
  FileSpreadsheet,
  FileText,
  RotateCcw,
  ExternalLink,
  ZoomIn,
  ZoomOut,
  Smartphone,
  Pencil,
  AlertTriangle,
} from 'lucide-react'
import { DateTime } from 'luxon'
import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { falloDeCarga } from '@/lib/falloDeCarga'
import { useCurrentOrganization } from '@/hooks/use-current-organization'
import { useDebounce } from '@/hooks/useDebounce'
import { useIsMobile } from '@/hooks/use-mobile'
import { useOrgPromoters } from '@/hooks/use-org-staff-by-role'
import { useToast } from '@/hooks/use-toast'
import { useAuth } from '@/context/AuthContext'
import { useVenueDateTime, getLast30Days } from '@/utils/datetime'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { FilterPill } from '@/components/filters/FilterPill'
import { CheckboxFilterContent } from '@/components/filters/CheckboxFilterContent'
import { SingleSelectFilterContent } from '@/components/filters/SingleSelectFilterContent'
import { DateRangePicker } from '@/components/date-range-picker'
import { GlassCard } from '@/components/ui/glass-card'
import { cn } from '@/lib/utils'
import { exportToExcel, exportToCSV, generateFilename } from '@/utils/export'
import { ReviewSaleDialog, type ReviewMode } from '@/pages/playtelecom/Sales/components/ReviewSaleDialog'
import { SummaryQueryBoundary } from '@/components/SummaryQueryBoundary'
import { EditSaleDialog } from './components/EditSaleDialog'
import { applyClientSaleFilters } from './clientFilters'
import { LinkingNumberCell } from './components/LinkingNumberCell'
import { NumberAlertBadges } from './components/NumberAlertBadges'
import {
  listOrgSaleVerifications,
  getOrgSalesSummary,
  reopenOrgSaleVerification,
  useOrgLinkingNumberEnabled,
  numberAlertText,
  SALE_TYPE_LABELS,
  PAYMENT_FORM_LABELS,
  type ListOrgSalesParams,
  type OrgSaleRow,
  type PaymentForm,
  type PaymentMethod,
  type SaleType,
} from '@/services/saleVerification.org.service'
import { SALE_VERIFICATION_REJECTION_REASON_LABELS, type SaleVerificationStatus } from '@/services/saleVerification.service'

const PAGE_SIZE = 25
const EXPORT_PAGE_SIZE = 200 // backend cap
const MAX_EXPORT_ROWS = 10_000
const EXPORT_TZ = 'America/Mexico_City'

const STATUS_OPTIONS: { value: SaleVerificationStatus; label: string }[] = [
  { value: 'PENDING', label: 'En revisión por administración' },
  { value: 'COMPLETED', label: 'Aprobada' },
  { value: 'FAILED', label: 'Revisar por promotor' },
  { value: 'REJECTED', label: 'Rechazada' },
]

// "eSIM" is a SIM type, not a sale type — eSIM sales are now classified as
// línea nueva / portabilidad (backend deriveSaleType, 2026-06-08), so the ESIM
// filter would never match any row. The SaleType/SALE_TYPE_LABELS ESIM member
// is kept for backwards compatibility but is no longer offered as a filter.
const SALE_TYPE_OPTIONS: { value: SaleType; label: string }[] = [
  { value: 'LINEA_NUEVA', label: SALE_TYPE_LABELS.LINEA_NUEVA },
  { value: 'PORTABILIDAD', label: SALE_TYPE_LABELS.PORTABILIDAD },
]

type NumberAlertFilter = NonNullable<ListOrgSalesParams['numberAlert']>

const NUMBER_ALERT_OPTIONS: { value: NumberAlertFilter; label: string }[] = [
  { value: 'any', label: 'Cualquiera' },
  { value: 'duplicate', label: 'Repetido' },
  { value: 'missing', label: 'Falta' },
  { value: 'not10', label: '9 dígitos' },
]

const PAYMENT_FORM_OPTIONS: { value: PaymentForm; label: string }[] = [
  { value: 'CASH', label: PAYMENT_FORM_LABELS.CASH },
  { value: 'CARD', label: PAYMENT_FORM_LABELS.CARD },
  { value: 'OTHER', label: PAYMENT_FORM_LABELS.OTHER },
  { value: 'NONE', label: PAYMENT_FORM_LABELS.NONE },
]

function statusBadge(status: SaleVerificationStatus) {
  if (status === 'COMPLETED')
    return (
      <Badge className="bg-green-100 text-green-700 border-green-200 dark:bg-green-900/30 dark:text-green-300 dark:border-green-700">
        Aprobada
      </Badge>
    )
  if (status === 'FAILED')
    return (
      <Badge className="bg-yellow-100 text-yellow-700 border-yellow-200 dark:bg-yellow-900/30 dark:text-yellow-300 dark:border-yellow-700">
        Revisar por promotor
      </Badge>
    )
  if (status === 'REJECTED')
    return (
      <Badge className="bg-red-100 text-red-700 border-red-200 dark:bg-red-900/30 dark:text-red-300 dark:border-red-700">
        Rechazada
      </Badge>
    )
  return <Badge className="bg-muted text-muted-foreground border-input">En revisión por administración</Badge>
}

/** "Tipo de venta" column: the actual sale type (Línea nueva / Portabilidad). */
function saleTypeLabel(row: OrgSaleRow): string {
  return SALE_TYPE_LABELS[row.saleType]
}

/** Export "Mes" column: Spanish month + year ("Abril 2026") in venue timezone. */
function monthLabel(createdAt: string, venueTz: string): string {
  const raw = DateTime.fromISO(createdAt, { zone: 'utc' }).setZone(venueTz).setLocale('es-MX').toFormat('LLLL yyyy')
  return raw.charAt(0).toUpperCase() + raw.slice(1)
}

/**
 * "Forma de pago" column. A $0 sale is a giveaway, so the payment form is
 * "Gratis" — otherwise map the payment method (Efectivo / Tarjeta / …).
 */
function paymentFormLabel(row: OrgSaleRow): string {
  if (row.payment != null && Number(row.payment.amount) === 0) return 'Gratis'
  return PAYMENT_FORM_LABELS[row.payment?.paymentForm ?? 'NONE']
}

/** Receiving venue (where the SIM was registered into inventory). */
function receivedFromLabel(row: OrgSaleRow): string {
  return row.registeredFromVenue?.name ?? '—'
}

/** A "Virtual" receiving venue is operationally significant — flag it for control. */
function isVirtualOrigin(row: OrgSaleRow): boolean {
  return row.registeredFromVenue?.name?.trim().toLowerCase() === 'virtual'
}

export default function SalesDetail() {
  const { orgId, orgSlug, organization } = useCurrentOrganization()
  const { formatDate, formatTime } = useVenueDateTime()
  const { activeVenue, user } = useAuth()
  const { toast } = useToast()
  const isMobile = useIsMobile()
  const navigate = useNavigate()

  // Jump from a sale to its TPV in the org Terminals page. The terminals page
  // reads `?terminal=<id>` from the URL and opens that terminal's drawer.
  const goToTerminal = (terminalId: string) => {
    if (!orgId) return
    navigate(`/organizations/${orgId}/terminals?terminal=${terminalId}`)
  }

  const venueTz = activeVenue?.timezone || EXPORT_TZ
  const [dateRange, setDateRange] = useState<{ from: Date; to: Date }>(() => {
    const r = getLast30Days(venueTz)
    return { from: r.from, to: r.to }
  })
  const fromDateStr = useMemo(() => DateTime.fromJSDate(dateRange.from).setZone(venueTz).toFormat('yyyy-LL-dd'), [dateRange.from, venueTz])
  const toDateStr = useMemo(() => DateTime.fromJSDate(dateRange.to).setZone(venueTz).toFormat('yyyy-LL-dd'), [dateRange.to, venueTz])

  // Export state
  const [exporting, setExporting] = useState(false)
  const [exportProgress, setExportProgress] = useState<{ fetched: number; total: number } | null>(null)

  // Filters
  const [statusFilter, setStatusFilter] = useState<string[]>([])
  const [saleTypeFilter, setSaleTypeFilter] = useState<string[]>([])
  const [paymentFormFilter, setPaymentFormFilter] = useState<string[]>([])
  const [venueFilter, setVenueFilter] = useState<string[]>([])
  // Promotor filter — single-select, server-side via staffId. Per Isaac (2026-06-25):
  // "por promotor a la vez" → one promotor narrows results across ALL pages.
  const [staffFilter, setStaffFilter] = useState<string | null>(null)
  // Número de vinculación (sólo PlayTelecom, interruptor de la organización). `undefined` = todavía no se sabe: ni se
  // esconde como apagado ni se exporta sin sus columnas.
  const linking = useOrgLinkingNumberEnabled(orgId)
  const linkingOn = linking.enabled === true
  const [numberAlertFilter, setNumberAlertFilter] = useState<NumberAlertFilter | null>(null)

  // Search + pagination
  const [search, setSearch] = useState('')
  const [isSearchOpen, setIsSearchOpen] = useState(false)
  const debouncedSearch = useDebounce(search, 300)
  const [pageNumber, setPageNumber] = useState(1)

  // Review dialog state
  const [reviewVerification, setReviewVerification] = useState<OrgSaleRow | null>(null)
  const [reviewMode, setReviewMode] = useState<ReviewMode>('approve')
  const [reviewOpen, setReviewOpen] = useState(false)

  // Reopen-approved dialog state (OWNER-only flow per spec)
  const [reopenRow, setReopenRow] = useState<OrgSaleRow | null>(null)
  const [reopenReason, setReopenReason] = useState('')
  const [reopenSubmitting, setReopenSubmitting] = useState(false)
  const queryClient = useQueryClient()
  // Gate the "Reabrir" button by user role. useAccess() doesn't work here
  // because the org-portal context has no venueId — its query is disabled and
  // can() always returns false (see use-access.ts: enabled: !!venueId). Per
  // spec: only OWNER (Isaac, Daniel) + SUPERADMIN can reopen approved sales.
  // The backend additionally enforces `sale-verifications:reopen` permission
  // and SERIALIZED_INVENTORY-active on the venue's org, so this client gate is
  // purely for UX (hide a button that would 403 anyway).
  const canReopen = user?.role === 'OWNER' || user?.role === 'SUPERADMIN'
  const canEdit = user?.role === 'OWNER' || user?.role === 'SUPERADMIN'
  const [editRow, setEditRow] = useState<OrgSaleRow | null>(null)

  // Photo preview state
  const [photoPreview, setPhotoPreview] = useState<string | null>(null)
  // Per Isaac's request (2026-05-28): zoom support inside the Evidencia modal.
  // Click the image toggles fit-to-screen <-> native 1:1 (with scroll if it overflows).
  // The "Abrir original" link opens the raw URL in a new tab as a bulletproof fallback
  // — the browser's native zoom (Cmd+= / scroll) always works, even if our in-modal
  // zoom misbehaves on a weird device.
  const [photoZoomed, setPhotoZoomed] = useState(false)

  const listParams = useMemo<ListOrgSalesParams>(
    () => ({
      pageSize: PAGE_SIZE,
      pageNumber,
      status: statusFilter.length === 1 ? (statusFilter[0] as SaleVerificationStatus) : undefined,
      // Note: the backend supports a single value for these — when the user selects multiple
      // we let the frontend display them all and skip server filter (broad fetch). For PlayTelecom's
      // 38 venues with paginated results this is acceptable; can be tightened later.
      venueId: venueFilter.length === 1 ? venueFilter[0] : undefined,
      // Promotor — single-select, always server-side (filters across all pages).
      staffId: staffFilter ?? undefined,
      isPortabilidad:
        saleTypeFilter.length === 1 && saleTypeFilter[0] === 'PORTABILIDAD'
          ? true
          : saleTypeFilter.length === 1 && saleTypeFilter[0] === 'LINEA_NUEVA'
            ? false
            : undefined,
      paymentMethod: paymentFormFilter.length === 1 && paymentFormFilter[0] === 'CASH' ? ('CASH' as PaymentMethod) : undefined,
      search: debouncedSearch.trim() || undefined,
      fromDate: fromDateStr,
      toDate: toDateStr,
      numberAlert: linkingOn ? (numberAlertFilter ?? undefined) : undefined,
    }),
    [
      pageNumber,
      statusFilter,
      venueFilter,
      staffFilter,
      saleTypeFilter,
      paymentFormFilter,
      debouncedSearch,
      fromDateStr,
      toDateStr,
      linkingOn,
      numberAlertFilter,
    ],
  )

  const listQuery = useQuery({
    queryKey: ['org', orgId, 'sale-verifications', listParams],
    queryFn: () => listOrgSaleVerifications(orgId!, listParams),
    enabled: !!orgId,
    staleTime: 30_000,
  })

  const summaryQuery = useQuery({
    queryKey: ['org', orgId, 'sales-summary', fromDateStr, toDateStr],
    queryFn: () => getOrgSalesSummary(orgId!, { fromDate: fromDateStr, toDate: toDateStr }),
    enabled: !!orgId,
    staleTime: 60_000,
  })

  // Promotores for the "Promotor" filter dropdown — full org list (any-staff
  // /promoters endpoint), so options aren't limited to the current page.
  const promotersQuery = useOrgPromoters(orgId)

  // Client-side filter pass — handles multi-select cases the backend serves broadly
  const rows = useMemo(
    () =>
      applyClientSaleFilters(listQuery.data?.data ?? [], {
        status: statusFilter,
        saleType: saleTypeFilter,
        paymentForm: paymentFormFilter,
        venue: venueFilter,
      }),
    [listQuery.data?.data, statusFilter, saleTypeFilter, paymentFormFilter, venueFilter],
  )

  const pagination = listQuery.data?.pagination
  // Con el filtro de alertas el servidor puede negarse («acota las fechas»): se dice en vez de «No hay ventas».
  const alertFilterError =
    linkingOn && numberAlertFilter && listQuery.isError
      ? ((listQuery.error as any)?.response?.data?.message ?? 'No se pudo cargar la lista. Intenta de nuevo.')
      : null
  const colCount = linkingOn ? 17 : 16
  const totalPages = pagination?.totalPages ?? 1
  const totalCount = pagination?.totalCount ?? 0

  // Build venue options dynamically from results so we don't need a separate endpoint.
  const venueOptions = useMemo(() => {
    const seen = new Map<string, string>()
    for (const r of listQuery.data?.data ?? []) {
      if (!seen.has(r.venue.id)) seen.set(r.venue.id, r.venue.name)
    }
    return Array.from(seen.entries()).map(([id, name]) => ({ value: id, label: name }))
  }, [listQuery.data?.data])

  // Promotor options (id → "Nombre Apellido") + the selected promotor's label
  // for the pill. Sourced from the full org promoter list, searchable.
  const promoterOptions = useMemo(
    () => (promotersQuery.data ?? []).map(p => ({ value: p.id, label: p.fullName })),
    [promotersQuery.data],
  )
  const selectedPromoterLabel = useMemo(
    () => promoterOptions.find(o => o.value === staffFilter)?.label ?? null,
    [promoterOptions, staffFilter],
  )

  const openReopen = (row: OrgSaleRow) => {
    setReopenRow(row)
    setReopenReason('')
  }

  const submitReopen = async () => {
    if (!orgId || !reopenRow) return
    const trimmed = reopenReason.trim()
    if (trimmed.length < 5) {
      toast({
        title: 'Motivo muy corto',
        description: 'Escribe al menos 5 caracteres explicando por qué reabres la revisión.',
        variant: 'destructive',
      })
      return
    }
    setReopenSubmitting(true)
    try {
      await reopenOrgSaleVerification(orgId, reopenRow.id, { reason: trimmed })
      toast({
        title: 'Revisión reabierta',
        description: `La venta volvió a estado Pendiente. Queda registrado el motivo y quién la reabrió.`,
      })
      setReopenRow(null)
      setReopenReason('')
      // Refresh list + summary counts
      await queryClient.invalidateQueries({ queryKey: ['org', orgId, 'sale-verifications'] })
      await queryClient.invalidateQueries({ queryKey: ['org', orgId, 'sales-summary'] })
    } catch (err: any) {
      toast({
        title: 'No se pudo reabrir',
        description: err?.response?.data?.message ?? err?.message ?? 'Intenta de nuevo.',
        variant: 'destructive',
      })
    } finally {
      setReopenSubmitting(false)
    }
  }

  const openReview = (row: OrgSaleRow, mode: ReviewMode) => {
    setReviewVerification(row)
    setReviewMode(mode)
    setReviewOpen(true)
  }

  // ============================================================
  // Export handler — chunked fetch, capped at MAX_EXPORT_ROWS
  // ============================================================
  // Loops pageSize=200 (backend cap) until totalPages reached.
  // Sequential to keep DB pool pressure predictable, with progress
  // toast and a hard cap so the browser never balloons memory on
  // a runaway query.
  const handleExport = async (format: 'xlsx' | 'csv') => {
    if (!orgId || exporting) return
    setExporting(true)
    setExportProgress({ fetched: 0, total: 0 })

    try {
      const baseParams: ListOrgSalesParams = {
        ...listParams,
        pageNumber: 1,
        pageSize: EXPORT_PAGE_SIZE,
      }

      const fetched: OrgSaleRow[] = []
      let pageNumber = 1
      let totalPages = 1
      let totalCount = 0
      let restarts = 0

      // First request seeds totalPages / totalCount
      while (pageNumber <= totalPages) {
        const resp = await listOrgSaleVerifications(orgId, { ...baseParams, pageNumber })
        // A sale left the period while we were reading it (sent back and submitted again): the rest moved up one
        // place, so the next page would skip somebody else's sale. Start over instead of downloading a short file.
        if (resp.pagination.totalCount < totalCount) {
          if (++restarts > 3) throw new Error('Las ventas cambiaron mientras se descargaban. Vuelve a exportar.')
          fetched.length = 0
          pageNumber = 1
          totalPages = 1
          totalCount = 0
          continue
        }
        fetched.push(...resp.data)
        totalPages = resp.pagination.totalPages
        totalCount = resp.pagination.totalCount
        setExportProgress({ fetched: fetched.length, total: totalCount })

        if (fetched.length >= MAX_EXPORT_ROWS) {
          toast({
            title: 'Demasiados registros',
            description: `Hay ${totalCount.toLocaleString('es-MX')} ventas que cumplen los filtros (máx ${MAX_EXPORT_ROWS.toLocaleString('es-MX')}). Acorta el rango de fechas y vuelve a exportar.`,
            variant: 'destructive',
          })
          return
        }
        pageNumber++
      }

      // Mismos filtros de navegador que la tabla: el Excel es el mismo conjunto que se ve en pantalla.
      const accumulated = applyClientSaleFilters(fetched, {
        status: statusFilter,
        saleType: saleTypeFilter,
        paymentForm: paymentFormFilter,
        venue: venueFilter,
      })

      if (accumulated.length === 0) {
        toast({
          title: 'Sin datos para exportar',
          description: 'No hay ventas en el rango y filtros seleccionados.',
          variant: 'destructive',
        })
        return
      }

      // El servidor las manda por la fecha del cobro; el archivo va por la de la venta, la más nueva arriba.
      accumulated.sort((a, b) => b.createdAt.localeCompare(a.createdAt))

      const rows = accumulated.map((r, idx) => ({
        '#': idx + 1,
        'ID Venta': r.id,
        'ID SIM': r.serialNumbers[0] ?? '',
        ...(linkingOn
          ? {
              'Número de vinculación': r.linkingNumber ?? '',
              'Número portado': r.portedNumber ?? '',
              'Alertas de número': (r.numberAlerts ?? []).map(numberAlertText).join(' | '),
            }
          : {}),
        'SIMs Adicionales': r.serialNumbers.slice(1).join(', '),
        'Tipo SIM': r.category?.name ?? '',
        'Sucursal Receptora': receivedFromLabel(r),
        Fecha: DateTime.fromISO(r.createdAt, { zone: 'utc' }).setZone(venueTz).toFormat('yyyy-LL-dd'),
        Hora: DateTime.fromISO(r.createdAt, { zone: 'utc' }).setZone(venueTz).toFormat('HH:mm:ss'),
        // Mes en español ("Abril 2026") — pedido PlayTelecom para pivotear por mes en Excel.
        Mes: monthLabel(r.createdAt, venueTz),
        Promotor: r.staff ? `${r.staff.firstName} ${r.staff.lastName}`.trim() : '',
        'Email Promotor': r.staff?.email ?? '',
        Ciudad: r.venue.city ?? '',
        Tienda: r.venue.name,
        TPV: r.terminal?.name ?? '',
        'TPV Serial': r.terminal?.serialNumber ?? '',
        'Tipo de Venta': saleTypeLabel(r),
        'Forma de Pago': paymentFormLabel(r),
        'Monto MXN': r.payment?.amount ?? 0,
        Status:
          r.status === 'COMPLETED'
            ? 'Aprobada'
            : r.status === 'FAILED'
              ? 'Revisar por promotor'
              : r.status === 'PENDING'
                ? 'En revisión por administración'
                : r.status === 'REJECTED'
                  ? 'Rechazada'
                  : r.status,
        'Razones de Rechazo': r.rejectionReasons.map(rr => SALE_VERIFICATION_REJECTION_REASON_LABELS[rr] ?? rr).join('; '),
        'Notas de Revisión': r.reviewNotes ?? '',
        'Revisado Por': r.reviewedBy ? `${r.reviewedBy.firstName} ${r.reviewedBy.lastName}`.trim() : '',
        'Fecha Revisión': r.reviewedAt ? DateTime.fromISO(r.reviewedAt, { zone: 'utc' }).setZone(venueTz).toFormat('yyyy-LL-dd HH:mm:ss') : '',
        'Evidencias (count)': r.photos.length,
        // Al final: no recorre las columnas que el negocio ya usa en sus hojas.
        'Fecha original': DateTime.fromISO(r.originalCreatedAt ?? r.createdAt, { zone: 'utc' })
          .setZone(venueTz)
          .toFormat('yyyy-LL-dd HH:mm:ss'),
      }))

      const filename = generateFilename(`ventas-${orgSlug ?? orgId}`, `${fromDateStr}-a-${toDateStr}`)

      if (format === 'xlsx') {
        await exportToExcel(rows, filename, 'Ventas')
      } else {
        exportToCSV(rows, filename)
      }

      toast({
        title: format === 'xlsx' ? 'Excel descargado' : 'CSV descargado',
        description: `${rows.length.toLocaleString('es-MX')} ventas · ${filename}.${format}`,
      })
    } catch (err: any) {
      console.error('Export error:', err)
      toast({
        title: 'Error al exportar',
        description: err?.response?.data?.message ?? err?.message ?? 'Intenta de nuevo en unos momentos.',
        variant: 'destructive',
      })
    } finally {
      setExporting(false)
      setExportProgress(null)
    }
  }

  if (!orgId) {
    return (
      <div className="p-6">
        <p className="text-muted-foreground">No se pudo determinar el negocio.</p>
      </div>
    )
  }

  return (
    <div className="p-4 md:p-6 space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight">Ventas — Detalle</h1>
          <p className="text-xs sm:text-sm text-muted-foreground">
            {organization?.name ?? 'Negocio'} · Aprobar o rechazar documentación
          </p>
        </div>
      </div>

      {/* Summary cards: sin leer el resumen no hay contadores en 0. */}
      <AvisoDeCarga query={summaryQuery} hayDatos={summaryQuery.data !== undefined} />
      {!(summaryQuery.data === undefined && falloDeCarga(summaryQuery)) && (
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          <SummaryCard label="Total ventas" value={summaryQuery.data?.totalCount ?? 0} loading={summaryQuery.data === undefined} />
          <SummaryCard label="Aprobadas" value={summaryQuery.data?.completedCount ?? 0} loading={summaryQuery.data === undefined} tone="success" />
          <SummaryCard
            label="En revisión por administración"
            value={summaryQuery.data?.pendingCount ?? 0}
            loading={summaryQuery.data === undefined}
            tone="warning"
          />
          <SummaryCard label="Revisar por promotor" value={summaryQuery.data?.failedCount ?? 0} loading={summaryQuery.data === undefined} tone="danger" />
          <SummaryCard label="Rechazadas" value={summaryQuery.data?.rejectedCount ?? 0} loading={summaryQuery.data === undefined} tone="danger" />
        </div>
      )}

      {/* Date range + export */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <DateRangePicker
          initialDateFrom={dateRange.from}
          initialDateTo={dateRange.to}
          showCompare={false}
          align="start"
          onUpdate={({ range }) => {
            if (!range.to) return
            setDateRange({ from: range.from, to: range.to })
            setPageNumber(1)
          }}
        />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="outline"
              size="sm"
              disabled={exporting || listQuery.isLoading || linking.enabled === undefined}
              className="gap-2"
            >
              {exporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
              {exporting && exportProgress
                ? `${exportProgress.fetched.toLocaleString('es-MX')}${exportProgress.total ? ` / ${exportProgress.total.toLocaleString('es-MX')}` : ''}`
                : 'Exportar'}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={() => handleExport('xlsx')} disabled={exporting}>
              <FileSpreadsheet className="h-4 w-4 mr-2" />
              Excel (.xlsx)
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => handleExport('csv')} disabled={exporting}>
              <FileText className="h-4 w-4 mr-2" />
              CSV (.csv)
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {linking.isError && linking.enabled === undefined && (
        <SummaryQueryBoundary
          isError
          message="No se pudo cargar el número de vinculación"
          retryLabel="Reintentar"
          onRetry={linking.refetch}
        >
          {null}
        </SummaryQueryBoundary>
      )}

      {/* Filters + search bar */}
      <div className="flex items-center gap-2 flex-wrap">
        <div className="flex items-center gap-2 overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0 sm:overflow-visible sm:flex-wrap pb-1 sm:pb-0">
          <FilterPill label="Estado" activeCount={statusFilter.length} onClear={() => setStatusFilter([])}>
            <CheckboxFilterContent
              title="Status de venta"
              options={STATUS_OPTIONS.map(o => ({ value: o.value, label: o.label }))}
              selectedValues={statusFilter}
              onApply={values => {
                setStatusFilter(values)
                setPageNumber(1)
              }}
            />
          </FilterPill>
          <FilterPill label="Tipo de venta" activeCount={saleTypeFilter.length} onClear={() => setSaleTypeFilter([])}>
            <CheckboxFilterContent
              title="Tipo de venta"
              options={SALE_TYPE_OPTIONS.map(o => ({ value: o.value, label: o.label }))}
              selectedValues={saleTypeFilter}
              onApply={values => {
                setSaleTypeFilter(values)
                setPageNumber(1)
              }}
            />
          </FilterPill>
          <FilterPill label="Forma de pago" activeCount={paymentFormFilter.length} onClear={() => setPaymentFormFilter([])}>
            <CheckboxFilterContent
              title="Forma de pago"
              options={PAYMENT_FORM_OPTIONS.map(o => ({ value: o.value, label: o.label }))}
              selectedValues={paymentFormFilter}
              onApply={values => {
                setPaymentFormFilter(values)
                setPageNumber(1)
              }}
            />
          </FilterPill>
          {venueOptions.length > 1 && (
            <FilterPill label="Tienda" activeCount={venueFilter.length} onClear={() => setVenueFilter([])}>
              <CheckboxFilterContent
                title="Tienda"
                options={venueOptions}
                selectedValues={venueFilter}
                onApply={values => {
                  setVenueFilter(values)
                  setPageNumber(1)
                }}
                searchable
              />
            </FilterPill>
          )}
          {promoterOptions.length > 0 && (
            <FilterPill
              label="Promotor"
              activeLabel={selectedPromoterLabel}
              onClear={() => {
                setStaffFilter(null)
                setPageNumber(1)
              }}
            >
              <SingleSelectFilterContent
                title="Promotor"
                options={promoterOptions}
                selectedValue={staffFilter}
                onSelect={value => {
                  setStaffFilter(value)
                  setPageNumber(1)
                }}
                searchable
              />
            </FilterPill>
          )}
          {linkingOn && (
            <FilterPill
              label="Alerta de número"
              activeLabel={NUMBER_ALERT_OPTIONS.find(o => o.value === numberAlertFilter)?.label ?? null}
              onClear={() => {
                setNumberAlertFilter(null)
                setPageNumber(1)
              }}
            >
              <SingleSelectFilterContent
                title="Alerta de número"
                options={NUMBER_ALERT_OPTIONS}
                selectedValue={numberAlertFilter}
                onSelect={value => {
                  setNumberAlertFilter(value as NumberAlertFilter)
                  setPageNumber(1)
                }}
              />
            </FilterPill>
          )}
        </div>

        {/* Search */}
        <div className="ml-auto w-full sm:w-auto">
          {isSearchOpen ? (
            <div className="animate-in fade-in slide-in-from-left-2 duration-200 relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                value={search}
                onChange={e => setSearch(e.target.value)}
                onBlur={() => !search && setIsSearchOpen(false)}
                autoFocus
                placeholder={linkingOn ? 'ID SIM, número, promotor…' : 'ID SIM, promotor…'}
                className="pl-9 rounded-full w-full sm:w-64"
              />
            </div>
          ) : (
            <Button size="icon" variant="outline" className="rounded-full relative" onClick={() => setIsSearchOpen(true)}>
              <Search className="h-4 w-4" />
              {debouncedSearch && <span className="absolute top-1 right-1 size-2 rounded-full bg-primary" />}
            </Button>
          )}
        </div>
      </div>

      {/* Si el servidor rechaza el filtro dice qué hacer («acota las fechas»): ese mensaje vale más que el aviso genérico. */}
      {alertFilterError ? (
        <SummaryQueryBoundary isError message={alertFilterError} retryLabel="Reintentar" onRetry={() => void listQuery.refetch()}>
          {null}
        </SummaryQueryBoundary>
      ) : (
        <AvisoDeCarga query={listQuery} hayDatos={listQuery.data !== undefined} />
      )}

      {/* Mobile card list */}
      {isMobile && (
        <div className="space-y-3">
          {listQuery.data === undefined ? (
            !falloDeCarga(listQuery) && Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-40 w-full" />)
          ) : rows.length === 0 ? (
            <GlassCard className="p-8 text-center text-sm text-muted-foreground">
              {alertFilterError ?? 'No hay ventas que coincidan con los filtros.'}
            </GlassCard>
          ) : (
            rows.map(row => (
              <SaleCard
                key={row.id}
                row={row}
                formatDate={formatDate}
                formatTime={formatTime}
                onPhotoClick={url => setPhotoPreview(url)}
                onReview={mode => openReview(row, mode)}
                onReopen={canReopen ? () => openReopen(row) : undefined}
                onEdit={canEdit ? () => setEditRow(row) : undefined}
                onTerminalClick={row.terminal ? () => goToTerminal(row.terminal!.id) : undefined}
                linking={linkingOn ? { orgId, canEdit } : undefined}
              />
            ))
          )}
          {totalCount > PAGE_SIZE && (
            <div className="flex items-center justify-between px-1 py-2 text-sm">
              <span className="text-muted-foreground text-xs">
                Pág. {pageNumber} de {totalPages} · {totalCount}
              </span>
              <div className="flex items-center gap-1">
                <Button size="icon" variant="outline" disabled={pageNumber === 1} onClick={() => setPageNumber(p => p - 1)}>
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <Button size="icon" variant="outline" disabled={pageNumber >= totalPages} onClick={() => setPageNumber(p => p + 1)}>
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Desktop table */}
      {!isMobile && (
      <GlassCard className="overflow-hidden p-0">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/40 text-xs uppercase text-muted-foreground">
              <tr>
                <th className="px-3 py-2 text-left">ID SIM</th>
                {linkingOn && <th className="px-3 py-2 text-left">Número de vinculación</th>}
                <th className="px-3 py-2 text-left">Tipo de SIM</th>
                <th className="px-3 py-2 text-left">Sucursal receptora</th>
                <th className="px-3 py-2 text-left">Fecha</th>
                <th className="px-3 py-2 text-left">Hora</th>
                <th className="px-3 py-2 text-left">Promotor</th>
                <th className="px-3 py-2 text-left">Ciudad</th>
                <th className="px-3 py-2 text-left">Tienda</th>
                <th className="px-3 py-2 text-left">TPV</th>
                <th className="px-3 py-2 text-left">Tipo de venta</th>
                <th className="px-3 py-2 text-left">Forma de pago</th>
                <th className="px-3 py-2 text-right">Monto</th>
                <th className="px-3 py-2 text-center">Evidencias</th>
                <th className="px-3 py-2 text-left">Estado</th>
                <th className="px-3 py-2 text-left">Razón</th>
                <th className="px-3 py-2 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {listQuery.data === undefined ? (
                !falloDeCarga(listQuery) &&
                Array.from({ length: 8 }).map((_, i) => (
                  <tr key={i} className="border-t border-border/30">
                    <td colSpan={colCount} className="px-3 py-3">
                      <Skeleton className="h-6 w-full" />
                    </td>
                  </tr>
                ))
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={colCount} className="px-3 py-10 text-center text-muted-foreground">
                    {alertFilterError ?? 'No hay ventas que coincidan con los filtros.'}
                  </td>
                </tr>
              ) : (
                rows.map(row => (
                  <tr key={row.id} className="border-t border-border/30 hover:bg-muted/20">
                    <td className="px-3 py-2 font-mono text-xs">{row.serialNumbers[0] ?? '—'}</td>
                    {linkingOn && (
                      <td className="px-3 py-2 whitespace-nowrap">
                        <LinkingNumberCell row={row} orgId={orgId} canEdit={canEdit} />
                      </td>
                    )}
                    <td className="px-3 py-2">{row.category?.name ?? '—'}</td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      {isVirtualOrigin(row) ? (
                        <Badge className="bg-purple-100 text-purple-700 border-purple-200 dark:bg-purple-900/30 dark:text-purple-300 dark:border-purple-700">
                          Virtual
                        </Badge>
                      ) : (
                        <span>{receivedFromLabel(row)}</span>
                      )}
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      {formatDate(row.createdAt)}
                      {row.originalCreatedAt && (
                        <p className="text-xs text-muted-foreground">
                          Original: {formatDate(row.originalCreatedAt)}, {formatTime(row.originalCreatedAt)}
                        </p>
                      )}
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap">{formatTime(row.createdAt)}</td>
                    <td className="px-3 py-2">{row.staff ? `${row.staff.firstName} ${row.staff.lastName}`.trim() : '—'}</td>
                    <td className="px-3 py-2">{row.venue.city ?? '—'}</td>
                    <td className="px-3 py-2">{row.venue.name}</td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      {row.terminal ? (
                        <button
                          type="button"
                          onClick={() => goToTerminal(row.terminal!.id)}
                          className="inline-flex items-center gap-1 text-primary hover:underline cursor-pointer"
                          title={`Ver terminal ${row.terminal.name} (${row.terminal.serialNumber})`}
                        >
                          <Smartphone className="h-3.5 w-3.5" />
                          {row.terminal.name}
                        </button>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-3 py-2">{saleTypeLabel(row)}</td>
                    <td className="px-3 py-2">{paymentFormLabel(row)}</td>
                    <td className="px-3 py-2 text-right font-mono">
                      {row.payment?.amount?.toLocaleString('es-MX', { style: 'currency', currency: 'MXN' }) ?? '—'}
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex items-center justify-center gap-1">
                        {row.photos.length === 0 ? (
                          <span className="text-muted-foreground text-xs">Sin foto</span>
                        ) : (
                          row.photos.map((url, i) => (
                            <button
                              key={i}
                              type="button"
                              onClick={() => setPhotoPreview(url)}
                              className="rounded border border-input p-1 hover:border-foreground transition-colors"
                              title={i === 0 ? 'Vinculación' : 'Portabilidad'}
                            >
                              <ImageIcon className="h-4 w-4" />
                            </button>
                          ))
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-2">{statusBadge(row.status)}</td>
                    <td className={`px-3 py-2 text-xs ${row.numberAlerts?.length ? 'min-w-56' : ''}`}>
                      {row.rejectionReasons.length > 0 || row.reviewNotes?.trim() || row.numberAlerts?.length ? (
                        <div className="space-y-0.5">
                          <NumberAlertBadges alerts={row.numberAlerts ?? []} />
                          {row.rejectionReasons.map(r => (
                            <div key={r} className="text-yellow-700 dark:text-yellow-400">
                              {SALE_VERIFICATION_REJECTION_REASON_LABELS[r]}
                            </div>
                          ))}
                          {row.reviewNotes && <div className="text-muted-foreground italic">{row.reviewNotes}</div>}
                        </div>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex items-center justify-end gap-1">
                        {canEdit && row.hasVerification && (
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-7 px-2 text-blue-700 hover:bg-blue-50 dark:text-blue-300 dark:hover:bg-blue-900/20"
                            onClick={() => setEditRow(row)}
                            data-tour="edit-sale-btn"
                            title="Editar venta"
                          >
                            <Pencil className="h-3.5 w-3.5 mr-1" />
                            Editar
                          </Button>
                        )}
                        {!row.hasVerification ? (
                          <SinEvidencia paymentId={row.paymentId} />
                        ) : row.status === 'PENDING' ? (
                          <>
                            <Button
                              size="sm"
                              variant="outline"
                              className="text-green-700 border-green-200 hover:bg-green-50 dark:hover:bg-green-900/20"
                              onClick={() => openReview(row, 'approve')}
                            >
                              <CheckCircle2 className="h-3.5 w-3.5 mr-1" />
                              Aprobar
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              className="text-yellow-700 border-yellow-200 hover:bg-yellow-50 dark:text-yellow-300 dark:hover:bg-yellow-900/20"
                              onClick={() => openReview(row, 'reject')}
                            >
                              <XCircle className="h-3.5 w-3.5 mr-1" />
                              Revisar
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              className="text-red-700 border-red-200 hover:bg-red-50 dark:hover:bg-red-900/20"
                              onClick={() => openReview(row, 'mark-rejected')}
                              title="Rechazar: venta perdida (no se pudo vincular/portar)"
                            >
                              <Ban className="h-3.5 w-3.5 mr-1" />
                              Rechazar
                            </Button>
                          </>
                        ) : (
                          <div className="flex items-center gap-2">
                            <span className="text-xs text-muted-foreground">
                              {row.reviewedBy ? `por ${row.reviewedBy.firstName}` : 'Revisada'}
                            </span>
                            {row.status === 'COMPLETED' && canReopen && (
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-7 px-2 text-amber-700 hover:bg-amber-50 dark:text-amber-300 dark:hover:bg-amber-900/20"
                                onClick={() => openReopen(row)}
                                title="Reabrir revisión (revertir a Pendiente)"
                              >
                                <RotateCcw className="h-3.5 w-3.5 mr-1" />
                                Reabrir
                              </Button>
                            )}
                          </div>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {totalCount > PAGE_SIZE && (
          <div className="flex items-center justify-between px-3 py-2 border-t border-border/30 text-sm">
            <span className="text-muted-foreground">
              Página {pageNumber} de {totalPages} · {totalCount} ventas
            </span>
            <div className="flex items-center gap-1">
              <Button size="icon" variant="outline" disabled={pageNumber === 1} onClick={() => setPageNumber(p => p - 1)}>
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <Button size="icon" variant="outline" disabled={pageNumber >= totalPages} onClick={() => setPageNumber(p => p + 1)}>
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        )}
      </GlassCard>
      )}

      {/* Review dialog (approve/reject) */}
      <ReviewSaleDialog
        open={reviewOpen}
        mode={reviewMode}
        verification={reviewVerification}
        orgId={orgId}
        // Sólo lo que manda el SERVIDOR (con el interruptor apagado no manda alertas): «desconocido» nunca es «apagado».
        // Se lee de la fila vigente de la lista y no de la copia del clic.
        numberDuplicate={
          !!(rows.find(r => r.id === reviewVerification?.id) ?? reviewVerification)?.numberAlerts?.some(
            a => a.code === 'LINKING_DUPLICATE' || a.code === 'PORTED_DUPLICATE',
          )
        }
        onClose={() => setReviewOpen(false)}
      />

      {/* Edit dialog (OWNER/SUPERADMIN) */}
      <EditSaleDialog open={!!editRow} row={editRow} orgId={orgId} onClose={() => setEditRow(null)} />

      {/* Photo zoom dialog — click image toggles fit <-> native 1:1; "Abrir original" falls back to native browser zoom. */}
      <Dialog
        open={!!photoPreview}
        onOpenChange={open => {
          if (!open) {
            setPhotoPreview(null)
            setPhotoZoomed(false) // reset zoom when closing so the next photo opens fitted
          }
        }}
      >
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <div className="flex items-center justify-between gap-2 pr-6">
              <DialogTitle>Evidencia</DialogTitle>
              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-8 gap-1.5 text-xs"
                  onClick={() => setPhotoZoomed(v => !v)}
                  title={photoZoomed ? 'Ajustar a la ventana' : 'Ver tamaño real'}
                >
                  {photoZoomed ? <ZoomOut className="h-3.5 w-3.5" /> : <ZoomIn className="h-3.5 w-3.5" />}
                  {photoZoomed ? 'Ajustar' : 'Acercar'}
                </Button>
                {photoPreview && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-8 gap-1.5 text-xs"
                    asChild
                    title="Abrir la imagen original en una pestaña nueva (usa el zoom del navegador)"
                  >
                    <a href={photoPreview} target="_blank" rel="noopener noreferrer">
                      <ExternalLink className="h-3.5 w-3.5" />
                      Abrir original
                    </a>
                  </Button>
                )}
              </div>
            </div>
          </DialogHeader>
          {photoPreview && (
            // When zoomed: image renders at its natural size and we let the wrapper scroll
            // in both axes so any tiny text (process IDs, signatures) becomes readable.
            // When not zoomed: classic object-contain fit.
            <div
              className={cn(
                'rounded-md bg-muted',
                photoZoomed ? 'max-h-[80vh] overflow-auto' : 'flex items-center justify-center',
              )}
            >
              <img
                src={photoPreview}
                alt="Evidencia de venta"
                onClick={() => setPhotoZoomed(v => !v)}
                className={cn(
                  'select-none transition-[max-height,width] duration-150',
                  photoZoomed
                    ? 'max-w-none cursor-zoom-out' // native size, scroll if needed
                    : 'w-full h-auto max-h-[80vh] object-contain cursor-zoom-in',
                )}
                draggable={false}
              />
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Reopen-approved dialog — flips a COMPLETED sale back to PENDING with a mandatory reason */}
      <Dialog
        open={!!reopenRow}
        onOpenChange={open => {
          if (!open && !reopenSubmitting) {
            setReopenRow(null)
            setReopenReason('')
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Reabrir revisión</DialogTitle>
            <DialogDescription>
              Esta venta volverá a estado <span className="font-semibold">Pendiente</span> y deberá revisarse de nuevo. El pago, el SIM y la
              comisión no se modifican — solo el estado de revisión.
            </DialogDescription>
          </DialogHeader>
          {reopenRow && (
            <div className="space-y-3 text-sm">
              <div className="rounded-md border border-input bg-muted/30 p-3 space-y-1">
                <div className="font-mono text-xs">{reopenRow.serialNumbers[0] ?? '—'}</div>
                <div className="text-muted-foreground text-xs">
                  {reopenRow.venue.name} · {formatDate(reopenRow.createdAt)}
                </div>
              </div>
              <div className="space-y-1">
                <label htmlFor="reopen-reason" className="text-xs font-medium">
                  Motivo <span className="text-red-600">*</span>
                </label>
                <Textarea
                  id="reopen-reason"
                  value={reopenReason}
                  onChange={e => setReopenReason(e.target.value)}
                  placeholder="Explica por qué se reabre (mínimo 5 caracteres). Queda registrado para auditoría."
                  rows={3}
                  disabled={reopenSubmitting}
                  autoFocus
                />
                <p className="text-[10px] text-muted-foreground">
                  {reopenReason.trim().length}/5 mínimo · queda en el log junto con tu nombre y la fecha.
                </p>
              </div>
            </div>
          )}
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setReopenRow(null)
                setReopenReason('')
              }}
              disabled={reopenSubmitting}
            >
              Cancelar
            </Button>
            <Button
              onClick={submitReopen}
              disabled={reopenSubmitting || reopenReason.trim().length < 5}
              className="bg-amber-600 hover:bg-amber-700 text-primary-foreground"
            >
              {reopenSubmitting ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <RotateCcw className="h-4 w-4 mr-1" />}
              Reabrir revisión
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function SummaryCard({
  label,
  value,
  loading,
  tone,
}: {
  label: string
  value: number
  loading?: boolean
  tone?: 'success' | 'warning' | 'danger'
}) {
  const toneClass =
    tone === 'success'
      ? 'text-green-700 dark:text-green-400'
      : tone === 'warning'
        ? 'text-yellow-700 dark:text-yellow-400'
        : tone === 'danger'
          ? 'text-red-700 dark:text-red-400'
          : 'text-foreground'
  return (
    <GlassCard className="p-3 sm:p-4">
      <p className="text-[10px] sm:text-xs uppercase tracking-wide text-muted-foreground mb-1 leading-tight">{label}</p>
      {loading ? (
        <Skeleton className="h-7 w-16" />
      ) : (
        <p className={cn('text-lg sm:text-2xl font-bold leading-tight', toneClass)}>{value.toLocaleString('es-MX')}</p>
      )}
    </GlassCard>
  )
}

function SaleCard({
  row,
  formatDate,
  formatTime,
  onPhotoClick,
  onReview,
  onReopen,
  onEdit,
  onTerminalClick,
  linking,
}: {
  row: OrgSaleRow
  formatDate: (d: string | Date | null | undefined) => string
  formatTime: (d: string | Date | null | undefined) => string
  onPhotoClick: (url: string) => void
  onReview: (mode: ReviewMode) => void
  /** Provided only when the current user has `sale-verifications:reopen`. */
  onReopen?: () => void
  /** Provided only when the current user can edit (OWNER/SUPERADMIN). */
  onEdit?: () => void
  /** Provided only when the sale resolved to a known TPV terminal. */
  onTerminalClick?: () => void
  /** Sólo con el número de vinculación prendido en la organización. */
  linking?: { orgId: string; canEdit: boolean }
}) {
  const promoter = row.staff ? `${row.staff.firstName} ${row.staff.lastName}`.trim() : '—'
  const venueLabel = row.venue.city ? `${row.venue.name} · ${row.venue.city}` : row.venue.name
  const amount = row.payment?.amount?.toLocaleString('es-MX', { style: 'currency', currency: 'MXN' }) ?? '—'

  return (
    <GlassCard className="p-4 space-y-3">
      {/* Header: serial + status */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-mono text-xs text-muted-foreground">ID SIM</p>
          <p className="font-mono text-sm break-all">{row.serialNumbers[0] ?? '—'}</p>
        </div>
        {statusBadge(row.status)}
      </div>

      {/* Venue + date */}
      <div className="text-xs text-muted-foreground space-y-0.5">
        <div className="truncate">{venueLabel}</div>
        <div>
          {formatDate(row.createdAt)} · {formatTime(row.createdAt)} · {promoter}
        </div>
        {row.originalCreatedAt && (
          <div>
            Original: {formatDate(row.originalCreatedAt)}, {formatTime(row.originalCreatedAt)}
          </div>
        )}
      </div>

      {/* Key fields grid */}
      <div className="grid grid-cols-2 gap-2 text-xs">
        <Field label="Tipo SIM" value={row.category?.name ?? '—'} />
        <Field label="Sucursal receptora" value={receivedFromLabel(row)} highlight={isVirtualOrigin(row)} />
        <Field label="Tipo venta" value={saleTypeLabel(row)} />
        <Field label="Forma pago" value={paymentFormLabel(row)} />
        <Field label="Monto" value={amount} mono />
        <div className="min-w-0">
          <p className="text-muted-foreground">TPV</p>
          {row.terminal && onTerminalClick ? (
            <button
              type="button"
              onClick={onTerminalClick}
              className="inline-flex items-center gap-1 text-primary hover:underline cursor-pointer max-w-full"
            >
              <Smartphone className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{row.terminal.name}</span>
            </button>
          ) : (
            <p>—</p>
          )}
        </div>
        {linking && (
          <div className="col-span-2 min-w-0">
            <p className="text-[10px] uppercase tracking-wide text-muted-foreground leading-tight">Número de vinculación</p>
            <LinkingNumberCell row={row} orgId={linking.orgId} canEdit={linking.canEdit} />
          </div>
        )}
      </div>

      {/* Photos */}
      {row.photos.length > 0 && (
        <div className="flex items-center gap-2">
          <span className="text-[10px] uppercase tracking-wide text-muted-foreground">Evidencias</span>
          <div className="flex items-center gap-1">
            {row.photos.map((url, i) => (
              <button
                key={i}
                type="button"
                onClick={() => onPhotoClick(url)}
                className="rounded border border-input p-2 hover:border-foreground transition-colors"
                title={i === 0 ? 'Vinculación' : 'Portabilidad'}
              >
                <ImageIcon className="h-4 w-4" />
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Rejection reasons */}
      {(row.rejectionReasons.length > 0 || !!row.reviewNotes?.trim() || (!!linking && !!row.numberAlerts?.length)) && (
        <div className="text-xs space-y-0.5 pt-2 border-t border-border/30">
          <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Razón</p>
          {linking && <NumberAlertBadges alerts={row.numberAlerts ?? []} />}
          {row.rejectionReasons.map(r => (
            <div key={r} className="text-yellow-700 dark:text-yellow-400">
              {SALE_VERIFICATION_REJECTION_REASON_LABELS[r]}
            </div>
          ))}
          {row.reviewNotes && <div className="text-muted-foreground italic">{row.reviewNotes}</div>}
        </div>
      )}

      {/* Actions */}
      <div className="pt-2 border-t border-border/30 space-y-2">
        {onEdit && row.hasVerification && (
          <Button
            size="sm"
            variant="outline"
            className="w-full text-blue-700 border-blue-200 hover:bg-blue-50 dark:text-blue-300 dark:hover:bg-blue-900/20"
            onClick={onEdit}
            data-tour="edit-sale-btn"
          >
            <Pencil className="h-4 w-4 mr-1" />
            Editar venta
          </Button>
        )}
        {!row.hasVerification ? (
          <SinEvidencia paymentId={row.paymentId} />
        ) : row.status === 'PENDING' ? (
          <div className="grid grid-cols-3 gap-2">
            <Button
              size="sm"
              variant="outline"
              className="text-green-700 border-green-200 hover:bg-green-50 dark:hover:bg-green-900/20"
              onClick={() => onReview('approve')}
            >
              <CheckCircle2 className="h-4 w-4 mr-1" />
              Aprobar
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="text-yellow-700 border-yellow-200 hover:bg-yellow-50 dark:text-yellow-300 dark:hover:bg-yellow-900/20"
              onClick={() => onReview('reject')}
            >
              <XCircle className="h-4 w-4 mr-1" />
              Revisar
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="text-red-700 border-red-200 hover:bg-red-50 dark:hover:bg-red-900/20"
              onClick={() => onReview('mark-rejected')}
            >
              <Ban className="h-4 w-4 mr-1" />
              Rechazar
            </Button>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-2">
            <p className="text-xs text-muted-foreground text-center">{row.reviewedBy ? `Revisada por ${row.reviewedBy.firstName}` : 'Revisada'}</p>
            {row.status === 'COMPLETED' && onReopen && (
              <Button
                size="sm"
                variant="ghost"
                className="h-8 text-amber-700 hover:bg-amber-50 dark:text-amber-300 dark:hover:bg-amber-900/20"
                onClick={onReopen}
              >
                <RotateCcw className="h-4 w-4 mr-1" />
                Reabrir revisión
              </Button>
            )}
          </div>
        )}
      </div>
    </GlassCard>
  )
}

/**
 * Renglón cuyo cobro se registró SIN su `SaleVerification` — sin SIM ID, sin promotor
 * y sin fotos. No se puede aprobar, rechazar, revisar ni editar: el id que lleva el
 * renglón es el del PAGO, no el de una verificación, así que el servidor responde 404
 * «Sale verification not found» en las cuatro acciones (Asana 1218158516825558).
 *
 * 🔴 `status` no sirve para detectarlo: el backend le fabrica un 'PENDING' idéntico al
 * de una verificación realmente pendiente. Por eso la guarda mira `hasVerification`,
 * igual que la pantalla venue-scoped (`SalesReport.tsx`), de donde se perdió al
 * reescribir esta vista.
 *
 * Se dice lo que pasó en vez de esconder el renglón: desaparecer en silencio le
 * quitaría al back-office la única señal de que esa venta existe y está incompleta.
 */
function SinEvidencia({ paymentId }: { paymentId: string }) {
  return (
    <span
      className="inline-flex items-center gap-1 text-xs text-amber-700 dark:text-amber-300"
      title={`Este cobro se registró sin su verificación de venta, así que no tiene SIM ni promotor y no se puede aprobar ni rechazar. Repórtalo a soporte con el ID del pago: ${paymentId}`}
    >
      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
      Sin evidencia
    </span>
  )
}

function Field({ label, value, mono, highlight }: { label: string; value: string; mono?: boolean; highlight?: boolean }) {
  return (
    <div className="min-w-0">
      <p className="text-[10px] uppercase tracking-wide text-muted-foreground leading-tight">{label}</p>
      <p
        className={cn('text-sm truncate', mono && 'font-mono', highlight && 'font-semibold text-purple-700 dark:text-purple-300')}
        title={value}
      >
        {value}
      </p>
    </div>
  )
}
