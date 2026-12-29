/**
 * Ronda final del bloque 2 (Codex C3): tras agrupar, renombrar, separar, archivar o crecer, TODA pantalla que lee nombres o familias de
 * productos de ese negocio se relee — no sólo la lista. Las de otro negocio no se tocan.
 */
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { useInvalidarCatalogo } from '../hooks'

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

  // Codex código r17 #1: la vista previa de una ventana ya cerrada fallaba tarde, volvía a pedir el catálogo y soltaba a la que sí estaba esperando la lista.
  it('🔴 quien espera la lista sigue esperando aunque algo más la vuelva a pedir; termina con la respuesta nueva', async () => {
    const qc = new QueryClient()
    const contestar: ((v: string) => void)[] = []
    const leer = vi.fn<() => Promise<string>>().mockResolvedValueOnce('antes').mockImplementation(() => new Promise(r => contestar.push(r)))
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    const { result } = renderHook(() => ({ lista: useQuery({ queryKey: ['products', 'v1', 'x'], queryFn: leer }), invalidar: useInvalidarCatalogo() }), { wrapper })
    await waitFor(() => expect(result.current.lista.data).toBe('antes'))
    const listo = vi.fn()
    act(() => void result.current.invalidar('v1').then(listo))
    await act(() => new Promise(r => setTimeout(r, 20)))
    act(() => void result.current.invalidar('v1'))
    await act(() => new Promise(r => setTimeout(r, 20)))
    expect(listo).not.toHaveBeenCalled()
    await act(async () => contestar.forEach(c => c('después')))
    await waitFor(() => expect(listo).toHaveBeenCalled())
    expect(result.current.lista.data).toBe('después')
  })

  it('🔴 la lectura de una pantalla que ya no está, si salió antes de guardar, no llega como nueva', async () => {
    const qc = new QueryClient()
    let vieja: (v: string) => void = () => undefined
    qc.setQueryData(['products', 'v1', 'x'], 'antes')
    void qc.fetchQuery({ queryKey: ['products', 'v1', 'x'], queryFn: () => new Promise<string>(r => (vieja = r)) }).catch(() => undefined)
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    const { result } = renderHook(() => useInvalidarCatalogo(), { wrapper })
    await act(() => result.current('v1'))
    await act(async () => vieja('lectura vieja'))
    expect(qc.getQueryState(['products', 'v1', 'x'])).toMatchObject({ data: 'antes', isInvalidated: true })
  })
})
