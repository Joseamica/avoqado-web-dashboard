import { renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * hz:f65dda20:D4 (Codex r4 #1): «Organización › Ajustes › TPV» de la org B, sin sucursal de B a la cual preguntar, leía y
 * GUARDABA en la sucursal activa, que era de A: «Guardar y aplicar» cambiaba las terminales de A. Un `venueId: null`
 * explícito ya no cae a la sucursal activa.
 */

vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'sucursal-de-a' }) }))
const upsert = vi.fn(async () => ({ terminalsUpdated: 1 }))
const leer = vi.fn(async () => ({}))
vi.mock('@/services/storesAnalysis.service', async importOriginal => ({
  ...(await importOriginal<object>()),
  upsertOrgTpvDefaults: (...a: unknown[]) => upsert(...(a as [])),
  getOrgTpvDefaults: (...a: unknown[]) => leer(...(a as [])),
}))

import { useOrgTpvDefaults, useUpsertOrgTpvDefaults } from '@/hooks/useStoresAnalysis'

function envoltura() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
}

beforeEach(() => vi.clearAllMocks())

describe('ajustes de TPV de la organización sin sucursal de esa organización', () => {
  it('🔴 con venueId null no lee ni guarda en la sucursal activa (de otra org)', async () => {
    const wrapper = envoltura()
    const lectura = renderHook(() => useOrgTpvDefaults({ venueId: null }), { wrapper })
    expect(lectura.result.current.fetchStatus).toBe('idle')
    const guardado = renderHook(() => useUpsertOrgTpvDefaults({ venueId: null }), { wrapper })
    await expect(guardado.result.current.mutateAsync({ enableCardPayments: false })).rejects.toThrow()
    expect(upsert).not.toHaveBeenCalled()
    expect(leer).not.toHaveBeenCalled()
  })

  it('sin opción de sucursal sigue usando la activa (como antes)', async () => {
    const wrapper = envoltura()
    const guardado = renderHook(() => useUpsertOrgTpvDefaults(), { wrapper })
    await guardado.result.current.mutateAsync({ enableCardPayments: false })
    await waitFor(() => expect(upsert).toHaveBeenCalledWith('sucursal-de-a', { enableCardPayments: false }))
  })
})
