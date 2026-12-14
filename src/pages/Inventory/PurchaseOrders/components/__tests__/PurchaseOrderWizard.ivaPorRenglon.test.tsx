import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// D8 (hz:b269897f:D8, Task 15a): el asistente de la orden calcula el IVA por renglón con el IVA de compra de cada producto.
// Los textos se leen del español real, así la prueba fija también las llaves de i18n.
vi.mock('react-i18next', async () => {
  const es = (await import('@/locales/es/purchaseOrders.json')).default as Record<string, unknown>
  const buscar = (k: string) => k.split('.').reduce<unknown>((x, p) => (x as Record<string, unknown> | undefined)?.[p], es)
  const t = (k: string, o?: Record<string, unknown>) => {
    const v = k.includes(':') ? undefined : buscar(k)
    return typeof v === 'string' ? v.replace(/{{(\w+)}}/g, (_, n: string) => String(o?.[n] ?? '')) : k
  }
  return { useTranslation: () => ({ t, i18n: { language: 'es' } }) }
})
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venue: { id: 'ven1', name: 'Tienda', timezone: 'America/Mexico_City' }, fullBasePath: '/wl/venues/tienda' }),
}))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'comprador1' } }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true }) }))
vi.mock('@/services/supplier.service', () => ({ supplierService: { getSuppliers: vi.fn(), createSupplier: vi.fn() } }))
vi.mock('@/services/inventory.service', () => ({ rawMaterialsApi: { getAll: vi.fn() }, getRawMaterialPresentations: vi.fn() }))
vi.mock('@/services/menu.service', () => ({ getProducts: vi.fn() }))
const toast = vi.hoisted(() => vi.fn())
// Prueba 3a: mientras `retener.activo`, la escritura del IVA en el formulario espera; así se ve qué enseña la celda en ese hueco.
const retener = vi.hoisted(() => ({ activo: false, pendientes: [] as Array<() => void> }))
vi.mock('react-hook-form', async importOriginal => {
  const real = await importOriginal<typeof import('react-hook-form')>()
  return {
    ...real,
    useForm: ((...args: Parameters<typeof real.useForm>) => {
      const form = real.useForm(...args)
      const original = form.setValue as typeof form.setValue & { retenido?: boolean }
      if (!original.retenido) {
        const envuelto = ((name: string, ...resto: unknown[]) => {
          if (retener.activo && /\.ivaCompra$/.test(name))
            retener.pendientes.push(() => (original as never as (...a: unknown[]) => void)(name, ...resto))
          else (original as never as (...a: unknown[]) => void)(name, ...resto)
        }) as typeof form.setValue & { retenido?: boolean }
        envuelto.retenido = true
        form.setValue = envuelto
      }
      return form
    }) as typeof real.useForm,
  }
})
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/services/purchaseOrder.service', async importOriginal => {
  const real = await importOriginal<typeof import('@/services/purchaseOrder.service')>()
  return {
    ...real,
    getCurrentPurchaseOrder: vi.fn(),
    purchaseOrderService: { ...real.purchaseOrderService, createPurchaseOrder: vi.fn(), updatePurchaseOrder: vi.fn() },
  }
})

import { getRawMaterialPresentations, rawMaterialsApi } from '@/services/inventory.service'
import { getProducts } from '@/services/menu.service'
import { getCurrentPurchaseOrder, purchaseOrderService, type PurchaseOrder } from '@/services/purchaseOrder.service'
import { supplierService } from '@/services/supplier.service'
import type { Product } from '@/types'
import { PurchaseOrderOpening } from '../PurchaseOrderOpening'
import { PurchaseOrderWizard } from '../PurchaseOrderWizard'

const insumo = (id: string, name: string, ivaCompra?: string) => ({ id, name, unit: 'KILOGRAM', ...(ivaCompra && { ivaCompra }) })
const tortilla = (iva = 'IVA_0') => insumo('tortilla', 'Tortilla', iva)
const detergente = insumo('detergente', 'Detergente', 'IVA_16')
const catalogo = (...insumos: object[]) => ({ data: { data: insumos } })
const CLAVE_INSUMOS = ['raw-materials', 'ven1', { active: true }]

function diferida<T>() {
  let resolver!: (v: T) => void
  let rechazar!: (e: unknown) => void
  const promesa = new Promise<T>((res, rej) => {
    resolver = res
    rechazar = rej
  })
  return { promesa, resolver, rechazar }
}

function cliente() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(['suppliers', 'ven1', { active: true }], { data: [{ id: 'sup1', name: 'Proveedor uno' }] })
  return client
}

function abrir(client: QueryClient, props: Partial<Parameters<typeof PurchaseOrderWizard>[0]> = {}) {
  render(
    <QueryClientProvider client={client}>
      <PurchaseOrderWizard open onClose={() => {}} {...props} />
    </QueryClientProvider>,
  )
}

