import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'es' } }),
}))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venue: { id: 'ven1', name: 'Tienda', timezone: 'America/Mexico_City' } }),
}))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'comprador1' } }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true }) }))
vi.mock('@/services/supplier.service', () => ({ supplierService: { getSuppliers: vi.fn() } }))
vi.mock('@/services/inventory.service', () => ({ rawMaterialsApi: { getAll: vi.fn() }, getRawMaterialPresentations: async () => [] }))
vi.mock('@/services/menu.service', () => ({ getProducts: vi.fn() }))
vi.mock('@/services/purchaseOrder.service', async importOriginal => ({
  ...(await importOriginal<typeof import('@/services/purchaseOrder.service')>()),
  purchaseOrderService: { createPurchaseOrder: vi.fn(), updatePurchaseOrder: vi.fn(), getOnOrder: vi.fn() },
}))
const toast = vi.hoisted(() => vi.fn())
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))

import { rawMaterialsApi } from '@/services/inventory.service'
import { getProducts } from '@/services/menu.service'
import { purchaseOrderService } from '@/services/purchaseOrder.service'
import { supplierService } from '@/services/supplier.service'
import { PurchaseOrderWizard } from '../PurchaseOrderWizard'

// Una orden con comisión de 5 % y un renglón en «Caja de 12» (D49).
const original = {
  supplierId: 'cprov00000000000000000001',
  supplier: { id: 'cprov00000000000000000001', name: 'Proveedor' },
  items: [
    {
      rawMaterialId: 'cinsumo000000000000000001',
      rawMaterial: { id: 'cinsumo000000000000000001', name: 'Leche', unit: 'LITER' },
      quantityOrdered: 2,
      unit: 'LITER',
      unitPrice: 180,
      presentationName: 'Caja de 12',
    },
  ],
  taxRate: 0.16,
  commissionRate: 0.05,
  notes: null,
}

// D8: el IVA de cada renglón sale del catálogo que se lee al abrir el asistente; hasta que llega, no se guarda.
const catalogo = {
  data: {
    data: [
      { id: 'cinsumo000000000000000001', name: 'Leche', unit: 'LITER', ivaCompra: 'IVA_16' },
      { id: 'cinsumo000000000000000003', name: 'Crema', unit: 'LITER', ivaCompra: 'IVA_16' },
    ],
  },
}
const listoParaGuardar = () => waitFor(() => expect(screen.getByRole('button', { name: 'wizard.submit' })).toBeEnabled())

