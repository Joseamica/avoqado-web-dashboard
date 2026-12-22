/**
 * Reporte «Historial de cocina» (hz:nube0000:na45839e): arriba, cuatro cifras del periodo; abajo, cada comanda con su hora de
 * entrada, su cuenta, sus productos, a qué hora quedó lista y cuánto tardó. Al abrirla salen sus productos, cada uno con su hora.
 * Las duraciones son las del SERVIDOR: aquí nunca se restan horas, y lo que no se sabe es «—», nunca 0.
 */
import { Fragment, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { ChefHat, ChevronDown, ChevronLeft, ChevronRight, Info } from 'lucide-react'
import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { FeatureGate } from '@/components/billing/FeatureGate'
import { DateRangePicker } from '@/components/date-range-picker'
import { LeyendaDelCorte } from '@/components/LeyendaDelCorte'
import { PageTitleWithInfo } from '@/components/PageTitleWithInfo'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { GlassCard } from '@/components/ui/glass-card'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { useAuth } from '@/context/AuthContext'
import { useAccess } from '@/hooks/use-access'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useTierFeatureAccess } from '@/hooks/use-tier-feature-access'
import { useDebounce } from '@/hooks/useDebounce'
import { HORA_DE_CORTE } from '@/lib/diasDeNegocio'
import { falloDeCarga } from '@/lib/falloDeCarga'
import { esSinPermiso, leerConPlazoTotal } from '@/lib/reintentoSinPermiso'
import { cn } from '@/lib/utils'
import {
  fetchKitchenHistory,
  kitchenHistoryKeys,
  type KitchenHistoryFilters,
  type KitchenHistoryProduct,
  type KitchenHistoryReport,
  type KitchenHistoryTicket,
} from '@/services/reports/kitchenHistory.service'
import { getLast7Days, useVenueDateTime } from '@/utils/datetime'

const PAGE_SIZE = 50
// El tope del servidor: con días completos, `to - from` redondea al número de días del periodo.
const DIAS_MAXIMOS = 92
// En el teléfono cada celda es un renglón con su encabezado delante.
const CELDA = 'px-4 py-3 align-top text-sm max-md:flex max-md:justify-between max-md:gap-3 max-md:py-1'
const ETIQUETA = 'max-md:before:shrink-0 max-md:before:text-muted-foreground max-md:before:content-[attr(data-label)]'

/** La llave sin su página: la misma sucursal, fechas, estación y búsqueda. */
const sinPagina = (llave: readonly unknown[]) => JSON.stringify(llave, (campo, valor) => (campo === 'page' ? undefined : valor))

export default function KitchenHistory() {
  const { venueId } = useCurrentVenue()
  return (
    <FeatureGate feature="KITCHEN_DISPLAY">
      {/* La llave: al cambiar de sucursal no se arrastran su periodo, su estación, su búsqueda ni su página. */}
      <Historial key={venueId} venueId={venueId} />
    </FeatureGate>
  )
}

