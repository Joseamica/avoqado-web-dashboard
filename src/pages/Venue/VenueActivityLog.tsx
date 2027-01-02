import { AvisoDeCarga, BotonReintentar } from '@/components/AvisoDeCarga'
import { FeatureGate } from '@/components/billing/FeatureGate'
import { DateFilterContent, FilterPill, FilterPillBar, SingleSelectFilterContent, type DateFilter } from '@/components/filters'
import { LeyendaDelCorte } from '@/components/LeyendaDelCorte'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useToast } from '@/hooks/use-toast'
import { useDebounce } from '@/hooks/useDebounce'
import { falloDeCarga } from '@/lib/falloDeCarga'
import { cn } from '@/lib/utils'
import { teamService } from '@/services/team.service'
import {
  DemasiadosMovimientos,
  getTodaLaBitacora,
  getVenueActivityLog,
  getVenueActivityLogActions,
  TOPE_DE_LA_DESCARGA,
  type VenueActivityLogEntry,
  type VenueActivityLogFilters,
  type VenueActivityLogResponse,
} from '@/services/venueActivity.service'
import { useVenueDateTime } from '@/utils/datetime'
import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, ChevronDown, ChevronLeft, ChevronRight, Download, Loader2, ScrollText, Search } from 'lucide-react'
import { DateTime } from 'luxon'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { iconFor, TONE_STYLES } from './activity-log/actionDisplay'
import { renglonesDelExcel } from './activity-log/bitacoraExcel'
import {
  accionesQueSeLlaman,
  actionLabel,
  actionTone,
  dateFilterToRange,
  detalleDelMovimiento,
  formatEntityId,
  groupByDay,
  quienLoHizo,
  tituloDe,
} from './activity-log/formatActivity'

// ── Pantalla ──────────────────────────────────────────────────────────────────

const PAGE_SIZE = 25

/** Una fecha que no existe se ignora, como si no viniera. */
const diaDeLaUrl = (valor: string | null) => (/^\d{4}-\d{2}-\d{2}$/.test(valor ?? '') && DateTime.fromISO(valor!).isValid ? valor : null)

