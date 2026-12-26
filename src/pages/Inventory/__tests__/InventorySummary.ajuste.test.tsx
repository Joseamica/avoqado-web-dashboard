/**
 * hz:5b427945:D2 · «Resumen de existencias»: recibir, devolver, contar o dar de baja un producto desde su ventanita entra UNA vez, aunque se pierda
 * la respuesta y se guarde otra vez. La ventanita se cierra al guardar; lo que haya que preguntar sale en la página, no en el renglón, que se
 * puede ir al releer la lista.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { RATO_DEL_DOBLE_CLIC_MS } from '@/lib/llaveDeEnvio'

const mocks = vi.hoisted(() => ({ products: vi.fn(), adjust: vi.fn(), toast: vi.fn() }))
const estables = vi.hoisted(() => {
  const t = (k: string) => k
  return { i18n: { t, i18n: { language: 'es' } }, unidades: { getShortLabel: (u: string) => u }, tour: { start: () => {} } }
})
vi.mock('react-i18next', () => ({ useTranslation: () => estables.i18n }))
vi.mock('@/components/ui/select', () => import('@/test/nativeSelectShim'))
vi.mock('@/hooks/use-tier-feature-access', () => ({ useTierFeatureAccess: () => ({ hasAccess: true, isLoading: false }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/cafe' }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true, canAny: () => true, canAll: () => true }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: (...a: unknown[]) => mocks.toast(...a) }) }))
vi.mock('@/hooks/useDebounce', () => ({ useDebounce: (v: unknown) => v }))
vi.mock('@/hooks/useStockAdjustmentTour', () => ({ useStockAdjustmentTour: () => estables.tour }))
vi.mock('@/hooks/useInventoryWelcomeTour', () => ({ useInventoryWelcomeTour: () => estables.tour }))
vi.mock('@/hooks/use-unit-translation', () => ({ useUnitTranslation: () => estables.unidades }))
vi.mock('@/utils/datetime', () => ({ useVenueDateTime: () => ({ formatTime: () => '9:55' }) }))
vi.mock('@/components/billing/FeatureGate', () => ({ FeatureGate: ({ children }: { children: ReactNode }) => children }))
vi.mock('../components/InventoryLabelModal', () => ({ InventoryLabelModal: () => null }))
vi.mock('../components/AdjustStockDialog', () => ({ AdjustStockDialog: () => null }))
vi.mock('@/services/menu.service', () => ({ getProducts: (...a: unknown[]) => mocks.products(...a) }))
vi.mock('@/services/inventory.service', async importOriginal => ({
  ...(await importOriginal<typeof import('@/services/inventory.service')>()),
  rawMaterialsApi: { getAll: () => Promise.resolve({ data: [] }) },
  productInventoryApi: { adjustStock: (...a: unknown[]) => mocks.adjust(...a) },
}))
vi.mock('@/services/supplier.service', () => ({ supplierService: { getSuppliers: () => Promise.resolve([]) } }))

import InventorySummary from '../InventorySummary'

const agua = (stock: number) => [
  {
    id: 'a',
    name: 'Agua',
    sku: 'SKU-a',
    price: 100,
    cost: 40,
    trackInventory: true,
    inventoryMethod: 'QUANTITY',
    availableQuantity: stock,
    inventory: { minimumStock: 2 },
  },
]
const LISTO = { data: { message: 'ok', data: { currentStock: 12 } } }
const SIN_RED = new Error('Network Error')
const rechazo = (status: number, data: object) => Object.assign(new Error('x'), { response: { status, data } })
const repetido = (quantity: number) =>
  rechazo(409, {
    message: 'x',
    code: 'STOCK_ADJUST_LOOKS_REPEATED',
    details: { lastMovementId: 'm1', itemName: 'Agua', quantity, count: 1, createdAt: '2026-12-26T15:55:00Z', createdByName: null },
  })

const UUID = /^[0-9a-f-]{36}$/
const ventana = () => document.querySelector<HTMLElement>('[data-tour="stock-edit-popover"]')
const renglon = () => document.querySelector<HTMLButtonElement>('[data-tour="stock-edit-trigger"]')!
const cuerpos = () => mocks.adjust.mock.calls.map(c => c[2])
const llaves = () => mocks.adjust.mock.calls.map(c => c[3])
const avisos = () => mocks.toast.mock.calls.map(c => c[0].title)

async function guardar(accion: string, cuantos: string, clics = 1) {
  fireEvent.click(renglon())
  await waitFor(() => expect(ventana()).not.toBeNull())
  fireEvent.change(within(ventana()!).getAllByRole('combobox')[0], { target: { value: accion } })
  fireEvent.change(within(ventana()!).getAllByPlaceholderText('0')[0], { target: { value: cuantos } })
  const boton = screen.getByRole('button', { name: 'stockOverview.adjust.save' })
  await waitFor(() => expect(boton).toBeEnabled())
  for (let i = 0; i < clics; i++) fireEvent.click(boton)
}
/** La pregunta no se contesta en su primer medio segundo (el segundo clic de un doble clic). */
const contestar = async (boton: string) => {
  const b = await screen.findByRole('button', { name: boton })
  await new Promise(r => setTimeout(r, RATO_DEL_DOBLE_CLIC_MS + 50))
  fireEvent.click(b)
}

