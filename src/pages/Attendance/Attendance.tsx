import { useQuery } from '@tanstack/react-query'
import { Clock, Coffee, PowerOff, UserCheck } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { falloDeCarga } from '@/lib/falloDeCarga'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { attendanceService, type TimeEntry } from '@/services/attendance.service'
import { useVenueDateTime } from '@/utils/datetime'
import { AgregarChecada, QuitarChecada } from './AgregarChecada'
import { rangeToDates, type RangeKey } from './attendanceRange'
import { Descansos } from './Descansos'
import { FotoDeEntrada } from './FotoDeEntrada'
import { PayrollReport } from './PayrollReport'
import { LoadError, PunctualityReport } from './PunctualityReport'
import { ShiftPlanner } from './ShiftPlanner'
import { CorregirSalidaOlvidada, SalidaOlvidadaBadge } from './SalidaOlvidada'
import { esHoraDelAparato, notaDeLaSalidaOlvidada } from './salidaOlvidadaNota'
import { useAccess } from '@/hooks/use-access'

/**
 * Asistencia: se lee, se corrigen una «Salida olvidada» y un descanso, y se agrega la jornada que la persona no marcó (hz:47a60776:D3).
 * No hay «Aprobar»/«Rechazar» a propósito: Square no aprueba
 * checadas (aprueba solicitudes de corrección que manda el empleado), y validar cada
 * checada es el flujo de PlayTelecom — su supervisor valida foto y GPS porque de eso
 * depende que les paguen. Para una estética o una tienda, ese trámite es ruido. La
 * ubicación no se muestra (sólo la llena la app de PT).
 *
 * La FOTO de entrada sí (15-nov, encargo b0c1a1): si el negocio prende «Foto de Entrada» en
 * Ajustes, el POS y la terminal piden una selfie al marcar entrada, y sin verla aquí ese
 * interruptor no servía de nada. Sólo se ve; no hay aprobar/rechazar.
 */
const hoyEn = (timeZone: string) => new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date())