describe('Orden de compra: lo que se manda al crear', () => {
  beforeEach(() => {
    // 7-dic, 7:30 p. m. en México = ya 8-dic en UTC (D48: el «hoy» del asistente salía 8-dic).
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-08T01:30:00.000Z'))
    toast.mockReset()
    vi.mocked(supplierService.getSuppliers).mockResolvedValue({ data: [original.supplier] } as never)
    vi.mocked(rawMaterialsApi.getAll).mockResolvedValue(catalogo as never)
    vi.mocked(getProducts).mockResolvedValue([] as never)
    vi.mocked(purchaseOrderService.createPurchaseOrder).mockResolvedValue({ data: { id: 'cpo0000000000000000000001' } } as never)
    vi.mocked(purchaseOrderService.updatePurchaseOrder).mockResolvedValue({ data: {} } as never)
    vi.mocked(purchaseOrderService.getOnOrder).mockReset().mockResolvedValue([])
  })
  afterEach(() => vi.useRealTimers())

  it('🔴 D54: al duplicar avisa de los artículos que ya venían cargados, y la orden de origen también cuenta', async () => {
    vi.mocked(purchaseOrderService.getOnOrder).mockResolvedValue([
      {
        rawMaterialId: 'cinsumo000000000000000001',
        productId: null,
        totalDeOrdenes: 1,
        ordenes: [
          {
            id: 'cpo0000000000000000000009',
            orderNumber: 'OC-9',
            status: 'SENT',
            pendiente: 2,
            unit: 'LITER',
            presentationName: 'Caja de 12',
          },
        ],
      },
    ] as never)
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <PurchaseOrderWizard open onClose={() => {}} duplicateFrom={{ ...original, id: 'cpo0000000000000000000009' }} />
      </QueryClientProvider>,
    )

    const aviso = await screen.findByRole('status')
    expect(within(aviso).getByRole('link', { name: 'onOrder.viewOrder' })).toHaveAttribute('target', '_blank')
    expect(vi.mocked(purchaseOrderService.getOnOrder).mock.calls[0].slice(0, 2)).toEqual([
      'ven1',
      { rawMaterialIds: ['cinsumo000000000000000001'], productIds: [] },
    ])
  })

  it('🔴 D54: al editar no avisa de la propia orden', async () => {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <PurchaseOrderWizard
          open
          onClose={() => {}}
          mode="edit"
          purchaseOrder={{ ...original, id: 'cpo0000000000000000000007', status: 'DRAFT' }}
        />
      </QueryClientProvider>,
    )

    await waitFor(() => expect(purchaseOrderService.getOnOrder).toHaveBeenCalled())
    expect(vi.mocked(purchaseOrderService.getOnOrder).mock.calls[0][1]).toMatchObject({ excludeOrderId: 'cpo0000000000000000000007' })
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('🔴 D54: con la consulta del aviso caída se crea la orden igual, sin aviso y sin mensaje de error (Codex r2 #7)', async () => {
    vi.mocked(purchaseOrderService.getOnOrder).mockRejectedValue(new Error('sin red'))
    const user = userEvent.setup()
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <PurchaseOrderWizard open onClose={() => {}} duplicateFrom={original} />
      </QueryClientProvider>,
    )
    await waitFor(() => expect(purchaseOrderService.getOnOrder).toHaveBeenCalled())

    await user.click(screen.getByRole('button', { name: 'wizard.submit' }))

    await waitFor(() => expect(purchaseOrderService.createPurchaseOrder).toHaveBeenCalledTimes(1))
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(toast.mock.calls.filter(([t]) => t?.variant === 'destructive')).toEqual([])
  })

  it('🔴 D54: con la consulta del aviso sin contestar (red lenta) también se crea la orden', async () => {
    vi.mocked(purchaseOrderService.getOnOrder).mockReturnValue(new Promise(() => {}) as never)
    const user = userEvent.setup()
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <PurchaseOrderWizard open onClose={() => {}} duplicateFrom={original} />
      </QueryClientProvider>,
    )
    await waitFor(() => expect(purchaseOrderService.getOnOrder).toHaveBeenCalled())

    await user.click(screen.getByRole('button', { name: 'wizard.submit' }))

    await waitFor(() => expect(purchaseOrderService.createPurchaseOrder).toHaveBeenCalledTimes(1))
  })

  it('🔴 duplicar conserva comisión y presentación, la fecha es el día del negocio y sale UN aviso (D48, D49)', async () => {
    const user = userEvent.setup()
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <PurchaseOrderWizard open onClose={() => {}} duplicateFrom={original} />
      </QueryClientProvider>,
    )
    // Codex r1 #2: lo que se ve es lo que guarda el SERVIDOR (subtotal + IVA + comisión = 360 + 57.60 + 18).
    expect(await screen.findByText('$435.60')).toBeInTheDocument()
    expect(screen.getByText('wizard.commission')).toBeInTheDocument()
    await listoParaGuardar()
    await user.click(screen.getByRole('button', { name: 'wizard.submit' }))
    await waitFor(() => expect(purchaseOrderService.createPurchaseOrder).toHaveBeenCalledTimes(1))
    expect(purchaseOrderService.updatePurchaseOrder).not.toHaveBeenCalled()
    await waitFor(() => expect(toast).toHaveBeenCalled())

    const dto = vi.mocked(purchaseOrderService.createPurchaseOrder).mock.calls[0][1] as any
    // Medianoche del 7-dic en México (UTC-6), no la del 8-dic en Londres.
    expect(dto.orderDate).toBe('2026-12-07T06:00:00.000Z')
    expect(dto.commissionRate).toBe(0.05)
    expect(dto.status).toBe('CONFIRMED')
    expect(dto.items[0]).toMatchObject({ quantityOrdered: 2, presentationName: 'Caja de 12' })
    expect(toast.mock.calls.filter(([a]) => a.description === 'messages.createSuccess')).toHaveLength(1)
    expect(toast.mock.calls.filter(([a]) => a.variant === 'destructive')).toHaveLength(0)
  })

  it('la fecha de entrega que elige el dueño se guarda como ese día del negocio, no el anterior (D48)', async () => {
    const user = userEvent.setup()
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <PurchaseOrderWizard open onClose={() => {}} duplicateFrom={{ ...original, expectedDeliveryDate: '2026-12-10T00:00:00.000Z' }} />
      </QueryClientProvider>,
    )
    expect((document.getElementById('expected-delivery-date') as HTMLInputElement).value).toBe('2026-12-10')
    await listoParaGuardar()
    await user.click(screen.getByRole('button', { name: 'wizard.submit' }))
    await waitFor(() => expect(purchaseOrderService.createPurchaseOrder).toHaveBeenCalled())
    const dto = vi.mocked(purchaseOrderService.createPurchaseOrder).mock.calls[0][1] as any
    expect(dto.expectedDeliveryDate).toBe('2026-12-10T06:00:00.000Z')
  })

  it('🔴 elegir otro insumo en el renglón le pone SU unidad y quita la caja del anterior (Codex r1 #4)', async () => {
    // Sin esto el renglón se quedaba en la unidad del insumo anterior (o en kilos, el valor de fábrica) y el SERVIDOR
    // rechazaba después la recepción: «La unidad LITER de la orden es incompatible con la unidad KILOGRAM».
    vi.mocked(rawMaterialsApi.getAll).mockResolvedValue({
      data: { data: [{ id: 'cinsumo000000000000000002', name: 'Tomate', unit: 'KILOGRAM' }] },
    } as never)
    const user = userEvent.setup()
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <PurchaseOrderWizard open onClose={() => {}} duplicateFrom={original} />
      </QueryClientProvider>,
    )
    await waitFor(() => expect(rawMaterialsApi.getAll).toHaveBeenCalled())
    await user.click(within(screen.getByRole('table')).getAllByRole('row')[1].querySelector('[role=combobox]') as HTMLElement)
    await user.click(await screen.findByText('Tomate'))
    await user.click(screen.getByRole('button', { name: 'wizard.submit' }))
    await waitFor(() => expect(purchaseOrderService.createPurchaseOrder).toHaveBeenCalled())
    const renglon = (vi.mocked(purchaseOrderService.createPurchaseOrder).mock.calls[0][1] as any).items[0]
    expect(renglon).toMatchObject({ rawMaterialId: 'cinsumo000000000000000002', unit: 'KILOGRAM' })
    expect(renglon.presentationName).toBeUndefined()
  })

  it('volver a elegir el MISMO insumo no le borra la caja (Codex r2 #1)', async () => {
    vi.mocked(rawMaterialsApi.getAll).mockResolvedValue({
      data: { data: [{ id: 'cinsumo000000000000000001', name: 'Leche', unit: 'LITER' }] },
    } as never)
    const user = userEvent.setup()
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <PurchaseOrderWizard open onClose={() => {}} duplicateFrom={original} />
      </QueryClientProvider>,
    )
    await waitFor(() => expect(rawMaterialsApi.getAll).toHaveBeenCalled())
    await user.click(within(screen.getByRole('table')).getAllByRole('row')[1].querySelector('[role=combobox]') as HTMLElement)
    await user.click(await screen.findByRole('option', { name: /Leche/ }))
    await user.click(screen.getByRole('button', { name: 'wizard.submit' }))
    await waitFor(() => expect(purchaseOrderService.createPurchaseOrder).toHaveBeenCalled())
    expect((vi.mocked(purchaseOrderService.createPurchaseOrder).mock.calls[0][1] as any).items[0]).toMatchObject({
      quantityOrdered: 2,
      presentationName: 'Caja de 12',
    })
  })

  it('el total del resumen redondea como el SERVIDOR: $4.50 + IVA 16 % + comisión 5 % = $5.45 (Codex r2 #3)', async () => {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <PurchaseOrderWizard
          open
          onClose={() => {}}
          duplicateFrom={{
            ...original,
            items: [{ ...original.items[0], quantityOrdered: 1, unitPrice: 4.5, presentationName: undefined }],
          }}
        />
      </QueryClientProvider>,
    )
    expect(await screen.findByText('$5.45')).toBeInTheDocument()
  })

  it('un renglón sin artículo no suma al total, porque no se guarda (Codex r2 #4)', async () => {
    const user = userEvent.setup()
    const { container } = render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <PurchaseOrderWizard open onClose={() => {}} duplicateFrom={original} />
      </QueryClientProvider>,
    )
    await user.click(screen.getByRole('button', { name: 'wizard.addItem' }))
    await user.type(document.querySelector<HTMLInputElement>("input[name='items.1.quantityOrdered']")!, '1')
    await user.type(document.querySelector<HTMLInputElement>("input[name='items.1.unitPrice']")!, '100')
    await waitFor(() => expect(container.ownerDocument.body.textContent).toContain('$435.60'))
  })

  it('una cantidad negativa no baja el total: ese renglón no se guarda (Codex r3 #2)', async () => {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <PurchaseOrderWizard
          open
          onClose={() => {}}
          duplicateFrom={{
            ...original,
            items: [
              { ...original.items[0], quantityOrdered: 1, unitPrice: 100, presentationName: undefined },
              { rawMaterialId: 'cinsumo000000000000000003', quantityOrdered: -1, unit: 'LITER', unitPrice: 40 },
            ],
          }}
        />
      </QueryClientProvider>,
    )
    // 100 + 16 % + 5 %: el renglón de −1 no cuenta.
    expect(await screen.findByText('$121.00')).toBeInTheDocument()
  })

  it('aplica las tasas al importe del renglón ya redondeado, como el servidor', async () => {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <PurchaseOrderWizard
          open
          onClose={() => {}}
          duplicateFrom={{
            ...original,
            items: [{ ...original.items[0], quantityOrdered: 0.25, unitPrice: 17.99999999, presentationName: undefined }],
          }}
        />
      </QueryClientProvider>,
    )
    // El SERVIDOR guarda $4.50 por el renglón y suma $0.72 de IVA y $0.23 de comisión.
    expect(await screen.findByText('$5.45')).toBeInTheDocument()
  })

  it('el total grande en medio centavo sube como en el SERVIDOR: 150 × $231.41 + 16 % + 5 % = $42,000.92 (Codex r4 #2)', async () => {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <PurchaseOrderWizard
          open
          onClose={() => {}}
          duplicateFrom={{
            ...original,
            items: [{ ...original.items[0], quantityOrdered: 150, unitPrice: 231.41, presentationName: undefined }],
          }}
        />
      </QueryClientProvider>,
    )
    expect(await screen.findByText('$42000.92')).toBeInTheDocument()
  })

  it('si falla el alta sale sólo el aviso del error, no dos', async () => {
    const user = userEvent.setup()
    vi.mocked(purchaseOrderService.createPurchaseOrder).mockRejectedValue({
      response: { status: 400, data: { message: 'La presentación ya no existe para este insumo' } },
    })
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
        <PurchaseOrderWizard open onClose={() => {}} duplicateFrom={original} />
      </QueryClientProvider>,
    )
    await listoParaGuardar()
    await user.click(screen.getByRole('button', { name: 'wizard.submit' }))
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith({ description: 'La presentación ya no existe para este insumo', variant: 'destructive' }),
    )
    expect(toast.mock.calls.filter(([a]) => a.variant === 'destructive')).toHaveLength(1)
  })
})