function VenueActivityLog() {
  const { t, i18n } = useTranslation('organization')
  const { venueId, venue } = useCurrentVenue()
  const { venueTimezone, formatCalendarDate, formatDateTime } = useVenueDateTime()
  const { toast } = useToast()

  const [searchTerm, setSearchTerm] = useState('')
  const [actionFilter, setActionFilter] = useState<string | null>(null)
  const [dateFilter, setDateFilter] = useState<DateFilter | null>(null)
  const [page, setPage] = useState(1)
  // La persona y el día de negocio los trae puestos el aviso del panel (hz:fefe1a4f:D11). Van en la dirección: «atrás» y recargar los
  // conservan.
  const [searchParams, setSearchParams] = useSearchParams()
  const staffFilter = searchParams.get('persona')
  const dia = diaDeLaUrl(searchParams.get('dia'))
  const filtrarPorUrl = (cambio: { persona?: string | null; dia?: null }) => {
    setPage(1)
    setSearchParams(
      previos => {
        const params = new URLSearchParams(previos)
        for (const [llave, valor] of Object.entries(cambio)) {
          if (valor) params.set(llave, valor)
          else params.delete(llave)
        }
        return params
      },
      { replace: true },
    )
  }

  const debouncedSearch = useDebounce(searchTerm, 300)

  const dateRange = useMemo(() => dateFilterToRange(dateFilter), [dateFilter])

  const accionesQuery = useQuery<string[]>({
    queryKey: ['venue-activity-log-actions', venueId],
    queryFn: () => getVenueActivityLogActions(venueId!),
    enabled: !!venueId,
  })
  const { data: availableActions } = accionesQuery

  const filters: VenueActivityLogFilters = useMemo(
    () => ({
      page,
      pageSize: PAGE_SIZE,
      ...(actionFilter && { action: actionFilter }),
      ...(staffFilter && { staffId: staffFilter }),
      ...(dia ? { businessDay: dia } : dateRange),
      ...(debouncedSearch && { search: debouncedSearch, searchActions: accionesQueSeLlaman(debouncedSearch, availableActions, t) }),
    }),
    [page, actionFilter, staffFilter, dia, dateRange, debouncedSearch, availableActions, t],
  )

  const bitacora = useQuery<VenueActivityLogResponse>({
    queryKey: ['venue-activity-log', venueId, filters],
    queryFn: () => getVenueActivityLog(venueId!, filters),
    enabled: !!venueId,
    placeholderData: previous => previous,
  })
  const { data, isFetching } = bitacora

  const equipoQuery = useQuery({
    queryKey: ['venue-activity-log-staff', venueId],
    queryFn: () => teamService.getTeamMembers(venueId!, 1, 100),
    enabled: !!venueId,
  })
  const { data: teamData } = equipoQuery

  const staffOptions = useMemo(
    () =>
      (teamData?.data ?? []).map(m => ({
        value: m.staffId,
        label: `${m.firstName} ${m.lastName}`.trim(),
      })),
    [teamData?.data],
  )

  const actionOptions = useMemo(
    () =>
      (availableActions ?? [])
        .map(action => ({ value: action, label: actionLabel(action, t) }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [availableActions, t],
  )

  const logs = useMemo(() => data?.logs ?? [], [data?.logs])
  const pagination = data?.pagination

  // El equipo llega de 100 en 100: si no está ahí, su nombre sale de lo que hizo. El filtro puesto siempre se ve.
  const puedeLlegar = equipoQuery.isPending || bitacora.isPending || bitacora.isPlaceholderData
  const autor = logs.find(l => l.staff?.id === staffFilter)?.staff
  const nombreDeLaPersona =
    staffFilter &&
    (staffOptions.find(s => s.value === staffFilter)?.label ||
      (autor && `${autor.firstName} ${autor.lastName}`.trim()) ||
      (puedeLlegar ? '…' : t('activityLog.filters.someone')))

  // El día se corta en la zona del NEGOCIO, nunca en la del navegador.
  const dayKeyOf = useMemo(() => {
    const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: venueTimezone, year: 'numeric', month: '2-digit', day: '2-digit' })
    return (iso: string) => {
      const d = new Date(iso)
      return Number.isNaN(d.getTime()) ? iso : fmt.format(d)
    }
  }, [venueTimezone])

  const groups = useMemo(() => groupByDay(logs, dayKeyOf), [logs, dayKeyOf])

  const activeFilterCount =
    (debouncedSearch ? 1 : 0) + (actionFilter ? 1 : 0) + (staffFilter ? 1 : 0) + (dateFilter || dia ? 1 : 0)

  const resetPage = <T,>(setter: (v: T) => void) => (value: T) => {
    setter(value)
    setPage(1)
  }

  const cambiarFecha = (fecha: DateFilter | null) => {
    setDateFilter(fecha)
    filtrarPorUrl({ dia: null })
  }

  const clearAll = () => {
    setSearchTerm('')
    setActionFilter(null)
    setDateFilter(null)
    filtrarPorUrl({ persona: null, dia: null })
  }

  const numero = (n: number) => n.toLocaleString(i18n.language === 'es' ? 'es-MX' : i18n.language)
  const [avance, setAvance] = useState<{ leidos: number; total: number } | null>(null)
  const exportar = async () => {
    setAvance({ leidos: 0, total: pagination?.total ?? 0 })
    try {
      const todo = await getTodaLaBitacora(venueId!, filters, (leidos, total) => setAvance({ leidos, total }))
      const { exportToExcel, generateFilename } = await import('@/utils/export') // pesa: sólo se baja al exportar
      const titulo = t('activityLog.title')
      await exportToExcel(
        renglonesDelExcel(todo.logs, todo.personas, t, venueTimezone, formatDateTime, formatCalendarDate),
        generateFilename(titulo, venue?.name),
        titulo,
      )
    } catch (error) {
      toast(
        error instanceof DemasiadosMovimientos
          ? {
              title: t('activityLog.export.tooMany'),
              description: t('activityLog.export.tooManyHint', { total: numero(error.total), max: numero(TOPE_DE_LA_DESCARGA) }),
              variant: 'destructive',
            }
          : { title: t('activityLog.export.error'), variant: 'destructive' },
      )
    } finally {
      setAvance(null)
    }
  }

  return (
    <FeatureGate feature="VENUE_AUDIT_LOG">
      <TooltipProvider delayDuration={200}>
        <div className="space-y-5">
          {/* Encabezado */}
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-foreground">{t('activityLog.title')}</h1>
              <p className="mt-1 text-sm text-muted-foreground">{t('activityLog.subtitleVenue')}</p>
            </div>
            {/* Apagado mientras la lista se pone al día: baja lo que se está viendo, no lo del filtro anterior. */}
            <Button
              variant="outline"
              onClick={exportar}
              disabled={!!avance || !pagination?.total || isFetching || bitacora.isError || searchTerm !== debouncedSearch}
            >
              {avance ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
              {avance ? t('activityLog.export.progress', { leidos: numero(avance.leidos), total: numero(avance.total) }) : t('activityLog.export.button')}
            </Button>
          </div>

          {/* Barra de filtros — mismo orden en que se leen las columnas */}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-3">
            <div className="relative flex-shrink-0">
              <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder={t('activityLog.searchPlaceholder')}
                value={searchTerm}
                onChange={e => {
                  setSearchTerm(e.target.value)
                  setPage(1)
                }}
                className="h-7 w-[220px] rounded-full pl-8 text-xs"
              />
            </div>

            <FilterPillBar
              onReset={activeFilterCount > 0 ? clearAll : undefined}
              resetLabel={t('activityLog.filters.clear')}
            >
            <FilterPill
              label={t('activityLog.filters.action')}
              activeLabel={actionFilter ? actionLabel(actionFilter, t) : null}
              onClear={() => resetPage(setActionFilter)(null)}
            >
              <SingleSelectFilterContent
                title={t('activityLog.filters.action')}
                options={actionOptions}
                fuente={accionesQuery}
                selectedValue={actionFilter}
                onSelect={resetPage(setActionFilter)}
                searchable
                searchPlaceholder={t('activityLog.filters.searchActions')}
              />
            </FilterPill>

            <FilterPill
              label={t('activityLog.filters.staff')}
              activeLabel={nombreDeLaPersona}
              onClear={() => filtrarPorUrl({ persona: null })}
            >
              <SingleSelectFilterContent
                title={t('activityLog.filters.staff')}
                options={staffOptions}
                fuente={equipoQuery}
                selectedValue={staffFilter}
                onSelect={persona => filtrarPorUrl({ persona })}
                searchable
              />
            </FilterPill>

            <FilterPill
              label={t('activityLog.filters.date')}
              activeLabel={dia && formatCalendarDate(dia)}
              isActive={!!dateFilter}
              onClear={() => cambiarFecha(null)}
            >
              <DateFilterContent
                title={t('activityLog.filters.date')}
                value={dateFilter}
                onApply={cambiarFecha}
                timezone={venueTimezone}
              />
            </FilterPill>
            </FilterPillBar>
            {dia && <LeyendaDelCorte />}
          </div>

          {/* Contenido */}
          {data !== undefined && <AvisoDeCarga query={bitacora} hayDatos />}
          {data === undefined && !falloDeCarga(bitacora) ? (
            <ActivitySkeleton />
          ) : data === undefined ? (
            <EmptyState icon={AlertTriangle} title={t('activityLog.error.title')} action={<BotonReintentar query={bitacora} />} />
          ) : logs.length === 0 ? (
            <EmptyState
              icon={ScrollText}
              title={activeFilterCount > 0 ? t('activityLog.noResults') : t('activityLog.empty')}
              action={
                activeFilterCount > 0 ? (
                  <Button variant="outline" size="sm" onClick={clearAll}>
                    {t('activityLog.filters.clear')}
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <div className={cn('overflow-hidden rounded-xl border border-input', isFetching && 'opacity-60 transition-opacity')}>
              {groups.map(group => (
                <section key={group.day}>
                  <DayHeading day={group.day} timezone={venueTimezone} />
                  <ul className="divide-y divide-border/60">
                    {group.logs.map(log => (
                      <ActivityRow key={log.id} log={log} personas={data?.personas} />
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          )}

          {/* Paginación */}
          {pagination && pagination.totalPages > 1 && (
            <div className="flex items-center justify-between">
              <p className="text-xs text-muted-foreground">
                {t('activityLog.pagination.showing', {
                  from: (page - 1) * PAGE_SIZE + 1,
                  to: Math.min(page * PAGE_SIZE, pagination.total),
                  total: pagination.total,
                })}
              </p>
              <div className="flex gap-1">
                <Button
                  variant="outline"
                  size="icon"
                  aria-label={t('activityLog.pagination.previous')}
                  className="h-8 w-8"
                  onClick={() => setPage(p => Math.max(1, p - 1))}
                  disabled={page === 1 || isFetching}
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <Button
                  variant="outline"
                  size="icon"
                  aria-label={t('activityLog.pagination.next')}
                  className="h-8 w-8"
                  onClick={() => setPage(p => Math.min(pagination.totalPages, p + 1))}
                  disabled={page === pagination.totalPages || isFetching}
                >
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          )}
        </div>
      </TooltipProvider>
    </FeatureGate>
  )
}

// ── Piezas ────────────────────────────────────────────────────────────────────

function DayHeading({ day, timezone }: { day: string; timezone: string }) {
  const { t } = useTranslation('organization')
  // 🔴 `formatCalendarDate` y NO `formatDate`: `day` es una fecha CIVIL
  // ("2026-08-27"), y formatDate la lee como medianoche UTC — en México pinta
  // el 26. Es la trampa que ya costó un defecto en el reporte de asistencia.
  const { formatCalendarDate } = useVenueDateTime()

  // "Hoy" y "Ayer" también se calculan en la zona del negocio: a las 11 p.m. de
  // México, el navegador de alguien en Madrid ya está en el día siguiente.
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' })
  const today = fmt.format(new Date())
  const yesterday = fmt.format(new Date(Date.now() - 86_400_000))

  const label = day === today ? t('activityLog.today') : day === yesterday ? t('activityLog.yesterday') : formatCalendarDate(day)

  return (
    <div className="sticky top-0 z-10 border-b border-input bg-muted/70 px-4 py-2 backdrop-blur-sm">
      <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</span>
    </div>
  )
}

function ActivityRow({ log, personas }: { log: VenueActivityLogEntry; personas?: Record<string, string> }) {
  const { t } = useTranslation('organization')
  const { formatCalendarDate, formatDateTime, formatTime, venueTimezone } = useVenueDateTime()
  const [expanded, setExpanded] = useState(false)

  const tone = actionTone(log.action)
  const Icon = iconFor(log.action)
  const styles = TONE_STYLES[tone]
  const entityId = formatEntityId(log.entityId, personas)
  const entityLabel = log.entity ? t(`activityLog.entities.${log.entity}`, { defaultValue: log.entity }) : null

  const titulo = tituloDe(log, t)
  const who = quienLoHizo(log, t)

  const detailRows = useMemo(
    () => detalleDelMovimiento(log, t, personas, formatDateTime, formatCalendarDate),
    // Los dos nacen nuevos en cada pintado (se arregla en hz:c222f6db:D5) y sólo cambian con la zona y el idioma, que `t` ya trae.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [log.action, log.data, log.entity, personas, t, venueTimezone],
  )
  const hasDetails = detailRows.length > 0

  return (
    <li className="bg-card">
      <button
        type="button"
        onClick={() => hasDetails && setExpanded(v => !v)}
        aria-expanded={hasDetails ? expanded : undefined}
        disabled={!hasDetails}
        className={cn(
          'flex w-full items-center gap-3 px-4 py-3 text-left transition-colors',
          hasDetails ? 'cursor-pointer hover:bg-muted/50' : 'cursor-default',
        )}
      >
        <Icon className={cn('h-4 w-4 flex-shrink-0', styles.icon)} aria-hidden />

        {/* Qué pasó */}
        <div className="min-w-0 flex-1">
          {/* Un importe cortado («$30…») es otra cifra: el título que lo lleva ocupa los renglones que necesite. */}
          <p className={cn('break-words text-sm font-medium text-foreground', titulo === actionLabel(log.action, t) && 'sm:truncate')}>{titulo}</p>
          <p className="mt-0.5 truncate text-xs text-muted-foreground">
            {/* En móvil la columna «Quién» no cabe: el nombre viaja aquí para
                que la fila nunca se quede sin decir quién lo hizo. */}
            <span className="sm:hidden">
              {who ?? t('activityLog.system')}
              {(entityLabel || entityId) && ' · '}
            </span>
            {entityLabel}
            {entityLabel && entityId && ' · '}
              {entityId &&
                (entityId.truncated ? (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span className="cursor-help font-mono">{entityId.text}</span>
                    </TooltipTrigger>
                    <TooltipContent>
                      <p className="font-mono text-xs">{log.entityId}</p>
                    </TooltipContent>
                  </Tooltip>
                ) : (
                  <span className={entityId.isName ? undefined : 'font-mono'}>{entityId.text}</span>
                ))}
          </p>
        </div>

        {/* Quién */}
        <div className="hidden w-40 flex-shrink-0 sm:block">
          {who ? (
            <span className="block truncate text-sm text-foreground">{who}</span>
          ) : (
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="cursor-help text-sm italic text-muted-foreground">{t('activityLog.system')}</span>
              </TooltipTrigger>
              <TooltipContent>
                <p className="text-xs">{t('activityLog.systemHint')}</p>
              </TooltipContent>
            </Tooltip>
          )}
        </div>

        {/* Cuándo */}
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="w-16 flex-shrink-0 cursor-help text-right text-xs tabular-nums text-muted-foreground">
              {formatTime(log.createdAt)}
            </span>
          </TooltipTrigger>
          <TooltipContent>
            <p className="text-xs">{formatDateTime(log.createdAt)}</p>
          </TooltipContent>
        </Tooltip>

        {/* Afordancia de expandir — sólo cuando hay algo que abrir */}
        <ChevronDown
          className={cn(
            'h-4 w-4 flex-shrink-0 text-muted-foreground transition-transform',
            !hasDetails && 'invisible',
            expanded && 'rotate-180',
          )}
          aria-hidden
        />
      </button>

      {expanded && hasDetails && (
        <dl className="grid grid-cols-1 gap-x-6 gap-y-2 border-t border-border/60 bg-muted/40 px-4 py-3 sm:grid-cols-2">
          {detailRows.map(row => (
            <div key={row.key} className="flex gap-2 text-xs">
              <dt className="min-w-0 flex-shrink-0 font-medium text-muted-foreground">{row.label}</dt>
              <dd className="min-w-0 flex-1 break-words text-foreground">{row.value}</dd>
            </div>
          ))}
        </dl>
      )}
    </li>
  )
}

function EmptyState({ icon: Icon, title, action }: { icon: React.ElementType; title: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-input bg-card py-16 text-muted-foreground">
      <Icon className="mb-4 h-10 w-10 opacity-40" aria-hidden />
      <p className="text-sm font-medium">{title}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}

function ActivitySkeleton() {
  return (
    <div className="overflow-hidden rounded-xl border border-input">
      <div className="border-b border-input bg-muted/70 px-4 py-2">
        <Skeleton className="h-3 w-16" />
      </div>
      <div className="divide-y divide-border/60">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="flex items-center gap-3 px-4 py-3">
            <Skeleton className="h-4 w-4 rounded" />
            <div className="flex-1 space-y-1.5">
              <Skeleton className="h-3.5 w-48" />
              <Skeleton className="h-3 w-32" />
            </div>
            <Skeleton className="hidden h-3.5 w-32 sm:block" />
            <Skeleton className="h-3 w-12" />
          </div>
        ))}
      </div>
    </div>
  )
}

export default VenueActivityLog
