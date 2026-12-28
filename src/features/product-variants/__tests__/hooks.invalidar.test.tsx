/**
 * Ronda final del bloque 2 (Codex C3): tras agrupar, renombrar, separar, archivar o crecer, TODA pantalla que lee nombres o familias de
 * productos de ese negocio se relee — no sólo la lista. Las de otro negocio no se tocan.
 */
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { useEsperarCatalogo, useInvalidarCatalogo } from '../hooks'

const filtros = (venueId: string) => ({ venueId, startDate: '2026-10-01', endDate: '2026-10-15', reportType: 'SUMMARY', groupBy: 'none' })
const lectores = (venueId: string) => ({
  lista: ['products', venueId, 'orderBy:name'],
  familia: ['products', venueId, 'groups', 'detail', 'g1'],
  existencias: ['products', venueId, 'inventory-summary'],
  ficha: ['product', venueId, 'p1'],
  asistente: ['product-detail', venueId, 'p1'],
  ventasPorArticulo: ['salesByItem', 'report', filtros(venueId)],
  masVendidos: ['chart', 'best-selling-products', venueId, '2026-10-01T00:00:00.000Z', '2026-10-15T00:00:00.000Z'],
  ruteo: ['printRouting', venueId, 'products', 'c1', '', 1],
})

describe('useInvalidarCatalogo', () => {
  it('🔴 invalida cada pantalla que lee productos del negocio (reporte, más vendidos, ruteo, ficha, existencias) y no las de otro', async () => {
    const qc = new QueryClient()
    for (const venueId of ['v1', 'v2']) for (const key of Object.values(lectores(venueId))) qc.setQueryData(key, { algo: true })
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    const { result } = renderHook(() => useInvalidarCatalogo(), { wrapper })

    await act(() => result.current('v1'))

    const invalidada = (key: readonly unknown[]) => qc.getQueryState(key)?.isInvalidated
    for (const [pantalla, key] of Object.entries(lectores('v1'))) expect([pantalla, invalidada(key)]).toEqual([pantalla, true])
    for (const [pantalla, key] of Object.entries(lectores('v2'))) expect([pantalla, invalidada(key)]).toEqual([pantalla, false])
  })

  // hz:fefe1a4f:D4: lo que se apaga tras agrupar se prende con la primera lectura buena; una que salió antes trae lo de antes.
  it('🔴 la primera lectura de una lista, si salió antes de guardar, no se da por nueva', async () => {
    const qc = new QueryClient()
    let vieja: (v: string) => void = () => undefined
    const leer = vi.fn<() => Promise<string>>().mockReturnValueOnce(new Promise(r => (vieja = r))).mockResolvedValue('después')
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    const { result } = renderHook(() => ({ lista: useQuery({ queryKey: ['products', 'v1', 'x'], queryFn: leer }), invalidar: useInvalidarCatalogo() }), { wrapper })
    act(() => void result.current.invalidar('v1'))
    act(() => vieja('antes'))
    await waitFor(() => expect(result.current.lista.data).toBeDefined())
    expect(result.current.lista.data).toBe('después')
  })
})

// Codex código r15 #1 y #3: vencida la espera, la lista de antes volvía a la vista: los mismos productos se podían elegir otra vez, y «Cargar más» pegaba una
// página nueva a las viejas y perdía una sugerencia.
describe('useEsperarCatalogo', () => {
  const montar = async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const contestar: ((v: string) => void)[] = []
    const leer = vi.fn<() => Promise<string>>().mockResolvedValueOnce('antes').mockImplementation(() => new Promise(r => contestar.push(r)))
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    const { result } = renderHook(() => ({ lista: useQuery({ queryKey: ['products', 'v1', 'x'], queryFn: leer }), esperar: useEsperarCatalogo() }), { wrapper })
    await waitFor(() => expect(result.current.lista.data).toBe('antes'))
    const listo = vi.fn()
    act(() => void result.current.esperar('v1').then(listo))
    return { qc, leer, contestar, listo, lista: () => result.current.lista }
  }

  it('espera a que llegue la lista, y mientras tanto no la quita', async () => {
    const { contestar, listo, lista } = await montar()
    await act(() => new Promise(r => setTimeout(r, 50)))
    expect([listo.mock.calls.length, lista().data]).toEqual([0, 'antes'])
    await act(async () => contestar[0]('después'))
    await waitFor(() => expect(listo).toHaveBeenCalledTimes(1))
    expect(lista().data).toBe('después')
  })

  it('🔴 a los 30 s suelta, y lo que sigue sin llegar dice «Cargando…» en vez de enseñar lo de antes; la lectura no se corta', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const { leer, contestar, listo, lista } = await montar()
      await act(() => vi.advanceTimersByTimeAsync(30_100))
      expect(listo).toHaveBeenCalledTimes(1)
      expect([lista().data, lista().isLoading]).toEqual([undefined, true])
      await act(async () => contestar[0]('después'))
      await waitFor(() => expect(lista().data).toBe('después'))
      expect(leer).toHaveBeenCalledTimes(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it('🔴 dos avisos en vivo que vuelven a pedir la lista sueltan la espera antes: tampoco se enseña lo de antes', async () => {
    const { qc, contestar, listo, lista } = await montar()
    for (const _ of [1, 2]) await act(async () => void qc.invalidateQueries({ queryKey: ['products', 'v1'] }))
    await waitFor(() => expect(listo).toHaveBeenCalledTimes(1))
    expect(lista().data).toBeUndefined()
    await act(async () => contestar.forEach(c => c('después')))
    await waitFor(() => expect(lista().data).toBe('después'))
  })

  it('si la lista falla, se queda la de antes con su aviso, como siempre', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const leer = vi.fn<() => Promise<string>>().mockResolvedValueOnce('antes').mockRejectedValue(new Error('x'))
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    const { result } = renderHook(() => ({ lista: useQuery({ queryKey: ['products', 'v1', 'x'], queryFn: leer }), esperar: useEsperarCatalogo() }), { wrapper })
    await waitFor(() => expect(result.current.lista.data).toBe('antes'))
    await act(() => result.current.esperar('v1'))
    expect(qc.getQueryState(['products', 'v1', 'x'])).toMatchObject({ data: 'antes', status: 'error' })
  })
})
