/**
 * hz:433063d4:D18 · Lectura del folio con los reintentos REALES de la app (no `retry: false`): un 403 (sin orders:read) no se reintenta;
 * cualquier otro fallo sí.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('@/api', () => ({ default: api }))

import { useEstadoDelPaquete } from '../paqueteDelFolio'

const montar = () => {
  // Los reintentos por default de TanStack (3, con espera creciente): los que usa la app.
  const client = new QueryClient()
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
  return renderHook(() => useEstadoDelPaquete('v1', 'o1'), { wrapper })
}
const error = (status: number) => Object.assign(new Error(String(status)), { response: { status } })

describe('useEstadoDelPaquete · reintentos', () => {
  beforeEach(() => {
    api.get.mockReset()
  })

  it('un 403 se resuelve de inmediato: una sola petición, sin esperar reintentos', async () => {
    api.get.mockRejectedValue(error(403))
    const { result } = montar()
    await waitFor(() => expect(result.current.isError).toBe(true), { timeout: 1000 })
    expect(api.get).toHaveBeenCalledTimes(1)
  })

  it('otro fallo (un 500) sí se reintenta', async () => {
    api.get
      .mockRejectedValueOnce(error(500))
      .mockResolvedValue({ data: { puede: {}, caso: null, avisos: [], devolucionesDelFolio: [], paquetes: [] } })
    const { result } = montar()
    await waitFor(() => expect(result.current.isSuccess).toBe(true), { timeout: 4000 })
    expect(api.get).toHaveBeenCalledTimes(2)
  })
})
