// RH 1a (Tarea 8): asignar/cambiar/terminar un puesto refresca TODO lo que lo lee — el módulo `['rh', sede]` y la lista del
// equipo `['team-members', sede, …]` (que trae `currentAssignments`) —; y `usePositions` no pide nada sin sede.
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { rhKeys, useAssignPosition, useChangeAssignment, useInvalidarConteosDePuesto, usePositions, useUpdatePosition } from '../useRh'

const m = vi.hoisted(() => ({ venueId: 'v1' as string | null, positions: vi.fn(), assign: vi.fn(), change: vi.fn(), update: vi.fn() }))
vi.mock('../use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: m.venueId }) }))
vi.mock('@/services/rh.service', () => ({
  rhService: {
    positions: (...a: unknown[]) => m.positions(...a),
    assign: (...a: unknown[]) => m.assign(...a),
    change: (...a: unknown[]) => m.change(...a),
    updatePosition: (...a: unknown[]) => m.update(...a),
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

  // hz:fefe1a4f:D4 — la ventana se cierra en cuanto quedó guardado; lo de atrás se queda, marcado como viejo hasta que llega lo nuevo.
  it.each([
    ['asignar', () => useAssignPosition(), { staffId: 's1', body: { positionId: 'p1' } }, 'assign'],
    ['editar un puesto', () => useUpdatePosition(), { id: 'p1', body: { name: 'Barista' } }, 'update'],
  ] as const)('🔴 %s termina sin esperar a la lista, y la lista queda vieja hasta que contesta', async (_que, usar, datos, servicio) => {
    m[servicio].mockResolvedValue({ id: 'a1' })
    const con = (total: number) => ({ data: [], total, hasMore: false })
    let llega: (v: unknown) => void = () => undefined
    m.positions.mockResolvedValueOnce(con(1)).mockReturnValueOnce(new Promise(r => (llega = r)))
    const { result, cliente } = montar(() => ({ lista: usePositions(), accion: usar() as { mutateAsync: (d: unknown) => Promise<unknown> } }))
    cliente.setQueryData(['team-member', 'v1', 'sv1'], { id: 'sv1' })
    await waitFor(() => expect(result.current.lista).toMatchObject({ data: con(1), vieja: false }))
    await act(() => result.current.accion.mutateAsync(datos))
    await waitFor(() => expect(result.current.lista).toMatchObject({ data: con(1), vieja: true }))
    expect(cliente.getQueryState(['team-member', 'v1', 'sv1'])?.isInvalidated).toBe(true)
    await act(async () => llega(con(2)))
    await waitFor(() => expect(result.current.lista).toMatchObject({ data: con(2), vieja: false }))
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
    expect(m.positions).toHaveBeenCalledWith('v1', { includeArchived: true, limit: 50, offset: 0 }, expect.anything())
  })
})
