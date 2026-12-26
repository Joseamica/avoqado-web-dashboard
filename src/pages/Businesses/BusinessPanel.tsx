import { useCallback, useEffect, useRef, useState } from 'react'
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
import { useAuth } from '@/context/AuthContext'
import { useBusinessPanel, type PanelScope } from '@/hooks/useBusinessPanel'
import { HORA_DE_CORTE } from '@/lib/diasDeNegocio'
import { cn } from '@/lib/utils'
import type { PanelDeNegocios } from '@/services/businessPanel.service'
import { StaffRole } from '@/types'
import { getIntlLocale } from '@/utils/i18n-locale'
import { PanelAlerts } from './components/PanelAlerts'
import { PanelPerformance } from './components/PanelPerformance'
import { PanelTable, type ListaDelPanel } from './components/PanelTable'
import { PanelTopProducts } from './components/PanelTopProducts'
import type { AbrirSucursal } from './components/VenueLink'
import { useFormatosDelPanel, zonaDeLaMayoria } from './formatosDelPanel'
import { negocioDe } from './panelData'
import { MAX_DIAS, useVistaDelPanel, type VistaDelPanel } from './vistaDelPanel'

interface Props {
  scope: PanelScope
  /** Abrir una sucursal desde el panel; sin él, cada enlace navega normal. */
  onOpenVenue?: AbrirSucursal
}

/** Cómo van todos mis negocios (o uno solo), qué está mal y qué sucursal lo explica. */
export function BusinessPanel(props: Props) {
  // Otro negocio es otra pantalla: sin la llave, le quedarían el filtro y la búsqueda del anterior.
  return <Panel key={props.scope.kind === 'ORGANIZATION' ? props.scope.organizationId : 'ALL'} {...props} />
}

