/** Lo que hay que revisar de ayer, en «Necesita tu atención» (hz:fefe1a4f:D11). */
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '@/i18n'
import enCortes from '@/locales/en/shifts.json'
import type { PanelAlert, PanelDeNegocios, PanelReview, PanelReviewItem, RenglonDeSucursal } from '@/services/businessPanel.service'
import { PanelAlerts } from '../components/PanelAlerts'
import { useFormatosDelPanel } from '../formatosDelPanel'

const m = vi.hoisted(() => ({ oferta: vi.fn() }))
vi.mock('@/services/planOffer.service', () => ({ planOfferService: { get: m.oferta } }))
vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    getVenueBySlug: (slug: string) => ({ slug }),
    getVenueBasePath: (v: { slug: string }) => `/venues/${v.slug}`,
  }),
}))

const sucursal = (slug: string, o: Partial<RenglonDeSucursal> = {}) =>
  ({
    venueId: `id-${slug}`,
    slug,
    name: slug[0].toUpperCase() + slug.slice(1),
    organizationId: 'a',
    currency: 'MXN',
    timezone: 'America/Mexico_City',
    state: 'open',
    ...o,
  }) as RenglonDeSucursal
const SUCURSALES = ['centro', 'jardin', 'puerto', 'norte'].map(slug => sucursal(slug))

const revision = (items: PanelReviewItem[], o: Partial<PanelReview> = {}): PanelReview => ({
  items,
  total: items.length,
  unread: [],
  withoutPlan: { sales: [], cash: [] },
  ...o,
})

// Viernes 15 de enero de 2027, 4:02 p. m. en Ciudad de México: ayer fue el 14.
const panel = (o: Partial<PanelDeNegocios>): PanelDeNegocios => ({
  asOf: '2027-01-15T22:02:00Z',
  period: {
    kind: 'today',
    from: '2027-01-15',
    to: '2027-01-15',
    untilSameTime: true,
    compareFrom: '2027-01-08',
    compareTo: '2027-01-08',
    compareMode: 'same_weekday',
    timezone: 'America/Mexico_City',
  },
  totals: [{ currency: 'MXN', current: null, compare: null }],
  series: [],
  organizations: [{ id: 'a', name: 'Negocio Norte' }],
  venues: SUCURSALES,
  venueOptions: [],
  venuesTotal: SUCURSALES.length,
  truncated: false,
  incomplete: [],
  alerts: { items: [], total: 0 },
  topProducts: [],
  ...o,
})

const onRetry = vi.fn()
function Tarjeta({ p, deOtroDia, onOpenVenue }: { p: PanelDeNegocios; deOtroDia: boolean; onOpenVenue?: () => void }) {
  const f = useFormatosDelPanel(p, deOtroDia)
  return <PanelAlerts panel={p} f={f} onRetry={onRetry} reintentando={false} onOpenVenue={onOpenVenue} onVerSinVentas={() => {}} />
}
function abrir(o: Partial<PanelDeNegocios>, { deOtroDia = false, onOpenVenue }: { deOtroDia?: boolean; onOpenVenue?: () => void } = {}) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } })}>
      <MemoryRouter>
        <Tarjeta p={panel(o)} deOtroDia={deOtroDia} onOpenVenue={onOpenVenue} />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}
const revisar = (...items: PanelReviewItem[]) => abrir({ review: revision(items) })

const ligas = () => screen.queryAllByRole('link').map(a => [a.textContent, a.getAttribute('href')])
/** El número junto al título. */
const cuenta = () => screen.getByRole('heading', { name: 'Necesita tu atención' }).parentElement!.textContent!.replace(/\D/g, '')

