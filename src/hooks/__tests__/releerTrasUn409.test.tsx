/** hz:15ec4b14:D21: tras un 409 al AGREGAR un nivel o una excepción la lista no se releía, y «ábrelo otra vez» repetía el mismo rechazo hasta recargar. */
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { beforeEach, expect, it, vi } from 'vitest'
import { commissionService } from '@/services/commission.service'
import { commissionKeys, useCreateCommissionOverride, useCreateCommissionTier } from '../useCommissions'

vi.mock('../use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/services/commission.service', () => ({ commissionService: { createTier: vi.fn(), createOverride: vi.fn() } }))
beforeEach(() => vi.clearAllMocks())

it.each([
  ['nivel', 409, true],
  ['nivel', 400, false],
  ['excepcion', 409, true],
  ['excepcion', 400, false],
] as const)('🔴 %s con %i: ¿relee la lista? %s', async (que, status, relee) => {
  const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } })
  const espia = vi.spyOn(qc, 'invalidateQueries')
  const error = Object.assign(new Error('x'), { response: { status } })
  vi.mocked(commissionService.createTier).mockRejectedValue(error)
  vi.mocked(commissionService.createOverride).mockRejectedValue(error)
  const { result } = renderHook(() => ({ nivel: useCreateCommissionTier('c1'), excepcion: useCreateCommissionOverride('c1') }), {
    wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>,
  })
  await act(() => (result.current[que] as { mutateAsync: (d: unknown) => Promise<unknown> }).mutateAsync({}).catch(() => {}))
  await waitFor(() => expect(result.current[que].isError).toBe(true))
  const llave = que === 'nivel' ? commissionKeys.tiers('v1', 'c1') : commissionKeys.overrides('v1', 'c1')
  expect(espia.mock.calls.some(([f]) => JSON.stringify(f?.queryKey) === JSON.stringify(llave))).toBe(relee)
})
