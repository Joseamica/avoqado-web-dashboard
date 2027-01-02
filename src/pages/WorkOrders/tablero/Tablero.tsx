import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigationType } from 'react-router-dom'
import { useIsFetching, useQueryClient } from '@tanstack/react-query'
import { Actualizando, AvisoDeCarga, BotonReintentar } from '@/components/AvisoDeCarga'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useAccess } from '@/hooks/use-access'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useToast } from '@/hooks/use-toast'
import { useWorkOrderAction, useWorkOrderBoard, useWorkOrderColumn, workOrderKeys } from '@/hooks/use-work-orders'
import { falloDeCarga } from '@/lib/falloDeCarga'
import { marcarViejas, useLecturasViejas } from '@/lib/lecturaVieja'
import { motivoDelError } from '@/lib/motivoDelError'
import { leerConPlazoTotal } from '@/lib/reintentoSinPermiso'
import { cambioLaCuenta, sinRespuestaClara } from '@/lib/sinRespuestaClara'
import { cn } from '@/lib/utils'
import { getWorkOrder, moveWorkOrderItem } from '@/services/workOrder.service'
import type { AjustesVista, ColumnaDelTablero, TarjetaDelTablero } from '@/types/workOrder'
import { EntregaDelEncargo } from '../components/EntregaDelEncargo'
import { Cargando, NoCargo, SinEncargos } from '../components/SinEncargos'
import { useParametros } from '../lista/filtrosDesdeLaDireccion'
import { MoverA } from './MoverA'

/** Una pieza que ya se ve en su columna nueva y el tablero que hay en memoria todavía no lo sabe. */
interface Movida {
  tarjeta: TarjetaDelTablero
  /** De dónde salió, si no se ve en la primera página de ninguna columna. */
  de: string
  a: string
  /** El SERVIDOR ya dijo que sí: sólo falta volver a leer. */
  confirmada?: boolean
}
type Mover = (tarjeta: TarjetaDelTablero, de: string, a: string, nombre: string) => void

const idDelMenu = (itemId: string) => `mover-${itemId}`
/** La tarjeta que se abrió. Al volver con «atrás» recibe el foco, y con él se desplazan hasta ella el tablero y su columna. */
let abierta: string | null = null
const idDe = (c: TarjetaDelTablero) => c.itemId ?? c.workOrderId
/** En «Cotizado» la tarjeta es el encargo entero: sus piezas en otra columna son esa misma. */
const esLaMisma = (a: TarjetaDelTablero, b: TarjetaDelTablero) =>
  a.workOrderId === b.workOrderId && (!a.itemId || !b.itemId || a.itemId === b.itemId)
const tiene = (cards: TarjetaDelTablero[], itemId: string | null) => cards.some(c => c.itemId === itemId)
/** Como las ordena el SERVIDOR: por entrega, sin fecha al final; el mismo día, el folio más nuevo; y las de un encargo, siempre igual. */
const enOrden = (a: TarjetaDelTablero, b: TarjetaDelTablero) =>
  (a.promisedOn ?? '9999').localeCompare(b.promisedOn ?? '9999') ||
  b.folio.localeCompare(a.folio, undefined, { numeric: true }) ||
  (a.itemId ?? '').localeCompare(b.itemId ?? '')

/**
 * Los encargos vivos por etapa. Columnas, orden y totales son del SERVIDOR; aquí sólo se adelanta lo que esta persona acaba de mover, encima de lo
 * leído y sin tocarlo: si no se pudo, basta con quitarlo.
 */
