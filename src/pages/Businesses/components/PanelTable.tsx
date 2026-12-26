import { Fragment, useState, type ReactNode, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronRight, Search, TriangleAlert } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'
import type { Cifras, PanelDeNegocios, RenglonDeSucursal } from '@/services/businessPanel.service'
import type { FormatosDelPanel } from '../formatosDelPanel'
import { ordenarYBuscar, renglonesPorNegocio, type OrdenDeSucursales } from '../panelData'
import { PanelChange, PanelMissing } from './PanelChange'
import { VenueLink, type AbrirSucursal } from './VenueLink'

export interface ListaDelPanel {
  vista: 'negocio' | 'lista'
  orden: OrdenDeSucursales
  texto: string
}

const ORDENES: OrdenDeSucursales[] = ['sales', 'change', 'lastSale']
const PESTANA =
  'min-h-10 flex-1 rounded-full border-0 px-4 data-[state=active]:bg-foreground data-[state=active]:text-background md:min-h-8 md:flex-none'
const NUMERO = 'hidden whitespace-nowrap px-3 text-right tabular-nums md:table-cell'
// Lo que se toca es el renglón entero en el teléfono y la celda del nombre en la computadora.
const TOCABLE =
  'text-left after:absolute after:inset-0 focus-visible:outline-hidden focus-visible:after:ring-2 focus-visible:after:ring-ring'

/**
 * Un renglón: de tabla en la computadora y tarjeta bajo 768 px, con el mismo marcado (los `role` conservan la tabla para un lector de
 * pantalla aunque el CSS le quite el `display`).
 */
function Fila({
  nombre,
  etiqueta,
  aviso,
  detalle,
  currency,
  current,
  compare,
  ultima,
  tope,
  nivel,
  f,
}: {
  nombre: ReactNode
  etiqueta?: string | null
  aviso?: string | null
  detalle: (string | null | false)[]
  currency: string
  current: Cifras | null
  compare: Cifras | null
  ultima: string
  /** La cifra que llena la barra. */
  tope: number
  /** Un negocio, una sucursal dentro del suyo, o una de la lista. */
  nivel: 'negocio' | 'hija' | 'suelta'
  f: FormatosDelPanel
}) {
  const { t } = useTranslation('businesses')
  const hija = nivel === 'hija'
  const siempre = detalle.filter(Boolean).join(' · ')
  // Las columnas que no caben en el teléfono; las de un negocio se ven al abrirlo.
  const enElTelefono =
    nivel === 'negocio'
      ? ''
      : [current && t('table.transactions', { count: current.transactions }), ultima.replaceAll(' ', '\u00a0')].filter(Boolean).join(' · ')
  return (
    <tr
      role="row"
      className={cn(
        'relative grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 border-t border-border py-3 md:table-row',
        hija && 'pl-6',
      )}
    >
      <th
        scope="row"
        role="rowheader"
        className={cn('contents text-left font-normal md:relative md:table-cell md:py-3', hija && 'md:pl-6')}
      >
        <div className={cn('order-1 flex min-w-0 flex-wrap items-center gap-x-2 wrap-anywhere', !hija && 'font-semibold')}>
          {nombre}
          {etiqueta && (
            <Badge variant="outline" className="px-2 py-0 font-normal">
              {etiqueta}
            </Badge>
          )}
        </div>
        <div className={cn('order-3 text-xs text-muted-foreground', nivel === 'negocio' && 'pl-6')}>
          {aviso && (
            <p className="flex items-start gap-1 font-medium text-destructive">
              <TriangleAlert aria-hidden className="mt-0.5 h-3 w-3 shrink-0" />
              {aviso}
            </p>
          )}
          {siempre}
          {enElTelefono && <span className="md:hidden">{`${siempre && ' · '}${enElTelefono}`}</span>}
        </div>
      </th>
      <td role="cell" className="contents md:table-cell md:px-3">
        <div className={cn('order-2 whitespace-nowrap text-right tabular-nums md:text-left', !hija && 'font-semibold')}>
          {current ? f.dinero(current.netSales, currency) : t('nd')}
        </div>
        <div aria-hidden className="order-5 col-span-2 mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted">
          <div
            className={cn('h-full rounded-full', hija ? 'bg-muted-foreground' : 'bg-primary')}
            style={{ width: `${tope > 0 ? Math.max(0, ((current?.netSales ?? 0) / tope) * 100) : 0}%` }}
          />
        </div>
      </td>
      <td role="cell" className="order-4 justify-self-end whitespace-nowrap md:table-cell md:px-3">
        <PanelChange actual={current?.netSales} anterior={compare?.netSales} />
      </td>
      <td role="cell" className={NUMERO}>
        {current ? f.numero(current.transactions) : '—'}
      </td>
      <td role="cell" className={NUMERO}>
        {current ? f.dinero(current.averageSale, currency) : '—'}
      </td>
      <td role="cell" className={cn(NUMERO, 'pr-0')}>
        {ultima}
      </td>
    </tr>
  )
}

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

