/**
 * El buscador de Cuentas por cobrar filtra por orden, cliente (nombre o teléfono) y mesa: salía en la pantalla y no hacía nada
 * (hz:c222f6db:D6).
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import reports from '@/locales/es/reports.json'
import orders from '@/locales/es/orders.json'
import PayLaterAging from '../PayLaterAging'

const m = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), toast: vi.fn(), permissions: [] as string[] }))
vi.mock('@/api', () => ({ default: { get: (...a: unknown[]) => m.get(...a), post: (...a: unknown[]) => m.post(...a) } }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: (p: string) => m.permissions.includes(p) }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/hooks/use-terminology', () => ({ useTerminology: () => ({ term: (k: string) => k }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: m.toast }) }))
vi.mock('@/utils/datetime', () => ({ useVenueDateTime: () => ({ formatDate: (v: string) => v }) }))
vi.mock('react-i18next', () => ({
  useTranslation: (ns: string) => ({
    t: (key: string | string[], opts?: Record<string, unknown>) => {
      const k = Array.isArray(key) ? key[0] : String(key)
      const raw = k.split('.').reduce<any>((obj, part) => obj?.[part], ns === 'orders' ? orders : reports)
      return typeof raw === 'string' ? raw.replace(/\{\{(\w+)\}\}/g, (_, p) => String(opts?.[p] ?? '')) : k
    },
    i18n: { language: 'es' },
  }),
}))

const cuenta = (n: number, name: string | null, phone: string | null, tableName: string | null, daysOld = 5) => ({
  id: `o${n}`,
  orderNumber: `ORD-${n}`,
  total: 100,
  paidAmount: 0,
  remainingBalance: 100,
  daysOld,
  createdAt: '2026-10-21T18:00:00Z',
  tableName,
  customerId: null,
  customer: name ? { name, phone } : null,
})
const TODAS = ['ORD-71', 'ORD-82', 'ORD-93']

beforeEach(() => {
  vi.clearAllMocks()
  const grupo = (g: string, n: number) => ({ [`aging_${g}_total`]: n * 100, [`aging_${g}_count`]: n })
  m.get.mockResolvedValue({
    data: {
      success: true,
      data: {
        summary: { ...grupo('0_30', 2), ...grupo('31_60', 1), ...grupo('61_90', 0), ...grupo('90_plus', 0), total_balance: 300, total_count: 3 },
        orders: {
          aging_0_30: [cuenta(71, 'José Ramírez', '+52 55 1234 5678', null), cuenta(82, null, null, 'Terraza 4')],
          aging_31_60: [cuenta(93, 'Ana López', null, null, 40)],
          aging_61_90: [],
          aging_90_plus: [],
        },
      },
    },
  })
})

describe('Cuentas por cobrar — buscador', () => {
  it.each([
    ['el número de orden', 'ord-82', ['ORD-82']],
    ['el nombre, sin acentos ni mayúsculas', 'jose ram', ['ORD-71']],
    ['el teléfono, aunque se guarde con espacios y lada', '5512345678', ['ORD-71']],
    ['el teléfono escrito con guiones', '55-1234', ['ORD-71']],
    ['la mesa', 'terraza', ['ORD-82']],
    ['algo pegado con espacios de más', '  ana lópez ', ['ORD-93']],
    ['nada que coincida', 'zzz', []],
    ['sólo espacios: salen todas', '   ', TODAS],
  ])('busca por %s', async (_, texto, esperadas) => {
    const user = userEvent.setup()
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter>
          <PayLaterAging />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    await screen.findByText('ORD-71')
    await user.type(screen.getByPlaceholderText(/^Buscar por orden/), texto)
    await waitFor(() => expect(TODAS.filter(o => screen.queryByText(o))).toEqual(esperadas))
  })
})

describe('Cuentas por cobrar — buscar a quien tiene el teléfono oculto (hz:e255fb63:D1)', () => {
  const RUTA = '/api/v1/dashboard/venues/v1/customers'
  const oculta = { ...cuenta(71, 'Rosa Lirio', null, null), customerId: 'c1', contactoOculto: undefined as unknown }
  Object.assign(oculta.customer!, { contactoOculto: { telefono: true, correo: false } })
  const buscar = async (texto: string) => {
    const user = userEvent.setup()
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter>
          <PayLaterAging />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    await screen.findByText('ORD-71')
    await user.type(screen.getByPlaceholderText(/^Buscar por orden/), texto)
  }
  beforeEach(() => {
    m.permissions = ['customers:read']
    const reporte = { data: { success: true, data: { summary: { total_count: 2 }, orders: { aging_0_30: [oculta, cuenta(82, 'Eva', null, null)], aging_31_60: [], aging_61_90: [], aging_90_plus: [] } } } }
    m.get.mockImplementation(async (url: string) => (url.startsWith(RUTA) ? { data: { data: [{ id: 'c1' }], meta: {} } } : reporte))
  })

  it('🔴 el SERVIDOR dice de quién es el número completo y su cuenta sale', async () => {
    await buscar('5512345678')
    await waitFor(() => expect(screen.queryByText('ORD-82')).not.toBeInTheDocument())
    expect(await screen.findByText('ORD-71')).toBeInTheDocument()
    const pedidas = m.get.mock.calls.filter(([url]) => String(url).startsWith(RUTA))
    expect(JSON.stringify(pedidas)).toContain('5512345678')
  })

  it('si esa pregunta falla lo dice: no es que nadie deba', async () => {
    const reporte = await m.get('/reporte')
    m.get.mockImplementation(async (url: string) => {
      if (url.startsWith(RUTA)) throw Object.assign(new Error('sin permiso'), { response: { status: 403 } })
      return reporte
    })
    await buscar('5512345678')
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.queryByText('no_results')).not.toBeInTheDocument()
  })

  it('por nombre no hace falta preguntarle', async () => {
    await buscar('rosa')
    await waitFor(() => expect(screen.queryByText('ORD-82')).not.toBeInTheDocument())
    expect(screen.getByText('ORD-71')).toBeInTheDocument()
    expect(m.get.mock.calls.filter(([url]) => String(url).startsWith(RUTA))).toEqual([])
  })
})
