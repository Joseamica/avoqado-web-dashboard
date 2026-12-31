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
const casilla = vi.hoisted(() => ({ ve: true }))
vi.mock('@/hooks/use-ver-costos', () => ({ useVerCostos: () => casilla.ve }))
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

const agua = (stock: number, extra: object = {}) => [
  {
    id: 'a',
    name: 'Agua',
    sku: 'SKU-a',
    price: 100,
    cost: 40,
    trackInventory: true,
    inventoryMethod: 'QUANTITY',
    availableQuantity: Math.floor(stock),
    // Como GET /products: el entero para las apps viejas y la existencia de verdad, en texto.
    inventory: { minimumStock: 2, currentStock: String(stock) },
    ...extra,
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

let qc: QueryClient
let otraVez: () => void
const abrir = async (productos = agua(10)) => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  mocks.products.mockResolvedValue(productos)
  casilla.ve = true
  const pagina = () => (
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <InventorySummary />
      </MemoryRouter>
    </QueryClientProvider>
  )
  const { rerender } = render(pagina())
  otraVez = () => rerender(pagina())
  await screen.findByText('Agua')
}

describe('InventorySummary — ajustar la existencia de un producto una sola vez', () => {
  beforeEach(() => abrir())

  it('🔴 con «Recibir» abierta le quitan «Ver costos»: se va el costo, no se guarda como recuento (hz:e255fb63:D1, Codex panel r1 #5)', async () => {
    fireEvent.click(renglon())
    await waitFor(() => expect(ventana()).not.toBeNull())
    fireEvent.change(within(ventana()!).getAllByPlaceholderText('0')[0], { target: { value: '5' } })
    expect(within(ventana()!).getByPlaceholderText('0.00')).toHaveValue(40)
    casilla.ve = false
    otraVez()
    expect(within(ventana()!).queryByPlaceholderText('0.00')).toBeNull()
    expect(within(ventana()!).getAllByPlaceholderText('0')[0]).toHaveValue(5) // lo tecleado sigue
    expect(within(ventana()!).getByText('costosOcultos.recibir')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'stockOverview.adjust.save' })).toBeDisabled()
  })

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

describe('InventorySummary — un recuento deja lo que se contó (hz:5b427945:D4)', () => {
  const cambiaron = (currentStock: number) =>
    rechazo(409, { message: 'x', code: 'STOCK_CHANGED_SINCE_SEEN', details: { itemName: 'Agua', currentStock } })
  const recuentos = () => cuerpos().map(c => [c.type, c.quantity, c.expectedStock])

  it('manda la diferencia y lo que enseñaba la pantalla; no lleva la pregunta de «¿Es otro?»', async () => {
    await abrir()
    mocks.adjust.mockResolvedValue(LISTO)
    await guardar('COUNT', '7')
    await waitFor(() => expect(avisos()).toEqual(['stockOverview.toast.updated']))
    expect(recuentos()).toEqual([['COUNT', -3, 10]])
    expect(cuerpos()[0]).not.toHaveProperty('lastSeenMovementId')
  })

  it('🔴 enseñaba 10, se vendieron 3 y contó 7: pregunta, y «Dejar en 7» queda en 7, no en 4', async () => {
    await abrir()
    mocks.adjust.mockRejectedValueOnce(cambiaron(7)).mockResolvedValue(LISTO)
    await guardar('COUNT', '7')
    await contestar('adjustOnce.keepCounted')
    await waitFor(() => expect(avisos()).toEqual(['stockOverview.toast.updated']))
    expect(recuentos()).toEqual([
      ['COUNT', -3, 10],
      ['COUNT', 0, 7],
    ])
  })

  it('«Volver a contar» no guarda nada y la lista se lee otra vez', async () => {
    await abrir()
    mocks.adjust.mockRejectedValue(cambiaron(7))
    await guardar('COUNT', '7')
    const lecturas = mocks.products.mock.calls.length
    await contestar('adjustOnce.recount')
    await waitFor(() => expect(avisos()).toEqual(['adjustOnce.recountNotSavedTitle']))
    expect(recuentos()).toHaveLength(1)
    await waitFor(() => expect(mocks.products.mock.calls.length).toBeGreaterThan(lecturas))
  })

  it('🔴 la lista se relee con la ventanita abierta: sigue contando contra lo que había al abrirla (Codex código r1 #1)', async () => {
    await abrir()
    fireEvent.click(renglon())
    await waitFor(() => expect(ventana()).not.toBeNull())
    fireEvent.change(within(ventana()!).getAllByRole('combobox')[0], { target: { value: 'COUNT' } })
    fireEvent.change(within(ventana()!).getAllByPlaceholderText('0')[0], { target: { value: '9' } })
    mocks.products.mockResolvedValue(agua(7)) // vendieron 3 y volvió el internet
    await act(() => qc.invalidateQueries())
    await waitFor(() => expect(renglon()).toHaveTextContent('7'))
    expect(ventana()).toHaveTextContent('stockOverview.adjust.onHand10')
    // Lo que entra o sale sí es contra lo de ahora (Codex código r2 #1).
    fireEvent.change(within(ventana()!).getAllByRole('combobox')[0], { target: { value: 'RETURN' } })
    expect(ventana()).toHaveTextContent('stockOverview.adjust.newTotal16')
    fireEvent.change(within(ventana()!).getAllByRole('combobox')[0], { target: { value: 'LOSS' } })
    expect(ventana()).toHaveTextContent('waste.unrecordedPreviewShort')
    fireEvent.change(within(ventana()!).getAllByRole('combobox')[0], { target: { value: 'COUNT' } })
    mocks.adjust.mockResolvedValue(LISTO)
    fireEvent.click(screen.getByRole('button', { name: 'stockOverview.adjust.save' }))
    await waitFor(() => expect(cuerpos()[0]).toMatchObject({ quantity: -1, expectedStock: 10 }))
  })

  it('🔴 la diferencia que enseña es la que manda: 7.0005 con 7 es +0.001 (Codex código r2 #2)', async () => {
    await abrir(agua(7))
    mocks.adjust.mockResolvedValue(LISTO)
    fireEvent.click(renglon())
    await waitFor(() => expect(ventana()).not.toBeNull())
    fireEvent.change(within(ventana()!).getAllByRole('combobox')[0], { target: { value: 'COUNT' } })
    fireEvent.change(within(ventana()!).getAllByPlaceholderText('0')[0], { target: { value: '7.0005' } })
    expect(ventana()).toHaveTextContent('stockOverview.adjust.difference+0.001')
    fireEvent.click(screen.getByRole('button', { name: 'stockOverview.adjust.save' }))
    await waitFor(() => expect(recuentos()).toEqual([['COUNT', 0.001, 7]]))
  })

  it('🔴 «Dejar en 7.001» deja 7.001, aunque haya escrito 7.0005 (Codex código r1 #2)', async () => {
    await abrir()
    mocks.adjust.mockRejectedValueOnce(cambiaron(7)).mockResolvedValue(LISTO)
    await guardar('COUNT', '7.0005')
    await contestar('adjustOnce.keepCounted')
    await waitFor(() => expect(cuerpos()).toHaveLength(2))
    expect(cuerpos()[1]).toMatchObject({ quantity: 0.001, expectedStock: 7 })
  })

  it('🔴 con 7.5 en existencia enseña 7.5 (no 7) y el recuento parte de ahí', async () => {
    await abrir(agua(7.5))
    expect(renglon()).toHaveTextContent('7.5')
    mocks.adjust.mockResolvedValue(LISTO)
    await guardar('COUNT', '7.2')
    await waitFor(() => expect(recuentos()).toEqual([['COUNT', -0.3, 7.5]]))
  })

  it('recibir no manda lo que enseñaba la pantalla: ahí la cantidad sí es lo que entró', async () => {
    await abrir()
    mocks.adjust.mockResolvedValue(LISTO)
    await guardar('RECEIVE', '5')
    await waitFor(() => expect(recuentos()).toEqual([['PURCHASE', 5, undefined]]))
  })
})

describe('InventorySummary — «Costo unitario» en 0 (hz:5b427945:D3)', () => {
  const costo = (valor: string) => fireEvent.change(within(ventana()!).getByPlaceholderText('0.00'), { target: { value: valor } })
  const boton = () => screen.getByRole('button', { name: 'stockOverview.adjust.save' })
  const abrirVentanita = async (cuantos: string) => {
    fireEvent.click(renglon())
    await waitFor(() => expect(ventana()).not.toBeNull())
    fireEvent.change(within(ventana()!).getAllByPlaceholderText('0')[0], { target: { value: cuantos } })
  }

  it.each(['RECEIVE', 'RETURN'])('🔴 %s con costo 0 (regalo) sí se guarda', async accion => {
    await abrir(agua(10, { cost: 0 }))
    mocks.adjust.mockResolvedValue(LISTO)
    await guardar(accion, '5')
    await waitFor(() => expect(cuerpos()).toEqual([expect.objectContaining({ type: 'PURCHASE', quantity: 5, unitCost: 0 })]))
    await waitFor(() => expect(ventana()).toBeNull())
  })

  it('vacío o negativo: «Guardar» se apaga y dice por qué', async () => {
    await abrir()
    await abrirVentanita('5')
    for (const malo of ['', '-1']) {
      costo(malo)
      await waitFor(() => expect(boton()).toBeDisabled())
      expect(ventana()).toHaveTextContent('stockOverview.adjust.costRequiredReceive')
    }
    costo('0')
    await waitFor(() => expect(boton()).toBeEnabled())
    expect(ventana()).toHaveTextContent('$0.00')
  })

  it.each([
    ['0.500', '10.01', '$5.01'],
    ['0.7', '10.35', '$7.25'], // 0.7 × 10.35 da 7.244999999999999 (hz:19f33a0b:D4)
    ['4.0005', '100', '$400.10'],
    ['1000', '0.004', '$0.00'],
  ])('🔴 «Costo total» de %s a $%s dice %s, lo que queda en el Historial (Codex código r4 #2 y #3)', async (cuantos, cada, total) => {
    await abrir()
    await abrirVentanita(cuantos)
    costo(cada)
    await waitFor(() => expect(within(ventana()!).getByText(total)).toBeInTheDocument())
  })
})
