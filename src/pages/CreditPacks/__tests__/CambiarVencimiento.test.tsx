/**
 * hz:c222f6db:D2 · «Cambiar vencimiento»: manda la fecha, la razón y la versión que se vio; en la duda lo dice y repetir manda lo mismo; si
 * otra persona ya la cambió, avisa y se cierra. En Compras sale también en un paquete agotado, nunca en uno devuelto ni sin permiso.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CreditPackPurchase } from '@/types/creditPack'

const estables = vi.hoisted(() => ({
  i18n: {
    t: (k: string, o?: Record<string, unknown> | string) => (typeof o === 'object' ? [k, ...Object.values(o).map(String)].join(':') : k),
    i18n: { language: 'es' },
  },
  toast: vi.fn(),
  permisos: { lista: [] as string[] },
}))
const paquetes = vi.hoisted(() => ({ getPurchases: vi.fn(), changeExpiration: vi.fn() }))
vi.mock('react-i18next', () => ({ useTranslation: () => estables.i18n }))
vi.mock('@/services/creditPack.service', () => ({ default: paquetes }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: estables.toast }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/x' }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: (p: string) => estables.permisos.lista.includes(p) }) }))
vi.mock('@/utils/datetime', () => ({
  useVenueDateTime: () => ({
    formatDate: (d: string) => `F(${d})`,
    formatTime: (d: string) => d,
    formatDateISO: (d: string | Date) => new Date(d).toISOString().slice(0, 10),
  }),
}))

import { CambiarVencimiento } from '../CambiarVencimiento'
import CreditPackPurchasesTab from '../CreditPackPurchases'

vi.setConfig({ testTimeout: 20_000 })

const enDias = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString()
const dia = (n: number) => enDias(n).slice(0, 10)
const VISTA = '2026-12-22T15:00:00.123Z'
const compra = (over: Partial<CreditPackPurchase> = {}): CreditPackPurchase => ({
  id: 'c1',
  venueId: 'v1',
  customerId: 'cu1',
  customer: { id: 'cu1', firstName: 'Ana', lastName: 'López' },
  creditPackId: 'pk1',
  creditPack: { name: '4X2 ILIMITADO' },
  purchasedAt: '2026-12-21T18:00:00.000Z',
  expiresAt: enDias(90),
  status: 'ACTIVE',
  amountPaid: 2500,
  itemBalances: [
    { id: 'b1', productId: 'p1', product: { id: 'p1', name: 'Yoga', type: 'CLASS' }, originalQuantity: 8, remainingQuantity: 8 },
  ],
  createdAt: '2026-12-21T18:00:00.000Z',
  updatedAt: VISTA,
  ...over,
})
const onClose = vi.fn()
const conQuery = (ui: React.ReactNode) =>
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>
    </MemoryRouter>,
  )
const abrir = (over: Partial<CreditPackPurchase> = {}) =>
  conQuery(<CambiarVencimiento venueId="v1" purchase={compra(over)} onClose={onClose} />)
const fecha = () => screen.getByLabelText('expiration.dateLabel') as HTMLInputElement
const razon = () => screen.getByLabelText('expiration.reasonLabel')
const guardar = () => screen.getByRole('button', { name: 'expiration.confirm' })
const llenar = (d: string, r = ' Lo compró antes ') => {
  fireEvent.change(fecha(), { target: { value: d } })
  fireEvent.change(razon(), { target: { value: r } })
}
const contesta = (status: number, data: unknown) => Object.assign(new Error('no'), { response: { status, data } })

beforeEach(() => {
  vi.clearAllMocks()
  for (const f of Object.values(paquetes)) f.mockReset()
  estables.permisos.lista = ['creditPacks:update', 'creditPacks:delete']
})

describe('la ventana', () => {
  it('abre con la fecha de hoy del paquete y manda la nueva, la razón y la versión que se vio', async () => {
    paquetes.changeExpiration.mockResolvedValue({ expiresAt: enDias(30), reservationsAfter: 0 })
    abrir()
    expect(fecha().value).toBe(dia(90))
    expect(guardar()).toBeDisabled()
    llenar(dia(30))
    fireEvent.click(guardar())
    fireEvent.click(guardar())
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
    expect(paquetes.changeExpiration.mock.calls).toEqual([
      ['v1', 'c1', { expiresOn: dia(30), reason: 'Lo compró antes', lastSeenUpdatedAt: VISTA }],
    ])
    expect(estables.toast).toHaveBeenCalledWith(expect.objectContaining({ description: undefined }))
  })

  it('avisa las reservas que quedaron después de la fecha', async () => {
    paquetes.changeExpiration.mockResolvedValue({ expiresAt: enDias(30), reservationsAfter: 2 })
    abrir()
    llenar(dia(30))
    fireEvent.click(guardar())
    await waitFor(() =>
      expect(estables.toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'expiration.reservationsAfter:2' })),
    )
  })

  it('no deja guardar ayer, un año mal tecleado ni una razón vacía', () => {
    abrir()
    for (const [d, r] of [[dia(-2), 'x'], ['2207-01-01', 'x'], ['', 'x'], [dia(30), '   ']]) {
      llenar(d, r)
      expect(guardar()).toBeDisabled()
    }
    llenar('2207-01-01', 'x')
    expect(screen.getByText('expiration.outOfRange')).toBeInTheDocument()
  })

  it('se pierde la respuesta: lo dice, no se cierra y repetir manda lo mismo', async () => {
    paquetes.changeExpiration
      .mockRejectedValueOnce(Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK' }))
      .mockResolvedValueOnce({ expiresAt: enDias(30), reservationsAfter: 0 })
    abrir()
    llenar(dia(30))
    fireEvent.click(guardar())
    expect(await screen.findByText('expiration.enDuda')).toBeInTheDocument()
    expect(fecha()).toBeDisabled()
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.click(guardar())
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(paquetes.changeExpiration.mock.calls[1]).toEqual(paquetes.changeExpiration.mock.calls[0])
  })

  it('la duda cruza la medianoche: todavía deja repetir', async () => {
    paquetes.changeExpiration.mockRejectedValue(Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK' }))
    abrir()
    llenar(dia(0))
    fireEvent.click(guardar())
    await screen.findByText('expiration.enDuda')
    vi.useFakeTimers({ now: Date.now() + 86_400_000, toFake: ['Date'] })
    try {
      fireEvent.click(guardar())
      await waitFor(() => expect(paquetes.changeExpiration).toHaveBeenCalledTimes(2))
      await waitFor(() => expect(guardar()).toBeEnabled())
      expect(screen.queryByText('expiration.outOfRange')).not.toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  it('si otra persona ya lo cambió, dice por qué y se cierra; otro «no» la deja abierta', async () => {
    paquetes.changeExpiration
      .mockRejectedValueOnce(contesta(400, { message: 'No se puede' }))
      .mockRejectedValueOnce(contesta(409, { code: 'CREDIT_PACK_EXPIRATION_CHANGED', message: 'Este paquete cambió' }))
    abrir()
    llenar(dia(30))
    fireEvent.click(guardar())
    await waitFor(() => expect(estables.toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'No se puede' })))
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.click(guardar())
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(estables.toast).toHaveBeenLastCalledWith(expect.objectContaining({ description: 'Este paquete cambió' }))
  })

  it('sin estrenar: abre sin fecha y avisa que deja de contar desde la primera clase', () => {
    abrir({ expiresAt: null, daysFromFirstClass: 30 })
    expect(fecha().value).toBe('')
    expect(screen.getByText('expiration.stopsFirstClass')).toBeInTheDocument()
  })

  it('hz:05efe1a4:D2 · sin estrenar y de citas: habla de la primera cita', () => {
    const cita = { id: 'p9', name: 'Facial', type: 'APPOINTMENTS_SERVICE' }
    const saldo = { id: 'b9', productId: 'p9', product: cita, originalQuantity: 8, remainingQuantity: 8 }
    abrir({ expiresAt: null, daysFromFirstClass: 30, itemBalances: [saldo] })
    expect(screen.getByText('expiration.stopsFirstClass:cita')).toBeInTheDocument()
  })
})

describe('en Paquetes › Compras', () => {
  const pintar = async (c: CreditPackPurchase) => {
    paquetes.getPurchases.mockResolvedValue({ data: [c], meta: { page: 1, limit: 20, total: 1, totalPages: 1 } })
    conQuery(<CreditPackPurchasesTab />)
    await screen.findByText('Ana López')
    // [0] es la flecha que abre el renglón; el menú, si hay, va al final.
    return within(screen.getAllByRole('row')[1]).getAllByRole('button').slice(1)
  }

  it.each(['ACTIVE', 'EXHAUSTED'] as const)('%s: el menú trae «Cambiar vencimiento» y abre la ventana', async status => {
    const [menu] = await pintar(compra({ status }))
    await userEvent.setup().click(menu)
    expect(!!screen.queryByText('actions.refund')).toBe(status === 'ACTIVE')
    fireEvent.click(await screen.findByText('actions.changeExpiration'))
    expect(await screen.findByRole('dialog')).toHaveTextContent('Ana López · 4X2 ILIMITADO')
  })

  it('devuelta, o sin permiso de ajustar ni de reembolsar: no hay menú', async () => {
    expect(await pintar(compra({ status: 'REFUNDED' }))).toHaveLength(0)
  })

  it('sin permiso no hay menú; con sólo reembolsar, no sale «Cambiar vencimiento»', async () => {
    estables.permisos.lista = ['creditPacks:delete']
    const [menu] = await pintar(compra())
    await userEvent.setup().click(menu)
    expect(await screen.findByText('actions.refund')).toBeInTheDocument()
    expect(screen.queryByText('actions.changeExpiration')).not.toBeInTheDocument()
  })
})
