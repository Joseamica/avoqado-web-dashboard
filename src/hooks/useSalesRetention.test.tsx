import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { expect, it, vi } from 'vitest'

import { ivaCashflowKeys } from '@/services/fiscal/ivaFlujo.service'
import { setSalesRetention } from '@/services/fiscal/salesRetention.service'
import { useSetSalesRetention } from './useSalesRetention'

vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/services/fiscal/salesRetention.service', async original => ({
  ...(await original<typeof import('@/services/fiscal/salesRetention.service')>()),
  setSalesRetention: vi.fn(),
}))

const IVA = ivaCashflowKeys.byPeriod('v1', '2026-12')

// hz:45f9fb9c:D2: «IVA en flujo» dice «Sin capturar». Con internet lento, su respuesta de antes de guardar se quedaba como buena 30 s.
it.each([
  ['se guardó', () => Promise.resolve({})],
  ['se perdió la respuesta', () => Promise.reject(new Error('Network Error'))],
])('🔴 el IVA del mes que venía en camino no se queda como bueno: %s', async (_caso, contesta) => {
  vi.mocked(setSalesRetention).mockImplementation(contesta as never)
  const cliente = new QueryClient()
  let llega = (_: string) => {}
  void cliente.prefetchQuery({ queryKey: IVA, queryFn: () => new Promise<string>(r => (llega = r)) })
  const { result } = renderHook(() => useSetSalesRetention('2026-12', () => undefined), {
    wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={cliente}>{children}</QueryClientProvider>,
  })
  await act(async () => void (await result.current.mutateAsync({} as never).catch(() => undefined)))
  await act(async () => llega('sin los $80'))
  await waitFor(() => expect(cliente.getQueryState(IVA)).toMatchObject({ isInvalidated: true, fetchStatus: 'idle' }))
  expect(cliente.getQueryData(IVA)).toBeUndefined()
})
