// RH 1a (Tarea 8): asignar/cambiar/terminar un puesto refresca TODO lo que lo lee — el módulo `['rh', sede]` y la lista del
// equipo `['team-members', sede, …]` (que trae `currentAssignments`) —; y `usePositions` no pide nada sin sede.
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { rhKeys, useAssignPosition, useChangeAssignment, useInvalidarConteosDePuesto, usePositions } from '../useRh'

const m = vi.hoisted(() => ({ venueId: 'v1' as string | null, positions: vi.fn(), assign: vi.fn(), change: vi.fn() }))
vi.mock('../use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: m.venueId }) }))
vi.mock('@/services/rh.service', () => ({
  rhService: {
    positions: (...a: unknown[]) => m.positions(...a),
    assign: (...a: unknown[]) => m.assign(...a),
    change: (...a: unknown[]) => m.change(...a),
  },
}))

function montar<R>(usar: () => R) {
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={cliente}>{children}</QueryClientProvider>
  return { cliente, ...renderHook(usar, { wrapper }) }
}

beforeEach(() => {
  vi.clearAllMocks()
  m.venueId = 'v1'
})

describe('RH: capa de datos', () => {
  it('🔴 asignar un puesto invalida [rh, sede] y [team-members, sede] (la lista del equipo lee currentAssignments)', async () => {
    m.assign.mockResolvedValue({ id: 'a1' })
    const { result, cliente } = montar(() => useAssignPosition())
    // Sembramos lo que esas pantallas tendrían en caché: una por llave afectada y una de OTRA sede que no debe tocarse.
    cliente.setQueryData(rhKeys.positions('v1', {}), { data: [], total: 0, hasMore: false })
    cliente.setQueryData(['team-members', 'v1', 0, 20], { data: [] })
    cliente.setQueryData(['team-members', 'v2', 0, 20], { data: [] })
    cliente.setQueryData(rhKeys.positions('v2', {}), { data: [], total: 0, hasMore: false })
    const estado = (k: readonly unknown[]) => cliente.getQueryState(k)?.isInvalidated
    await act(() => result.current.mutateAsync({ staffId: 's1', body: { positionId: 'p1' } }))
    expect(m.assign).toHaveBeenCalledWith('v1', 's1', { positionId: 'p1' })
    await waitFor(() => expect(estado(rhKeys.positions('v1', {}))).toBe(true))
    expect(estado(['team-members', 'v1', 0, 20])).toBe(true)
    expect(estado(['team-members', 'v2', 0, 20])).toBe(false)
    expect(estado(rhKeys.positions('v2', {}))).toBe(false)
  })

  it('🔴 asignar refresca también la ficha de la persona ([team-member, sede, miembro]), sólo de ESTA sede', async () => {
    m.assign.mockResolvedValue({ id: 'a1' })
    const { result, cliente } = montar(() => useAssignPosition())
    cliente.setQueryData(['team-member', 'v1', 'sv1'], { id: 'sv1' })
    cliente.setQueryData(['team-member', 'v2', 'sv1'], { id: 'sv1' })
    await act(() => result.current.mutateAsync({ staffId: 's1', body: { positionId: 'p1' } }))
    await waitFor(() => expect(cliente.getQueryState(['team-member', 'v1', 'sv1'])?.isInvalidated).toBe(true))
    expect(cliente.getQueryState(['team-member', 'v2', 'sv1'])?.isInvalidated).toBe(false)
  })

  // hz:fefe1a4f:D4 — sin esperar, la persona reabría la ficha con lo viejo y al guardar deshacía lo que acababa de cambiar.
  it('asignar termina cuando la lista ya trae lo guardado; si la lista no contesta, a los 10 s', async () => {
    m.assign.mockResolvedValue({ id: 'a1' })
    const con = (total: number) => ({ data: [], total, hasMore: false })
    m.positions.mockResolvedValueOnce(con(1)).mockResolvedValueOnce(con(2)).mockReturnValue(new Promise(() => undefined))
    const ficha = vi.fn().mockResolvedValueOnce('Ana').mockResolvedValueOnce('Ana').mockReturnValue(new Promise(() => undefined))
    const { result } = montar(() => ({
      lista: usePositions(),
      ficha: useQuery({ queryKey: ['team-member', 'v1', 'sv1'], queryFn: ficha }),
      asignar: useAssignPosition(),
    }))
    await waitFor(() => expect(result.current.lista.data?.total).toBe(1))
    const asignar = () => result.current.asignar.mutateAsync({ staffId: 's1', body: { positionId: 'p1' } })
    await act(asignar)
    await waitFor(() => expect(result.current.lista.data?.total).toBe(2))
    vi.useFakeTimers()
    try {
      const listo = vi.fn()
      void asignar().then(listo)
      await act(() => vi.advanceTimersByTimeAsync(9_900))
      expect(listo).not.toHaveBeenCalled()
      await act(() => vi.advanceTimersByTimeAsync(200))
      expect(listo).toHaveBeenCalled()
      expect(result.current.lista.data).toBeUndefined()
      // La ficha sostiene la página: quitarla la desmonta entera, con el ofrecimiento de cambiarle el rol.
      expect(result.current.ficha.data).toBe('Ana')
    } finally {
      vi.useRealTimers()
    }
  })

  // El diálogo sigue abierto con lo escrito: si la ficha de atrás se quedara en «Cargando…», se lo llevaría.
  it('si asignar falla, la lista vieja se queda aunque releer tarde', async () => {
    m.assign.mockRejectedValue({ response: { status: 409 } })
    m.positions.mockResolvedValueOnce({ data: [], total: 1, hasMore: false }).mockReturnValue(new Promise(() => undefined))
    const { result } = montar(() => ({ lista: usePositions(), asignar: useAssignPosition() }))
    await waitFor(() => expect(result.current.lista.data?.total).toBe(1))
    vi.useFakeTimers()
    try {
      void result.current.asignar.mutateAsync({ staffId: 's1', body: { positionId: 'p1' } }).catch(() => undefined)
      await act(() => vi.advanceTimersByTimeAsync(30_000))
      expect(result.current.lista.data?.total).toBe(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('🔴 un choque (409 «Esta asignación cambió…») también refresca: la ficha deja de mostrar la versión vieja', async () => {
    m.change.mockRejectedValue({ response: { status: 409, data: { message: 'Esta asignación cambió mientras la editabas.' } } })
    const { result, cliente } = montar(() => useChangeAssignment())
    cliente.setQueryData(['team-member', 'v1', 'sv1'], { id: 'sv1' })
    cliente.setQueryData(rhKeys.assignments('v1', 's1', 0), { data: [], total: 0, hasMore: false })
    await act(() => result.current.mutateAsync({ assignmentId: 'a1', body: { relation: null } }).catch(() => undefined))
    await waitFor(() => expect(cliente.getQueryState(['team-member', 'v1', 'sv1'])?.isInvalidated).toBe(true))
    expect(cliente.getQueryState(rhKeys.assignments('v1', 's1', 0))?.isInvalidated).toBe(true)
  })

  it('🔴 activar/desactivar/dar de baja refresca los conteos por puesto: todo [rh, sede] de ESTA sede, sin tocar otra sede', async () => {
    const { result, cliente } = montar(() => useInvalidarConteosDePuesto())
    cliente.setQueryData(rhKeys.positions('v1', { limit: 100 }), { data: [], total: 0, hasMore: false })
    cliente.setQueryData(rhKeys.positions('v2', { limit: 100 }), { data: [], total: 0, hasMore: false })
    const estado = (k: readonly unknown[]) => cliente.getQueryState(k)?.isInvalidated
    await act(() => result.current())
    expect(estado(rhKeys.positions('v1', { limit: 100 }))).toBe(true)
    expect(estado(rhKeys.positions('v2', { limit: 100 }))).toBe(false)
  })

  it('usePositions no pide nada sin sede, y con sede manda los filtros tal cual', async () => {
    m.venueId = null
    const sinSede = montar(() => usePositions({ includeArchived: true }))
    await new Promise(r => setTimeout(r, 20))
    expect(m.positions).not.toHaveBeenCalled()
    expect(sinSede.result.current.fetchStatus).toBe('idle')

    m.venueId = 'v1'
    m.positions.mockResolvedValue({ data: [], total: 0, hasMore: false })
    const conSede = montar(() => usePositions({ includeArchived: true, limit: 50, offset: 0 }))
    await waitFor(() => expect(conSede.result.current.data?.total).toBe(0))
    expect(m.positions).toHaveBeenCalledWith('v1', { includeArchived: true, limit: 50, offset: 0 })
  })
})
