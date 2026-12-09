import { EventEmitter } from 'node:events'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// D8 (hz:b269897f:D8, Task 15b): «Editar» del menú de la lista y los dos «Duplicar» (lista y detalle) abren el asistente dentro de
// PurchaseOrderOpening: una lectura fresca de la orden por su id, nunca la fila de la lista ni el detalle que ya estaba en pantalla.
// Los textos se leen del español real, así la prueba fija también las llaves de i18n.
vi.mock('react-i18next', async () => {
  const por = {
    purchaseOrders: (await import('@/locales/es/purchaseOrders.json')).default as Record<string, unknown>,
    common: (await import('@/locales/es/common.json')).default as Record<string, unknown>,
  }
  const t = (entrada: string | string[], o?: Record<string, unknown>): string => {
    const clave = Array.isArray(entrada) ? entrada[0] : entrada
    const [ns, llave] = clave.includes(':') ? clave.split(':') : ['purchaseOrders', clave]
    const v = llave.split('.').reduce<unknown>((x, p) => (x as Record<string, unknown> | undefined)?.[p], por[ns as keyof typeof por])
    return typeof v === 'string' ? v.replace(/{{(\w+)}}/g, (_, n: string) => String(o?.[n] ?? '')) : String(o?.defaultValue ?? clave)
  }
  return { useTranslation: () => ({ t, i18n: { language: 'es' } }) }
})
const socket = new EventEmitter()
vi.mock('@/context/SocketContext', () => ({ useSocket: () => ({ socket }) }))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({
    venueId: 'ven1',
    venue: { id: 'ven1', name: 'Tienda', timezone: 'America/Mexico_City' },
    fullBasePath: '/wl/venues/tienda',
  }),
}))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'comprador1' }, staffInfo: { role: 'SUPERADMIN' } }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/components/billing/FeatureGate', () => ({ FeatureGate: ({ children }: { children: ReactNode }) => children }))
vi.mock('@/hooks/usePurchaseOrderTour', () => ({ usePurchaseOrderTour: () => ({ start: vi.fn() }) }))
vi.mock('@/components/onboarding/TourDiscoveryBanner', () => ({ TourDiscoveryBanner: () => null }))
vi.mock('../StandaloneInvoicesSection', () => ({ StandaloneInvoicesSection: () => null }))
vi.mock('@/services/supplier.service', () => ({ supplierService: { getSuppliers: vi.fn(), createSupplier: vi.fn() } }))
vi.mock('@/services/inventory.service', () => ({ rawMaterialsApi: { getAll: vi.fn() }, getRawMaterialPresentations: vi.fn() }))
vi.mock('@/services/menu.service', () => ({ getProducts: vi.fn() }))
vi.mock('@/services/purchaseOrder.service', async importOriginal => {
  const real = await importOriginal<typeof import('@/services/purchaseOrder.service')>()
  return {
    ...real,
    getCurrentPurchaseOrder: vi.fn(),
    purchaseOrderService: { ...real.purchaseOrderService, createPurchaseOrder: vi.fn(), updatePurchaseOrder: vi.fn() },
  }
})

import api from '@/api'
import { getRawMaterialPresentations, rawMaterialsApi } from '@/services/inventory.service'
import { getProducts } from '@/services/menu.service'
import { getCurrentPurchaseOrder, purchaseOrderService, type PurchaseOrder } from '@/services/purchaseOrder.service'
import { supplierService } from '@/services/supplier.service'
import PurchaseOrdersPage from '../../PurchaseOrdersPage'
import { POActions } from '../POActions'

const insumo = (id: string, name: string, ivaCompra: string) => ({ id, name, unit: 'KILOGRAM', ivaCompra })
const catalogo = (...insumos: object[]) => ({ data: { data: insumos } })

function diferida<T>() {
  let resolver!: (v: T) => void
  let rechazar!: (e: unknown) => void
  const promesa = new Promise<T>((res, rej) => {
    resolver = res
    rechazar = rej
  })
  return { promesa, resolver, rechazar }
}

/** La orden como la devuelve el detalle: un renglón de insumo con el IVA que el insumo tiene HOY. */
const detalle = (status: string, rawMaterial: object = insumo('tortilla', 'Tortilla', 'IVA_16')): PurchaseOrder =>
  ({
    id: 'po1',
    orderNumber: 'PO-1',
    status,
    supplierId: 'sup1',
    supplier: { id: 'sup1', name: 'Proveedor uno' },
    orderDate: '2026-12-08T12:00:00.000Z',
    updatedAt: '2026-12-08T18:00:00.000Z',
    taxRate: 0.16,
    commissionRate: 0,
    subtotal: '100',
    taxAmount: '16',
    commission: '0',
    total: '116',
    notes: '',
    ivaPorRenglon: true,
    items: [
      {
        id: 'linea1',
        rawMaterialId: (rawMaterial as { id: string }).id,
        rawMaterial,
        ivaCompra: 'IVA_16',
        quantityOrdered: '1',
        unitPrice: '100',
        unit: 'KILOGRAM',
        total: '100',
      },
    ],
  }) as unknown as PurchaseOrder

