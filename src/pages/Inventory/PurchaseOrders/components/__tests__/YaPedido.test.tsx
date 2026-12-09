import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// D54 (hz:77bc0e80:D54): el aviso «Ya pedido: 30 kg en la orden OC-12 · Enviada» bajo cada renglón del asistente.
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, o?: Record<string, unknown>) => (o ? `${k} ${JSON.stringify(o)}` : k),
    i18n: { language: 'es' },
  }),
}))
vi.mock('@/services/purchaseOrder.service', async importOriginal => ({
  ...(await importOriginal<typeof import('@/services/purchaseOrder.service')>()),
  purchaseOrderService: { getOnOrder: vi.fn() },
}))

import { purchaseOrderService, PurchaseOrderStatus, Unit, type ArticuloYaPedido } from '@/services/purchaseOrder.service'
import { AvisoYaPedido, useYaPedido } from '../YaPedido'

const getOnOrder = vi.mocked(purchaseOrderService.getOnOrder)
type Renglon = { rawMaterialId?: string; productId?: string }

const orden = (id: string, extra: Partial<ArticuloYaPedido['ordenes'][number]> = {}): ArticuloYaPedido['ordenes'][number] => ({
  id,
  orderNumber: `OC-${id}`,
  status: PurchaseOrderStatus.SENT,
  pendiente: 30,
  unit: Unit.KILOGRAM,
  presentationName: null,
  ...extra,
})

function Renglones({ items, excludeOrderId }: { items: Renglon[]; excludeOrderId?: string }) {
  const yaPedido = useYaPedido('ven1', items, excludeOrderId)
  return (
    <ul>
      {items.map((item, i) => (
        <li key={i} data-testid={`renglon-${i}`}>
          <AvisoYaPedido pedido={yaPedido(item)} orderBasePath="/venues/tienda/inventory/purchase-orders" />
        </li>
      ))}
    </ul>
  )
}

function pintar(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const envoltura = (hijo: ReactNode) => <QueryClientProvider client={client}>{hijo}</QueryClientProvider>
  const vista = render(envoltura(ui))
  return { ...vista, repintar: (otro: ReactNode) => vista.rerender(envoltura(otro)), client }
}

beforeEach(() => {
  getOnOrder.mockReset()
})