export function PanelTable({
  panel,
  f,
  porNegocio,
  lista,
  onLista,
  onOpenVenue,
  innerRef,
}: {
  panel: PanelDeNegocios
  f: FormatosDelPanel
  /** Con un solo negocio no hay qué agrupar: directo a sus sucursales. */
  porNegocio: boolean
  lista: ListaDelPanel
  onLista: (cambio: Partial<ListaDelPanel>) => void
  onOpenVenue?: AbrirSucursal
  innerRef?: RefObject<HTMLDivElement>
}) {
  const { t } = useTranslation('businesses')
  const [abiertos, setAbiertos] = useState<string[]>([])
  const agrupada = porNegocio && lista.vista === 'negocio'
  const negocios = porNegocio ? renglonesPorNegocio(panel) : []
  const sueltas = agrupada ? [] : ordenarYBuscar(panel.venues, lista.orden, lista.texto)
  const porAbrir = panel.venues.filter(v => v.state === 'never_sold').length
  const sinVentasDesde = new Map(panel.alerts?.items.flatMap(a => (a.type === 'NO_SALES' ? [[a.venueId, a.since] as const] : [])))

  // Cada moneda tiene su escala.
  const topes = new Map<string, number>()
  for (const r of agrupada ? negocios : panel.venues) {
    topes.set(r.currency, Math.max(topes.get(r.currency) ?? 0, r.current?.netSales ?? 0))
  }
  const sinCobrar = (c: Cifras | null, moneda: string) => !!c?.unpaid && t('performance.unpaid', { monto: f.dinero(c.unpaid, moneda) })

  const sucursal = (v: RenglonDeSucursal, hija: boolean) => {
    const desde = sinVentasDesde.get(v.venueId)
    return (
      <Fila
        key={v.venueId}
        f={f}
        nivel={hija ? 'hija' : 'suelta'}
        nombre={
          v.state === 'closed' ? (
            <span>{v.name}</span>
          ) : (
            <VenueLink venue={v} destino="inicio" onOpenVenue={onOpenVenue} className={cn(TOCABLE, 'hover:underline')}>
              {v.name}
            </VenueLink>
          )
        }
        etiqueta={v.state === 'closed' ? t('table.closed') : v.state === 'suspended' ? t('table.suspended') : null}
        aviso={desde && t('table.noSalesSince', { desde: f.desde(desde, v.timezone) })}
        detalle={[
          porNegocio && !hija && (panel.organizations.find(o => o.id === v.organizationId)?.name ?? null),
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
                    <Fila
                      f={f}
                      nivel="negocio"
                      nombre={
                        <button
                          type="button"
                          aria-expanded={abierto}
                          onClick={() => setAbiertos(abierto ? abiertos.filter(a => a !== llave) : [...abiertos, llave])}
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
          {!agrupada && lista.texto.trim() && !sueltas.length && nota(t('table.noMatch'))}
          {!agrupada && !lista.texto.trim() && porAbrir > 0 && nota(t('table.venuesToOpen', { count: porAbrir }))}
        </tbody>
        {/* Buscando, el total de todas no es el de lo que se ve. En el teléfono ya está arriba. */}
        {(agrupada || !lista.texto.trim()) && (
          <tfoot role="rowgroup" className="hidden font-semibold md:table-footer-group">
            {panel.totals.map(({ currency, current, compare }) => {
              const falta = panel.venues.some(v => v.currency === currency && panel.incomplete.includes(v.venueId))
              return (
                <tr key={currency} role="row" className="border-t border-foreground">
                  <th scope="row" role="rowheader" className="py-3 text-left">
                    {t('table.total')} <PanelMissing panel={panel} currency={currency} f={f} />
                  </th>
                  <td role="cell" className="whitespace-nowrap px-3 tabular-nums">
                    {current ? f.dinero(current.netSales, currency) : t('nd')}
                  </td>
                  <td role="cell" className="px-3">
                    <PanelChange actual={current?.netSales} anterior={compare?.netSales} oculta={falta} />
                  </td>
                  <td role="cell" className={NUMERO}>
                    {current ? f.numero(current.transactions) : '—'}
                  </td>
                  <td role="cell" className={NUMERO}>
                    {current ? f.dinero(current.averageSale, currency) : '—'}
                  </td>
                  <td role="cell" />
                </tr>
              )
            })}
          </tfoot>
        )}
      </table>
    </>
  )

  const titulo = (
    <h2 id="panel-negocios" className="font-semibold">
      {t(porNegocio ? 'table.titleAll' : 'table.titleOne')}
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
