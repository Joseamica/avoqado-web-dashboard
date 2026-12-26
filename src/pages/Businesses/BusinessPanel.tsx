import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronDown } from 'lucide-react'
import { DateTime } from 'luxon'
import { diasEnteros, fechaDelNegocio } from '@/components/fechasDelSelector'
import { CheckboxFilterContent } from '@/components/filters/CheckboxFilterContent'
import { HomeDatePicker, type PresetId } from '@/components/home/HomeDatePicker'
import { LeyendaDelCorte } from '@/components/LeyendaDelCorte'
import { SummaryQueryBoundary } from '@/components/SummaryQueryBoundary'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useBusinessPanel, type PanelQuery, type PanelScope } from '@/hooks/useBusinessPanel'
import { HORA_DE_CORTE } from '@/lib/diasDeNegocio'
import { cn } from '@/lib/utils'
import type { PanelDeNegocios } from '@/services/businessPanel.service'
import { getIntlLocale } from '@/utils/i18n-locale'
import { PanelAlerts } from './components/PanelAlerts'
import { PanelPerformance } from './components/PanelPerformance'
import { PanelTable, type ListaDelPanel } from './components/PanelTable'
import { PanelTopProducts } from './components/PanelTopProducts'
import type { AbrirSucursal } from './components/VenueLink'
import { useFormatosDelPanel, zonaDeLaMayoria } from './formatosDelPanel'

/** El tope del SERVIDOR por lectura. */
const MAX_DIAS = 366

interface Props {
  scope: PanelScope
  /** Abrir una sucursal desde el panel; sin él, cada enlace navega normal. */
  onOpenVenue?: AbrirSucursal
}

/** Cómo van todos mis negocios (o uno solo), qué está mal y qué sucursal lo explica. */
export function BusinessPanel(props: Props) {
  // Otro negocio es otra pantalla: sin la llave, le llegarían las sucursales elegidas del anterior.
  return <Panel key={props.scope.kind === 'ORGANIZATION' ? props.scope.organizationId : 'ALL'} {...props} />
}

