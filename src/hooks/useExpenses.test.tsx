import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook } from '@testing-library/react'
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

// hz:5c5a6715:D1 (Codex plan r1 #4): quien veía «IVA en flujo · DIOT», registraba un gasto y regresaba antes de 30 s, veía la DIOT vieja.
it.each([
  ['registrar', useCreateExpense, createExpense, {}],
  ['importar', useImportExpenseXml, importExpenseXml, '<xml/>'],
  ['marcar pagado', useMarkExpensePaid, markExpensePaid, {}],
])('al %s un gasto se vuelven a pedir la DIOT y el IVA del mes', async (_accion, hook, servicio, datos) => {
  vi.mocked(servicio).mockResolvedValue({ marked: true, missingMappings: [] } as never)
  const cliente = new QueryClient()
  const diot = expenseKeys.diot('v1', '2026-12')
  const iva = ivaCashflowKeys.byPeriod('v1', '2026-12')
  cliente.setQueryData(diot, {})
  cliente.setQueryData(iva, {})
  const { result } = renderHook(() => (hook as () => { mutateAsync: (d: unknown) => Promise<unknown> })(), {
    wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={cliente}>{children}</QueryClientProvider>,
  })
  await act(async () => void (await result.current.mutateAsync(datos)))
  expect(cliente.getQueryState(diot)?.isInvalidated).toBe(true)
  expect(cliente.getQueryState(iva)?.isInvalidated).toBe(true)
})
