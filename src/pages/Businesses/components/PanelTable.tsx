import { Fragment, memo, useDeferredValue, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronRight, Search } from 'lucide-react'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useAuth } from '@/context/AuthContext'
import { cn } from '@/lib/utils'
import type { Cifras, PanelDeNegocios, RenglonDeSucursal } from '@/services/businessPanel.service'
import type { FormatosDelPanel } from '../formatosDelPanel'
import { esAjena, faltanDe, negocioDe, ordenarYBuscar, porAbrirLlamadas, renglonesPorNegocio, type OrdenDeSucursales } from '../panelData'
import type { VistaDelPanel } from '../vistaDelPanel'
import { PanelChange, PanelMissing } from './PanelChange'
import { NUMERO, PanelRow, TOCABLE } from './PanelRow'
import { VenueLink, type AbrirSucursal } from './VenueLink'

export interface ListaDelPanel extends Pick<VistaDelPanel, 'vista' | 'orden' | 'abiertos'> {
  texto: string
}

const ORDENES: OrdenDeSucursales[] = ['sales', 'change', 'lastSale']
const PESTANA =
  'min-h-10 flex-1 rounded-full border-0 px-4 data-[state=active]:bg-foreground data-[state=active]:text-background md:min-h-8 md:flex-none'

/** La más reciente de sus sucursales; si a una no se le pudo leer, no se sabe. */
function ultimaDelNegocio(venues: RenglonDeSucursal[]): Pick<RenglonDeSucursal, 'lastSaleAt' | 'timezone'> {
  return (
    venues.find(v => v.lastSaleAt === undefined) ??
    venues.reduce<RenglonDeSucursal | null>((a, b) => (a && (a.lastSaleAt ?? '') >= (b.lastSaleAt ?? '') ? a : b), null) ?? {
      lastSaleAt: null,
      timezone: '',
    }
  )
}