describe('D54 · aviso de lo ya pedido en otras órdenes abiertas', () => {
  it('🔴 dice cuánto falta, en qué orden y su estado, con «Ver orden» en otra pestaña (no pierde lo capturado)', async () => {
    getOnOrder.mockResolvedValue([{ rawMaterialId: 'cafe', productId: null, totalDeOrdenes: 1, ordenes: [orden('12')] }] as never)

    pintar(<Renglones items={[{ rawMaterialId: 'cafe' }, { rawMaterialId: 'leche' }]} />)

    const aviso = await screen.findByRole('status')
    expect(screen.getByTestId('renglon-0')).toContainElement(aviso)
    expect(aviso).toHaveTextContent('onOrder.line')
    expect(aviso).toHaveTextContent('"quantity":"30"')
    expect(aviso).toHaveTextContent('"folio":"OC-12"')
    expect(aviso).toHaveTextContent('"status":"statuses.SENT"')
    const liga = screen.getByRole('link', { name: 'onOrder.viewOrder' })
    expect(liga).toHaveAttribute('href', '/venues/tienda/inventory/purchase-orders/12')
    expect(liga).toHaveAttribute('target', '_blank')
    expect(screen.getByTestId('renglon-1')).toBeEmptyDOMElement()
  })

  it('pregunta una sola vez por artículo repetido, separa insumos de productos y no avisa de la orden que se edita', async () => {
    getOnOrder.mockResolvedValue([] as never)

    pintar(
      <Renglones
        items={[{ rawMaterialId: 'cafe' }, { rawMaterialId: 'cafe' }, { productId: 'refresco' }, { rawMaterialId: '' }]}
        excludeOrderId="orden-abierta"
      />,
    )

    await waitFor(() => expect(getOnOrder).toHaveBeenCalledTimes(1))
    expect(getOnOrder.mock.calls[0][0]).toBe('ven1')
    expect(getOnOrder.mock.calls[0][1]).toEqual({ rawMaterialIds: ['cafe'], productIds: ['refresco'], excludeOrderId: 'orden-abierta' })
  })

  it('sin artículos elegidos no pregunta nada', async () => {
    pintar(<Renglones items={[{ rawMaterialId: '' }]} />)
    await new Promise(r => setTimeout(r, 20))
    expect(getOnOrder).not.toHaveBeenCalled()
  })

  it('🔴 con más de 100 artículos pregunta por lotes y ninguno se queda sin aviso', async () => {
    const items = Array.from({ length: 130 }, (_, k) => ({ rawMaterialId: `rm${String(k).padStart(3, '0')}` }))
    getOnOrder.mockImplementation(async (_venue, filtro) =>
      (filtro.rawMaterialIds ?? []).map(id => ({ rawMaterialId: id, productId: null, totalDeOrdenes: 1, ordenes: [orden(id)] })),
    )

    pintar(<Renglones items={items} />)

    await waitFor(() => expect(screen.getAllByRole('status')).toHaveLength(130))
    expect(getOnOrder).toHaveBeenCalledTimes(2)
    for (const [, filtro] of getOnOrder.mock.calls) {
      expect((filtro.rawMaterialIds?.length ?? 0) + (filtro.productIds?.length ?? 0)).toBeLessThanOrEqual(100)
    }
  })

  it('cada unidad en su renglón (presentación incluida) y «y N órdenes más» cuando hay más de las que se enseñan', async () => {
    getOnOrder.mockResolvedValue([
      {
        rawMaterialId: 'cafe',
        productId: null,
        totalDeOrdenes: 4,
        ordenes: [
          orden('12'),
          orden('12', { pendiente: 2.5, unit: Unit.PIECE, presentationName: 'Caja' }),
          orden('13', { status: PurchaseOrderStatus.DRAFT }),
        ],
      },
    ] as never)

    pintar(<Renglones items={[{ rawMaterialId: 'cafe' }]} />)

    const aviso = await screen.findByRole('status')
    expect(aviso).toHaveTextContent('"quantity":"2.5","unit":"Caja"')
    expect(aviso).toHaveTextContent('"status":"statuses.DRAFT"')
    expect(aviso).toHaveTextContent('onOrder.more {"count":2}')
    expect(screen.getAllByRole('link', { name: 'onOrder.viewOrder' })).toHaveLength(3)
  })

  it('🔴 si la consulta falla no enseña nada, y un aviso viejo se quita cuando la siguiente lectura falla', async () => {
    getOnOrder.mockResolvedValueOnce([{ rawMaterialId: 'cafe', productId: null, totalDeOrdenes: 1, ordenes: [orden('12')] }] as never)
    const { client } = pintar(<Renglones items={[{ rawMaterialId: 'cafe' }]} />)
    await screen.findByRole('status')

    getOnOrder.mockRejectedValue(new Error('sin red'))
    await client.refetchQueries({ queryKey: ['purchase-orders-on-order'] })

    await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument())
  })

  it('🔴 al volver a la pestaña tras un rato, no deja a la vista la cantidad vieja mientras llega la lectura nueva (Codex r2 #2)', async () => {
    getOnOrder.mockResolvedValueOnce([{ rawMaterialId: 'cafe', productId: null, totalDeOrdenes: 1, ordenes: [orden('12')] }] as never)
    const { client } = pintar(<Renglones items={[{ rawMaterialId: 'cafe' }]} />)
    await screen.findByRole('status')

    // Pasan 5 minutos con la pestaña atrás y, mientras, el almacén recibe la orden.
    const ahora = Date.now()
    const reloj = vi.spyOn(Date, 'now').mockReturnValue(ahora + 5 * 60_000)
    let llegar: (v: ArticuloYaPedido[]) => void = () => {}
    getOnOrder.mockReturnValue(new Promise<ArticuloYaPedido[]>(r => (llegar = r)) as never)
    void client.refetchQueries({ queryKey: ['purchase-orders-on-order'] })

    await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument())

    llegar([{ rawMaterialId: 'cafe', productId: null, totalDeOrdenes: 1, ordenes: [orden('12', { pendiente: 10 })] }] as never)
    expect(await screen.findByRole('status')).toHaveTextContent('"quantity":"10"')
    reloj.mockRestore()
  })

  it('🔴 con el formulario abierto no se relee solo aunque pasen 5 minutos (dirección B)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      getOnOrder.mockResolvedValue([{ rawMaterialId: 'cafe', productId: null, totalDeOrdenes: 1, ordenes: [orden('12')] }] as never)
      pintar(<Renglones items={[{ rawMaterialId: 'cafe' }]} />)
      await screen.findByRole('status')

      await vi.advanceTimersByTimeAsync(5 * 60_000)

      expect(getOnOrder).toHaveBeenCalledTimes(1)
      expect(screen.getByRole('status')).toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  it('🔴 agregar el MISMO artículo en otro renglón también vuelve a leer: no deja la cantidad de antes (Codex r4 #5)', async () => {
    getOnOrder.mockResolvedValueOnce([{ rawMaterialId: 'cafe', productId: null, totalDeOrdenes: 1, ordenes: [orden('12')] }] as never)
    getOnOrder.mockResolvedValueOnce([
      { rawMaterialId: 'cafe', productId: null, totalDeOrdenes: 1, ordenes: [orden('12', { pendiente: 5 })] },
    ] as never)
    const { repintar } = pintar(<Renglones items={[{ rawMaterialId: 'cafe' }]} />)
    expect(await screen.findByRole('status')).toHaveTextContent('30')

    repintar(<Renglones items={[{ rawMaterialId: 'cafe' }, { rawMaterialId: 'cafe' }]} />)

    await waitFor(() => expect(getOnOrder).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(screen.getAllByRole('status')).toHaveLength(2))
    for (const aviso of screen.getAllByRole('status')) expect(aviso).toHaveTextContent('5')
    // Sigue siendo UNA pregunta por artículo, no una por renglón.
    expect(getOnOrder.mock.calls[1][1]).toEqual({ rawMaterialIds: ['cafe'], productIds: [] })
  })

  it('🔴 cambiar un renglón repetido por otro artículo que ya está en la orden también vuelve a leer (Codex r5 #5)', async () => {
    const sal = (pendiente: number) => ({ rawMaterialId: 'sal', productId: null, totalDeOrdenes: 1, ordenes: [orden('12', { pendiente })] })
    getOnOrder.mockResolvedValueOnce([sal(30)] as never)
    getOnOrder.mockResolvedValueOnce([sal(4)] as never)
    const { repintar } = pintar(<Renglones items={[{ rawMaterialId: 'harina' }, { rawMaterialId: 'sal' }, { rawMaterialId: 'harina' }]} />)
    expect(await screen.findByRole('status')).toHaveTextContent('30')

    // Mismos dos artículos distintos y mismos tres renglones: sólo cambió cuál va en el tercero.
    repintar(<Renglones items={[{ rawMaterialId: 'harina' }, { rawMaterialId: 'sal' }, { rawMaterialId: 'sal' }]} />)

    await waitFor(() => expect(getOnOrder).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(screen.getAllByRole('status')).toHaveLength(2))
    for (const aviso of screen.getAllByRole('status')) expect(aviso).toHaveTextContent('4')
  })

  it('🔴 si pintar el aviso truena (un total que no es número), el renglón sigue en pie y sólo no hay aviso (Codex r6 #4)', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const raro = { rawMaterialId: 'cafe', productId: null, totalDeOrdenes: { toString: null }, ordenes: [orden('12')] }
    render(
      <div data-testid="renglon">
        <span>Cantidad</span>
        <AvisoYaPedido pedido={raro as never} orderBasePath="/venues/tienda/inventory/purchase-orders" />
      </div>,
    )
    expect(screen.getByTestId('renglon')).toHaveTextContent('Cantidad')
    expect(screen.queryByRole('status')).toBeNull()
    error.mockRestore()
  })

  it('al cambiar de artículo no arrastra el aviso del anterior', async () => {
    getOnOrder.mockImplementation(async (_venue, filtro) =>
      filtro.rawMaterialIds?.includes('cafe')
        ? [{ rawMaterialId: 'cafe', productId: null, totalDeOrdenes: 1, ordenes: [orden('12')] }]
        : [],
    )
    const { repintar } = pintar(<Renglones items={[{ rawMaterialId: 'cafe' }]} />)
    await screen.findByRole('status')

    repintar(<Renglones items={[{ rawMaterialId: 'leche' }]} />)

    await waitFor(() => expect(getOnOrder).toHaveBeenCalledTimes(2))
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('🔴 una orden «En camino» sale como «Por recibir»: el aviso no afirma que la mercancía ya salió (Codex r3 #11)', async () => {
    getOnOrder.mockResolvedValue([
      { rawMaterialId: 'cafe', productId: null, totalDeOrdenes: 1, ordenes: [orden('12', { status: PurchaseOrderStatus.SHIPPED })] },
    ] as never)

    pintar(<Renglones items={[{ rawMaterialId: 'cafe' }]} />)

    expect(await screen.findByRole('status')).toHaveTextContent('"status":"onOrder.pendingReceipt"')
  })

  it('🔴 sin internet la lectura no se queda «en pausa» con la cantidad vieja a la vista: se intenta, falla y el aviso se quita (Codex r3 #7)', async () => {
    getOnOrder.mockResolvedValue([{ rawMaterialId: 'cafe', productId: null, totalDeOrdenes: 1, ordenes: [orden('12')] }] as never)
    const { client } = pintar(<Renglones items={[{ rawMaterialId: 'cafe' }]} />)
    await screen.findByRole('status')

    onlineManager.setOnline(false)
    try {
      getOnOrder.mockRejectedValue(new Error('Network Error'))
      void client.refetchQueries({ queryKey: ['purchase-orders-on-order'] })

      await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument())
    } finally {
      onlineManager.setOnline(true)
    }
  })
})