const historyPath = '/api/v1/dashboard/venues/ven1/inventory/purchase-orders'
/** Lo que la LISTA cree de la orden: una fila sin renglones o con un IVA viejo. */
const filaDeLaLista = (status: string, items: object[] = []) => ({
  id: 'po1',
  orderNumber: 'PO-1',
  status,
  autoGenerated: false,
  orderDate: '2026-12-01T12:00:00.000Z',
  total: '116',
  supplierId: 'sup1',
  supplier: { name: 'Proveedor uno' },
  items,
})

let client: QueryClient
function montarLista(status: string, items: object[] = []) {
  vi.spyOn(api, 'get').mockImplementation(async path => ({
    data:
      path === historyPath
        ? { data: [filaDeLaLista(status, items)], pendingCount: 0, pagination: { page: 1, pageSize: 20, total: 1 } }
        : { data: [], pendingCount: 0, pagination: { page: 1, pageSize: 20, total: 0 } },
  }))
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/orders']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <PurchaseOrdersPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

const Ubicacion = () => <output data-testid="ubicacion">{useLocation().pathname}</output>

function montarDetalle(ordenEnPantalla: PurchaseOrder) {
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/wl/venues/tienda/inventory/purchase-orders/po1']}>
        <Ubicacion />
        <POActions purchaseOrder={ordenEnPantalla} />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

/** Abre el menú de los tres puntos de la fila y toca una de sus opciones. */
async function tocarEnLaFila(opcion: string) {
  const fila = (await screen.findByText('PO-1')).closest('tr') as HTMLElement
  fireEvent.pointerDown(fila.querySelector('button[aria-haspopup="menu"]')!, { button: 0, ctrlKey: false })
  fireEvent.click(await screen.findByRole('menuitem', { name: opcion }))
}
async function tocarEnElDetalle(opcion: string) {
  fireEvent.pointerDown(document.querySelector('button[aria-haspopup="menu"]')!, { button: 0, ctrlKey: false })
  fireEvent.click(await screen.findByRole('menuitem', { name: opcion }))
}
async function opcionesDeLaFila() {
  const fila = (await screen.findByText('PO-1')).closest('tr') as HTMLElement
  fireEvent.pointerDown(fila.querySelector('button[aria-haspopup="menu"]')!, { button: 0, ctrlKey: false })
  await screen.findByRole('menuitem', { name: 'Duplicar' })
  return screen.getAllByRole('menuitem').map(o => o.textContent)
}

const filas = () => within(screen.getByRole('table')).getAllByRole('row').slice(1)
const crear = () => screen.getByRole('button', { name: 'Crear Orden' })
const enviado = () => vi.mocked(purchaseOrderService.createPurchaseOrder).mock.lastCall![1]

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(['suppliers', 'ven1', { active: true }], { data: [{ id: 'sup1', name: 'Proveedor uno' }] })
  vi.mocked(getCurrentPurchaseOrder).mockReset()
  vi.mocked(supplierService.getSuppliers).mockResolvedValue({ data: [{ id: 'sup1', name: 'Proveedor uno' }] } as never)
  vi.mocked(rawMaterialsApi.getAll).mockResolvedValue(catalogo(insumo('tortilla', 'Tortilla', 'IVA_16')) as never)
  vi.mocked(getRawMaterialPresentations).mockResolvedValue([])
  vi.mocked(getProducts).mockResolvedValue([])
  vi.mocked(purchaseOrderService.createPurchaseOrder).mockReset()
  vi.mocked(purchaseOrderService.createPurchaseOrder).mockResolvedValue({ data: { id: 'po2', orderNumber: 'PO-2' } } as never)
  sessionStorage.clear()
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('«Editar» del menú de la lista', () => {
  it.each(['DRAFT', 'REJECTED'])('una orden %s ofrece «Editar» en el menú de la fila', async status => {
    montarLista(status)
    expect(await opcionesDeLaFila()).toContain('Editar')
  })

  it.each(['SENT', 'CONFIRMED', 'RECEIVED'])('una orden %s no ofrece «Editar» (no es la regla de «Editar tarifas»)', async status => {
    montarLista(status)
    expect(await opcionesDeLaFila()).not.toContain('Editar')
  })

  it('una orden REJECTED abre el asistente de edición con la orden leída por su id', async () => {
    vi.mocked(getCurrentPurchaseOrder).mockResolvedValue(detalle('REJECTED'))
    montarLista('REJECTED')
    await tocarEnLaFila('Editar')

    expect(await screen.findByRole('button', { name: 'Guardar' })).toBeEnabled()
    expect(getCurrentPurchaseOrder).toHaveBeenCalledWith('ven1', 'po1')
  })

  it.each(['SENT', 'CONFIRMED', 'RECEIVED'])(
    'si la orden ya está %s cuando llega la lectura (la lista la tenía como rechazada), dice «Esta orden ya no se puede editar»',
    async fresco => {
      vi.mocked(getCurrentPurchaseOrder).mockResolvedValue(detalle(fresco))
      montarLista('REJECTED')
      await tocarEnLaFila('Editar')

      expect(await screen.findByText('Esta orden ya no se puede editar')).toBeVisible()
      expect(screen.queryByRole('button', { name: 'Guardar' })).not.toBeInTheDocument()
    },
  )
})

// Las tres aperturas, en la misma situación: la lectura fresca tarda, falla o se cierra antes de llegar.
const aperturas = [
  { nombre: '«Editar» de la lista', estado: 'REJECTED', abrir: () => tocarEnLaFila('Editar'), montar: montarLista, guardar: 'Guardar' },
  { nombre: '«Duplicar» de la lista', estado: 'SENT', abrir: () => tocarEnLaFila('Duplicar'), montar: montarLista, guardar: 'Crear Orden' },
  {
    nombre: '«Duplicar» del detalle',
    estado: 'SENT',
    abrir: () => tocarEnElDetalle('Duplicar'),
    montar: (status: string) => montarDetalle(detalle(status)),
    guardar: 'Crear Orden',
  },
] as const

describe.each(aperturas)('$nombre', ({ estado, abrir, montar, guardar }) => {
  it('con la lectura tardando enseña «Consultando la orden vigente…» y no deja guardar; al llegar abre el asistente', async () => {
    const lectura = diferida<PurchaseOrder>()
    vi.mocked(getCurrentPurchaseOrder).mockReturnValue(lectura.promesa)
    montar(estado)
    await abrir()

    expect(await screen.findByRole('heading', { name: 'Consultando la orden vigente…' })).toBeVisible()
    expect(screen.queryByRole('button', { name: guardar })).not.toBeInTheDocument()
    expect(sessionStorage.getItem('duplicatePOData')).toBeNull()

    await act(async () => lectura.resolver(detalle('REJECTED')))
    expect(await screen.findByRole('button', { name: guardar })).toBeEnabled()
    expect(screen.queryByRole('heading', { name: 'Consultando la orden vigente…' })).not.toBeInTheDocument()
  })

  it('con la lectura fallando dice «Reintentar»; al reintentar y llegar, abre el asistente', async () => {
    vi.mocked(getCurrentPurchaseOrder).mockRejectedValueOnce(new Error('Network Error'))
    montar(estado)
    await abrir()

    const reintentar = await screen.findByRole('button', { name: 'Reintentar' })
    expect(screen.queryByRole('button', { name: guardar })).not.toBeInTheDocument()

    vi.mocked(getCurrentPurchaseOrder).mockResolvedValue(detalle('REJECTED'))
    await userEvent.setup().click(reintentar)
    expect(await screen.findByRole('button', { name: guardar })).toBeEnabled()
    expect(getCurrentPurchaseOrder).toHaveBeenCalledTimes(2)
  })

  it('si se cierra antes de que llegue la lectura, no se abre nada cuando llega, y su consulta desaparece con él', async () => {
    const lectura = diferida<PurchaseOrder>()
    vi.mocked(getCurrentPurchaseOrder).mockReturnValue(lectura.promesa)
    montar(estado)
    await abrir()
    await screen.findByRole('heading', { name: 'Consultando la orden vigente…' })
    expect(client.getQueryCache().findAll({ queryKey: ['purchase-order-opening'] })).toHaveLength(1)

    fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }))
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Consultando la orden vigente…' })).not.toBeInTheDocument())
    // Sin nadie mirándola: la consulta sigue viva sólo hasta que la lectura termina, y nada la usa.
    expect(client.getQueryCache().findAll({ queryKey: ['purchase-order-opening'] })[0].getObserversCount()).toBe(0)

    await act(async () => lectura.resolver(detalle('REJECTED')))
    await waitFor(() => expect(client.getQueryCache().findAll({ queryKey: ['purchase-order-opening'] })).toHaveLength(0))
    expect(screen.queryByRole('button', { name: guardar })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Consultando la orden vigente…' })).not.toBeInTheDocument()
  })
})

