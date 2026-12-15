// hz:0f68e878:D1 · Codex r6 #1: la DUEÑA sale de Facturación con la consulta del aviso a medias, pone la clave en la categoría y
// vuelve. Si esa consulta vieja seguía viva, TanStack la reusaba al volver y el aviso enseñaba el número de antes de guardar.
import { renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import api from '@/api'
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

  // Codex r8 #1 y r9 #1: la DUEÑA toca «Guardar» (en la categoría o en el producto) y regresa con «Guardando...» todavía en pantalla.
  // Facturación cuenta antes de que llegue el guardado («1 producto»). Cuando el guardado termina, el aviso vuelve a contar solo.
  it('cuando termina un guardado con el aviso en pantalla, vuelve a contar', async () => {
    const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const envolver = ({ children }: { children: ReactNode }) => <QueryClientProvider client={cliente}>{children}</QueryClientProvider>
    m.pedir.mockReset()
    m.pedir.mockResolvedValueOnce(conteo(1)).mockResolvedValueOnce(conteo(0))

    const { result } = renderHook(() => useProductosSinClaveSat(), { wrapper: envolver })
    await waitFor(() => expect(result.current.data?.total).toBe(1))

    // Llega la respuesta del guardado de la clave (pasa por el cliente `api`, como todos los guardados del panel).
    await api.put(
      '/api/v1/dashboard/venues/v1/products/p1',
      {},
      { adapter: async config => ({ data: {}, status: 200, statusText: 'OK', headers: {}, config }) },
    )
    await waitFor(() => expect(result.current.data?.total).toBe(0))
    expect(m.pedir).toHaveBeenCalledTimes(2)

    // Una lectura no es un guardado: no vuelve a contar.
    await api.get('/api/v1/dashboard/venues/v1/otra', {
      adapter: async config => ({ data: {}, status: 200, statusText: 'OK', headers: {}, config }),
    })
    await new Promise(r => setTimeout(r, 30))
    expect(m.pedir).toHaveBeenCalledTimes(2)
  })

  // Codex r10 #1: el primer conteo sale ANTES del guardado pero su respuesta llega DESPUÉS. Sin número todavía, TanStack reusaba esa
  // consulta en curso al invalidar y el aviso se quedaba con «1 producto» aunque ya eran cero.
  it('si el primer conteo sigue en camino cuando termina el guardado, lo descarta y pide otro', async () => {
    const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const envolver = ({ children }: { children: ReactNode }) => <QueryClientProvider client={cliente}>{children}</QueryClientProvider>
    m.pedir.mockReset()
    let contestarViejo: (v: unknown) => void = () => {}
    m.pedir
      .mockImplementationOnce(
        () =>
          new Promise(resolve => {
            contestarViejo = resolve
          }),
      )
      .mockResolvedValueOnce(conteo(0))

    const { result } = renderHook(() => useProductosSinClaveSat(), { wrapper: envolver })
    await waitFor(() => expect(m.pedir).toHaveBeenCalledTimes(1))

    await api.put(
      '/api/v1/dashboard/venues/v1/products/p1',
      {},
      { adapter: async config => ({ data: {}, status: 200, statusText: 'OK', headers: {}, config }) },
    )
    await waitFor(() => expect(m.pedir).toHaveBeenCalledTimes(2))
    contestarViejo(conteo(1))
    await waitFor(() => expect(result.current.data?.total).toBe(0))
    await new Promise(r => setTimeout(r, 30))
    expect(result.current.data?.total).toBe(0)
  })

  // Codex r9 #2: el arreglo de la r8 esperaba a que no hubiera NINGÚN envío en curso; uno que se quedaba colgado (la campana marcando
  // avisos como leídos) dejaba el aviso sin salir para siempre. Un envío en curso ya no detiene el conteo.
  it('un envío colgado de otra pantalla no detiene el aviso', async () => {
    const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const envolver = ({ children }: { children: ReactNode }) => <QueryClientProvider client={cliente}>{children}</QueryClientProvider>
    m.pedir.mockReset()
    m.pedir.mockResolvedValue(conteo(1))
    void cliente
      .getMutationCache()
      .build(cliente, { mutationFn: () => new Promise(() => {}) })
      .execute(undefined)

    const { result } = renderHook(() => useProductosSinClaveSat(), { wrapper: envolver })
    await waitFor(() => expect(result.current.data?.total).toBe(1))
  })
})
