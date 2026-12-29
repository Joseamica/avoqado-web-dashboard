import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { expect, it, vi } from 'vitest'

import { createExpense, expenseKeys, importExpenseXml, markExpensePaid } from '@/services/fiscal/expense.service'
import { ivaCashflowKeys } from '@/services/fiscal/ivaFlujo.service'
import { useCreateExpense, useImportExpenseXml, useMarkExpensePaid } from './useExpenses'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: () => undefined }) }))
vi.mock('@/services/fiscal/expense.service', async original => ({
  ...(await original<typeof import('@/services/fiscal/expense.service')>()),
  createExpense: vi.fn(),
  importExpenseXml: vi.fn(),
  markExpensePaid: vi.fn(),
}))

// hz:5c5a6715:D1: la DIOT y el IVA del mes salen en la misma pantalla y se vuelven a pedir juntos.
const DIOT = expenseKeys.diot('v1', '2026-12')
const IVA = ivaCashflowKeys.byPeriod('v1', '2026-12')
const montar = (hook: unknown, cliente: QueryClient) =>
  renderHook(() => (hook as () => { mutateAsync: (d: unknown) => Promise<unknown> })(), {
    wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={cliente}>{children}</QueryClientProvider>,
  }).result
const vencidas = (cliente: QueryClient) => [DIOT, IVA].map(k => cliente.getQueryState(k)?.isInvalidated)

it.each([
  ['registrar', useCreateExpense, createExpense, {}],
  ['importar', useImportExpenseXml, importExpenseXml, '<xml/>'],
  ['marcar pagado', useMarkExpensePaid, markExpensePaid, {}],
])('al %s un gasto se vuelven a pedir la DIOT y el IVA del mes', async (_accion, hook, servicio, datos) => {
  vi.mocked(servicio).mockResolvedValue({ marked: true, missingMappings: [] } as never)
  const cliente = new QueryClient()
  ;[DIOT, IVA].forEach(k => cliente.setQueryData(k, {}))
  const result = montar(hook, cliente)
  await act(async () => void (await result.current.mutateAsync(datos)))
  await waitFor(() => expect(vencidas(cliente)).toEqual([true, true]))
})

it.each([
  ['registrar', useCreateExpense, createExpense, 'DUPLICADO'],
  ['importar', useImportExpenseXml, importExpenseXml, 'DUPLICADO'],
  ['marcar pagado', useMarkExpensePaid, markExpensePaid, 'GASTO_CAMBIO'],
])('si %s falla también se vuelven a pedir: otra persona pudo registrarlo, o se perdió la respuesta', async (_accion, hook, servicio, error) => {
  vi.mocked(servicio).mockRejectedValue(new Error(error))
  const cliente = new QueryClient()
  ;[DIOT, IVA].forEach(k => cliente.setQueryData(k, {}))
  const result = montar(hook, cliente)
  await act(async () => void (await result.current.mutateAsync({}).catch(() => undefined)))
  await waitFor(() => expect(vencidas(cliente)).toEqual([true, true]))
})

it.each([undefined, 'la primera'])('una DIOT que venía en camino con lo de antes no se queda como buena (ya había: %s)', async habia => {
  vi.mocked(markExpensePaid).mockResolvedValue({ marked: true, missingMappings: [] } as never)
  const cliente = new QueryClient()
  if (habia) cliente.setQueryData(DIOT, habia)
  let llega = (_: string) => {}
  void cliente.prefetchQuery({ queryKey: DIOT, queryFn: () => new Promise<string>(r => (llega = r)) })
  const result = montar(useMarkExpensePaid, cliente)
  await act(async () => void (await result.current.mutateAsync({})))
  await act(async () => llega('la de antes del pago'))
  await waitFor(() => expect(cliente.getQueryState(DIOT)).toMatchObject({ isInvalidated: true, fetchStatus: 'idle' }))
  expect(cliente.getQueryData(DIOT)).toBe(habia)
})
