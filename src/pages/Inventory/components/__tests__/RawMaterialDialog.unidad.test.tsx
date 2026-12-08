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

/**
 * hz:ca369b5a:D1 · El costo por unidad se guarda con 8 decimales en el SERVIDOR. La calculadora lo redondeaba a 2: un insumo en
 * gramos comprado a $5.49 el kilo quedaba en $0.01 el gramo (82 % más caro), y el campo a mano rechazaba $0.0055 (paso de 0.01).
 */
describe('Insumo · costo por unidad con sus decimales (D1)', () => {
  it('la calculadora guarda $5.49 por 1 kg como $0.00549 el gramo, no $0.01', async () => {
    m.update.mockResolvedValue({ data: { data: insumo(0, { unit: 'GRAM' }) } })
    montar('edit', 0, { unit: 'GRAM', costPerUnit: 0.005 })
    await waitFor(() => expect(m.getById).toHaveBeenCalled())

    fireEvent.change(screen.getByPlaceholderText('Ej: 203.57'), { target: { value: '5.49' } })
    fireEvent.change(screen.getByPlaceholderText('Ej: 908'), { target: { value: '1' } })
    fireEvent.click(screen.getByRole('button', { name: 'kg' }))
    fireEvent.click(screen.getByText('save'))

    await waitFor(() => expect(m.update).toHaveBeenCalledTimes(1))
    const cuerpo = m.update.mock.calls[0][2]
    expect(cuerpo.costPerUnit).toBe(0.00549)
    expect(cuerpo.avgCostPerUnit).toBe(0.00549)
  })

  // Codex D1 código r11 #5: antes de D1 la calculadora leía «1e2» como 100; la de 8 decimales lo rechazaba.
  it.each(['1e2', '1e+0002', '100e0'])(
    'la calculadora acepta notación científica como antes: $5.49 por %s g da $0.0549 el gramo',
    async cantidad => {
      m.update.mockResolvedValue({ data: { data: insumo(0, { unit: 'GRAM' }) } })
      montar('edit', 0, { unit: 'GRAM', costPerUnit: 0.02 })
      await waitFor(() => expect(m.getById).toHaveBeenCalled())

      fireEvent.change(screen.getByPlaceholderText('Ej: 203.57'), { target: { value: '5.49' } })
      fireEvent.change(screen.getByPlaceholderText('Ej: 908'), { target: { value: cantidad } })
      fireEvent.click(screen.getByRole('button', { name: 'g' }))
      expect(screen.getAllByText('rawMaterials.costCalculator.applied').length).toBeGreaterThan(0)
      fireEvent.click(screen.getByText('save'))

      await waitFor(() => expect(m.update).toHaveBeenCalledTimes(1))
      expect(m.update.mock.calls[0][2].costPerUnit).toBe(0.0549)
    },
  )

  // Codex D1 código r2 #5: $600.40 ÷ 128,000 g = 0.004690625 justo; en punto flotante sale 0.0046906249… y redondeaba hacia abajo.
  it('la calculadora redondea el cociente exacto: $600.40 por 128 kg da $0.00469063 el gramo', async () => {
    m.update.mockResolvedValue({ data: { data: insumo(0, { unit: 'GRAM' }) } })
    montar('edit', 0, { unit: 'GRAM', costPerUnit: 0.005 })
    await waitFor(() => expect(m.getById).toHaveBeenCalled())

    fireEvent.change(screen.getByPlaceholderText('Ej: 203.57'), { target: { value: '600.40' } })
    fireEvent.change(screen.getByPlaceholderText('Ej: 908'), { target: { value: '128' } })
    fireEvent.click(screen.getByRole('button', { name: 'kg' }))
    fireEvent.click(screen.getByText('save'))

    await waitFor(() => expect(m.update).toHaveBeenCalledTimes(1))
    expect(m.update.mock.calls[0][2].costPerUnit).toBe(0.00469063)
  })

  it('una docena comprada por pieza: 3 piezas a $10 dan $40 la docena', async () => {
    m.update.mockResolvedValue({ data: { data: insumo(0, { unit: 'DOZEN' }) } })
    montar('edit', 0, { unit: 'DOZEN', costPerUnit: 1 })
    await waitFor(() => expect(m.getById).toHaveBeenCalled())

    fireEvent.change(screen.getByPlaceholderText('Ej: 203.57'), { target: { value: '10' } })
    fireEvent.change(screen.getByPlaceholderText('Ej: 908'), { target: { value: '3' } })
    fireEvent.click(screen.getByRole('button', { name: 'pzas' }))
    fireEvent.click(screen.getByText('save'))

    await waitFor(() => expect(m.update).toHaveBeenCalledTimes(1))
    expect(m.update.mock.calls[0][2].costPerUnit).toBe(40)
  })

  it('el costo escrito a mano acepta más de 2 decimales', async () => {
    montar('edit', 0, { unit: 'GRAM' })
    await waitFor(() => expect(m.getById).toHaveBeenCalled())
    const campo = document.getElementById('costPerUnit') as HTMLInputElement
    fireEvent.change(campo, { target: { value: '0.0055' } })
    expect(campo.validity.stepMismatch).toBe(false)
  })
})

