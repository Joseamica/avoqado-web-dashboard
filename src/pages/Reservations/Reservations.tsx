import { useQuery, useQueryClient } from '@tanstack/react-query'
import { type ColumnDef } from '@tanstack/react-table'
import { AlertTriangle, CalendarDays, Clock, Plus, Search, Users, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState, type MutableRefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate } from 'react-router-dom'

import DataTable from '@/components/data-table'
import { CheckboxFilterContent, FilterPill, FilterPillBar } from '@/components/filters'
import { PageTitleWithInfo } from '@/components/PageTitleWithInfo'
import { PermissionGate } from '@/components/PermissionGate'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { FullScreenModal } from '@/components/ui/full-screen-modal'
import { Input } from '@/components/ui/input'
import { FeatureGate } from '@/components/billing/FeatureGate'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useReservationsTour } from '@/hooks/useReservationsTour'
import { useDebounce } from '@/hooks/useDebounce'
import { nombreCompleto } from '@/lib/nombreCompleto'
import reservationService from '@/services/reservation.service'
import type { Reservation } from '@/types/reservation'
import { useVenueDateTime } from '@/utils/datetime'

import { CreateClassSessionDialog } from './components/CreateClassSessionDialog'
import { ReservationStatusBadge } from './components/ReservationStatusBadge'
import { BotonGuardarReserva, CreateReservationForm, useGuardandoReserva } from './CreateReservation'
import { useMesaDelGiro } from './mesa-del-giro'

type TabValue = 'all' | 'pending' | 'confirmed' | 'today' | 'noShow'

const TAB_TO_STATUS: Record<TabValue, string | undefined> = {
  all: undefined,
  pending: 'PENDING',
  confirmed: 'CONFIRMED',
  today: undefined,
  noShow: 'NO_SHOW',
}