const DE_AYER = { venueId: 'id-centro', day: '2027-01-14' }
const CORTE = { ...DE_AYER, sessionId: 'corte1', registerName: null }
const LUIS = { ...DE_AYER, staffId: 'luis1', staffName: 'Luis P.', activity: true }
const SIN_NINGUNA = { cancelled: 0, voided: 0, comped: 0, discounted: 0 }
const cancelaciones = (o: Partial<Extract<PanelReviewItem, { type: 'VOIDS' }>>): PanelReviewItem => ({
  ...LUIS,
  type: 'VOIDS',
  count: 5,
  amount: 1240,
  kinds: { ...SIN_NINGUNA, cancelled: 5 },
  ...o,
})
const reembolsos = (o: Partial<Extract<PanelReviewItem, { type: 'REFUNDS' }>> = {}): PanelReviewItem => ({
  ...LUIS,
  type: 'REFUNDS',
  count: 3,
  amount: 900,
  ...o,
})
const agotados = (slug: string, count: number, type: 'PRODUCTS_OUT' | 'SUPPLIES_OUT' = 'PRODUCTS_OUT'): PanelReviewItem => ({
  type,
  venueId: `id-${slug}`,
  count,
})
const sinVentas = (slug: string): PanelAlert => ({
  type: 'NO_SALES',
  venueId: `id-${slug}`,
  since: '2027-01-15T17:40:00Z',
  expected: 9,
})
/** Uno que este panel todavía no conoce. */
const NUEVO = { type: 'DE_MAÑANA', venueId: 'id-centro' }

beforeEach(async () => {
  vi.clearAllMocks()
  m.oferta.mockRejectedValue(new Error('sin oferta')) // vale el mapa de planes del panel
  await i18n.changeLanguage('es')
})

const BITACORA = '/venues/centro/settings/activity-log?dia=2027-01-14&persona=luis1'
const EL_CORTE = '/venues/centro/shifts?sesion=corte1'

