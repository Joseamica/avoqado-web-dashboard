/**
 * ManagersDashboard - Manager Performance & Attendance Oversight
 *
 * Layout:
 * - Filters (date range, validation status, store)
 * - 4 KPI cards (store status, incidents, stock, cash in field)
 * - 3 Charts (sales by SIM, goal progress, 7-day sales)
 * - Attendance log with approve/reject + photo evidence modal
 *
 * Access: ADMIN+ only
 */

import { useState, useMemo, useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '@/context/AuthContext'
import { DateTime } from 'luxon'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useAccess } from '@/hooks/use-access'
import { useToast } from '@/hooks/use-toast'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { ShieldCheck, Store } from 'lucide-react'
import { DateRangePicker } from '@/components/date-range-picker'
import { getIntlLocale } from '@/utils/i18n-locale'
import { hoyFiscal } from '@/lib/diasDeNegocio'
import { getToday } from '@/utils/datetime'
import {
  useStoresOverview,
  useStoresStockSummary,
  useStoresAnomalies,
  useStoresVenues,
  useStoresRevenueVsTarget,
  useStoresStaffAttendance,
  useStoresStorePerformance,
} from '@/hooks/useStoresAnalysis'
import CreateStoreGoalDialog from '../Supervisor/CreateStoreGoalDialog'

import { validateTimeEntry, resetTimeEntryValidation, type CrossStoreAnomaly } from '@/services/storesAnalysis.service'
import {
  ManagerKpiCards,
  ManagerCharts,
  AttendanceLog,
  PhotoEvidenceModal,
  DepositApprovalDialog,
  type ManagerKpiData,
  type AttendanceEntry,
  type ComidaDelTurno,
} from './components'
import { LocationDialog } from './components/LocationDialog'

// Vendió en efectivo en ese turno, ya salió y no subió la foto del recibo. La selfie de salida es otra foto (hz:56d62e6e:D3).
// Una salida olvidada se cierra a la hora de la entrada o de su horario y su turno sale con efectivo de menos: ahí cuenta el del día.
const faltaRecibo = (e: AttendanceEntry) =>
  !!e.clockOut && (e.salidaOlvidada ? e.dailyCashSales : e.cashSales) > 0 && !e.depositPhotoUrl

