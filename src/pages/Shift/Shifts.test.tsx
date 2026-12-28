// hz:6ce9b604:D1: el aviso en vivo de un turno llega a todos los conectados del negocio y no trae importes. La lista de
// Turnos dice sólo quién abrió o cerró, AL INSTANTE, a quien tiene abierta la pantalla (que ya pide «Ver turnos» para entrar);
// las cifras llegan aparte, con la recarga de la lista que el SERVIDOR protege. Decisión del founder (2-dic, opción A).
import { render, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  avisos: [] as Array<Record<string, unknown>>,
  socket: {} as Record<string, (e: Record<string, unknown>) => void>,
  permisos: [] as string[],
  niega: false,
  /** La lectura de la lista se queda en camino (red lenta): nunca contesta. */
  enCamino: false,
  lecturas: 0,
}))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'es' } }),
}))
vi.mock('@/api', () => ({
  default: {
    get: () => {
      m.lecturas++
      if (m.enCamino) return new Promise(() => {})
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
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: (p: Record<string, unknown>) => (m.avisos.push(p), { dismiss: () => {} }) }) }))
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
    m.enCamino = false
    m.lecturas = 0
  })

  it('🔴 el cierre dice quién AL INSTANTE, sin esperar a la lista, y sin ninguna cifra (ni la que mande un SERVIDOR anterior)', async () => {
    await abrirLista([]) // el permiso guardado en el panel (aquí, aún sin cargar) no decide
    const antes = m.lecturas
    m.enCamino = true // red lenta: la recarga no contesta
    m.socket.onShiftClosed({ ...turno, status: 'CLOSED', totalSales: 4800 })
    expect(m.avisos).toEqual([{ title: 'notifications.shiftClosed', description: 'Cajera Uno' }])
    await waitFor(() => expect(m.lecturas).toBe(antes + 1)) // y la lista se vuelve a pedir, aparte
  })

  it('la apertura dice quién y a qué hora', async () => {
    await abrirLista([])
    m.socket.onShiftOpened({ ...turno, status: 'OPEN' })
    expect(m.avisos).toEqual([{ title: 'notifications.shiftOpened', description: 'Cajera Uno - hora(2026-12-02T14:00:00.000Z)' }])
  })

  it('🔴 dos avisos seguidos (cierran y abren el siguiente): salen los dos recuadros (Codex r5)', async () => {
    await abrirLista([])
    m.enCamino = true
    m.socket.onShiftClosed({ ...turno, status: 'CLOSED' })
    m.socket.onShiftOpened({ ...turno, shiftId: 's2', staffName: 'Gerente Dos', status: 'OPEN' })
    expect(m.avisos.map(a => `${a.title} · ${a.description}`)).toEqual([
      'notifications.shiftClosed · Cajera Uno',
      'notifications.shiftOpened · Gerente Dos - hora(2026-12-02T14:00:00.000Z)',
    ])
  })

  it('el SERVIDOR ya no entrega la lista (le quitaron «Ver turnos» con la pantalla abierta): el recuadro sigue sin cifras', async () => {
    await abrirLista(['shifts:read'])
    m.niega = true
    m.socket.onShiftClosed({ ...turno, status: 'CLOSED', totalSales: 4800 })
    // Límite aceptado (opción A): sale el nombre hasta que cambie de pantalla o recargue. Lo que NUNCA sale es una cifra.
    expect(m.avisos).toEqual([{ title: 'notifications.shiftClosed', description: 'Cajera Uno' }])
  })
})