// ⚠️ COHERENCIA con tours interactivos:
// Esta página tiene un tour driver.js (`useReservationsTour`) que enseña al
// usuario el módulo de reservaciones. Si modificas la UI/UX (botón crear,
// tabla de reservas del día, sub-items del sidebar como calendario o widget
// de reservas en línea), revisa `src/hooks/useReservationsTour.ts` y
// actualiza los selectores `data-tour="reservations-*"` y los textos de los
// steps en paralelo.
export default function Reservations() {
  const { t } = useTranslation('reservations')
  const { t: _tCommon } = useTranslation()
  const { venueId } = useCurrentVenue()
  const { formatDate, formatTime, formatDateISO } = useVenueDateTime()
  const location = useLocation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  // Tour driver.js — auto-arranca cuando `requestAtomicTour('reservations-onboarding')`
  // se dispara externamente. Ver `useReservationsTour.ts`.
  useReservationsTour()

  // FullScreenModal state for creating reservations (Cita)
  const [showCreateModal, setShowCreateModal] = useState(false)
  const createFormSubmitRef = useMemo<MutableRefObject<(() => void) | null>>(() => ({ current: null }), [])
  const guardandoCita = useGuardandoReserva()

  // CreateClassSessionDialog state (Clase)
  const [showClassModal, setShowClassModal] = useState(false)

  // Tab state from URL hash
  const validTabs: TabValue[] = ['all', 'pending', 'confirmed', 'today', 'noShow']
  const hashTab = location.hash.replace('#', '') as TabValue
  const [activeTab, setActiveTab] = useState<TabValue>(validTabs.includes(hashTab) ? hashTab : 'all')

  // Sync tab with URL hash
  useEffect(() => {
    const newHash = location.hash.replace('#', '') as TabValue
    if (validTabs.includes(newHash) && newHash !== activeTab) {
      setActiveTab(newHash)
    }
  }, [location.hash])

  const handleTabChange = useCallback(
    (value: string) => {
      const tab = value as TabValue
      setActiveTab(tab)
      navigate(`${location.pathname}#${tab}`, { replace: true })
      setPagination(prev => ({ ...prev, pageIndex: 0 }))
    },
    [navigate, location.pathname],
  )

  // Pagination
  const [pagination, setPagination] = useState({ pageIndex: 0, pageSize: 20 })

  // Expandable search
  const [searchTerm, setSearchTerm] = useState('')
  const debouncedSearchTerm = useDebounce(searchTerm, 300)
  const [isSearchOpen, setIsSearchOpen] = useState(false)

  // Filters
  const [channelFilter, setChannelFilter] = useState<string[]>([])
  const today = useMemo(() => formatDateISO(new Date()), [formatDateISO])

  // Reset pagination on filter change
  useEffect(() => {
    setPagination(prev => ({ ...prev, pageIndex: 0 }))
  }, [activeTab, debouncedSearchTerm, channelFilter])

  // Build query params
  const queryParams = useMemo(() => {
    const params: Record<string, any> = {
      page: pagination.pageIndex + 1,
      pageSize: pagination.pageSize,
    }

    const statusFromTab = TAB_TO_STATUS[activeTab]
    if (statusFromTab) params.status = statusFromTab
    if (activeTab === 'today') {
      params.dateFrom = today
      params.dateTo = today
    }
    // Pass the full channel array — previously only channelFilter[0] was sent, so selecting
    // multiple channels silently dropped all but the first.
    if (channelFilter.length > 0) params.channels = channelFilter
    if (debouncedSearchTerm) params.search = debouncedSearchTerm

    return params
  }, [pagination, activeTab, channelFilter, debouncedSearchTerm, today])

  // Fetch reservations
  const listQuery = useQuery({
    queryKey: ['reservations', venueId, queryParams],
    queryFn: () => reservationService.getReservations(venueId, queryParams),
    refetchOnWindowFocus: true,
  })
  const { data: reservationsData, isLoading } = listQuery

  // Fetch stats for today
  const { data: statsData } = useQuery({
    queryKey: ['reservation-stats', venueId, today],
    queryFn: () => reservationService.getStats(venueId, today, today),
  })

  const reservations = reservationsData?.data || []

  // Guest display name helper
  const getGuestName = useCallback((r: Reservation) => nombreCompleto(r.customer) || r.guestName || t('unnamedGuest'), [t])

  // Fuera de comida, la columna sale sólo si alguna reserva de la lista trae mesa.
  const mesa = useMesaDelGiro()
  const columnaDeMesa = mesa.seEnsena(reservations) ? mesa.palabra : null

  // Column definitions
  const columns: ColumnDef<Reservation>[] = useMemo(
    () => [
      {
        accessorKey: 'confirmationCode',
        header: t('columns.code'),
        cell: ({ row }) => <span className="font-mono text-sm font-medium">{row.original.confirmationCode}</span>,
      },
      {
        id: 'guest',
        header: t('columns.guest'),
        cell: ({ row }) => {
          const r = row.original
          const name = getGuestName(r)
          const phone = r.customer?.phone || r.guestPhone
          return (
            <div>
              <div className="font-medium">{name}</div>
              {phone && <div className="text-sm text-muted-foreground">{phone}</div>}
            </div>
          )
        },
      },
      {
        accessorKey: 'startsAt',
        header: t('columns.dateTime'),
        cell: ({ row }) => (
          <div className="whitespace-nowrap">
            <div className="font-medium">{formatDate(row.original.startsAt)}</div>
            <div className="text-sm text-muted-foreground">
              {formatTime(row.original.startsAt)} – {formatTime(row.original.endsAt)}
            </div>
          </div>
        ),
      },
      {
        id: 'services',
        header: t('columns.services', 'Servicios'),
        cell: ({ row }) => {
          // What the guest actually booked. Multi-service appointments list
          // EVERY service (the backend attaches them in booking order); legacy
          // single-service rows fall back to the lead `product`.
          const r = row.original
          const names = r.services?.length ? r.services.map(s => s.name) : r.product ? [r.product.name] : []
          if (names.length === 0) return <span className="text-muted-foreground">—</span>
          return (
            <div className="max-w-[260px] space-y-0.5">
              {names.map((name, i) => (
                <div key={i} className="text-sm leading-tight">
                  {name}
                </div>
              ))}
            </div>
          )
        },
      },
      {
        accessorKey: 'duration',
        header: t('columns.duration'),
        cell: ({ row }) => (
          <span className="text-muted-foreground">
            {row.original.duration} {t('minutes')}
          </span>
        ),
      },
      {
        accessorKey: 'partySize',
        header: t('columns.partySize'),
        cell: ({ row }) => (
          <div className="flex items-center gap-1">
            <Users className="h-3.5 w-3.5 text-muted-foreground" />
            <span>{row.original.partySize}</span>
          </div>
        ),
      },
      ...(columnaDeMesa
        ? [
            {
              id: 'table',
              header: columnaDeMesa,
              cell: ({ row }) =>
                row.original.table ? (
                  <Badge variant="outline">{row.original.table.number}</Badge>
                ) : (
                  <span className="text-muted-foreground">—</span>
                ),
            } satisfies ColumnDef<Reservation>,
          ]
        : []),
      {
        accessorKey: 'status',
        header: t('columns.status'),
        cell: ({ row }) => <ReservationStatusBadge status={row.original.status} />,
      },
      {
        accessorKey: 'channel',
        header: t('columns.channel'),
        cell: ({ row }) => <span className="text-sm text-muted-foreground">{t(`channel.${row.original.channel}`, { context: mesa.contexto })}</span>,
      },
    ],
    [t, formatDate, formatTime, getGuestName, columnaDeMesa, mesa.contexto],
  )

  // Channel filter options
  const channelOptions = useMemo(
    () => [
      { value: 'DASHBOARD', label: t('channel.DASHBOARD') },
      { value: 'WEB', label: t('channel.WEB') },
      { value: 'PHONE', label: t('channel.PHONE') },
      { value: 'WHATSAPP', label: t('channel.WHATSAPP') },
      { value: 'WALK_IN', label: t('channel.WALK_IN', { context: mesa.contexto }) },
      { value: 'THIRD_PARTY', label: t('channel.THIRD_PARTY') },
    ],
    [t, mesa.contexto],
  )

  return (
    <FeatureGate feature="RESERVATIONS">
    <div className="p-4 bg-background text-foreground">
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <PageTitleWithInfo title={t('title')} className="text-2xl font-bold" />
          <p className="text-muted-foreground">{t('subtitle')}</p>
        </div>
        <PermissionGate permission="reservations:create">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button data-tour="reservations-new-btn">
                <Plus className="h-4 w-4 mr-2" />
                {t('actions.create', { defaultValue: 'Crear' })}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              <DropdownMenuItem onClick={() => setShowCreateModal(true)}>
                <CalendarDays className="h-4 w-4 mr-2 text-muted-foreground" />
                {t('actions.newAppointment', { context: mesa.contexto })}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setShowClassModal(true)}>
                <Users className="h-4 w-4 mr-2 text-muted-foreground" />
                {t('actions.newClass', { defaultValue: 'Clase' })}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </PermissionGate>
      </div>

      {/* Stats cards */}
      {statsData && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
          <div className="rounded-xl border border-border bg-card p-4">
            <div className="flex items-center gap-2 text-muted-foreground text-sm mb-1">
              <CalendarDays className="h-4 w-4" />
              {t('stats.todayCount')}
            </div>
            <div className="text-2xl font-bold">{statsData.total}</div>
          </div>
          <div className="rounded-xl border border-border bg-card p-4">
            <div className="flex items-center gap-2 text-muted-foreground text-sm mb-1">
              <Clock className="h-4 w-4" />
              {t('stats.pending')}
            </div>
            <div className="text-2xl font-bold">{statsData.byStatus?.PENDING || 0}</div>
          </div>
          <div className="rounded-xl border border-border bg-card p-4">
            <div className="flex items-center gap-2 text-muted-foreground text-sm mb-1">
              <Users className="h-4 w-4" />
              {t('stats.checkedIn')}
            </div>
            <div className="text-2xl font-bold">{statsData.byStatus?.CHECKED_IN || 0}</div>
          </div>
          <div className="rounded-xl border border-border bg-card p-4">
            <div className="flex items-center gap-2 text-muted-foreground text-sm mb-1">
              <AlertTriangle className="h-4 w-4" />
              {t('stats.noShowRate')}
            </div>
            <div className="text-2xl font-bold">{statsData.noShowRate.toFixed(1)}%</div>
          </div>
        </div>
      )}

      {/* Underline tabs */}
      <div className="border-b border-border mb-4">
        <nav className="flex items-center gap-6">
          {validTabs.map(tab => (
            <button
              key={tab}
              onClick={() => handleTabChange(tab)}
              className={`relative pb-3 text-sm font-medium transition-colors ${
                activeTab === tab ? 'text-primary' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {t(`tabs.${tab}`)}
              {activeTab === tab && <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-primary rounded-full" />}
            </button>
          ))}
        </nav>
      </div>

      {/* Data Table */}
      <div data-tour="reservations-overview-table">
      <DataTable
        query={listQuery}
        data={reservations}
        columns={columns}
        isLoading={isLoading}
        pagination={pagination}
        setPagination={setPagination}
        tableId="reservations:list"
        rowCount={reservationsData?.meta?.total || 0}
        showColumnCustomizer={false}
        clickableRow={row => ({ to: row.id })}
        stickyFirstColumn={true}
        tableTabLeft={
          <>
            {/* Expandable search */}
            <div className="relative flex items-center">
              {isSearchOpen ? (
                <div className="flex items-center gap-1 animate-in fade-in slide-in-from-left-2 duration-200">
                  <div className="relative">
                    <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      value={searchTerm}
                      onChange={e => setSearchTerm(e.target.value)}
                      placeholder={t('searchPlaceholder')}
                      className="h-7 w-[180px] pl-8 pr-7 text-xs rounded-full"
                      autoFocus
                    />
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 rounded-full"
                    onClick={() => {
                      setIsSearchOpen(false)
                      setSearchTerm('')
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
                </Button>
              )}
              {searchTerm && !isSearchOpen && <span className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-primary" />}
            </div>

            <FilterPillBar
              onReset={() => {
                setChannelFilter([])
                setSearchTerm('')
                setIsSearchOpen(false)
              }}
            >
              <FilterPill
                label={t('filters.channel')}
                isActive={channelFilter.length > 0}
                activeValue={channelFilter.length > 0 ? `${channelFilter.length}` : null}
                onClear={() => setChannelFilter([])}
              >
                <CheckboxFilterContent
                  title={t('filters.channel')}
                  options={channelOptions}
                  selectedValues={channelFilter}
                  onApply={values => setChannelFilter(values.slice(0, 1))}
                />
              </FilterPill>
            </FilterPillBar>
          </>
        }
      />
      </div>

      {/* Create Reservation Modal */}
      <FullScreenModal
        open={showCreateModal}
        onClose={() => !guardandoCita && setShowCreateModal(false)}
        closeDisabled={guardandoCita}
        title={t('form.createTitle', { context: mesa.contexto })}
        actions={<BotonGuardarReserva submitRef={createFormSubmitRef} />}
      >
        <div className="max-w-4xl mx-auto p-6">
          <CreateReservationForm
            submitRef={createFormSubmitRef}
            onSuccess={() => {
              setShowCreateModal(false)
              queryClient.invalidateQueries({ queryKey: ['reservations', venueId] })
              queryClient.invalidateQueries({ queryKey: ['reservation-stats', venueId] })
            }}
          />
        </div>
      </FullScreenModal>

      {/* Create Class Session Dialog */}
      <CreateClassSessionDialog open={showClassModal} onOpenChange={setShowClassModal} />
    </div>
    </FeatureGate>
  )
}
