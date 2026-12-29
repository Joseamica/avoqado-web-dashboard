/**
 * hz:e8fc64b1:D5 · Un ingrediente «Opcional» no se descuenta, así que tampoco se podía sustituir: con los dos prendidos la venta no descontaba nada.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, it, vi } from 'vitest'
import { AddIngredientDialog } from '../AddIngredientDialog'

const m = vi.hoisted(() => ({ getAll: vi.fn(), grupos: vi.fn(), t: (k: string) => k }))
vi.mock('@/services/inventory.service', () => ({ recipesApi: { addLine: vi.fn() }, rawMaterialsApi: { getAll: m.getAll } }))
vi.mock('@/services/menu.service', () => ({ getModifierGroups: m.grupos }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: () => undefined }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: m.t, i18n: { language: 'es' } }) }))

beforeEach(() => {
  m.getAll.mockResolvedValue({
    data: { data: [{ id: 'rm1', name: 'Leche', sku: 'L', unit: 'LITER', category: 'DAIRY', currentStock: 10, minimumStock: 1, costPerUnit: 20 }] },
  })
  m.grupos.mockResolvedValue([])
})

it('🔴 «Opcional» y «Ingrediente Variable» se excluyen, y la ventana dice por qué', async () => {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AddIngredientDialog open onOpenChange={() => undefined} product={{ id: 'p1', name: 'Latte' }} mode="create" onAddTempIngredient={vi.fn()} />
    </QueryClientProvider>,
  )
  await userEvent.click(await screen.findByText('Leche'))
  const opcional = await screen.findByRole('checkbox', { name: 'recipes.ingredients.optional' })
  await userEvent.click(screen.getByText('recipes.ingredients.variableIngredient'))
  const variable = await screen.findByRole('switch', { name: 'recipes.ingredients.variableIngredient' })

  await userEvent.click(opcional)
  expect(variable).toBeDisabled()
  expect(screen.getByText('recipes.ingredients.optionalNotVariable')).toBeInTheDocument()

  await userEvent.click(opcional)
  await waitFor(() => expect(variable).toBeEnabled())
  await userEvent.click(variable)
  expect(opcional).toBeDisabled()
  expect(opcional).toHaveAccessibleDescription('recipes.ingredients.variableNotOptional')
})
