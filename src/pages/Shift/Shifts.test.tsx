// hz:6ce9b604:D1: el aviso en vivo de un turno llega a todos los conectados del negocio y no trae importes. La lista de
// Turnos dice sólo quién abrió o cerró, y el recuadro sale sólo si el SERVIDOR entrega la lista (él revisa «Ver turnos»):
// el permiso que el panel tenga guardado no decide, ni para pintarlo ni para callarlo.
import { render, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  avisos: [] as Array<Record<string, unknown>>,
  socket: {} as Record<string, (e: Record<string, unknown>) => Promise<void>>,
  permisos: [] as string[],
  niega: false,
  lecturas: 0,
}))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'es' } }),
}))
vi.mock('@/api', () => ({
  default: {
    get: () => {
      m.lecturas++
      return m.niega
        ? Promise.reject(Object.assign(new Error('Forbidden'), { response: { status: 403 } }))
        : Promise.resolve({ data: { data: [], meta: { total: 0 } } })
    },
  },
}))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: (p: string) => m.permisos.includes(p) }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ checkFeatureAccess: () => false }) }))
vi.mock('@/utils/datetime', () => ({
  useVenueDateTime: () => ({ formatTime: (s: string) => `hora(${s})`, formatDate: (s: string) => s, venueTimezoneShort: 'CST' }),
}))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: (p: Record<string, unknown>) => m.avisos.push(p) }) }))
vi.mock('@/hooks/use-shift-socket-events', () => ({
  useShiftSocketEvents: (_v: string, cb: Record<string, (e: Record<string, unknown>) => Promise<void>>) => {
    m.socket = cb
  },
}))
vi.mock('@/hooks/use-payment-socket-events', () => ({ usePaymentSocketEvents: () => {} }))
vi.mock('@/components/data-table', () => ({ default: () => null }))
vi.mock('@/components/AddToAIButton', () => ({ AddToAIButton: () => null }))
vi.mock('@/components/PageTitleWithInfo', () => ({ PageTitleWithInfo: () => null }))
vi.mock('./components/CashDrawerSection', () => ({ CashDrawerSection: () => null }))

import Shifts from './Shifts'

/** Abre la lista y espera a que cargue. `permisos` = lo que el PANEL tiene guardado (no lo que diga el SERVIDOR). */
async function abrirLista(permisos: string[]) {
  m.permisos = permisos
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <Shifts />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  await waitFor(() => expect(m.lecturas).toBeGreaterThan(0))
  await waitFor(() => expect(qc.isFetching()).toBe(0))
}

const turno = { shiftId: 's1', staffName: 'Cajera Uno', startTime: '2026-12-02T14:00:00.000Z' }

describe('Shifts · aviso en vivo de turno', () => {
  beforeEach(() => {
    m.avisos = []
    m.niega = false
    m.lecturas = 0
  })

  it('el SERVIDOR entrega la lista: el cierre dice quién, sin ninguna cifra (ni la que mande un SERVIDOR anterior), y recarga', async () => {
    await abrirLista([]) // el permiso guardado en el panel (aquí, aún sin cargar) no decide
    const antes = m.lecturas
    await m.socket.onShiftClosed({ ...turno, status: 'CLOSED', totalSales: 4800 })
    expect(m.avisos).toEqual([{ title: 'notifications.shiftClosed', description: 'Cajera Uno' }])
    expect(m.lecturas).toBe(antes + 1)
  })

  it('el SERVIDOR entrega la lista: la apertura dice quién y a qué hora', async () => {
    await abrirLista([])
    await m.socket.onShiftOpened({ ...turno, status: 'OPEN' })
    expect(m.avisos).toEqual([{ title: 'notifications.shiftOpened', description: 'Cajera Uno - hora(2026-12-02T14:00:00.000Z)' }])
  })

  it('🔴 el SERVIDOR ya no entrega la lista (le quitaron «Ver turnos»): ni la apertura ni el cierre pintan un recuadro', async () => {
    await abrirLista(['shifts:read']) // el panel todavía lo tiene guardado
    m.niega = true
    await m.socket.onShiftOpened({ ...turno, status: 'OPEN' })
    await m.socket.onShiftClosed({ ...turno, status: 'CLOSED', totalSales: 4800 })
    expect(m.avisos).toEqual([])
  })
})