function Historial({ venueId }: { venueId: string | null | undefined }) {
  const { t, i18n } = useTranslation('reports')
  const { fullBasePath } = useCurrentVenue()
  const { activeVenue } = useAuth()
  const { can } = useAccess()
  const { hasAccess } = useTierFeatureAccess('KITCHEN_DISPLAY')
  const venueTimezone = activeVenue?.timezone || 'America/Mexico_City'

  const [dateRange, setDateRange] = useState(() => getLast7Days(venueTimezone, HORA_DE_CORTE))
  const [station, setStation] = useState<{ id: string; name: string } | null>(null)
  const [estaciones, setEstaciones] = useState<KitchenHistoryReport['estaciones']>([])
  const [texto, setTexto] = useState('')
  const q = useDebounce(texto.trim(), 300)
  const [pagina, setPagina] = useState({ q: '', n: 1 })
  // Se ajusta al pintar, no en un efecto: así la búsqueda nueva nunca se pide con la página de la anterior.
  if (pagina.q !== q) setPagina({ q, n: 1 })
  const irAPagina = (n: number) => setPagina({ q, n })
  const raiz = useRef<HTMLDivElement>(null)

  const demasiadoLargo = Math.round((dateRange.to.getTime() - dateRange.from.getTime()) / 86_400_000) > DIAS_MAXIMOS
  const filters = useMemo<KitchenHistoryFilters>(
    () => ({
      from: dateRange.from.toISOString(),
      to: dateRange.to.toISOString(),
      page: pagina.n,
      pageSize: PAGE_SIZE,
      ...(station ? { stationId: station.id } : {}),
      ...(q ? { q } : {}),
    }),
    [dateRange.from, dateRange.to, pagina.n, station, q],
  )

  const queryKey = kitchenHistoryKeys.report(venueId ?? '', filters)
  const query = useQuery({
    queryKey,
    // 30 s en total, reintentos incluidos.
    queryFn: leerConPlazoTotal(config => fetchKitchenHistory(venueId!, filters, config)),
    // El candado de la ruta deja pintar la página mientras cargan los permisos: sin esto la petición sale antes del «acceso denegado».
    enabled: !!venueId && can('reports:read') && hasAccess && !demasiadoLargo,
    staleTime: 30_000,
    retry: false,
    refetchOnWindowFocus: false,
    // A propósito no es `keepPreviousData`: con otro filtro serían cifras de otra pregunta, y el buscador no se desmonta porque está
    // fuera de lo que carga.
    placeholderData: (previo: KitchenHistoryReport | undefined, anterior) =>
      anterior && sinPagina(anterior.queryKey) === sinPagina(queryKey) ? previo : undefined,
  })
  const prohibido = esSinPermiso(query.error)
  const fallo = falloDeCarga(query)
  // Un cero guardado no se da por bueno mientras se vuelve a pedir ni si eso falla. El de quien no tiene pantalla sí: su cartel parpadearía.
  const ceroEnDuda = query.data?.conPantalla && query.data.pagination.total === 0 && (query.isFetching || fallo)
  // Lo escrito ya es otra pregunta aunque tarde 300 ms en salir. Y sin red, la página anterior no es la respuesta de la que se pidió.
  const enDuda = texto.trim() !== q || ceroEnDuda || (query.isPaused && query.isPlaceholderData)
  const data = prohibido || demasiadoLargo || enDuda ? undefined : query.data
  const cargando = data === undefined && !demasiadoLargo && !fallo
  const sinPantalla = data?.conPantalla === false

  // Las de la última respuesta: mientras llega la siguiente, el selector no se va ni pierde opciones.
  if (data && data.estaciones !== estaciones) setEstaciones(data.estaciones)
  // Cuántas se ven a la vez. Con varias, cada comanda dice la suya y el tiempo típico dice que es de todas.
  const juntas = station ? 0 : estaciones.length
  const opciones = station && !estaciones.some(e => e.id === station.id) ? [...estaciones, station] : estaciones

  const handleDateRangeUpdate = ({ range }: { range: { from: Date; to: Date | undefined } }) => {
    if (range.from && range.to) {
      setDateRange({ from: range.from, to: range.to })
      irAPagina(1)
    }
  }

  return (
    // Mientras carga conserva el alto que tenía: si se encoge, la barra de desplazamiento se va y los filtros brincan.
    <div ref={raiz} className="p-4 md:p-6 space-y-6" style={{ minHeight: cargando ? raiz.current?.offsetHeight : undefined }}>
      <PageTitleWithInfo title={t('kitchenHistory.title')} className="text-2xl font-bold" tooltip={t('kitchenHistory.info')} />

      {!sinPantalla && (
        <div className="flex flex-wrap items-center gap-3">
          <DateRangePicker
            initialDateFrom={dateRange.from}
            initialDateTo={dateRange.to}
            onUpdate={handleDateRangeUpdate}
            align="start"
            locale={i18n.language}
            showCompare={false}
            horaDeCorte={HORA_DE_CORTE}
          />
          <LeyendaDelCorte />
          {!prohibido && (
            <>
              {/* Va antes que el selector, que llega con la respuesta: así no lo mueve al aparecer. */}
              <Input
                type="search"
                value={texto}
                onChange={e => setTexto(e.target.value)}
                maxLength={100}
                placeholder={t('kitchenHistory.filters.search')}
                aria-label={t('kitchenHistory.filters.search')}
                className="w-full sm:w-72"
              />
              {(station || opciones.length > 1) && (
                <Select
                  name="station"
                  value={station?.id ?? 'all'}
                  onValueChange={id => {
                    setStation(opciones.find(e => e.id === id) ?? null)
                    irAPagina(1)
                  }}
                >
                  <SelectTrigger className="w-full sm:w-52" aria-label={t('kitchenHistory.filters.station')}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{t('kitchenHistory.filters.allStations')}</SelectItem>
                    {opciones.map(e => (
                      <SelectItem key={e.id} value={e.id}>
                        {e.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </>
          )}
        </div>
      )}

      <AvisoDeCarga
        query={query}
        hayDatos={data !== undefined}
        volverAlInicio={pagina.n > 1 && data === undefined ? () => irAPagina(1) : undefined}
      />

      {demasiadoLargo && <Vacio>{t('kitchenHistory.empty.rangeTooLong')}</Vacio>}

      {cargando && (
        <div className="space-y-6">
          <Skeleton className="h-28 w-full rounded-2xl" />
          <Skeleton className="h-96 w-full rounded-2xl" />
        </div>
      )}

      {sinPantalla && (
        <Vacio>
          <h2 className="mb-2 text-lg font-semibold text-foreground">{t('kitchenHistory.empty.noDisplayTitle')}</h2>
          <p className="mx-auto max-w-prose">{t('kitchenHistory.empty.noDisplayText')}</p>
          {can('printers:read') && (
            <Button asChild className="mt-5">
              <Link to={`${fullBasePath}/print-stations`}>{t('kitchenHistory.empty.noDisplayAction')}</Link>
            </Button>
          )}
        </Vacio>
      )}

      {data && !sinPantalla && (
        <div className={cn('space-y-6 transition-opacity', query.isPlaceholderData && 'opacity-60')} aria-busy={query.isPlaceholderData}>
          <Cifras resumen={data.resumen} mezcladas={juntas > 1} />
          {data.pagination.total === 0 ? (
            <Vacio>{t(`kitchenHistory.empty.${station ? 'filtered' : q ? 'search' : 'period'}`)}</Vacio>
          ) : (
            <GlassCard className="overflow-hidden">
              <Tabla rows={data.rows} juntas={juntas} />
              <div className="flex items-center justify-between gap-3 border-t border-border/50 px-4 py-3">
                <p className="text-xs text-muted-foreground">
                  {t('kitchenHistory.pageInfo', { ...data.pagination, count: data.pagination.total })}
                </p>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={data.pagination.page <= 1 || query.isFetching}
                    onClick={() => irAPagina(pagina.n - 1)}
                    aria-label={t('kitchenHistory.prev')}
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={data.pagination.page >= data.pagination.totalPages || query.isFetching}
                    onClick={() => irAPagina(pagina.n + 1)}
                    aria-label={t('kitchenHistory.next')}
                  >
                    <ChevronRight className="w-4 h-4" />
                  </Button>
                </div>
              </div>
            </GlassCard>
          )}
        </div>
      )}
    </div>
  )
}

function Vacio({ children }: { children: React.ReactNode }) {
  return (
    <GlassCard className="p-12 text-center text-muted-foreground">
      <ChefHat className="w-12 h-12 mx-auto text-muted-foreground/50 mb-4" />
      {children}
    </GlassCard>
  )
}

function Explica({ texto }: { texto: string }) {
  const [open, setOpen] = useState(false)
  return (
    <TooltipProvider delayDuration={0}>
      <Tooltip open={open} onOpenChange={setOpen}>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-label={texto}
            onClick={e => {
              // Sin preventDefault Radix lo cierra al hacer clic, y en una pantalla táctil no hay cursor que lo abra.
              e.preventDefault()
              setOpen(true)
            }}
            className="cursor-pointer text-muted-foreground/70 hover:text-foreground"
          >
            <Info className="h-3.5 w-3.5" />
          </button>
        </TooltipTrigger>
        <TooltipContent className="max-w-xs leading-relaxed">{texto}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  )
}

function Desconocido() {
  const { t } = useTranslation('reports')
  return (
    <span className="text-muted-foreground">
      <span aria-hidden>—</span>
      <span className="sr-only">{t('kitchenHistory.unknown')}</span>
    </span>
  )
}

function useDuracion() {
  const { t } = useTranslation('reports')
  return (segundos: number) => {
    if (segundos < 60) return t('kitchenHistory.duration.underMinute')
    // La misma cuenta que la herramienta del MCP: 3 599 s son «1 h 0 min».
    const m = Math.round(segundos / 60)
    return m < 60 ? t('kitchenHistory.duration.minutes', { m }) : t('kitchenHistory.duration.hours', { h: Math.floor(m / 60), m: m % 60 })
  }
}

function Cifras({ resumen, mezcladas }: { resumen: KitchenHistoryReport['resumen']; mezcladas: boolean }) {
  const { t } = useTranslation('reports')
  const duracion = useDuracion()
  const tipico = resumen.tiempoTipico
  const cifras = [
    {
      label: t('kitchenHistory.cards.tickets'),
      valor: resumen.comandas,
      notas: [
        resumen.enCocina > 0 && t('kitchenHistory.cards.inKitchen', { count: resumen.enCocina }),
        resumen.enPapel > 0 && t('kitchenHistory.cards.onPaper', { count: resumen.enPapel }),
        resumen.canceladas > 0 && t('kitchenHistory.cards.cancelled', { count: resumen.canceladas }),
      ],
    },
    {
      label: t('kitchenHistory.cards.typical'),
      info: t('kitchenHistory.cards.typicalInfo'),
      valor: tipico ? duracion(tipico.segundos) : <Desconocido />,
      notas: [
        tipico
          ? t(`kitchenHistory.cards.${mezcladas ? 'typicalOfAll' : 'typicalOf'}`, { count: tipico.de })
          : t('kitchenHistory.cards.typicalMissing'),
      ],
    },
    { label: t('kitchenHistory.cards.allAtOnce'), info: t('kitchenHistory.cards.allAtOnceInfo'), valor: resumen.deGolpe, notas: [] },
    { label: t('kitchenHistory.cards.unmarked'), info: t('kitchenHistory.cards.unmarkedInfo'), valor: resumen.sinMarcar, notas: [] },
  ]
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
      {cifras.map(c => (
        <GlassCard key={c.label} className="p-4">
          <div className="flex items-center gap-1.5">
            <p className="text-xs text-muted-foreground">{c.label}</p>
            {c.info && <Explica texto={c.info} />}
          </div>
          <p className="text-2xl font-bold tracking-tight">{c.valor}</p>
          {c.notas.filter(Boolean).map(nota => (
            <p key={String(nota)} className="text-xs text-muted-foreground">
              {nota}
            </p>
          ))}
        </GlassCard>
      ))}
    </div>
  )
}

function Tabla({ rows, juntas }: { rows: KitchenHistoryTicket[]; juntas: number }) {
  const { t } = useTranslation('reports')
  const [abiertas, setAbiertas] = useState<string[]>([])
  const columnas = (['in', 'order', 'items', 'ready', 'took'] as const).map(c => t(`kitchenHistory.columns.${c}`))
  return (
    <div className="overflow-x-auto">
      <table className="w-full max-md:block">
        <thead className="max-md:sr-only">
          <tr className="border-b border-border/50 bg-muted/30 text-xs font-medium text-muted-foreground">
            {columnas.map(c => (
              <th key={c} className="px-4 py-3 text-left">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="max-md:block">
          {rows.map(r => (
            <Comanda
              key={r.id}
              r={r}
              columnas={columnas}
              juntas={juntas}
              abierta={abiertas.includes(r.id)}
              alternar={() => setAbiertas(a => (a.includes(r.id) ? a.filter(id => id !== r.id) : [...a, r.id]))}
            />
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Comanda({
  r,
  columnas,
  juntas,
  abierta,
  alternar,
}: {
  r: KitchenHistoryTicket
  columnas: string[]
  juntas: number
  abierta: boolean
  alternar: () => void
}) {
  const { t } = useTranslation('reports')
  const { formatDateTime, formatTime } = useVenueDateTime()
  const duracion = useDuracion()
  const cuenta = r.cuenta ?? r.folio
  // Con una sola estación, la única que hace falta decir es que no lleva ninguna.
  const estacion = r.estacion ? juntas > 1 && r.estacion : juntas > 0 && t('kitchenHistory.noStation')
  const vivos = r.productos.filter(p => p.cantidad > p.cancelados)
  const piezas = vivos.reduce((n, p) => n + p.cantidad - p.cancelados, 0)
  // Los grupos que se ven al abrirla y que siguen vivos; lo inmediato cuenta como uno.
  const tiempos = agruparPorTiempo(vivos).length
  const estado = { SIN_MARCAR: 'unmarked', EN_COCINA: 'inKitchen', EN_PAPEL: 'onPaper', CANCELADA: 'cancelled', LISTA: null }[r.estado]

  return (
    <Fragment>
      <tr className="border-b border-border/30 transition-colors hover:bg-muted/20 max-md:block max-md:py-2">
        <td className={cn(CELDA, ETIQUETA, 'md:min-w-30 xl:whitespace-nowrap')} data-label={columnas[0]}>
          {formatDateTime(r.entro)}
        </td>
        <td className={cn(CELDA, ETIQUETA, 'md:min-w-48')} data-label={columnas[1]}>
          <div className="flex flex-col items-start max-md:items-end">
            <button
              type="button"
              onClick={alternar}
              aria-expanded={abierta}
              aria-label={t('kitchenHistory.detail.open', { order: cuenta })}
              className="flex cursor-pointer items-center gap-1 rounded text-left font-medium"
            >
              <ChevronDown className={cn('h-4 w-4 shrink-0 transition-transform', !abierta && '-rotate-90')} />
              <span className="wrap-anywhere">{cuenta}</span>
            </button>
            {estacion && <span className="text-xs text-muted-foreground md:pl-5">{estacion}</span>}
            {r.sePidioEn && (
              <span className="text-xs text-muted-foreground md:pl-5">{t('kitchenHistory.orderedAt', { table: r.sePidioEn })}</span>
            )}
          </div>
        </td>
        <td className={cn(CELDA, ETIQUETA, 'md:w-full md:max-w-0')} data-label={columnas[2]}>
          <div className="min-w-0">
            <p className="line-clamp-2">
              {vivos.length > 0
                ? `${piezas} · ${vivos.map(p => p.nombre).join(', ')}`
                : t('kitchenHistory.detail.cancelled', { count: r.productos.reduce((n, p) => n + p.cancelados, 0) })}
            </p>
            {tiempos > 1 && <p className="text-xs text-muted-foreground">{t('kitchenHistory.detail.courses', { count: tiempos })}</p>}
          </div>
        </td>
        <td className={cn(CELDA, ETIQUETA, 'md:whitespace-nowrap')} data-label={columnas[3]}>
          {estado ? (
            <span className="flex items-center gap-1">
              <Badge variant="outline">{t(`kitchenHistory.status.${estado}`)}</Badge>
              {estado === 'onPaper' && <Explica texto={t('kitchenHistory.status.onPaperInfo')} />}
            </span>
          ) : r.lista ? (
            <span>{formatTime(r.lista)}</span>
          ) : (
            <Desconocido />
          )}
        </td>
        <td className={cn(CELDA, ETIQUETA, 'md:whitespace-nowrap')} data-label={columnas[4]}>
          <div className="flex flex-col items-start gap-1 max-md:items-end">
            {r.segundos === null ? <Desconocido /> : <span>{duracion(r.segundos)}</span>}
            {r.deGolpe && (
              <span className="flex items-center gap-1">
                <Badge variant="outline">{t('kitchenHistory.status.allAtOnce')}</Badge>
                <Explica texto={t('kitchenHistory.cards.allAtOnceInfo')} />
              </span>
            )}
          </div>
        </td>
      </tr>
      {abierta && (
        <tr className="border-b border-border/30 bg-muted/20 max-md:block">
          <td colSpan={columnas.length} className="px-4 py-3 max-md:block">
            <Productos productos={r.productos} />
          </td>
        </tr>
      )}
    </Fragment>
  )
}

/** Grupos seguidos del mismo tiempo, en el orden en que los manda el servidor. */
function agruparPorTiempo(productos: KitchenHistoryProduct[]) {
  const grupos: Array<{ tiempo: string | null; productos: KitchenHistoryProduct[] }> = []
  for (const p of productos) {
    const ultimo = grupos[grupos.length - 1]
    if (ultimo && ultimo.tiempo === p.tiempo) ultimo.productos.push(p)
    else grupos.push({ tiempo: p.tiempo, productos: [p] })
  }
  return grupos
}

function Productos({ productos }: { productos: KitchenHistoryProduct[] }) {
  const { t } = useTranslation('reports')
  const { formatTime } = useVenueDateTime()
  const duracion = useDuracion()
  const grupos = agruparPorTiempo(productos)
  return (
    <div className="space-y-3">
      {grupos.map(g => (
        <div key={g.productos[0].id}>
          {g.tiempo && <p className="mb-1 text-xs font-medium text-muted-foreground">{g.tiempo}</p>}
          <ul className="space-y-1">
            {g.productos.map(p => {
              const cancelado = p.cantidad <= p.cancelados
              return (
                <li key={p.id} className="flex flex-wrap items-baseline justify-between gap-x-4 text-sm">
                  <div className="min-w-0 break-words">
                    <span className={cn(cancelado && 'line-through text-muted-foreground')}>
                      {cancelado ? p.cantidad : p.cantidad - p.cancelados} × {p.nombre}
                    </span>
                    {p.modificadores.length > 0 && <p className="text-xs text-muted-foreground">{p.modificadores.join(', ')}</p>}
                    {p.notas && <p className="text-xs italic text-muted-foreground">{p.notas}</p>}
                  </div>
                  <div className="flex flex-wrap items-baseline gap-x-3 text-muted-foreground">
                    {p.empezo && <span>{t('kitchenHistory.detail.started', { time: formatTime(p.empezo) })}</span>}
                    {p.cancelados > 0 && <span>{t('kitchenHistory.detail.cancelled', { count: p.cancelados })}</span>}
                    {/* Lo anulado después de entregarse conserva su hora; lo cancelado sin hora no lleva «—». */}
                    {p.lista ? <span>{formatTime(p.lista)}</span> : !cancelado && <Desconocido />}
                    {/* Sin hora tampoco hay duración: con el «—» de arriba basta. */}
                    {p.segundos !== null ? (
                      <span className="text-foreground">{duracion(p.segundos)}</span>
                    ) : (
                      !cancelado && p.lista && <Desconocido />
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        </div>
      ))}
    </div>
  )
}
