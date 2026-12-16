/**
 * hz:b269897f:D8 · «IVA de compra» en la ficha del insumo (DASHBOARD).
 * 1) Alta: sale «16 %» elegido, con la ayuda exacta, y lo que se elige viaja.
 * 2) Edición: enseña el IVA guardado, y viaja SÓLO si se tocó (otro dueño pudo cambiarlo con la ficha abierta).
 * 3) Al guardar se invalida también el catálogo del asistente de órdenes de compra (['raw-materials', venueId, ...]).
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import inventarioEs from '@/locales/es/inventory.json'
import { RawMaterialDialog } from './RawMaterialDialog'

const m = vi.hoisted(() => ({
  getById: vi.fn(),
  update: vi.fn(),
  create: vi.fn(),
  toast: vi.fn(),
  // Los textos del insumo salen del es real (así la prueba también cuida los textos del spec); lo demás, la clave.
  t: vi.fn(),
  venue: { venueId: 'v1', venueSlug: 'mi-negocio', fullBasePath: '/venues/mi-negocio', venue: { id: 'v1', name: 'Mi negocio' } },
}))
vi.mock('@/services/inventory.service', () => ({
  rawMaterialsApi: { getById: m.getById, update: m.update, create: m.create, generateSku: vi.fn() },
}))
vi.mock('@/services/supplier.service', () => ({
  supplierService: { getSuppliers: vi.fn(async () => ({ data: [] })), createSupplierPricing: vi.fn() },
}))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => m.venue }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: m.toast }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: m.t, i18n: { language: 'es' } }), Trans: () => null }))
vi.mock('./RawMaterialPresentationsSection', () => ({ RawMaterialPresentationsSection: () => null }))

const AYUDA = 'Lo usa la orden de compra para estimar el IVA. El real es el de la factura.'

const textoEs = (clave: string): string | undefined =>
  clave.split('.').reduce<any>((nodo, parte) => (nodo && typeof nodo === 'object' ? nodo[parte] : undefined), inventarioEs)

const harina = (extra: Record<string, unknown> = {}) =>
  ({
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
    ...extra,
  }) as any

function montar(mode: 'edit' | 'create', extra: Record<string, unknown> = {}, detalle: Record<string, unknown> = extra) {
  m.getById.mockResolvedValue({ data: harina(detalle) })
  m.update.mockResolvedValue({ data: { data: harina(detalle) } })
  m.create.mockResolvedValue({ data: { data: harina({ id: 'nuevo' }) } })
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  // El catálogo del asistente de órdenes de compra, ya en caché.
  qc.setQueryData(['raw-materials', 'v1', { active: true }], [])
  render(
    <QueryClientProvider client={qc}>
      <RawMaterialDialog open onOpenChange={() => undefined} mode={mode} rawMaterial={mode === 'edit' ? harina(extra) : undefined} />
    </QueryClientProvider>,
  )
  return qc
}

const selector = () => document.querySelector('[data-tour="ingredient-dialog-iva-compra"] button[role="combobox"]') as HTMLButtonElement
function elegir(opcion: string) {
  fireEvent.click(selector())
  fireEvent.click(screen.getByRole('option', { name: opcion }))
}
function llenarAlta() {
  fireEvent.change(document.getElementById('name') as HTMLInputElement, { target: { value: 'Tortilla' } })
  fireEvent.change(document.getElementById('sku') as HTMLInputElement, { target: { value: 'TOR-001' } })
  fireEvent.change(document.getElementById('currentStock') as HTMLInputElement, { target: { value: '0' } })
  fireEvent.change(document.getElementById('minimumStock') as HTMLInputElement, { target: { value: '0' } })
  fireEvent.change(document.getElementById('reorderPoint') as HTMLInputElement, { target: { value: '0' } })
  fireEvent.change(document.getElementById('costPerUnit') as HTMLInputElement, { target: { value: '5' } })
}

beforeEach(() => {
  vi.clearAllMocks()
  m.t.mockImplementation((k: string, o?: string | { defaultValue?: string }) => {
    if (k.startsWith('rawMaterials.')) {
      const es = textoEs(k)
      if (typeof es === 'string') return es
    }
    return typeof o === 'string' ? o : (o?.defaultValue ?? k)
  })
})

describe('Insumo · «IVA de compra» (D8)', () => {
  it('en un alta sale «IVA de compra» con «16 %» elegido y la ayuda exacta', () => {
    montar('create')
    expect(screen.getByText('IVA de compra')).toBeTruthy()
    expect(selector().textContent).toContain('16 %')
    expect(screen.getByText(AYUDA)).toBeTruthy()
  })

  it('ofrece 16 %, Tasa 0 % y Exento', () => {
    montar('create')
    fireEvent.click(selector())
    expect(screen.getAllByRole('option').map(o => o.textContent)).toEqual(['16 %', 'Tasa 0 %', 'Exento'])
  })

  it('al elegir «Tasa 0 %» en un alta y guardar manda ivaCompra: IVA_0', async () => {
    montar('create')
    llenarAlta()
    elegir('Tasa 0 %')
    fireEvent.click(screen.getByText('save'))
    await waitFor(() => expect(m.create).toHaveBeenCalledTimes(1))
    expect(m.create.mock.calls[0][1].ivaCompra).toBe('IVA_0')
  })

  it('un alta sin tocar el campo manda IVA_16 (siempre viaja al crear)', async () => {
    montar('create')
    llenarAlta()
    fireEvent.click(screen.getByText('save'))
    await waitFor(() => expect(m.create).toHaveBeenCalledTimes(1))
    expect(m.create.mock.calls[0][1].ivaCompra).toBe('IVA_16')
  })

  it('al editar un insumo EXENTO lo enseña elegido', async () => {
    montar('edit', { ivaCompra: 'EXENTO' })
    await waitFor(() => expect(m.getById).toHaveBeenCalled())
    expect(selector().textContent).toContain('Exento')
  })

  it('en edición, cambiarlo sí lo manda', async () => {
    montar('edit', { ivaCompra: 'EXENTO' })
    await waitFor(() => expect(m.getById).toHaveBeenCalled())
    elegir('16 %')
    fireEvent.click(screen.getByText('save'))
    await waitFor(() => expect(m.update).toHaveBeenCalledTimes(1))
    expect(m.update.mock.calls[0][2].ivaCompra).toBe('IVA_16')
  })

  it('en edición NO viaja si no se tocó: ficha abierta al 16 %, otro dueño la guarda en 0 %, esta cambia sólo el nombre', async () => {
    montar('edit', { ivaCompra: 'IVA_16' }, { ivaCompra: 'IVA_0' })
    await waitFor(() => expect(m.getById).toHaveBeenCalled())
    expect(selector().textContent).toContain('16 %')
    fireEvent.change(document.getElementById('name') as HTMLInputElement, { target: { value: 'Harina de trigo' } })
    fireEvent.click(screen.getByText('save'))
    await waitFor(() => expect(m.update).toHaveBeenCalledTimes(1))
    const cuerpo = m.update.mock.calls[0][2]
    expect(cuerpo.name).toBe('Harina de trigo')
    expect(cuerpo).not.toHaveProperty('ivaCompra')
  })

  it('un SERVIDOR viejo que no manda el campo: sale «16 %» y no viaja', async () => {
    montar('edit', { ivaCompra: undefined })
    await waitFor(() => expect(m.getById).toHaveBeenCalled())
    expect(selector().textContent).toContain('16 %')
    fireEvent.click(screen.getByText('save'))
    await waitFor(() => expect(m.update).toHaveBeenCalledTimes(1))
    expect(m.update.mock.calls[0][2]).not.toHaveProperty('ivaCompra')
  })

  it('al guardar un alta se invalida el catálogo del asistente de órdenes de compra', async () => {
    const qc = montar('create')
    llenarAlta()
    fireEvent.click(screen.getByText('save'))
    await waitFor(() => expect(m.create).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(qc.getQueryState(['raw-materials', 'v1', { active: true }])?.isInvalidated).toBe(true))
  })

  it('al guardar una edición también', async () => {
    const qc = montar('edit', { ivaCompra: 'IVA_16' })
    await waitFor(() => expect(m.getById).toHaveBeenCalled())
    fireEvent.click(screen.getByText('save'))
    await waitFor(() => expect(m.update).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(qc.getQueryState(['raw-materials', 'v1', { active: true }])?.isInvalidated).toBe(true))
  })
})

/** CEDIS fase 2 (hz:5e629f81:D4): «Ubicación en almacén» sólo viaja si se tocó, igual que el IVA. */
describe('Insumo · «Ubicación en almacén»', () => {
  const campo = () => document.getElementById('storageLocation') as HTMLInputElement | null
  const guardado = async (que: typeof m.create) => {
    fireEvent.click(screen.getByText('save'))
    await waitFor(() => expect(que).toHaveBeenCalledTimes(1))
    return JSON.parse(JSON.stringify(que === m.create ? que.mock.calls[0][1] : que.mock.calls[0][2]))
  }

  it('en un alta se manda lo escrito, sin espacios de sobra', async () => {
    montar('create')
    llenarAlta()
    fireEvent.change(campo()!, { target: { value: ' A1-P2 ' } })
    expect((await guardado(m.create)).storageLocation).toBe('A1-P2')
  })

  it('un alta sin ubicación no la manda', async () => {
    montar('create')
    llenarAlta()
    expect(await guardado(m.create)).not.toHaveProperty('storageLocation')
  })

  it('al editar enseña la guardada, y vaciarla la quita', async () => {
    montar('edit', { storageLocation: 'A1-P2' })
    await waitFor(() => expect(campo()).toHaveValue('A1-P2'))
    fireEvent.change(campo()!, { target: { value: '' } })
    expect((await guardado(m.update)).storageLocation).toBeNull()
  })

  it('al editar otra cosa no viaja', async () => {
    montar('edit', { storageLocation: 'A1-P2' })
    await waitFor(() => expect(campo()).toHaveValue('A1-P2'))
    fireEvent.change(document.getElementById('name') as HTMLInputElement, { target: { value: 'Harina de trigo' } })
    expect(await guardado(m.update)).not.toHaveProperty('storageLocation')
  })

  it('con un SERVIDOR que todavía no la guarda, el campo no sale', async () => {
    montar('edit', {})
    await waitFor(() => expect(m.getById).toHaveBeenCalled())
    expect(campo()).toBeNull()
  })
})