const filas = () => within(screen.getByRole('table')).getAllByRole('row').slice(1)
const resumen = () => within(document.querySelector<HTMLElement>('[data-tour="po-wizard-totals"]')!)
const importeDe = (etiqueta: string) => within(resumen().getByText(etiqueta).parentElement!)
const crear = () => screen.getByRole('button', { name: 'Crear Orden' })
const borrador = () => screen.getByRole('button', { name: 'Guardar como Borrador' })

async function elegirProveedor(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: 'Seleccionar proveedor' }))
  await user.click(await screen.findByRole('option', { name: 'Proveedor uno' }))
}
async function elegirArticulo(user: ReturnType<typeof userEvent.setup>, fila: number, nombre: RegExp) {
  await user.click(within(filas()[fila]).getByRole('combobox'))
  await user.click(await screen.findByRole('option', { name: nombre }))
}
function capturar(fila: number, cantidad: string, precio: string) {
  fireEvent.change(within(filas()[fila]).getByPlaceholderText('0'), { target: { value: cantidad } })
  fireEvent.change(within(filas()[fila]).getByPlaceholderText('0.00'), { target: { value: precio } })
}
const enviado = () => vi.mocked(purchaseOrderService.createPurchaseOrder).mock.lastCall![1]

/** Una orden guardada por renglón: la tortilla se compró al 0 % y el DUEÑO la cambió después a 16 %. */
const ordenPorRenglon = (extra: object = {}) =>
  ({
    id: 'po1',
    status: 'DRAFT',
    supplierId: 'sup1',
    orderDate: '2026-12-08T12:00:00.000Z',
    updatedAt: '2026-12-08T18:00:00.000Z',
    taxRate: 0.08,
    commissionRate: 0,
    subtotal: '200',
    taxAmount: '16',
    commission: '0',
    total: '216',
    notes: '',
    ivaPorRenglon: true,
    items: [
      {
        id: 'linea-tortilla',
        rawMaterialId: 'tortilla',
        rawMaterial: tortilla('IVA_16'),
        ivaCompra: 'IVA_0',
        quantityOrdered: '1',
        unitPrice: '100',
        unit: 'KILOGRAM',
        total: '100',
      },
      {
        id: 'linea-detergente',
        rawMaterialId: 'detergente',
        rawMaterial: detergente,
        ivaCompra: 'IVA_16',
        quantityOrdered: '1',
        unitPrice: '100',
        unit: 'KILOGRAM',
        total: '100',
      },
    ],
    ...extra,
  }) as unknown as PurchaseOrder