function Panel({ scope, onOpenVenue }: Props) {
  const { t, i18n } = useTranslation('businesses')
  const [query, setQuery] = useState<PanelQuery>({ period: 'today' })
  const [fechaInvalida, setFechaInvalida] = useState<'tooLong' | 'notYet' | null>(null)
  const { panel, estado, actualizando, noSeActualizo, reintentar } = useBusinessPanel(scope, query)

  // Con unas sucursales elegidas la respuesta sólo trae ésas: el filtro ofrece las de la última lectura completa.
  const [completo, setCompleto] = useState<PanelDeNegocios | null>(null)
  if (panel && !query.venueIds && !actualizando && panel !== completo) setCompleto(panel)

  const zona = zonaDeLaMayoria((panel ?? completo)?.venues ?? [])
  const diaDe = (instante: Date) => fechaDelNegocio(instante, zona, HORA_DE_CORTE)
  const hoy = diaDe(new Date())
  const suelto = query.period === 'yesterday' ? hoy.minus({ days: 1 }) : hoy
  const [desde, hasta] =
    query.period === 'custom' ? [query.from!, query.to!].map(d => DateTime.fromISO(d, { zone: zona })) : [suelto, suelto]

  const elegirFechas = (rango: { from: Date; to: Date }, atajo: PresetId) => {
    const { venueIds } = query
    if (atajo === 'today' || atajo === 'yesterday') {
      setFechaInvalida(null)
      setQuery({ period: atajo, venueIds })
      return
    }
    const [primero, ultimo] = [diaDe(rango.from), diaDe(rango.to)]
    const problema = primero > hoy ? 'notYet' : ultimo.diff(primero, 'days').days >= MAX_DIAS ? 'tooLong' : null
    setFechaInvalida(problema)
    if (!problema) setQuery({ period: 'custom', from: primero.toISODate()!, to: ultimo.toISODate()!, venueIds })
  }

  return (
    <TooltipProvider delayDuration={150}>
      <div className="min-h-screen bg-background px-3 pb-6 pt-2 text-foreground md:px-6 max-md:[&_[role=alert]_button]:h-10">
        <h1 className="text-2xl font-bold tracking-tight">{t(scope.kind === 'ALL' ? 'title.all' : 'title.one')}</h1>
        {panel && <Encabezado panel={panel} atenuado={actualizando} noSeActualizo={noSeActualizo} onRetry={reintentar} />}

        <div className="my-4 flex flex-wrap items-center gap-2">
          <div data-tour="panel-fecha">
            <HomeDatePicker
              range={diasEnteros(desde, hasta, HORA_DE_CORTE)}
              venueTimezone={zona}
              locale={getIntlLocale(i18n.language)}
              onChange={elegirFechas}
              horaDeCorte={HORA_DE_CORTE}
              className="max-md:h-10"
            />
          </div>
          {completo && completo.venues.length > 1 && (
            <Sucursales panel={completo} elegidas={query.venueIds} onElegir={venueIds => setQuery({ ...query, venueIds })} />
          )}
          <LeyendaDelCorte />
          {fechaInvalida && (
            <p role="alert" className="basis-full text-sm font-medium text-destructive">
              {t(`period.${fechaInvalida}`)}
            </p>
          )}
        </div>

        <SummaryQueryBoundary
          isLoading={estado === 'cargando'}
          isError={estado === 'caido'}
          message={t('loadFailed')}
          retryLabel={t('retry')}
          onRetry={reintentar}
        >
          {panel && (
            <div
              data-testid="panel-cuerpo"
              aria-busy={actualizando}
              className={cn('transition-opacity', actualizando && 'opacity-50')} // lo que se ve es de otras fechas o sucursales
            >
              <Cuerpo panel={panel} porNegocio={scope.kind === 'ALL'} onRetry={reintentar} onOpenVenue={onOpenVenue} />
            </div>
          )}
        </SummaryQueryBoundary>
      </div>
    </TooltipProvider>
  )
}

/** Cuántas sucursales, de cuándo son las cifras y contra qué se comparan. */
function Encabezado({
  panel,
  atenuado,
  noSeActualizo,
  onRetry,
}: {
  panel: PanelDeNegocios
  atenuado: boolean
  noSeActualizo: boolean
  onRetry: () => void
}) {
  const { t } = useTranslation('businesses')
  const f = useFormatosDelPanel(panel)
  const abiertas = t('header.open', { count: panel.venues.filter(v => v.state === 'open').length })
  const porAbrir = panel.venues.filter(v => v.state === 'never_sold').length
  return (
    <div className={cn('mt-1 text-sm text-muted-foreground transition-opacity', atenuado && 'opacity-50')}>
      <div className="flex flex-wrap items-center gap-x-1.5">
        <span>
          {porAbrir > 0 ? t('header.andToOpen', { abiertas, count: porAbrir }) : abiertas} ·{' '}
          {t('header.updated', { hora: f.actualizado() })}
        </span>
        {noSeActualizo && (
          <>
            <span aria-hidden>·</span>
            <span role="status" className="font-medium text-destructive">
              {t('loadFailed')}
            </span>
            <span aria-hidden>·</span>
            <Button variant="link" className="h-10 p-0 md:h-auto" onClick={onRetry}>
              {t('retry')}
            </Button>
          </>
        )}
      </div>
      <p>{f.contra}</p>
    </div>
  )
}

