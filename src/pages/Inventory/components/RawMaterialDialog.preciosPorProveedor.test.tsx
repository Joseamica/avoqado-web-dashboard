/**
 * hz:b3f543f2:D2 · El DUEÑO ve y cambia el precio de compra de CADA proveedor en el editor del insumo, y si un precio no se guarda lo ve.
 * «Harina» (costo $20/kg) con A a $20 y B a $25.50. Cambiar B manda la tarifa que se vio (`replacesPricingId`); el SERVIDOR decide si
 * sigue vigente (supplier.tarifaCambiarPrecio.test.ts). Un agregado (C) nace con lo que se tecleó, o con el costo.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { RawMaterialDialog } from './RawMaterialDialog'

const m = vi.hoisted(() => ({
  getById: vi.fn(),
  update: vi.fn(),
  addPricing: vi.fn(),
  toast: vi.fn(),
  can: vi.fn((_p: string) => true),
  venue: { venueId: 'v1', venueSlug: 'mi-negocio', fullBasePath: '/venues/mi-negocio', venue: { id: 'v1', name: 'Mi negocio' } },
}))
vi.mock('@/services/inventory.service', () => ({
  rawMaterialsApi: { getById: m.getById, update: m.update, create: vi.fn(), generateSku: vi.fn() },
}))
vi.mock('@/services/supplier.service', () => ({
  supplierService: { getSuppliers: vi.fn(async () => ({ data: [] })), addPricing: m.addPricing },
}))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => m.venue }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: m.can }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: m.toast }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'es' } }), Trans: () => null }))
vi.mock('./RawMaterialPresentationsSection', () => ({ RawMaterialPresentationsSection: () => null }))
vi.mock('@/components/multi-select-combobox', () => ({
  MultiSelectCombobox: ({ selected, onChange, disabled }: any) => (
    <>
      <button type="button" disabled={disabled} onClick={() => onChange([...selected, { value: 'C', label: 'Proveedor C' }])}>
        elegir C
      </button>
      <button type="button" onClick={() => onChange(selected.filter((s: any) => s.value !== 'B'))}>
        quitar B
      </button>
      <button type="button" onClick={() => onChange([...selected, { value: 'B', label: 'Proveedor B' }])}>
        elegir B
      </button>
    </>
  ),
}))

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
const tarifa = (id: string, proveedor: string, precio: string, extra: Record<string, unknown> = {}) => ({
  id,
  supplierId: proveedor,
  pricePerUnit: precio,
  unit: 'KILOGRAM',
  active: true,
  supplier: { id: proveedor, name: `Proveedor ${proveedor}` },
  ...extra,
})
const tarifas = [tarifa('tA', 'A', '20'), tarifa('tB', 'B', '25.5')]
const precio = (p: string) => document.getElementById(`supplier-price-${p}`) as HTMLInputElement

async function abrir(ligadas = tarifas) {
  m.getById.mockResolvedValue({ data: { ...harina, supplierPricing: ligadas } })
  m.update.mockResolvedValue({ data: { data: harina } })
  m.addPricing.mockResolvedValue({})
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <RawMaterialDialog open onOpenChange={() => undefined} mode="edit" rawMaterial={harina} />
    </QueryClientProvider>,
  )
  await waitFor(() => expect(precio('B')).toBeTruthy())
  return qc
}
const guardar = () => fireEvent.click(screen.getByText('save'))

beforeEach(() => {
  vi.clearAllMocks()
  m.can.mockImplementation(() => true)
})

describe('Insumo · precio propio de cada proveedor (D2)', () => {
  it('enseña el precio de cada proveedor ligado: A $20 y B $25.50', async () => {
    await abrir()
    expect(precio('A').value).toBe('20')
    expect(precio('B').value).toBe('25.5')
  })

  it('🔴 cambiar B a $28 guarda sólo B, con la tarifa que se vio; A no se toca', async () => {
    await abrir()
    fireEvent.change(precio('B'), { target: { value: '28' } })
    guardar()
    await waitFor(() => expect(m.addPricing).toHaveBeenCalledTimes(1))
    expect(m.addPricing.mock.calls[0][1]).toBe('B')
    const dto = m.addPricing.mock.calls[0][2]
    expect(dto).toMatchObject({ rawMaterialId: 'rm1', pricePerUnit: 28, unit: 'KILOGRAM', replacesPricingId: 'tB' })
    expect(dto.onlyIfMissing).toBeUndefined()
  })

  it('teclear el mismo precio que ya tenía no manda nada', async () => {
    await abrir()
    fireEvent.change(precio('B'), { target: { value: '25.50' } })
    guardar()
    await waitFor(() => expect(m.update).toHaveBeenCalledTimes(1))
    await new Promise(r => setTimeout(r, 20))
    expect(m.addPricing).not.toHaveBeenCalled()
  })

  it('🔴 Codex r1 #2: un proveedor agregado (C) nace con el precio que tecleó el DUEÑO, «si no tenía ninguno» (null)', async () => {
    await abrir()
    fireEvent.click(screen.getByText('elegir C'))
    await waitFor(() => expect(precio('C')).toBeTruthy())
    fireEvent.change(precio('C'), { target: { value: '18' } })
    guardar()
    await waitFor(() => expect(m.addPricing).toHaveBeenCalledTimes(1))
    expect(m.addPricing.mock.calls[0][1]).toBe('C')
    expect(m.addPricing.mock.calls[0][2]).toMatchObject({ pricePerUnit: 18, replacesPricingId: null })
    expect(m.addPricing.mock.calls[0][2].onlyIfMissing).toBeUndefined()
  })

  it('🔴 founder «B»: agregado sin tarifa trae ESCRITO el costo del insumo y se guarda eso, «no tenía ninguno»', async () => {
    await abrir()
    fireEvent.click(screen.getByText('elegir C'))
    await waitFor(() => expect(precio('C').value).toBe('20'))
    guardar()
    await waitFor(() => expect(m.addPricing).toHaveBeenCalledTimes(1))
    expect(m.addPricing.mock.calls[0][2]).toMatchObject({ pricePerUnit: 20, replacesPricingId: null })
    expect(m.addPricing.mock.calls[0][2].onlyIfMissing).toBeUndefined()
  })

  it('🔴 un precio de $0 frena el guardado ahí mismo: ni el insumo ni el precio se mandan', async () => {
    await abrir()
    fireEvent.change(precio('B'), { target: { value: '0' } })
    expect(screen.getByText('rawMaterials.validation.supplierPricePositive')).toBeTruthy()
    guardar()
    await new Promise(r => setTimeout(r, 30))
    expect(m.update).not.toHaveBeenCalled()
    expect(m.addPricing).not.toHaveBeenCalled()
  })

  it('🔴 si el precio no se guarda (otro lo cambió: 409), el DUEÑO lo ve con el nombre del proveedor y el motivo', async () => {
    await abrir()
    m.addPricing.mockRejectedValue({
      response: { status: 409, data: { message: 'El precio de este proveedor cambió mientras editabas: ahora es $26.00.' } },
    })
    fireEvent.change(precio('B'), { target: { value: '28' } })
    guardar()
    await waitFor(() => expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive' })))
    const aviso = m.toast.mock.calls.find(c => c[0].variant === 'destructive')![0]
    expect(aviso.title).toBe('rawMaterials.messages.supplierPriceNotSaved')
    expect(aviso.description).toContain('ahora es $26.00')
  })

  it('agregar un proveedor que el SERVIDOR rechaza (un 500) ya no se calla (D3 caso 8)', async () => {
    await abrir()
    m.addPricing.mockRejectedValue(new Error('500'))
    fireEvent.click(screen.getByText('elegir C'))
    guardar()
    await waitFor(() => expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive' })))
  })

  it('🔴 si la ficha se recarga mientras el DUEÑO teclea, se manda la tarifa que él vio, no la nueva (así otro cambio no se pisa)', async () => {
    const qc = await abrir()
    fireEvent.change(precio('B'), { target: { value: '28' } })
    m.getById.mockResolvedValue({ data: { ...harina, supplierPricing: [tarifas[0], tarifa('tB2', 'B', '26')] } })
    await act(() => qc.invalidateQueries({ queryKey: ['rawMaterial'] }))
    await waitFor(() => expect(m.getById).toHaveBeenCalledTimes(2))
    expect(precio('B').value).toBe('28') // lo tecleado no se borra
    guardar()
    await waitFor(() => expect(m.addPricing).toHaveBeenCalledTimes(1))
    expect(m.addPricing.mock.calls[0][2]).toMatchObject({ pricePerUnit: 28, replacesPricingId: 'tB' })
  })

  it('🔴 Codex r1 #3: B está en litros a $25.50; escribir $25.50 por kg SÍ lo corrige (misma cifra, otra unidad)', async () => {
    await abrir([tarifas[0], tarifa('tB', 'B', '25.5', { unit: 'LITER' })])
    fireEvent.change(precio('B'), { target: { value: '25.50' } })
    guardar()
    await waitFor(() => expect(m.addPricing).toHaveBeenCalledTimes(1))
    expect(m.addPricing.mock.calls[0][2]).toMatchObject({ pricePerUnit: 25.5, unit: 'KILOGRAM', replacesPricingId: 'tB' })
  })

  it('🔴 Codex r1 #4: si B vence mientras el DUEÑO teclea su precio, el renglón no se esfuma: se manda y el SERVIDOR avisa', async () => {
    const qc = await abrir()
    fireEvent.change(precio('B'), { target: { value: '28' } })
    m.getById.mockResolvedValue({ data: { ...harina, supplierPricing: [tarifas[0]] } })
    await act(() => qc.invalidateQueries({ queryKey: ['rawMaterial'] }))
    await waitFor(() => expect(m.getById).toHaveBeenCalledTimes(2))
    await act(() => new Promise(r => setTimeout(r, 50))) // que la recarga llegue a la pantalla
    expect(precio('B')?.value).toBe('28')
    guardar()
    await waitFor(() => expect(m.addPricing).toHaveBeenCalledTimes(1))
    expect(m.addPricing.mock.calls[0][2]).toMatchObject({ pricePerUnit: 28, replacesPricingId: 'tB' })
  })

  it('🔴 Codex r1 #6: sin respuesta del SERVIDOR no se afirma que no se guardó: «no supimos», y que lo revise', async () => {
    await abrir()
    m.addPricing.mockRejectedValue(Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK' }))
    fireEvent.change(precio('B'), { target: { value: '28' } })
    guardar()
    await waitFor(() => expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive' })))
    const aviso = m.toast.mock.calls.find(c => c[0].variant === 'destructive')![0]
    expect(aviso.title).toBe('rawMaterials.messages.supplierPriceUnknown')
    expect(aviso.description).toBe('rawMaterials.messages.supplierPriceUnknownHint')
  })

  it('🔴 Codex r1 #12: sin permiso para crear en inventario, el precio se ve pero no se edita, y lo dice', async () => {
    m.can.mockImplementation((p: string) => p !== 'inventory:create')
    await abrir()
    expect(precio('B').disabled).toBe(true)
    expect(screen.getByText('rawMaterials.fields.supplierPriceNoPermission')).toBeTruthy()
  })

  it('🔴 Codex r2 #2: quitar a B con $28 escrito y que la ficha se recargue no lo revive con esos $28', async () => {
    const qc = await abrir()
    fireEvent.change(precio('B'), { target: { value: '28' } })
    fireEvent.click(screen.getByText('quitar B'))
    m.getById.mockResolvedValue({ data: { ...harina, supplierPricing: [tarifas[0], tarifa('tB2', 'B', '26')] } })
    await act(() => qc.invalidateQueries({ queryKey: ['rawMaterial'] }))
    await waitFor(() => expect(m.getById).toHaveBeenCalledTimes(2))
    await act(() => new Promise(r => setTimeout(r, 50)))
    expect(precio('B')?.value).toBe('26') // vuelve ligado, con su precio, no con lo que se quitó
    guardar()
    await waitFor(() => expect(m.update).toHaveBeenCalledTimes(1))
    await new Promise(r => setTimeout(r, 20))
    expect(m.addPricing).not.toHaveBeenCalled()
  })

  it('🔴 Codex r2 #3 y r10 #1: vio $25.50 y escribió $28; otro guardó $28: se manda con la tarifa que vio (el SERVIDOR acepta si ya es igual, 409 si cambió otra vez)', async () => {
    const qc = await abrir()
    fireEvent.change(precio('B'), { target: { value: '28' } })
    m.getById.mockResolvedValue({ data: { ...harina, supplierPricing: [tarifas[0], tarifa('tB2', 'B', '28')] } })
    await act(() => qc.invalidateQueries({ queryKey: ['rawMaterial'] }))
    await waitFor(() => expect(m.getById).toHaveBeenCalledTimes(2))
    await act(() => new Promise(r => setTimeout(r, 50)))
    guardar()
    await waitFor(() => expect(m.addPricing).toHaveBeenCalledTimes(1))
    expect(m.addPricing.mock.calls[0][2]).toMatchObject({ pricePerUnit: 28, replacesPricingId: 'tB' })
  })

  it('🔴 Codex r9 #1: vio $25.50 y escribió $28; otro guardó $30; vuelve a escribir $25.50: se manda con la tarifa que vio (409)', async () => {
    const qc = await abrir()
    fireEvent.change(precio('B'), { target: { value: '28' } })
    m.getById.mockResolvedValue({ data: { ...harina, supplierPricing: [tarifas[0], tarifa('tB2', 'B', '30')] } })
    await act(() => qc.invalidateQueries({ queryKey: ['rawMaterial'] }))
    await waitFor(() => expect(m.getById).toHaveBeenCalledTimes(2))
    await act(() => new Promise(r => setTimeout(r, 50)))
    fireEvent.change(precio('B'), { target: { value: '25.5' } })
    guardar()
    await waitFor(() => expect(m.addPricing).toHaveBeenCalledTimes(1))
    expect(m.addPricing.mock.calls[0][2]).toMatchObject({ pricePerUnit: 25.5, replacesPricingId: 'tB' })
  })

  describe('Codex r9 #2 – r12: le quitan el permiso con la ficha abierta (decide el SERVIDOR)', () => {
    // Se lo quitan y el siguiente cambio en la ficha la vuelve a pintar con el permiso nuevo.
    const quitarPermiso = () => m.can.mockImplementation((p: string) => p !== 'inventory:create')

    it('lo escrito ($28) se manda igual: si el SERVIDOR lo rechaza, el aviso lo dice', async () => {
      await abrir()
      fireEvent.change(precio('B'), { target: { value: '27' } })
      quitarPermiso()
      fireEvent.change(precio('B'), { target: { value: '28' } })
      expect(precio('B').disabled).toBe(false) // la ficha no cambia de forma a media edición
      guardar()
      await waitFor(() => expect(m.addPricing).toHaveBeenCalledTimes(1))
      expect(m.addPricing.mock.calls[0][2]).toMatchObject({ pricePerUnit: 28, replacesPricingId: 'tB' })
    })

    it('🔴 Codex r13: se lo quitan ANTES de que escriba: los precios se apagan y no se manda nada', async () => {
      const qc = await abrir()
      quitarPermiso()
      await act(() => qc.invalidateQueries({ queryKey: ['rawMaterial'] })) // cualquier repintado con el permiso nuevo
      await waitFor(() => expect(precio('B').disabled).toBe(true))
      guardar()
      await waitFor(() => expect(m.update).toHaveBeenCalledTimes(1))
      await new Promise(r => setTimeout(r, 20))
      expect(m.addPricing).not.toHaveBeenCalled()
    })

    it('🔴 Codex r14: quitó y volvió a elegir a B (con tarifa) y luego llega «no puede»: los precios se apagan', async () => {
      const qc = await abrir()
      fireEvent.click(screen.getByText('quitar B'))
      fireEvent.click(screen.getByText('elegir B'))
      quitarPermiso()
      await act(() => qc.invalidateQueries({ queryKey: ['rawMaterial'] }))
      await waitFor(() => expect(precio('B').disabled).toBe(true))
    })

    it('🔴 Codex r15: sin permiso y la tarifa de B vence con la ficha abierta: el insumo se guarda igual', async () => {
      const qc = await abrir()
      fireEvent.click(screen.getByText('quitar B'))
      fireEvent.click(screen.getByText('elegir B'))
      quitarPermiso()
      await act(() => qc.invalidateQueries({ queryKey: ['rawMaterial'] }))
      await waitFor(() => expect(precio('B').disabled).toBe(true))
      m.getById.mockResolvedValue({ data: { ...harina, supplierPricing: [tarifas[0]] } }) // la de B venció
      await act(() => qc.invalidateQueries({ queryKey: ['rawMaterial'] }))
      await waitFor(() => expect(precio('B').value).toBe(''))
      guardar()
      await waitFor(() => expect(m.update).toHaveBeenCalledTimes(1))
      await new Promise(r => setTimeout(r, 20))
      expect(m.addPricing).not.toHaveBeenCalled()
    })

    it('un $0 escrito sigue en rojo y se puede corregir (no queda atorado)', async () => {
      await abrir()
      fireEvent.change(precio('B'), { target: { value: '1' } })
      quitarPermiso()
      fireEvent.change(precio('B'), { target: { value: '0' } })
      guardar()
      await waitFor(() => expect(screen.getByText('rawMaterials.validation.supplierPricePositive')).toBeTruthy())
      expect(m.update).not.toHaveBeenCalled()
      fireEvent.change(precio('B'), { target: { value: '' } })
      guardar()
      await waitFor(() => expect(m.update).toHaveBeenCalledTimes(1))
      await new Promise(r => setTimeout(r, 20))
      expect(m.addPricing).not.toHaveBeenCalled()
    })

    it('un agregado vacío pide su precio y el selector sigue prendido para quitarlo', async () => {
      await abrir()
      fireEvent.click(screen.getByText('elegir C'))
      await waitFor(() => expect(precio('C').value).toBe('20'))
      fireEvent.change(precio('C'), { target: { value: '' } })
      m.can.mockImplementation((p: string) => p !== 'inventory:create')
      fireEvent.change(precio('B'), { target: { value: '' } })
      guardar()
      await waitFor(() => expect(screen.getByText('rawMaterials.validation.supplierPriceRequired')).toBeTruthy())
      expect(precio('C').disabled).toBe(false)
    })
  })

  it('🔴 Codex r9 #3: reabre y la lectura nueva falla: con la copia de la apertura anterior el agregado no trae el costo', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
    m.getById.mockResolvedValueOnce({ data: harina })
    m.update.mockResolvedValue({ data: { data: harina } })
    const ui = (open: boolean) => (
      <QueryClientProvider client={qc}>
        <RawMaterialDialog open={open} onOpenChange={() => undefined} mode="edit" rawMaterial={harina} />
      </QueryClientProvider>
    )
    const { rerender } = render(ui(true))
    await waitFor(() => expect(m.getById).toHaveBeenCalledTimes(1))
    await act(() => new Promise(r => setTimeout(r, 30)))
    rerender(ui(false))
    m.getById.mockRejectedValue(new Error('red'))
    await act(() => new Promise(r => setTimeout(r, 5)))
    rerender(ui(true))
    await waitFor(() => expect(m.getById).toHaveBeenCalledTimes(2))
    await act(() => new Promise(r => setTimeout(r, 30)))
    fireEvent.click(screen.getByText('elegir C'))
    await waitFor(() => expect(precio('C')).toBeTruthy())
    expect(precio('C').value).toBe('')
  })

  it('🔴 Codex r2 #4: B en litros; quitarlo y volverlo a elegir con $28 corrige la tarifa que vio (no «sin precio»)', async () => {
    await abrir([tarifas[0], tarifa('tB', 'B', '25.5', { unit: 'LITER' })])
    fireEvent.click(screen.getByText('quitar B'))
    fireEvent.click(screen.getByText('elegir B'))
    await waitFor(() => expect(precio('B')).toBeTruthy())
    fireEvent.change(precio('B'), { target: { value: '28' } })
    guardar()
    await waitFor(() => expect(m.addPricing).toHaveBeenCalled())
    await new Promise(r => setTimeout(r, 20))
    expect(m.addPricing).toHaveBeenCalledTimes(1)
    expect(m.addPricing.mock.calls[0][2]).toMatchObject({ pricePerUnit: 28, unit: 'KILOGRAM', replacesPricingId: 'tB' })
    expect(m.addPricing.mock.calls[0][2].onlyIfMissing).toBeUndefined()
  })

  it('🔴 Codex r2 #5: un 504 del intermediario tampoco dice que no se guardó: «no supimos»', async () => {
    await abrir()
    m.addPricing.mockRejectedValue({ response: { status: 504, data: {} } })
    fireEvent.change(precio('B'), { target: { value: '28' } })
    guardar()
    await waitFor(() => expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive' })))
    const aviso = m.toast.mock.calls.find(c => c[0].variant === 'destructive')![0]
    expect(aviso.title).toBe('rawMaterials.messages.supplierPriceUnknown')
  })

  // Founder «A» (12-dic): volver a elegir a un proveedor no cambia su precio; sólo cambia lo que el DUEÑO escribe.
  const volverAElegirB = async () => {
    fireEvent.click(screen.getByText('quitar B'))
    fireEvent.click(screen.getByText('elegir B'))
    await waitFor(() => expect(precio('B')).toBeTruthy())
  }
  // Codex r6 #1 y #2: con su precio en pantalla no viaja nada (ni el costo): el costo sólo va cuando el renglón dice «Costo del insumo».
  const nadaSeManda = async () => {
    guardar()
    await waitFor(() => expect(m.update).toHaveBeenCalledTimes(1))
    await new Promise(r => setTimeout(r, 20))
    expect(m.addPricing).not.toHaveBeenCalled()
  }

  it('🔴 A: B en litros, lo vuelve a elegir sin escribir: enseña sus $25.50 por L con el aviso, y no se manda nada', async () => {
    await abrir([tarifas[0], tarifa('tB', 'B', '25.5', { unit: 'LITER' })])
    await volverAElegirB()
    expect(precio('B').value).toBe('25.5')
    expect(screen.getByText('rawMaterials.fields.supplierPriceOtherUnit')).toBeTruthy()
    await nadaSeManda()
  })

  it('🔴 A (era Codex r3 #1): lo vuelve a elegir, escribe $28 y lo borra: de fondo su precio en litros, el aviso, y nada se manda', async () => {
    await abrir([tarifas[0], tarifa('tB', 'B', '25.5', { unit: 'LITER' })])
    await volverAElegirB()
    fireEvent.change(precio('B'), { target: { value: '28' } })
    fireEvent.change(precio('B'), { target: { value: '' } })
    expect(precio('B').placeholder).toBe('25.5')
    expect(screen.getByText('rawMaterials.fields.supplierPriceOtherUnit')).toBeTruthy()
    await nadaSeManda()
  })

  it('🔴 A · Codex r4 #1: lo vuelve a elegir, escribe $28 y regresa a $25.50: no cambia nada y no se manda nada', async () => {
    await abrir()
    await volverAElegirB()
    fireEvent.change(precio('B'), { target: { value: '28' } })
    fireEvent.change(precio('B'), { target: { value: '25.5' } })
    await nadaSeManda()
  })

  it('🔴 A · Codex r4 #3: B sólo tiene una tarifa programada de $31; vuelto a elegir la enseña y no se manda el costo', async () => {
    await abrir([tarifas[0], tarifa('tB', 'B', '31', { effectiveFrom: '2099-01-01T00:00:00.000Z' })])
    await volverAElegirB()
    expect(precio('B').value).toBe('31')
    await nadaSeManda()
  })

  it('🔴 A · Codex r4 #4: un gerente sin permiso que lo vuelve a elegir sigue viendo sus $25.50 por L', async () => {
    m.can.mockImplementation((p: string) => p !== 'inventory:create')
    await abrir([tarifas[0], tarifa('tB', 'B', '25.5', { unit: 'LITER' })])
    await volverAElegirB()
    expect(precio('B').value).toBe('25.5')
    expect(precio('B').disabled).toBe(true)
    await nadaSeManda() // r6 #2: ni un envío que su puesto no puede hacer (y que daría «no se guardó»)
  })

  it('B guardado en $0: vuelto a elegir enseña $0 sin el error rojo (el rojo es sólo para lo tecleado)', async () => {
    await abrir([tarifas[0], tarifa('tB', 'B', '0')])
    expect(screen.queryByText('rawMaterials.validation.supplierPricePositive')).toBeNull()
    await volverAElegirB()
    expect(precio('B').value).toBe('0')
    expect(screen.queryByText('rawMaterials.validation.supplierPricePositive')).toBeNull()
  })

  it('un proveedor nuevo que se agrega (C, sin tarifa) sigue naciendo con el costo del insumo', async () => {
    await abrir()
    fireEvent.click(screen.getByText('elegir C'))
    await waitFor(() => expect(precio('C')).toBeTruthy())
    expect(precio('C').value).toBe('20')
    guardar()
    await waitFor(() => expect(m.addPricing).toHaveBeenCalledTimes(1))
    expect(m.addPricing.mock.calls[0][1]).toBe('C')
    expect(m.addPricing.mock.calls[0][2]).toMatchObject({ pricePerUnit: 20, replacesPricingId: null })
  })

  it('🔴 Codex r4 #5: si no se guardan dos precios (409), cada motivo dice de qué proveedor es', async () => {
    await abrir()
    m.addPricing.mockImplementation(async (_v: string, p: string) => {
      throw { response: { status: 409, data: { message: p === 'A' ? 'ahora es $21.00.' : 'ahora es $26.00.' } } }
    })
    fireEvent.change(precio('A'), { target: { value: '22' } })
    fireEvent.change(precio('B'), { target: { value: '28' } })
    guardar()
    await waitFor(() => expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive' })))
    const aviso = m.toast.mock.calls.find(c => c[0].variant === 'destructive')![0]
    expect(aviso.description).toContain('Proveedor A: ahora es $21.00.')
    expect(aviso.description).toContain('Proveedor B: ahora es $26.00.')
  })

  it('🔴 Codex r5 #1: mientras carga la ficha, el precio no se edita ni dice «Costo del insumo»', async () => {
    let llega: (v: unknown) => void = () => undefined
    m.getById.mockReturnValue(new Promise(r => (llega = r)))
    m.update.mockResolvedValue({ data: { data: harina } })
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
    render(
      <QueryClientProvider client={qc}>
        <RawMaterialDialog open onOpenChange={() => undefined} mode="edit" rawMaterial={harina} />
      </QueryClientProvider>,
    )
    fireEvent.click(screen.getByText('elegir B'))
    await waitFor(() => expect(precio('B')).toBeTruthy())
    expect(precio('B').disabled).toBe(true)
    expect(precio('B').placeholder).toBe('')
    await act(async () => llega({ data: { ...harina, supplierPricing: [tarifa('tB', 'B', '25.5', { unit: 'LITER' })] } }))
    await waitFor(() => expect(precio('B').disabled).toBe(false))
    expect(precio('B').value).toBe('25.5')
  })

  it('🔴 Codex r5 #3 (founder «B», r8 #1): escribe y borra; su tarifa vence y se recarga: el campo queda vacío y pide su precio', async () => {
    const qc = await abrir([tarifas[0], tarifa('tB', 'B', '25.5', { unit: 'LITER' })])
    await volverAElegirB()
    fireEvent.change(precio('B'), { target: { value: '28' } })
    fireEvent.change(precio('B'), { target: { value: '' } })
    m.getById.mockResolvedValue({ data: { ...harina, supplierPricing: [tarifas[0]] } })
    await act(() => qc.invalidateQueries({ queryKey: ['rawMaterial'] }))
    await waitFor(() => expect(precio('B').placeholder).toBe('rawMaterials.fields.supplierPricePlaceholder'))
    expect(precio('B').value).toBe('')
    guardar()
    await waitFor(() => expect(screen.getByText('rawMaterials.validation.supplierPriceRequired')).toBeTruthy())
    expect(m.update).not.toHaveBeenCalled()
    expect(m.addPricing).not.toHaveBeenCalled()
  })

  it('🔴 Codex r5 #4: escribió con C sin precio, llega el suyo, borra y escribe otro: se compara contra el que ahora ve', async () => {
    const qc = await abrir()
    fireEvent.click(screen.getByText('elegir C'))
    await waitFor(() => expect(precio('C')).toBeTruthy())
    fireEvent.change(precio('C'), { target: { value: '28' } })
    m.getById.mockResolvedValue({ data: { ...harina, supplierPricing: [...tarifas, tarifa('tC', 'C', '25.5', { unit: 'LITER' })] } })
    await act(() => qc.invalidateQueries({ queryKey: ['rawMaterial'] }))
    await waitFor(() => expect(m.getById).toHaveBeenCalledTimes(2))
    await act(() => new Promise(r => setTimeout(r, 50)))
    fireEvent.change(precio('C'), { target: { value: '' } })
    expect(precio('C').placeholder).toBe('25.5')
    fireEvent.change(precio('C'), { target: { value: '29' } })
    guardar()
    await waitFor(() => expect(m.addPricing).toHaveBeenCalledTimes(1))
    expect(m.addPricing.mock.calls[0][2]).toMatchObject({ pricePerUnit: 29, unit: 'KILOGRAM', replacesPricingId: 'tC' })
  })

  it('🔴 Codex r7 #1: B ya ligado escribe y borra, su tarifa vence y se recarga; escribe $29: se guarda como «no tenía ninguno»', async () => {
    const qc = await abrir([tarifas[0], tarifa('tB', 'B', '25.5', { unit: 'LITER' })])
    fireEvent.change(precio('B'), { target: { value: '28' } })
    fireEvent.change(precio('B'), { target: { value: '' } })
    m.getById.mockResolvedValue({ data: { ...harina, supplierPricing: [tarifas[0]] } })
    await act(() => qc.invalidateQueries({ queryKey: ['rawMaterial'] }))
    await waitFor(() => expect(m.getById).toHaveBeenCalledTimes(2))
    await act(() => new Promise(r => setTimeout(r, 50)))
    fireEvent.change(precio('B'), { target: { value: '29' } })
    guardar()
    await waitFor(() => expect(m.addPricing).toHaveBeenCalledTimes(1))
    expect(m.addPricing.mock.calls[0][1]).toBe('B')
    expect(m.addPricing.mock.calls[0][2]).toMatchObject({ pricePerUnit: 29, unit: 'KILOGRAM', replacesPricingId: null })
  })

  it('🔴 Codex r7 #2 y r8 #1: un GERENTE sin permiso no puede agregar proveedores (ligar es ponerle precio); guardar no manda precios', async () => {
    m.can.mockImplementation((p: string) => p !== 'inventory:create')
    await abrir()
    expect((screen.getByText('elegir C') as HTMLButtonElement).disabled).toBe(true)
    await nadaSeManda()
  })

  it('🔴 Codex r8 #1: borra el costo que trae escrito C: pide su precio ahí y no guarda nada; al escribirlo, guarda', async () => {
    await abrir()
    fireEvent.click(screen.getByText('elegir C'))
    await waitFor(() => expect(precio('C').value).toBe('20'))
    fireEvent.change(precio('C'), { target: { value: '' } })
    guardar()
    await waitFor(() => expect(screen.getByText('rawMaterials.validation.supplierPriceRequired')).toBeTruthy())
    expect(m.update).not.toHaveBeenCalled()
    fireEvent.change(precio('C'), { target: { value: '17' } })
    expect(screen.queryByText('rawMaterials.validation.supplierPriceRequired')).toBeNull()
    guardar()
    await waitFor(() => expect(m.addPricing).toHaveBeenCalledTimes(1))
    expect(m.addPricing.mock.calls[0][2]).toMatchObject({ pricePerUnit: 17, replacesPricingId: null })
  })

  it('🔴 Codex r8 #2: si la ficha no se pudo leer, el agregado no trae el costo (no se sabe si ya tiene precio)', async () => {
    m.getById.mockRejectedValue(new Error('red'))
    m.update.mockResolvedValue({ data: { data: harina } })
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
    render(
      <QueryClientProvider client={qc}>
        <RawMaterialDialog open onOpenChange={() => undefined} mode="edit" rawMaterial={harina} />
      </QueryClientProvider>,
    )
    await waitFor(() => expect(m.getById).toHaveBeenCalled())
    await act(() => new Promise(r => setTimeout(r, 30)))
    fireEvent.click(screen.getByText('elegir C'))
    await waitFor(() => expect(precio('C')).toBeTruthy())
    expect(precio('C').value).toBe('')
    expect(precio('C').disabled).toBe(false)
  })
})
