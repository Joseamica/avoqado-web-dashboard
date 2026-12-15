// hz:0f68e878:D1 · Codex r6 #1: la DUEÑA sale de Facturación con la consulta del aviso a medias, pone la clave en la categoría y
// vuelve. Si esa consulta vieja seguía viva, TanStack la reusaba al volver y el aviso enseñaba el número de antes de guardar.
import { renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { useProductosSinClaveSat } from '../use-cfdi'

const m = vi.hoisted(() => ({ pedir: vi.fn() }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/services/cfdi.service', () => ({ default: { getProductosSinClaveSat: (...a: unknown[]) => m.pedir(...a) } }))

const conteo = (total: number) => ({ total, enSuFicha: { total: 0, productos: [] }, categorias: [], sugerencia: null })

describe('useProductosSinClaveSat · salir con la consulta a medias (Codex r6 #1)', () => {
  it('al salir cancela la consulta en curso y al volver pide el número nuevo', async () => {
    const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const envolver = ({ children }: { children: ReactNode }) => <QueryClientProvider client={cliente}>{children}</QueryClientProvider>

    let senalVieja: AbortSignal | undefined
    let contestarVieja: (v: unknown) => void = () => {}
    m.pedir.mockImplementationOnce((_venueId: string, signal?: AbortSignal) => {
      senalVieja = signal
      return new Promise(resolve => {
        contestarVieja = resolve
      })
    })
    m.pedir.mockResolvedValueOnce(conteo(0))

    // Facturación pide el conteo (todavía «1») y la DUEÑA se va antes de que llegue.
    const primera = renderHook(() => useProductosSinClaveSat(), { wrapper: envolver })
    await waitFor(() => expect(m.pedir).toHaveBeenCalledTimes(1))
    expect(m.pedir).toHaveBeenCalledWith('v1', expect.any(AbortSignal))
    primera.unmount()
    await waitFor(() => expect(senalVieja?.aborted).toBe(true))

    // Guardó la clave y vuelve: se pide otra vez y sale el número nuevo, no el viejo.
    const segunda = renderHook(() => useProductosSinClaveSat(), { wrapper: envolver })
    contestarVieja(conteo(1))
    await waitFor(() => expect(segunda.result.current.data?.total).toBe(0))
    expect(m.pedir).toHaveBeenCalledTimes(2)
  })

  // Codex r7 #1: con el número de la visita anterior ya guardado, al volver el aviso lo pintaba («1 producto…») hasta que llegaba el
  // nuevo, aunque la DUEÑA acababa de corregirlo. Al volver no se enseña nada hasta que llega el número de ahora.
  it('al volver no enseña el número de la visita anterior mientras llega el nuevo', async () => {
    const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const envolver = ({ children }: { children: ReactNode }) => <QueryClientProvider client={cliente}>{children}</QueryClientProvider>
    m.pedir.mockReset()
    m.pedir.mockResolvedValueOnce(conteo(1))
    let contestarNueva: (v: unknown) => void = () => {}
    m.pedir.mockImplementationOnce(
      () =>
        new Promise(resolve => {
          contestarNueva = resolve
        }),
    )

    const primera = renderHook(() => useProductosSinClaveSat(), { wrapper: envolver })
    await waitFor(() => expect(primera.result.current.data?.total).toBe(1))
    primera.unmount()
    // La DUEÑA está en la categoría: Facturación ya olvidó el número.
    await waitFor(() => expect(cliente.getQueryCache().find({ queryKey: ['cfdis', 'v1', 'productos-sin-clave'] })).toBeUndefined())

    const segunda = renderHook(() => useProductosSinClaveSat(), { wrapper: envolver })
    await waitFor(() => expect(m.pedir).toHaveBeenCalledTimes(2))
    expect(segunda.result.current.data).toBeUndefined()

    contestarNueva(conteo(0))
    await waitFor(() => expect(segunda.result.current.data?.total).toBe(0))
  })

  // Codex r8 #1: la DUEÑA toca «Guardar» en la categoría y, con «Guardando...» todavía en pantalla, toca la flecha. Facturación pedía
  // el conteo antes de que el guardado llegara y se quedaba con «1 producto» aunque ya eran cero. Mientras haya un guardado en curso,
  // el aviso espera y pide el conteo cuando termina.
  it('con un guardado en curso espera a que termine y entonces pide el conteo', async () => {
    const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const envolver = ({ children }: { children: ReactNode }) => <QueryClientProvider client={cliente}>{children}</QueryClientProvider>
    m.pedir.mockReset()
    m.pedir.mockResolvedValue(conteo(0))

    let terminarGuardado: (v: unknown) => void = () => {}
    const guardado = cliente
      .getMutationCache()
      .build(cliente, { mutationFn: () => new Promise(resolve => (terminarGuardado = resolve)) })
      .execute(undefined)

    const { result } = renderHook(() => useProductosSinClaveSat(), { wrapper: envolver })
    await new Promise(r => setTimeout(r, 50))
    expect(m.pedir).not.toHaveBeenCalled()

    terminarGuardado({})
    await guardado
    await waitFor(() => expect(result.current.data?.total).toBe(0))
    expect(m.pedir).toHaveBeenCalledTimes(1)
  })
})