describe('Orden de compra: IVA por renglón (D8)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(supplierService.getSuppliers).mockResolvedValue({ data: [{ id: 'sup1', name: 'Proveedor uno' }] } as never)
    vi.mocked(rawMaterialsApi.getAll).mockResolvedValue(catalogo(tortilla(), detergente) as never)
    vi.mocked(getRawMaterialPresentations).mockResolvedValue([])
    vi.mocked(getProducts).mockResolvedValue([])
    vi.mocked(purchaseOrderService.createPurchaseOrder).mockResolvedValue({ data: { id: 'po2', orderNumber: 'OC-2' } } as never)
    vi.mocked(purchaseOrderService.updatePurchaseOrder).mockResolvedValue({ data: { id: 'po1' } } as never)
  })

  it('orden nueva: cada renglón enseña su IVA, el resumen dice «IVA estimado» y «Total estimado», y se manda ivaCompra en todos', async () => {
    const user = userEvent.setup()
    abrir(cliente())
    await elegirProveedor(user)
    await waitFor(() => expect(rawMaterialsApi.getAll).toHaveBeenCalled())
    await elegirArticulo(user, 0, /Tortilla/)
    capturar(0, '1', '100')
    await user.click(screen.getByRole('button', { name: 'Agregar producto o insumo' }))
    await elegirArticulo(user, 1, /Detergente/)
    capturar(1, '1', '100')

    expect(within(filas()[0]).getByText('Tasa 0 %')).toBeInTheDocument()
    expect(within(filas()[1]).getByText('16 %')).toBeInTheDocument()
    // D13 (hz:e0204fcf): la tasa no se parte en dos renglones cuando la columna queda angosta.
    expect(within(filas()[1]).getByText('16 %')).toHaveClass('whitespace-nowrap')
    expect(importeDe('IVA estimado').getByText('$16.00')).toBeInTheDocument()
    expect(importeDe('Total estimado').getByText('$216.00')).toBeInTheDocument()
    expect(screen.queryByText('Añadir impuesto')).not.toBeInTheDocument()

    await user.click(crear())
    await waitFor(() => expect(purchaseOrderService.createPurchaseOrder).toHaveBeenCalledTimes(1))
    expect(enviado().items.map(i => [i.rawMaterialId, i.ivaCompra])).toEqual([
      ['tortilla', 'IVA_0'],
      ['detergente', 'IVA_16'],
    ])
    expect(enviado().taxRate).toBe(0.08)
  })

  it('un renglón cuyo IVA todavía no llega dice «IVA…» y apaga los dos botones de guardar (catálogo lento)', async () => {
    const lento = diferida<unknown>()
    vi.mocked(rawMaterialsApi.getAll).mockReturnValue(lento.promesa as never)
    abrir(cliente(), {
      mode: 'create',
      duplicateFrom: {
        id: 'po1',
        supplierId: 'sup1',
        taxRate: 0,
        commissionRate: 0,
        items: [
          {
            rawMaterialId: 'tortilla',
            rawMaterial: insumo('tortilla', 'Tortilla'),
            quantityOrdered: '1',
            unitPrice: '100',
            unit: 'KILOGRAM',
          },
        ],
      },
    })
    expect(await within(filas()[0]).findByText('IVA…')).toBeInTheDocument()
    expect(crear()).toBeDisabled()
    expect(borrador()).toBeDisabled()

    await act(async () => lento.resolver(catalogo(tortilla())))
    expect(await within(filas()[0]).findByText('Tasa 0 %')).toBeInTheDocument()
    expect(crear()).toBeEnabled()
    expect(borrador()).toBeEnabled()
  })

  it('editar una orden por renglón relee la orden y usa el IVA VIGENTE de cada producto; un renglón agregado toma el del catálogo', async () => {
    const user = userEvent.setup()
    vi.mocked(getCurrentPurchaseOrder).mockResolvedValue(ordenPorRenglon())
    vi.mocked(rawMaterialsApi.getAll).mockResolvedValue(
      catalogo(tortilla('IVA_16'), detergente, insumo('jabon', 'Jabón', 'IVA_0')) as never,
    )
    render(
      <QueryClientProvider client={cliente()}>
        <PurchaseOrderOpening target={{ venueId: 'ven1', orderId: 'po1' }} title="Abriendo" onClose={() => {}} canEdit={() => true}>
          {(order, operationId) => (
            <PurchaseOrderWizard open mode="edit" purchaseOrder={order} operationId={operationId} onClose={() => {}} />
          )}
        </PurchaseOrderOpening>
      </QueryClientProvider>,
    )
    expect(await within((await screen.findAllByRole('row'))[1]).findByText('16 %')).toBeInTheDocument()
    expect(getCurrentPurchaseOrder).toHaveBeenCalledWith('ven1', 'po1')
    expect(within(filas()[1]).getByText('16 %')).toBeInTheDocument()
    expect(importeDe('IVA estimado').getByText('$32.00')).toBeInTheDocument()
    expect(importeDe('Total estimado').getByText('$232.00')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Agregar producto o insumo' }))
    await elegirArticulo(user, 2, /Jabón/)
    capturar(2, '1', '50')
    expect(within(filas()[2]).getByText('Tasa 0 %')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(purchaseOrderService.updatePurchaseOrder).toHaveBeenCalledTimes(1))
    const dto = vi.mocked(purchaseOrderService.updatePurchaseOrder).mock.calls[0][2]
    expect(dto.items!.map(i => i.ivaCompra)).toEqual(['IVA_16', 'IVA_16', 'IVA_0'])
    expect(dto.taxRate).toBe(0.128) // 32 de IVA sobre 250
  })

  it('con el catálogo viejo en caché, el renglón espera la respuesta fresca: «IVA…» y «Crear Orden» apagado; al llegar, «Tasa 0 %» y $100', async () => {
    const user = userEvent.setup()
    const client = cliente()
    client.setQueryData(CLAVE_INSUMOS, catalogo(tortilla('IVA_16')).data)
    const lento = diferida<unknown>()
    vi.mocked(rawMaterialsApi.getAll).mockReturnValue(lento.promesa as never)
    abrir(client)
    await elegirArticulo(user, 0, /Tortilla/)
    capturar(0, '1', '100')
    expect(within(filas()[0]).getByText('IVA…')).toBeInTheDocument()
    expect(crear()).toBeDisabled()

    await act(async () => lento.resolver(catalogo(tortilla('IVA_0'))))
    expect(await within(filas()[0]).findByText('Tasa 0 %')).toBeInTheDocument()
    expect(importeDe('IVA estimado').getByText('$0.00')).toBeInTheDocument()
    expect(importeDe('Total estimado').getByText('$100.00')).toBeInTheDocument()
    expect(crear()).toBeEnabled()
  })

  it('un producto que ya no viene en el catálogo fresco lo dice con la captura intacta, y el guardado sigue apagado', async () => {
    const user = userEvent.setup()
    const client = cliente()
    client.setQueryData(CLAVE_INSUMOS, catalogo(tortilla(), insumo('salsa', 'Salsa', 'IVA_16')).data)
    const lento = diferida<unknown>()
    vi.mocked(rawMaterialsApi.getAll).mockReturnValue(lento.promesa as never)
    abrir(client)
    await elegirArticulo(user, 0, /Salsa/)
    capturar(0, '3', '40')

    await act(async () => lento.resolver(catalogo(tortilla()))) // el DUEÑO la desactivó
    expect(await within(filas()[0]).findByText('Este insumo ya no está activo: cámbialo o quítalo')).toBeInTheDocument()
    expect(screen.queryByText('IVA…')).not.toBeInTheDocument()
    expect(within(filas()[0]).getByPlaceholderText('0')).toHaveValue('3')
    expect(within(filas()[0]).getByPlaceholderText('0.00')).toHaveValue('40')
    expect(crear()).toBeDisabled()
    expect(borrador()).toBeDisabled()
  })

  it('si el catálogo no se pudo leer, dice «No se pudo leer el catálogo» con «Reintentar», y el guardado sigue apagado', async () => {
    const user = userEvent.setup()
    const client = cliente()
    client.setQueryData(CLAVE_INSUMOS, catalogo(tortilla('IVA_16')).data)
    const falla = diferida<unknown>()
    vi.mocked(rawMaterialsApi.getAll).mockReturnValueOnce(falla.promesa as never)
    abrir(client)
    await elegirArticulo(user, 0, /Tortilla/)
    capturar(0, '1', '100')

    await act(async () => falla.rechazar(new Error('Network Error')))
    expect(await within(filas()[0]).findByText('No se pudo leer el catálogo')).toBeInTheDocument()
    expect(screen.queryByText('IVA…')).not.toBeInTheDocument()
    expect(crear()).toBeDisabled()
    expect(borrador()).toBeDisabled()

    vi.mocked(rawMaterialsApi.getAll).mockResolvedValue(catalogo(tortilla('IVA_0')) as never)
    await user.click(within(filas()[0]).getByRole('button', { name: 'Reintentar' }))
    expect(await within(filas()[0]).findByText('Tasa 0 %')).toBeInTheDocument()
    expect(crear()).toBeEnabled()
  })

  it('editar un borrador por renglón y cambiar su único producto mientras el catálogo tarda: «Guardar» apagado y no sale ningún PUT', async () => {
    const user = userEvent.setup()
    const client = cliente()
    client.setQueryData(CLAVE_INSUMOS, catalogo(tortilla(), detergente).data)
    vi.mocked(rawMaterialsApi.getAll).mockReturnValue(new Promise(() => {}) as never)
    abrir(client, { mode: 'edit', purchaseOrder: ordenPorRenglon({ items: [ordenPorRenglon().items[0]] }) })
    expect(await within(filas()[0]).findByText('16 %')).toBeInTheDocument()

    await elegirArticulo(user, 0, /Detergente/)
    expect(within(filas()[0]).getByText('IVA…')).toBeInTheDocument()
    const guardar = screen.getByRole('button', { name: 'Guardar' })
    expect(guardar).toBeDisabled()
    fireEvent.click(guardar)
    expect(purchaseOrderService.updatePurchaseOrder).not.toHaveBeenCalled()
  })

  it.each(['individual', 'familia'] as const)(
    'cambiar el producto de una fila (%s) de la tortilla (tasa 0) a uno de 16 por ciento cambia su IVA y lo manda',
    async caso => {
      const user = userEvent.setup()
      vi.mocked(getProducts).mockResolvedValue(
        ['chica', 'grande'].map((talla, index) => ({
          id: `playera-${talla}`,
          name: `Playera ${talla}`,
          trackInventory: true,
          unit: 'UNIT',
          ivaTratamiento: 'IVA_16',
          productGroupId: 'g1',
          productGroupName: 'Playera',
          variantOptions: [{ name: 'Talla', value: talla, namePosition: 0, valuePosition: index }],
        })) as unknown as Product[],
      )
      abrir(cliente())
      await elegirProveedor(user)
      await waitFor(() => expect(getProducts).toHaveBeenCalled())
      await elegirArticulo(user, 0, /Tortilla/)
      capturar(0, '1', '100')
      expect(within(filas()[0]).getByText('Tasa 0 %')).toBeInTheDocument()

      await elegirArticulo(user, 0, caso === 'individual' ? /Detergente/ : /selector.todaLaFamilia/)
      expect(within(filas()[0]).getByText('16 %')).toBeInTheDocument()
      if (caso === 'familia') {
        expect(within(filas()[1]).getByText('16 %')).toBeInTheDocument()
        capturar(1, '1', '100')
      }
      await user.click(crear())
      await waitFor(() => expect(purchaseOrderService.createPurchaseOrder).toHaveBeenCalledTimes(1))
      expect(enviado().items.map(i => i.ivaCompra)).toEqual(caso === 'individual' ? ['IVA_16'] : ['IVA_16', 'IVA_16'])
    },
  )

  it('cambiar sólo la presentación conserva el IVA con que entró el renglón, aunque el catálogo ya diga otro', async () => {
    const user = userEvent.setup()
    const client = cliente()
    vi.mocked(getRawMaterialPresentations).mockResolvedValue([{ name: 'Paquete', factorToBase: '10' }] as never)
    abrir(client)
    await elegirProveedor(user)
    await waitFor(() => expect(rawMaterialsApi.getAll).toHaveBeenCalled())
    await elegirArticulo(user, 0, /Tortilla/)
    capturar(0, '1', '100')
    expect(within(filas()[0]).getByText('Tasa 0 %')).toBeInTheDocument()

    vi.mocked(rawMaterialsApi.getAll).mockResolvedValue(catalogo(tortilla('IVA_16'), detergente) as never)
    await act(async () => client.invalidateQueries({ queryKey: ['raw-materials'] }))
    await waitFor(() => expect(rawMaterialsApi.getAll).toHaveBeenCalledTimes(2))
    await user.click(await screen.findByRole('button', { name: 'Unidad de compra' }))
    await user.click(await screen.findByRole('menuitemradio', { name: 'Paquete' }))
    expect(within(filas()[0]).getByText('Tasa 0 %')).toBeInTheDocument()

    await user.click(crear())
    await waitFor(() => expect(purchaseOrderService.createPurchaseOrder).toHaveBeenCalledTimes(1))
    expect(enviado().items[0]).toMatchObject({ presentationName: 'Paquete', ivaCompra: 'IVA_0' })
  })

  it('el IVA se fija al entrar: tras «ya existe una orden igual» y un catálogo con la tortilla en 16 %, el segundo POST manda IVA_0', async () => {
    const user = userEvent.setup()
    const client = cliente()
    vi.mocked(purchaseOrderService.createPurchaseOrder)
      .mockRejectedValueOnce({
        response: { status: 409, data: { code: 'PURCHASE_ORDER_DUPLICATE', details: { id: 'po1', orderNumber: 'OC-1' } } },
      })
      .mockResolvedValueOnce({ data: { id: 'po2', orderNumber: 'OC-2' } } as never)
    abrir(client)
    await elegirProveedor(user)
    await waitFor(() => expect(rawMaterialsApi.getAll).toHaveBeenCalled())
    await elegirArticulo(user, 0, /Tortilla/)
    capturar(0, '1', '100')
    await user.click(crear())
    const otraVez = await screen.findByRole('button', { name: 'Sí, crear otra' })

    vi.mocked(rawMaterialsApi.getAll).mockResolvedValue(catalogo(tortilla('IVA_16'), detergente) as never)
    await act(async () => client.invalidateQueries({ queryKey: ['raw-materials'] }))
    await waitFor(() => expect(rawMaterialsApi.getAll).toHaveBeenCalledTimes(2))
    await user.click(otraVez)

    await waitFor(() => expect(purchaseOrderService.createPurchaseOrder).toHaveBeenCalledTimes(2))
    const [primero, segundo] = vi.mocked(purchaseOrderService.createPurchaseOrder).mock.calls.map(c => c[1])
    expect(primero.items[0].ivaCompra).toBe('IVA_0')
    expect(segundo.items[0].ivaCompra).toBe('IVA_0')
    expect(segundo.taxRate).toBe(0)
  })

  it('«Editar» de una orden en cabecera ($100 al 0 %, el insumo hoy en 16 %) enseña $100 y no manda ivaCompra', async () => {
    const user = userEvent.setup()
    vi.mocked(rawMaterialsApi.getAll).mockResolvedValue(catalogo(tortilla('IVA_16')) as never)
    abrir(cliente(), {
      mode: 'edit',
      purchaseOrder: ordenPorRenglon({
        ivaPorRenglon: false,
        taxRate: 0,
        subtotal: '100',
        taxAmount: '0',
        total: '100',
        items: [{ ...ordenPorRenglon().items[0], ivaCompra: null }],
      }),
    })
    await waitFor(() => expect(importeDe('Total').getByText('$100.00')).toBeInTheDocument())
    expect(screen.queryByText('IVA estimado')).not.toBeInTheDocument()
    expect(screen.queryByText('16 %')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(purchaseOrderService.updatePurchaseOrder).toHaveBeenCalledTimes(1))
    const dto = vi.mocked(purchaseOrderService.updatePurchaseOrder).mock.calls[0][2]
    expect(dto.items![0]).not.toHaveProperty('ivaCompra')
    expect(dto.taxRate).toBe(0)
  })

  // --- Task 15b: arreglos de la revisión de 15a ---
  const duplicado = (renglon: object) => ({
    id: 'po1',
    supplierId: 'sup1',
    taxRate: 0,
    commissionRate: 0,
    items: [{ quantityOrdered: '1', unitPrice: '100', unit: 'KILOGRAM', ...renglon }],
  })

  it('(a) el producto ya está en el catálogo fresco pero su IVA aún no se escribe en el renglón: la celda dice «IVA…» y no el valor', async () => {
    const lento = diferida<unknown>()
    vi.mocked(rawMaterialsApi.getAll).mockReturnValue(lento.promesa as never)
    abrir(cliente(), {
      mode: 'create',
      duplicateFrom: duplicado({ rawMaterialId: 'tortilla', rawMaterial: insumo('tortilla', 'Tortilla') }),
    })
    expect(await within(filas()[0]).findByText('IVA…')).toBeInTheDocument()

    retener.activo = true
    try {
      await act(async () => lento.resolver(catalogo(tortilla())))
      await waitFor(() => expect(retener.pendientes.length).toBeGreaterThan(0))
      expect(within(filas()[0]).getByText('IVA…')).toBeInTheDocument()
      expect(within(filas()[0]).queryByText('Tasa 0 %')).not.toBeInTheDocument()
      expect(crear()).toBeDisabled()
    } finally {
      retener.activo = false
    }
    await act(async () => retener.pendientes.splice(0).forEach(escribir => escribir()))
    expect(await within(filas()[0]).findByText('Tasa 0 %')).toBeInTheDocument()
    expect(crear()).toBeEnabled()
  })

  it('(b) mientras «Reintentar» vuelve a leer el catálogo, la celda dice «IVA…» y no el texto del error viejo', async () => {
    const user = userEvent.setup()
    const client = cliente()
    client.setQueryData(CLAVE_INSUMOS, catalogo(tortilla('IVA_16')).data)
    vi.mocked(rawMaterialsApi.getAll).mockRejectedValueOnce(new Error('Network Error'))
    abrir(client)
    await elegirArticulo(user, 0, /Tortilla/)
    capturar(0, '1', '100')
    expect(await within(filas()[0]).findByText('No se pudo leer el catálogo')).toBeInTheDocument()

    const lectura = diferida<unknown>()
    vi.mocked(rawMaterialsApi.getAll).mockReturnValue(lectura.promesa as never)
    await user.click(within(filas()[0]).getByRole('button', { name: 'Reintentar' }))
    expect(await within(filas()[0]).findByText('IVA…')).toBeInTheDocument()
    expect(screen.queryByText('No se pudo leer el catálogo')).not.toBeInTheDocument()

    await act(async () => lectura.resolver(catalogo(tortilla('IVA_0'))))
    expect(await within(filas()[0]).findByText('Tasa 0 %')).toBeInTheDocument()
  })

  it('(c) un renglón de MERCANCÍA cuyo IVA no se puede saber dice «Este producto ya no está activo…»; el de insumo conserva «Este insumo…»', async () => {
    abrir(cliente(), {
      mode: 'create',
      duplicateFrom: duplicado({ productId: 'playera', product: { id: 'playera', name: 'Playera', unit: 'UNIT' }, unit: 'UNIT' }),
    })
    expect(await within(filas()[0]).findByText('Este producto o insumo ya no está activo: cámbialo o quítalo')).toBeInTheDocument()
    expect(screen.queryByText('Este insumo ya no está activo: cámbialo o quítalo')).not.toBeInTheDocument()
    expect(crear()).toBeDisabled()
  })

  it('duplicar toma el IVA vigente del detalle cuando el insumo sigue en el catálogo de activos', async () => {
    vi.mocked(rawMaterialsApi.getAll).mockResolvedValue(catalogo(tortilla(), insumo('sal', 'Sal', 'IVA_16')) as never)
    abrir(cliente(), {
      mode: 'create',
      duplicateFrom: duplicado({ rawMaterialId: 'sal', rawMaterial: insumo('sal', 'Sal', 'EXENTO') }),
    })
    await waitFor(() => expect(vi.mocked(rawMaterialsApi.getAll)).toHaveBeenCalled())
    expect(await within(filas()[0]).findByText('Exento')).toBeInTheDocument()
    expect(screen.queryByText('IVA…')).not.toBeInTheDocument()
    await waitFor(() => expect(crear()).toBeEnabled())
  })

  it('D2: duplicar con un insumo que ya no viene en el catálogo fresco dice «Este insumo ya no está activo…» y apaga «Crear Orden», aunque el detalle traiga su IVA', async () => {
    const lento = diferida<unknown>()
    vi.mocked(rawMaterialsApi.getAll).mockReturnValue(lento.promesa as never)
    abrir(cliente(), {
      mode: 'create',
      duplicateFrom: duplicado({ rawMaterialId: 'sal', rawMaterial: insumo('sal', 'Sal', 'EXENTO') }),
    })
    await act(async () => lento.resolver(catalogo(tortilla()))) // el DUEÑO desactivó la sal
    expect(await within(filas()[0]).findByText('Este insumo ya no está activo: cámbialo o quítalo')).toBeInTheDocument()
    expect(within(filas()[0]).queryByText('Exento')).not.toBeInTheDocument()
    expect(crear()).toBeDisabled()
  })

  // D2: con el IVA ya escrito desde el detalle, «Duplicar» no deja crear hasta que el catálogo fresco diga si el insumo sigue activo.
  it.each([
    ['sigue en el catálogo', () => catalogo(tortilla(), insumo('sal', 'Sal', 'IVA_16')), 'Exento', true],
    ['ya no viene', () => catalogo(tortilla()), 'Este insumo ya no está activo: cámbialo o quítalo', false],
  ] as const)(
    'D2: duplicar con el catálogo en camino dice «IVA…» y apaga «Crear Orden»; al llegar, el insumo %s',
    async (_caso, llega, texto, prende) => {
      const lento = diferida<unknown>()
      vi.mocked(rawMaterialsApi.getAll).mockReturnValue(lento.promesa as never)
      abrir(cliente(), {
        mode: 'create',
        duplicateFrom: duplicado({ rawMaterialId: 'sal', rawMaterial: insumo('sal', 'Sal', 'EXENTO') }),
      })
      expect(await within(filas()[0]).findByText('IVA…')).toBeInTheDocument()
      expect(within(filas()[0]).queryByText('Exento')).not.toBeInTheDocument()
      expect(crear()).toBeDisabled()

      await act(async () => lento.resolver(llega()))
      expect(await within(filas()[0]).findByText(texto)).toBeInTheDocument()
      if (prende) await waitFor(() => expect(crear()).toBeEnabled())
      else expect(crear()).toBeDisabled()
    },
  )

  // R2-2 (Codex código r2): «Sí, crear otra» se apaga con el mismo estado que los botones de guardar.
  it('R2-2: tras «ya existe una orden igual», si el catálogo se relee sin el insumo, «Sí, crear otra» se apaga y no se manda nada', async () => {
    const user = userEvent.setup()
    const client = cliente()
    vi.mocked(rawMaterialsApi.getAll).mockResolvedValue(catalogo(tortilla(), insumo('sal', 'Sal', 'IVA_16')) as never)
    vi.mocked(purchaseOrderService.createPurchaseOrder).mockRejectedValueOnce({
      response: { status: 409, data: { code: 'PURCHASE_ORDER_DUPLICATE', details: { id: 'po1', orderNumber: 'OC-1' } } },
    })
    abrir(client, { mode: 'create', duplicateFrom: duplicado({ rawMaterialId: 'sal', rawMaterial: insumo('sal', 'Sal', 'EXENTO') }) })
    await waitFor(() => expect(crear()).toBeEnabled())
    await user.click(crear())
    const otraVez = await screen.findByRole('button', { name: 'Sí, crear otra' })
    expect(otraVez).toBeEnabled()

    vi.mocked(rawMaterialsApi.getAll).mockResolvedValue(catalogo(tortilla()) as never) // el DUEÑO desactivó la sal
    await act(async () => client.invalidateQueries({ queryKey: ['raw-materials'] }))
    expect(await within(filas()[0]).findByText('Este insumo ya no está activo: cámbialo o quítalo')).toBeInTheDocument()
    expect(otraVez).toBeDisabled()
    await user.click(otraVez)
    expect(purchaseOrderService.createPurchaseOrder).toHaveBeenCalledTimes(1)
  })

  // R2-3 (Codex código r2): sin permiso de leer el menú (403), «Duplicar» toma el IVA de la mercancía del detalle, como al editar.
  const playera = {
    productId: 'playera',
    product: { id: 'playera', name: 'Playera', unit: 'UNIT', ivaCompraTraducido: 'IVA_16' },
    unit: 'UNIT',
  }
  it('R2-3: duplicar mercancía con el menú en 403 enseña el IVA del detalle y deja crear la orden', async () => {
    const user = userEvent.setup()
    vi.mocked(getProducts).mockRejectedValue({ response: { status: 403, data: {} } })
    abrir(cliente(), { mode: 'create', duplicateFrom: duplicado(playera) })
    expect(await within(filas()[0]).findByText('16 %')).toBeInTheDocument()
    expect(screen.queryByText('No se pudo leer el catálogo')).not.toBeInTheDocument()
    expect(getProducts).toHaveBeenCalledTimes(1) // un 403 no se reintenta
    await waitFor(() => expect(crear()).toBeEnabled())
    await user.click(crear())
    await waitFor(() => expect(purchaseOrderService.createPurchaseOrder).toHaveBeenCalledTimes(1))
    expect(enviado().items[0]).toMatchObject({ productId: 'playera', ivaCompra: 'IVA_16' })
  })

  it('R2-3: con cualquier otro error del menú (500), la mercancía duplicada sigue en «No se pudo leer el catálogo» y no se crea', async () => {
    vi.mocked(getProducts).mockRejectedValue({ response: { status: 500, data: {} } })
    const client = cliente()
    client.setQueryDefaults(['productos-comprables'], { retryDelay: 1 }) // un 500 sí se reintenta (3 veces): sin esperar segundos
    abrir(client, { mode: 'create', duplicateFrom: duplicado(playera) })
    expect(await within(filas()[0]).findByText('No se pudo leer el catálogo')).toBeInTheDocument()
    expect(getProducts).toHaveBeenCalledTimes(4)
    expect(within(filas()[0]).queryByText('16 %')).not.toBeInTheDocument()
    expect(crear()).toBeDisabled()
  })

  it('D2: al EDITAR, un insumo que ya no viene en el catálogo conserva el IVA del detalle (no se marca inactivo)', async () => {
    vi.mocked(getCurrentPurchaseOrder).mockResolvedValue(ordenPorRenglon())
    vi.mocked(rawMaterialsApi.getAll).mockResolvedValue(catalogo(detergente) as never) // la tortilla ya no está activa
    abrir(cliente(), { mode: 'edit', purchaseOrder: ordenPorRenglon() })
    await waitFor(() => expect(vi.mocked(rawMaterialsApi.getAll)).toHaveBeenCalled())
    expect(await within(filas()[0]).findByText('16 %')).toBeInTheDocument()
    expect(screen.queryByText('Este insumo ya no está activo: cámbialo o quítalo')).not.toBeInTheDocument()
  })

  // --- Task 16: los dos textos de «Editar tarifas» y del conflicto en una orden por renglón ---
  it('editar una orden por renglón: la ayuda dice que el IVA sale de cada renglón y que «Editar tarifas» cambia la comisión', async () => {
    abrir(cliente(), { mode: 'edit', purchaseOrder: ordenPorRenglon() })
    expect(await screen.findByText('IVA estimado')).toBeInTheDocument()
    expect(screen.getByText('El IVA sale de cada renglón. Para cambiar la comisión, usa «Editar tarifas» en la orden.')).toBeInTheDocument()
    expect(screen.queryByText(/cambiar el impuesto o la comisión/)).not.toBeInTheDocument()
  })

  it('editar una orden por renglón ya no editable: sigue el aviso de que impuesto y comisión no se pueden cambiar', async () => {
    abrir(cliente(), { mode: 'edit', purchaseOrder: ordenPorRenglon({ status: 'REJECTED' }) })
    expect(await screen.findByText('El impuesto y la comisión de esta orden ya no se pueden cambiar.')).toBeInTheDocument()
    expect(screen.queryByText(/usa «Editar tarifas»/)).not.toBeInTheDocument()
  })

  it('el aviso de «cambió mientras la editabas» no presenta la tasa mezclada de una orden por renglón como un IVA real', async () => {
    const user = userEvent.setup()
    vi.mocked(purchaseOrderService.updatePurchaseOrder).mockRejectedValue({
      response: {
        status: 409,
        data: { code: 'PURCHASE_ORDER_CHANGED', message: 'La orden cambió mientras la editabas; ábrela de nuevo.' },
      },
    })
    vi.mocked(getCurrentPurchaseOrder).mockResolvedValue(ordenPorRenglon({ orderNumber: 'OC-1', taxRate: 0.128, commissionRate: 0.05 }))
    abrir(cliente(), { mode: 'edit', purchaseOrder: ordenPorRenglon() })
    await screen.findByText('IVA estimado')
    await user.click(screen.getByRole('button', { name: 'Guardar' }))
    const aviso = await screen.findByText(/Versión vigente de OC-1/)
    expect(aviso).toHaveTextContent('IVA por renglón · Comisión 5 %')
    expect(aviso).not.toHaveTextContent('12.8')
  })

  it('el aviso de «cambió mientras la editabas» de una orden en cabecera sigue diciendo su IVA', async () => {
    const user = userEvent.setup()
    vi.mocked(purchaseOrderService.updatePurchaseOrder).mockRejectedValue({
      response: {
        status: 409,
        data: { code: 'PURCHASE_ORDER_CHANGED', message: 'La orden cambió mientras la editabas; ábrela de nuevo.' },
      },
    })
    const cabecera = ordenPorRenglon({ ivaPorRenglon: false, taxRate: 0.16, items: [{ ...ordenPorRenglon().items[0], ivaCompra: null }] })
    vi.mocked(getCurrentPurchaseOrder).mockResolvedValue({ ...cabecera, orderNumber: 'OC-1' } as PurchaseOrder)
    abrir(cliente(), { mode: 'edit', purchaseOrder: cabecera })
    await screen.findByText('IVA (16%)')
    await user.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(await screen.findByText(/Versión vigente de OC-1/)).toHaveTextContent('IVA 16 % · Comisión 0 %')
  })
})