describe('cada aviso, con su texto y su liga', () => {
  it.each<[string, PanelReviewItem, string, string, string]>([
    [
      'caja corta varias veces',
      { ...CORTE, type: 'CASH_SHORT_AGAIN', amount: -180, times: 3 },
      'La caja salió corta 3 veces en 14 días: $180 ayer.',
      'Ver corte Centro',
      EL_CORTE,
    ],
    [
      'caja corta por el fondo',
      { ...CORTE, type: 'CASH_SHORT_BY_FLOAT', amount: 2000 },
      'Tu caja sale corta por los $2,000 del fondo. Al cerrar, cuenta también el fondo.',
      'Ver corte Centro',
      EL_CORTE,
    ],
    [
      'caja de menos, con la fecha del corte',
      { ...CORTE, type: 'CASH_DIFFERENCE', day: '2026-06-12', amount: -180 },
      'La caja cerró con $180 de menos el 12 de junio.',
      'Ver corte Centro',
      EL_CORTE,
    ],
    [
      'caja de más, con su nombre',
      { ...CORTE, type: 'CASH_DIFFERENCE', amount: 60.5, registerName: 'Caja principal' },
      'La caja principal cerró con $60.50 de más el 14 de enero.',
      'Ver corte Centro',
      EL_CORTE,
    ],
    [
      'caja sin contar',
      { ...CORTE, type: 'CASH_NOT_COUNTED', registerName: 'Barra' },
      'La caja Barra de anoche se cerró sola, sin conteo.',
      'Ver corte Centro',
      EL_CORTE,
    ],
    ['cancelaciones', cancelaciones({}), '5 ventas canceladas por $1,240 ayer, con la sesión de Luis P.', 'Ver actividad Centro', BITACORA],
    ['reembolsos', reembolsos(), '3 reembolsos por $900 ayer, con la sesión de Luis P.', 'Ver actividad Centro', BITACORA],
    [
      'productos agotados',
      agotados('centro', 1),
      '1 producto agotado.',
      'Ver productos Centro',
      '/venues/centro/menumaker/products?existencia=agotados',
    ],
    [
      'insumos agotados',
      agotados('centro', 1200, 'SUPPLIES_OUT'),
      '1,200 insumos agotados.',
      'Ver insumos Centro',
      '/venues/centro/inventory/ingredients?existencia=agotados',
    ],
  ])('%s', (_, aviso, texto, liga, href) => {
    revisar(aviso)
    expect(screen.getByText('Centro', { selector: 'p *' })).toBeInTheDocument()
    expect(screen.getByText(texto)).toBeInTheDocument()
    expect(ligas()).toEqual([[liga, href]])
    expect(screen.queryByText('Todo en orden')).not.toBeInTheDocument()
  })

  it.each<[string, Partial<Extract<PanelReviewItem, { type: 'VOIDS' }>>, string]>([
    [
      'de varios tipos, una venta cada uno',
      { kinds: { ...SIN_NINGUNA, cancelled: 1, discounted: 4 } },
      '1 venta cancelada y 4 con descuento por $1,240 ayer, con la sesión de Luis P.',
    ],
    [
      'la misma venta en dos tipos: primero cuántas ventas son',
      { kinds: { ...SIN_NINGUNA, cancelled: 5, discounted: 5 } },
      'En 5 ventas: 5 canceladas y 5 con descuento por $1,240 ayer, con la sesión de Luis P.',
    ],
    [
      'una sola venta en los cuatro tipos',
      { count: 1, kinds: { cancelled: 1, voided: 1, comped: 1, discounted: 1 } },
      'En 1 venta: 1 cancelada, 1 con productos cancelados, 1 con cortesía y 1 con descuento por $1,240 ayer, con la sesión de Luis P.',
    ],
    [
      'de alguien cuyo nombre no trae punto',
      { staffName: 'Luis Prueba' },
      '5 ventas canceladas por $1,240 ayer, con la sesión de Luis Prueba.',
    ],
    ['sin nombre', { staffId: null, staffName: null }, '5 ventas canceladas por $1,240 ayer, en una misma sesión.'],
  ])('cancelaciones %s', (_, o, texto) => {
    revisar(cancelaciones(o))
    expect(screen.getByText(texto)).toBeInTheDocument()
  })

  it('con descuentos, además «Ver descuentos»: los de mostrador no están en Actividad', () => {
    revisar(cancelaciones({ kinds: { ...SIN_NINGUNA, cancelled: 1, discounted: 4 } }))
    expect(ligas()).toEqual([
      ['Ver actividad Centro', BITACORA],
      ['Ver descuentos Centro', '/venues/centro/reports/discounts'],
    ])
  })

  it('una cortesía también puede ser un descuento, y ésa no deja renglón en Actividad: salen las dos ligas', () => {
    revisar(cancelaciones({ kinds: { ...SIN_NINGUNA, comped: 5 } }))
    expect(ligas()).toEqual([
      ['Ver actividad Centro', BITACORA],
      ['Ver descuentos Centro', '/venues/centro/reports/discounts'],
    ])
  })

  it('si todo fueron descuentos, sólo «Ver descuentos»: en Actividad no saldría nada', () => {
    revisar(cancelaciones({ kinds: { ...SIN_NINGUNA, discounted: 5 } }))
    expect(ligas()).toEqual([['Ver descuentos Centro', '/venues/centro/reports/discounts']])
  })

  it('sin saber de quién, Actividad abre sólo con el día; y un reembolso no inventa una sesión', () => {
    revisar(reembolsos({ count: 1, staffId: null, staffName: null }))
    expect(screen.getByText('1 reembolso por $900 ayer.')).toBeInTheDocument()
    expect(ligas()).toEqual([['Ver actividad Centro', '/venues/centro/settings/activity-log?dia=2027-01-14']])
  })

  it('a quien no puede ver Actividad no se le ofrece', () => {
    revisar(cancelaciones({ activity: false, kinds: { ...SIN_NINGUNA, discounted: 5 } }), reembolsos({ activity: false }))
    expect(screen.getByText('5 ventas con descuento por $1,240 ayer, con la sesión de Luis P.')).toBeInTheDocument()
    expect(ligas()).toEqual([])
  })

  it('abrirla desde el panel lleva lo mismo que la liga', async () => {
    const onOpenVenue = vi.fn()
    abrir({ review: revision([{ ...CORTE, type: 'CASH_NOT_COUNTED' }, agotados('jardin', 2)]) }, { onOpenVenue })
    for (const liga of screen.getAllByRole('link')) await userEvent.click(liga)
    expect(onOpenVenue.mock.calls).toEqual([
      ['centro', 'caja', { sesion: 'corte1' }],
      ['jardin', 'productos', { existencia: 'agotados' }],
    ])
  })

  it('unas cifras de anoche vistas hoy dicen la fecha, no «ayer» ni «anoche»', () => {
    abrir(
      {
        review: revision([
          { ...CORTE, type: 'CASH_SHORT_AGAIN', amount: -180, times: 3 },
          { ...CORTE, type: 'CASH_NOT_COUNTED' },
          cancelaciones({}),
          reembolsos({ count: 1, staffId: null, staffName: null }),
        ]),
      },
      { deOtroDia: true },
    )
    expect(screen.getByText('5 ventas canceladas por $1,240 el 14 de enero, con la sesión de Luis P.')).toBeInTheDocument()
    expect(screen.getByText('1 reembolso por $900 el 14 de enero.')).toBeInTheDocument()
    expect(screen.getByText('La caja salió corta 3 veces en 14 días: $180 el 14 de enero.')).toBeInTheDocument()
    expect(screen.getByText('La caja del 14 de enero se cerró sola, sin conteo.')).toBeInTheDocument()
  })

  it('en inglés', async () => {
    await i18n.changeLanguage('en')
    revisar(
      { ...CORTE, type: 'CASH_SHORT_AGAIN', amount: -180, times: 3, registerName: 'Caja 2' },
      { ...CORTE, type: 'CASH_DIFFERENCE', amount: -60 },
      // La principal llega en español: se llama como en el corte que abre.
      { ...CORTE, type: 'CASH_NOT_COUNTED', registerName: 'Caja principal' },
      cancelaciones({ kinds: { ...SIN_NINGUNA, cancelled: 5, discounted: 5 } }),
      reembolsos({ count: 1 }),
    )
    for (const texto of [
      'Register 2 came up short 3 times in 14 days: $180 yesterday.',
      'The register closed $60 short on January 14.',
      `${enCortes.drawer.mainRegister} closed on its own last night, without a count.`,
      'In 5 sales: 5 canceled and 5 discounted for $1,240 yesterday, with Luis P. signed in.',
      '1 refund for $900 yesterday, with Luis P. signed in.',
    ]) {
      expect(screen.getByText(texto)).toBeInTheDocument()
    }
  })
})

