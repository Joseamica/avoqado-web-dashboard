/**
 * SupervisorDashboard - Operational oversight dashboard
 *
 * Sections:
 * - Date/Store filters
 * - Operational coverage (open/closed + gauge) + Cash in field
 * - Store detail table
 * - 3 Charts (pie, progress bars, bar ranking)
 * - Real-time transactions table
 *
 * Access: MANAGER+ only
 */

import { PageTitleWithInfo } from '@/components/PageTitleWithInfo'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { falloDeCarga } from '@/lib/falloDeCarga'
import { GlassCard } from '@/components/ui/glass-card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { Tabs, TabsContent } from '@/components/ui/tabs'
import { ZoomableImage } from '@/components/ui/zoomable-image'
import { useToast } from '@/hooks/use-toast'
import { exportToCSV, exportToExcel, generateFilename } from '@/utils/export'
import getIcon from '@/utils/getIcon'
import {
  AlertTriangle,
  Banknote,
  ChevronLeft,
  ChevronRight,
  Clock,
  CreditCard,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Image,
  ImageOff,
  MapPin,
  MapPinOff,
  Pencil,
  Plus,
  Receipt,
  Sheet,
  Store,
  TrendingDown,
  TrendingUp,
  User,
} from 'lucide-react'
import { Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { lazyWithRetry } from '@/lib/lazyWithRetry'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import CreateStoreGoalDialog from './CreateStoreGoalDialog'

import { DateRangePicker } from '@/components/date-range-picker'
import { LastLocationCell } from '@/components/location/LastLocationCell'
import { Skeleton } from '@/components/ui/skeleton'
import { useAuth } from '@/context/AuthContext'
import { getSupervisorTerminalLocations } from '@/services/terminalLocation.service'
import {
  useStoresActivityFeed,
  useStoresOverview,
  useStoresRevenueVsTarget,
  useStoresStaffAttendance,
  useStoresStockSummary,
  useStoresStorePerformance,
  useStoresVenues,
} from '@/hooks/useStoresAnalysis'
import { cn } from '@/lib/utils'
import { getToday } from '@/utils/datetime'
import { getIntlLocale } from '@/utils/i18n-locale'
import { DateTime } from 'luxon'
import { diaAnteriorDelNegocio } from '@/components/fechasDelSelector'
import { recordSalesExportAudit } from '@/services/storesAnalysis.service'
import {
  fetchAllSalesExportRows,
  mapSalesExportRows,
  resolveSupervisorTab,
  shouldPollSupervisorActivity,
  SUPERVISOR_TABS,
  type SupervisorTab,
} from './supervisorExport'

// `lazyWithRetry` → auto hard-reload on stale chunks after deploys.
const AttendanceHeatmap = lazyWithRetry(() => import('./components/AttendanceHeatmap').then(m => ({ default: m.AttendanceHeatmap })))
const SalesHeatmap = lazyWithRetry(() => import('./components/SalesHeatmap').then(m => ({ default: m.SalesHeatmap })))

const STANDARD_REQUIRED_EVIDENCE_PHOTOS = 1
const PORTABILITY_REQUIRED_EVIDENCE_PHOTOS = 2
type SaleEvidenceType = 'portability' | 'linking' | 'unknown'

export function SupervisorDashboard() {
  const { t, i18n } = useTranslation(['playtelecom', 'common'])
  const { activeVenue, staffInfo } = useAuth()
  const { toast } = useToast()
  const localeCode = getIntlLocale(i18n.language)

  const venueTimezone = activeVenue?.timezone || 'America/Mexico_City'

  const [storeFilter, setStoreFilter] = useState('all')
  const [selectedRange, setSelectedRange] = useState<{ from: Date; to: Date }>(() => getToday(venueTimezone))
  const [hoveredPieIndex, setHoveredPieIndex] = useState<number | null>(null)
  const [goalDialogOpen, setGoalDialogOpen] = useState(false)
  const [selectedStoreForGoal, setSelectedStoreForGoal] = useState<string | null>(null)
  const [editGoalId, setEditGoalId] = useState<string | null>(null)
  const [editGoalAmount, setEditGoalAmount] = useState<number | undefined>()
  const [editGoalType, setEditGoalType] = useState<'AMOUNT' | 'QUANTITY' | undefined>()
  const [editGoalPeriod, setEditGoalPeriod] = useState<'DAILY' | 'WEEKLY' | 'MONTHLY' | undefined>()
  const [isExporting, setIsExporting] = useState(false)
  const [exportProgress, setExportProgress] = useState<{ fetched: number; total?: number } | null>(null)

  // Photo & location dialog state
  const [photoDialog, setPhotoDialog] = useState<{
    url: string
    promoter: string
    store: string
    time: string
    label: string
    lat: number | null
    lon: number | null
  } | null>(null)
  const [salePhotos, setSalePhotos] = useState<string[] | null>(null)
  const [salePhotoTypes, setSalePhotoTypes] = useState<SaleEvidenceType[] | null>(null)
  const [salePhotoIndex, setSalePhotoIndex] = useState(0)
  const [locationDialog, setLocationDialog] = useState<{
    promoter: string
    store: string
    time: string
    label: string
    lat: number | null
    lon: number | null
  } | null>(null)

  // Tab state (hash-based persistence)
  const [activeTab, setActiveTab] = useState<SupervisorTab>(() => resolveSupervisorTab(window.location.hash))

  useEffect(() => {
    const syncTabFromHash = () => {
      const hash = window.location.hash.replace('#', '')
      if (SUPERVISOR_TABS.includes(hash as SupervisorTab)) {
        setActiveTab(hash as SupervisorTab)
      }
    }
    syncTabFromHash()
    window.addEventListener('hashchange', syncTabFromHash)
    return () => window.removeEventListener('hashchange', syncTabFromHash)
  }, [])

  const handleTabChange = useCallback((value: string) => {
    const tab = value as SupervisorTab
    setActiveTab(tab)
    window.history.replaceState(null, '', `#${tab}`)
  }, [])

  // Derive ISO date strings from selected range for API calls
  const startDateISO = selectedRange.from.toISOString()
  const endDateISO = selectedRange.to.toISOString()

  // YYYY-MM-DD del NEGOCIO para los mapas: el rango son instantes del negocio y la zona del navegador corría un día (D1).
  const startDateStr = DateTime.fromJSDate(selectedRange.from).setZone(venueTimezone).toISODate() as string
  const endDateStr = DateTime.fromJSDate(selectedRange.to).setZone(venueTimezone).toISODate() as string

  // «vs día anterior»: el día entero anterior, en la zona del negocio (con la del navegador se corría unas horas).
  const prevDayDates = useMemo(() => diaAnteriorDelNegocio(selectedRange.from, venueTimezone), [selectedRange.from, venueTimezone])

  // Use venue-level hooks for white-label access — pass date range to filter data
  const overviewQuery = useStoresOverview({
    startDate: startDateISO,
    endDate: endDateISO,
    filterVenueId: storeFilter !== 'all' ? storeFilter : undefined,
  })
  const { data: overview } = overviewQuery
  const { data: previousOverview } = useStoresOverview({
    startDate: prevDayDates.start,
    endDate: prevDayDates.end,
    filterVenueId: storeFilter !== 'all' ? storeFilter : undefined,
  })
  const { data: _stockSummary } = useStoresStockSummary()
  const { data: venuesResponse } = useStoresVenues()
  const pollActivityFeed = shouldPollSupervisorActivity(activeTab, selectedRange)
  // This feed only drives the live table. Full reports use the lean paginated
  // endpoint on demand, so this request stays small and stops outside this tab.
  const activityFeedQuery = useStoresActivityFeed(100, {
    enabled: activeTab === 'operativo',
    refetchInterval: pollActivityFeed ? 30000 : false,
    refetchOnMount: pollActivityFeed,
    refetchOnWindowFocus: pollActivityFeed,
    refetchOnReconnect: pollActivityFeed,
    startDate: startDateISO,
    endDate: endDateISO,
    filterVenueId: storeFilter !== 'all' ? storeFilter : undefined,
  })
  const { data: activityFeed } = activityFeedQuery
  const { data: _revenueData } = useStoresRevenueVsTarget()
  const storePerformanceQuery = useStoresStorePerformance({ startDate: startDateISO, endDate: endDateISO })
  const { data: storePerformanceData } = storePerformanceQuery
  // Sin leer el rendimiento no hay «sin ventas» ni «sin metas»: esqueleto mientras intenta, y si cae, su aviso de arriba y nada más.
  const rendimientoSinLeer = storePerformanceData === undefined
  const esqueletoDeRendimiento = !falloDeCarga(storePerformanceQuery) && <Skeleton className="h-36 w-full rounded-xl" />
  const attendanceQuery = useStoresStaffAttendance({
    date: selectedRange.from.toISOString().split('T')[0],
    filterVenueId: storeFilter !== 'all' ? storeFilter : undefined,
    refetchInterval: 30000,
  })
  const { data: attendanceData } = attendanceQuery
  const sinAsistencia = attendanceData === undefined && falloDeCarga(attendanceQuery)
  const locationsQuery = useQuery({
    queryKey: ['supervisor-terminal-locations', activeVenue?.id],
    queryFn: () => getSupervisorTerminalLocations(activeVenue!.id),
    enabled: !!activeVenue?.id && activeTab === 'ubicacion',
    refetchInterval: 60_000,
  })
  const { data: locData } = locationsQuery
  const terminals = locData?.terminals ?? []

  // Extract venues array from response, filtered by state for non-OWNER roles
  const venuesData = useMemo(() => {
    const allVenues = venuesResponse?.venues
    if (!allVenues) return undefined
    const role = staffInfo?.role
    // OWNER and SUPERADMIN see all venues
    if (role === 'OWNER' || role === 'SUPERADMIN' || role === 'ADMIN') return allVenues
    // MANAGER (supervisor) only sees venues with same state
    const venueState = activeVenue?.state
    if (!venueState) return allVenues
    return allVenues.filter((v: any) => v.state === venueState)
  }, [venuesResponse?.venues, staffInfo?.role, activeVenue?.state])

  const formatCurrency = useMemo(
    () => (value: number) =>
      new Intl.NumberFormat('es-MX', {
        style: 'currency',
        currency: activeVenue?.currency || 'MXN',
        minimumFractionDigits: 0,
      }).format(value),
    [activeVenue?.currency],
  )

  // Derive store detail rows from attendance API
  const storeDetailRows = useMemo(() => {
    if (!attendanceData?.staff) return []
    const timeOpts: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: venueTimezone }
    return attendanceData.staff.flatMap(entry => {
      const allEntries = (entry as any).allTimeEntries as
        | Array<{
            clockInTime: string | null
            clockOutTime: string | null
            checkInPhotoUrl: string | null
            facadePhotoUrl: string | null
            checkOutPhotoUrl: string | null
            depositPhotoUrl: string | null
            clockInLocation: { lat: number; lng: number } | null
            clockOutLocation: { lat: number; lng: number } | null
            cashSales: number
            isLate?: boolean
          }>
        | undefined

      // If backend provides allTimeEntries, create one row per entry
      if (allEntries && allEntries.length > 0) {
        return allEntries.map(te => ({
          store: entry.venueName,
          promoter: entry.name,
          clockIn: te.clockInTime ? new Date(te.clockInTime).toLocaleTimeString('es-MX', timeOpts).toUpperCase() : '--:--',
          clockOut: te.clockOutTime ? new Date(te.clockOutTime).toLocaleTimeString('es-MX', timeOpts).toUpperCase() : '--:--',
          sales: entry.sales || 0,
          isLate: te.isLate ?? false,
          hasClockInPhoto: !!te.checkInPhotoUrl,
          clockInPhotoUrl: te.checkInPhotoUrl as string | null,
          hasFacadePhoto: !!te.facadePhotoUrl,
          facadePhotoUrl: te.facadePhotoUrl as string | null,
          hasClockInGps: te.clockInLocation != null,
          clockInLat: te.clockInLocation?.lat ?? null,
          clockInLon: te.clockInLocation?.lng ?? null,
          hasClockOutPhoto: !!te.checkOutPhotoUrl,
          clockOutPhotoUrl: te.checkOutPhotoUrl as string | null,
          hasDepositPhoto: !!te.depositPhotoUrl,
          depositPhotoUrl: te.depositPhotoUrl as string | null,
          hasClockOutGps: te.clockOutLocation != null,
          clockOutLat: te.clockOutLocation?.lat ?? null,
          clockOutLon: te.clockOutLocation?.lng ?? null,
        }))
      }

      // Fallback: single row from top-level fields
      return [
        {
          store: entry.venueName,
          promoter: entry.name,
          clockIn: entry.checkInTime ? new Date(entry.checkInTime).toLocaleTimeString('es-MX', timeOpts).toUpperCase() : '--:--',
          clockOut: entry.checkOutTime ? new Date(entry.checkOutTime).toLocaleTimeString('es-MX', timeOpts).toUpperCase() : '--:--',
          sales: entry.sales || 0,
          isLate: (entry as any).isLate ?? false,
          hasClockInPhoto: !!entry.checkInPhotoUrl,
          clockInPhotoUrl: entry.checkInPhotoUrl ?? null,
          hasFacadePhoto: !!(entry as any).facadePhotoUrl,
          facadePhotoUrl: (entry as any).facadePhotoUrl ?? null,
          hasClockInGps: !!entry.checkInLocation,
          clockInLat: entry.checkInLocation?.lat ?? null,
          clockInLon: entry.checkInLocation?.lng ?? null,
          hasClockOutPhoto: !!entry.checkOutPhotoUrl,
          clockOutPhotoUrl: entry.checkOutPhotoUrl ?? null,
          hasDepositPhoto: !!(entry as any).depositPhotoUrl,
          depositPhotoUrl: (entry as any).depositPhotoUrl ?? null,
          hasClockOutGps: !!entry.checkOutLocation,
          clockOutLat: entry.checkOutLocation?.lat ?? null,
          clockOutLon: entry.checkOutLocation?.lng ?? null,
        },
      ]
    })
  }, [attendanceData, venueTimezone])

  // Returns true if a hex color is dark (needs white text for contrast)
  const isColorDark = (hex: string): boolean => {
    const c = hex.replace('#', '')
    const r = parseInt(c.substring(0, 2), 16)
    const g = parseInt(c.substring(2, 4), 16)
    const b = parseInt(c.substring(4, 6), 16)
    // Relative luminance formula (WCAG)
    const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255
    return luminance < 0.45
  }

  // Derive transactions from activity feed
  const DEFAULT_SIM_COLOR = '#6366f1'
  const transactions = useMemo(() => {
    if (!activityFeed?.events) return []
    return activityFeed.events
      .filter(e => e.type === 'sale')
      .map(e => {
        const metadata = (e.metadata ?? {}) as Record<string, unknown>
        const tags = Array.isArray(e.metadata?.tags)
          ? (e.metadata.tags as unknown[]).filter((tag): tag is string => typeof tag === 'string').map(tag => tag.trim().toLowerCase())
          : []
        const sellerName = e.staffName?.trim() || '--'
        const sellerUserFromMetadata = [
          metadata.sellerUsername,
          metadata.staffUsername,
          metadata.username,
          metadata.userName,
          metadata.sellerUser,
          metadata.staffUser,
          metadata.staffEmail,
          metadata.email,
        ].find((value): value is string => typeof value === 'string' && value.trim().length > 0)
        const sellerUser = sellerUserFromMetadata?.trim() || (e.staffId ? `ID:${e.staffId.slice(-6).toUpperCase()}` : null)
        const isPortabilidad = tags.includes('portabilidad')
        const isVinculacion = tags.includes('vinculacion') || tags.includes('vinculación')
        const photos = Array.isArray(e.metadata?.photos) ? (e.metadata.photos as string[]).filter(Boolean) : []
        const photoEvidenceTypes: SaleEvidenceType[] = photos.map((photoUrl, photoIndex) => {
          // En flujo de portabilidad el orden de captura es fijo:
          // foto 1 = vinculacion, foto 2 = portabilidad.
          if (isPortabilidad && photos.length >= 2 && photoIndex < 2) {
            return photoIndex === 0 ? 'linking' : 'portability'
          }

          const normalizedPhotoUrl = photoUrl.toLowerCase()
          if (
            normalizedPhotoUrl.includes('vinculacion') ||
            normalizedPhotoUrl.includes('vinculación') ||
            normalizedPhotoUrl.includes('linking')
          ) {
            return 'linking'
          }
          if (normalizedPhotoUrl.includes('portabilidad') || normalizedPhotoUrl.includes('portability')) {
            return 'portability'
          }

          // Fallback when backend does not provide per-photo type.
          if (isPortabilidad) return 'portability'
          if (isVinculacion) return 'linking'
          return 'unknown'
        })
        const requiredEvidencePhotos = isPortabilidad ? PORTABILITY_REQUIRED_EVIDENCE_PHOTOS : STANDARD_REQUIRED_EVIDENCE_PHOTOS
        const hasMissingEvidence = photos.length < requiredEvidencePhotos

        return {
          id: `#${e.id.slice(-6).toUpperCase()}`,
          type: e.type as 'sale' | 'checkin',
          store: e.venueName || '',
          product: e.title,
          iccid: (e.metadata?.iccid as string) || '--',
          simType: e.type === 'sale' ? (e.metadata?.categoryName as string) || 'SIM' : null,
          simColor: (e.metadata?.categoryColor as string) || DEFAULT_SIM_COLOR,
          sellerName,
          sellerUser,
          amount: e.type === 'sale' ? (e.metadata?.total as number) || (e.metadata?.amount as number) || 0 : null,
          paymentMethod: (e.metadata?.paymentMethod as string) || null,
          cardBrand: (e.metadata?.cardBrand as string) || null,
          isPortabilidad,
          isVinculacion,
          photos,
          photoEvidenceTypes,
          requiredEvidencePhotos,
          hasMissingEvidence,
          timestamp: e.timestamp,
        }
      })
  }, [activityFeed])

  const getEvidenceTypeLabel = (type: SaleEvidenceType | undefined): string | null => {
    if (type === 'portability') {
      return t('playtelecom:supervisor.evidence.type.portability', { defaultValue: 'Portabilidad' })
    }
    if (type === 'linking') {
      return t('playtelecom:supervisor.evidence.type.linking', { defaultValue: 'Vinculación' })
    }
    return null
  }

  const storesOpen = overview?.activeStores ?? 0
  const totalStores = overview?.totalStores ?? venuesData?.length ?? storesOpen
  const storesClosed = Math.max(totalStores - storesOpen, 0)
  const coveragePercent = totalStores > 0 ? Math.round((storesOpen / totalStores) * 100) : 0
  const cashInField = (overview?.todayCashSales ?? 0) - (overview?.approvedDeposits ?? 0)
  const previousCashInField = (previousOverview?.todayCashSales ?? 0) - (previousOverview?.approvedDeposits ?? 0)
  const cashChangePercent = previousCashInField > 0 ? Math.round(((cashInField - previousCashInField) / previousCashInField) * 100) : null
  const depositPercent =
    (overview?.todayCashSales ?? 0) > 0 ? Math.round(((overview?.approvedDeposits ?? 0) / overview!.todayCashSales) * 100) : 0

  // Chart data - derive from store performance
  const salesByStore = useMemo(() => {
    if (!storePerformanceData?.stores?.length) return []
    const total = storePerformanceData.stores.reduce((a, s) => a + s.todaySales, 0)
    if (total === 0) return [] // No sales → show empty state
    const colors = ['#10b981', '#3b82f6', '#64748b', '#f59e0b', '#a855f7']
    return storePerformanceData.stores.slice(0, 5).map((s, i) => ({
      label: s.name.length > 10 ? s.name.slice(0, 10) : s.name,
      fullName: s.name,
      percent: Math.round((s.todaySales / total) * 100),
      amount: s.todaySales,
      color: colors[i % colors.length],
    }))
  }, [storePerformanceData])
  const totalSalesByStore = salesByStore.reduce((a, s) => a + s.amount, 0)

  const salesVsTarget = useMemo(() => {
    if (!storePerformanceData?.stores?.length) return []
    return storePerformanceData.stores.slice(0, 4).map(s => {
      const perf = Number.isFinite(s.performance) ? s.performance : 0
      return {
        id: s.id,
        store: s.name,
        percent: Math.min(perf, 150), // Allow up to 150% for overachievers
        barPercent: Math.min(perf, 100), // Bar capped at 100%
        color: perf >= 70 ? 'bg-green-500' : 'bg-amber-500',
        hasGoal: s.goalAmount != null,
        goalId: s.goalId,
        goalType: s.goalType || 'AMOUNT',
        goalPeriod: s.goalPeriod,
        amount: s.todaySales,
        unitsSold: s.unitsSold,
        goalAmount: s.goalAmount ?? 0,
      }
    })
  }, [storePerformanceData])

  const promoterRanking = useMemo(() => {
    if (!attendanceData?.staff?.length) return []
    // Aggregate sales by promoter name (same person may appear in multiple venues)
    const salesByPromoter = new Map<string, number>()
    for (const s of attendanceData.staff) {
      const current = salesByPromoter.get(s.name) || 0
      salesByPromoter.set(s.name, current + (s.sales ?? 0))
    }
    return Array.from(salesByPromoter.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([name, amount]) => ({
        name,
        amount,
        isYou: false,
      }))
  }, [attendanceData])

  const maxPromoterAmount = Math.max(...promoterRanking.map(p => p.amount), 1)

  // Derive store options for goal dialog
  const storeOptions = useMemo(() => {
    if (!storePerformanceData?.stores?.length) return []
    return storePerformanceData.stores.map(s => ({ id: s.id, name: s.name }))
  }, [storePerformanceData])

  const handleOpenGoalDialog = useCallback(
    (
      storeId?: string,
      goalId?: string,
      goalAmount?: number,
      goalType?: 'AMOUNT' | 'QUANTITY',
      goalPeriod?: 'DAILY' | 'WEEKLY' | 'MONTHLY',
    ) => {
      setSelectedStoreForGoal(storeId || null)
      setEditGoalId(goalId || null)
      setEditGoalAmount(goalAmount)
      setEditGoalType(goalType)
      setEditGoalPeriod(goalPeriod)
      setGoalDialogOpen(true)
    },
    [],
  )

  const handleExport = useCallback(
    async (format: 'csv' | 'excel' | 'sheets') => {
      if (isExporting || !activeVenue?.id) return

      // Must happen in the original click event. Opening it after the paginated
      // requests finish is commonly blocked by browsers as an unsolicited popup.
      const sheetsWindow = format === 'sheets' ? window.open('about:blank', '_blank') : null
      const snapshot = {
        startDate: startDateISO,
        endDate: endDateISO,
        filterVenueId: storeFilter !== 'all' ? storeFilter : undefined,
      }
      const filename = generateFilename('transacciones')
      setIsExporting(true)
      setExportProgress({ fetched: 0 })

      try {
        const rows = await fetchAllSalesExportRows({
          venueId: activeVenue.id,
          ...snapshot,
          onProgress: setExportProgress,
        })
        if (rows.length === 0) {
          sheetsWindow?.close()
          toast({
            title: t('playtelecom:supervisor.exportEmpty', { defaultValue: 'No hay ventas en el rango seleccionado' }),
          })
          return
        }

        const data = mapSalesExportRows(rows, {
          store: t('playtelecom:supervisor.exportHeaders.store', { defaultValue: 'Tienda' }),
          product: t('playtelecom:supervisor.exportHeaders.product', { defaultValue: 'Producto' }),
          seller: t('playtelecom:supervisor.exportHeaders.seller', { defaultValue: 'Vendedor' }),
          sellerEmployeeCode: t('playtelecom:supervisor.exportHeaders.sellerEmployeeCode', { defaultValue: 'ID Vendedor' }),
          sellerUser: t('playtelecom:supervisor.exportHeaders.sellerUser', { defaultValue: 'Usuario vendedor' }),
          amount: t('playtelecom:supervisor.exportHeaders.amount', { defaultValue: 'Monto' }),
          date: t('playtelecom:supervisor.exportHeaders.date', { defaultValue: 'Fecha' }),
        })

        if (format === 'csv') {
          exportToCSV(data, filename)
        } else if (format === 'excel') {
          await exportToExcel(data, filename, 'Transacciones')
        } else {
          exportToCSV(data, filename)
          if (!sheetsWindow) throw new Error('El navegador bloqueó la pestaña de Google Sheets')
          sheetsWindow.location.href = 'https://sheets.new'
        }

        // The file already exists at this point. Audit remains best-effort and
        // cannot turn a successful browser download into a reported failure.
        await recordSalesExportAudit(activeVenue.id, { format, ...snapshot, rowCount: rows.length }).catch(() => undefined)
        toast({
          title: t('playtelecom:supervisor.exportSuccess', { defaultValue: 'Reporte descargado' }),
        })
      } catch (error) {
        sheetsWindow?.close()
        const apiMessage =
          typeof error === 'object' &&
          error !== null &&
          'response' in error &&
          typeof (error as { response?: { data?: { message?: unknown } } }).response?.data?.message === 'string'
            ? (error as { response: { data: { message: string } } }).response.data.message
            : error instanceof Error
              ? error.message
              : undefined
        toast({
          title: apiMessage || t('playtelecom:supervisor.exportError', { defaultValue: 'Error al descargar reporte' }),
          variant: 'destructive',
        })
      } finally {
        setIsExporting(false)
        setExportProgress(null)
      }
    },
    [activeVenue?.id, endDateISO, isExporting, startDateISO, storeFilter, toast, t],
  )

  return (
    <div className="space-y-6">
      {/* Header + Filters */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <PageTitleWithInfo
          title={t('playtelecom:supervisor.title', { defaultValue: 'Tablero Operativo' })}
          className="text-xl font-bold tracking-tight"
        />
        <div className="flex flex-wrap gap-3">
          <DateRangePicker
            showCompare={false}
            onUpdate={({ range }) => {
              setSelectedRange({
                from: range.from,
                to: range.to ?? range.from,
              })
            }}
            initialDateFrom={selectedRange.from}
            initialDateTo={selectedRange.to}
            align="end"
            locale={localeCode}
          />
          <div className="flex items-center gap-2 bg-card border border-green-500/30 hover:border-green-500 rounded-lg px-3 py-1.5 transition-colors">
            <Store className="w-4 h-4 text-green-400" />
            <div className="flex flex-col">
              <span className="text-[8px] font-bold text-muted-foreground uppercase leading-none">
                {t('playtelecom:supervisor.store', { defaultValue: 'Tienda' })}
              </span>
              <Select value={storeFilter} onValueChange={setStoreFilter}>
                <SelectTrigger className="border-0 bg-transparent h-5 text-xs font-semibold w-full sm:w-[140px] p-0">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t('playtelecom:supervisor.allStores', { defaultValue: 'Todas las Tiendas' })}</SelectItem>
                  {venuesData?.map(v => (
                    <SelectItem key={v.id} value={v.id}>
                      {v.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </div>
      </div>

      {/* Underline Tabs */}
      <Tabs value={activeTab} onValueChange={handleTabChange}>
        <div className="border-b border-border">
          <nav className="flex items-center gap-3 sm:gap-6 overflow-x-auto">
            {SUPERVISOR_TABS.map(tab => (
              <button
                key={tab}
                onClick={() => handleTabChange(tab)}
                className={`relative pb-3 text-sm font-medium transition-colors ${
                  activeTab === tab ? 'text-primary' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {t(`playtelecom:supervisor.tabs.${tab}`)}
                {activeTab === tab && <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-primary rounded-full" />}
              </button>
            ))}
          </nav>
        </div>

        {/* Tab: Operativo */}
        <TabsContent value="operativo" className="space-y-6 mt-4">
          {/* Operational Coverage + Cash: sin leer el resumen no hay «0 abiertas» ni efectivo en calle $0. */}
          <AvisoDeCarga query={overviewQuery} hayDatos={overview !== undefined} />
          {overview === undefined && !falloDeCarga(overviewQuery) && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              <Skeleton className="lg:col-span-2 h-48 rounded-xl" />
              <Skeleton className="h-48 rounded-xl" />
            </div>
          )}
          {overview !== undefined && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {/* Coverage */}
            <GlassCard className="md:col-span-2 p-4 sm:p-6 flex flex-col sm:flex-row items-start sm:items-center justify-around relative overflow-hidden gap-4">
              <div>
                <p className="text-xs font-bold text-muted-foreground uppercase tracking-widest mb-3">
                  {t('playtelecom:supervisor.operationalCoverage', { defaultValue: 'Cobertura Operativa' })}
                </p>
                <div className="flex items-center gap-8">
                  <div>
                    <span className="text-green-400 font-black text-4xl block">{storesOpen}</span>
                    <span className="text-muted-foreground text-xs font-bold uppercase">
                      {t('playtelecom:supervisor.open', { defaultValue: 'Abiertas' })}
                    </span>
                  </div>
                  <div className="h-10 w-px bg-border" />
                  <div>
                    <span className="text-red-400 font-black text-4xl block">{storesClosed}</span>
                    <span className="text-muted-foreground text-xs font-bold uppercase">
                      {t('playtelecom:supervisor.closed', { defaultValue: 'Cerradas' })}
                    </span>
                  </div>
                </div>
                <div className="mt-4 flex items-center gap-2 text-xs bg-muted/50 px-3 py-1 rounded-full w-fit">
                  <span className="w-2 h-2 rounded-full bg-green-500 animate-pulse" />
                  <span className="text-green-400 font-medium">
                    {t('playtelecom:supervisor.systemOnline', { defaultValue: 'Sistema Online' })}
                  </span>
                </div>
              </div>

              {/* Simple gauge */}
              <div className="flex flex-col items-center group/gauge relative">
                <div className="relative w-[140px] h-[70px]">
                  <svg viewBox="0 0 140 70" className="w-full h-full">
                    {/* Background arc */}
                    <path
                      d="M 15 70 A 55 55 0 0 1 125 70"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="15"
                      strokeLinecap="round"
                      className="text-muted"
                    />
                    {/* Filled arc */}
                    <path
                      d="M 15 70 A 55 55 0 0 1 125 70"
                      fill="none"
                      stroke="rgb(34 197 94)"
                      strokeWidth="15"
                      strokeLinecap="round"
                      strokeDasharray={`${(coveragePercent / 100) * 173} 173`}
                    />
                  </svg>
                </div>
                <span className="text-xl font-black -mt-8 z-20">{coveragePercent}%</span>
                <span className="text-[10px] text-muted-foreground mt-1 uppercase tracking-wider group-hover/gauge:hidden">
                  {t('playtelecom:supervisor.compliance', { defaultValue: 'Cumplimiento' })}
                </span>
                <span className="text-[10px] text-foreground mt-1 font-semibold hidden group-hover/gauge:inline">
                  {storesOpen} / {totalStores} {t('playtelecom:supervisor.stores', { defaultValue: 'tiendas' })}
                </span>
              </div>
            </GlassCard>

            {/* Cash in Field */}
            <GlassCard className="p-5 flex flex-col justify-center relative overflow-hidden group/cash">
              <div className="absolute top-4 right-4 p-3 rounded-xl bg-green-500/10">
                {cashChangePercent != null && cashChangePercent < 0 ? (
                  <TrendingDown className="w-6 h-6 text-red-500" />
                ) : (
                  <TrendingUp className="w-6 h-6 text-green-500" />
                )}
              </div>
              <p className="text-muted-foreground text-xs font-bold uppercase tracking-widest mb-2">
                {t('playtelecom:supervisor.cashInField', { defaultValue: 'Efectivo Total en Calle' })}
              </p>
              <h3 className="text-4xl font-black">{formatCurrency(cashInField)}</h3>
              {/* Progress bar: % of cash that has been deposited */}
              <div className="w-full bg-muted h-1.5 mt-4 rounded-full overflow-hidden relative">
                <div className="bg-green-500 h-full transition-all" style={{ width: `${Math.min(depositPercent, 100)}%` }} />
              </div>
              <div className="flex items-center justify-between mt-1.5">
                <p className="text-[10px] text-muted-foreground">
                  {t('playtelecom:supervisor.deposited', { defaultValue: 'Depositado' })}: {depositPercent}%
                </p>
                {/* Hover tooltip: show breakdown */}
                <p className="text-[10px] text-muted-foreground opacity-0 group-hover/cash:opacity-100 transition-opacity">
                  {formatCurrency(overview?.approvedDeposits ?? 0)} / {formatCurrency(overview?.todayCashSales ?? 0)}
                </p>
              </div>
              {cashChangePercent != null ? (
                <p
                  className={cn('text-xs mt-1 font-semibold flex items-center', cashChangePercent >= 0 ? 'text-green-400' : 'text-red-400')}
                >
                  {cashChangePercent >= 0 ? <TrendingUp className="w-3.5 h-3.5 mr-1" /> : <TrendingDown className="w-3.5 h-3.5 mr-1" />}
                  {cashChangePercent >= 0 ? '+' : ''}
                  {cashChangePercent}% {t('playtelecom:supervisor.vsPrevDay', { defaultValue: 'vs dia anterior' })}
                </p>
              ) : (
                previousOverview !== undefined && (
                  <p className="text-[10px] text-muted-foreground mt-1">
                    {t('playtelecom:supervisor.noPrevData', { defaultValue: 'Sin datos del dia anterior' })}
                  </p>
                )
              )}
            </GlassCard>
          </div>
          )}

          {/* Charts Row */}
          <AvisoDeCarga query={storePerformanceQuery} hayDatos={storePerformanceData !== undefined} />
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {/* Pie - Sales by Store */}
            <GlassCard className="p-5 flex flex-col items-center justify-center min-h-[280px]">
              <h4 className="text-xs font-bold text-muted-foreground uppercase mb-4 self-start">
                {t('playtelecom:supervisor.salesByStore', { defaultValue: 'Ventas x Tienda' })}
              </h4>
              {salesByStore.length > 0 ? (
                <>
                  <div className="relative w-36 h-36">
                    <div
                      className="w-full h-full rounded-full shadow-lg"
                      style={{
                        background: `conic-gradient(${salesByStore
                          .map((s, i) => {
                            const start = salesByStore.slice(0, i).reduce((a, x) => a + x.percent, 0)
                            return `${s.color} ${start}% ${start + s.percent}%`
                          })
                          .join(', ')})`,
                      }}
                    />
                    <div className="absolute inset-4 bg-card rounded-full flex items-center justify-center transition-all">
                      <div className="text-center px-1">
                        {hoveredPieIndex != null ? (
                          <>
                            <span className="text-sm font-black block leading-tight">
                              {formatCurrency(salesByStore[hoveredPieIndex].amount)}
                            </span>
                            <span className="text-[8px] text-muted-foreground block truncate max-w-[80px]">
                              {salesByStore[hoveredPieIndex].fullName}
                            </span>
                          </>
                        ) : (
                          <>
                            <span className="text-sm font-black block leading-tight">{formatCurrency(totalSalesByStore)}</span>
                            <span className="text-[8px] text-muted-foreground uppercase">Total</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap justify-center gap-x-3 gap-y-1 mt-4 text-[10px] text-muted-foreground">
                    {salesByStore.map((s, i) => (
                      <span
                        key={i}
                        className={cn(
                          'flex items-center cursor-pointer transition-all rounded-full px-1.5 py-0.5',
                          hoveredPieIndex === i ? 'bg-muted text-foreground scale-105' : 'hover:text-foreground',
                        )}
                        onMouseEnter={() => setHoveredPieIndex(i)}
                        onMouseLeave={() => setHoveredPieIndex(null)}
                      >
                        <span className="w-2 h-2 rounded-full mr-1 shrink-0" style={{ backgroundColor: s.color }} />
                        {s.label} {s.percent}%
                      </span>
                    ))}
                  </div>
                </>
              ) : rendimientoSinLeer ? (
                esqueletoDeRendimiento
              ) : (
                <div className="flex flex-col items-center justify-center flex-1 text-muted-foreground">
                  <Store className="w-8 h-8 mb-2 opacity-40" />
                  <p className="text-sm">{t('playtelecom:supervisor.noSalesData', { defaultValue: 'Sin ventas registradas' })}</p>
                </div>
              )}
            </GlassCard>

            {/* Progress - Sales vs Target */}
            <GlassCard className="p-5 flex flex-col justify-center">
              <div className="flex items-center justify-between mb-4">
                <h4 className="text-xs font-bold text-muted-foreground uppercase">
                  {t('playtelecom:supervisor.salesVsTarget', { defaultValue: 'Ventas vs Meta' })}
                </h4>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-6 px-2 text-[10px] text-green-400 hover:text-green-300 hover:bg-green-500/10"
                  onClick={() => handleOpenGoalDialog()}
                >
                  <Plus className="w-3 h-3 mr-1" />
                  {t('playtelecom:supervisor.goalDialog.createGoal', { defaultValue: 'Crear Meta' })}
                </Button>
              </div>
              {salesVsTarget.length > 0 ? (
                <div className="space-y-6">
                  {salesVsTarget.map((item, i) => (
                    <div key={i} className="group/bar relative">
                      <div className="flex justify-between text-xs mb-1 gap-2">
                        <span className="font-medium truncate min-w-0">{item.store}</span>
                        {item.hasGoal ? (
                          <button
                            type="button"
                            className="flex items-center gap-1 shrink-0 cursor-pointer group/edit"
                            onClick={() => handleOpenGoalDialog(item.id, item.goalId, item.goalAmount, item.goalType, item.goalPeriod)}
                          >
                            <span
                              className={cn('font-bold group-hover/bar:hidden', item.percent >= 70 ? 'text-green-400' : 'text-amber-400')}
                            >
                              {item.percent}%
                            </span>
                            <span className="hidden group-hover/bar:inline text-[10px] font-bold text-foreground">
                              {item.goalType === 'QUANTITY'
                                ? `${item.unitsSold ?? 0} / ${item.goalAmount} ventas`
                                : `${formatCurrency(item.amount)} / ${formatCurrency(item.goalAmount)}`}
                            </span>
                            <Pencil className="w-3 h-3 text-muted-foreground/50" />
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="flex items-center gap-1 shrink-0 cursor-pointer group/edit"
                            onClick={() => handleOpenGoalDialog(item.id)}
                          >
                            <span className="text-muted-foreground text-[10px] group-hover/bar:hidden group-hover/edit:text-green-400">
                              {t('playtelecom:supervisor.noGoal', { defaultValue: 'Sin meta' })}
                            </span>
                            <span className="hidden group-hover/bar:inline text-[10px] font-bold text-foreground">
                              {item.goalType === 'QUANTITY' ? `${item.unitsSold ?? 0} ventas` : formatCurrency(item.amount)}
                            </span>
                            <Pencil className="w-3 h-3 text-muted-foreground/50" />
                          </button>
                        )}
                      </div>
                      <div className="h-3 bg-muted rounded-full overflow-hidden relative">
                        <div className={cn('h-full rounded-full transition-all', item.color)} style={{ width: `${item.barPercent}%` }} />
                        {item.hasGoal && <div className="absolute top-0 bottom-0 w-[2px] bg-foreground/30" style={{ left: '90%' }} />}
                      </div>
                    </div>
                  ))}
                </div>
              ) : rendimientoSinLeer ? (
                esqueletoDeRendimiento
              ) : (
                <div className="flex flex-col items-center justify-center flex-1 text-muted-foreground">
                  <Store className="w-8 h-8 mb-2 opacity-40" />
                  <p className="text-sm">{t('playtelecom:supervisor.noGoalData', { defaultValue: 'Sin metas configuradas' })}</p>
                </div>
              )}
            </GlassCard>

            {/* Bar - Promoter Ranking */}
            <GlassCard className="p-5 flex flex-col">
              <h4 className="text-xs font-bold text-muted-foreground uppercase mb-4">
                {t('playtelecom:supervisor.promoterRanking', { defaultValue: 'Ranking Promotores' })}
              </h4>
              {/* Sale de la asistencia: su aviso va en «Detalle por Tienda». Sin leerla, «—» y no una tarjeta en blanco. */}
              {sinAsistencia ? (
                <div className="flex-1 flex items-center justify-center min-h-[160px] text-muted-foreground">—</div>
              ) : attendanceData === undefined ? (
                <Skeleton className="h-36 w-full rounded-xl" />
              ) : (
              <div className="flex-1 flex items-end justify-around gap-4 min-h-[160px]">
                {promoterRanking.map((p, i) => (
                  <div key={i} className="flex flex-col items-center w-full h-full justify-end group">
                    <div
                      className={cn(
                        'text-[10px] font-bold mb-1 transition-opacity',
                        p.isYou ? 'text-green-400 opacity-100' : 'opacity-0 group-hover:opacity-100',
                      )}
                    >
                      {formatCurrency(p.amount)}
                    </div>
                    <div
                      className={cn(
                        'w-full rounded-t-md transition-all cursor-pointer',
                        p.isYou
                          ? 'bg-linear-to-t from-green-600 to-green-400 shadow-[0_0_15px_rgba(16,185,129,0.3)]'
                          : 'bg-muted-foreground/30 hover:bg-muted-foreground/50',
                      )}
                      style={{ height: `${(p.amount / maxPromoterAmount) * 100}%`, minHeight: '8px' }}
                    />
                    <span
                      className={cn(
                        'text-[10px] mt-2 font-bold max-w-full truncate',
                        p.isYou ? 'bg-green-500/20 px-2 rounded-full' : 'text-muted-foreground',
                      )}
                      title={p.name}
                    >
                      {p.name}
                    </span>
                  </div>
                ))}
              </div>
              )}
            </GlassCard>
          </div>

          {/* Store Detail Table */}
          <GlassCard className="overflow-hidden">
            <div className="bg-card/80 px-4 sm:px-6 py-3 border-b border-border/50">
              <h3 className="font-semibold text-sm uppercase flex items-center gap-2">
                <Store className="w-4 h-4 text-primary" />
                {t('playtelecom:supervisor.storeDetail', { defaultValue: 'Detalle por Tienda' })}
              </h3>
            </div>
            {falloDeCarga(attendanceQuery) && (
              <div className="px-4 pt-4 sm:px-6">
                <AvisoDeCarga query={attendanceQuery} hayDatos={attendanceData !== undefined} />
              </div>
            )}
            {attendanceData === undefined && !sinAsistencia && (
              <div className="p-4 sm:p-6">
                <Skeleton className="h-36 w-full rounded-xl" />
              </div>
            )}
            {/* Desktop table */}
            {attendanceData !== undefined && (
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-muted/30 text-xs uppercase font-bold text-muted-foreground">
                  <tr>
                    <th className="px-6 py-3">{t('playtelecom:supervisor.store', { defaultValue: 'Tienda' })}</th>
                    <th className="px-6 py-3">{t('playtelecom:supervisor.promoter', { defaultValue: 'Promotor' })}</th>
                    <th className="px-6 py-3 min-w-[140px]">{t('playtelecom:supervisor.entry', { defaultValue: 'Entrada' })}</th>
                    <th className="px-6 py-3 min-w-[140px]">{t('playtelecom:supervisor.exit', { defaultValue: 'Salida' })}</th>
                    <th className="px-6 py-3 text-right">{t('playtelecom:supervisor.sale', { defaultValue: 'Venta' })}</th>
                    <th className="px-6 py-3 text-right">{t('playtelecom:supervisor.status', { defaultValue: 'Estado' })}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/30">
                  {storeDetailRows.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-6 py-12 text-center text-muted-foreground">
                        <Store className="w-8 h-8 mx-auto mb-2 opacity-40" />
                        <p className="text-sm">
                          {t('playtelecom:supervisor.noStoreActivity', { defaultValue: 'Sin actividad registrada para este periodo' })}
                        </p>
                      </td>
                    </tr>
                  ) : (
                    storeDetailRows.map((row, i) => (
                      <tr key={i} className="hover:bg-muted/20 transition">
                        <td className="px-6 py-4 font-medium">{row.store}</td>
                        <td className="px-6 py-4 text-muted-foreground">{row.promoter}</td>
                        <td className="px-6 py-4">
                          <div className="flex flex-col gap-1.5">
                            <span className={`font-mono font-semibold ${row.isLate ? 'text-red-400' : 'text-green-400'}`}>{row.clockIn}</span>
                            {row.clockIn !== '--:--' && (
                              <div className="flex gap-1.5">
                                {row.hasClockInPhoto ? (
                                  <button
                                    onClick={() =>
                                      setPhotoDialog({
                                        url: row.clockInPhotoUrl!,
                                        promoter: row.promoter,
                                        store: row.store,
                                        time: row.clockIn,
                                        label: 'Entrada',
                                        lat: row.clockInLat,
                                        lon: row.clockInLon,
                                      })
                                    }
                                    className="inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded border border-green-500/20 bg-green-500/10 text-green-400 hover:bg-green-500/20 transition-colors cursor-pointer"
                                  >
                                    <Image className="w-3 h-3" /> Foto
                                  </button>
                                ) : (
                                  <span className="inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded border border-red-500/20 bg-red-500/10 text-red-400">
                                    <ImageOff className="w-3 h-3" /> Sin Foto
                                  </span>
                                )}
                                {row.hasClockInGps ? (
                                  <button
                                    onClick={() =>
                                      setLocationDialog({
                                        promoter: row.promoter,
                                        store: row.store,
                                        time: row.clockIn,
                                        label: 'Entrada',
                                        lat: row.clockInLat,
                                        lon: row.clockInLon,
                                      })
                                    }
                                    className="inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded border border-green-500/20 bg-green-500/10 text-green-400 hover:bg-green-500/20 transition-colors cursor-pointer"
                                  >
                                    <MapPin className="w-3 h-3" /> GPS
                                  </button>
                                ) : (
                                  <span className="inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded border border-red-500/20 bg-red-500/10 text-red-400">
                                    <MapPinOff className="w-3 h-3" /> Sin GPS
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        </td>
                        <td className="px-6 py-4">
                          <div className="flex flex-col gap-1.5">
                            <span className="text-muted-foreground font-mono">{row.clockOut}</span>
                            {row.clockOut !== '--:--' && (
                              <div className="flex gap-1.5">
                                {row.hasClockOutPhoto ? (
                                  <button
                                    onClick={() =>
                                      setPhotoDialog({
                                        url: row.clockOutPhotoUrl!,
                                        promoter: row.promoter,
                                        store: row.store,
                                        time: row.clockOut,
                                        label: 'Salida',
                                        lat: row.clockOutLat,
                                        lon: row.clockOutLon,
                                      })
                                    }
                                    className="inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded border border-green-500/20 bg-green-500/10 text-green-400 hover:bg-green-500/20 transition-colors cursor-pointer"
                                  >
                                    <Image className="w-3 h-3" /> Foto
                                  </button>
                                ) : (
                                  <span className="inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded border border-red-500/20 bg-red-500/10 text-red-400">
                                    <ImageOff className="w-3 h-3" /> Sin Foto
                                  </span>
                                )}
                                {row.hasClockOutGps ? (
                                  <button
                                    onClick={() =>
                                      setLocationDialog({
                                        promoter: row.promoter,
                                        store: row.store,
                                        time: row.clockOut,
                                        label: 'Salida',
                                        lat: row.clockOutLat,
                                        lon: row.clockOutLon,
                                      })
                                    }
                                    className="inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded border border-green-500/20 bg-green-500/10 text-green-400 hover:bg-green-500/20 transition-colors cursor-pointer"
                                  >
                                    <MapPin className="w-3 h-3" /> GPS
                                  </button>
                                ) : (
                                  <span className="inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded border border-red-500/20 bg-red-500/10 text-red-400">
                                    <MapPinOff className="w-3 h-3" /> Sin GPS
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        </td>
                        <td className="px-6 py-4 text-right font-semibold font-mono">{formatCurrency(row.sales)}</td>
                        <td className="px-6 py-4 text-right">
                          {row.isLate && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full border border-red-500/20 bg-red-500/10 text-red-400">
                              Retardo
                            </span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            )}

            {/* Mobile card list */}
            {attendanceData !== undefined && (
            <div className="md:hidden divide-y divide-border/30">
              {storeDetailRows.length === 0 ? (
                <div className="px-4 py-12 text-center text-muted-foreground">
                  <Store className="w-8 h-8 mx-auto mb-2 opacity-40" />
                  <p className="text-sm">{t('playtelecom:supervisor.noStoreActivity', { defaultValue: 'Sin actividad registrada para este periodo' })}</p>
                </div>
              ) : (
                storeDetailRows.map((row, i) => (
                  <div key={i} className="p-4 space-y-2">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="font-medium text-sm">{row.store}</p>
                        <p className="text-xs text-muted-foreground">{row.promoter}</p>
                      </div>
                      <div className="text-right">
                        <p className="font-mono font-semibold text-sm">{formatCurrency(row.sales)}</p>
                        {row.isLate && (
                          <span className="text-[10px] font-medium px-2 py-0.5 rounded-full border border-red-500/20 bg-red-500/10 text-red-400">Retardo</span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-4 text-xs">
                      <div>
                        <span className="text-muted-foreground">Entrada: </span>
                        <span className={`font-mono font-semibold ${row.isLate ? 'text-red-400' : 'text-green-400'}`}>{row.clockIn}</span>
                      </div>
                      <div>
                        <span className="text-muted-foreground">Salida: </span>
                        <span className="font-mono">{row.clockOut}</span>
                      </div>
                    </div>
                    {/* ENTRADA badges */}
                    <div className="flex flex-wrap gap-1.5">
                      {row.hasClockInPhoto ? (
                        <button onClick={() => setPhotoDialog({ url: row.clockInPhotoUrl!, promoter: row.promoter, store: row.store, time: row.clockIn, label: 'Foto Entrada', lat: row.clockInLat, lon: row.clockInLon })}
                          className="inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded border border-green-500/20 bg-green-500/10 text-green-400 cursor-pointer">
                          <Image className="w-3 h-3" /> Foto
                        </button>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded border border-red-500/20 bg-red-500/10 text-red-400"><ImageOff className="w-3 h-3" /> Sin Foto</span>
                      )}
                      {row.hasFacadePhoto ? (
                        <button onClick={() => setPhotoDialog({ url: row.facadePhotoUrl!, promoter: row.promoter, store: row.store, time: row.clockIn, label: 'Foto Mueble', lat: row.clockInLat, lon: row.clockInLon })}
                          className="inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded border border-green-500/20 bg-green-500/10 text-green-400 cursor-pointer">
                          <Store className="w-3 h-3" /> Mueble
                        </button>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded border border-red-500/20 bg-red-500/10 text-red-400"><Store className="w-3 h-3" /> Sin Mueble</span>
                      )}
                      {row.hasClockInGps ? (
                        <button onClick={() => setLocationDialog({ promoter: row.promoter, store: row.store, time: row.clockIn, label: 'Entrada', lat: row.clockInLat, lon: row.clockInLon })}
                          className="inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded border border-green-500/20 bg-green-500/10 text-green-400 cursor-pointer">
                          <MapPin className="w-3 h-3" /> GPS
                        </button>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded border border-red-500/20 bg-red-500/10 text-red-400"><MapPinOff className="w-3 h-3" /> Sin GPS</span>
                      )}
                    </div>
                    {/* SALIDA badges */}
                    <div className="flex flex-wrap gap-1.5">
                      {row.hasClockOutPhoto ? (
                        <button onClick={() => setPhotoDialog({ url: row.clockOutPhotoUrl!, promoter: row.promoter, store: row.store, time: row.clockOut, label: 'Foto Salida', lat: row.clockOutLat, lon: row.clockOutLon })}
                          className="inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded border border-blue-500/20 bg-blue-500/10 text-blue-400 cursor-pointer">
                          <Image className="w-3 h-3" /> Salida
                        </button>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded border border-red-500/20 bg-red-500/10 text-red-400"><ImageOff className="w-3 h-3" /> Sin Foto Salida</span>
                      )}
                      {row.hasDepositPhoto ? (
                        <button onClick={() => setPhotoDialog({ url: row.depositPhotoUrl!, promoter: row.promoter, store: row.store, time: row.clockOut, label: 'Voucher Deposito', lat: row.clockOutLat, lon: row.clockOutLon })}
                          className="inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded border border-green-500/20 bg-green-500/10 text-green-400 cursor-pointer">
                          <Receipt className="w-3 h-3" /> Voucher
                        </button>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded border border-red-500/20 bg-red-500/10 text-red-400"><Receipt className="w-3 h-3" /> Sin Voucher</span>
                      )}
                      {row.hasClockOutGps ? (
                        <button onClick={() => setLocationDialog({ promoter: row.promoter, store: row.store, time: row.clockOut, label: 'Salida', lat: row.clockOutLat, lon: row.clockOutLon })}
                          className="inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded border border-blue-500/20 bg-blue-500/10 text-blue-400 cursor-pointer">
                          <MapPin className="w-3 h-3" /> GPS
                        </button>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded border border-red-500/20 bg-red-500/10 text-red-400"><MapPinOff className="w-3 h-3" /> Sin GPS</span>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
            )}
          </GlassCard>

          {/* Real-time Transactions */}
          <GlassCard className="overflow-hidden">
            <div className="px-4 sm:px-6 py-4 border-b border-border/50 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 bg-card/80">
              <h3 className="font-semibold flex items-center gap-2 text-sm sm:text-base">
                <Receipt className="w-4 h-4 text-green-400" />
                {t('playtelecom:supervisor.transactions', { defaultValue: 'Transacciones en tiempo real' })}
              </h3>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button size="sm" className="bg-green-600 hover:bg-green-500 gap-2" disabled={isExporting}>
                    <Download className="w-3.5 h-3.5" />
                    {isExporting
                      ? `${exportProgress?.fetched ?? 0}${exportProgress?.total !== undefined ? ` / ${exportProgress.total}` : ''}`
                      : t('playtelecom:supervisor.downloadReport', { defaultValue: 'DESCARGAR REPORTE' })}
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onClick={() => handleExport('excel')} className="gap-2" disabled={isExporting}>
                    <FileSpreadsheet className="w-4 h-4" />
                    Excel (.xlsx)
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => handleExport('sheets')} className="gap-2" disabled={isExporting}>
                    <Sheet className="w-4 h-4" />
                    Google Sheets
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => handleExport('csv')} className="gap-2" disabled={isExporting}>
                    <FileText className="w-4 h-4" />
                    CSV
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
            {falloDeCarga(activityFeedQuery) && (
              <div className="px-4 pt-4 sm:px-6">
                <AvisoDeCarga query={activityFeedQuery} hayDatos={activityFeed !== undefined} />
              </div>
            )}
            {activityFeed === undefined && !falloDeCarga(activityFeedQuery) && (
              <div className="p-4 sm:p-6">
                <Skeleton className="h-36 w-full rounded-xl" />
              </div>
            )}
            {activityFeed !== undefined && (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-muted/30 text-xs uppercase font-bold text-muted-foreground">
                  <tr>
                    <th className="px-6 py-3">{t('playtelecom:supervisor.date', { defaultValue: 'Fecha' })}</th>
                    <th className="px-6 py-3">ID / Venta</th>
                    <th className="px-6 py-3">{t('playtelecom:supervisor.store', { defaultValue: 'Tienda' })}</th>
                    <th className="px-6 py-3">ICCID / Producto</th>
                    <th className="px-6 py-3">Tipo SIM</th>
                    <th className="px-6 py-3 text-center">Evidencia</th>
                    <th className="px-6 py-3">{t('playtelecom:supervisor.seller', { defaultValue: 'Vendedor' })}</th>
                    <th className="px-6 py-3 text-right">{t('playtelecom:supervisor.amount', { defaultValue: 'Monto' })}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/30">
                  {transactions.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-6 py-12 text-center text-muted-foreground">
                        <Receipt className="w-8 h-8 mx-auto mb-2 opacity-40" />
                        <p className="text-sm">
                          {t('playtelecom:supervisor.noTransactions', { defaultValue: 'Sin transacciones en este periodo' })}
                        </p>
                      </td>
                    </tr>
                  ) : (
                    transactions.map((tx, i) => (
                      <tr key={i} className="hover:bg-muted/20 transition group">
                        <td className="px-6 py-3 text-xs text-muted-foreground whitespace-nowrap">
                          {new Date(tx.timestamp).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' })},{' '}
                          {new Date(tx.timestamp).toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit', hour12: true })}
                        </td>
                        <td className="px-6 py-3 font-mono text-primary group-hover:text-foreground transition-colors">{tx.id}</td>
                        <td className="px-6 py-3 text-muted-foreground">{tx.store}</td>
                        <td className="px-6 py-3">
                          <div className="font-medium">{tx.product}</div>
                          <div className="text-[10px] font-mono text-muted-foreground">{tx.iccid}</div>
                        </td>
                        <td className="px-6 py-3">
                          {tx.simType != null ? (
                            <Badge
                              className="text-[10px]"
                              style={
                                isColorDark(tx.simColor)
                                  ? {
                                      backgroundColor: `${tx.simColor}90`,
                                      color: '#ffffff',
                                      borderColor: tx.simColor,
                                    }
                                  : {
                                      backgroundColor: `${tx.simColor}20`,
                                      color: tx.simColor,
                                      borderColor: `${tx.simColor}50`,
                                    }
                              }
                            >
                              {tx.simType}
                            </Badge>
                          ) : (
                            <span className="text-muted-foreground">-</span>
                          )}
                        </td>
                        <td className="px-6 py-3 text-center">
                          {tx.photos.length >= 2 ? (
                            <div className="relative inline-flex h-12 w-20 items-center justify-center group/evidence">
                              {tx.photos.slice(0, 2).map((photo, photoIndex) => (
                                <button
                                  key={`${tx.id}-photo-${photoIndex}`}
                                  onClick={() => {
                                    setSalePhotos(tx.photos)
                                    setSalePhotoTypes(tx.photoEvidenceTypes)
                                    setSalePhotoIndex(photoIndex)
                                  }}
                                  className={cn(
                                    'absolute h-10 w-16 overflow-hidden rounded border border-border shadow-sm transition-all duration-200 ease-out cursor-pointer hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60',
                                    photoIndex === 0
                                      ? 'z-10 -translate-x-1 translate-y-1 group-hover/evidence:-translate-x-3 group-hover/evidence:translate-y-0'
                                      : 'z-20 translate-x-1 -translate-y-1 group-hover/evidence:translate-x-3 group-hover/evidence:-translate-y-2',
                                  )}
                                >
                                  <img src={photo} alt="Evidencia" className="h-full w-full object-cover" />
                                  {getEvidenceTypeLabel(tx.photoEvidenceTypes[photoIndex]) != null && (
                                    <span
                                      className={cn(
                                        'absolute left-0 top-0 z-30 max-w-[95%] rounded-br bg-black/80 px-1 py-0.5 text-[8px] font-semibold leading-none text-white pointer-events-none truncate transition-opacity',
                                        photoIndex === 0 ? 'opacity-0 group-hover/evidence:opacity-100' : 'opacity-100',
                                      )}
                                    >
                                      {getEvidenceTypeLabel(tx.photoEvidenceTypes[photoIndex])}
                                    </span>
                                  )}
                                </button>
                              ))}
                              {tx.photos.length > 2 && (
                                <span className="absolute -bottom-2 -right-1 z-40 bg-primary text-primary-foreground text-[9px] font-bold rounded-full min-w-4 h-4 px-1 flex items-center justify-center">
                                  +{tx.photos.length - 2}
                                </span>
                              )}
                              {tx.hasMissingEvidence && (
                                <TooltipProvider>
                                  <Tooltip>
                                    <TooltipTrigger asChild>
                                      <span className="absolute -top-2 -right-2 z-50 inline-flex h-4 w-4 items-center justify-center rounded-full bg-amber-500 text-white shadow">
                                        <AlertTriangle className="h-2.5 w-2.5" />
                                      </span>
                                    </TooltipTrigger>
                                    <TooltipContent>
                                      <p>
                                        {t('playtelecom:supervisor.evidence.incomplete', {
                                          defaultValue: 'Evidencia incompleta ({{uploaded}}/{{required}})',
                                          uploaded: tx.photos.length,
                                          required: tx.requiredEvidencePhotos,
                                        })}
                                      </p>
                                    </TooltipContent>
                                  </Tooltip>
                                </TooltipProvider>
                              )}
                            </div>
                          ) : tx.photos.length === 1 ? (
                            tx.hasMissingEvidence ? (
                              <TooltipProvider>
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <button
                                      onClick={() => {
                                        setSalePhotos(tx.photos)
                                        setSalePhotoTypes(tx.photoEvidenceTypes)
                                        setSalePhotoIndex(0)
                                      }}
                                      className="relative group inline-block cursor-pointer"
                                    >
                                      <img
                                        src={tx.photos[0]}
                                        alt="Evidencia"
                                        className="h-10 w-16 object-cover rounded border border-border shadow-sm transition-all group-hover:shadow-md group-hover:scale-105"
                                      />
                                      {getEvidenceTypeLabel(tx.photoEvidenceTypes[0]) != null && (
                                        <span className="absolute left-0 top-0 z-20 max-w-[95%] rounded-br bg-black/80 px-1 py-0.5 text-[8px] font-semibold leading-none text-white pointer-events-none truncate">
                                          {getEvidenceTypeLabel(tx.photoEvidenceTypes[0])}
                                        </span>
                                      )}
                                      <span className="absolute -top-1 -right-1 inline-flex h-4 w-4 items-center justify-center rounded-full bg-amber-500 text-white shadow pointer-events-none">
                                        <AlertTriangle className="h-2.5 w-2.5" />
                                      </span>
                                    </button>
                                  </TooltipTrigger>
                                  <TooltipContent>
                                    <p>
                                      {t('playtelecom:supervisor.evidence.incomplete', {
                                        defaultValue: 'Evidencia incompleta ({{uploaded}}/{{required}})',
                                        uploaded: tx.photos.length,
                                        required: tx.requiredEvidencePhotos,
                                      })}
                                    </p>
                                  </TooltipContent>
                                </Tooltip>
                              </TooltipProvider>
                            ) : (
                              <button
                                onClick={() => {
                                  setSalePhotos(tx.photos)
                                  setSalePhotoTypes(tx.photoEvidenceTypes)
                                  setSalePhotoIndex(0)
                                }}
                                className="relative group inline-block cursor-pointer"
                              >
                                <img
                                  src={tx.photos[0]}
                                  alt="Evidencia"
                                  className="h-10 w-16 object-cover rounded border border-border shadow-sm transition-all group-hover:shadow-md group-hover:scale-105"
                                />
                                {getEvidenceTypeLabel(tx.photoEvidenceTypes[0]) != null && (
                                  <span className="absolute left-0 top-0 z-20 max-w-[95%] rounded-br bg-black/80 px-1 py-0.5 text-[8px] font-semibold leading-none text-white pointer-events-none truncate">
                                    {getEvidenceTypeLabel(tx.photoEvidenceTypes[0])}
                                  </span>
                                )}
                              </button>
                            )
                          ) : tx.hasMissingEvidence ? (
                            <TooltipProvider>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <div className="inline-flex items-center justify-center text-amber-500">
                                    <AlertTriangle className="w-4 h-4" />
                                  </div>
                                </TooltipTrigger>
                                <TooltipContent>
                                  <p>
                                    {t('playtelecom:supervisor.evidence.incomplete', {
                                      defaultValue: 'Evidencia incompleta ({{uploaded}}/{{required}})',
                                      uploaded: tx.photos.length,
                                      required: tx.requiredEvidencePhotos,
                                    })}
                                  </p>
                                </TooltipContent>
                              </Tooltip>
                            </TooltipProvider>
                          ) : (
                            <span className="text-muted-foreground text-xs">—</span>
                          )}
                        </td>
                        <td className="px-6 py-3">
                          <div className="leading-tight">
                            <div className="text-foreground">{tx.sellerName}</div>
                            {tx.sellerUser && <div className="text-[10px] font-mono text-muted-foreground">{tx.sellerUser}</div>}
                          </div>
                        </td>
                        <td className="px-6 py-3 text-right font-bold font-mono">
                          {tx.amount != null ? (
                            <div className="flex items-center justify-end gap-2">
                              {tx.isPortabilidad && (
                                <span className="px-2 py-0.5 rounded text-[9px] font-black border bg-purple-100 text-purple-700 border-purple-200 dark:bg-purple-900/30 dark:text-purple-300 dark:border-purple-700">
                                  Portabilidad
                                </span>
                              )}
                              {tx.paymentMethod === 'CASH' ? (
                                <Banknote className="w-4 h-4 text-green-400 shrink-0" />
                              ) : tx.cardBrand ? (
                                <span className="shrink-0 scale-75">{getIcon(tx.cardBrand)}</span>
                              ) : tx.paymentMethod ? (
                                <CreditCard className="w-4 h-4 text-blue-400 shrink-0" />
                              ) : null}
                              <span className="text-green-400">{formatCurrency(tx.amount)}</span>
                            </div>
                          ) : (
                            <span className="text-muted-foreground">-</span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            )}
          </GlassCard>
        </TabsContent>

        {/* Tab: Check-in Heatmap */}
        <TabsContent value="checkin" className="mt-4">
          <Suspense fallback={<Skeleton className="h-96 w-full rounded-xl" />}>
            <AttendanceHeatmap
              startDate={startDateStr}
              endDate={endDateStr}
              filterVenueId={storeFilter !== 'all' ? storeFilter : undefined}
            />
          </Suspense>
        </TabsContent>

        {/* Tab: Sales Heatmap */}
        <TabsContent value="ventas" className="mt-4">
          <Suspense fallback={<Skeleton className="h-96 w-full rounded-xl" />}>
            <SalesHeatmap startDate={startDateStr} endDate={endDateStr} filterVenueId={storeFilter !== 'all' ? storeFilter : undefined} />
          </Suspense>
        </TabsContent>

        {/* Tab: Ubicación de TPVs */}
        <TabsContent value="ubicacion" className="mt-4 space-y-4">
          <p className="text-xs text-muted-foreground">{t('playtelecom:location.hint')}</p>
          {locData && !locData.trackingEnabled && (
            <Badge variant="outline">{t('playtelecom:location.trackingOff')}</Badge>
          )}
          <AvisoDeCarga query={locationsQuery} hayDatos={locData !== undefined} />
          {locData === undefined ? (
            !falloDeCarga(locationsQuery) && <Skeleton className="h-24 w-full rounded-xl" />
          ) : terminals.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('playtelecom:location.empty')}</p>
          ) : (
            <div className="rounded-lg border border-input divide-y divide-input">
              {terminals.map(term => (
                <div key={term.terminalId} className="flex items-center justify-between p-3">
                  <div>
                    <p className="font-mono text-sm font-semibold">{term.serialNumber ?? term.terminalId}</p>
                    <p className="text-xs text-muted-foreground">{term.promoter?.name ?? '—'}</p>
                  </div>
                  <LastLocationCell latest={term.latest} />
                </div>
              ))}
            </div>
          )}
        </TabsContent>
      </Tabs>

      {/* Goal Dialog */}
      <CreateStoreGoalDialog
        open={goalDialogOpen}
        onOpenChange={setGoalDialogOpen}
        stores={storeOptions}
        selectedStoreId={selectedStoreForGoal}
        editGoalId={editGoalId}
        editGoalAmount={editGoalAmount}
        editGoalType={editGoalType}
        editGoalPeriod={editGoalPeriod}
      />

      {/* Photo Evidence Dialog */}
      <Dialog
        open={!!photoDialog}
        onOpenChange={o => {
          if (!o) setPhotoDialog(null)
        }}
      >
        <DialogContent className="max-w-md p-0 overflow-x-hidden">
          {photoDialog && (
            <>
              <div className="flex items-center gap-2 pl-4 pr-14 py-3 border-b border-border/50 bg-card">
                <User className="w-4 h-4 text-primary" />
                <h3 className="font-semibold text-sm">
                  {photoDialog.promoter} — {photoDialog.label}
                </h3>
              </div>
              <div className="p-4 flex justify-center bg-background">
                <ZoomableImage
                  src={photoDialog.url}
                  alt="Evidencia"
                  className="rounded-xl overflow-hidden border-2 border-border shadow-lg"
                  imageClassName="max-h-[400px]"
                >
                  <div className="pointer-events-none absolute bottom-3 left-3 flex flex-col gap-1">
                    {photoDialog.lat != null && photoDialog.lon != null && (
                      <span className="text-[9px] font-semibold bg-black/60 text-white px-1.5 py-0.5 rounded-md flex items-center gap-1 backdrop-blur-md border border-white/10">
                        <MapPin className="w-2.5 h-2.5 text-green-400" />
                        Lat: {photoDialog.lat.toFixed(4)}, Lon: {photoDialog.lon.toFixed(4)}
                      </span>
                    )}
                    <span className="text-[9px] font-semibold bg-black/60 text-white px-1.5 py-0.5 rounded-md flex items-center gap-1 backdrop-blur-md border border-white/10">
                      <Clock className="w-2.5 h-2.5 text-blue-400" />
                      {photoDialog.time} - {photoDialog.store}
                    </span>
                  </div>
                </ZoomableImage>
              </div>
              <div className="px-4 py-3 border-t border-border/50 flex justify-end bg-card">
                <Button variant="outline" size="sm" onClick={() => setPhotoDialog(null)}>
                  Cerrar
                </Button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Sale Photo Preview Dialog */}
      <Dialog
        open={!!salePhotos}
        onOpenChange={open => {
          if (!open) {
            setSalePhotos(null)
            setSalePhotoTypes(null)
            setSalePhotoIndex(0)
          }
        }}
      >
        <DialogContent className="max-w-lg p-0 overflow-x-hidden">
          {salePhotos && (
            <>
              <div className="flex items-center gap-2 pl-4 pr-14 py-3 border-b border-border/50 bg-card">
                <Image className="w-4 h-4 text-primary" />
                <div className="flex items-center gap-2 min-w-0">
                  <h3 className="font-semibold text-sm">
                    Evidencia de venta
                    {salePhotos.length > 1 && (
                      <span className="text-muted-foreground font-normal ml-1">
                        ({salePhotoIndex + 1} / {salePhotos.length})
                      </span>
                    )}
                  </h3>
                  {getEvidenceTypeLabel(salePhotoTypes?.[salePhotoIndex]) && (
                    <span className="shrink-0 rounded border border-border bg-muted/50 px-2 py-0.5 text-[10px] font-semibold leading-none text-foreground">
                      {getEvidenceTypeLabel(salePhotoTypes?.[salePhotoIndex])}
                    </span>
                  )}
                </div>
              </div>
              <div className="p-4 flex justify-center bg-background">
                <ZoomableImage
                  src={salePhotos[salePhotoIndex]}
                  alt="Evidencia de venta"
                  className="rounded-lg overflow-hidden border border-border shadow-lg"
                  imageClassName="max-h-[400px]"
                />
              </div>
              {salePhotos.length > 1 && (
                <div className="flex justify-center gap-2 px-4 pb-4">
                  <Button variant="outline" size="sm" disabled={salePhotoIndex === 0} onClick={() => setSalePhotoIndex(i => i - 1)}>
                    <ChevronLeft className="w-4 h-4" />
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={salePhotoIndex >= salePhotos.length - 1}
                    onClick={() => setSalePhotoIndex(i => i + 1)}
                  >
                    <ChevronRight className="w-4 h-4" />
                  </Button>
                </div>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Location Dialog */}
      <Dialog
        open={!!locationDialog}
        onOpenChange={o => {
          if (!o) setLocationDialog(null)
        }}
      >
        <DialogContent className="max-w-sm p-0 overflow-x-hidden">
          {locationDialog && (
            <>
              <div className="flex items-center gap-2 px-4 py-3 border-b border-border/50 bg-card">
                <MapPin className="w-4 h-4 text-primary" />
                <h3 className="font-semibold text-sm">Ubicación — {locationDialog.label}</h3>
              </div>
              <div className="p-5 space-y-4">
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <User className="w-4 h-4" />
                  <span>{locationDialog.promoter}</span>
                </div>
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Clock className="w-4 h-4" />
                  <span>
                    {locationDialog.time} — {locationDialog.store}
                  </span>
                </div>
                {locationDialog.lat != null && locationDialog.lon != null ? (
                  <div className="rounded-lg border border-border bg-muted/30 p-4 space-y-3">
                    <div className="grid grid-cols-2 gap-3 text-sm">
                      <div>
                        <span className="text-xs text-muted-foreground block mb-0.5">Latitud</span>
                        <span className="font-mono font-semibold">{locationDialog.lat.toFixed(6)}</span>
                      </div>
                      <div>
                        <span className="text-xs text-muted-foreground block mb-0.5">Longitud</span>
                        <span className="font-mono font-semibold">{locationDialog.lon.toFixed(6)}</span>
                      </div>
                    </div>
                    <a
                      href={`https://www.google.com/maps?q=${locationDialog.lat},${locationDialog.lon}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs text-primary hover:underline"
                    >
                      <ExternalLink className="w-3 h-3" />
                      Abrir en Google Maps
                    </a>
                  </div>
                ) : (
                  <div className="rounded-lg border border-red-500/20 bg-red-500/5 p-4 text-center text-sm text-red-400">
                    Sin datos de ubicación
                  </div>
                )}
              </div>
              <div className="px-4 py-3 border-t border-border/50 flex justify-end bg-card">
                <Button variant="outline" size="sm" onClick={() => setLocationDialog(null)}>
                  Cerrar
                </Button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}

export default SupervisorDashboard
