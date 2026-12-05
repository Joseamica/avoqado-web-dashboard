/**
 * hz:fadcb147:D40 · Editar un insumo en el DASHBOARD.
 * Cambiar la unidad no convierte nada (5 kg pasarían a ser 5 g), así que el SERVIDOR sólo la deja cambiar mientras el
 * insumo nunca ha movido inventario (409 UNIDAD_CON_MOVIMIENTOS) y lo dice en `puedeCambiarUnidad`.
 * 1) Con `puedeCambiarUnidad: false` (o, con un SERVIDOR viejo, existencia ≠ 0 o movimientos) la unidad sale apagada y dice qué hacer.
 * 2) Con `puedeCambiarUnidad: true` se puede elegir otra unidad.
 * 3) Si el servidor contesta el 409 (algo cambió mientras el editor estaba abierto), su mensaje sale junto a la unidad.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { RawMaterialDialog } from '../RawMaterialDialog'

const AVISO = 'rawMaterials.fieldHelp.unitLockedWithMovements'
const MENSAJE_SERVIDOR =
  'Este ingrediente ya tiene existencias o se usa en compras, conteos, traslados o extras, así que su unidad ya no se puede cambiar.'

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

function montar(currentStock: number, detalle: Record<string, unknown> = {}) {
  m.getById.mockResolvedValue({ data: insumo(currentStock, detalle) })
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <RawMaterialDialog open onOpenChange={() => undefined} mode="edit" rawMaterial={insumo(currentStock)} />
    </QueryClientProvider>,
  )
}

const selectorDeUnidad = () => document.getElementById('unit')!.querySelector('button[role="combobox"]') as HTMLButtonElement

beforeEach(() => {
  vi.clearAllMocks()
})

describe('Editar insumo · la unidad (D40)', () => {
  it('con puedeCambiarUnidad: false la unidad sale apagada y dice qué hacer, aunque la existencia sea 0', async () => {
    montar(0, { puedeCambiarUnidad: false })
    await waitFor(() => expect(selectorDeUnidad().disabled).toBe(true))
    expect(screen.getByText(AVISO)).toBeTruthy()
  })

  it('con puedeCambiarUnidad: true la unidad se puede cambiar y no sale el aviso', async () => {
    montar(0, { puedeCambiarUnidad: true, movements: [] })
    await waitFor(() => expect(m.getById).toHaveBeenCalled())
    expect(selectorDeUnidad().disabled).toBe(false)
    expect(screen.queryByText(AVISO)).toBeNull()
  })

  it.each([
    [5, {}],
    [-1, {}],
    [0, { movements: [{ id: 'mov-1' }] }],
  ])('SERVIDOR viejo sin el campo: existencia %s / %o se deduce como bloqueada', async (stock, detalle) => {
    montar(stock, detalle)
    await waitFor(() => expect(selectorDeUnidad().disabled).toBe(true))
    expect(screen.getByText(AVISO)).toBeTruthy()
  })

  it('el 409 del servidor sale junto a la unidad, no en un toast', async () => {
    m.update.mockRejectedValue({ response: { status: 409, data: { code: 'UNIDAD_CON_MOVIMIENTOS', message: MENSAJE_SERVIDOR } } })
    montar(0, { puedeCambiarUnidad: true, movements: [] })
    await waitFor(() => expect(m.getById).toHaveBeenCalled())

    fireEvent.click(screen.getByText('save'))

    await waitFor(() => expect(screen.getByText(MENSAJE_SERVIDOR)).toBeTruthy())
    expect(m.toast).not.toHaveBeenCalled()
    // La unidad queda apagada y el siguiente «Guardar» SÍ manda la petición (Codex r1 #9: antes el formulario se trababa).
    expect(selectorDeUnidad().disabled).toBe(true)
    m.update.mockResolvedValueOnce({ data: { data: insumo(0) } })
    fireEvent.click(screen.getByText('save'))
    await waitFor(() => expect(m.update).toHaveBeenCalledTimes(2))
  })

  it('con existencia negativa, guardar otro campo no manda la existencia (Codex r1 #8: daba 400)', async () => {
    m.update.mockResolvedValue({ data: { data: insumo(-1) } })
    montar(-1, { puedeCambiarUnidad: false, movements: [{ id: 'mov-1' }] })
    await waitFor(() => expect(m.getById).toHaveBeenCalled())

    fireEvent.click(screen.getByText('save'))

    await waitFor(() => expect(m.update).toHaveBeenCalledTimes(1))
    const cuerpo = m.update.mock.calls[0][2]
    expect(cuerpo).not.toHaveProperty('currentStock')
    expect(cuerpo.unit).toBe('KILOGRAM')
  })
})
