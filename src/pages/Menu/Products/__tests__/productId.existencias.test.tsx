/**
 * hz:e8fc64b1:D2 · «Stock Actual» y «Punto de Reorden» se dejaban escribir en la página del producto y «Guardar» no los mandaba. Ahora son
 * datos: las existencias se cambian con «Ajustar Stock», que deja su movimiento.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

Element.prototype.hasPointerCapture = () => false
Element.prototype.setPointerCapture = () => {}
Element.prototype.releasePointerCapture = () => {}

const m = vi.hoisted(() => ({
  getProduct: vi.fn(),
  updateProduct: vi.fn(),
  adjustStock: vi.fn(),
  permisos: new Set<string>(),
  role: undefined as string | undefined,
  t: (k: string) => k,
  toast: vi.fn(),
}))
vi.mock('@/services/menu.service', () => ({
  getProduct: m.getProduct,
  updateProduct: m.updateProduct,
  deleteProduct: vi.fn(),
  getMenuCategories: async () => [{ id: 'c1', name: 'Café' }],
  getModifierGroups: async () => [],
  getIvaPorProducto: async () => ({ encendido: true }),
  getProductBrands: async () => [],
  IVA_QUERY_KEY: (venueId: string) => ['iva-por-producto', venueId] as const,
}))
vi.mock('@/services/inventory.service', () => ({ recipesApi: { get: vi.fn() }, productInventoryApi: { adjustStock: m.adjustStock } }))
vi.mock('@/api', () => ({ default: { patch: vi.fn(), get: vi.fn() } }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ role: m.role, can: (p: string) => m.permisos.has(p) }) }))
vi.mock('@/hooks/usePlanQueTrae', () => ({ usePlanQueTrae: () => () => null }))
vi.mock('@/hooks/useRecentMovements', () => ({
  useRecentMovements: () => ({ movements: [], isLoading: false, hasRecentMovements: false }),
}))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'v1', venueSlug: 'mi-tienda', venue: { id: 'v1', organizationId: 'o1', type: 'RETAIL_STORE' } }),
}))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: m.toast }) }))
const migas = vi.hoisted(() => ({ setCustomSegment: () => undefined, clearCustomSegment: () => undefined }))
vi.mock('@/context/BreadcrumbContext', () => ({ useBreadcrumb: () => migas }))
vi.mock('@/hooks/use-image-uploader', () => ({ useImageUploader: () => ({ crop: { x: 0, y: 0 }, zoom: 1 }) }))
vi.mock('@/pages/Inventory/components/ProductWizardDialog', () => ({ ProductWizardDialog: () => null }))
vi.mock('@/features/master-catalog/use-master-catalog-error', () => ({ useMasterCatalogError: () => () => false }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: m.t, i18n: { language: 'es-MX' } }) }))

import { AjustarExistencias } from '../components/AjustarExistencias'
import ProductId from '../productId'
import type { Product } from '@/types'

let guardado: Record<string, unknown>
let qc: QueryClient
const cafe = {
  id: 'p1',
  venueId: 'v1',
  name: 'Café en grano',
  sku: 'CAFE-001',
  description: '',
  price: 250,
  cost: 40,
  type: 'REGULAR',
  categoryId: 'c1',
  category: { id: 'c1', name: 'Café' },
  modifierGroups: [],
  trackInventory: true,
  inventoryMethod: 'QUANTITY',
  unit: 'UNIT',
  soldByWeight: false,
  inventory: { currentStock: '20', minimumStock: '3' },
  allergens: [],
  tags: [],
  ivaTratamiento: 'IVA_16',
}
const pintar = (ademas?: ReactNode) => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      {ademas}
      <MemoryRouter initialEntries={['/p1#inventory']}>
        <Routes>
          <Route path="/:productId" element={<ProductId />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}
const abrir = async (over = {}) => {
  guardado = { ...cafe, ...over }
  pintar()
  await screen.findByRole('heading', { name: 'Café en grano' })
}
const dato = (nombre: string) => screen.getByText(`products.detail.inventory.${nombre}`).closest('div')!
const ajustar = () => screen.queryByRole('button', { name: 'products.actions.adjustStock' })

beforeEach(() => {
  m.permisos = new Set(['menu:update'])
  m.role = undefined
  m.getProduct.mockImplementation(async () => guardado)
  m.updateProduct.mockImplementation(async () => guardado)
})

it('🔴 enseña las existencias y el punto de reorden como datos: no hay dónde escribirlos', async () => {
  await abrir()
  expect(dato('currentStock')).toHaveTextContent('20')
  expect(dato('reorderPoint')).toHaveTextContent('3')
  expect(within(dato('currentStock')).queryByRole('spinbutton')).toBeNull()
  expect(within(dato('reorderPoint')).queryByRole('spinbutton')).toBeNull()
})

it('«Ajustar Stock» suma, enseña la cantidad nueva y no borra lo que iba escrito', async () => {
  await abrir()
  await userEvent.type(await screen.findByRole('spinbutton', { name: /costPerUnit/ }), '5') // 40 → 405, sin guardar
  m.adjustStock.mockImplementation(async () => {
    guardado = { ...guardado, inventory: { currentStock: '25', minimumStock: '3' } }
    return { data: { success: true, data: { currentStock: 25 } } }
  })
  await userEvent.click(ajustar()!)
  await userEvent.type(screen.getByLabelText(/adjustStockDialog.adjustment/), '5')
  await userEvent.click(screen.getByRole('button', { name: 'products.actions.adjustStockDialog.save' }))
  await waitFor(() => expect(dato('currentStock')).toHaveTextContent('25'))
  expect(m.adjustStock.mock.calls[0].slice(0, 3)).toEqual([
    'v1',
    'p1',
    { type: 'ADJUSTMENT', quantity: 5, reason: 'recount', expectedStock: 20 },
  ])
  expect(await screen.findByRole('spinbutton', { name: /costPerUnit/ })).toHaveValue(405) // en cuanto se cierra la ventana
  expect(m.updateProduct).not.toHaveBeenCalled()
  // El costo sigue sin guardar: el aviso no puede decir que «los cambios» se guardaron.
  expect(m.toast.mock.calls).toEqual([[{ title: 'inventory:rawMaterials.messages.stockAdjusted' }]])
})

it('🔴 con la ventana abierta, otra lectura no mueve la cuenta: el reconteo dice contra cuánto se contó (Codex r1 #1)', async () => {
  await abrir()
  m.adjustStock.mockResolvedValue({ data: { success: true, data: { currentStock: 25 } } })
  await userEvent.click(ajustar()!)
  await userEvent.type(screen.getByLabelText(/adjustStockDialog.adjustment/), '5')
  guardado = { ...guardado, inventory: { currentStock: '25', minimumStock: '3' } } // otra persona ya registró las mismas 25
  await act(() => qc.invalidateQueries({ queryKey: ['product', 'v1', 'p1'] }))
  await waitFor(() => expect(dato('currentStock')).toHaveTextContent('25'))
  await userEvent.click(screen.getByRole('button', { name: 'products.actions.adjustStockDialog.save' }))
  await waitFor(() => expect(m.adjustStock).toHaveBeenCalled())
  expect(m.adjustStock.mock.calls[0][2]).toMatchObject({ quantity: 5, expectedStock: 20 })
})

it('🔴 si la página no se puede volver a leer, lo dice junto al número y no deja empezar otro ajuste con él (Codex r1 #2)', async () => {
  await abrir()
  m.adjustStock.mockImplementation(async () => {
    m.getProduct.mockRejectedValue({ response: { status: 400 } }) // un «no» claro: sin reintentos que esperar
    return { data: { success: true, data: { currentStock: 25 } } }
  })
  await userEvent.click(ajustar()!)
  await userEvent.type(screen.getByLabelText(/adjustStockDialog.adjustment/), '5')
  await userEvent.click(screen.getByRole('button', { name: 'products.actions.adjustStockDialog.save' }))
  expect(await within(dato('currentStock')).findByRole('alert')).toHaveTextContent('loadFailure.partial')
  expect(ajustar()).toBeDisabled()
  m.getProduct.mockImplementation(async () => ({ ...guardado, inventory: { currentStock: '25', minimumStock: '3' } }))
  await userEvent.click(within(dato('currentStock')).getByRole('button', { name: 'retry' }))
  await waitFor(() => expect(dato('currentStock')).toHaveTextContent('25'))
  expect(ajustar()).toBeEnabled()
})

it('la respuesta de un reintento es de cuando entró: no reemplaza lo que la página ya leyó (Codex r2 #1)', async () => {
  await abrir()
  await userEvent.click(ajustar()!)
  await userEvent.type(screen.getByLabelText(/adjustStockDialog.adjustment/), '5')
  guardado = { ...guardado, inventory: { currentStock: '23', minimumStock: '3' } } // entró (25) y luego se vendieron 2
  await act(() => qc.invalidateQueries({ queryKey: ['product', 'v1', 'p1'] }))
  m.adjustStock.mockResolvedValue({ data: { success: true, data: { currentStock: 25 } } })
  await userEvent.click(screen.getByRole('button', { name: 'products.actions.adjustStockDialog.save' }))
  await waitFor(() => expect(m.toast).toHaveBeenCalled())
  expect(dato('currentStock')).toHaveTextContent('23')
})

it('🔴 abierta mientras la lista guarda un ajuste, la lectura que salió antes no se queda con la cantidad vieja (Codex r3 #1)', async () => {
  guardado = cafe
  let llega!: (p: unknown) => void
  let confirma!: (r: unknown) => void
  m.getProduct.mockReturnValueOnce(new Promise(si => (llega = si)))
  m.adjustStock.mockReturnValue(new Promise(si => (confirma = si)))
  pintar(<AjustarExistencias open onOpenChange={() => {}} product={cafe as unknown as Product} />)
  await userEvent.type(screen.getByLabelText(/adjustStockDialog.adjustment/), '5')
  await userEvent.click(screen.getByRole('button', { name: 'products.actions.adjustStockDialog.save' }))
  guardado = { ...cafe, inventory: { currentStock: '25', minimumStock: '3' } }
  await act(async () => confirma({ data: { success: true, data: { currentStock: 25 } } }))
  await act(async () => llega(cafe))
  await waitFor(() => expect(dato('currentStock')).toHaveTextContent('25'))
})

it('🔴 ya guardado «por cantidad», si no se pudo releer ofrece «Reintentar» en vez de pedir que se guarde otra vez (Codex r3 #2)', async () => {
  await abrir({ trackInventory: false, inventoryMethod: null, inventory: null })
  await userEvent.click(screen.getByRole('radio', { name: /trackByQuantity/ }))
  m.updateProduct.mockImplementation(async () => {
    m.getProduct.mockRejectedValue({ response: { status: 400 } })
    return guardado
  })
  await userEvent.click(screen.getByRole('button', { name: 'modifiers.forms.save' }))
  expect(await screen.findByText('loadFailure.partial')).toBeInTheDocument()
  expect(screen.queryByText('products.detail.inventory.saveFirst')).toBeNull()
  m.getProduct.mockImplementation(async () => ({ ...cafe, inventory: { currentStock: '0', minimumStock: '0' } }))
  await userEvent.click(screen.getByRole('button', { name: 'retry' }))
  await waitFor(() => expect(ajustar()).toBeEnabled())
})

it('apenas elegido «por cantidad», sin guardar, no enseña un número inventado ni deja ajustar: dice que se guarde primero', async () => {
  await abrir({ trackInventory: false, inventoryMethod: null, inventory: null })
  await userEvent.click(screen.getByRole('radio', { name: /trackByQuantity/ }))
  expect(screen.getByText('products.detail.inventory.saveFirst')).toBeInTheDocument()
  expect(screen.queryByText('products.detail.inventory.reorderPoint')).toBeNull()
  expect(ajustar()).toBeNull()
})

it('sin permiso se ven los datos, sin el botón', async () => {
  m.permisos = new Set()
  await abrir()
  expect(dato('currentStock')).toHaveTextContent('20')
  expect(ajustar()).toBeNull()
})

describe('quien sólo puede ver (hz:e8fc64b1:D6)', () => {
  it('🔴 no hay «Eliminar», «Configurar Inventario» ni «Guardar», los campos no responden y la página lo dice', async () => {
    m.role = 'WAITER'
    m.permisos = new Set(['menu:read'])
    await abrir()
    expect(screen.getByText('products.soloVer')).toBeInTheDocument()
    for (const boton of ['products.detail.delete', 'products.detail.configureInventory', 'modifiers.forms.save'])
      expect(screen.queryByRole('button', { name: boton })).not.toBeInTheDocument()
    for (const campo of document.querySelectorAll('form input, form textarea, form button')) expect(campo).toBeDisabled()
    expect(dato('currentStock')).toHaveTextContent('20')
  })

  it('con permiso de cambiar y sin el de borrar, sólo falta «Eliminar»', async () => {
    m.role = 'MANAGER'
    await abrir()
    expect(screen.queryByRole('button', { name: 'products.detail.delete' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'products.detail.configureInventory' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'modifiers.forms.save' })).toBeInTheDocument()
    expect(screen.queryByText('products.soloVer')).not.toBeInTheDocument()
  })
})
