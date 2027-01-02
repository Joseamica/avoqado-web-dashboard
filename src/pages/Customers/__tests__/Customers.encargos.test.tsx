// «Liquidar Saldo» no cobra encargos: aquí, qué se ofrece liquidar, cuánto, y a dónde va lo demás. Textos reales de es/.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import i18next from 'i18next'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import common from '@/locales/es/common.json'
import customers from '@/locales/es/customers.json'

const srv = vi.hoisted(() => ({ getCustomers: vi.fn(), getCustomerGroups: vi.fn(), settleBalance: vi.fn() }))
const h = vi.hoisted(() => ({ sin: [] as string[] }))
const toast = vi.hoisted(() => vi.fn())
vi.mock('@/services/customer.service', () => ({ default: srv, ...srv }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/hooks/use-access', () => ({
  useAccess: () => {
    const can = (p: string) => !h.sin.includes(p)
    return { can, canAny: (p: string[]) => p.some(can), canAll: (p: string[]) => p.every(can), isLoading: false }
  },
}))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: { timezone: 'America/Mexico_City' } }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/demo' }) }))
vi.mock('../components/CustomersAwaitingApproval', () => ({ CustomersAwaitingApproval: () => null }))
vi.mock('../components/PrivacyNoticeModal', () => ({ PrivacyNoticeModal: () => null }))

import Customers from '../Customers'

/** Alguien que debe, como lo contesta hoy el SERVIDOR: sin nada de encargos. */
const DEBE = {
  id: 'c1',
  firstName: 'Cliente',
  lastName: 'De Prueba',
  email: null,
  phone: '+52 55 0000 0000',
  customerGroup: null,
  loyaltyPoints: 0,
  totalVisits: 1,
  visitCount: 1,
  totalSpent: 0,
  lastVisit: null,
  active: true,
  createdAt: '2027-01-07T18:00:00Z',
  updatedAt: '2027-01-07T18:00:00Z',
  pendingOrderCount: 3,
  pendingBalance: 1500.1,
}
const FRASE = 'Debe $1,000.05 de encargos: se cobra en cada encargo.'
const DE_ENCARGOS = { pendingInWorkOrders: { count: 2, amount: 1000.05 } }
const SOLO_ENCARGOS = { ...DE_ENCARGOS, pendingOrderCount: 2, pendingBalance: 1000.05 }

async function pintar(mas: object = {}) {
  srv.getCustomers.mockResolvedValue({ data: [{ ...DEBE, ...mas }], meta: { totalCount: 1, totalPages: 1, currentPage: 1, pageSize: 20 } })
  const i18n = i18next.createInstance()
  void i18n.use(initReactI18next).init({
    lng: 'es',
    defaultNS: 'common',
    interpolation: { escapeValue: false },
    resources: { es: { common, customers } },
  })
  const router = createMemoryRouter(
    [
      { path: '/venues/demo/customers', element: <Customers /> },
      { path: '/venues/demo/work-orders', element: <p>Los encargos</p> },
    ],
    { initialEntries: ['/venues/demo/customers'] },
  )
  render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </I18nextProvider>,
  )
  const renglon = (await screen.findByText('Cliente De Prueba')).closest('tr')!
  await userEvent.click(within(renglon).getByRole('button'))
  await screen.findByRole('menu')
  return () => router.state.location.pathname + router.state.location.search
}
const opciones = () => screen.getAllByRole('menuitem').map(o => o.textContent)
/** Abre «Liquidar Saldo» y devuelve su ventana y las dos cifras que enseña. */
async function abrirLiquidar() {
  await userEvent.click(screen.getByRole('menuitem', { name: 'Liquidar Saldo' }))
  const ventana = within(await screen.findByRole('dialog'))
  const cifra = (texto: string) => ventana.getByText(texto).nextElementSibling!.textContent
  return { ventana, cifras: [cifra('Órdenes pendientes'), cifra('Saldo total')] }
}

beforeEach(() => {
  h.sin = []
  srv.getCustomerGroups.mockResolvedValue({ data: [] })
  srv.settleBalance.mockResolvedValue({ settledOrderCount: 3, settledAmount: 1500.1, message: '' })
})