export function Tablero({ venueId, ajustes, onCrear }: { venueId: string; ajustes: AjustesVista; onCrear?: () => void }) {
  const { t } = useTranslation('workOrders')
  const { can } = useAccess()
  const { toast } = useToast()
  const [params, cambiar] = useParametros()
  const query = useWorkOrderBoard(venueId)
  const paginas = useLecturasViejas([...workOrderKeys.all(venueId), 'column'])
  // El tablero y lo de «Cargar más» llegan por separado: a medio releer, una tarjeta saldría dos veces o ninguna. Se cambia todo junto, al final.
  const otraPagina = useIsFetching({ queryKey: [...workOrderKeys.all(venueId), 'column'] }) > 0
  const releyendo = query.vieja || query.isRefetching || !!paginas.vieja || otraPagina
  const datos = useQuieto(query.data, releyendo)
  const accion = useWorkOrderAction(venueId)
  const [movidas, setMovidas] = useState<Record<string, Movida>>({})
  const ultimaMovida = useRef<string | null>(null)
  const tipo = useNavigationType()

  useEffect(() => {
    if (tipo === 'POP' && abierta) document.getElementById(abierta)?.focus()
    abierta = null
  }, [tipo])

  useEffect(() => {
    if (!releyendo)
      setMovidas(m =>
        Object.values(m).some(x => x.confirmada) ? Object.fromEntries(Object.entries(m).filter(([, x]) => !x.confirmada)) : m,
      )
  }, [releyendo, movidas])
  // La tarjeta cambió de lugar y con ella el botón que tenía el foco: sin esto, quien va con el teclado empieza otra vez desde arriba.
  useEffect(() => {
    if (!ultimaMovida.current || document.activeElement !== document.body) return
    document.getElementById(idDelMenu(ultimaMovida.current))?.focus({ preventScroll: true })
    if (document.activeElement !== document.body) ultimaMovida.current = null
  }, [movidas])

  if (!datos) return falloDeCarga(query) ? <NoCargo query={query} /> : <Cargando />

  const nombreDe = (c: ColumnaDelTablero) => c.name ?? t(`list.board.${c.key as 'quoted' | 'archived' | 'ready'}`)
  // Lo que ya se confirmó y ya se releyó viene en `datos`: contarlo otra vez haría brincar los totales.
  const pendientes = Object.values(movidas).filter(m => releyendo || !m.confirmada)
  const totalDe = ({ key, total }: ColumnaDelTablero) =>
    pendientes.reduce((suma, { tarjeta, de, a }) => {
      // Manda dónde la dejó la última lectura: si ya la trae en su columna nueva, ese total ya la cuenta.
      const desde = datos.columns.find(c => tiene(c.cards, tarjeta.itemId))?.key ?? de
      return suma + Number(a === key) - Number(desde === key)
    }, total)
  const columnas = datos.columns.filter(c => c.key !== 'archived' || totalDe(c) > 0)
  const etapas = datos.columns.flatMap(c => (c.name === null ? [] : [{ id: c.key, name: c.name }]))
  const elegida = columnas.find(c => c.key === params.get('column')) ?? columnas[0]

  /**
   * Se mueve en la pantalla y luego se pide. Un segundo toque no tiene dónde caer: la tarjeta cambia de columna en ese momento, con su menú, y sale con
   * «Mover a» apagado. Las demás sí se pueden mover mientras tanto.
   */
  const mover: Mover = async (tarjeta, de, a, nombre) => {
    const itemId = tarjeta.itemId!
    ultimaMovida.current = itemId
    // Se puede mover otra vez antes de que se relea: si ésta no se puede, regresa a donde la dejó la anterior.
    const antes: Movida | undefined = movidas[itemId]
    const movida: Movida = { tarjeta, de: antes?.de ?? de, a }
    setMovidas(m => ({ ...m, [itemId]: movida }))
    const quedo = () => {
      setMovidas(m => ({ ...m, [itemId]: { ...movida, confirmada: true } }))
      toast({ title: t('list.board.moved', { piece: tarjeta.title, to: nombre }) })
    }
    const noQuedo = (title: string, description: string) => {
      setMovidas(({ [itemId]: _, ...m }) => (antes ? { ...m, [itemId]: antes } : m))
      toast({ title, description, variant: 'destructive', duration: 10_000 })
    }
    // Si entró otra persona en este navegador tampoco se sabe, y no se averigua: la lectura ya sería a su nombre.
    const seAverigua = (error: unknown) => sinRespuestaClara(error) && !cambioLaCuenta(error)
    try {
      await accion.mutateAsync(async () => {
        try {
          return await moveWorkOrderItem(venueId, tarjeta.workOrderId, itemId, a)
        } catch (error) {
          if (!seAverigua(error)) throw error
          // Dónde quedó lo dice su encargo; el tablero sólo trae las primeras de cada columna. Si ya está ahí, es como si hubiera contestado.
          const ficha = await leerConPlazoTotal(config => getWorkOrder(venueId, tarjeta.workOrderId, config), 10_000)().catch(() => null)
          if (ficha?.items.some(p => p.id === itemId && (p.ready ? 'ready' : p.stageId) === a)) return ficha
          throw error
        }
      })
      quedo()
    } catch (error) {
      if (seAverigua(error)) return noQuedo(t('list.board.unknown', { piece: tarjeta.title }), t('list.board.check'))
      const { status, data } = (error as { response?: { status?: number; data?: { code?: unknown } } }).response ?? {}
      const viejo = status === 404 || data?.code === 'WORK_ORDER_STAGE_ARCHIVED'
      noQuedo(
        t(`list.board.${cambioLaCuenta(error) ? 'unknown' : 'notMoved'}`, { piece: tarjeta.title }),
        [motivoDelError(error), viejo && t('list.board.changed')].filter(Boolean).join(' '),
      )
    }
  }

  // Si sólo falta una columna, el tablero la espera: también se dice. A la altura de las pestañas: sobre el tablero taparía el total de una columna.
  const actualizando = (
    <Actualizando query={paginas.vieja ? paginas : { ...query, vieja: query.isRefetching }} flotante className="sm:-translate-y-full" />
  )
  if (datos.columns.every(c => c.total === 0))
    return (
      <>
        {actualizando}
        <AvisoDeCarga query={query} hayDatos />
        <SinEncargos venueId={venueId} texto={t('list.board.none')} sinDuda={ajustes.hasLive} onCrear={onCrear} />
      </>
    )

  return (
    <>
      {actualizando}
      <div className="flex flex-col gap-4">
        <AvisoDeCarga query={query} hayDatos />
        <Select value={elegida.key} onValueChange={column => cambiar({ column })}>
          <SelectTrigger aria-label={t('list.board.column')} className="h-11 md:hidden" data-tour="work-orders-board-column">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {columnas.map(c => (
              <SelectItem key={c.key} value={c.key}>
                <span className="break-words">{nombreDe(c)}</span>
                <span className="ml-2 tabular-nums text-muted-foreground">{totalDe(c)}</span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="flex gap-4 md:overflow-x-auto md:pb-2" data-tour="work-orders-board">
          {columnas.map(c => (
            <Columna
              key={c.key}
              venueId={venueId}
              columna={c}
              otras={datos.columns.filter(o => o !== c).flatMap(o => o.cards)}
              pageSize={datos.pageSize}
              nombre={nombreDe(c)}
              total={totalDe(c)}
              leido={query.dataUpdatedAt}
              releyendo={releyendo}
              movidas={pendientes}
              etapas={etapas}
              onMover={can('work-orders:manage') ? mover : undefined}
              className={c.key === elegida.key ? undefined : 'max-md:hidden'}
            />
          ))}
        </div>
      </div>
    </>
  )
}

/** Mientras se relee, lo último que se leyó completo. */
function useQuieto<T>(valor: T, releyendo: boolean): T {
  const [visto, setVisto] = useState(valor)
  if (!releyendo && visto !== valor) setVisto(valor)
  return releyendo ? visto : valor
}

function Columna({
  venueId,
  columna,
  otras,
  pageSize,
  nombre,
  total,
  leido,
  releyendo,
  movidas,
  etapas,
  onMover,
  className,
}: {
  venueId: string
  columna: ColumnaDelTablero
  /** Lo que el tablero trae en las demás columnas. */
  otras: TarjetaDelTablero[]
  pageSize: number
  nombre: string
  /** El del SERVIDOR, no las tarjetas que se ven. */
  total: number
  /** Cuándo se leyó el tablero. */
  leido: number
  releyendo: boolean
  movidas: Movida[]
  etapas: { id: string; name: string }[]
  onMover?: Mover
  className?: string
}) {
  const { t } = useTranslation('workOrders')
  const qc = useQueryClient()
  // La primera página viene en el tablero. Al volver de una ficha, las demás siguen en memoria.
  const [pedidas, setPedidas] = useState(() => !!qc.getQueryData(workOrderKeys.column(venueId, columna.key)))
  const mas = useWorkOrderColumn(venueId, columna.key, pageSize, pedidas)
  const paginas = useQuieto(mas.data?.pages, releyendo)
  const ultima = paginas?.[paginas.length - 1]
  // Otra persona agregó o movió algo entre una lectura y otra: el tablero se vuelve a leer, y así todos los totales son del mismo momento.
  const tableroViejo = !!ultima && !releyendo && mas.dataUpdatedAt > leido && ultima.total !== columna.total
  useEffect(() => {
    if (tableroViejo) marcarViejas(qc, { queryKey: workOrderKeys.board(venueId) })
  }, [tableroViejo, qc, venueId])

  // Si una viene dos veces gana la del tablero, también la que trae en otra columna.
  const enOtra = (c: TarjetaDelTablero) => otras.some(o => esLaMisma(o, c))
  const vistas = new Set<string>()
  let tarjetas = [...columna.cards, ...(paginas?.flatMap(p => p.cards).filter(c => !enOtra(c)) ?? [])].filter(
    c => !vistas.has(idDe(c)) && vistas.add(idDe(c)),
  )
  for (const { tarjeta, a } of movidas) {
    if (a !== columna.key) tarjetas = tarjetas.filter(c => c.itemId !== tarjeta.itemId)
    else if (!tiene(tarjetas, tarjeta.itemId)) {
      // Terminada deja de ir tarde. De regreso no se adivina: se queda como venía hasta que se relea.
      const when = columna.key === 'ready' && tarjeta.when === 'late' ? null : tarjeta.when
      const antesDe = tarjetas.findIndex(c => enOrden(c, tarjeta) > 0)
      const en = antesDe < 0 ? tarjetas.length : antesDe
      tarjetas = [...tarjetas.slice(0, en), { ...tarjeta, stageName: null, when }, ...tarjetas.slice(en)]
    }
  }

  const hayMas = pedidas && mas.data ? mas.hasNextPage : columna.total > columna.cards.length
  return (
    <section
      aria-label={nombre}
      className={cn(
        'flex w-full min-w-0 flex-col gap-3 rounded-2xl border border-input bg-muted/40 p-3 md:max-h-[max(24rem,calc(100svh-17rem))] md:w-72 md:shrink-0',
        className,
      )}
    >
      {/* En el teléfono el nombre y el total ya los dice el selector. */}
      <div className="flex shrink-0 items-start justify-between gap-2 px-1 max-md:hidden">
        <h2 className="min-w-0 break-words text-sm font-semibold">{nombre}</h2>
        <Badge variant="secondary" className="shrink-0 px-2 py-0.5 tabular-nums">
          {total}
        </Badge>
      </div>
      <ul className="flex flex-col gap-2 md:min-h-0 md:overflow-y-auto">
        {tarjetas.map(c => (
          <Tarjeta
            key={idDe(c)}
            tarjeta={c}
            columna={columna.key}
            movida={movidas.find(m => m.tarjeta.itemId === c.itemId)}
            etapas={etapas}
            onMover={onMover}
          />
        ))}
      </ul>
      {total === 0 && <p className="px-1 py-6 text-center text-sm text-muted-foreground">{t('list.board.nothing')}</p>}
      {falloDeCarga(mas) ? (
        <div role="alert" className="flex shrink-0 flex-wrap items-center justify-between gap-2 px-1 text-sm text-destructive">
          {t('list.error')}
          <BotonReintentar query={mas} />
        </div>
      ) : hayMas ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="shrink-0"
          disabled={mas.isFetching}
          onClick={() => (mas.data ? void mas.fetchNextPage({ cancelRefetch: false }) : setPedidas(true))}
          data-tour="work-orders-board-more"
        >
          {t(mas.isLoading || mas.isFetchingNextPage ? 'list.loading' : 'list.more')}
        </Button>
      ) : (
        // Ya no hay más páginas y faltan: se recorrieron mientras se leían. Volver a leer sí las trae.
        !releyendo &&
        !tableroViejo &&
        tarjetas.length < total && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="shrink-0"
            onClick={() => marcarViejas(qc, { queryKey: workOrderKeys.all(venueId) })}
          >
            {t('list.refresh')}
          </Button>
        )
      )}
    </section>
  )
}

function Tarjeta({
  tarjeta: c,
  columna,
  movida,
  etapas,
  onMover,
}: {
  tarjeta: TarjetaDelTablero
  columna: string
  movida?: Movida
  etapas: { id: string; name: string }[]
  onMover?: Mover
}) {
  const { t } = useTranslation('workOrders')
  const { fullBasePath } = useCurrentVenue()
  const cotizada = columna === 'quoted'
  const varias = c.pieces > 1
  const idDeLaFicha = `encargo-${idDe(c)}`
  return (
    <li className="relative flex flex-col gap-1 rounded-xl border border-input bg-card p-3 text-sm hover:bg-muted/50">
      <Link
        to={`${fullBasePath}/work-orders/${c.workOrderId}`}
        id={idDeLaFicha}
        onClick={e => {
          // El segundo toque de un doble toque en «Mover a» cae aquí, en la tarjeta que tapaba el menú: no la abre.
          if (e.detail > 1) e.preventDefault()
          else abierta = idDeLaFicha
        }}
        className="flex flex-col after:absolute after:inset-0 after:rounded-xl focus-visible:outline-hidden focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset"
      >
        <span className="text-xs text-muted-foreground">{c.folio}</span>
        <span className="break-words font-medium">
          {cotizada && varias ? t('list.andMore', { title: c.title, n: c.pieces - 1 }) : c.title}
        </span>
      </Link>
      <p className="break-words">{c.customerName}</p>
      {c.stageName && (
        <Badge variant="outline" className="w-fit max-w-full break-words">
          {c.stageName}
        </Badge>
      )}
      {!cotizada && varias && <p className="text-muted-foreground">{t('list.board.rest', { n: c.pieces - 1 })}</p>}
      {c.changePending && <p className="text-muted-foreground">{t('list.changePending')}</p>}
      {c.depositMissing && <p className="text-muted-foreground">{t('list.depositMissing')}</p>}
      <EntregaDelEncargo de={c} />
      {onMover && c.itemId && (
        <div className="relative z-10 mt-1 w-fit">
          <MoverA
            id={idDelMenu(c.itemId)}
            pieza={{ title: c.title, stageId: columna, ready: columna === 'ready' }}
            etapas={etapas}
            ocupado={!!movida && !movida.confirmada && t('list.board.moving')}
            onElegir={(a, nombre) => onMover(c, columna, a, nombre)}
          />
        </div>
      )}
    </li>
  )
}