/**
 * hz:ca369b5a:D1 · Codex código r3 #5 y #6. La calculadora sólo se aplica si da un costo que el SERVIDOR guarda (> $0 con 8 decimales
 * y < $1,000,000); si no, lo dice y no deja guardar el costo de antes. Y editar otro campo no manda el costo: el formulario trae el
 * que había al abrirlo, y una compra que entró mientras tanto (que sube el costo y el promedio) quedaba pisada.
 */
describe('Insumo · la calculadora sólo se aplica si cabe, y guardar no pisa el costo (D1 r3)', () => {
  async function conCalculadora(precio: string, cantidad: string, unidad: string, costo = 0.02) {
    m.update.mockResolvedValue({ data: { data: insumo(0, { unit: 'GRAM' }) } })
    montar('edit', 0, { unit: 'GRAM', costPerUnit: costo })
    await waitFor(() => expect(m.getById).toHaveBeenCalled())
    fireEvent.change(screen.getByPlaceholderText('Ej: 203.57'), { target: { value: precio } })
    fireEvent.change(screen.getByPlaceholderText('Ej: 908'), { target: { value: cantidad } })
    fireEvent.click(screen.getByRole('button', { name: unidad }))
  }

  it.each([
    ['un costo que saldría en $0', '0.00000001', '1000', 'kg', 'rawMaterials.costCalculator.muyChico'],
    ['un millón o más por unidad', '2000000', '1', 'g', 'rawMaterials.costCalculator.muyGrande'],
  ])('con %s no dice «Aplicado», explica por qué y no guarda el costo de antes', async (_caso, precio, cantidad, unidad, texto) => {
    await conCalculadora(precio, cantidad, unidad)
    expect(screen.queryByText('rawMaterials.costCalculator.applied')).toBeNull()
    expect(screen.getAllByText(texto).length).toBeGreaterThan(0)

    fireEvent.click(screen.getByText('save'))
    await new Promise(r => setTimeout(r, 50))
    expect(m.update).not.toHaveBeenCalled()
  })

  it('cambiar sólo la descripción no manda el costo ni el promedio', async () => {
    m.update.mockResolvedValue({ data: { data: insumo(0) } })
    montar('edit', 0)
    await waitFor(() => expect(m.getById).toHaveBeenCalled())
    fireEvent.change(document.getElementById('description') as HTMLTextAreaElement, { target: { value: 'Costal de 25 kg' } })
    fireEvent.click(screen.getByText('save'))

    await waitFor(() => expect(m.update).toHaveBeenCalledTimes(1))
    const cuerpo = m.update.mock.calls[0][2]
    expect(cuerpo.description).toBe('Costal de 25 kg')
    expect(cuerpo).not.toHaveProperty('costPerUnit')
    expect(cuerpo).not.toHaveProperty('avgCostPerUnit')
  })

  it('cambiar el costo a mano sí lo manda, con el promedio', async () => {
    m.update.mockResolvedValue({ data: { data: insumo(0) } })
    montar('edit', 0)
    await waitFor(() => expect(m.getById).toHaveBeenCalled())
    fireEvent.change(document.getElementById('costPerUnit') as HTMLInputElement, { target: { value: '22.5' } })
    fireEvent.click(screen.getByText('save'))

    await waitFor(() => expect(m.update).toHaveBeenCalledTimes(1))
    const cuerpo = m.update.mock.calls[0][2]
    expect(cuerpo.costPerUnit).toBe(22.5)
    expect(cuerpo.avgCostPerUnit).toBe(22.5)
  })

  // Codex D1 código r13 #3: una compra recibida con el editor abierto subió el costo; el dueño calcula el MISMO costo con que abrió,
  // ve «Aplicado ✓» y guarda: ese costo viaja, aunque sea igual al de cuando abrió.
  it('el costo que aplica la calculadora viaja aunque sea igual al de cuando se abrió', async () => {
    await conCalculadora('5.49', '100', 'g', 0.0549)
    fireEvent.click(screen.getByText('save'))
    await waitFor(() => expect(m.update).toHaveBeenCalledTimes(1))
    expect(m.update.mock.calls[0][2].costPerUnit).toBe(0.0549)
  })

  // Codex D1 código r13 #5: «0e401» es un cero que el campo numérico acepta; como antes, la calculadora no se usa y guardar no se traba.
  it('una cantidad que es cero escrita en notación científica deja la calculadora sin usar y no traba «Guardar»', async () => {
    await conCalculadora('5.49', '0e401', 'g')
    expect(screen.queryByText('rawMaterials.costCalculator.applied')).toBeNull()
    fireEvent.click(screen.getByText('save'))
    await waitFor(() => expect(m.update).toHaveBeenCalledTimes(1))
    expect(m.update.mock.calls[0][2]).not.toHaveProperty('costPerUnit')
  })
})
