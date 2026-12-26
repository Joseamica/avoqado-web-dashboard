import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { DateTime } from 'luxon'
import { Navigate } from 'react-router-dom'
import { diasEnteros, fechaDelNegocio } from '@/components/fechasDelSelector'
import { HomeDatePicker, type PresetId } from '@/components/home/HomeDatePicker'
import { LeyendaDelCorte } from '@/components/LeyendaDelCorte'
import { SummaryQueryBoundary } from '@/components/SummaryQueryBoundary'
import { Button } from '@/components/ui/button'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useAuth } from '@/context/AuthContext'
import { useBusinessPanel, type PanelScope } from '@/hooks/useBusinessPanel'
import { HORA_DE_CORTE } from '@/lib/diasDeNegocio'
import { negociosPropios } from '@/lib/permissions/organizationOwner'
import { cn } from '@/lib/utils'
import type { PanelDeNegocios } from '@/services/businessPanel.service'
import { StaffRole } from '@/types'
import { zonaValida } from '@/utils/datetime'
import { getIntlLocale } from '@/utils/i18n-locale'
import { PanelAlerts } from './components/PanelAlerts'
import { PanelPerformance } from './components/PanelPerformance'
import { PanelTable, type ListaDelPanel } from './components/PanelTable'
import { PanelTopProducts } from './components/PanelTopProducts'
import { PanelVenueFilter } from './components/PanelVenueFilter'
import type { AbrirSucursal } from './components/VenueLink'
import { useFormatosDelPanel, zonaDeLaMayoria } from './formatosDelPanel'
import { MAX_DIAS, useVistaDelPanel, type VistaDelPanel } from './vistaDelPanel'

interface Props {
  scope: PanelScope
  /** Abrir una sucursal desde el panel; sin él, cada enlace navega normal. */
  onOpenVenue?: AbrirSucursal
}

/** El día de negocio en cada zona (vienen juntas, con comas). */
const diasEn = (zonas: string, instante: Date) => zonas.split(',').map(zona => fechaDelNegocio(instante, zona, HORA_DE_CORTE).toISODate()!)

/** Cómo van todos mis negocios (o uno solo), qué está mal y qué sucursal lo explica. */
export function BusinessPanel(props: Props) {
  const { user } = useAuth()
  // Otro negocio, u otra persona, es otra pantalla: sin la llave, le quedarían el filtro y la búsqueda del anterior.
  return <Panel key={`${user?.id}:${props.scope.kind === 'ORGANIZATION' ? props.scope.organizationId : 'ALL'}`} {...props} />
}