/** Los renglones. Aparte y con `memo`: con 500 sucursales, teclear en el buscador no los espera. */
const Renglones = memo(function Renglones({
  panel,
  f,
  agrupada,
  orden,
  avisadasArriba,
  buscado,
  abiertos,
  onLista,
  onOpenVenue,
}: {
  panel: PanelDeNegocios
  f: FormatosDelPanel
  agrupada: boolean
  orden: OrdenDeSucursales
  avisadasArriba: boolean
  buscado: string
  abiertos: string[]
  onLista: (cambio: Partial<ListaDelPanel>) => void
  onOpenVenue?: AbrirSucursal
}) {
  const { t } = useTranslation('businesses')
  const { user } = useAuth()
  const negocios = agrupada ? renglonesPorNegocio(panel) : []
  const avisos = panel.alerts?.items ?? []
  // Las del aviso agrupado, en su orden: el SERVIDOR sabe cuáles son, y no siempre son las de la última venta más vieja.
  const avisadas = avisadasArriba ? avisos.flatMap(a => (a.type === 'MANY_NO_SALES' ? a.venues : [])) : []
  const lugar = new Map(avisadas.map((v, i) => [v.venueId, i]))
  const lugarDe = (v: RenglonDeSucursal) => lugar.get(v.venueId) ?? avisadas.length
  const sueltas = agrupada ? [] : ordenarYBuscar(panel.venues, orden, buscado).sort((a, b) => lugarDe(a) - lugarDe(b))
  const porAbrir = agrupada ? [] : porAbrirLlamadas(panel.venues, buscado)
  const sinVentasDesde = new Map([...avisos.filter(a => a.type === 'NO_SALES'), ...avisadas].map(v => [v.venueId, v.since]))

  // Cada moneda tiene su escala.
  const topes = new Map<string, number>()
  for (const r of agrupada ? negocios : panel.venues) {
    topes.set(r.currency, Math.max(topes.get(r.currency) ?? 0, r.current?.netSales ?? 0))
  }
  const sinCobrar = (c: Cifras | null, moneda: string) => !!c?.unpaid && t('performance.unpaid', { monto: f.dinero(c.unpaid, moneda) })

  // Su puesto sólo distingue algo cuando también hay suyas.
  const haySuyas = panel.venues.some(v => !esAjena(panel, v.venueId))

  const sucursal = (v: RenglonDeSucursal, hija: boolean) => {
    const desde = sinVentasDesde.get(v.venueId)
    const ajena = esAjena(panel, v.venueId)
    const puesto = ajena && haySuyas && user?.venues.find(s => s.id === v.venueId)?.roleDisplayName
    return (
      <PanelRow
        key={v.venueId}
        f={f}
        nivel={hija ? 'hija' : 'suelta'}
        nombre={
          <VenueLink
            venue={v}
            destino="inicio"
            ajena={ajena}
            sinLiga={<span>{v.name}</span>}
            onOpenVenue={onOpenVenue}
            className={cn(TOCABLE, 'hover:underline')}
          >
            {v.name}
          </VenueLink>
        }
        etiqueta={v.state === 'closed' ? t('table.closed') : v.state === 'suspended' ? t('table.suspended') : null}
        aviso={desde && t('table.noSalesSince', { desde: f.desde(desde, v.timezone) })}
        detalle={[
          !hija && negocioDe(panel, v.organizationId),
          !!puesto && t('table.yourRole', { puesto }),
          sinCobrar(v.current, v.currency),
        ]}
        currency={v.currency}
        current={v.current}
        compare={v.compare}
        ultima={f.ultimaVenta(v)}
        tope={topes.get(v.currency) ?? 0}
      />
    )
  }
  const nota = (texto: string, clase?: string) => (
    <tr role="row" className="block border-t border-border md:table-row">
      <td role="cell" colSpan={6} className={cn('block py-3 text-muted-foreground md:table-cell', clase)}>
        {texto}
      </td>
    </tr>
  )

  return (
    <table role="table" className="block w-full text-sm md:table">
      <thead role="rowgroup" className="sr-only md:not-sr-only md:table-header-group">
        <tr role="row" className="text-xs text-muted-foreground">
          {[
            t(agrupada ? 'table.business' : 'table.venue'),
            t('performance.netSales'),
            t('table.change'),
            t('performance.transactions'),
            t('performance.averageSale'),
            t('table.lastSale'),
          ].map((titulo, i) => (
            <th
              key={titulo}
              role="columnheader"
              scope="col"
              className={cn('whitespace-nowrap pb-2 font-normal', i > 0 && 'px-3', i > 2 ? 'text-right' : 'text-left', i === 5 && 'pr-0')}
            >
              {titulo}
            </th>
          ))}
        </tr>
      </thead>
      <tbody role="rowgroup" className="block md:table-row-group">
        {agrupada
          ? negocios.map(n => {
              const llave = `${n.organizationId}:${n.currency}`
              const abierto = abiertos.includes(llave)
              return (
                <Fragment key={llave}>
                  <PanelRow
                    f={f}
                    nivel="negocio"
                    nombre={
                      <button
                        type="button"
                        aria-expanded={abierto}
                        onClick={() => onLista({ abiertos: abierto ? abiertos.filter(a => a !== llave) : [...abiertos, llave] })}
                        className={cn(TOCABLE, 'flex cursor-pointer items-center gap-2')}
                      >
                        <ChevronRight aria-hidden className={cn('h-4 w-4 shrink-0 transition-transform', abierto && 'rotate-90')} />
                        {n.name}
                      </button>
                    }
                    detalle={[
                      n.venues.length > 0 && t('table.venues', { count: n.venues.length }),
                      n.porAbrir > 0 && t('table.toOpen', { count: n.porAbrir }),
                      sinCobrar(n.current, n.currency),
                    ]}
                    currency={n.currency}
                    current={n.current}
                    compare={n.compare}
                    ultima={f.ultimaVenta(ultimaDelNegocio(n.venues))}
                    tope={topes.get(n.currency) ?? 0}
                  />
                  {abierto && ordenarYBuscar(n.venues, 'sales', '').map(v => sucursal(v, true))}
                  {abierto && n.porAbrir > 0 && nota(t('table.venuesToOpen', { count: n.porAbrir }), 'pl-6')}
                </Fragment>
              )
            })
          : sueltas.map(v => sucursal(v, false))}
        {porAbrir.length > 0 &&
          nota(
            buscado && porAbrir.length <= 3
              ? t('table.venuesToOpenNamed', { nombres: f.lista(porAbrir.map(v => v.name)) })
              : t('table.venuesToOpen', { count: porAbrir.length }),
          )}
        {buscado && !agrupada && !sueltas.length && !porAbrir.length && nota(t('table.noMatch'))}
      </tbody>
      {/* Buscando, el total de todas no es el de lo que se ve. En el teléfono ya está arriba. */}
      {(agrupada || !buscado) && (
        <tfoot role="rowgroup" className="hidden font-semibold md:table-footer-group">
          {panel.totals.map(({ currency, current, compare }) => (
            <tr key={currency} role="row" className="border-t border-foreground">
              <th scope="row" role="rowheader" className="py-3 text-left">
                {t('table.total')} <PanelMissing panel={panel} currency={currency} f={f} />
              </th>
              <td role="cell" className="whitespace-nowrap px-3 tabular-nums">
                {current ? f.dinero(current.netSales, currency) : t('nd')}
              </td>
              <td role="cell" className="px-3">
                <PanelChange actual={current?.netSales} anterior={compare?.netSales} oculta={faltanDe(panel, currency).length > 0} />
              </td>
              <td role="cell" className={NUMERO}>
                {current ? f.numero(current.transactions) : '—'}
              </td>
              <td role="cell" className={NUMERO}>
                {current ? f.dinero(current.averageSale, currency) : '—'}
              </td>
              <td role="cell" />
            </tr>
          ))}
        </tfoot>
      )}
    </table>
  )
})

