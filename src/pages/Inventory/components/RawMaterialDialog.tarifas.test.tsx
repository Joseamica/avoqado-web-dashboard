/**
 * hz:e0204fcf:D3 · Guardar un insumo no pisa el precio de compra de cada proveedor.
 * DUEÑO edita «Harina» (costo $20/kg) con dos proveedores: A a $20 y B a $25.50 (precio propio). Desde Codex r5 (founder: «A»), el
 * panel sólo liga a los que el DUEÑO agregó a mano en esta edición, con `onlyIfMissing`; quién ya tenía su tarifa lo decide el
 * SERVIDOR (supplier.tarifaSoloSiNoTiene.test.ts). Los que ya venían ligados sólo se enseñan.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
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
// El selector real (popover + cmdk) no aporta a estas pruebas: uno mínimo enseña lo elegido y deja elegir a C. Lo elegido lleva
// «elegido:» porque desde D2 cada proveedor también tiene su renglón de precio con su nombre.
vi.mock('@/components/multi-select-combobox', () => ({
  MultiSelectCombobox: ({ selected, onChange, disabled }: any) => (
    <div>
      {selected.map((s: any) => (
        <span key={s.value}>{`elegido: ${s.label}`}</span>
      ))}
      <button type="button" disabled={disabled} onClick={() => onChange([...selected, { value: 'C', label: 'Proveedor C' }])}>
        elegir C
      </button>
    </div>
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
const tarifas = [
  { supplierId: 'A', pricePerUnit: '20', unit: 'KILOGRAM', active: true, supplier: { id: 'A', name: 'Proveedor A' } },
  { supplierId: 'B', pricePerUnit: '25.5', unit: 'KILOGRAM', active: true, supplier: { id: 'B', name: 'Proveedor B' } },
]

async function abrir() {
  m.getById.mockResolvedValue({ data: { ...harina, supplierPricing: tarifas } })
  m.update.mockResolvedValue({ data: { data: harina } })
  m.addPricing.mockResolvedValue({})
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const ficha = (open = true) => (
    <QueryClientProvider client={qc}>
      <RawMaterialDialog open={open} onOpenChange={() => undefined} mode="edit" rawMaterial={harina} />
    </QueryClientProvider>
  )
  const vista = render(ficha())
  await waitFor(() => expect(screen.getByText('elegido: Proveedor B')).toBeTruthy())
  return { qc, rerender: (open: boolean) => vista.rerender(ficha(open)) }
}
const ligados = () => m.addPricing.mock.calls.map(c => c[1]).sort()
const recargar = (qc: QueryClient) => act(() => qc.invalidateQueries({ queryKey: ['rawMaterial'] }))

beforeEach(() => vi.clearAllMocks())

describe('Insumo · guardar no pisa la tarifa de cada proveedor (D3)', () => {
  it('cambiar sólo el punto de reorden no toca a A ni a B: ya estaban ligados y conservan su precio', async () => {
    await abrir()
    fireEvent.change(document.getElementById('reorderPoint') as HTMLInputElement, { target: { value: '5' } })
    fireEvent.click(screen.getByText('save'))
    await waitFor(() => expect(m.update).toHaveBeenCalledTimes(1))
    await new Promise(r => setTimeout(r, 20))
    expect(m.addPricing).not.toHaveBeenCalled()
  })

  it('cambiar el costo a $22 y elegir C liga sólo a C, con los $22 que trae escritos (founder «B»)', async () => {
    await abrir()
    fireEvent.change(document.getElementById('costPerUnit') as HTMLInputElement, { target: { value: '22' } })
    fireEvent.click(screen.getByText('elegir C'))
    fireEvent.click(screen.getByText('save'))
    await waitFor(() => expect(m.addPricing).toHaveBeenCalledTimes(1))
    expect(m.update.mock.calls[0][2].costPerUnit).toBe(22)
    expect(m.addPricing.mock.calls[0][1]).toBe('C')
    expect(m.addPricing.mock.calls[0][2]).toMatchObject({ rawMaterialId: 'rm1', pricePerUnit: 22, replacesPricingId: null })
    expect(m.addPricing.mock.calls[0][2].onlyIfMissing).toBeUndefined()
  })

  it('🔴 mientras se guarda, los proveedores no se pueden cambiar: lo que se ve es lo que se guarda (Codex r6)', async () => {
    await abrir()
    let contestar: (v: unknown) => void = () => undefined
    m.update.mockImplementation(() => new Promise(r => (contestar = r)))
    fireEvent.click(screen.getByText('elegir C'))
    fireEvent.click(screen.getByText('save'))
    await waitFor(() => expect(m.update).toHaveBeenCalledTimes(1))
    expect((screen.getByText('elegir C') as HTMLButtonElement).disabled).toBe(true)
    await act(async () => contestar({ data: { data: harina } }))
    await waitFor(() => expect(m.addPricing).toHaveBeenCalledTimes(1))
    expect(ligados()).toEqual(['C'])
  })

  it('A se venció mientras la ficha estaba abierta: guardar no le da una tarifa nueva (Codex r5 #2)', async () => {
    const { qc } = await abrir()
    m.getById.mockResolvedValue({ data: { ...harina, supplierPricing: [tarifas[1]] } })
    await recargar(qc)
    await waitFor(() => expect(m.getById).toHaveBeenCalledTimes(2))
    fireEvent.change(document.getElementById('reorderPoint') as HTMLInputElement, { target: { value: '5' } })
    fireEvent.click(screen.getByText('save'))
    await waitFor(() => expect(m.update).toHaveBeenCalledTimes(1))
    await new Promise(r => setTimeout(r, 20))
    expect(m.addPricing).not.toHaveBeenCalled()
  })

  it('guardar Harina con C, abrir Aceite y elegir D antes de que conteste: C va a Harina, D no se liga y Aceite sigue abierto (Codex r5 #1)', async () => {
    const aceite = { ...harina, id: 'rm2', name: 'Aceite', unit: 'LITER' }
    let contestar: (v: unknown) => void = () => undefined
    m.getById.mockImplementation(async (_v: string, id: string) => ({
      data: { ...(id === 'rm1' ? harina : aceite), supplierPricing: id === 'rm1' ? tarifas : [] },
    }))
    m.update.mockImplementation(() => new Promise(r => (contestar = r)))
    m.addPricing.mockResolvedValue({})
    const cerrar = vi.fn()
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
    const ficha = (rm: any) => (
      <QueryClientProvider client={qc}>
        <RawMaterialDialog open onOpenChange={cerrar} mode="edit" rawMaterial={rm} />
      </QueryClientProvider>
    )
    const { rerender } = render(ficha(harina))
    await waitFor(() => expect(screen.getByText('elegido: Proveedor B')).toBeTruthy())
    fireEvent.click(screen.getByText('elegir C'))
    fireEvent.click(screen.getByText('save'))
    await waitFor(() => expect(m.update).toHaveBeenCalledTimes(1))
    rerender(ficha(aceite))
    await waitFor(() => expect(screen.queryByText('elegido: Proveedor B')).toBeNull())
    fireEvent.click(screen.getByText('elegir C')) // en Aceite elige otro (el doble sólo sabe elegir C)
    await act(async () => contestar({ data: { data: harina } }))
    await waitFor(() => expect(m.addPricing).toHaveBeenCalledTimes(1))
    expect(m.addPricing.mock.calls[0][2].rawMaterialId).toBe('rm1')
    expect(cerrar).not.toHaveBeenCalled()
    expect(screen.getByText('elegido: Proveedor C')).toBeTruthy() // lo elegido en Aceite sigue ahí
  })

  it('Harina → Aceite: mientras llega la ficha de Aceite, guardar no liga a A ni B en Aceite (Codex r3 #2, r4 #2)', async () => {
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
    await waitFor(() => expect(screen.getByText('elegido: Proveedor B')).toBeTruthy())
    rerender(ficha(aceite))
    await waitFor(() => expect(screen.queryByText('elegido: Proveedor B')).toBeNull())
    fireEvent.click(screen.getByText('save'))
    await waitFor(() => expect(m.update).toHaveBeenCalledTimes(1))
    expect(m.update.mock.calls[0][1]).toBe('rm2')
    await new Promise(r => setTimeout(r, 20))
    expect(m.addPricing).not.toHaveBeenCalled()
  })

  it('el DUEÑO elige C y una recarga de la ficha llega antes de guardar: C se conserva (Codex r4 #1)', async () => {
    const { qc } = await abrir()
    fireEvent.click(screen.getByText('elegir C'))
    // la recarga trae la ficha con un cambio (otra pestaña editó el insumo): llega como datos nuevos
    m.getById.mockResolvedValue({ data: { ...harina, reorderPoint: 3, supplierPricing: tarifas } })
    await recargar(qc)
    await waitFor(() => expect(m.getById).toHaveBeenCalledTimes(2))
    await new Promise(r => setTimeout(r, 30))
    expect(screen.getByText('elegido: Proveedor C')).toBeTruthy()
    fireEvent.click(screen.getByText('save'))
    await waitFor(() => expect(m.addPricing).toHaveBeenCalledTimes(1))
    expect(ligados()).toEqual(['C'])
  })

  it('si la recarga falla, no se borra lo elegido (Codex r4 #3)', async () => {
    const { qc } = await abrir()
    fireEvent.click(screen.getByText('elegir C'))
    m.getById.mockRejectedValue(new Error('500'))
    await recargar(qc)
    await waitFor(() => expect(m.getById).toHaveBeenCalledTimes(2))
    await new Promise(r => setTimeout(r, 30))
    expect(screen.getByText('elegido: Proveedor C')).toBeTruthy()
    fireEvent.click(screen.getByText('save'))
    await waitFor(() => expect(m.addPricing).toHaveBeenCalledTimes(1))
    expect(ligados()).toEqual(['C'])
  })

  it('con la ficha aún cargando el DUEÑO elige C: guardar pide su precio; al llegar la ficha se suman A y B y C trae el costo (Codex r4 #4, r8 #1)', async () => {
    let soltar: (v: unknown) => void = () => undefined
    m.getById.mockImplementation(() => new Promise(r => (soltar = r)))
    m.update.mockResolvedValue({ data: { data: harina } })
    m.addPricing.mockResolvedValue({})
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={qc}>
        <RawMaterialDialog open onOpenChange={() => undefined} mode="edit" rawMaterial={harina} />
      </QueryClientProvider>,
    )
    fireEvent.click(screen.getByText('elegir C'))
    fireEvent.click(screen.getByText('save'))
    await waitFor(() => expect(screen.getByText('rawMaterials.validation.supplierPriceRequired')).toBeTruthy())
    expect(m.update).not.toHaveBeenCalled()
    await act(async () => soltar({ data: { ...harina, supplierPricing: tarifas } }))
    await waitFor(() => expect(screen.getByText('elegido: Proveedor B')).toBeTruthy())
    expect(screen.getByText('elegido: Proveedor C')).toBeTruthy()
    expect((document.getElementById('supplier-price-C') as HTMLInputElement).value).toBe('20')
    fireEvent.click(screen.getByText('save'))
    await waitFor(() => expect(m.addPricing).toHaveBeenCalledTimes(1))
    expect(ligados()).toEqual(['C'])
  })

  it('guardar Harina con C, cerrar y volver a abrir Harina antes de que conteste: la respuesta vieja no cierra la ficha nueva (r6 #1)', async () => {
    let contestar: (v: unknown) => void = () => undefined
    m.getById.mockResolvedValue({ data: { ...harina, supplierPricing: tarifas } })
    m.update.mockImplementation(() => new Promise(r => (contestar = r)))
    m.addPricing.mockResolvedValue({})
    const cerrar = vi.fn()
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
    const ficha = (open: boolean) => (
      <QueryClientProvider client={qc}>
        <RawMaterialDialog open={open} onOpenChange={cerrar} mode="edit" rawMaterial={harina} />
      </QueryClientProvider>
    )
    const { rerender } = render(ficha(true))
    await waitFor(() => expect(screen.getByText('elegido: Proveedor B')).toBeTruthy())
    fireEvent.click(screen.getByText('elegir C'))
    fireEvent.click(screen.getByText('save'))
    await waitFor(() => expect(m.update).toHaveBeenCalledTimes(1))
    rerender(ficha(false))
    rerender(ficha(true))
    await waitFor(() => expect(screen.getByText('elegido: Proveedor B')).toBeTruthy())
    await act(async () => contestar({ data: { data: harina } }))
    await waitFor(() => expect(m.addPricing).toHaveBeenCalledTimes(1))
    expect(m.addPricing.mock.calls[0][1]).toBe('C')
    expect(cerrar).not.toHaveBeenCalled()
  })

  it('la recarga quita de la pantalla a A si su tarifa venció, y conserva a C que eligió el DUEÑO (r6 #2)', async () => {
    const { qc } = await abrir()
    fireEvent.click(screen.getByText('elegir C'))
    m.getById.mockResolvedValue({ data: { ...harina, supplierPricing: [tarifas[1]] } })
    await recargar(qc)
    await waitFor(() => expect(screen.queryByText('elegido: Proveedor A')).toBeNull())
    expect(screen.getByText('elegido: Proveedor B')).toBeTruthy()
    expect(screen.getByText('elegido: Proveedor C')).toBeTruthy()
  })

  it('cerrar y volver a abrir el mismo insumo enseña sus proveedores (caché)', async () => {
    const { rerender } = await abrir()
    rerender(false)
    rerender(true)
    await waitFor(() => expect(screen.getByText('elegido: Proveedor B')).toBeTruthy())
    expect(screen.getByText('elegido: Proveedor A')).toBeTruthy()
  })
})