export default function Attendance() {
  const { t } = useTranslation('attendance')
  const { venue, venueId, fullBasePath } = useCurrentVenue()
  // Apagado se VE y se EXPLICA — nunca desaparecer en silencio (regla del workspace; Codex hallazgo 1).
  const attendanceOff = venue?.settings?.attendanceEnabled === false
  const { formatTime, formatDate, venueTimezone } = useVenueDateTime()

  const [range, setRange] = useState<RangeKey>('today')
  // 'log' = quién checó y cuándo · 'punctuality' = contra el cuadrante (retardos, faltas)
  const [view, setView] = useState<'log' | 'punctuality' | 'payroll' | 'shifts'>('log')
  const { can } = useAccess()
  // Turnos rotativos (fase 1 "como Sesame"): interruptor por venue, apagado de fábrica.
  const rotatingShifts = venue?.settings?.rotatingShiftsEnabled === true
  // «Foto de Entrada (Anti-fraude)» prendida: una checada sin foto se marca, para que el dueño lo vea.
  const fotoPedida = venue?.settings?.requireClockInPhoto === true

  // "Hoy" en la zona del negocio, no en la del navegador de quien mira.
  const [todayIso, setTodayIso] = useState(() => hoyEn(venueTimezone))
  // Una pestaña abierta desde ayer pasa sola al día nuevo: si no, lo que se agrega hoy no sale en «Hoy». Nunca con una ventana
  // abierta: al cambiar la lista se borraba lo que se estaba escribiendo en ella (aquí todo se escribe en una ventana).
  useEffect(() => {
    const alDia = () => {
      if (!document.querySelector('[role="dialog"], [role="alertdialog"]')) setTodayIso(hoyEn(venueTimezone))
    }
    alDia()
    const reloj = setInterval(alDia, 60_000)
    return () => clearInterval(reloj)
  }, [venueTimezone])
  const { startDate, endDate } = useMemo(() => rangeToDates(range, todayIso), [range, todayIso])

  const activeQuery = useQuery({
    queryKey: ['attendance', 'active', venueId],
    queryFn: () => attendanceService.getActiveStaff(venueId!),
    enabled: !!venueId,
    refetchInterval: 60_000,
  })
  const { data: activeStaff = [], refetch: refetchActive } = activeQuery
  // Sin leer no hay «nadie en turno»: sin internet la consulta se pausa sin marcar error.
  const loadingActive = activeQuery.data === undefined && !falloDeCarga(activeQuery)
  const errorActive = activeQuery.data === undefined && falloDeCarga(activeQuery)

  // Páginas de 200 también aquí: una «Agregada a mano» detrás de 200 checadas no se podía quitar (hz:47a60776:D3).
  const [paginaDelRango, setPaginaDelRango] = useState(0)
  const entriesQuery = useQuery({
    queryKey: ['attendance', 'entries', venueId, startDate, endDate, paginaDelRango],
    queryFn: () => attendanceService.getTimeEntries(venueId!, { startDate, endDate, limit: 200, offset: paginaDelRango * 200 }),
    enabled: !!venueId,
  })
  // «Por revisar» (D3): todas las «Salida olvidada · revisar», de cualquier fecha. El total se ve siempre; la lista sólo al
  // pedirla. Sin esto, una de hace más de 30 días o detrás de 200 checadas no se podía corregir (Codex r1 #10).
  const [soloPorRevisar, setSoloPorRevisar] = useState(false)
  // Páginas de 200 (Codex r2 #10): con más de 200 marcadas, «Siguientes» llega a las más viejas sin corregir otras antes.
  const [paginaPorRevisar, setPaginaPorRevisar] = useState(0)
  const porRevisarQuery = useQuery({
    queryKey: ['attendance', 'por-revisar', venueId, paginaPorRevisar],
    queryFn: () => attendanceService.getTimeEntries(venueId!, { salidaOlvidada: true, limit: 200, offset: paginaPorRevisar * 200 }),
    enabled: !!venueId,
    staleTime: 30_000,
  })
  const porRevisar = porRevisarQuery.data?.entries.filter(e => e.salidaOlvidada) ?? []
  const totalPorRevisar = porRevisar.length === 0 && paginaPorRevisar === 0 ? 0 : (porRevisarQuery.data?.total ?? porRevisar.length)
  const { data: pageDelRango, refetch: refetchEntries } = entriesQuery
  const viendoPorRevisar = soloPorRevisar && totalPorRevisar > 0
  const page = viendoPorRevisar ? porRevisarQuery.data : pageDelRango
  const [pagina, setPagina] = viendoPorRevisar ? [paginaPorRevisar, setPaginaPorRevisar] : [paginaDelRango, setPaginaDelRango]
  const paginas = Math.ceil((viendoPorRevisar ? totalPorRevisar : (pageDelRango?.total ?? 0)) / 200)
  // Se quitó la última de la última página: se regresa a la que sí tiene.
  if (!viendoPorRevisar && pageDelRango && paginaDelRango > 0 && paginaDelRango >= paginas) setPaginaDelRango(Math.max(0, paginas - 1))
  const loadingEntries = page === undefined && !falloDeCarga(entriesQuery)
  const errorEntries = page === undefined && falloDeCarga(entriesQuery)
  const entries = useMemo(() => page?.entries ?? [], [page])
  // Se piden 200; si hay más, se dice — una lista recortada en silencio miente.
  const truncated = (page?.total ?? 0) > entries.length

  const staffName = (entry: TimeEntry) => (entry.staff ? `${entry.staff.firstName} ${entry.staff.lastName}`.trim() : t('unknownStaff'))

  function hoursLabel(entry: TimeEntry): string {
    if (entry.totalHours == null) return '—'
    const n = Number(entry.totalHours)
    if (Number.isNaN(n)) return '—'
    const h = Math.floor(n)
    const m = Math.round((n - h) * 60)
    return t('hoursMinutes', { hours: h, minutes: m })
  }

  return (
    <div className="p-4 md:p-6 space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">{t('title')}</h1>
        <p className="text-sm text-muted-foreground">{t('subtitle')}</p>
      </header>

      {attendanceOff && (
        <Card className="border-amber-500/40" role="status">
          <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <PowerOff className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <div className="space-y-0.5">
                <p className="text-sm font-medium">{t('disabled.title')}</p>
                <p className="text-sm text-muted-foreground">{t('disabled.description')}</p>
              </div>
            </div>
            <Link to={`${fullBasePath}/team#asistencia`} className="text-sm font-medium underline underline-offset-4 shrink-0">
              {t('disabled.cta')}
            </Link>
          </CardContent>
        </Card>
      )}

      {/* ── Quién está dentro ahora ───────────────────────── */}
      <Card className="border-input">
        <CardContent className="p-5 space-y-4">
          <div className="flex items-center gap-2">
            <UserCheck className="h-4 w-4 text-muted-foreground" />
            <h2 className="text-sm font-medium">{t('onShift.title')}</h2>
            {activeQuery.data !== undefined && (
              <Badge variant="secondary" className="rounded-full">
                {activeStaff.length}
              </Badge>
            )}
          </div>

          {activeQuery.data !== undefined && <AvisoDeCarga query={activeQuery} hayDatos />}
          {loadingActive ? (
            <p className="text-sm text-muted-foreground">{t('loading')}</p>
          ) : errorActive ? (
            <LoadError t={t} onRetry={() => refetchActive()} />
          ) : activeStaff.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('onShift.empty')}</p>
          ) : (
            <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {activeStaff.map(entry => (
                <li key={entry.id} className="flex items-center justify-between gap-3 rounded-lg border border-input p-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{staffName(entry)}</p>
                    <p className="text-xs text-muted-foreground">{t('onShift.since', { time: formatTime(entry.clockInTime) })}</p>
                  </div>
                  {entry.status === 'ON_BREAK' ? (
                    <Badge variant="outline" className="shrink-0 rounded-full gap-1">
                      <Coffee className="h-3 w-3" />
                      {t('status.onBreak')}
                    </Badge>
                  ) : (
                    <Badge variant="secondary" className="shrink-0 rounded-full gap-1">
                      <Clock className="h-3 w-3" />
                      {t('status.clockedIn')}
                    </Badge>
                  )}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {/* ── Historial ─────────────────────────────────────── */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs value={view} onValueChange={v => setView(v as 'log' | 'punctuality' | 'payroll' | 'shifts')}>
          <TabsList className="rounded-full bg-muted/60 px-1 py-1 border border-border">
            <TabsTrigger value="log" className="rounded-full data-[state=active]:bg-foreground data-[state=active]:text-background">
              {t('views.log')}
            </TabsTrigger>
            <TabsTrigger value="punctuality" className="rounded-full data-[state=active]:bg-foreground data-[state=active]:text-background">
              {t('views.punctuality')}
            </TabsTrigger>
            <TabsTrigger value="payroll" className="rounded-full data-[state=active]:bg-foreground data-[state=active]:text-background">
              {t('views.payroll')}
            </TabsTrigger>
            <TabsTrigger value="shifts" className="rounded-full data-[state=active]:bg-foreground data-[state=active]:text-background">
              {t('views.shifts')}
            </TabsTrigger>
          </TabsList>
        </Tabs>

        <Tabs
          value={range}
          onValueChange={v => {
            setRange(v as RangeKey)
            setPaginaDelRango(0)
          }}
        >
          <TabsList className="rounded-full bg-muted/60 px-1 py-1 border border-border">
            {(['today', 'week', 'month'] as RangeKey[]).map(key => (
              <TabsTrigger
                key={key}
                value={key}
                className="rounded-full data-[state=active]:bg-foreground data-[state=active]:text-background"
              >
                {t(`ranges.${key}`)}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>

        <div className="flex items-center gap-2">
          {view === 'log' && can('attendance:manage') && <AgregarChecada venueId={venueId!} venueTimezone={venueTimezone} />}
          {totalPorRevisar > 0 && view === 'log' && (
            <button
              type="button"
              data-tour="attendance-forgotten-filter"
              aria-pressed={soloPorRevisar}
              onClick={() => setSoloPorRevisar(v => !v)}
              className={`cursor-pointer rounded-full border px-3 py-1 text-xs font-medium ${
                soloPorRevisar
                  ? 'border-foreground bg-foreground text-background'
                  : 'border-amber-500/50 text-amber-700 dark:text-amber-400'
              }`}
            >
              {t('forgotten.filter', { count: totalPorRevisar })}
            </button>
          )}
          {truncated && (
            <Badge variant="outline" className="rounded-full">
              {t('truncated', { shown: entries.length, total: page?.total ?? 0 })}
            </Badge>
          )}
        </div>
      </div>

      {view === 'shifts' ? (
        <ShiftPlanner
          venueId={venueId!}
          todayIso={todayIso}
          enabled={rotatingShifts}
          canManage={can('attendance:manage')}
          settingsPath={`${fullBasePath}/team#asistencia`}
        />
      ) : view === 'payroll' ? (
        <PayrollReport venueId={venueId!} startDate={startDate} endDate={endDate} />
      ) : view === 'punctuality' ? (
        <PunctualityReport venueId={venueId!} startDate={startDate} endDate={endDate} puedeAgregar={can('attendance:manage')} />
      ) : loadingEntries ? (
        <p className="text-sm text-muted-foreground">{t('loading')}</p>
      ) : errorEntries ? (
        <LoadError t={t} onRetry={() => refetchEntries()} />
      ) : entries.length === 0 ? (
        <>
          <AvisoDeCarga query={entriesQuery} hayDatos />
          <Card className="border-input">
            <CardContent className="p-8 text-center space-y-1">
              <p className="text-sm font-medium">{t('empty.title')}</p>
              <p className="text-sm text-muted-foreground">{t('empty.description')}</p>
            </CardContent>
          </Card>
        </>
      ) : (
        <div className="space-y-3">
          <AvisoDeCarga query={entriesQuery} hayDatos />
          {entries.map(entry => (
            <Card key={entry.id} className="border-input">
              <CardContent className="flex flex-col gap-4 p-4 md:flex-row md:items-center md:justify-between">
                <div className="flex min-w-0 items-start gap-3">
                  <FotoDeEntrada
                    url={entry.checkInPhotoViewUrl}
                    pedida={fotoPedida && !entry.agregadaAMano}
                    nombre={staffName(entry)}
                    hora={formatTime(entry.clockInTime)}
                    // Varias fotos vencidas comparten UNA recarga: sin `cancelRefetch: false`, cada una cancelaba la
                    // anterior y pedía otra vez las 200 checadas (Codex r4 #2).
                    onVencida={() => refetchEntries({ cancelRefetch: false })}
                  />

                  <div className="min-w-0 space-y-1">
                    <p className="truncate font-medium">{staffName(entry)}</p>
                    <p className="text-sm text-muted-foreground">
                      {formatDate(entry.clockInTime)} · {formatTime(entry.clockInTime)}
                      {' → '}
                      {entry.clockOutTime ? formatTime(entry.clockOutTime) : t('stillIn')}
                    </p>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <span>{t('worked', { value: hoursLabel(entry) })}</span>
                      {!!entry.breakMinutes && <span>· {t('breakMinutes', { count: entry.breakMinutes })}</span>}
                      {entry.autoClockOut && !entry.salidaOlvidada && <span>· {t('autoClosed')}</span>}
                      {esHoraDelAparato(entry) && <span>· {t('deviceTime')}</span>}
                      {fotoPedida && !entry.checkInPhotoViewUrl && !entry.agregadaAMano && <span>· {t('photo.missing')}</span>}
                    </div>
                    <Descansos
                      entry={entry}
                      venueId={venueId!}
                      venueTimezone={venueTimezone}
                      staffName={staffName(entry)}
                      // Con la salida sin revisar, primero la salida: su descanso depende de ella.
                      puedeCorregir={can('attendance:manage') && !entry.salidaOlvidada}
                    />
                    {entry.salidaOlvidada && (
                      <div className="space-y-1 pt-1">
                        <SalidaOlvidadaBadge />
                        <p className="text-xs text-muted-foreground">
                          {Number(entry.totalHours ?? 0) === 0 ? t('forgotten.zeroHours') : t('forgotten.scheduleEnd')}
                        </p>
                      </div>
                    )}
                    {/* Rechazada en la bitácora de la organización: no cuenta, y puede ser igual a la que sí. */}
                    {entry.validationStatus === 'REJECTED' && (
                      <Badge variant="outline" className="rounded-full">
                        {t('validation.rejected')}
                      </Badge>
                    )}
                    {/* Quién la agregó, cuándo y por qué: la persona no la marcó en ningún aparato. */}
                    {entry.agregadaAMano && <p className="text-xs text-muted-foreground">{entry.notes ?? t('add.badge')}</p>}
                    {/* La salida real que llegó tarde se ve aunque ya se haya corregido (Codex r2 #4). */}
                    {notaDeLaSalidaOlvidada(entry) && <p className="text-xs text-muted-foreground">{notaDeLaSalidaOlvidada(entry)}</p>}
                  </div>
                </div>
                {entry.salidaOlvidada && can('attendance:manage') && (
                  <CorregirSalidaOlvidada entry={entry} venueId={venueId!} venueTimezone={venueTimezone} staffName={staffName(entry)} />
                )}
                {entry.agregadaAMano && can('attendance:manage') && (
                  <QuitarChecada
                    entry={entry}
                    venueId={venueId!}
                    staffName={staffName(entry)}
                    cuando={`${formatDate(entry.clockInTime)} · ${formatTime(entry.clockInTime)} → ${formatTime(entry.clockOutTime!)}`}
                  />
                )}
              </CardContent>
            </Card>
          ))}
          {paginas > 1 && (
            <div className="flex items-center justify-center gap-3 text-sm">
              <button
                type="button"
                className="cursor-pointer rounded-full border border-input px-3 py-1 disabled:opacity-50"
                disabled={pagina === 0}
                onClick={() => setPagina(p => Math.max(0, p - 1))}
              >
                {t('forgotten.prev')}
              </button>
              <span className="text-muted-foreground">{t('forgotten.page', { page: pagina + 1, pages: paginas })}</span>
              <button
                type="button"
                className="cursor-pointer rounded-full border border-input px-3 py-1 disabled:opacity-50"
                disabled={pagina + 1 >= paginas}
                onClick={() => setPagina(p => p + 1)}
              >
                {t('forgotten.next')}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