function Panel({ scope, onOpenVenue }: Props) {
  const { t, i18n } = useTranslation('businesses')
  const { user, allVenues } = useAuth()
  const [vista, cambiarVista] = useVistaDelPanel()
  const [fechaInvalida, setFechaInvalida] = useState<'tooLong' | 'notYet' | null>(null)

  // Con unas sucursales elegidas la respuesta sólo trae ésas: el filtro ofrece las de la última lectura completa.
  const [completo, setCompleto] = useState<PanelDeNegocios | null>(null)
  // La dirección puede traer sucursales que no son suyas, y con una sola el SERVIDOR no contesta nada.
  const suyas = new Set(
    completo
      ? completo.venues.map(v => v.venueId)
      : allVenues
          .filter(v => v.role === StaffRole.OWNER || v.role === StaffRole.SUPERADMIN)
          .filter(v => scope.kind === 'ALL' || v.organizationId === scope.organizationId)
          .map(v => v.id),
  )
  const elegidas = vista.venueIds?.filter(id => suyas.has(id))
  const venueIds = elegidas?.length ? elegidas : undefined
  const { period, from, to } = vista

  const lectura = useBusinessPanel(scope, { period, from, to, venueIds })
  const { panel, estado, actualizando, noSeActualizo, reintentar, reintentando } = lectura
  // Al recargar con unas elegidas todavía no hay lectura completa: se pide una vez.
  const todas = useBusinessPanel(scope, { period, from, to }, !!venueIds && !completo)
  const entera = venueIds ? todas : lectura
  if (entera.panel && !entera.actualizando && entera.panel !== completo) setCompleto(entera.panel)

  // Si la de todas no llega, con las elegidas todavía se puede regresar a «Todas».
  const opciones = completo ?? panel
  const zona = zonaDeLaMayoria((panel ?? completo)?.venues ?? [])
  const diaDe = (instante: Date) => fechaDelNegocio(instante, zona, HORA_DE_CORTE)
  const hoy = diaDe(new Date())
  // El día de negocio cambia a las 4:00 aunque nadie toque la pantalla ni haya red.
  const [, setDiaVisto] = useState('')
  useEffect(() => {
    const reloj = setInterval(() => setDiaVisto(fechaDelNegocio(new Date(), zona, HORA_DE_CORTE).toISODate()!), 30_000)
    return () => clearInterval(reloj)
  }, [zona])
  // El panel se quedó abierto de un día para otro y lo nuevo no ha llegado.
  const deOtroDia = !!panel && diaDe(new Date(panel.asOf)) < hoy
  const suelto = period === 'yesterday' ? hoy.minus({ days: 1 }) : hoy
  const [desde, hasta] = period === 'custom' ? [from!, to!].map(d => DateTime.fromISO(d, { zone: zona })) : [suelto, suelto]

  const elegirFechas = (rango: { from: Date; to: Date }, atajo: PresetId) => {
    if (atajo === 'today' || atajo === 'yesterday') {
      setFechaInvalida(null)
      cambiarVista({ period: atajo })
      return
    }
    const [primero, ultimo] = [diaDe(rango.from), diaDe(rango.to)]
    const problema = primero > hoy ? 'notYet' : ultimo.diff(primero, 'days').days >= MAX_DIAS ? 'tooLong' : null
    setFechaInvalida(problema)
    if (!problema) cambiarVista({ period: 'custom', from: primero.toISODate()!, to: ultimo.toISODate()! })
  }

  const titulo = () => {
    if (scope.kind === 'ALL') return t('title.all')
    const suyos = user?.businessPanel
    if (suyos?.entry?.kind === 'ORGANIZATION') return t('title.one') // sólo tiene ése: no hay de cuál distinguirlo
    const conocidos = [...(suyos?.organizations ?? []), ...((panel ?? completo)?.organizations ?? [])]
    return conocidos.find(o => o.id === scope.organizationId)?.name ?? t('venues.label')
  }

  return (
    <TooltipProvider delayDuration={150}>
      <div className="min-h-screen bg-background px-3 pb-6 pt-2 text-foreground md:px-6 max-md:[&_[role=alert]_button]:h-10">
        <h1 className="text-xl font-bold tracking-tight wrap-anywhere md:text-2xl">{titulo()}</h1>
        {panel && (
          <Encabezado
            panel={panel}
            deOtroDia={deOtroDia}
            atenuado={actualizando}
            noSeActualizo={noSeActualizo}
            onRetry={reintentar}
            reintentando={reintentando}
          />
        )}

        <div className="my-3 flex flex-wrap items-center gap-2 max-md:gap-y-1.5 md:my-4">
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
          {opciones && (opciones.venues.length > 1 || venueIds) && (
            <Sucursales panel={opciones} elegidas={venueIds} onElegir={venueIds => cambiarVista({ venueIds })} />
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
              // Lo que se ve es de otras fechas o sucursales, o de un «hoy» o «ayer» que ya cambió; unas fechas elegidas no cambian.
              className={cn('transition-opacity', (actualizando || (deOtroDia && panel.period.kind !== 'custom')) && 'opacity-50')}
            >
              <Cuerpo
                panel={panel}
                deOtroDia={deOtroDia}
                porNegocio={scope.kind === 'ALL'}
                vista={vista}
                onVista={cambiarVista}
                onRetry={reintentar}
                reintentando={reintentando}
                onOpenVenue={onOpenVenue}
              />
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
  deOtroDia,
  atenuado,
  noSeActualizo,
  onRetry,
  reintentando,
}: {
  panel: PanelDeNegocios
  deOtroDia: boolean
  atenuado: boolean
  noSeActualizo: boolean
  onRetry: () => void
  reintentando: boolean
}) {
  const { t } = useTranslation('businesses')
  const f = useFormatosDelPanel(panel, deOtroDia)
  const abiertas = t('header.open', { count: panel.venues.filter(v => v.state === 'open').length })
  const porAbrir = panel.venues.filter(v => v.state === 'never_sold').length
  return (
    <div className={cn('mt-1 text-sm text-muted-foreground transition-opacity', atenuado && 'opacity-50')}>
      <div className="flex flex-wrap items-center gap-x-1.5">
        {/* En el teléfono la cuenta ya sale en cada negocio, y los avisos tienen que caber en la primera pantalla. */}
        <span className="max-md:hidden">{porAbrir > 0 ? t('header.andToOpen', { abiertas, count: porAbrir }) : abiertas} ·</span>
        <span>{f.actualizado()}</span>
        {noSeActualizo && (
          <>
            <span aria-hidden>·</span>
            <span role="status" className="font-medium text-destructive">
              {t('loadFailed')}
            </span>
            <span aria-hidden>·</span>
            <Button variant="link" className="h-10 p-0 md:h-auto" disabled={reintentando} onClick={onRetry}>
              {t(reintentando ? 'retrying' : 'retry')}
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
  const opciones = panel.venues.map(v => ({
    value: v.venueId,
    label: [v.name, negocioDe(panel, v.organizationId)].filter(Boolean).join(' · '),
  }))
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
  deOtroDia,
  porNegocio,
  vista,
  onVista,
  onRetry,
  reintentando,
  onOpenVenue,
}: {
  panel: PanelDeNegocios
  deOtroDia: boolean
  porNegocio: boolean
  vista: VistaDelPanel
  onVista: (cambio: Partial<VistaDelPanel>) => void
  onRetry: () => void
  reintentando: boolean
  onOpenVenue?: AbrirSucursal
}) {
  const { t } = useTranslation('businesses')
  const f = useFormatosDelPanel(panel, deOtroDia)
  // Lo que se busca no va en la dirección: se escribe letra por letra.
  const [texto, setTexto] = useState('')
  const cambiarLista = useCallback(
    ({ texto, ...cambio }: Partial<ListaDelPanel>) => {
      if (texto !== undefined) setTexto(texto)
      if (Object.keys(cambio).length > 0) onVista(cambio)
    },
    [onVista],
  )
  const tabla = useRef<HTMLDivElement>(null)

  if (!panel.venues.length) return <p className="py-10 text-center text-muted-foreground">{t('empty')}</p>

  const conAvisos = panel.period.kind === 'today'
  const verSinVentas = () => {
    cambiarLista({ vista: 'lista', orden: 'lastSale', texto: '' })
    tabla.current?.focus({ preventScroll: true })
    tabla.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
  return (
    <>
      {panel.truncated && (
        <p role="status" className="mb-4 rounded-lg border border-warning-border bg-warning-muted p-3 text-sm text-warning-foreground">
          {t(porNegocio ? 'truncated.all' : 'truncated.one', {
            mostradas: f.numero(panel.venues.length),
            total: f.numero(panel.venuesTotal),
          })}
        </p>
      )}
      {/*
        El orden del HTML (teclado, lector de pantalla) es el del teléfono: número, avisos, tabla y productos. En la computadora son dos
        columnas: la primera fila mide sólo lo que Rendimiento, y lo que los avisos midan de más corre junto a la tabla.
      */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.95fr)_minmax(0,1fr)] xl:grid-rows-[minmax(min-content,0px)_auto_1fr] xl:items-start xl:gap-y-0">
        <div className="xl:row-start-1">
          <PanelPerformance panel={panel} f={f} />
        </div>
        {conAvisos && (
          <div className="xl:col-start-2 xl:row-span-2 xl:row-start-1 xl:self-stretch">
            <PanelAlerts
              panel={panel}
              f={f}
              onRetry={onRetry}
              reintentando={reintentando}
              onOpenVenue={onOpenVenue}
              onVerSinVentas={verSinVentas}
            />
          </div>
        )}
        <div className="xl:row-span-2 xl:row-start-2 xl:mt-4">
          <PanelTable
            panel={panel}
            f={f}
            porNegocio={porNegocio}
            lista={{ ...vista, texto }}
            onLista={cambiarLista}
            onOpenVenue={onOpenVenue}
            innerRef={tabla}
          />
        </div>
        <div className={cn('xl:col-start-2', conAvisos ? 'xl:row-start-3 xl:mt-4' : 'xl:row-span-3 xl:row-start-1')}>
          <PanelTopProducts panel={panel} f={f} onRetry={onRetry} reintentando={reintentando} />
        </div>
      </div>
    </>
  )
}