describe('las dos listas en una tarjeta', () => {
  it('primero los avisos de hoy y luego lo de ayer; la cuenta suma las dos', () => {
    abrir({ alerts: { items: [sinVentas('jardin')], total: 1 }, review: revision([reembolsos(), agotados('puerto', 2)]) })
    expect(screen.getAllByRole('listitem').map(li => li.querySelector('p')!.textContent)).toEqual(['Jardin', 'Centro', 'Puerto'])
    expect(cuenta()).toBe('3')
  })

  it('un tipo que no conoce ni sale ni cuenta, en ninguna de las dos', () => {
    abrir({
      alerts: { items: [NUEVO as unknown as PanelAlert, sinVentas('jardin')], total: 2 },
      review: revision([NUEVO as unknown as PanelReviewItem, reembolsos()]),
    })
    expect(screen.getAllByRole('listitem')).toHaveLength(2)
    expect(cuenta()).toBe('2')
  })

  it('sólo con uno que no conoce, no hay nada que atender', () => {
    abrir({ review: revision([NUEVO as unknown as PanelReviewItem]) })
    expect(screen.getByText('Todo en orden')).toBeInTheDocument()
    expect(cuenta()).toBe('')
  })

  it('con un SERVIDOR anterior, sin `review`, queda como antes', () => {
    abrir({ alerts: { items: [], total: 0 } })
    expect(screen.getByText('Todo en orden')).toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    expect(m.oferta).not.toHaveBeenCalled()
  })

  it('«Ver los 130» y «Se muestran 7 de 130» cuentan las dos', async () => {
    abrir({
      alerts: { items: [sinVentas('jardin'), sinVentas('puerto')], total: 2 },
      review: revision(
        [1, 2, 3, 4, 5].map(() => reembolsos()),
        { total: 128 },
      ),
    })
    expect(screen.getAllByRole('listitem')).toHaveLength(5)
    await userEvent.click(screen.getByRole('button', { name: 'Ver los 130' }))
    expect(screen.getAllByRole('listitem')).toHaveLength(7)
    expect(screen.getAllByRole('listitem')[5]).toHaveFocus()
    expect(screen.getByText('Se muestran 7 de 130 avisos.')).toBeInTheDocument()
  })

  it('si no se leyeron los de hoy, lo dice y enseña lo de ayer', () => {
    abrir({ alerts: null, review: revision([reembolsos()]) })
    expect(screen.getByText('No se pudo cargar')).toBeInTheDocument()
    expect(screen.getByText(/3 reembolsos/)).toBeInTheDocument()
  })
})