// «Duplicar» toma el IVA de la orden recién leída (spec 5.4: «aunque estén inactivos»), no de la lista ni del detalle en pantalla.
describe.each([
  {
    nombre: '«Duplicar» de la lista',
    // La lista trae el renglón con un IVA viejo (0 %) y la orden en pantalla del detalle también: la lectura fresca dice 16 %.
    montar: (items: object[]) => montarLista('SENT', items),
    abrir: () => tocarEnLaFila('Duplicar'),
    envejecido: (rawMaterial: object) => [{ rawMaterialId: 'tortilla', rawMaterial, quantityOrdered: '1', unitPrice: '100', unit: 'KILOGRAM' }],
  },
  {
    nombre: '«Duplicar» del detalle',
    montar: (items: object[]) => montarDetalle({ ...detalle('SENT'), items } as unknown as PurchaseOrder),
    abrir: () => tocarEnElDetalle('Duplicar'),
    envejecido: (rawMaterial: object) => [
      { id: 'linea1', rawMaterialId: 'tortilla', rawMaterial, quantityOrdered: '1', unitPrice: '100', unit: 'KILOGRAM', total: '100' },
    ],
  },
])('IVA al duplicar: $nombre', ({ montar, abrir, envejecido }) => {
  it('un insumo desactivado entre tanto trae su IVA vigente de la lectura de la orden y «Crear Orden» se habilita', async () => {
    const jabon = insumo('jabon', 'Jabón', 'IVA_0')
    vi.mocked(getCurrentPurchaseOrder).mockResolvedValue(detalle('SENT', jabon))
    // El catálogo de activos ya no trae el jabón.
    montar(envejecido(insumo('jabon', 'Jabón', 'IVA_16')))
    await abrir()

    expect(await within((await screen.findAllByRole('row'))[1]).findByText('Tasa 0 %')).toBeInTheDocument()
    await waitFor(() => expect(rawMaterialsApi.getAll).toHaveBeenCalled())
    expect(screen.queryByText('Este insumo ya no está activo: cámbialo o quítalo')).not.toBeInTheDocument()
    await waitFor(() => expect(crear()).toBeEnabled())

    await userEvent.setup().click(crear())
    await waitFor(() => expect(purchaseOrderService.createPurchaseOrder).toHaveBeenCalledTimes(1))
    expect(enviado().items.map(i => [i.rawMaterialId, i.ivaCompra])).toEqual([['jabon', 'IVA_0']])
  })

  it('si el IVA del insumo cambió después de cargar la lista, enseña y manda el nuevo', async () => {
    vi.mocked(getCurrentPurchaseOrder).mockResolvedValue(detalle('SENT', insumo('tortilla', 'Tortilla', 'IVA_16')))
    montar(envejecido(insumo('tortilla', 'Tortilla', 'IVA_0')))
    await abrir()

    expect(await within((await screen.findAllByRole('row'))[1]).findByText('16 %')).toBeInTheDocument()
    expect(screen.queryByText('Tasa 0 %')).not.toBeInTheDocument()
    await waitFor(() => expect(crear()).toBeEnabled())

    await userEvent.setup().click(crear())
    await waitFor(() => expect(purchaseOrderService.createPurchaseOrder).toHaveBeenCalledTimes(1))
    expect(enviado().items.map(i => i.ivaCompra)).toEqual(['IVA_16'])
    expect(enviado().taxRate).toBe(0.16)
  })
})