export function ManagersDashboard() {
  const { t, i18n } = useTranslation(['playtelecom', 'common'])
  const { activeVenue, user } = useAuth()
  const { venueId } = useCurrentVenue()
  const { can } = useAccess()
  const { toast } = useToast()
  const localeCode = getIntlLocale(i18n.language)

  const venueTimezone = activeVenue?.timezone || 'America/Mexico_City'

  // Date range filter — uses venue timezone so VPN/remote users see correct dates
  const [selectedRange, setSelectedRange] = useState<{ from: Date; to: Date }>(() => getToday(venueTimezone))

  // Validation status filter
  const [statusFilter, setStatusFilter] = useState('all')
  // Store filter
  const [storeFilter, setStoreFilter] = useState('all')

  // Photo modal
  const [photoEntry, setPhotoEntry] = useState<AttendanceEntry | null>(null)
  const [photoType, setPhotoType] = useState<'clockIn' | 'clockOut' | 'deposit' | 'facade'>('clockIn')

  // Location dialog
  const [locationEntry, setLocationEntry] = useState<AttendanceEntry | null>(null)
  const [locationType, setLocationType] = useState<'clockIn' | 'clockOut'>('clockIn')

  // Deposit approval dialog
  const [depositEntry, setDepositEntry] = useState<AttendanceEntry | null>(null)

  // Goal dialog state
  const [goalDialogOpen, setGoalDialogOpen] = useState(false)
  const [selectedStoreForGoal, setSelectedStoreForGoal] = useState<string | null>(null)
  const [editGoalId, setEditGoalId] = useState<string | null>(null)
  const [editGoalAmount, setEditGoalAmount] = useState<number | undefined>()
  const [editGoalType, setEditGoalType] = useState<'AMOUNT' | 'QUANTITY' | undefined>()
  const [editGoalPeriod, setEditGoalPeriod] = useState<'DAILY' | 'WEEKLY' | 'MONTHLY' | undefined>()

  const queryClient = useQueryClient()

  // Derive ISO date strings from selected range for API calls
  const startDateISO = selectedRange.from.toISOString()
  const endDateISO = selectedRange.to.toISOString()

  const selectedVenueId = storeFilter !== 'all' ? storeFilter : undefined

  // API hooks using venue-level endpoints (white-label access)
  const overviewQuery = useStoresOverview({
    startDate: startDateISO,
    endDate: endDateISO,
    filterVenueId: selectedVenueId,
  })
  const { data: overview } = overviewQuery
  const stockSummaryQuery = useStoresStockSummary()
  const { data: stockSummary } = stockSummaryQuery
  const { data: anomalies } = useStoresAnomalies()
  const { data: venuesResponse } = useStoresVenues()
  const revenueQuery = useStoresRevenueVsTarget({ filterVenueId: selectedVenueId })
  const { data: revenueData } = revenueQuery
  const storePerformanceQuery = useStoresStorePerformance({ startDate: startDateISO, endDate: endDateISO })
  const { data: storePerformanceData } = storePerformanceQuery

  // Staff attendance using venue-level hook — pass YYYY-MM-DD strings (venue local dates)
  // Se leen en la zona del negocio: con la del navegador, desde otra zona se pedía un día de más (D1).
  const startDateLocal = DateTime.fromJSDate(selectedRange.from).setZone(venueTimezone).toISODate() as string
  const endDateLocal = DateTime.fromJSDate(selectedRange.to).setZone(venueTimezone).toISODate() as string

  const attendanceQuery = useStoresStaffAttendance({
    startDate: startDateLocal,
    endDate: endDateLocal,
    filterVenueId: selectedVenueId,
    refetchInterval: 30000,
  })
  const { data: attendanceData } = attendanceQuery

  // Extract venues array from response
  const venuesData = venuesResponse?.venues

  // Validate time entry mutation
  const validateMutation = useMutation({
    mutationFn: ({ id, status, depositAmount }: { id: string; status: 'APPROVED' | 'REJECTED'; depositAmount?: number }) =>
      validateTimeEntry(venueId!, id, { status, depositAmount }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['stores-analysis', venueId, 'staff-attendance'] })
      queryClient.invalidateQueries({ queryKey: ['stores-analysis', venueId, 'overview'] })
      setDepositEntry(null)
    },
    // El servidor explica el rechazo (sin permiso, checada propia): se muestra tal cual, no un error genérico.
    onError: (error: any) => {
      toast({
        title: error?.response?.data?.message || t('managers.attendance.validateError', { defaultValue: 'No se pudo validar la checada' }),
        variant: 'destructive',
      })
    },
  })

  // Reset time entry validation mutation
  const resetMutation = useMutation({
    mutationFn: (id: string) => resetTimeEntryValidation(venueId!, id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['stores-analysis', venueId, 'staff-attendance'] })
      queryClient.invalidateQueries({ queryKey: ['stores-analysis', venueId, 'overview'] })
    },
    onError: (error: any) => {
      toast({
        title:
          error?.response?.data?.message ||
          t('managers.attendance.resetError', { defaultValue: 'No se pudo regresar la checada a pendiente' }),
        variant: 'destructive',
      })
    },
  })

  // Map API attendance data to AttendanceEntry format
  // DB stores UTC, browser converts to venue timezone for display
  // Expand allTimeEntries so each check-in/checkout appears as its own row
  // El SERVIDOR avisa de cada checada lejana con su id (`gps-violation-<checada>`): por nombre se marcaban todas las de la persona
  // (hz:56d62e6e:D1).
  const gpsViolationIds = useMemo(
    () => new Set((anomalies?.anomalies ?? []).filter(a => a.type === 'GPS_VIOLATION').map(a => a.id)),
    [anomalies],
  )

  const attendanceEntries: AttendanceEntry[] = useMemo(() => {
    if (!attendanceData?.staff) return []
    const timeOpts: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: venueTimezone }
    const dateOpts: Intl.DateTimeFormatOptions = { weekday: 'long', day: '2-digit', month: 'short', timeZone: venueTimezone }

    const hora = (iso: string) => new Date(iso).toLocaleTimeString('es-MX', timeOpts).toUpperCase()

    const buildRow = (
      entry: (typeof attendanceData.staff)[number],
      te: { agregadaAMano?: boolean; id?: string; clockInTime: string | null; clockOutTime: string | null; checkInPhotoUrl?: string | null; facadePhotoUrl?: string | null; checkOutPhotoUrl?: string | null; depositPhotoUrl?: string | null; clockInLocation?: { lat: number; lng: number } | null; clockOutLocation?: { lat: number; lng: number } | null; validationStatus?: string; cashSales?: number; isLate?: boolean; fueraDeRango?: boolean; salidaOlvidada?: boolean; notaSalidaOlvidada?: string | null; comida?: ComidaDelTurno | null },
    ): AttendanceEntry => {
      // Foto, ubicación y depósito salen sólo de `te`: los de `entry` son de la checada más reciente de la persona, y prestarlos
      // enseñaba evidencia de otro tramo (hz:47a60776:D3, hz:0e225ce4:D1).
      const clockInDate = new Date(te.clockInTime!)
      const isLate = te.isLate ?? false
      const hasGps = !!te.clockInLocation
      const hasPhoto = !!te.checkInPhotoUrl
      const teId = te.id || entry.timeEntryId || entry.id
      // Los avisos sólo traen las de hoy: la checada lo dice de cualquier día (hz:56d62e6e:D4). Sin ese campo, SERVIDOR viejo.
      const hasGpsViolation = te.fueraDeRango ?? gpsViolationIds.has(`gps-violation-${teId}`)
      const incidents: AttendanceEntry['incidents'] = []
      if (isLate) incidents.push({ label: 'Retardo', severity: 'critical' })
      if (te.agregadaAMano) incidents.push({ label: 'Agregada a mano', severity: 'warning' })
      else {
        if (hasGpsViolation) incidents.push({ label: 'Fuera de Rango', severity: 'critical' })
        if (!hasGps) incidents.push({ label: 'Sin GPS', severity: 'warning' })
        if (!hasPhoto) incidents.push({ label: 'Sin Foto', severity: 'warning' })
      }
      if (incidents.length === 0) incidents.push({ label: 'Sin Incidencias', severity: 'ok' })

      return {
        id: teId,
        timeEntryId: teId || null,
        promoterId: entry.id,
        date: clockInDate.toLocaleDateString('es-MX', dateOpts),
        storeName: entry.venueName,
        promoterName: entry.name,
        promoterEmployeeCode: entry.employeeCode ?? null,
        clockIn: clockInDate.toLocaleTimeString('es-MX', timeOpts).toUpperCase(),
        clockOut: te.clockOutTime
          ? new Date(te.clockOutTime).toLocaleTimeString('es-MX', timeOpts).toUpperCase()
          : null,
        clockInPhotoUrl: te.checkInPhotoUrl ?? null,
        facadePhotoUrl: te.facadePhotoUrl ?? null,
        clockOutPhotoUrl: te.checkOutPhotoUrl ?? null,
        checkOutPhotoUrl: te.checkOutPhotoUrl ?? null,
        depositPhotoUrl: te.depositPhotoUrl ?? null,
        clockInLat: te.clockInLocation?.lat ?? null,
        clockInLon: te.clockInLocation?.lng ?? null,
        clockOutLat: te.clockOutLocation?.lat ?? null,
        clockOutLon: te.clockOutLocation?.lng ?? null,
        validationStatus: ((te.validationStatus ?? entry.validationStatus ?? 'PENDING') as 'PENDING' | 'APPROVED' | 'REJECTED'),
        sales: entry.sales ?? 0,
        cashSales: te.cashSales ?? (entry as any).cashSales ?? 0,
        dailyCashSales: (entry as any).cashSales ?? 0,
        incidents,
        isLate,
        gpsWarning: !hasGps && !te.agregadaAMano,
        // «Salida olvidada · revisar» y su corrección (hz:0433f0cb:D3): la sucursal de la checada con su zona y la entrada en ISO.
        salidaOlvidada: te.salidaOlvidada ?? false,
        clockInIso: te.clockInTime,
        venueId: entry.venueId,
        venueTimezone: (entry as { venueTimezone?: string }).venueTimezone,
        notaSalidaOlvidada: te.notaSalidaOlvidada ?? null,
        comida: te.comida && {
          inicio: hora(te.comida.inicio),
          fin: te.comida.fin && hora(te.comida.fin),
          seCerroSola: te.comida.seCerroSola,
        },
      }
    }

    return attendanceData.staff
      .filter(entry => entry.checkInTime)
      .flatMap(entry => {
        const allEntries = (entry as any).allTimeEntries as Array<{
          id?: string
          clockInTime: string | null
          clockOutTime: string | null
          checkInPhotoUrl?: string | null
          facadePhotoUrl?: string | null
          checkOutPhotoUrl?: string | null
          depositPhotoUrl?: string | null
          clockInLocation?: { lat: number; lng: number } | null
          clockOutLocation?: { lat: number; lng: number } | null
          validationStatus?: string
          cashSales?: number
          isLate?: boolean
          fueraDeRango?: boolean
          salidaOlvidada?: boolean
          agregadaAMano?: boolean
          notaSalidaOlvidada?: string | null
          comida?: ComidaDelTurno | null
        }> | undefined

        if (allEntries && allEntries.length > 0) {
          return allEntries
            .filter(te => te.clockInTime)
            .map(te => buildRow(entry, te))
        }

        return [buildRow(entry, {
          clockInTime: entry.checkInTime,
          clockOutTime: entry.checkOutTime,
          checkInPhotoUrl: entry.checkInPhotoUrl,
          facadePhotoUrl: (entry as any).facadePhotoUrl,
          checkOutPhotoUrl: entry.checkOutPhotoUrl,
          depositPhotoUrl: (entry as any).depositPhotoUrl,
          clockInLocation: entry.checkInLocation,
          clockOutLocation: entry.checkOutLocation,
          validationStatus: entry.validationStatus,
          isLate: (entry as any).isLate,
        })]
      })
  }, [attendanceData, venueTimezone, gpsViolationIds])

  // Se filtra aquí: el `status` del SERVIDOR es otro (ACTIVE/INACTIVE, si está trabajando) y dejaba la bitácora vacía. Sólo mueve la
  // lista: los contadores siguen con todas, para no decir «OK» por estar filtrando (hz:56d62e6e:D2).
  const entradasDelFiltro = useMemo(
    () => attendanceEntries.filter(e => statusFilter === 'all' || e.validationStatus === statusFilter),
    [attendanceEntries, statusFilter],
  )

  // Format currency
  const formatCurrency = useMemo(
    () => (value: number) =>
      new Intl.NumberFormat('es-MX', {
        style: 'currency',
        currency: activeVenue?.currency || 'MXN',
        minimumFractionDigits: 0,
      }).format(value),
    [activeVenue?.currency],
  )

  // Derive KPI data from attendance entries (real data, not anomaly heuristics)
  // Count directly from the incidents already computed per row in buildRow
  const kpiData: ManagerKpiData = useMemo(() => {
    const punctualityCount = attendanceEntries.filter(e => e.incidents.some(i => i.label === 'Retardo')).length
    const locationCount = attendanceEntries.filter(e => e.incidents.some(i => i.label === 'Sin GPS' || i.label === 'Fuera de Rango' || i.label === 'Sin Foto')).length
    const depositCount = attendanceEntries.filter(faltaRecibo).length

    // Stock by category from store breakdown
    const defaultColors = ['#6366f1', '#0ea5e9', '#a855f7', '#f59e0b', '#10b981']
    const stockCategories = stockSummary?.storeBreakdown
      ? stockSummary.storeBreakdown.slice(0, 3).map((s, i) => ({
          name: s.storeName,
          count: s.available,
          maxCount: Math.max(s.available + s.value, s.available * 1.5),
          color: defaultColors[i % defaultColors.length],
        }))
      : []

    return {
      storesOpen: overview?.activeStores ?? 0,
      storesClosed: venuesData ? Math.max(venuesData.length - (overview?.activeStores ?? 0), 0) : overview?.totalStores ? overview.totalStores - (overview.activeStores ?? 0) : 0,
      incidents: [
        { label: t('playtelecom:managers.kpi.punctuality', { defaultValue: 'Puntualidad' }), count: punctualityCount || 'OK', severity: punctualityCount ? 'critical' as const : 'ok' as const, anomalyType: 'NO_CHECKINS' as const },
        { label: t('playtelecom:managers.kpi.location', { defaultValue: 'Localización y Fotos' }), count: locationCount || 'OK', severity: locationCount ? 'critical' as const : 'ok' as const, anomalyType: 'GPS_VIOLATION' as const },
        { label: t('playtelecom:managers.kpi.deposit', { defaultValue: 'Depósito' }), count: depositCount || 'OK', severity: depositCount ? 'critical' as const : 'ok' as const, anomalyType: 'PENDING_DEPOSITS' as const },
      ],
      stockByCategory: stockCategories,
      totalCashInField: (overview?.todayCashSales ?? 0) - (overview?.approvedDeposits ?? 0),
      cashCollectedPercent: overview?.todayCashSales
        ? Math.min(Math.round(((overview.approvedDeposits ?? 0) / Math.max(overview.todayCashSales, 1)) * 100), 100)
        : 0,
    }
  }, [overview, stockSummary, attendanceEntries, venuesData, t])

  // Generate detail items for the incident dialog from attendance entries
  // Maps each row's incidents to CrossStoreAnomaly for the detail dialog
  const attendanceAnomalies: CrossStoreAnomaly[] = useMemo(() => {
    const items: CrossStoreAnomaly[] = []
    for (const e of attendanceEntries) {
      // Group incidents by anomaly type per entry
      const punctualityLabels: string[] = []
      const locationLabels: string[] = []
      let worstPunctuality: 'WARNING' | 'CRITICAL' = 'WARNING'
      let worstLocation: 'WARNING' | 'CRITICAL' = 'WARNING'

      for (const inc of e.incidents) {
        if (inc.severity === 'ok') continue
        if (inc.label === 'Retardo') {
          punctualityLabels.push(inc.label)
          if (inc.severity === 'critical') worstPunctuality = 'CRITICAL'
        } else if (inc.label === 'Sin GPS' || inc.label === 'Fuera de Rango' || inc.label === 'Sin Foto') {
          locationLabels.push(inc.label)
          if (inc.severity === 'critical') worstLocation = 'CRITICAL'
        }
      }

      if (punctualityLabels.length > 0) {
        items.push({
          id: `punctuality-${e.id}`,
          type: 'NO_CHECKINS',
          severity: worstPunctuality,
          title: punctualityLabels.join(', '),
          description: `${e.promoterName} — ${punctualityLabels.join(', ')}${e.clockIn ? ` (${e.clockIn})` : ''}`,
          storeId: e.id,
          storeName: e.storeName,
          timestamp: e.date,
          actionRequired: true,
        })
      }

      if (locationLabels.length > 0) {
        items.push({
          id: `location-${e.id}`,
          type: 'GPS_VIOLATION',
          severity: worstLocation,
          title: locationLabels.join(', '),
          description: `${e.promoterName} — ${locationLabels.join(', ')}${e.clockIn ? ` (${e.clockIn})` : ''}`,
          storeId: e.id,
          storeName: e.storeName,
          timestamp: e.date,
          actionRequired: true,
        })
      }

      // Deposit: separate check (not in row incidents)
      if (faltaRecibo(e)) {
        items.push({
          id: `deposit-${e.id}`,
          type: 'PENDING_DEPOSITS',
          severity: 'WARNING',
          title: 'Sin Voucher',
          description: `${e.promoterName} — salida sin foto de depósito`,
          storeId: e.id,
          storeName: e.storeName,
          timestamp: e.date,
          actionRequired: true,
        })
      }
    }
    return items
  }, [attendanceEntries])

  // Chart data - derive from overview category breakdown (sales by product category)
  const salesBySIM = useMemo(() => {
    if (!overview?.categoryBreakdown?.length) return []
    const colors = ['#6366f1', '#0ea5e9', '#a855f7', '#f59e0b', '#10b981']
    return overview.categoryBreakdown.slice(0, 5).map((cat, i) => ({
      label: cat.name,
      value: cat.units,
      color: colors[i % colors.length],
    }))
  }, [overview])

  const goals = useMemo(() => {
    if (!storePerformanceData?.stores?.length) return []
    return storePerformanceData.stores.slice(0, 4).map(s => {
      const perf = Number.isFinite(s.performance) ? s.performance : 0
      return {
        id: s.id,
        storeName: s.name,
        percent: Math.min(perf, 150),
        barPercent: Math.min(perf, 100),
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

  // El SERVIDOR cuenta estos siete días en hora de Ciudad de México, sea cual sea la tienda: «hoy» y el nombre del día salen de esa misma
  // fecha, no de la zona de la tienda ni de la computadora (hz:5c5a6715:D6).
  const hoyDeLaGrafica = hoyFiscal()
  const dailySales = useMemo(() => {
    if (!revenueData?.days?.length) return []
    const dayLabels = ['Lun', 'Mar', 'Mie', 'Jue', 'Vie', 'Sab', 'Dom']
    const mapped = revenueData.days.map(d => {
      const fecha = d.date.slice(0, 10)
      const desdeLunes = DateTime.fromISO(fecha).weekday - 1
      return { day: dayLabels[desdeLunes], value: d.actual, isHighlight: fecha === hoyDeLaGrafica, _sortKey: desdeLunes }
    })
    mapped.sort((a, b) => a._sortKey - b._sortKey)
    return mapped
  }, [revenueData, hoyDeLaGrafica])

  // Stores for filter dropdown - derive from venues API
  const storeOptions = useMemo(() => {
    if (!venuesData) return []
    return venuesData.map(v => ({ id: v.id, name: v.name }))
  }, [venuesData])

  const handleApprove = useCallback((entry: AttendanceEntry) => {
    if (!entry.timeEntryId) return
    if (entry.clockOut && entry.dailyCashSales > 0) {
      // Has checkout + cash sales → must verify bank deposit before approving
      setDepositEntry(entry)
    } else {
      // No checkout yet or no cash sales → approve directly
      validateMutation.mutate({ id: entry.timeEntryId, status: 'APPROVED' })
    }
  }, [validateMutation])

  const handleConfirmDeposit = useCallback((id: string, amount: number) => {
    if (!id) return
    validateMutation.mutate({ id, status: 'APPROVED', depositAmount: amount })
  }, [validateMutation])

  const handleReject = useCallback((id: string) => {
    if (!id) return
    validateMutation.mutate({ id, status: 'REJECTED' })
  }, [validateMutation])

  const handleResetValidation = useCallback((id: string) => {
    if (!id) return
    resetMutation.mutate(id)
  }, [resetMutation])

  const handleOpenGoalDialog = useCallback(
    (storeId?: string, goalId?: string | null, goalAmount?: number, goalType?: 'AMOUNT' | 'QUANTITY', goalPeriod?: 'DAILY' | 'WEEKLY' | 'MONTHLY') => {
      setSelectedStoreForGoal(storeId || null)
      setEditGoalId(goalId || null)
      setEditGoalAmount(goalAmount)
      setEditGoalType(goalType)
      setEditGoalPeriod(goalPeriod)
      setGoalDialogOpen(true)
    },
    [],
  )

  // Derive store options for goal dialog
  const goalStoreOptions = useMemo(() => {
    if (!storePerformanceData?.stores?.length) return []
    return storePerformanceData.stores.map(s => ({ id: s.id, name: s.name }))
  }, [storePerformanceData])

  return (
    <div className="space-y-6">
      {/* Header + Filters */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <h2 className="text-xl font-bold tracking-tight">
          {t('playtelecom:managers.title', { defaultValue: 'Dashboard Gerencial' })}
        </h2>
        <div className="flex flex-wrap gap-2 sm:gap-3">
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

          {/* Validation Status */}
          <div className="flex items-center gap-2 bg-card border border-primary/30 hover:border-primary rounded-lg px-3 py-1.5 transition-colors">
            <ShieldCheck className="w-4 h-4 text-primary" />
            <div className="flex flex-col">
              <span className="text-[8px] font-bold text-muted-foreground uppercase leading-none">
                {t('playtelecom:managers.filters.status', { defaultValue: 'Estado' })}
              </span>
              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger className="border-0 bg-transparent h-5 text-xs font-semibold w-full sm:w-[100px] p-0">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t('playtelecom:managers.filters.all', { defaultValue: 'Todos' })}</SelectItem>
                  <SelectItem value="PENDING">{t('playtelecom:managers.filters.pending', { defaultValue: 'Pendiente' })}</SelectItem>
                  <SelectItem value="APPROVED">{t('playtelecom:managers.filters.approved', { defaultValue: 'Aprobado' })}</SelectItem>
                  <SelectItem value="REJECTED">{t('playtelecom:managers.filters.rejected', { defaultValue: 'Rechazado' })}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Store */}
          <div className="flex items-center gap-2 bg-card border border-primary/30 hover:border-primary rounded-lg px-3 py-1.5 transition-colors">
            <Store className="w-4 h-4 text-primary" />
            <div className="flex flex-col">
              <span className="text-[8px] font-bold text-muted-foreground uppercase leading-none">
                {t('playtelecom:managers.filters.store', { defaultValue: 'Tienda' })}
              </span>
              <Select value={storeFilter} onValueChange={setStoreFilter}>
                <SelectTrigger className="border-0 bg-transparent h-5 text-xs font-semibold w-full sm:w-[130px] p-0">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t('playtelecom:managers.filters.allStores', { defaultValue: 'Todas' })}</SelectItem>
                  {storeOptions.map(s => (
                    <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </div>
      </div>

      {/* KPI Cards */}
      <ManagerKpiCards
        data={kpiData}
        formatCurrency={formatCurrency}
        anomalies={attendanceAnomalies}
        fuentes={{ tiendas: overviewQuery, incidencias: attendanceQuery, stock: stockSummaryQuery }}
      />

      {/* Charts */}
      <ManagerCharts
        salesBySIM={salesBySIM}
        goals={goals}
        dailySales={dailySales}
        fuentes={{ categorias: overviewQuery, metas: storePerformanceQuery, ventas: revenueQuery }}
        formatCurrency={formatCurrency}
        onCreateGoal={() => handleOpenGoalDialog()}
        onEditGoal={(storeId, goalId, goalAmount, goalType, goalPeriod) => handleOpenGoalDialog(storeId, goalId, goalAmount, goalType, goalPeriod)}
      />

      {/* Attendance Log */}
      <AttendanceLog
        query={attendanceQuery}
        canManage={can('attendance:manage')}
        currentStaffId={user?.id}
        venueTimezone={venueTimezone}
        panelVenueId={venueId}
        entries={entradasDelFiltro}
        filtradaDesdeArriba={statusFilter !== 'all'}
        onApprove={handleApprove}
        onReject={handleReject}
        onResetValidation={handleResetValidation}
        onViewPhoto={(entry, type) => { setPhotoEntry(entry); setPhotoType(type) }}
        onViewLocation={(entry, type) => { setLocationEntry(entry); setLocationType(type) }}
      />

      {/* Photo Evidence Modal */}
      <PhotoEvidenceModal
        entry={photoEntry}
        type={photoType}
        open={!!photoEntry}
        onClose={() => setPhotoEntry(null)}
      />

      {/* Location Dialog */}
      <LocationDialog
        entry={locationEntry}
        type={locationType}
        open={!!locationEntry}
        onClose={() => setLocationEntry(null)}
      />

      {/* Deposit Approval Dialog */}
      <DepositApprovalDialog
        open={!!depositEntry}
        onOpenChange={open => { if (!open) setDepositEntry(null) }}
        entry={depositEntry}
        expectedAmount={depositEntry?.cashSales ?? 0}
        onConfirm={handleConfirmDeposit}
        isPending={validateMutation.isPending}
      />

      {/* Goal Dialog */}
      <CreateStoreGoalDialog
        open={goalDialogOpen}
        onOpenChange={setGoalDialogOpen}
        stores={goalStoreOptions}
        selectedStoreId={selectedStoreForGoal}
        editGoalId={editGoalId}
        editGoalAmount={editGoalAmount}
        editGoalType={editGoalType}
        editGoalPeriod={editGoalPeriod}
      />
    </div>
  )
}

export default ManagersDashboard
