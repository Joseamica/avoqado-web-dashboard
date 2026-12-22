/**
 * hz:bda06625:D1 · Al corregir el costo de un ingrediente, el aviso de «Guardar» dice cuánto valía lo que tiene y cuánto vale ahora.
 * Lo que entró con orden de compra o desde otra sucursal conserva su precio, y también se dice.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import es from '@/locales/es/inventory.json'
import { RawMaterialDialog } from '../RawMaterialDialog'

const m = vi.hoisted(() => ({
  getById: vi.fn(),
  update: vi.fn(),
  toast: vi.fn(),
  venue: { venueId: 'v1', venueSlug: 'mi-negocio', fullBasePath: '/venues/mi-negocio', venue: { id: 'v1', name: 'Mi negocio' } },
}))
const t = (key: string, opts?: Record<string, unknown>) => {
  const raw = key.split('.').reduce<any>((o, k) => o?.[k], es)
  return typeof raw === 'string' ? raw.replace(/\{\{(\w+)\}\}/g, (_, k) => String(opts?.[k] ?? '')) : key
}
vi.mock('@/services/inventory.service', () => ({
  rawMaterialsApi: { getById: m.getById, update: m.update, create: vi.fn(), generateSku: vi.fn() },
}))
vi.mock('@/services/supplier.service', () => ({
  supplierService: { getSuppliers: vi.fn(async () => ({ data: [] })), createSupplierPricing: vi.fn() },
}))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => m.venue }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: m.toast }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t, i18n: { language: 'es' } }), Trans: () => null }))
vi.mock('../RawMaterialPresentationsSection', () => ({ RawMaterialPresentationsSection: () => null }))

const harina = {
  id: 'rm1',
  name: 'Harina',
  sku: 'MP-1',
  category: 'GRAINS',
  unit: 'KILOGRAM',
  currentStock: 10,
  minimumStock: 0,
  reorderPoint: 0,
  maximumStock: null,
  costPerUnit: 250,
  perishable: false,
  active: true,
  producedInHouse: false,
} as any

async function corregir(stockCostCorrection?: unknown) {
  m.getById.mockResolvedValue({ data: harina })
  m.update.mockResolvedValue({ data: { success: true, data: { ...harina, costPerUnit: 2.5, stockCostCorrection } } })
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <RawMaterialDialog open onOpenChange={() => undefined} mode="edit" rawMaterial={harina} />
    </QueryClientProvider>,
  )
  await waitFor(() => expect(m.getById).toHaveBeenCalled())
  fireEvent.change(document.getElementById('costPerUnit') as HTMLInputElement, { target: { value: '2.5' } })
  fireEvent.click(screen.getByText(es.save))
  await waitFor(() => expect(m.toast).toHaveBeenCalled())
  return m.toast.mock.calls[0][0]
}
beforeEach(() => vi.clearAllMocks())

describe('Ingrediente · corregir el costo de lo que ya tiene (D1)', () => {
  it('dice cuánto valía lo que tiene y cuánto vale', async () => {
    const aviso = await corregir({ before: 2500, after: 25, keptOwnPrice: false })
    expect(aviso.description).toBe('Lo que tienes valía $2,500.00 y ahora vale $25.00.')
  })

  it('si algo se compró con orden o llegó de otra sucursal, dice que conserva su precio', async () => {
    const aviso = await corregir({ before: 2515, after: 40, keptOwnPrice: true })
    expect(aviso.description).toBe(
      'Lo que tienes valía $2,515.00 y ahora vale $40.00. Lo que entró con orden de compra, llegó de otra sucursal o está retenido conserva su precio.',
    )
  })

  it('si todo se compró con orden, sólo dice que conserva su precio', async () => {
    const aviso = await corregir({ before: 15, after: 15, keptOwnPrice: true })
    expect(aviso.description).toBe('Lo que entró con orden de compra, llegó de otra sucursal o está retenido conserva su precio.')
  })

  it('sin existencia, o con un SERVIDOR de antes, el aviso de siempre', async () => {
    const aviso = await corregir()
    expect(aviso.title).toBe(es.rawMaterials.messages.updated)
    expect(aviso.description).toBeUndefined()
  })
})
