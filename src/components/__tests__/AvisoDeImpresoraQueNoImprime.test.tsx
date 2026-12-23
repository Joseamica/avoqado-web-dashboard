/** hz:ffa5d034:D3 — el gerente ve en cualquier página del panel qué impresora de cocina no está imprimiendo. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import es from '@/locales/es/printStations.json'

const estado = { permiso: true }
const getKitchenPending = vi.fn()
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/x' }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => estado.permiso }) }))
vi.mock('@/utils/datetime', () => ({ useVenueDateTime: () => ({ formatTime: (d: string) => d.slice(11, 16) }) }))
vi.mock('@/services/printStations.service', () => ({ getKitchenPending: (...a: unknown[]) => getKitchenPending(...a) }))
vi.mock('react-i18next', async () => {
  const { createInstance } = await vi.importActual<typeof import('i18next')>('i18next')
  const i18n = createInstance({ lng: 'es', resources: { es: { printStations: es } }, interpolation: { escapeValue: false } })
  i18n.init()
  return { useTranslation: () => ({ t: i18n.getFixedT('es', 'printStations') }) }
})

import { AvisoDeImpresoraQueNoImprime } from '../AvisoDeImpresoraQueNoImprime'

const aviso = (o: object = {}) => ({
  key: 'cocina',
  station: 'Cocina',
  since: '2026-12-22T14:32:00.000Z',
  total: 2,
  stale: false,
  lastSeenAt: '2026-12-22T14:40:00.000Z',
  devices: [{ id: 'a', name: 'Caja 1' }],
  tickets: [
    { orderNumber: '12', place: 'Mesa 5', failedAt: '2026-12-22T14:32:00.000Z', items: [{ name: 'Taco', quantity: 2 }] },
    { orderNumber: '12', place: 'Mesa 5', failedAt: '2026-12-22T14:36:00.000Z', items: [{ name: 'Agua', quantity: 1 }] },
  ],
  ...o,
})
const pintar = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <AvisoDeImpresoraQueNoImprime />
      </MemoryRouter>
    </QueryClientProvider>,
  )

describe('AvisoDeImpresoraQueNoImprime', () => {
  beforeEach(() => {
    estado.permiso = true
    localStorage.clear()
    getKitchenPending.mockReset()
    vi.useFakeTimers({ now: new Date('2026-12-22T14:41:00.000Z'), shouldAdvanceTime: true })
  })
  afterEach(() => vi.useRealTimers())

  it('dice la estación, desde cuándo y las comandas que faltan', async () => {
    getKitchenPending.mockResolvedValue([aviso()])
    pintar()
    expect(await screen.findByText('Cocina · no imprime desde las 14:32: faltan 2 comandas')).toBeInTheDocument()
    expect(screen.getByText('2 × Taco')).toBeInTheDocument()
    expect(screen.getByText('1 × Agua')).toBeInTheDocument()
    expect(screen.queryByText('Quitar')).toBeNull()
  })

  it('dice qué aparatos lo reportan: puede ser esa tablet la que está en otra red, no la impresora', async () => {
    getKitchenPending.mockResolvedValue([
      aviso({
        devices: [
          { id: 'a', name: 'Caja 1' },
          { id: 'b', name: null },
        ],
      }),
    ])
    pintar()
    expect(await screen.findByText(/^Lo reporta Caja 1, una tablet\. .*ese aparato esté en la misma red/)).toBeInTheDocument()
  })

  it('si el panel se queda sin internet, a los 10 min deja de afirmar', async () => {
    getKitchenPending.mockResolvedValueOnce([aviso()]).mockRejectedValue(new Error('sin red'))
    pintar()
    expect(await screen.findByText(/no imprime desde/)).toBeInTheDocument()
    await act(() => vi.advanceTimersByTimeAsync(11 * 60_000))
    expect(screen.queryByText(/no imprime desde/)).toBeNull()
    expect(screen.getByText(/^Lo último que se supo de Caja 1/)).toBeInTheDocument()
  })

  it('con la lista recortada dice cuántas más faltan', async () => {
    getKitchenPending.mockResolvedValue([aviso({ total: 43 })])
    pintar()
    expect(await screen.findByText('y 41 más')).toBeInTheDocument()
  })

  it('de un aparato callado no afirma, y «Quitar» dura hasta que mande algo nuevo', async () => {
    getKitchenPending.mockResolvedValue([aviso({ key: 'a:7:cocina', stale: true, total: 1 })])
    const { unmount } = pintar()
    expect(await screen.findByText('Lo último que se supo de Caja 1 (14:40): a Cocina le faltaba 1 comanda')).toBeInTheDocument()
    await userEvent.click(screen.getByText('Quitar'))
    expect(screen.queryByRole('status')).toBeNull()
    unmount()

    getKitchenPending.mockResolvedValue([aviso({ key: 'a:8:cocina', stale: true, total: 1 })])
    pintar()
    expect(await screen.findByRole('status')).toBeInTheDocument()
  })

  it('sin nada pendiente no dice nada, y sin permiso ni pregunta', async () => {
    getKitchenPending.mockResolvedValue([])
    pintar()
    await waitFor(() => expect(getKitchenPending).toHaveBeenCalledTimes(1))
    expect(screen.queryByRole('status')).toBeNull()
    estado.permiso = false
    pintar()
    expect(getKitchenPending).toHaveBeenCalledTimes(1)
  })
})