describe('tres sucursales o más con lo mismo agotado', () => {
  it('salen en un renglón que se abre ahí mismo, cada una con su liga', async () => {
    revisar(agotados('jardin', 12), agotados('centro', 4, 'SUPPLIES_OUT'), agotados('puerto', 3), agotados('norte', 1))
    expect(screen.getAllByRole('listitem').map(li => li.querySelector('p')!.textContent)).toEqual([
      '3 sucursales con productos agotados',
      'Centro',
    ])
    expect(cuenta()).toBe('4') // cada sucursal es un aviso

    const verCuales = screen.getByRole('button', { name: 'Ver cuáles 3 sucursales con productos agotados' })
    expect(verCuales).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText(/12 productos agotados/)).not.toBeInTheDocument()

    await userEvent.click(verCuales)
    expect(verCuales).toHaveAttribute('aria-expanded', 'true')
    expect(verCuales).toHaveFocus()
    const grupo = within(screen.getAllByRole('listitem')[0])
    expect(grupo.getAllByRole('listitem').map(li => li.firstElementChild!.textContent)).toEqual([
      'Jardin · 12 productos agotados.',
      'Puerto · 3 productos agotados.',
      'Norte · 1 producto agotado.',
    ])
    expect(grupo.getByRole('link', { name: 'Ver productos Puerto' })).toHaveAttribute(
      'href',
      '/venues/puerto/menumaker/products?existencia=agotados',
    )
  })

  it('si el SERVIDOR recortó la lista y todo cupo en un renglón, también dice cuántos faltan', () => {
    const cien = Array.from({ length: 100 }, (_, i) => agotados(`s${i}`, 1))
    abrir({ review: revision(cien, { total: 130 }) })
    expect(screen.queryByRole('button', { name: /^Ver los/ })).not.toBeInTheDocument()
    expect(screen.getByText('Se muestran 100 de 130 avisos.')).toBeInTheDocument()
  })

  it('con dos, cada una en su renglón', () => {
    revisar(agotados('jardin', 12), agotados('puerto', 3))
    expect(screen.getAllByRole('listitem')).toHaveLength(2)
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })
})