/** «Sucursales: Todas». Sin ninguna elegida no hay nada que enseñar: no se puede aplicar. */
function Sucursales({
  panel,
  elegidas,
  onElegir,
}: {
  panel: PanelDeNegocios
  elegidas?: string[]
  onElegir: (venueIds: string[] | undefined) => void
}) {
  const { t } = useTranslation('businesses')
  const [abierto, setAbierto] = useState(false)
  const negocio = (id: string) => (panel.organizations.length > 1 ? panel.organizations.find(o => o.id === id)?.name : null)
  const opciones = panel.venues.map(v => ({ value: v.venueId, label: [v.name, negocio(v.organizationId)].filter(Boolean).join(' · ') }))
  const cuales = !elegidas
    ? t('venues.all')
    : elegidas.length === 1
      ? panel.venues.find(v => v.venueId === elegidas[0])?.name
      : String(elegidas.length)
  return (
    <Popover open={abierto} onOpenChange={setAbierto}>
      <PopoverTrigger asChild>
        <Button variant="outline" className="h-10 max-w-full gap-2 rounded-full border-input px-4 font-normal md:h-9">
          <span className="text-muted-foreground">{t('venues.label')}</span> <span className="truncate font-semibold">{cuales}</span>
          <ChevronDown aria-hidden className="h-3.5 w-3.5 opacity-60" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-72 p-0 max-md:[&_button:not([role=checkbox])]:h-10 max-md:[&_label]:min-h-10 max-md:[&_input]:h-10"
      >
        <CheckboxFilterContent
          title={t('venues.title')}
          options={opciones}
          selectedValues={elegidas ?? opciones.map(o => o.value)}
          onApply={valores => onElegir(valores.length === opciones.length ? undefined : valores)}
          onClose={() => setAbierto(false)}
          searchable={opciones.length > 8}
          searchPlaceholder={t('venues.search')}
          alMenosUna={t('venues.atLeastOne')}
        />
      </PopoverContent>
    </Popover>
  )
}

function Cuerpo({
  panel,
  porNegocio,
  onRetry,
  onOpenVenue,
}: {
  panel: PanelDeNegocios
  porNegocio: boolean
  onRetry: () => void
  onOpenVenue?: AbrirSucursal
}) {
  const { t } = useTranslation('businesses')
  const f = useFormatosDelPanel(panel)
  const [lista, setLista] = useState<ListaDelPanel>({ vista: 'negocio', orden: 'sales', texto: '' })
  const tabla = useRef<HTMLDivElement>(null)

  if (!panel.venues.length) return <p className="py-10 text-center text-muted-foreground">{t('empty')}</p>

  const verSinVentas = () => {
    setLista({ vista: 'lista', orden: 'lastSale', texto: '' })
    tabla.current?.focus({ preventScroll: true })
    tabla.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
  return (
    <>
      {panel.truncated && (
        <p role="status" className="mb-4 rounded-lg border border-warning-border bg-warning-muted p-3 text-sm text-warning-foreground">
          {t('truncated', { mostradas: f.numero(panel.venues.length), total: f.numero(panel.venuesTotal) })}
        </p>
      )}
      {/* En el teléfono: número, avisos, negocios y productos. En la computadora, dos columnas. */}
      <div className="flex flex-col gap-4 xl:grid xl:grid-cols-[minmax(0,1.95fr)_minmax(0,1fr)] xl:items-start">
        <div className="contents xl:flex xl:flex-col xl:gap-4">
          <div className="order-1">
            <PanelPerformance panel={panel} f={f} />
          </div>
          <div className="order-3">
            <PanelTable
              panel={panel}
              f={f}
              porNegocio={porNegocio}
              lista={lista}
              onLista={cambio => setLista(antes => ({ ...antes, ...cambio }))}
              onOpenVenue={onOpenVenue}
              innerRef={tabla}
            />
          </div>
        </div>
        <div className="contents xl:flex xl:flex-col xl:gap-4">
          {panel.period.kind === 'today' && (
            <div className="order-2">
              <PanelAlerts panel={panel} f={f} onRetry={onRetry} onOpenVenue={onOpenVenue} onVerSinVentas={verSinVentas} />
            </div>
          )}
          <div className="order-4">
            <PanelTopProducts panel={panel} f={f} onRetry={onRetry} />
          </div>
        </div>
      </div>
    </>
  )
}
