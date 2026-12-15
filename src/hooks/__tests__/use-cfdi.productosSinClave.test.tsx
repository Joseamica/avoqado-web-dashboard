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
})