describe('lo que no se revisó', () => {
  describe('si su puesto no ve todo lo que se revisa (`alertsLimited`)', () => {
    const SIN_AVISOS = { alerts: { items: [], total: 0 }, review: revision([]) }

    it.each([
      ['hoy', false, {}, 'Sin avisos en lo que puedes ver.'],
      ['de otro día', true, {}, 'El vie 15 ene no había avisos en lo que puedes ver.'],
      ['con alguna sucursal sin leer', false, { incomplete: ['id-norte'] }, 'Sin avisos en lo que puedes ver.'],
    ])('sin avisos no dice que todo está en orden: %s', (_, deOtroDia, o, texto) => {
      abrir({ ...SIN_AVISOS, ...o, alertsLimited: true }, { deOtroDia })
      expect(screen.getByText(texto)).toBeInTheDocument()
      expect(screen.queryByText(/en orden|sí se leyeron/)).not.toBeInTheDocument()
    })

    it('con avisos, o con algo sin leer, no cambia nada', () => {
      abrir({ review: revision([reembolsos()], { unread: ['cash'] }), alertsLimited: true })
      expect(screen.getAllByRole('listitem')).toHaveLength(1)
      expect(screen.getByText('No pudimos revisar la caja.')).toBeInTheDocument()
      expect(screen.queryByText(/lo que puedes ver/)).not.toBeInTheDocument()
    })

    it('en inglés', async () => {
      await i18n.changeLanguage('en')
      abrir({ ...SIN_AVISOS, alertsLimited: true })
      expect(screen.getByText('No alerts in what you can see.')).toBeInTheDocument()
    })
  })

  it('si no se pudo leer, lo dice con «Reintentar» y nunca «Todo en orden»', async () => {
    abrir({ review: revision([], { unread: ['cash'] }) })
    expect(screen.getByText('No pudimos revisar la caja.')).toBeInTheDocument()
    expect(screen.queryByText('Todo en orden')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    expect(onRetry).toHaveBeenCalledOnce()
  })

  it('varias cosas sin leer: todas, con un solo «Reintentar»', () => {
    abrir({ review: revision([reembolsos()], { unread: ['sales', 'cash', 'stock'] }) })
    expect(
      screen.getByText(
        'No pudimos revisar las cancelaciones ni los reembolsos. No pudimos revisar la caja. No pudimos revisar las existencias.',
      ),
    ).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Reintentar' })).toHaveLength(1)
  })

  const sinPlan = (sales: string[], cash: string[]) => abrir({ review: revision([], { withoutPlan: { sales, cash } }) })

  it('si su plan no lo trae, dice qué, dónde y en cuál plan, y no impide «Todo en orden»', async () => {
    sinPlan(['id-jardin', 'id-puerto', 'id-norte'], ['id-norte', 'id-jardin', 'id-puerto'])
    expect(
      await screen.findByText('No revisamos cancelaciones, reembolsos, productos agotados ni caja en 3 sucursales: viene en el plan Pro.', {
        exact: false,
      }),
    ).toBeInTheDocument()
    expect(screen.getByText('Todo en orden')).toBeInTheDocument()
    expect(cuenta()).toBe('')
    expect(ligas()).toEqual([['Ver planes Jardin', '/venues/jardin/settings/billing/subscriptions']])
  })

  it('si no son las mismas sucursales, un renglón por cada cosa; una sola dice su nombre', async () => {
    sinPlan(['id-jardin', 'id-puerto'], ['id-norte'])
    expect(
      await screen.findByText('No revisamos cancelaciones, reembolsos ni productos agotados en 2 sucursales: viene en el plan Pro.', {
        exact: false,
      }),
    ).toBeInTheDocument()
    expect(screen.getByText('No revisamos la caja en Norte: viene en el plan Pro.', { exact: false })).toBeInTheDocument()
    expect(ligas().map(([texto]) => texto)).toEqual(['Ver planes Jardin', 'Ver planes Norte'])
  })

  it('el plan es el que lo trae hoy, con su nombre de hoy; si ninguno lo trae, no se ofrece', async () => {
    const plan = (displayName: string, ...features: string[]) => ({ displayName, features })
    m.oferta.mockResolvedValue({
      offerVersion: 2,
      featureNames: { ADVANCED_REPORTS: {}, CASH_RECONCILIATION: {} },
      FREE: plan('Gratis'),
      PRO: plan('Crece'),
      PREMIUM: plan('Todo', 'ADVANCED_REPORTS'),
    })
    sinPlan(['id-jardin'], ['id-jardin'])
    expect(
      await screen.findByText('No revisamos cancelaciones, reembolsos ni productos agotados en Jardin: viene en el plan Todo.', {
        exact: false,
      }),
    ).toBeInTheDocument()
    expect(screen.queryByText(/la caja/)).not.toBeInTheDocument()
  })
})
