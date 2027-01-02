// Cuentas por cobrar con encargos: su renglón lleva a la ficha, que es donde se cobra; los demás siguen iguales. Textos reales de es/.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import i18next from 'i18next'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import common from '@/locales/es/common.json'
import reports from '@/locales/es/reports.json'
import workOrders from '@/locales/es/workOrders.json'

const m = vi.hoisted(() => ({ get: vi.fn(), sin: [] as string[], giro: undefined as string | undefined }))
vi.mock('@/api', () => ({ default: { get: m.get } }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: (p: string) => !m.sin.includes(p) }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/demo' }) }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: { type: m.giro, timezone: 'America/Mexico_City' } }) }))
vi.mock('@/hooks/use-role-config', () => ({ useRoleConfig: () => ({ configs: [] }) }))

import PayLaterAging from '../PayLaterAging'

/** Un renglón como lo contesta hoy el SERVIDOR: sin nada de encargos. */
const cuenta = (id: string, orderNumber: string, mas: object = {}) => ({
  id,
  orderNumber,
  total: 1000,
  paidAmount: 0,
  remainingBalance: 1000,
  daysOld: 3,
  createdAt: '2027-01-07T18:00:00Z',
  tableName: null,
  customerId: 'c1',
  customer: { name: 'Cliente', phone: null },
  ...mas,
})
const VENTA = cuenta('o1', 'ORD-77')
const ENCARGO = cuenta('o2', 'E-0142', { workOrderId: 'e1', folio: 'E-0142', dueOn: '2027-01-12' })

function pintar(...orders: object[]) {
  const ceros = Object.fromEntries(
    ['0_30', '31_60', '61_90', '90_plus'].flatMap(b => [
      [`aging_${b}_total`, 0],
      [`aging_${b}_count`, 0],
    ]),
  )
  m.get.mockResolvedValue({
    data: {
      success: true,
      data: {
        summary: { ...ceros, total_balance: 1000 * orders.length, total_count: orders.length },
        orders: { aging_0_30: orders, aging_31_60: [], aging_61_90: [], aging_90_plus: [] },
      },
    },
  })
  const i18n = i18next.createInstance()
  void i18n.use(initReactI18next).init({
    lng: 'es',
    defaultNS: 'common',
    interpolation: { escapeValue: false },
    resources: { es: { common, reports, workOrders } },
  })
  const router = createMemoryRouter(
    [
      { path: '/venues/demo/reports/pay-later-aging', element: <PayLaterAging /> },
      { path: '*', element: <p>Otra página</p> },
    ],
    { initialEntries: ['/venues/demo/reports/pay-later-aging'] },
  )
  render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </I18nextProvider>,
  )
  return () => router.state.location.pathname
}
const renglon = async (numero: string) => (await screen.findByText(numero)).closest('tr')!
async function opciones(numero: string) {
  await userEvent.click(within(await renglon(numero)).getByRole('button'))
  return (await screen.findAllByRole('menuitem')).map(o => o.textContent)
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-10T18:00:00Z') })
  m.sin = []
  m.giro = undefined
})
afterEach(() => vi.useRealTimers())

describe('Cuentas por cobrar · encargos', () => {
  it('sin nada de encargos (la respuesta de hoy), el renglón y sus opciones son los de siempre', async () => {
    pintar(VENTA)
    expect(within(await renglon('ORD-77')).queryByRole('link')).toBeNull()
    expect(await opciones('ORD-77')).toEqual(['Ver cuenta', 'Ver Cliente', 'Liquidar cuenta', 'Cancelar cuenta'])
    expect(await renglon('ORD-77')).not.toHaveTextContent(/venc/)
  })

  it('el de un encargo no se liquida ni se cancela aquí: lleva a su ficha', async () => {
    const donde = pintar(VENTA, ENCARGO)
    expect(await opciones('E-0142')).toEqual(['Ver encargo', 'Ver Cliente'])
    await userEvent.click(screen.getByRole('menuitem', { name: 'Ver encargo' }))
    expect(donde()).toBe('/venues/demo/work-orders/e1')
  })

  it('su número también abre la ficha; el de una venta junto a él sigue igual', async () => {
    const donde = pintar(VENTA, ENCARGO)
    expect(within(await renglon('ORD-77')).queryByRole('link')).toBeNull()
    expect(await opciones('ORD-77')).toEqual(['Ver cuenta', 'Ver Cliente', 'Liquidar cuenta', 'Cancelar cuenta'])
    await userEvent.keyboard('{Escape}')
    await userEvent.click(screen.getByRole('link', { name: 'E-0142' }))
    expect(donde()).toBe('/venues/demo/work-orders/e1')
  })

  it('dice qué día quedó de pagar; vencido, en rojo y con la palabra', async () => {
    pintar(
      ENCARGO,
      { ...ENCARGO, id: 'o3', orderNumber: 'E-0143', dueOn: '2027-01-09' },
      { ...ENCARGO, id: 'o4', orderNumber: 'E-0144', dueOn: null },
    )
    expect(within(await renglon('E-0142')).getByText('vence el 12 ene')).not.toHaveClass('text-destructive')
    expect(within(await renglon('E-0143')).getByText('venció el 9 ene')).toHaveClass('text-destructive')
    expect(await renglon('E-0144')).not.toHaveTextContent(/venc/)
  })

  it('quien no puede ver encargos no tiene una liga que no le abriría, y tampoco lo cobra aquí', async () => {
    m.sin = ['work-orders:read']
    pintar(ENCARGO)
    expect(within(await renglon('E-0142')).queryByRole('link')).toBeNull()
    expect(await opciones('E-0142')).toEqual(['Ver cuenta', 'Ver Cliente'])
  })

  it.each([
    ['RESTAURANT', 'Mesa', 'Buscar por folio, cliente o mesa...'],
    ['JEWELRY', 'Caja', 'Buscar por folio, cliente o caja...'],
    ['SALON', 'Estación', 'Buscar por folio, cliente o estación...'],
  ])('🔴 la palabra es la del giro, como en «Ventas» (%s): un negocio sin mesas no lee «Mesa»', async (giro, columna, buscador) => {
    m.giro = giro
    pintar(ENCARGO, { ...VENTA, tableName: 'Terraza 4' })
    await renglon('E-0142')
    expect(screen.getByRole('columnheader', { name: columna })).toBeInTheDocument()
    expect(screen.getByPlaceholderText(buscador)).toBeInTheDocument()
  })

  it('🔴 si ninguna cuenta tiene mesa, no sale la columna ni la nombra el buscador: «Caja» junto al dinero se leía como la de efectivo', async () => {
    m.giro = 'JEWELRY'
    pintar(ENCARGO, VENTA)
    await renglon('E-0142')
    expect(screen.queryByRole('columnheader', { name: 'Caja' })).toBeNull()
    expect(screen.getByPlaceholderText('Buscar por folio o cliente...')).toBeInTheDocument()
  })
})
