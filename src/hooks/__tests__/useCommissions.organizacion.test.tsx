import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'sede-sur' }) }))
vi.mock('@/services/commission.service', () => {
  const ok = vi.fn(async () => ({}))
  return {
    commissionService: {
      createOrgConfig: ok, updateOrgConfig: ok, deleteOrgConfig: ok,
    },
  }
})

import * as hooks from '@/hooks/useCommissions'

describe('lo de toda la organización se guarda desde una sucursal y se ve en las demás (Codex r1-11)', () => {
  it.each([
    ['crear regla', hooks.useCreateOrgCommissionConfig],
    ['editar regla', hooks.useUpdateOrgCommissionConfig],
    ['borrar regla', hooks.useDeleteOrgCommissionConfig],
  ] as const)('🔴 %s: lo que otra sucursal tenía guardado se vuelve a pedir', async (_caso, useGuardar) => {
    const cliente = new QueryClient()
    const { orgConfigs } = hooks.commissionKeys
    cliente.setQueryData(orgConfigs('sede-norte'), [])
    const { result } = renderHook(() => (useGuardar as () => { mutateAsync: (x: unknown) => Promise<unknown> })(), {
      wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={cliente}>{children}</QueryClientProvider>,
    })
    await act(async () => void (await result.current.mutateAsync({})))
    expect(cliente.getQueryState(orgConfigs('sede-norte'))?.isInvalidated).toBe(true)
  })
})
