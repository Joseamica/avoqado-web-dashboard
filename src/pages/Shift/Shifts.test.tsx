// hz:6ce9b604:D1: el aviso en vivo de un turno llega a todos los conectados del negocio y no trae importes. La lista de
// Turnos dice sólo quién abrió o cerró, y sin «Ver turnos» no pinta ningún recuadro.
import { render } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  avisos: [] as Array<Record<string, unknown>>,
  socket: {} as Record<string, (e: Record<string, unknown>) => void>,
  permisos: [] as string[],
}))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'es' } }),
}))
vi.mock('@/api', () => ({ default: { get: () => Promise.resolve({ data: { data: [], meta: { total: 0 } } }) } }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: (p: string) => m.permisos.includes(p) }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ checkFeatureAccess: () => false }) }))
vi.mock('@/utils/datetime', () => ({
  useVenueDateTime: () => ({ formatTime: (s: string) => `hora(${s})`, formatDate: (s: string) => s, venueTimezoneShort: 'CST' }),
}))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: (p: Record<string, unknown>) => m.avisos.push(p) }) }))
vi.mock('@/hooks/use-shift-socket-events', () => ({
  useShiftSocketEvents: (_v: string, cb: Record<string, (e: Record<string, unknown>) => void>) => {
    m.socket = cb
  },
}))
vi.mock('@/hooks/use-payment-socket-events', () => ({ usePaymentSocketEvents: () => {} }))
vi.mock('@/components/data-table', () => ({ default: () => null }))
vi.mock('@/components/AddToAIButton', () => ({ AddToAIButton: () => null }))
vi.mock('@/components/PageTitleWithInfo', () => ({ PageTitleWithInfo: () => null }))
vi.mock('./components/CashDrawerSection', () => ({ CashDrawerSection: () => null }))

import Shifts from './Shifts'

function pintar(permisos: string[]) {
  m.permisos = permisos
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <Shifts />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

const turno = { shiftId: 's1', staffName: 'Cajera Uno', startTime: '2026-12-02T14:00:00.000Z' }

describe('Shifts · aviso en vivo de turno', () => {
  beforeEach(() => {
    m.avisos = []
  })

  it('con «Ver turnos»: el cierre dice quién, sin ninguna cifra, ni la que mande un SERVIDOR anterior', () => {
    pintar(['shifts:read'])
    m.socket.onShiftClosed({ ...turno, status: 'CLOSED' })
    m.socket.onShiftClosed({ ...turno, status: 'CLOSED', totalSales: 4800 })
    expect(m.avisos).toEqual([
      { title: 'notifications.shiftClosed', description: 'Cajera Uno' },
      { title: 'notifications.shiftClosed', description: 'Cajera Uno' },
    ])
  })

  it('con «Ver turnos»: la apertura dice quién y a qué hora', () => {
    pintar(['shifts:read'])
    m.socket.onShiftOpened({ ...turno, status: 'OPEN' })
    expect(m.avisos).toEqual([{ title: 'notifications.shiftOpened', description: 'Cajera Uno - hora(2026-12-02T14:00:00.000Z)' }])
  })

  it('sin «Ver turnos»: ni la apertura ni el cierre pintan un recuadro', () => {
    pintar([])
    m.socket.onShiftOpened({ ...turno, status: 'OPEN' })
    m.socket.onShiftClosed({ ...turno, status: 'CLOSED', totalSales: 4800 })
    expect(m.avisos).toEqual([])
  })
})
