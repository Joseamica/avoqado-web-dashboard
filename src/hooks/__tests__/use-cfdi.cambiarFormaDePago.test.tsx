// hz:9509ef76:D2 · Codex código r3 #1 y #3: el recuadro «Pagado en <app>» se pone al día con lo que CONTESTA el servidor al guardar,
// no con otra consulta. Si esa consulta falla o se cuelga, el recuadro no se queda con la forma vieja ni el guardado se queda «a medias»
// (con «Emitir factura» apagado).
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useCambiarFormaDePago, useFormaDePagoDeApp, useGuardandoFormaDePago } from '../use-cfdi'

const m = vi.hoisted(() => ({ leer: vi.fn(), cambiar: vi.fn() }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/services/cfdi.service', () => ({
  default: {
    formaDePagoDeLaVenta: (...a: unknown[]) => m.leer(...a),
    cambiarFormaDePago: (...a: unknown[]) => m.cambiar(...a),
  },
}))

function montar() {
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const envolver = ({ children }: { children: ReactNode }) => <QueryClientProvider client={cliente}>{children}</QueryClientProvider>
  return renderHook(
    () => ({
      forma: useFormaDePagoDeApp('o1', { enabled: true }),
      cambiar: useCambiarFormaDePago('o1'),
      guardando: useGuardandoFormaDePago('o1'),
    }),
    { wrapper: envolver },
  )
}

describe('useCambiarFormaDePago', () => {
  beforeEach(() => {
    m.leer.mockReset()
    m.cambiar.mockReset()
  })

  it('🔴 r3 #1 y #3 · guardado bien y la consulta que sigue se cuelga: el recuadro dice la nueva y deja de estar «guardando»', async () => {
    m.leer.mockResolvedValueOnce({ app: 'Rappi', clave: '31' }).mockReturnValue(new Promise(() => {}))
    m.cambiar.mockResolvedValue({ ok: true, clave: '28' })
    const { result } = montar()
    await waitFor(() => expect(result.current.forma.data?.clave).toBe('31'))
    await act(async () => {
      await result.current.cambiar.mutateAsync({ clave: '28', anterior: '31', nota: 'recibo de Rappi' })
    })
    await waitFor(() => expect(result.current.forma.data).toEqual({ app: 'Rappi', clave: '28' }))
    await waitFor(() => expect(result.current.guardando).toBe(false))
    expect(result.current.forma.fetchStatus).toBe('fetching') // la consulta de después sigue colgada y no estorba
  })

  it('🔴 r3 #1 · el 409 «alguien más la cambió» pone en el recuadro la forma de ahora aunque la consulta falle', async () => {
    m.leer.mockResolvedValueOnce({ app: 'Rappi', clave: '31' }).mockRejectedValue(new Error('red'))
    m.cambiar.mockRejectedValue({ response: { status: 409, data: { code: 'CAMBIO_EN_OTRA_PANTALLA', actual: '04' } } })
    const { result } = montar()
    await waitFor(() => expect(result.current.forma.data?.clave).toBe('31'))
    await act(async () => {
      await result.current.cambiar.mutateAsync({ clave: '28', anterior: '31', nota: 'recibo de Rappi' }).catch(() => {})
    })
    await waitFor(() => expect(result.current.forma.isFetching).toBe(false))
    expect(result.current.forma.data).toEqual({ app: 'Rappi', clave: '04' })
  })

  it('🔴 r4 #2 · consulta vieja en curso, ventana cerrada mientras guarda y reabierta: no regresa a la forma vieja', async () => {
    const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const envolver = ({ children }: { children: ReactNode }) => <QueryClientProvider client={cliente}>{children}</QueryClientProvider>
    let contestarVieja!: (v: unknown) => void
    m.leer
      .mockResolvedValueOnce({ app: 'Rappi', clave: '31' })
      .mockReturnValueOnce(new Promise(res => (contestarVieja = res)))
      .mockReturnValue(new Promise(() => {}))
    m.cambiar.mockResolvedValue({ ok: true, clave: '28' })
    // La ventana abierta lee 31 y sale otra consulta que se queda en camino.
    const ventana = renderHook(() => useFormaDePagoDeApp('o1', { enabled: true }), { wrapper: envolver })
    await waitFor(() => expect(ventana.result.current.data?.clave).toBe('31'))
    act(() => {
      void ventana.result.current.refetch()
    })
    await waitFor(() => expect(m.leer).toHaveBeenCalledTimes(2))
    // Guarda 28 y cierra la ventana mientras guarda.
    const guardar = renderHook(() => useCambiarFormaDePago('o1'), { wrapper: envolver })
    ventana.unmount()
    await act(async () => {
      await guardar.result.current.mutateAsync({ clave: '28', anterior: '31', nota: 'recibo de Rappi' })
    })
    // La reabre: dice 28, y la consulta vieja que llega después no la regresa a 31.
    const otraVez = renderHook(() => useFormaDePagoDeApp('o1', { enabled: true }), { wrapper: envolver })
    await waitFor(() => expect(otraVez.result.current.data?.clave).toBe('28'))
    await act(async () => {
      contestarVieja({ app: 'Rappi', clave: '31' })
      await new Promise(res => setTimeout(res, 50)) // TanStack avisa a la pantalla en un setTimeout
    })
    expect(otraVez.result.current.data).toEqual({ app: 'Rappi', clave: '28' })
  })
})