it('un duplicado de una orden en cabecera también sale por renglón: cada renglón manda su ivaCompra', async () => {
  const enCabecera = { ...detalle('RECEIVED'), ivaPorRenglon: false, taxRate: 0 } as unknown as PurchaseOrder
  vi.mocked(getCurrentPurchaseOrder).mockResolvedValue(enCabecera)
  montarLista('RECEIVED')
  await tocarEnLaFila('Duplicar')

  await waitFor(() => expect(crear()).toBeEnabled())
  expect(within(filas()[0]).getByText('16 %')).toBeInTheDocument()
  await userEvent.setup().click(crear())
  await waitFor(() => expect(purchaseOrderService.createPurchaseOrder).toHaveBeenCalledTimes(1))
  expect(enviado().items.map(i => i.ivaCompra)).toEqual(['IVA_16'])
})

it('«Duplicar» del detalle: al crear la copia lleva a la orden NUEVA, no se queda en la original', async () => {
  vi.mocked(getCurrentPurchaseOrder).mockResolvedValue(detalle('SENT'))
  montarDetalle(detalle('SENT'))
  expect(screen.getByTestId('ubicacion')).toHaveTextContent('/inventory/purchase-orders/po1')
  await tocarEnElDetalle('Duplicar')
  await waitFor(() => expect(crear()).toBeEnabled())

  await userEvent.setup().click(crear())
  await waitFor(() => expect(screen.getByTestId('ubicacion')).toHaveTextContent('/wl/venues/tienda/inventory/purchase-orders/po2'))
  expect(screen.queryByRole('button', { name: 'Crear Orden' })).not.toBeInTheDocument()
})