beforeEach(async () => {
  mocks.products.mockResolvedValue(agua(10))
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <InventorySummary />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  await screen.findByText('Agua')
})

describe('InventorySummary — ajustar la existencia de un producto una sola vez', () => {
  it('se cierra al guardar; mientras contesta, su renglón dice que está guardando y no se abre otra vez', async () => {
    let contesta!: (r: unknown) => void
    mocks.adjust.mockReturnValue(new Promise(si => (contesta = si)))
    await guardar('RECEIVE', '5', 2)
    await waitFor(() => expect(ventana()).toBeNull())
    expect(mocks.adjust.mock.calls).toEqual([
      ['v1', 'a', expect.objectContaining({ type: 'PURCHASE', quantity: 5, unitCost: 40, lastSeenMovementId: null }), expect.stringMatching(UUID)],
    ])
    expect(renglon()).toBeDisabled()
    expect(renglon()).toHaveAttribute('aria-busy', 'true')
    await act(async () => contesta(LISTO))
    await waitFor(() => expect(renglon()).toBeEnabled())
    expect(avisos()).toEqual(['stockOverview.toast.updated'])
  })

  it.each([
    ['RECEIVE', '5', 5],
    ['RETURN', '5', 5],
    ['COUNT', '12', 2],
    ['DAMAGE', '1', -1],
  ])('🔴 %s: se pierde la respuesta y la lista ya cambió; «Reintentar» manda lo MISMO con la misma llave', async (accion, cuantos, cantidad) => {
    mocks.adjust.mockImplementationOnce(async () => {
      mocks.products.mockResolvedValue(agua(12)) // sí entró
      throw SIN_RED
    })
    mocks.adjust.mockResolvedValue(LISTO)
    await guardar(accion, cuantos)
    await contestar('adjustOnce.retry')
    await waitFor(() => expect(avisos()).toEqual(['stockOverview.toast.updated']))
    expect(cuerpos()[0].quantity).toBe(cantidad)
    expect(cuerpos()[1]).toEqual(cuerpos()[0])
    expect(llaves()).toEqual([expect.stringMatching(UUID), llaves()[0]])
  })

  it('🔴 cerró sin saber y lo capturó otra vez: otra llave, el SERVIDOR pregunta, y «No» no suma nada', async () => {
    mocks.adjust.mockRejectedValueOnce(SIN_RED).mockRejectedValueOnce(repetido(5))
    await guardar('RECEIVE', '5')
    await contestar('adjustOnce.close')
    await waitFor(() => expect(renglon()).toBeEnabled())
    const lecturas = mocks.products.mock.calls.length
    await guardar('RECEIVE', '5')
    await contestar('adjustOnce.no')
    await waitFor(() => expect(avisos()).toEqual(['adjustOnce.unsureTitle', 'adjustOnce.notAddedTitle']))
    expect(llaves()).toHaveLength(2)
    expect(llaves()[1]).not.toBe(llaves()[0])
    await waitFor(() => expect(mocks.products.mock.calls.length).toBeGreaterThan(lecturas))
  })

  it('«Sí, guardar otro» lo manda diciendo cuál vio', async () => {
    mocks.adjust.mockRejectedValueOnce(repetido(5)).mockResolvedValue(LISTO)
    await guardar('RECEIVE', '5')
    await contestar('adjustOnce.yes')
    await waitFor(() => expect(avisos()).toEqual(['stockOverview.toast.updated']))
    expect(cuerpos().map(c => c.lastSeenMovementId)).toEqual([null, 'm1'])
  })

  it('un «no» claro del SERVIDOR se dice con sus palabras', async () => {
    mocks.adjust.mockRejectedValue(rechazo(400, { message: 'El stock no puede quedar negativo' }))
    await guardar('RECEIVE', '5')
    await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'El stock no puede quedar negativo' })))
    await waitFor(() => expect(renglon()).toBeEnabled())
  })
})
