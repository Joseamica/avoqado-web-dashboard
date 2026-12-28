// hz:fefe1a4f:D4 — tras guardar, lo que se sabe viejo no se queda a la vista: reabrirlo y guardar deshacía lo recién guardado (Codex r7 #1 a #3).
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { olvidarLoViejo, releer, releerSinQuitar } from '../releer'

const nunca = () => new Promise<string>(() => undefined)

async function montar() {
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const leer = vi.fn<() => Promise<string>>().mockResolvedValue('viejo')
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={cliente}>{children}</QueryClientProvider>
  const { result } = renderHook(
    () => ({
      suya: useQuery({ queryKey: ['clase', 'c1'], queryFn: leer }),
      ajena: useQuery({ queryKey: ['clientes'], queryFn: async () => 'ajeno' }),
    }),
    { wrapper },
  )
  await waitFor(() => expect(result.current.suya.data).toBe('viejo'))
  await waitFor(() => expect(result.current.ajena.data).toBe('ajeno'))
  return { cliente, leer, result }
}

afterEach(() => void vi.useRealTimers())

describe('releer', () => {
  it('🔴 si a los 10 s no contesta, quita lo viejo y lo vuelve a pedir; lo demás no se toca', async () => {
    const { cliente, leer, result } = await montar()
    leer.mockImplementation(nunca)
    vi.useFakeTimers()
    const listo = vi.fn()
    void releer(cliente, { queryKey: ['clase'] }).then(listo)
    await act(() => vi.advanceTimersByTimeAsync(9_900))
    expect(listo).not.toHaveBeenCalled()
    expect(result.current.suya.data).toBe('viejo')
    await act(() => vi.advanceTimersByTimeAsync(200))
    expect(listo).toHaveBeenCalled()
    expect(result.current.suya.data).toBeUndefined()
    expect(result.current.suya.isFetching).toBe(true)
    expect(result.current.ajena.data).toBe('ajeno')
  })

  it('🔴 si la lectura falla, tampoco deja lo viejo', async () => {
    const { cliente, leer, result } = await montar()
    leer.mockRejectedValue(new Error('Network Error'))
    await act(() => releer(cliente, { queryKey: ['clase'] }))
    await waitFor(() => expect(result.current.suya.isError).toBe(true))
    expect(result.current.suya.data).toBeUndefined()
  })

  it('si contesta, queda lo nuevo y no pide de más', async () => {
    const { cliente, leer, result } = await montar()
    leer.mockResolvedValue('nuevo')
    await act(() => releer(cliente, { queryKey: ['clase'] }))
    await waitFor(() => expect(result.current.suya.data).toBe('nuevo'))
    expect(leer).toHaveBeenCalledTimes(2)
  })

  it('🔴 si el guardado falló, la ventana sigue abierta: no se quita nada de atrás hasta que se cierre', async () => {
    const { cliente, leer, result } = await montar()
    leer.mockImplementation(nunca)
    vi.useFakeTimers()
    void releerSinQuitar(cliente, { queryKey: ['clase'] })
    await act(() => vi.advanceTimersByTimeAsync(30_000))
    expect(result.current.suya.data).toBe('viejo')
    act(() => olvidarLoViejo(cliente, { queryKey: ['clase'] }))
    await act(() => vi.advanceTimersByTimeAsync(10))
    expect(result.current.suya.data).toBeUndefined()
  })
})
