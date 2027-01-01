import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '@/i18n'
import type { PanelAccounts, PanelDeNegocios } from '@/services/businessPanel.service'
import { BusinessPanel } from '../BusinessPanel'

const m = vi.hoisted(() => ({ panel: null as unknown, reintentar: vi.fn() }))
vi.mock('@/hooks/useBusinessPanel', () => ({
  useBusinessPanel: () => ({ panel: m.panel, estado: 'listo', reintentar: m.reintentar }),
}))
vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ user: null, allVenues: [], getVenueBySlug: () => null, getVenueBasePath: () => '' }),
}))

type Cuenta = PanelAccounts['accounts'][number]
const cuenta = (id: string, name: string, collected: number, o: Partial<Cuenta> = {}): Cuenta => ({
  id,
  name,
  affiliation: null,
  legalName: null,
  collected,
  transactions: 1,
  venueIds: ['v1'],
  ...o,
})
const cuentas = (o: Partial<PanelAccounts> = {}): PanelAccounts => ({
  accounts: [],
  cash: 0,
  cashRounding: 0,
  online: 0,
  other: 0,
  total: 0,
  foreign: [],
  ...o,
})

function abrir(accounts?: PanelAccounts | null, kind: 'today' | 'yesterday' = 'today') {
  const dia = kind === 'today' ? '2027-01-15' : '2027-01-14'
  const opcion = (venueId: string, name: string) => ({ venueId, name, organizationName: 'Negocio', closed: false })
  m.panel = {
    asOf: '2027-01-15T22:02:00Z',
    period: {
      kind,
      from: dia,
      to: dia,
      untilSameTime: false,
      compareFrom: '2027-01-08',
      compareTo: '2027-01-08',
      compareMode: 'same_weekday',
      timezone: 'America/Mexico_City',
    },
    totals: [],
    series: [],
    organizations: [],
    // La cuenta puede traer dinero de una cerrada que no está en `venues`.
    venues: [
      {
        venueId: 'v1',
        slug: 'centro',
        name: 'Centro',
        organizationId: 'a',
        currency: 'MXN',
        timezone: 'America/Mexico_City',
        state: 'open',
        current: null,
        compare: null,
      },
    ],
    venueOptions: [opcion('v1', 'Centro'), opcion('v2', 'Puerto')],
    venuesTotal: 1,
    truncated: false,
    incomplete: [],
    topProducts: [],
    ...(accounts !== undefined && { accounts }),
  } satisfies PanelDeNegocios
  render(
    <MemoryRouter>
      <BusinessPanel scope={{ kind: 'ALL' }} />
    </MemoryRouter>,
  )
}

const tarjeta = () => screen.getByRole('region', { name: /A qué cuenta se cobró|Collected by account/ })
const renglones = () => within(tarjeta()).getAllByRole('listitem')
const textos = () => renglones().map(r => r.textContent)

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-15T22:02:00Z') })
  m.reintentar.mockClear()
  await i18n.changeLanguage('es')
})

