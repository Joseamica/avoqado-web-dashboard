/**
 * hz:e8fc64b1:D5 · Un ingrediente «Opcional» no se descuenta, así que tampoco se podía sustituir: con los dos prendidos la venta no descontaba nada.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { AddIngredientDialog } from '../AddIngredientDialog'

const m = vi.hoisted(() => ({ getAll: vi.fn(), grupos: vi.fn(), addLine: vi.fn(), toast: vi.fn(), t: (k: string) => k }))
vi.mock('@/services/inventory.service', () => ({ recipesApi: { addLine: m.addLine }, rawMaterialsApi: { getAll: m.getAll } }))
vi.mock('@/services/menu.service', () => ({ getModifierGroups: m.grupos }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: m.toast }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: m.t, i18n: { language: 'es' } }) }))

afterEach(() => vi.restoreAllMocks())

beforeEach(() => {
  m.addLine.mockReset()
  m.toast.mockClear()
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

// Codex un envío r4 #6: el ingrediente sí quedaba, la ventana decía «No se pudo agregar» y la receta seguía sin él: la venta lo descontaba.
it.each([
  ['se perdió la respuesta', new Error('Network Error'), true, 'wizard.saveUnknown.title', 'recipes.messages.ingredientAddUnknown'],
  ['el SERVIDOR dijo que no', { response: { status: 400, data: { message: 'Ya está en la receta' } } }, false, 'recipes.messages.ingredientAddFailed', 'Ya está en la receta'],
])('🔴 agregar un ingrediente y %s', async (_caso, error, seCierra, title, description) => {
  const onOpenChange = vi.fn()
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  qc.setQueryData(['recipe', 'v1', 'p1'], { lines: [] })
  m.addLine.mockRejectedValue(error)
  render(
    <QueryClientProvider client={qc}>
      <AddIngredientDialog open onOpenChange={onOpenChange} product={{ id: 'p1', name: 'Latte' }} mode="edit" />
    </QueryClientProvider>,
  )
  await userEvent.click(await screen.findByText('Leche'))
  await userEvent.type(await screen.findByLabelText(/recipes.ingredients.quantity/), '2')
  await userEvent.click(screen.getByRole('button', { name: 'save' }))
  await waitFor(() => expect(m.toast).toHaveBeenCalledTimes(1))
  expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ title, description, variant: 'destructive' }))
  expect(onOpenChange.mock.calls).toEqual(seCierra ? [[false]] : [])
  expect(qc.getQueryState(['recipe', 'v1', 'p1'])?.isInvalidated).toBe(seCierra)
})

// Codex un envío r5 #4: mientras guardaba se podía quitar la leche y elegir azúcar, y el aviso hablaba de la azúcar, que nunca salió.
it('🔴 mientras se agrega un ingrediente no se puede cambiar por otro', async () => {
  m.addLine.mockReturnValue(new Promise(() => undefined))
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AddIngredientDialog open onOpenChange={() => undefined} product={{ id: 'p1', name: 'Latte' }} mode="edit" />
    </QueryClientProvider>,
  )
  await userEvent.click(await screen.findByText('Leche'))
  const cantidad = await screen.findByLabelText(/recipes.ingredients.quantity/)
  await userEvent.type(cantidad, '2')
  await userEvent.click(screen.getByRole('button', { name: 'save' }))
  await waitFor(() => expect(cantidad).toBeDisabled())
  expect(screen.getByRole('button', { name: 'selection.clear' })).toBeDisabled()
})

it('🔴 agregar un ingrediente sin internet no manda nada: lo dice y sigue abierta', async () => {
  const onOpenChange = vi.fn()
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AddIngredientDialog open onOpenChange={onOpenChange} product={{ id: 'p1', name: 'Latte' }} mode="edit" />
    </QueryClientProvider>,
  )
  await userEvent.click(await screen.findByText('Leche'))
  await userEvent.type(await screen.findByLabelText(/recipes.ingredients.quantity/), '2')
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  await userEvent.click(screen.getByRole('button', { name: 'save' }))
  await waitFor(() => expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'wizard.offline.title' })))
  expect(m.addLine).not.toHaveBeenCalled()
  expect(onOpenChange).not.toHaveBeenCalled()
})