describe('Clientes · «Liquidar Saldo» y los encargos', () => {
  it('sin nada de encargos (la respuesta de hoy), liquida todo y lo avisa como siempre', async () => {
    await pintar()
    expect(opciones()).toEqual(['Editar', 'Liquidar Saldo', 'Eliminar'])
    const { ventana, cifras } = await abrirLiquidar()
    expect(cifras).toEqual(['3', '$1,500.10'])
    expect(ventana.queryByText(/encargo/i)).toBeNull()
    await userEvent.click(ventana.getByRole('button', { name: 'Liquidar Saldo' }))
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith({
        title: 'Saldo Liquidado',
        description: 'Se liquidaron 3 orden(es) por un total de $1,500.10',
      }),
    )
  })

  it('en cero encargos, igual que sin el campo', async () => {
    await pintar({ pendingInWorkOrders: { count: 0, amount: 0 } })
    expect(opciones()).toEqual(['Editar', 'Liquidar Saldo', 'Eliminar'])
    const { ventana, cifras } = await abrirLiquidar()
    expect(cifras).toEqual(['3', '$1,500.10'])
    expect(ventana.queryByText(/encargo/i)).toBeNull()
  })

  it('si además debe encargos: cuenta sólo lo que de verdad se liquida y lleva a los suyos', async () => {
    const donde = await pintar(DE_ENCARGOS)
    expect(opciones()).toEqual(['Editar', 'Liquidar Saldo', FRASE, 'Eliminar'])
    const { ventana, cifras } = await abrirLiquidar()
    expect(cifras).toEqual(['1', '$500.05'])
    await userEvent.click(ventana.getByRole('link', { name: FRASE }))
    expect(donde()).toBe('/venues/demo/work-orders?view=owed&q=525500000000')
  })

  it('si sólo debe encargos no hay nada que liquidar: queda la frase, que lleva a los suyos', async () => {
    const donde = await pintar(SOLO_ENCARGOS)
    expect(opciones()).toEqual(['Editar', FRASE, 'Eliminar'])
    await userEvent.click(screen.getByRole('menuitem', { name: FRASE }))
    expect(donde()).toBe('/venues/demo/work-orders?view=owed&q=525500000000')
  })

  it.each([
    ['sin teléfono', { phone: null }],
    ['con un teléfono a medias', { phone: '5500' }],
  ])('%s, se buscan por su nombre', async (_caso, mas) => {
    const donde = await pintar({ ...SOLO_ENCARGOS, ...mas })
    await userEvent.click(screen.getByRole('menuitem', { name: FRASE }))
    expect(donde()).toBe('/venues/demo/work-orders?view=owed&q=Cliente+De+Prueba')
  })

  it('quien no puede ver encargos lee la frase, sin una liga que no le abriría', async () => {
    h.sin = ['work-orders:read']
    await pintar(SOLO_ENCARGOS)
    expect(opciones()).toEqual(['Editar', 'Eliminar'])
    expect(within(screen.getByRole('menu')).getByText(FRASE)).toBeInTheDocument()
  })

  it('si liquidó lo demás y además debe encargos, avisa lo que sí liquidó', async () => {
    srv.settleBalance.mockResolvedValue({ settledOrderCount: 1, settledAmount: 500.1, message: '', ...DE_ENCARGOS })
    await pintar(DE_ENCARGOS)
    const { ventana } = await abrirLiquidar()
    await userEvent.click(ventana.getByRole('button', { name: 'Liquidar Saldo' }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: expect.stringContaining('$500.10') })))
  })

  it('🔴 si al liquidar ya sólo quedaban encargos, dice que no quedaba nada por liquidar, y luego lo que debe', async () => {
    srv.settleBalance.mockResolvedValue({ settledOrderCount: 0, settledAmount: 0, message: '', ...DE_ENCARGOS })
    await pintar()
    const { ventana } = await abrirLiquidar()
    await userEvent.click(ventana.getByRole('button', { name: 'Liquidar Saldo' }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: 'Ya no quedaba nada por liquidar', description: FRASE }))
    expect(toast).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })
})
