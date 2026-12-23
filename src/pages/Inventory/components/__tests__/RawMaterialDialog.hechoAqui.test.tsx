/**
 * hz:ddfcd1d0:D4 · La casilla «Lo hacemos aquí» del insumo en el DASHBOARD.
 * 1) Sin la casilla, el costo $0 no se guarda y dice qué hacer; con ella, sí.
 * 2) Al editar, la casilla viaja SÓLO si se tocó (Codex r4 #10): una ficha abierta antes no regresa lo que otro cambió.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { RawMaterialDialog } from '../RawMaterialDialog'

const m = vi.hoisted(() => ({
  getById: vi.fn(),
  update: vi.fn(),
  toast: vi.fn(),
  t: (k: string, o?: string | { defaultValue?: string }) => (typeof o === 'string' ? o : (o?.defaultValue ?? k)),
  venue: { venueId: 'v1', venueSlug: 'mi-negocio', fullBasePath: '/venues/mi-negocio', venue: { id: 'v1', name: 'Mi negocio' } },
}))
vi.mock('@/services/inventory.service', () => ({
  rawMaterialsApi: { getById: m.getById, update: m.update, create: vi.fn(), generateSku: vi.fn() },
}))
vi.mock('@/services/supplier.service', () => ({
  supplierService: { getSuppliers: vi.fn(async () => ({ data: [] })), createSupplierPricing: vi.fn() },
}))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => m.venue }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: m.toast }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: m.t, i18n: { language: 'es' } }), Trans: () => null }))
vi.mock('../RawMaterialPresentationsSection', () => ({ RawMaterialPresentationsSection: () => null }))

const concha = (extra: Record<string, unknown> = {}) =>
  ({
    id: 'rm1',
    name: 'Concha horneada',
    sku: 'CH-001',
    category: 'OTHER',
    unit: 'PIECE',
    currentStock: 0,
    minimumStock: 0,
    reorderPoint: 0,
    maximumStock: null,
    costPerUnit: 0,
    perishable: false,
    active: true,
    producedInHouse: true,
    ...extra,
  }) as any

function editar(extra: Record<string, unknown> = {}) {
  m.getById.mockResolvedValue({ data: concha(extra) })
  m.update.mockResolvedValue({ data: { data: concha(extra) } })
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <RawMaterialDialog open onOpenChange={() => undefined} mode="edit" rawMaterial={concha(extra)} />
    </QueryClientProvider>,
  )
}
const casilla = () => document.getElementById('producedInHouse') as HTMLButtonElement

beforeEach(() => vi.clearAllMocks())

describe('Insumo · «Lo hacemos aquí» (D4)', () => {
  it('guardar otro campo de una pieza horneada a $0 NO manda la casilla y sí guarda', async () => {
    editar()
    await waitFor(() => expect(m.getById).toHaveBeenCalled())
    expect(casilla().getAttribute('data-state')).toBe('checked')
    fireEvent.click(screen.getByText('save'))
    await waitFor(() => expect(m.update).toHaveBeenCalledTimes(1))
    const cuerpo = m.update.mock.calls[0][2]
    expect(cuerpo).not.toHaveProperty('producedInHouse')
    // Ni el costo: una ficha abierta antes no regresa un costo viejo encima del que otro guardó (Codex código r1 #6).
    expect(cuerpo).not.toHaveProperty('costPerUnit')
    expect(cuerpo).not.toHaveProperty('avgCostPerUnit')
  })

  it('cambiar el costo sí lo manda, con el costo promedio igual', async () => {
    editar({ producedInHouse: false, costPerUnit: 4 })
    await waitFor(() => expect(m.getById).toHaveBeenCalled())
    fireEvent.change(document.getElementById('costPerUnit') as HTMLInputElement, { target: { value: '5' } })
    fireEvent.click(screen.getByText('save'))
    await waitFor(() => expect(m.update).toHaveBeenCalledTimes(1))
    expect(m.update.mock.calls[0][2]).toMatchObject({ costPerUnit: 5, avgCostPerUnit: 5 })
  })

  it('un insumo comprado que ya estaba en $0 se puede renombrar (no se toca el costo ni la casilla)', async () => {
    editar({ producedInHouse: false, costPerUnit: 0 })
    await waitFor(() => expect(m.getById).toHaveBeenCalled())
    fireEvent.click(screen.getByText('save'))
    await waitFor(() => expect(m.update).toHaveBeenCalledTimes(1))
    expect(m.update.mock.calls[0][2]).not.toHaveProperty('costPerUnit')
  })

  it('desmarcarla con costo $0 no guarda y pide el costo o la casilla', async () => {
    editar()
    await waitFor(() => expect(m.getById).toHaveBeenCalled())
    fireEvent.click(casilla())
    fireEvent.click(screen.getByText('save'))
    expect(await screen.findByText('validation.costRequiresInHouse')).toBeTruthy()
    expect(m.update).not.toHaveBeenCalled()
  })

  it('marcarla en un insumo comprado la manda (se tocó)', async () => {
    editar({ producedInHouse: false, costPerUnit: 4 })
    await waitFor(() => expect(m.getById).toHaveBeenCalled())
    fireEvent.click(casilla())
    fireEvent.click(screen.getByText('save'))
    await waitFor(() => expect(m.update).toHaveBeenCalledTimes(1))
    expect(m.update.mock.calls[0][2].producedInHouse).toBe(true)
  })

  it('un SERVIDOR viejo que no manda el campo: la casilla sale sin marcar y no viaja', async () => {
    editar({ producedInHouse: undefined, costPerUnit: 4 })
    await waitFor(() => expect(m.getById).toHaveBeenCalled())
    expect(casilla().getAttribute('data-state')).toBe('unchecked')
    fireEvent.click(screen.getByText('save'))
    await waitFor(() => expect(m.update).toHaveBeenCalledTimes(1))
    expect(m.update.mock.calls[0][2]).not.toHaveProperty('producedInHouse')
  })
})
