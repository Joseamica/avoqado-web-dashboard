import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { Search, X } from 'lucide-react'
import { Actualizando, AvisoDeCarga } from '@/components/AvisoDeCarga'
import { FilterPill } from '@/components/filters/FilterPill'
import { SingleSelectFilterContent } from '@/components/filters/SingleSelectFilterContent'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useWorkOrderList } from '@/hooks/use-work-orders'
import { falloDeCarga } from '@/lib/falloDeCarga'
import { cn } from '@/lib/utils'
import type { AjustesVista, RenglonDeLista, VistaDeLista } from '@/types/workOrder'
import { Currency } from '@/utils/currency'
import { estadoDe } from '../acciones'
import { EntregaDelEncargo } from '../components/EntregaDelEncargo'
import { LoQueDebe } from '../components/LoQueDebe'
import { Cargando, NoCargo, SinEncargos } from '../components/SinEncargos'
import { loQueSeBusca, MAX_BUSQUEDA, useFiltrosDesdeLaDireccion, VISTAS } from './filtrosDesdeLaDireccion'

/** El mismo reparto en el encabezado y en cada renglón. En el teléfono cada renglón es una tarjeta y no hay encabezado. */
const REPARTO = 'md:grid-cols-[5rem_minmax(0,1fr)_minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)_7rem]'