function Panel({ scope, onOpenVenue }: Props) {
  const { t, i18n } = useTranslation('businesses')
  const { user, allVenues } = useAuth()
  // Donde es dueño, según la sesión; el SUPERADMIN, en todas.
  const propios = negociosPropios(user, allVenues)
  const enSesion = allVenues
    .filter(v => user?.role === StaffRole.SUPERADMIN || propios.has(v.organizationId))
    .filter(v => scope.kind === 'ALL' || v.organizationId === scope.organizationId)
  const [vista, escribirVista] = useVistaDelPanel(enSesion.map(v => v.timezone))
  // Lo que pide «Ver cuáles»: las del aviso, arriba y con su hora. Dura hasta que se cambia el orden o la fecha.
  const [avisadasArriba, setAvisadasArriba] = useState(false)
  const cambiarVista = useCallback(
    (cambio: Partial<VistaDelPanel>) => {
      if (cambio.orden || cambio.period) setAvisadasArriba(false)
      escribirVista(cambio)
    },
    [escribirVista],
  )

  // Con unas sucursales elegidas la respuesta sólo trae ésas: el filtro ofrece las de la última lista completa, que es de unas fechas.
  const [completo, setCompleto] = useState<{ panel: PanelDeNegocios; fechas: string } | null>(null)
  // Todas las que han salido en alguna: una cerrada sólo viene en las fechas en que vendió, y al cambiarlas tiene que seguir elegida.
  const [nombres, setNombres] = useState(new Map<string, string>())
  // Lo elegido se pide tal cual: una cerrada que hoy no sale también es suya, y aquí nadie la conoce. La dirección puede traer una
  // ajena, y con una sola el SERVIDOR no contesta nada: entonces se quitan las que nadie reconoce, una vez por selección.
  const pedidas = vista.venueIds?.join()
  const [rechazadas, setRechazadas] = useState<string>()
  const suyas = completo ? nombres : new Set(enSesion.map(v => v.id))
  const elegidas = pedidas === rechazadas ? vista.venueIds?.filter(id => suyas.has(id)) : vista.venueIds
  const venueIds = elegidas?.length ? elegidas : undefined
  const { period, from, to } = vista

  const lectura = useBusinessPanel(scope, { period, from, to, venueIds })
  const { panel, estado, actualizando, noSeActualizo, reintentar, reintentando } = lectura
  if (lectura.sinPermiso && pedidas !== rechazadas) setRechazadas(pedidas)
  // Al recargar con unas elegidas todavía no hay lista completa: se pide una vez.
  const todas = useBusinessPanel(scope, { period, from, to }, !!venueIds && !completo)

  // La zona con que el SERVIDOR calculó las fechas: cuenta también las cerradas, que no siempre se ven.
  const zona = (panel ?? completo?.panel)?.period.timezone ?? zonaValida(zonaDeLaMayoria(enSesion))
  const diaDe = (instante: Date) => fechaDelNegocio(instante, zona, HORA_DE_CORTE)
  const hoy = diaDe(new Date())
  // El día de negocio cambia a las 4:00 de cada sucursal, aunque nadie toque la pantalla ni haya red.
  const zonas = [...new Set([zona, ...(panel?.venues.map(v => v.timezone) ?? [])])].join()
  const [, setDiasVistos] = useState('')
  useEffect(() => {
    const reloj = setInterval(() => setDiasVistos(diasEn(zonas, new Date()).join()), 30_000)
    return () => clearInterval(reloj)
  }, [zonas])
  // El panel se quedó abierto de un día para otro y lo nuevo no ha llegado: los días de las cifras que en su zona ya terminaron.
  const diasDeAhora = diasEn(zonas, new Date())
  const terminados = panel ? diasEn(zonas, new Date(panel.asOf)).filter((dia, i) => dia < diasDeAhora[i]) : []
  const deOtroDia = terminados.length > 0
  // Unas fechas que ya habían terminado cuando se leyeron siguen siendo ésas; «hoy», «ayer» o un mes a la mitad ya cambiaron. Decide lo que
  // se eligió: si un día del calendario era ayer, el SERVIDOR contesta `yesterday`, y sigue siendo ese día.
  const yaCambio = period === 'custom' ? terminados.some(dia => panel!.period.to >= dia) : deOtroDia
  /** De qué día a qué día es lo elegido, visto en ese instante. */
  const fechasEn = (instante: Date) => {
    const suelto = diaDe(instante)
      .minus({ days: period === 'yesterday' ? 1 : 0 })
      .toISODate()!
    return period === 'custom' ? [from!, to!] : [suelto, suelto]
  }
  const fechas = fechasEn(new Date())
  const [desde, hasta] = fechas.map(d => DateTime.fromISO(d, { zone: zona }))

  const entera = venueIds ? todas : lectura
  if (entera.panel && !entera.actualizando) {
    const suyasSon = fechasEn(new Date(entera.panel.asOf)).join()
    if (entera.panel !== completo?.panel || suyasSon !== completo.fechas) {
      setCompleto({ panel: entera.panel, fechas: suyasSon })
      setNombres(new Map([...nombres, ...entera.panel.venues.map(v => [v.venueId, v.name] as const)]))
    }
  }
  // Mientras la de todas no llega sólo se conocen las elegidas; al abrir el filtro se vuelve a pedir.
  const opciones = completo?.panel ?? panel
  const listaAlDia = completo?.fechas === fechas.join()

  // El SERVIDOR de antes no tiene esta ruta ni manda `businessPanel`, y «/» abre su sucursal. Con el campo, «/» regresaría aquí.
  if (lectura.sinRuta && scope.kind === 'ORGANIZATION' && user && user.businessPanel === undefined) return <Navigate to="/" replace />

  const elegirFechas = (rango: { from: Date; to: Date }, atajo: PresetId) => {
    if (atajo === 'today' || atajo === 'yesterday') {
      cambiarVista({ period: atajo })
      return
    }
    const [primero, ultimo] = [diaDe(rango.from), diaDe(rango.to)]
    if (primero > hoy) return t('period.notYet')
    if (ultimo.diff(primero, 'days').days >= MAX_DIAS) return t('period.tooLong')
    cambiarVista({ period: 'custom', from: primero.toISODate()!, to: ultimo.toISODate()! })
  }

  const titulo = () => {
    if (scope.kind === 'ALL') return t('title.all')
    const suyos = user?.businessPanel
    // Sólo tiene ése: no hay de cuál distinguirlo. Con otro que todavía no vende, la entrada también es de uno solo.
    if (suyos?.entry?.kind === 'ORGANIZATION' && suyos.organizations.length < 2) return t('title.one')
    const conocidos = [...(suyos?.organizations ?? []), ...((panel ?? completo?.panel)?.organizations ?? [])]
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
            <PanelVenueFilter
              panel={opciones}
              nombres={nombres}
              elegidas={venueIds}
              esperando={!completo && todas.estado === 'cargando'}
              alDia={listaAlDia}
              cargando={!listaAlDia && entera.reintentando}
              onAbrir={() => {
                if (!listaAlDia) entera.reintentar()
              }}
              onElegir={venueIds => cambiarVista({ venueIds })}
            />
          )}
          <LeyendaDelCorte />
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
              className={cn('transition-opacity', (actualizando || yaCambio) && 'opacity-50')}
            >
              <Cuerpo
                panel={panel}
                deOtroDia={deOtroDia}
                porNegocio={scope.kind === 'ALL'}
                vista={vista}
                onVista={cambiarVista}
                avisadasArriba={avisadasArriba}
                onAvisadasArriba={setAvisadasArriba}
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
              {t('refreshFailed')}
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

