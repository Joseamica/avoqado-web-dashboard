import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'sede-sur' }) }))
vi.mock('@/services/commission.service', () => {
  const ok = vi.fn(async () => ({}))
  return {
    commissionService: {
      createOrgConfig: ok, updateOrgConfig: ok, deleteOrgConfig: ok, upsertOrgPayoutConfig: ok, deleteOrgPayoutConfig: ok,
    },
  }
})

import * as hooks from '@/hooks/useCommissions'

describe('lo de toda la organización se guarda desde una sucursal y se ve en las demás (Codex r1-11)', () => {
  it.each([
    ['crear regla', hooks.useCreateOrgCommissionConfig],
    ['editar regla', hooks.useUpdateOrgCommissionConfig],
    ['borrar regla', hooks.useDeleteOrgCommissionConfig],
    ['guardar los pagos', hooks.useUpsertOrgPayoutConfig],
    ['borrar los pagos', hooks.useDeleteOrgPayoutConfig],
  ] as const)('🔴 %s: lo que otra sucursal tenía guardado se vuelve a pedir', async (_caso, useGuardar) => {
    const cliente = new QueryClient()
    const { orgConfigs, orgPayoutConfig } = hooks.commissionKeys
    for (const llave of [orgConfigs('sede-norte'), orgPayoutConfig('sede-norte')]) cliente.setQueryData(llave, [])
    const { result } = renderHook(() => (useGuardar as () => { mutateAsync: (x: unknown) => Promise<unknown> })(), {
      wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={cliente}>{children}</QueryClientProvider>,
    })
    await act(async () => void (await result.current.mutateAsync({})))
    expect(cliente.getQueryState(orgConfigs('sede-norte'))?.isInvalidated).toBe(true)
    expect(cliente.getQueryState(orgPayoutConfig('sede-norte'))?.isInvalidated).toBe(true)
  })
})
