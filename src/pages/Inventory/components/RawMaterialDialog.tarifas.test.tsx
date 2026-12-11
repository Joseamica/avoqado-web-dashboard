/**
 * hz:e0204fcf:D3 · Guardar un insumo no pisa el precio de compra de cada proveedor.
 * DUEÑO edita «Harina» (costo $20/kg) con dos proveedores: A a $20 y B a $25.50 (precio propio). El panel liga a los elegidos con
 * `onlyIfMissing`; quién ya tenía su tarifa lo decide el SERVIDOR (supplier.tarifaSoloSiNoTiene.test.ts).
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { RawMaterialDialog } from './RawMaterialDialog'

const m = vi.hoisted(() => ({
  getById: vi.fn(),
  update: vi.fn(),
  addPricing: vi.fn(),
  venue: { venueId: 'v1', venueSlug: 'mi-negocio', fullBasePath: '/venues/mi-negocio', venue: { id: 'v1', name: 'Mi negocio' } },
}))
vi.mock('@/services/inventory.service', () => ({
  rawMaterialsApi: { getById: m.getById, update: m.update, create: vi.fn(), generateSku: vi.fn() },
}))
vi.mock('@/services/supplier.service', () => ({
  supplierService: { getSuppliers: vi.fn(async () => ({ data: [] })), addPricing: m.addPricing },
}))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => m.venue }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'es' } }), Trans: () => null }))
vi.mock('./RawMaterialPresentationsSection', () => ({ RawMaterialPresentationsSection: () => null }))

const harina = {
  id: 'rm1',
  name: 'Harina',
  sku: 'HAR-001',
  category: 'GRAINS',
  unit: 'KILOGRAM',
  currentStock: 0,
  minimumStock: 0,
  reorderPoint: 0,
  maximumStock: null,
  costPerUnit: 20,
  perishable: false,
  active: true,
} as any
const tarifas = [
  { supplierId: 'A', pricePerUnit: '20', unit: 'KILOGRAM', active: true, supplier: { id: 'A', name: 'Proveedor A' } },
  { supplierId: 'B', pricePerUnit: '25.5', unit: 'KILOGRAM', active: true, supplier: { id: 'B', name: 'Proveedor B' } },
]

async function abrir() {
  m.getById.mockResolvedValue({ data: { ...harina, supplierPricing: tarifas } })
  m.update.mockResolvedValue({ data: { data: harina } })
  m.addPricing.mockResolvedValue({})
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <RawMaterialDialog open onOpenChange={() => undefined} mode="edit" rawMaterial={harina} />
    </QueryClientProvider>,
  )
  await waitFor(() => expect(screen.getByText('Proveedor B')).toBeTruthy())
}

beforeEach(() => vi.clearAllMocks())

describe('Insumo · guardar no pisa la tarifa de cada proveedor (D3)', () => {
  it('cambiar sólo el punto de reorden liga a A y B con «sólo si no tiene»: el SERVIDOR conserva sus precios', async () => {
    await abrir()
    fireEvent.change(document.getElementById('reorderPoint') as HTMLInputElement, { target: { value: '5' } })
    fireEvent.click(screen.getByText('save'))
    await waitFor(() => expect(m.addPricing).toHaveBeenCalledTimes(2))
    expect(m.addPricing.mock.calls.map(c => c[1]).sort()).toEqual(['A', 'B'])
    for (const [, , cuerpo] of m.addPricing.mock.calls) expect(cuerpo).toMatchObject({ rawMaterialId: 'rm1', onlyIfMissing: true })
  })

  it('cambiar el costo a $22 también va con «sólo si no tiene»: el precio de cada proveedor es suyo', async () => {
    await abrir()
    fireEvent.change(document.getElementById('costPerUnit') as HTMLInputElement, { target: { value: '22' } })
    fireEvent.click(screen.getByText('save'))
    await waitFor(() => expect(m.addPricing).toHaveBeenCalledTimes(2))
    expect(m.update.mock.calls[0][2].costPerUnit).toBe(22)
    for (const [, , cuerpo] of m.addPricing.mock.calls) expect(cuerpo.onlyIfMissing).toBe(true)
  })

  it('Harina → Aceite: mientras llega la ficha de Aceite, el selector no se usa y guardar no liga a A ni B en Aceite (Codex r3 #2)', async () => {
    const aceite = { ...harina, id: 'rm2', name: 'Aceite', unit: 'LITER' }
    m.getById.mockImplementation(async (_v: string, id: string) =>
      id === 'rm1' ? { data: { ...harina, supplierPricing: tarifas } } : new Promise(() => undefined),
    )
    m.update.mockResolvedValue({ data: { data: aceite } })
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const ficha = (rm: any) => (
      <QueryClientProvider client={qc}>
        <RawMaterialDialog open onOpenChange={() => undefined} mode="edit" rawMaterial={rm} />
      </QueryClientProvider>
    )
    const { rerender } = render(ficha(harina))
    await waitFor(() => expect(screen.getByText('Proveedor B')).toBeTruthy())
    rerender(ficha(aceite))
    const boton = () => document.querySelector('[data-tour="ingredient-dialog-suppliers"], section button[disabled]') as HTMLButtonElement | null
    await waitFor(() => expect(boton()).toBeTruthy())
    fireEvent.click(screen.getByText('save'))
    await waitFor(() => expect(m.update).toHaveBeenCalledTimes(1))
    expect(m.update.mock.calls[0][1]).toBe('rm2')
    await new Promise(r => setTimeout(r, 20))
    expect(m.addPricing).not.toHaveBeenCalled()
  })

  it('si la ficha no carga, el selector se puede usar (vacío)', async () => {
    m.getById.mockRejectedValue(new Error('500'))
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={qc}>
        <RawMaterialDialog open onOpenChange={() => undefined} mode="edit" rawMaterial={harina} />
      </QueryClientProvider>,
    )
    const boton = () =>
      Array.from(document.querySelectorAll('button')).find(b => b.textContent?.includes('rawMaterials.fields.suppliersPlaceholder'))
    await waitFor(() => expect(boton()?.disabled).toBe(false))
  })
})
