/**
 * «Resumen de existencias» › tocar la existencia de un producto (hz:5b427945:D2): si se pierde la respuesta, volver a guardar lo mismo
 * no entra dos veces. Antes la ventanita se cerraba al tocar «Guardar» y había que teclear todo otra vez, sin llave.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { olvidarPendientes } from '@/pages/Commissions/envioUnico'

const mocks = vi.hoisted(() => ({ products: vi.fn(), adjust: vi.fn(), toast: vi.fn() }))
const estables = vi.hoisted(() => ({
  i18n: { t: (k: string) => k, i18n: { language: 'es' } },
  unidades: { getShortLabel: (u: string) => u },
  tour: { start: () => {} },
}))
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
const guardado = (currentStock: number) => ({ data: { message: 'ok', data: { currentStock, minimumStock: 2, reservedStock: 0 } } })
const sinRespuesta = () => Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK' })
const rechazo = (status: number, message: string) => Object.assign(new Error(String(status)), { response: { status, data: { message } } })

const ventana = () => document.querySelector<HTMLElement>('[data-tour="stock-edit-popover"]')
const guardar = () => screen.getByRole('button', { name: 'stockOverview.adjust.save' })
const cantidad = (v: string) => fireEvent.change(within(ventana()!).getAllByPlaceholderText('0')[0], { target: { value: v } })
const accion = (v: string) => fireEvent.change(within(ventana()!).getAllByRole('combobox')[0], { target: { value: v } })
const tocar = async () => {
  await waitFor(() => expect(guardar()).toBeEnabled())
  const antes = mocks.adjust.mock.calls.length
  fireEvent.click(guardar())
  await waitFor(() => expect(mocks.adjust).toHaveBeenCalledTimes(antes + 1))
}
const abrir = async () => {
  fireEvent.click(await waitFor(() => document.querySelector<HTMLElement>('[data-tour="stock-edit-trigger"]')!))
  await waitFor(() => expect(ventana()).not.toBeNull())
}
const cuerpos = () => mocks.adjust.mock.calls.map(c => c[2])
const llaves = () => mocks.adjust.mock.calls.map(c => c[3])
const avisos = () => mocks.toast.mock.calls.map(c => c[0].title)

async function pintar() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <InventorySummary />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  await screen.findByText('Agua')
  await abrir()
}

const EN_DUDA = 'rawMaterials.messages.stockAdjustEnDudaTitle'

beforeEach(() => {
  olvidarPendientes()
  mocks.products.mockResolvedValue(agua(10))
  mocks.adjust.mockResolvedValue(guardado(15))
})

describe('InventorySummary — ajustar la existencia de un producto una sola vez', () => {
  it.each(['RECEIVE', 'RETURN'])('🔴 %s: se pierde la respuesta; la ventana sigue con lo tecleado y repetir lleva la misma llave', async tipo => {
    mocks.adjust.mockRejectedValueOnce(sinRespuesta())
    await pintar()
    accion(tipo)
    cantidad('5')
    await tocar()
    await waitFor(() => expect(avisos()).toEqual([EN_DUDA]))
    expect(within(ventana()!).getAllByPlaceholderText('0')[0]).toHaveValue(5)

    await tocar()
    expect(llaves()[0]).toMatch(/^[0-9a-f-]{36}$/)
    expect(llaves()[1]).toBe(llaves()[0])
    expect(cuerpos()[1]).toEqual(cuerpos()[0])
    await waitFor(() => expect(ventana()).toBeNull())
    expect(avisos()).toEqual([EN_DUDA, 'stockOverview.toast.updated'])
  })

  it('🔴 recuento: ya entró, la existencia se releyó en 12, y repetir manda la MISMA diferencia y llave, no una nueva', async () => {
    mocks.adjust.mockImplementationOnce(async () => {
      mocks.products.mockResolvedValue(agua(12))
      throw sinRespuesta()
    })
    await pintar()
    accion('COUNT')
    cantidad('12')
    await tocar()
    await waitFor(() => expect(document.querySelector('[data-tour="stock-edit-trigger"]')).toHaveTextContent('12'))
    await tocar()
    expect(cuerpos().map(c => c.quantity)).toEqual([2, 2])
    expect(llaves()[1]).toBe(llaves()[0])
  })

  it.each([
    ['RECEIVE', '5', 'stockOverview.adjust.newTotal'],
    ['COUNT', '12', 'stockOverview.adjust.difference'],
  ])('en duda (%s) no pinta la cuenta nueva: la existencia que se releyó ya puede traer lo recibido', async (tipo, cuantos, cuenta) => {
    mocks.adjust.mockImplementationOnce(async () => {
      mocks.products.mockResolvedValue(agua(14))
      throw sinRespuesta()
    })
    await pintar()
    accion(tipo)
    cantidad(cuantos)
    expect(within(ventana()!).getByText(cuenta)).toBeInTheDocument()
    await tocar()
    await waitFor(() => expect(within(ventana()!).queryByText(cuenta)).not.toBeInTheDocument())
  })

  it('🔴 mientras guarda y mientras hay duda, lo capturado no se puede cambiar: sólo se repite lo mismo o se cancela', async () => {
    let fallar!: (e: unknown) => void
    mocks.adjust.mockImplementationOnce(() => new Promise((_, no) => (fallar = no)))
    await pintar()
    cantidad('5')
    await tocar()
    const campos = () => [...within(ventana()!).getAllByRole('combobox'), ...within(ventana()!).getAllByRole('spinbutton')]
    expect(campos().length).toBeGreaterThanOrEqual(4)
    campos().forEach(c => expect(c).toBeDisabled())
    expect(ventana()).not.toHaveAttribute('data-en-duda')
    await act(async () => fallar(sinRespuesta()))
    await waitFor(() => expect(guardar()).toBeEnabled())
    campos().forEach(c => expect(c).toBeDisabled())
    // Radix abre su menú con `pointerdown`, que un <fieldset disabled> no detiene (visto en el panel real): lleva su propio `disabled`.
    expect(within(ventana()!).getByRole('combobox', { name: 'select' })).toHaveAttribute('disabled')
    expect(within(ventana()!).getByText('rawMaterials.messages.stockAdjustEnDuda')).toBeInTheDocument()
    expect(ventana()).toHaveAttribute('data-en-duda')
    // Un toque perdido en la página no se la lleva: se cierra con «Cancelar» o Escape.
    fireEvent.pointerDown(document.body)
    fireEvent.click(document.body)
    expect(ventana()).not.toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'stockOverview.adjust.cancel' }))
    await waitFor(() => expect(ventana()).toBeNull())
    await abrir()
    campos().forEach(c => expect(c).toBeEnabled())
  })

  it('🔴 la lista se relee y el renglón ya no sale (otro filtro, otra página): la ventana sigue, y repetir no lo suma dos veces', async () => {
    mocks.adjust.mockImplementationOnce(async () => {
      mocks.products.mockResolvedValue([])
      throw sinRespuesta()
    })
    await pintar()
    cantidad('5')
    await tocar()
    await waitFor(() => expect(document.querySelector('[data-tour="stock-edit-trigger"]')).toBeNull())
    expect(within(ventana()!).getAllByPlaceholderText('0')[0]).toHaveValue(5)
    await tocar()
    expect(llaves()[1]).toBe(llaves()[0])
    expect(cuerpos()[1]).toEqual(cuerpos()[0])
  })

  it('si la ventana se cerró antes de saber, el aviso no pide tocar «Guardar» otra vez', async () => {
    let fallar!: (e: unknown) => void
    mocks.adjust.mockImplementationOnce(() => new Promise((_, no) => (fallar = no)))
    await pintar()
    cantidad('5')
    await tocar()
    fireEvent.keyDown(ventana()!, { key: 'Escape' })
    await waitFor(() => expect(ventana()).toBeNull())
    await act(async () => fallar(sinRespuesta()))
    await waitFor(() => expect(avisos()).toEqual([EN_DUDA]))
    expect(mocks.toast.mock.calls[0][0].description).toBe('rawMaterials.messages.stockAdjustEnDudaCerrada')
  })

  it('🔴 merma: repetir tras perder la respuesta lleva el mismo folio', async () => {
    mocks.adjust.mockRejectedValueOnce(sinRespuesta())
    await pintar()
    accion('DAMAGE')
    cantidad('3')
    await tocar()
    await tocar()
    expect(cuerpos()[0]).toMatchObject({ type: 'LOSS', quantity: -3 })
    expect(cuerpos()[1]).toEqual(cuerpos()[0])
  })

  it('🔴 dos toques en el mismo instante mandan un solo ajuste', async () => {
    let contestar!: (r: unknown) => void
    mocks.adjust.mockImplementation(() => new Promise(r => (contestar = r)))
    await pintar()
    cantidad('5')
    const boton = guardar()
    act(() => {
      boton.click()
      boton.click()
    })
    await waitFor(() => expect(mocks.adjust).toHaveBeenCalled())
    await waitFor(() => expect(guardar()).toBeDisabled())
    expect(mocks.adjust).toHaveBeenCalledTimes(1)
    await act(async () => contestar(guardado(15)))
    await waitFor(() => expect(ventana()).toBeNull())
    expect(avisos()).toEqual(['stockOverview.toast.updated'])
  })

  it('🔴 un 200 que no trae la existencia (la página de otra red) no es «actualizado»: queda en duda', async () => {
    mocks.adjust.mockResolvedValueOnce({ data: '<html>Inicia sesión en la red</html>' })
    await pintar()
    cantidad('5')
    await tocar()
    await waitFor(() => expect(avisos()).toEqual([EN_DUDA]))
    await tocar()
    expect(llaves()[1]).toBe(llaves()[0])
  })

  it('otra ventana es otro ajuste, aunque diga lo mismo', async () => {
    await pintar()
    cantidad('5')
    await tocar()
    await waitFor(() => expect(ventana()).toBeNull())
    await abrir()
    expect(within(ventana()!).getAllByPlaceholderText('0')[0]).toHaveValue(null)
    cantidad('5')
    await tocar()
    expect(new Set(llaves()).size).toBe(2)
  })

  it('un rechazo claro dice que falló, conserva lo tecleado y el siguiente intento es otro ajuste', async () => {
    mocks.adjust.mockRejectedValueOnce(rechazo(400, 'No alcanza el inventario'))
    await pintar()
    cantidad('5')
    await tocar()
    await waitFor(() => expect(avisos()).toEqual(['stockOverview.toast.updateFailed']))
    await tocar()
    expect(llaves()[1]).not.toBe(llaves()[0])
  })

  it('la respuesta de un ajuste cuya ventana se cerró no cierra la que se abrió después', async () => {
    let contestar!: (r: unknown) => void
    mocks.adjust.mockImplementationOnce(() => new Promise(r => (contestar = r)))
    await pintar()
    cantidad('5')
    await tocar()
    fireEvent.keyDown(ventana()!, { key: 'Escape' })
    await waitFor(() => expect(ventana()).toBeNull())
    await abrir()
    cantidad('7')
    await act(async () => contestar(guardado(15)))
    await waitFor(() => expect(avisos()).toEqual(['stockOverview.toast.updated']))
    expect(within(ventana()!).getAllByPlaceholderText('0')[0]).toHaveValue(7)
  })
})