export function PanelTable({
  panel,
  f,
  porNegocio,
  lista,
  avisadasArriba,
  onLista,
  onOpenVenue,
  innerRef,
}: {
  panel: PanelDeNegocios
  f: FormatosDelPanel
  /** Con un solo negocio no hay qué agrupar: directo a sus sucursales. */
  porNegocio: boolean
  lista: ListaDelPanel
  /** Las del aviso «N sucursales sin vender», arriba y con su hora. */
  avisadasArriba: boolean
  onLista: (cambio: Partial<ListaDelPanel>) => void
  onOpenVenue?: AbrirSucursal
  innerRef?: RefObject<HTMLDivElement>
}) {
  const { t } = useTranslation('businesses')
  const agrupada = porNegocio && lista.vista === 'negocio'
  // La casilla escribe al momento; los renglones la siguen en cuanto pueden.
  const buscado = useDeferredValue(lista.texto.trim())

  const contenido = (
    <>
      {!agrupada && (
        <div className="mb-3 flex flex-col gap-2 md:flex-row">
          <div className="relative md:max-w-xs md:flex-1">
            <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              aria-label={t('table.search')}
              placeholder={t('table.search')}
              value={lista.texto}
              onChange={e => onLista({ texto: e.target.value })}
              className="h-10 rounded-full pl-9 md:h-9"
            />
          </div>
          <Select value={lista.orden} onValueChange={orden => onLista({ orden: orden as OrdenDeSucursales })}>
            <SelectTrigger aria-label={t('table.sort')} className="h-10 rounded-full px-4 md:h-9 md:w-auto md:gap-2">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ORDENES.map(o => (
                <SelectItem key={o} value={o} className="min-h-10 md:min-h-0">
                  {t(`table.sortBy.${o}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      <div className="@container">
        <Renglones
          panel={panel}
          f={f}
          agrupada={agrupada}
          orden={lista.orden}
          avisadasArriba={avisadasArriba}
          buscado={buscado}
          abiertos={lista.abiertos}
          onLista={onLista}
          onOpenVenue={onOpenVenue}
        />
      </div>
      {panel.withoutPlan && (
        <p className="border-t border-border pt-3 text-sm text-muted-foreground">
          {t('table.withoutPlan', { count: panel.withoutPlan.venues })}
        </p>
      )}
    </>
  )

  const titulo = (
    <h2 id="panel-negocios" className="font-semibold">
      {/* `managed` no cambia con el filtro: con una que no es suya, no todos son sus negocios. */}
      {t(porNegocio && !panel.managed ? 'table.titleAll' : 'table.titleOne')}
    </h2>
  )
  return (
    <Card
      ref={innerRef}
      tabIndex={-1}
      role="region"
      aria-labelledby="panel-negocios"
      data-tour="panel-negocios"
      className="scroll-mt-20 rounded-2xl border-input p-4 focus:outline-hidden md:p-5"
    >
      {porNegocio ? (
        <Tabs value={lista.vista} onValueChange={vista => onLista({ vista: vista as ListaDelPanel['vista'] })}>
          <div className="mb-3 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            {titulo}
            <TabsList className="h-auto rounded-full border border-border bg-muted/60 p-1">
              <TabsTrigger value="negocio" className={PESTANA}>
                {t('table.byBusiness')}
              </TabsTrigger>
              <TabsTrigger value="lista" className={PESTANA}>
                {t('table.flat')}
              </TabsTrigger>
            </TabsList>
          </div>
          <TabsContent value={lista.vista} className="mt-0">
            {contenido}
          </TabsContent>
        </Tabs>
      ) : (
        <>
          <div className="mb-3">{titulo}</div>
          {contenido}
        </>
      )}
    </Card>
  )
}