function Cuerpo({
  panel,
  deOtroDia,
  porNegocio,
  vista,
  onVista,
  avisadasArriba,
  onAvisadasArriba,
  onRetry,
  reintentando,
  onOpenVenue,
}: {
  panel: PanelDeNegocios
  deOtroDia: boolean
  porNegocio: boolean
  vista: VistaDelPanel
  onVista: (cambio: Partial<VistaDelPanel>) => void
  avisadasArriba: boolean
  onAvisadasArriba: (arriba: boolean) => void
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
    onAvisadasArriba(true)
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
        En la computadora son dos columnas y cada una acomoda lo suyo: la primera fila mide lo que Rendimiento, y lo que la derecha mida de
        más corre junto a la tabla. En el teléfono, uno abajo del otro: los avisos antes que la tabla (también en el HTML) y los productos al final.
      */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.95fr)_minmax(0,1fr)] xl:grid-rows-[auto_1fr] xl:items-start">
        <PanelPerformance panel={panel} f={f} />
        <div className="contents xl:row-span-2 xl:flex xl:flex-col xl:gap-4">
          {conAvisos && (
            <PanelAlerts
              panel={panel}
              f={f}
              onRetry={onRetry}
              reintentando={reintentando}
              onOpenVenue={onOpenVenue}
              onVerSinVentas={verSinVentas}
            />
          )}
          <div className="max-xl:order-last">
            <PanelTopProducts panel={panel} f={f} onRetry={onRetry} reintentando={reintentando} />
          </div>
        </div>
        <PanelTable
          panel={panel}
          f={f}
          porNegocio={porNegocio}
          lista={{ ...vista, texto }}
          avisadasArriba={avisadasArriba}
          onLista={cambiarLista}
          onOpenVenue={onOpenVenue}
          innerRef={tabla}
        />
      </div>
    </>
  )
}