describe('A qué cuenta se cobró', () => {
  it('las cuentas en el orden del SERVIDOR, con su barra, y aparte lo que no es cero; va debajo de los productos', () => {
    abrir(
      cuentas({
        accounts: [cuenta('a', 'Cuenta Uno', 200, { legalName: 'Emisora SA' }), cuenta('b', 'Cuenta Dos', 50.5)],
        cash: 40,
        cashRounding: 0.08,
        other: 10,
      }),
    )

    expect(textos()).toEqual([
      'Cuenta UnoEmisora SA$200',
      'Cuenta Dos$50.50',
      'Efectivo$40',
      'Otrostransferencias, vales, apps de entrega y tarjetas de otra terminal$10',
    ])
    const barra = (i: number) => renglones()[i].querySelector<HTMLElement>('.bg-primary')
    expect(barra(0)!.style.width).toBe('100%')
    expect(barra(1)!.style.width).toBe('25.25%')
    expect(barra(1)!.closest('[aria-hidden]')).not.toBeNull()
    expect(barra(2)).toBeNull()
    expect(within(tarjeta()).getByRole('heading', { name: 'A qué cuenta se cobró hoy' })).toBeInTheDocument()
    expect(within(tarjeta()).getByText('Con propinas, ya sin los reembolsos y antes de comisiones.')).toBeInTheDocument()
    const productos = screen.getByRole('region', { name: /más vendidos/ })
    expect(productos.compareDocumentPosition(tarjeta()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('con un SERVIDOR anterior, sin el campo, no hay tarjeta', () => {
    abrir()
    expect(screen.queryByText(/A qué cuenta/)).not.toBeInTheDocument()
  })

  it('null: dice que no se pudo leer y deja reintentar, sin $0', async () => {
    abrir(null)
    expect(within(tarjeta()).getByText('No pudimos leer a qué cuenta se cobró.')).toBeInTheDocument()
    expect(tarjeta().textContent).not.toMatch(/\$|No hubo|Todavía no/)
    await userEvent.click(within(tarjeta()).getByRole('button', { name: 'Reintentar' }))
    expect(m.reintentar).toHaveBeenCalledOnce()
  })

  it('con 14 cuentas enseña 8 y «Ver las 14» abre las demás ahí mismo', async () => {
    abrir(cuentas({ accounts: Array.from({ length: 14 }, (_, i) => cuenta(`c${i}`, `Cuenta ${i + 1}`, 100 - i)) }))
    expect(renglones()).toHaveLength(8)
    await userEvent.click(within(tarjeta()).getByRole('button', { name: 'Ver las 14' }))
    expect(renglones()).toHaveLength(14)
    expect(renglones()[8]).toHaveFocus()
    expect(within(tarjeta()).queryByRole('button')).not.toBeInTheDocument()
  })

  it('nombres repetidos: la sucursal; si coincide, también la afiliación; si son varias, cuántas', () => {
    abrir(
      cuentas({
        accounts: [
          cuenta('a', 'Principal', 5, { affiliation: '111' }),
          cuenta('b', 'Principal', 4, { affiliation: '222', venueIds: ['v2'] }),
          cuenta('c', 'Principal', 3, { affiliation: '333', venueIds: ['v2'] }),
          cuenta('d', 'Principal', 2, { affiliation: '444', venueIds: ['v1', 'v2'] }),
          cuenta('e', 'Única', 1, { affiliation: '555' }),
        ],
      }),
    )
    expect(textos()).toEqual([
      'PrincipalCentro$5',
      'PrincipalPuerto · Afiliación 222$4',
      'PrincipalPuerto · Afiliación 333$3',
      'Principal2 sucursales$2',
      'Única$1',
    ])
  })

  it('un importe negativo sale con su signo y sin barra', () => {
    abrir(cuentas({ accounts: [cuenta('a', 'Cuenta Uno', -30)], cash: -5 }))
    expect(textos()).toEqual(['Cuenta Uno-$30', 'Efectivo-$5'])
    expect(tarjeta().querySelector('.bg-primary')).toBeNull()
  })

  it('«En línea» dice qué incluye y qué no', () => {
    abrir(cuentas({ online: 70 }))
    expect(textos()).toEqual(['En línealigas de pago y tienda en línea; sin depósitos de reservas ni paquetes$70'])
  })

  it.each([
    ['today', 'Todavía no queda nada cobrado. Aquí no salen los depósitos de reservas ni los paquetes comprados en línea.'],
    ['yesterday', 'No quedó nada cobrado. Aquí no salen los depósitos de reservas ni los paquetes comprados en línea.'],
  ] as const)('sin nada cobrado (%s) dice «%s»', (kind, texto) => {
    abrir(cuentas(), kind)
    expect(within(tarjeta()).getByText(texto)).toBeInTheDocument()
    expect(within(tarjeta()).queryByRole('listitem')).not.toBeInTheDocument()
  })

  it('otra moneda: al final, con su clave', () => {
    abrir(cuentas({ cash: 40, foreign: [{ currency: 'USD', collected: 12 }] }))
    expect(textos()).toEqual(['Efectivo$40', 'En otra moneda$12 USD'])
    expect(within(tarjeta()).queryByText(/Todavía no/)).not.toBeInTheDocument()
  })

  const muchas = (n: number) => Array.from({ length: n }, (_, i) => cuenta(`c${i}`, `Cuenta ${i + 1}`, 100 - i))
  const antes = (a: Node, b: Node) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)
  const aparte = () => within(tarjeta()).queryByRole('list', { name: 'Efectivo, en línea y otros' })

  it('el efectivo y lo demás van en su propia lista, y «Ver las N» queda entre las dos', () => {
    abrir(cuentas({ accounts: muchas(9), cash: 40, foreign: [{ currency: 'USD', collected: 12 }] }))
    const boton = within(tarjeta()).getByRole('button', { name: 'Ver las 9' })
    expect(within(tarjeta()).getAllByRole('list')).toHaveLength(2)
    expect(
      within(aparte()!)
        .getAllByRole('listitem')
        .map(r => r.textContent),
    ).toEqual(['Efectivo$40', 'En otra moneda$12 USD'])
    expect(antes(within(tarjeta()).getByText('Cuenta 8'), boton)).toBe(true)
    expect(antes(boton, aparte()!)).toBe(true)
    expect(aparte()).toHaveClass('border-t')
  })

  it('con una sola de las dos listas no queda raya ni espacio de sobra', () => {
    abrir(cuentas({ cash: 40 }))
    expect(within(tarjeta()).getAllByRole('list')).toHaveLength(1)
    expect(aparte()!.className).not.toMatch(/border-t|mt-|pt-/)
    cleanup()
    abrir(cuentas({ accounts: muchas(1) }))
    expect(within(tarjeta()).getAllByRole('list')).toHaveLength(1)
    expect(aparte()).not.toBeInTheDocument()
  })

  it('con 8 cuentas exactas no hay botón', () => {
    abrir(cuentas({ accounts: muchas(8) }))
    expect(renglones()).toHaveLength(8)
    expect(within(tarjeta()).queryByRole('button')).not.toBeInTheDocument()
  })

  it('de otro día, el título no dice «hoy» y sale su periodo', () => {
    abrir(cuentas(), 'yesterday')
    expect(within(tarjeta()).getByRole('heading', { name: 'A qué cuenta se cobró' })).toBeInTheDocument()
    expect(within(tarjeta()).getByText('Ayer')).toBeInTheDocument()
  })

  it('la razón social y la sucursal salen juntas', () => {
    abrir(
      cuentas({ accounts: [cuenta('a', 'Principal', 2, { legalName: 'Emisora SA' }), cuenta('b', 'Principal', 1, { venueIds: ['v2'] })] }),
    )
    expect(textos()).toEqual(['PrincipalEmisora SA · Centro$2', 'PrincipalPuerto$1'])
  })

  it.each([
    ['today', 'Collected by account today'],
    ['yesterday', 'Collected by account'],
  ] as const)('en inglés (%s) se titula «%s», no como la cuenta de quien pagó', async (kind, titulo) => {
    await i18n.changeLanguage('en')
    abrir(null, kind)
    const region = screen.getByRole('region', { name: titulo })
    expect(within(region).getByText("We couldn't read the amounts by account.")).toBeInTheDocument()
  })

  it.each(['es', 'en'])('en %s no usa palabras de un giro ni promete depósitos', async idioma => {
    await i18n.changeLanguage(idioma)
    abrir(
      cuentas({
        accounts: [cuenta('a', 'Uno', 1), cuenta('b', 'Uno', 1)],
        cash: 1,
        online: 1,
        other: 1,
        foreign: [{ currency: 'USD', collected: 1 }],
      }),
    )
    expect(tarjeta().textContent).not.toMatch(
      /mesa|platillo|comensal|table|dish|diner|te depositaron|llega a tu banco|razón social|businesses\.|accounts\./i,
    )
  })
})
