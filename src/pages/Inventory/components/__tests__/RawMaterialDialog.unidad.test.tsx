/**
 * hz:fadcb147:D40 (founder, 5-dic: «a») · Editar un insumo en el DASHBOARD.
 * La unidad se elige al CREAR y ya no se cambia: cambiarla no convierte lo registrado (5 kg leídos como 5 g).
 * 1) Al editar, la unidad sale apagada y dice qué hacer, aunque el insumo no tenga existencia ni historial.
 * 2) Al crear, se puede elegir y avisa que después ya no se puede cambiar.
 * 3) Con existencia negativa (vendido sin existencia), guardar otro campo no manda la existencia: daba 400.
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

function insumo(currentStock: number, extra: Record<string, unknown> = {}) {
  return {
    id: 'rm1',
    name: 'Harina',
    sku: 'HAR-001',
    category: 'GRAINS',
    unit: 'KILOGRAM',
    currentStock,
    minimumStock: 0,
    reorderPoint: 0,
    maximumStock: null,
    costPerUnit: 20,
    perishable: false,
    active: true,
    ...extra,
  } as any
}

function montar(mode: 'edit' | 'create', currentStock = 0, extra: Record<string, unknown> = {}) {
  m.getById.mockResolvedValue({ data: insumo(currentStock, extra) })
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <RawMaterialDialog
        open
        onOpenChange={() => undefined}
        mode={mode}
        rawMaterial={mode === 'edit' ? insumo(currentStock, extra) : undefined}
      />
    </QueryClientProvider>,
  )
}

const selectorDeUnidad = () => document.querySelector('[data-tour="ingredient-dialog-unit"] button[role="combobox"]') as HTMLButtonElement

beforeEach(() => {
  vi.clearAllMocks()
})

describe('Insumo · la unidad se elige al crear (D40)', () => {
  it('al editar, la unidad sale apagada y dice qué hacer, aunque el insumo no tenga existencia ni historial', async () => {
    montar('edit', 0)
    await waitFor(() => expect(m.getById).toHaveBeenCalled())
    expect(selectorDeUnidad().disabled).toBe(true)
    expect(screen.getByText('rawMaterials.fieldHelp.unitLocked')).toBeTruthy()
  })

  it('una unidad válida que la lista no ofrece (hora) se ve en el campo apagado, no «Seleccionar unidad»', async () => {
    montar('edit', 0, { unit: 'HOUR' })
    await waitFor(() => expect(m.getById).toHaveBeenCalled())
    expect(selectorDeUnidad().disabled).toBe(true)
    expect(selectorDeUnidad().textContent).toContain('units.HOUR')
  })

  it('al crear, la unidad se puede elegir y avisa que después ya no se puede cambiar', () => {
    montar('create')
    expect(selectorDeUnidad().disabled).toBe(false)
    expect(screen.getByText('rawMaterials.fieldHelp.unitChooseCarefully')).toBeTruthy()
    expect(screen.queryByText('rawMaterials.fieldHelp.unitLocked')).toBeNull()
  })

  it('con existencia negativa, guardar otro campo no manda la existencia y la unidad viaja igual', async () => {
    m.update.mockResolvedValue({ data: { data: insumo(-1) } })
    montar('edit', -1)
    await waitFor(() => expect(m.getById).toHaveBeenCalled())

    fireEvent.click(screen.getByText('save'))

    await waitFor(() => expect(m.update).toHaveBeenCalledTimes(1))
    const cuerpo = m.update.mock.calls[0][2]
    expect(cuerpo).not.toHaveProperty('currentStock')
    expect(cuerpo.unit).toBe('KILOGRAM')
  })
})
