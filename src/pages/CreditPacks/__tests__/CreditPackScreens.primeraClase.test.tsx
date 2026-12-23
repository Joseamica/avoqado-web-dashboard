/**
 * Vigencia desde la primera clase (hz:79185340:D6): la lista dice «30 días desde la primera clase»; la compra y la ficha de la
 * clienta, ya comprada y sin reservar, «Empieza en su primera clase · 30 días» (también en el Ilimitado y en su «Canjear»).
 * Con una reserva, la fecha de siempre; una compra normal o de un SERVIDOR viejo se ve como hoy.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, within } from '@testing-library/react'
import i18next from 'i18next'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import en from '@/locales/en/creditPacks.json'
import enCustomers from '@/locales/en/customers.json'
import es from '@/locales/es/creditPacks.json'
import esCustomers from '@/locales/es/customers.json'
import type { CreditPack, CreditPackPurchase } from '@/types/creditPack'
import { diasSinEstrenar } from '../creditBalanceDisplay'

const estables = vi.hoisted(() => ({
  i18n: {
    // `t` pega los valores con «:» para poder buscar el texto y sus números en la pantalla.
    t: (k: string, o?: Record<string, unknown> | string) =>
      typeof o === 'object' ? [k, ...Object.entries(o).flatMap(([c, v]) => (c === 'defaultValue' ? [] : [String(v)]))].join(':') : k,
    i18n: { language: 'es' },
  },
}))
const paquetes = vi.hoisted(() => ({
  getCreditPacks: vi.fn(),
  getPurchases: vi.fn(),
  getTransactions: vi.fn(),
  redeemItem: vi.fn(),
  adjustBalance: vi.fn(),
  refundPurchase: vi.fn(),
}))

vi.mock('react-i18next', () => ({ useTranslation: () => estables.i18n }))
vi.mock('@/services/creditPack.service', () => ({ default: paquetes }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/components/PermissionGate', () => ({ PermissionGate: ({ children }: { children: ReactNode }) => <>{children}</> }))
vi.mock('@/utils/datetime', () => ({ useVenueDateTime: () => ({ formatDate: (d: string) => `F(${d})` }) }))

import CreditPacks from '../CreditPacks'
import CreditPackPurchasesTab from '../CreditPackPurchases'

const VENCE = '2027-02-11T05:59:59.999Z'

function pintar(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <MemoryRouter>
      <QueryClientProvider client={qc}>
        <TooltipProvider>{ui}</TooltipProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  )
}

const CLASE = { id: 'p1', name: 'Lagree', type: 'CLASS' }
const CITA = { id: 'p9', name: 'Facial', type: 'APPOINTMENTS_SERVICE' }

const paquete = (over: Partial<CreditPack>): CreditPack => ({
  id: 'pk1',
  venueId: 'v1',
  name: 'Paquete 10',
  price: 1000,
  currency: 'MXN',
  active: true,
  displayOrder: 0,
  items: [{ id: 'i1', productId: 'p1', quantity: 10, product: { id: 'p1', name: 'Lagree', type: 'CLASS', price: 0 } }],
  createdAt: '',
  updatedAt: '',
  ...over,
})

const compra = (over: Partial<CreditPackPurchase>): CreditPackPurchase => ({
  id: 'c1',
  venueId: 'v1',
  customerId: 'cu1',
  customer: { id: 'cu1', firstName: 'Ana', lastName: 'López' },
  creditPackId: 'pk1',
  creditPack: { name: 'Paquete 10' },
  purchasedAt: '2027-01-02T06:00:00.000Z',
  expiresAt: null,
  status: 'ACTIVE',
  amountPaid: 1000,
  itemBalances: [{ id: 'b0', productId: 'p1', product: CLASE, originalQuantity: 10, remainingQuantity: 10 }],
  createdAt: '2027-01-02T06:00:00.000Z',
  ...over,
})

const saldoClase = {
  id: 'b1',
  productId: 'p1',
  product: { id: 'p1', name: 'Lagree', type: 'CLASS' },
  originalQuantity: 10,
  remainingQuantity: 10,
}
const saldoIlimitado = {
  id: 'b-ilim',
  productId: 'p1',
  product: { id: 'p1', name: 'Lagree', type: 'CLASS' },
  originalQuantity: 99999,
  remainingQuantity: 99999,
  unlimited: true,
}

describe('diasSinEstrenar', () => {
  it.each([
    [{ expiresAt: null, daysFromFirstClass: 30 }, 30],
    [{ expiresAt: undefined, daysFromFirstClass: 30 }, 30],
    [{ expiresAt: VENCE, daysFromFirstClass: 30 }, null],
    [{ expiresAt: null, daysFromFirstClass: 30, status: 'REFUNDED' as const }, null],
    [{ expiresAt: null, daysFromFirstClass: 30, status: 'ACTIVE' as const }, 30],
    [{ expiresAt: null, daysFromFirstClass: null }, null],
    [{ expiresAt: null }, null],
    [{ expiresAt: VENCE }, null],
  ])('%o → %s', (compraParcial, esperado) => {
    expect(diasSinEstrenar(compraParcial)).toBe(esperado)
  })
})

describe('Lista de paquetes · vigencia', () => {
  beforeEach(() => {
    paquetes.getCreditPacks.mockReset()
  })

  it('dice «30 días desde la primera clase» sólo en el paquete que lo tiene prendido; los demás, como hoy', async () => {
    paquetes.getCreditPacks.mockResolvedValue([
      paquete({ id: 'a', name: 'Preventa', validityDays: 30, validityStartsOnFirstClass: true }),
      paquete({ id: 'b', name: 'Normal', validityDays: 45, validityStartsOnFirstClass: false }),
      // Un SERVIDOR viejo no manda el campo.
      paquete({ id: 'c', name: 'Viejo', validityDays: 60 }),
      paquete({ id: 'd', name: 'Sin días', validityDays: null }),
    ])
    pintar(<CreditPacks />)
    await screen.findByText('Preventa')
    const fila = (nombre: string) => screen.getByText(nombre).closest('tr') as HTMLElement
    expect(within(fila('Preventa')).getByText('validity.fromFirstClass:30')).toBeInTheDocument()
    expect(within(fila('Normal')).getByText('validity.days:45')).toBeInTheDocument()
    expect(within(fila('Viejo')).getByText('validity.days:60')).toBeInTheDocument()
    expect(within(fila('Sin días')).getByText('validity.noExpiry')).toBeInTheDocument()
  })

  it('hz:05efe1a4:D2 · uno de citas dice «primera cita», y el que trae de las dos (aunque sea en un renglón) «primera clase o cita»', async () => {
    const desde = { validityDays: 30, validityStartsOnFirstClass: true }
    const renglon = { id: 'i', productId: 'p9', quantity: 8, product: { ...CITA, price: 0 } }
    paquetes.getCreditPacks.mockResolvedValue([
      paquete({ id: 'a', name: 'Faciales', ...desde, items: [renglon] }),
      paquete({ id: 'b', name: 'De todo', ...desde, items: [{ ...renglon, covers: [CLASE, CITA] }] }),
    ])
    pintar(<CreditPacks />)
    await screen.findByText('Faciales')
    const fila = (nombre: string) => screen.getByText(nombre).closest('tr') as HTMLElement
    expect(within(fila('Faciales')).getByText('validity.fromFirstClass:30:cita')).toBeInTheDocument()
    expect(within(fila('De todo')).getByText('validity.fromFirstClass:30:mixto')).toBeInTheDocument()
  })
})

describe('Compras · vigencia', () => {
  async function abrir(compras: CreditPackPurchase[]) {
    paquetes.getPurchases.mockResolvedValue({ data: compras, meta: { page: 1, limit: 20, total: compras.length, totalPages: 1 } })
    const vista = pintar(<CreditPackPurchasesTab />)
    await screen.findByText(compras[0].customer.firstName + ' ' + compras[0].customer.lastName)
    return vista
  }
  const abrirTodas = () => {
    for (const fila of screen.getAllByRole('row').slice(1)) fireEvent.click(within(fila).getAllByRole('button')[0])
  }

  beforeEach(() => {
    paquetes.getPurchases.mockReset()
    paquetes.redeemItem.mockReset()
  })

  it('la columna dice «Empieza en su primera clase · 30 días» sin estrenar, la fecha ya estrenada y «Sin expiración» si es normal', async () => {
    await abrir([
      compra({ id: 'sin', customer: { id: 'a', firstName: 'Ana', lastName: 'López' }, daysFromFirstClass: 30, expiresAt: null }),
      compra({ id: 'con', customer: { id: 'b', firstName: 'Bea', lastName: 'Ruiz' }, daysFromFirstClass: 30, expiresAt: VENCE }),
      compra({ id: 'normal', customer: { id: 'c', firstName: 'Cata', lastName: 'Gil' }, expiresAt: null }),
      // Un SERVIDOR viejo no manda `daysFromFirstClass`.
      compra({ id: 'viejo', customer: { id: 'd', firstName: 'Dora', lastName: 'Paz' }, expiresAt: VENCE }),
    ])
    const fila = (nombre: string) => screen.getByText(nombre).closest('tr') as HTMLElement
    expect(within(fila('Ana López')).getByText('validity.notStarted:30')).toBeInTheDocument()
    expect(within(fila('Bea Ruiz')).getByText(`F(${VENCE})`)).toBeInTheDocument()
    expect(within(fila('Cata Gil')).getByText('validity.noExpiry')).toBeInTheDocument()
    expect(within(fila('Dora Paz')).getByText(`F(${VENCE})`)).toBeInTheDocument()
  })

  it('hz:05efe1a4:D2 · una compra de citas dice «cita» en la columna, en su Ilimitado y en «Canjear»; con una clase, las dos', async () => {
    const facial = { ...saldoIlimitado, id: 'b-facial', product: CITA }
    await abrir([compra({ daysFromFirstClass: 30, expiresAt: null, itemBalances: [facial] })])
    expect(screen.getByText('validity.notStarted:30:cita')).toBeInTheDocument()
    abrirTodas()
    expect(await screen.findByText('unlimited.notStarted:30:cita')).toBeInTheDocument()
    fireEvent.click(await screen.findByRole('button', { name: /actions\.redeem/ }))
    expect(within(await screen.findByRole('dialog')).getByText('unlimited.notStarted:30:cita')).toBeInTheDocument()
  })

  it('hz:05efe1a4:D2 · la palabra es de toda la compra, no de cada saldo', async () => {
    await abrir([compra({ daysFromFirstClass: 30, expiresAt: null, itemBalances: [saldoIlimitado, { ...saldoClase, product: CITA }] })])
    abrirTodas()
    expect(await screen.findByText('unlimited.notStarted:30:mixto')).toBeInTheDocument()
  })

  it('una compra reembolsada que nunca se estrenó no dice «Empieza en su primera clase»', async () => {
    await abrir([
      compra({ customer: { id: 'a', firstName: 'Ana', lastName: 'López' }, daysFromFirstClass: 30, expiresAt: null, status: 'REFUNDED' }),
    ])
    expect(screen.queryByText(/notStarted/)).not.toBeInTheDocument()
    expect(within(screen.getByText('Ana López').closest('tr') as HTMLElement).getByText('validity.noExpiry')).toBeInTheDocument()
  })

  it('un Ilimitado sin estrenar dice «Ilimitado · empieza en su primera clase · 30 días» y no «vence el undefined»', async () => {
    const { container } = await abrir([compra({ daysFromFirstClass: 30, expiresAt: null, itemBalances: [saldoIlimitado, saldoClase] })])
    abrirTodas()
    expect(await screen.findByText('unlimited.notStarted:30')).toBeInTheDocument()
    expect(screen.queryByText(/unlimited\.active/)).not.toBeInTheDocument()
    expect(container.textContent).not.toMatch(/99999|99,999/)
    // El saldo normal del mismo paquete sigue como hoy.
    expect(screen.getByText('purchases.remaining:10:10')).toBeInTheDocument()
  })

  it('un Ilimitado ya estrenado sigue diciendo «vence el …» con su fecha', async () => {
    await abrir([compra({ daysFromFirstClass: 30, expiresAt: VENCE, itemBalances: [{ ...saldoIlimitado, remainingQuantity: 99998 }] })])
    abrirTodas()
    expect(await screen.findByText(`unlimited.active:F(${VENCE}):1`)).toBeInTheDocument()
    expect(screen.queryByText(/unlimited\.notStarted/)).not.toBeInTheDocument()
  })

  it('el «Canjear» de un Ilimitado sin estrenar dice lo mismo, no «vence el …»', async () => {
    await abrir([compra({ daysFromFirstClass: 30, expiresAt: null, itemBalances: [saldoIlimitado] })])
    abrirTodas()
    fireEvent.click(await screen.findByRole('button', { name: /actions\.redeem/ }))
    const dialogo = await screen.findByRole('dialog')
    expect(within(dialogo).getByText('unlimited.notStarted:30')).toBeInTheDocument()
    expect(within(dialogo).queryByText(/unlimited\.expiresOn/)).not.toBeInTheDocument()
  })

  it('el «Canjear» de un Ilimitado ya estrenado sigue diciendo «vence el …»', async () => {
    await abrir([compra({ daysFromFirstClass: 30, expiresAt: VENCE, itemBalances: [saldoIlimitado] })])
    abrirTodas()
    fireEvent.click(await screen.findByRole('button', { name: /actions\.redeem/ }))
    const dialogo = await screen.findByRole('dialog')
    expect(within(dialogo).getByText(`unlimited.expiresOn:F(${VENCE})`)).toBeInTheDocument()
  })
})

describe('Los textos reales, en español e inglés', () => {
  async function traducir(lng: 'es' | 'en') {
    const i18n = i18next.createInstance()
    await i18n.init({
      lng,
      resources: { es: { creditPacks: es, customers: esCustomers }, en: { creditPacks: en, customers: enCustomers } },
      interpolation: { escapeValue: false },
    })
    return i18n.getFixedT(lng)
  }

  it.each([
    ['es', 'creditPacks:validity.fromFirstClass', 30, '30 días desde la primera clase'],
    ['es', 'creditPacks:validity.fromFirstClass', 1, '1 día desde la primera clase'],
    ['es', 'creditPacks:validity.notStarted', 30, 'Empieza en su primera clase · 30 días'],
    ['es', 'creditPacks:validity.notStarted', 1, 'Empieza en su primera clase · 1 día'],
    ['es', 'creditPacks:unlimited.notStarted', 30, 'Ilimitado · empieza en su primera clase · 30 días'],
    ['es', 'customers:detail.credits.notStarted', 30, 'Empieza en su primera clase · 30 días'],
    ['es', 'customers:detail.credits.notStarted', 1, 'Empieza en su primera clase · 1 día'],
    ['en', 'creditPacks:validity.fromFirstClass', 30, '30 days from the first class'],
    ['en', 'creditPacks:validity.fromFirstClass', 1, '1 day from the first class'],
    ['en', 'creditPacks:validity.notStarted', 30, 'Starts on their first class · 30 days'],
    ['en', 'creditPacks:unlimited.notStarted', 1, 'Unlimited · starts on their first class · 1 day'],
    ['en', 'customers:detail.credits.notStarted', 30, 'Starts on their first class · 30 days'],
  ] as const)('%s %s (%i) → «%s»', async (lng, llave, count, esperado) => {
    const t = await traducir(lng)
    expect(t(llave, { count })).toBe(esperado)
  })

  it.each([
    ['es', 'creditPacks:form.fields.validityStartsOnFirstClass', 'Contar los días desde la primera clase reservada'],
    ['es', 'creditPacks:form.validityStartsOnFirstClassNeedsDays', 'Pon primero los días de validez'],
    ['es', 'creditPacks:form.validityStartsOnFirstClassOtherCredit', 'Usar otro crédito del paquete también los empieza'],
    [
      'es',
      'creditPacks:form.validityStartsOnFirstClassHelp',
      'Si compra hoy y su primera clase es el 15 de enero, sus 30 días empiezan el 15 de enero. Si nunca reserva, no vence. Sólo aplica a compras nuevas.',
    ],
  ] as const)('%s %s → «%s»', async (lng, llave, esperado) => {
    const t = await traducir(lng)
    expect(t(llave)).toBe(esperado)
  })
})
