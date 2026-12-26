import { QueryClient, QueryClientProvider, useInfiniteQuery } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { useReleerSiSeCorrio } from '../use-releer-si-se-corrio'

const TAMANO = 3
/** Una lista por posición, como la de Pagos y la de Historial de ventas. */
function montar(ids: string[]) {
  const pedir = vi.fn(async (page: number) => ({
    data: ids.slice((page - 1) * TAMANO, page * TAMANO).map(id => ({ id })),
    meta: { total: ids.length },
  }))
  const client = new QueryClient()
  const { result } = renderHook(
    () => {
      const q = useInfiniteQuery({
        queryKey: ['lista'],
        queryFn: ({ pageParam }) => pedir(pageParam),
        initialPageParam: 1,
        getNextPageParam: (_, todas) => (todas.flatMap(p => p.data).length < (todas[0]?.meta.total ?? 0) ? todas.length + 1 : undefined),
      })
      useReleerSiSeCorrio(q.data?.pages, q.refetch)
      return q
    },
    { wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> },
  )
  return { pedir, ver: () => result.current.data?.pages.flatMap(p => p.data.map(f => f.id)) ?? [], q: () => result.current }
}

describe('la lista se corrió entre una página y la siguiente', () => {
  it('🔴 entró uno: se relee todo; ni se repite el último ni falta el nuevo', async () => {
    const ids = ['d', 'c', 'b', 'a']
    const { ver, q } = montar(ids)
    await waitFor(() => expect(ver()).toEqual(['d', 'c', 'b']))
    ids.unshift('e')
    await act(async () => void (await q().fetchNextPage()))
    await waitFor(() => expect(ver()).toEqual(['e', 'd', 'c', 'b', 'a']))
  })

  it('🔴 salió uno de la primera: no se queda el que ya no está ni falta otro', async () => {
    const ids = ['e', 'd', 'c', 'b', 'a']
    const { ver, q } = montar(ids)
    await waitFor(() => expect(ver()).toEqual(['e', 'd', 'c']))
    ids.shift()
    await act(async () => void (await q().fetchNextPage()))
    await waitFor(() => expect(ver()).toEqual(['d', 'c', 'b', 'a']))
  })

  it('si no cambió nada, no relee', async () => {
    const { ver, q, pedir } = montar(['d', 'c', 'b', 'a'])
    await waitFor(() => expect(ver()).toHaveLength(3))
    await act(async () => void (await q().fetchNextPage()))
    await waitFor(() => expect(ver()).toHaveLength(4))
    expect(pedir).toHaveBeenCalledTimes(2)
  })
})
