/** «Cajón abierto sin venta» (hz:e255fb63:D1): lo que ve el dueño, con los textos de verdad. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  puede: true,
  total: 0,
  falla: false,
  espera: null as Promise<void> | null,
  filas: null as unknown[] | null,
  pedidos: [] as unknown[],
}))

vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: (p: string) => h.puede && p === 'cash-drawer:view-expected' }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/utils/datetime', () => ({ useVenueDateTime: () => ({ formatDateTime: (s: string) => s }) }))
vi.mock('react-i18next', async () => {
  const es = (await import('@/locales/es/shifts.json')).default as Record<string, unknown>
  return {
    useTranslation: () => ({
      t: (k: string, o: Record<string, unknown> = {}) => {
        const busca = (llave: string) => llave.split('.').reduce<any>((n, p) => n?.[p], es)
        const texto = busca('count' in o ? `${k}_${o.count === 1 ? 'one' : 'other'}` : k) ?? k
        return String(texto).replace(/{{(\w+)}}/g, (_, v) => String(o[v]))
      },
    }),
  }
})
const fila = (over: Record<string, unknown>) => ({
  id: 'a',
  openedAt: '2026-12-28T18:05:00.000Z',
  openedAtIsArrival: false,
  receivedAt: '2026-12-28T18:05:01.000Z',
  staffName: 'Lupita',
  authorizedByName: null,
  uploadedByName: null,
  deviceName: 'Caja 1',
  result: 'SENT',
  ...over,
})
vi.mock('@/api', () => ({
  default: {
    get: async (url: string, config: { params: { page: number; pageSize: number } }) => {
      h.pedidos.push({ url, ...config.params })
      await h.espera
      if (h.falla) return Promise.reject(Object.assign(new Error('x'), { response: { status: 500 } }))
      const opens =
        h.filas ??
        (h.total === 0
          ? []
          : config.params.page === 1
            ? [
                fila({}),
                fila({
                  id: 'b',
                  staffName: 'Beto',
                  authorizedByName: 'Gerente Ana',
                  uploadedByName: 'Lupita',
                  result: 'UNKNOWN',
                  deviceName: null,
                }),
              ]
            : [fila({ id: 'c', staffName: 'De la página 2', result: 'FAILED' })])
      return Promise.resolve({
        data: { opens, pagination: { page: config.params.page, pageSize: 10, total: h.total, totalPages: Math.ceil(h.total / 10) } },
      })
    },
  },
}))

import { CajonSinVenta } from './CajonSinVenta'

const pintar = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <CajonSinVenta />
    </QueryClientProvider>,
  )

beforeEach(() => Object.assign(h, { puede: true, total: 0, falla: false, espera: null, filas: null, pedidos: [] }))

describe('Cajón abierto sin venta', () => {
  it('dice quién lo abrió, quién lo autorizó y qué se sabe de la orden', async () => {
    h.total = 2
    pintar()
    expect(await screen.findByText('Beto')).toBeInTheDocument()
    expect(screen.getByTestId('cajon-sin-venta-total')).toHaveTextContent('2 veces en total')
    expect(screen.getByText('Gerente Ana')).toBeInTheDocument()
    expect(screen.getByText('Se registró después, con la sesión de Lupita')).toBeInTheDocument()
    expect(screen.getByText('Orden enviada al cajón')).toBeInTheDocument()
    expect(screen.getByText('Sin confirmar')).toBeInTheDocument()
    expect(h.pedidos).toEqual([{ url: '/api/v1/dashboard/venues/v1/cash-drawer/no-sale-opens', page: 1, pageSize: 10 }])
  })

  it('pide la página siguiente al SERVIDOR', async () => {
    h.total = 11
    pintar()
    fireEvent.click(await screen.findByRole('button', { name: 'Página siguiente' }))
    expect(await screen.findByText('De la página 2')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Página siguiente' })).toBeDisabled()
  })

  it('mientras baja la siguiente sigue diciendo «Página 1», y si falla se puede volver a la primera (Codex r1 #6)', async () => {
    h.total = 11
    pintar()
    await screen.findByText('Beto')
    let suelta = () => {}
    h.espera = new Promise<void>(r => (suelta = r))
    fireEvent.click(screen.getByRole('button', { name: 'Página siguiente' }))
    expect(screen.getByText('Beto')).toBeInTheDocument()
    expect(screen.getByText('Página 1 de 2')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Página siguiente' })).toBeDisabled()
    h.falla = true
    suelta()
    fireEvent.click(await screen.findByRole('button', { name: 'loadFailure.backToFirstPage' }))
    expect(await screen.findByText('Beto')).toBeInTheDocument()
  })

  it('lo que subió tarde dice cuándo llegó, y lo del reloj reiniciado que es la hora de llegada (Codex r1 #4)', async () => {
    h.total = 1
    h.filas = [
      fila({ receivedAt: '2026-12-29T01:00:00.000Z' }),
      fila({ id: 'b', openedAt: '2026-12-29T02:00:00.000Z', receivedAt: '2026-12-29T02:00:00.000Z', openedAtIsArrival: true }),
    ]
    pintar()
    expect(await screen.findByText('Llegó el 2026-12-29T01:00:00.000Z')).toBeInTheDocument()
    expect(screen.getByText('Hora en que llegó el registro')).toBeInTheDocument()
  })

  it('sin ninguna lo dice, y un fallo no se ve como «ninguna»', async () => {
    const { unmount } = pintar()
    expect(
      await screen.findByText(
        'Aún no hay registros de cajón abierto sin una venta. Los de una caja sin internet llegan cuando se reconecta.',
      ),
    ).toBeInTheDocument()
    unmount()
    h.falla = true
    pintar()
    await vi.waitFor(() => expect(screen.queryByText('Cargando…')).not.toBeInTheDocument())
    expect(
      screen.queryByText('Aún no hay registros de cajón abierto sin una venta. Los de una caja sin internet llegan cuando se reconecta.'),
    ).not.toBeInTheDocument()
  })

  it('quien no ve el efectivo esperado no la ve ni la pide', () => {
    h.puede = false
    const { container } = pintar()
    expect(container).toBeEmptyDOMElement()
    expect(h.pedidos).toEqual([])
  })
})