/** Los encargos de la sucursal. Filtrar, buscar, ordenar y contar lo hace el SERVIDOR. `onCrear`: sin él no se ofrece crear. */
export function ListaDeEncargos({ venueId, ajustes, onCrear }: { venueId: string; ajustes: AjustesVista; onCrear?: () => void }) {
  const { t } = useTranslation(['workOrders', 'common'])
  const [filtros, cambiar] = useFiltrosDesdeLaDireccion(ajustes.stages)
  const { view, stageId, q } = filtros
  const query = useWorkOrderList(venueId, filtros)
  const fallo = falloDeCarga(query)
  /** Lo que se ve es de los filtros de antes, mientras llegan los nuevos. Si ya no van a llegar, no se enseña como si fuera de éstos. */
  const deAntes = query.isPlaceholderData
  const paginas = deAntes && fallo ? undefined : query.data?.pages
  const ultima = paginas?.[paginas.length - 1]
  const cuantos: Partial<Record<VistaDeLista, number>> = ultima?.counts ?? {}
  // Si alguien crea uno entre una página y otra, el último de la primera vuelve a salir en la segunda.
  const filas = useMemo(() => [...new Map(paginas?.flatMap(p => p.items).map(e => [e.id, e])).values()], [paginas])
  const etapa = ajustes.stages.find(e => e.id === stageId)
  const enOtroLado = view !== 'all' || !!stageId
  const cargando = !ultima || (deAntes && filas.length === 0)

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label={t('list.views.label')} className="flex flex-wrap gap-2">
          {VISTAS.map(v => (
            <Button
              key={v}
              type="button"
              variant="outline"
              size="sm"
              aria-pressed={v === view}
              className={cn(
                'rounded-full',
                v === view && 'border-transparent bg-foreground text-background hover:bg-foreground/90 hover:text-background',
              )}
              onClick={() => cambiar({ view: v })}
              data-tour={`work-orders-view-${v}`}
            >
              {t(`list.views.${v}`)}
              {cuantos[v] !== undefined && ` ${cuantos[v]}`}
            </Button>
          ))}
        </div>
        {ajustes.stages.length > 0 && (
          <FilterPill label={t('list.stage')} activeValue={etapa?.name} onClear={() => cambiar({ stageId: undefined })}>
            <SingleSelectFilterContent
              title={t('list.stage')}
              options={ajustes.stages.map(e => ({ value: e.id, label: e.name }))}
              selectedValue={stageId ?? null}
              onSelect={elegida => cambiar({ stageId: elegida })}
            />
          </FilterPill>
        )}
        <Buscador q={q ?? ''} onBuscar={texto => cambiar({ q: texto })} etiqueta={t('list.search.label', { noun: ajustes.itemNoun })} />
      </div>

      <div>
        {!cargando && <Actualizando query={{ ...query, vieja: query.isRefetching }} flotante />}
        <div className="flex flex-col gap-4">
          {ultima && !query.isFetchNextPageError && <AvisoDeCarga query={query} hayDatos />}
          {cargando ? (
            fallo ? (
              <NoCargo query={query} />
            ) : (
              <Cargando />
            )
          ) : ultima.total === 0 ? (
            <SinEncargos
              venueId={venueId}
              texto={
                q
                  ? t('list.empty.search', { q })
                  : t('list.empty.filter', { where: [t(`list.views.${view}`), etapa?.name].filter(Boolean).join(' · ') })
              }
              sinDuda={ajustes.hasLive || !!q || !!stageId}
              salida={
                q && enOtroLado
                  ? { texto: t('list.empty.searchAll'), onClick: () => cambiar({ view: 'all', stageId: undefined }) }
                  : { texto: t('list.empty.seeAll'), onClick: () => cambiar({ view: 'all', stageId: undefined, q: undefined }) }
              }
              onCrear={onCrear}
            />
          ) : (
            <>
              {view === 'owed' && ultima.owedTotal !== undefined && (
                <p className={cn('text-lg font-semibold tabular-nums', deAntes && 'opacity-60')} aria-busy={deAntes}>
                  {t('list.owedTotal', { amount: Currency(ultima.owedTotal) })}
                </p>
              )}
              <div className={cn('overflow-hidden rounded-2xl border border-input bg-card', deAntes && 'opacity-60')} aria-busy={deAntes}>
                <div
                  aria-hidden="true"
                  className={cn(
                    'hidden gap-x-4 border-b border-border px-4 py-2 text-xs font-medium text-muted-foreground md:grid',
                    REPARTO,
                  )}
                >
                  {(['folio', 'customer', 'title', 'delivery', 'status'] as const).map(c => (
                    <span key={c}>{t(`list.columns.${c}`)}</span>
                  ))}
                  <span className="text-right">{t('list.columns.total')}</span>
                </div>
                <ul className="divide-y divide-border">
                  {filas.map(e => (
                    <Renglon key={e.id} encargo={e} />
                  ))}
                </ul>
              </div>
              {query.isFetchNextPageError && <AvisoDeCarga query={query} hayDatos />}
              {!deAntes && (
                <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
                  <span role="status">{t('list.showing', { shown: filas.length, total: ultima.total })}</span>
                  {query.isFetchNextPageError ? null : query.hasNextPage ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={query.isFetching}
                      // Sin esto, un segundo toque corta la que va en camino y pide otra.
                      onClick={() => void query.fetchNextPage({ cancelRefetch: false })}
                      data-tour="work-orders-more"
                    >
                      {t(query.isFetchingNextPage ? 'list.loading' : 'list.more')}
                    </Button>
                  ) : (
                    // Ya no hay más páginas y faltan: se recorrieron mientras se leían. Volver a leer sí los trae.
                    filas.length < ultima.total && (
                      <Button type="button" variant="outline" size="sm" disabled={query.isFetching} onClick={() => void query.refetch()}>
                        {t('list.refresh')}
                      </Button>
                    )
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}

function Renglon({ encargo: e }: { encargo: RenglonDeLista }) {
  const { t } = useTranslation('workOrders')
  const { fullBasePath } = useCurrentVenue()
  const aprobado = e.status === 'ACCEPTED'
  const listo = aprobado && e.ready === e.pieces
  // La misma palabra que en su ficha. Un cotizado no: la lista no trae si ya se mandó o si venció.
  const estado =
    e.status !== 'QUOTED' &&
    estadoDe({ status: e.status, agreed: {}, pending: null, draft: e.changePending ? {} : null, items: [{ ready: listo }] })
  return (
    <li
      className={cn(
        'relative grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 px-4 py-3 text-sm hover:bg-muted/50 md:items-center',
        REPARTO,
      )}
    >
      <Link
        to={`${fullBasePath}/work-orders/${e.id}`}
        className="font-medium after:absolute after:inset-0 focus-visible:outline-hidden focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset"
      >
        {e.folio}
      </Link>
      <span className="text-right font-medium tabular-nums md:order-last">{Currency(e.total)}</span>
      <span className="col-span-2 break-words md:col-span-1">{e.customerName}</span>
      <span className="col-span-2 break-words text-muted-foreground md:col-span-1 md:text-foreground">
        {e.pieces > 1 ? t('list.andMore', { title: e.title, n: e.pieces - 1 }) : e.title}
      </span>
      <EntregaDelEncargo de={e} className="col-span-2 md:col-span-1" />
      <div className="col-span-2 flex flex-wrap items-center gap-x-2 gap-y-1 md:col-span-1">
        <Badge variant={estado === 'ready' ? 'default' : 'secondary'}>{t(estado ? `detail.status.${estado}` : 'list.board.quoted')}</Badge>
        {aprobado && !listo && e.ready > 0 && (
          <span className="text-xs text-muted-foreground">{t('detail.pieces.progress', { ready: e.ready, total: e.pieces })}</span>
        )}
        {e.depositMissing && <span className="text-xs text-muted-foreground">{t('list.depositMissing')}</span>}
      </div>
      {/* En su propio renglón, debajo del total: no cabe en su columna ni abre otra. */}
      {e.status === 'DELIVERED' && !!e.remaining && (
        <LoQueDebe remaining={e.remaining} dueOn={e.dueOn} className="col-span-full md:order-last md:text-right" />
      )}
    </li>
  )
}

/** Se escribe aquí y sale de aquí 300 ms después de la última letra: la lista no se vuelve a pintar con cada una. */
function Buscador({ q, onBuscar, etiqueta }: { q: string; onBuscar: (q: string | undefined) => void; etiqueta: string }) {
  const { t } = useTranslation('workOrders')
  const [texto, setTexto] = useState(q)
  /** Quién lo abrió o lo cerró: si fue la persona, el foco va ahí; si venía en la dirección, no se le quita a nadie. */
  const [abierto, setAbierto] = useState<'por ella' | 'por la dirección' | 'lo cerró' | null>(q ? 'por la dirección' : null)
  const enviada = useRef(q)
  const espera = useRef<ReturnType<typeof setTimeout>>()
  // El de ahora: si tocó una vista mientras tanto, el de cuando empezó a escribir la quitaría.
  const buscar = useRef(onBuscar)
  buscar.current = onBuscar
  useEffect(() => () => clearTimeout(espera.current), [])
  // Cambió por fuera (el menú, «Ver todos»). Lo que salió de aquí no se vuelve a poner: pisaría la letra que acaba de escribir.
  useEffect(() => {
    if (q === enviada.current) return
    enviada.current = q
    clearTimeout(espera.current)
    setTexto(q)
    setAbierto(antes => (q ? (antes === 'por ella' ? antes : 'por la dirección') : null))
  }, [q])

  const mandar = (valor: string) => {
    enviada.current = valor
    buscar.current(valor || undefined)
  }
  const cerrar = () => {
    clearTimeout(espera.current)
    setTexto('')
    setAbierto('lo cerró')
    mandar('')
  }
  if (abierto !== 'por ella' && abierto !== 'por la dirección')
    return (
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-8 w-8 cursor-pointer rounded-full"
        aria-label={t('list.search.open')}
        autoFocus={abierto === 'lo cerró'}
        onClick={() => setAbierto('por ella')}
        data-tour="work-orders-search-open"
      >
        <Search className="h-4 w-4" aria-hidden="true" />
      </Button>
    )
  return (
    <div className="flex w-full items-center gap-1 animate-in fade-in slide-in-from-left-2 duration-200 sm:w-auto">
      <div className="relative min-w-0 flex-1">
        <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input
          aria-label={etiqueta}
          placeholder={etiqueta}
          maxLength={MAX_BUSQUEDA}
          value={texto}
          autoFocus={abierto === 'por ella'}
          onChange={e => {
            const valor = e.target.value
            setTexto(valor)
            clearTimeout(espera.current)
            espera.current = setTimeout(() => mandar(loQueSeBusca(valor)), 300)
          }}
          onKeyDown={e => e.key === 'Escape' && cerrar()}
          className="h-8 w-full rounded-full pl-8 text-sm sm:w-72"
          data-tour="work-orders-search"
        />
      </div>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-8 w-8 cursor-pointer rounded-full"
        aria-label={t('list.search.clear')}
        onClick={cerrar}
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </Button>
    </div>
  )
}
