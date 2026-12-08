import { onlineManager, QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// D43 (hz:77bc0e80:D43, Codex r1 #3, #4, #7 y r2 #1-#4, #6): el impuesto que se ve es el que se guarda, con UNA escritura, y una
// recarga no borra lo escrito.
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, o?: { rate?: number }) => {
      if (k === 'units.KILOGRAM_abbr') return 'kg'
      if (k === 'units.GRAM_abbr') return 'g'
      return k === 'wizard.taxRateLine' ? `IVA (${o?.rate}%)` : o ? `${k} ${JSON.stringify(o)}` : k
    },
    i18n: { language: 'es' },
  }),
}))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venue: { id: 'ven1', name: 'Tienda' }, fullBasePath: '/wl/venues/tienda' }),
}))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'comprador1' } }) }))
vi.mock('@/services/supplier.service', () => ({ supplierService: { getSuppliers: vi.fn(), createSupplier: vi.fn() } }))
const can = vi.hoisted(() => vi.fn(() => true))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can }) }))
vi.mock('@/services/inventory.service', () => ({ rawMaterialsApi: { getAll: vi.fn() }, getRawMaterialPresentations: vi.fn() }))
vi.mock('@/services/menu.service', () => ({ getProducts: vi.fn() }))
const toast = vi.hoisted(() => vi.fn())
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/services/purchaseOrder.service', async importOriginal => {
  const real = await importOriginal<typeof import('@/services/purchaseOrder.service')>()
  return {
    ...real,
    getCurrentPurchaseOrder: vi.fn(),
    purchaseOrderService: {
      ...real.purchaseOrderService,
      createPurchaseOrder: vi.fn(),
      updatePurchaseOrder: vi.fn(),
      updatePurchaseOrderFees: vi.fn(),
    },
  }
})

import { useState } from 'react'
import api from '@/api'
import { getRawMaterialPresentations, rawMaterialsApi } from '@/services/inventory.service'
import { getProducts } from '@/services/menu.service'
import { formatPrice, getCurrentPurchaseOrder, purchaseOrderService, type PurchaseOrder } from '@/services/purchaseOrder.service'
import { supplierService } from '@/services/supplier.service'
import { PurchaseOrderWizard } from '../PurchaseOrderWizard'

const orden = (extra: object = {}) => ({
  id: 'po1',
  status: 'DRAFT',
  supplierId: 'sup1',
  orderDate: '2026-12-07T12:00:00.000Z',
  taxRate: 0.16,
  commissionRate: 0,
  notes: '',
  items: [{ rawMaterialId: 'rm1', quantityOrdered: '2', unitPrice: '100', unit: 'KILOGRAM' }],
  ...extra,
})

const proveedorOriginal = { data: [{ id: 'sup1', name: 'Proveedor original' }] }

function clienteDeCompras(conProveedor = true) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  if (conProveedor) client.setQueryData(['suppliers', 'ven1', { active: true }], proveedorOriginal)
  return client
}

/** `editar` abre «Editar orden»; si no, «Duplicar» (el impuesto se puede cambiar, como en una orden nueva). */
function abrir(po: ReturnType<typeof orden>, modo: 'editar' | 'duplicar' = 'editar') {
  const client = clienteDeCompras(po.supplierId === 'sup1')
  const ui = (p: ReturnType<typeof orden>) => (
    <QueryClientProvider client={client}>
      {modo === 'editar' ? (
        <PurchaseOrderWizard open mode="edit" purchaseOrder={p} onClose={() => {}} />
      ) : (
        <PurchaseOrderWizard open mode="create" duplicateFrom={p} onClose={() => {}} />
      )}
    </QueryClientProvider>
  )
  const r = render(ui(po))
  return { rerender: (p: ReturnType<typeof orden>) => r.rerender(ui(p)) }
}

const campoDelDialogo = () => within(screen.getAllByRole('dialog').slice(-1)[0]).getByPlaceholderText('0.00')

describe('Orden de compra: impuesto', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(supplierService.getSuppliers).mockResolvedValue(proveedorOriginal as never)
    vi.mocked(rawMaterialsApi.getAll).mockResolvedValue({ data: { data: [] } } as never)
    vi.mocked(getRawMaterialPresentations).mockResolvedValue([])
    vi.mocked(getProducts).mockResolvedValue([])
    vi.mocked(purchaseOrderService.createPurchaseOrder).mockResolvedValue({ data: { id: 'po2' } } as never)
    vi.mocked(purchaseOrderService.updatePurchaseOrder).mockResolvedValue({ data: {} } as never)
    vi.mocked(purchaseOrderService.updatePurchaseOrderFees).mockResolvedValue({ data: {} } as never)
  })

  it.each([
    { subtotal: '100', taxAmount: '16', total: '116', unit: 'KILOGRAM', quantity: '1', price: '100', lines: ['100'] },
    {
      subtotal: '20201.01',
      taxAmount: '0',
      total: '20201.01',
      unit: 'GRAM',
      quantity: '1010000',
      price: '0.01000050',
      lines: ['10100.50', '10100.51'],
    },
  ])(
    'r6-2: Editar conserva los $total del XML al cambiar la nota',
    async ({ subtotal, taxAmount, total, unit, quantity, price, lines }) => {
      abrir(
        orden({
          status: 'REJECTED',
          taxRate: 0,
          subtotal,
          taxAmount,
          commission: '0',
          total,
          items: lines.map((importado, i) => ({
            rawMaterialId: `rm${i}`,
            quantityOrdered: quantity,
            unitPrice: price,
            unit,
            total: importado,
          })),
        }),
      )
      const nota = await screen.findByPlaceholderText('Añadir nota')
      fireEvent.change(nota, { target: { value: 'Sólo una nota' } })
      const parts = within(document.querySelector<HTMLElement>('[data-tour="po-wizard-totals"]')!)
      expect(within(parts.getByText('wizard.subtotal').parentElement!).getByText(formatPrice(subtotal))).toBeInTheDocument()
      expect(within(parts.getByText('wizard.total').parentElement!).getByText(formatPrice(total))).toBeInTheDocument()
      expect(parts.getByText(formatPrice(taxAmount))).toBeInTheDocument()
      expect(
        screen
          .getAllByRole('row')
          .slice(1)
          .map(row => within(row).getByText(/^\$[\d,.]+$/).textContent),
      ).toEqual(lines.map(amount => formatPrice(amount)))

      // A text edit that leaves the numeric quantity equal still uses the XML amounts.
      const cantidad = screen.getAllByPlaceholderText('0')[0]
      fireEvent.change(cantidad, { target: { value: `${quantity}.000` } })
      expect(within(parts.getByText('wizard.total').parentElement!).getByText(formatPrice(total))).toBeInTheDocument()
      fireEvent.change(cantidad, { target: { value: '2' } })
      const nuevoTotal = lines.length === 1 ? '$200.00' : '$10,100.53'
      expect(within(parts.getByText('wizard.total').parentElement!).getByText(nuevoTotal)).toBeInTheDocument()
    },
  )

  it('r6-6: con inventory:create y sin inventory:update se puede guardar un borrador', async () => {
    can.mockImplementation((permission?: string) => permission === 'inventory:create')
    try {
      abrir(orden(), 'duplicar')
      expect(await screen.findByRole('button', { name: 'wizard.submit' })).toBeDisabled()
      expect(screen.getByText('wizard.confirmPermissionRequired')).toBeInTheDocument()
      const draft = screen.getByRole('button', { name: 'wizard.saveDraft' })
      expect(draft).toBeEnabled()
      fireEvent.click(draft)
      await waitFor(() => expect(purchaseOrderService.createPurchaseOrder).toHaveBeenCalledTimes(1))
      expect(vi.mocked(purchaseOrderService.createPurchaseOrder).mock.calls[0][1].status).toBeUndefined()
    } finally {
      can.mockImplementation(() => true)
    }
  })

  it('🔴 un impuesto que no se pudo leer no se guarda: «Guardar» se apaga y cerrar regresa al de antes', async () => {
    const user = userEvent.setup()
    abrir(orden(), 'duplicar')
    await user.click(await screen.findByRole('button', { name: 'IVA (16%)' }))
    await user.clear(campoDelDialogo())
    await user.type(campoDelDialogo(), '16.1234')
    expect(screen.getByRole('button', { name: 'Guardar' })).toBeDisabled()
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Guardar' })).not.toBeInTheDocument())
    expect(screen.getByRole('button', { name: 'IVA (16%)' })).toBeInTheDocument()
  })

  it('🔴 cerrar con Esc un impuesto que SÍ se puede leer también es cancelar: se guarda el 16 % de antes (Codex r2 #6)', async () => {
    const user = userEvent.setup()
    abrir(orden(), 'duplicar')
    await user.click(await screen.findByRole('button', { name: 'IVA (16%)' }))
    await user.clear(campoDelDialogo())
    await user.type(campoDelDialogo(), '8,5')
    await user.keyboard('{Escape}')
    expect(await screen.findByRole('button', { name: 'IVA (16%)' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'wizard.saveDraft' }))
    await waitFor(() => expect(purchaseOrderService.createPurchaseOrder).toHaveBeenCalled())
    expect(vi.mocked(purchaseOrderService.createPurchaseOrder).mock.calls[0][1]).toMatchObject({ taxRate: 0.16 })
  })

  it('🔴 el aviso del impuesto fijo dice lo que se guarda desde antes del primer «Guardar», y no suma renglones sin artículo (Codex r2 #3)', async () => {
    const user = userEvent.setup()
    abrir(
      orden({
        taxRate: 0,
        items: [
          { rawMaterialId: 'rm1', quantityOrdered: '30', unitPrice: '100', unit: 'KILOGRAM' },
          { rawMaterialId: '', quantityOrdered: '5', unitPrice: '100', unit: 'KILOGRAM' },
        ],
      }),
      'duplicar',
    )
    await user.click(await screen.findByRole('button', { name: 'Añadir impuesto' }))
    await user.click(within(screen.getAllByRole('dialog').slice(-1)[0]).getByRole('button', { name: '$' }))
    await user.type(campoDelDialogo(), '12.50')
    expect(screen.getByText('wizard.fixedTaxSavedAs {"rate":0.42,"amount":"12.60"}')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Guardar' }))
    const totales = within(document.querySelector<HTMLElement>('[data-tour="po-wizard-totals"]')!)
    expect(totales.getByText('$3000.00')).toBeInTheDocument() // el renglón sin artículo ($500) no se manda ni se suma
    expect(totales.getByText('$12.60')).toBeInTheDocument()
  })

  it('r7-6: elegir un insumo en gramos envía 500 g sin presentación', async () => {
    vi.mocked(rawMaterialsApi.getAll).mockResolvedValue({ data: { data: [{ id: 'harina', name: 'Harina', unit: 'GRAM' }] } } as never)
    abrir(orden({ items: [{ rawMaterialId: '', quantityOrdered: '500', unitPrice: '1', unit: 'KILOGRAM' }] }), 'duplicar')
    fireEvent.click(await screen.findByText('wizard.selectMaterial'))
    fireEvent.click(await screen.findByRole('option', { name: /Harina/ }))
    expect(screen.getByText('Harina')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'wizard.submit' }))
    await waitFor(() =>
      expect(purchaseOrderService.createPurchaseOrder).toHaveBeenCalledWith(
        'ven1',
        expect.objectContaining({ items: [expect.objectContaining({ rawMaterialId: 'harina', quantityOrdered: 500, unit: 'GRAM' })] }),
      ),
    )
  })

  it.each([
    ['producto en kilos', 'Harina a granel', ['KILOGRAM']],
    ['variante individual', 'Playera chica', ['UNIT']],
    ['toda la familia', 'selector.todaLaFamilia', ['UNIT', 'UNIT']],
  ])('r8-3: cambiar de insumo en gramos a %s guarda la unidad nueva', async (_caso, opcion, unidades) => {
    vi.mocked(rawMaterialsApi.getAll).mockResolvedValue({ data: { data: [{ id: 'rm1', name: 'Harina', unit: 'GRAM' }] } } as never)
    vi.mocked(getProducts).mockResolvedValue([
      { id: 'kg', name: 'Harina a granel', trackInventory: true, unit: 'KILOGRAM' },
      ...['chica', 'grande'].map((talla, index) => ({
        id: talla,
        name: `Playera ${talla}`,
        trackInventory: true,
        unit: 'UNIT',
        productGroupId: 'g1',
        productGroupName: 'Playera',
        variantOptions: [{ name: 'Talla', value: talla, namePosition: 0, valuePosition: index }],
      })),
    ] as never)
    abrir(orden({ items: [{ rawMaterialId: 'rm1', quantityOrdered: '2', unitPrice: '100', unit: 'GRAM' }] }), 'duplicar')
    fireEvent.click(within(screen.getAllByRole('row')[1]).getByRole('combobox'))
    fireEvent.click(await screen.findByRole('option', { name: new RegExp(opcion) }))
    if (unidades.length > 1) {
      fireEvent.change(screen.getAllByPlaceholderText('0')[1], { target: { value: '1' } })
      fireEvent.change(screen.getAllByPlaceholderText('0.00')[1], { target: { value: '100' } })
    }
    fireEvent.click(screen.getByRole('button', { name: 'wizard.submit' }))
    const crear = vi.mocked(purchaseOrderService.createPurchaseOrder)
    await waitFor(() => expect(crear).toHaveBeenCalledTimes(1))
    expect(crear.mock.calls[0][1].items.map(item => item.unit)).toEqual(unidades)
    expect(crear.mock.calls[0][1].items.every(item => item.productId && !item.rawMaterialId)).toBe(true)
  })

  it.each(['editar', 'duplicar'] as const)('r8-4: %s muestra y envía kilos aunque el catálogo esté en gramos', async modo => {
    vi.mocked(rawMaterialsApi.getAll).mockResolvedValue({ data: { data: [{ id: 'rm1', name: 'Harina', unit: 'GRAM' }] } } as never)
    abrir(
      orden({
        items: [
          {
            id: 'linea-guardada',
            rawMaterialId: 'rm1',
            rawMaterial: { id: 'rm1', name: 'Harina', unit: 'GRAM' },
            quantityOrdered: '2',
            unitPrice: '100',
            unit: 'KILOGRAM',
          },
        ],
      }),
      modo,
    )
    await screen.findByText('Harina')
    const cantidad = screen.getAllByPlaceholderText('0')[0]
    const unidad = within(cantidad.parentElement!).getByText('kg')
    expect(unidad).toBeVisible()
    if (modo === 'editar') fireEvent.change(cantidad, { target: { value: '500' } })
    fireEvent.click(screen.getByRole('button', { name: modo === 'editar' ? 'actions.save' : 'wizard.submit' }))
    const items = [{ rawMaterialId: 'rm1', unit: 'KILOGRAM', quantityOrdered: modo === 'editar' ? 500 : 2 }]
    await waitFor(() => {
      if (modo === 'editar') {
        expect(purchaseOrderService.updatePurchaseOrder).toHaveBeenCalledWith(
          'ven1',
          'po1',
          expect.objectContaining({
            items: items.map(item => expect.objectContaining({ ...item, id: 'linea-guardada' })),
          }),
        )
      } else {
        expect(purchaseOrderService.createPurchaseOrder).toHaveBeenCalledWith(
          'ven1',
          expect.objectContaining({
            items: items.map(item => expect.objectContaining(item)),
          }),
        )
        expect(vi.mocked(purchaseOrderService.createPurchaseOrder).mock.calls[0][1].items[0]).not.toHaveProperty('id')
      }
    })
  })

  it('r7-7: el renglón sin artículo no muestra un importe que el subtotal excluye', async () => {
    abrir(
      orden({
        items: [
          { rawMaterialId: 'rm1', quantityOrdered: '3', unitPrice: '100', unit: 'KILOGRAM' },
          { rawMaterialId: '', quantityOrdered: '2', unitPrice: '30', unit: 'KILOGRAM' },
        ],
      }),
      'duplicar',
    )
    const [, , itemWithoutProduct] = await screen.findAllByRole('row')
    const row = within(itemWithoutProduct)
    expect(row.queryByText('$60.00')).not.toBeInTheDocument()
    expect(row.getByText('—')).toBeInTheDocument()
    expect(within(document.querySelector<HTMLElement>('[data-tour="po-wizard-totals"]')!).getByText('$300.00')).toBeInTheDocument()
  })

  it('🔴 el resumen suma como el SERVIDOR: $10.013 al 16 % da $10.01 + $1.60 = $11.61, la suma de lo que se ve (D51 r3)', async () => {
    abrir(orden({ items: [{ rawMaterialId: 'rm1', quantityOrdered: '1', unitPrice: '10.013', unit: 'KILOGRAM' }] }), 'duplicar')
    await screen.findByText('IVA (16%)')
    expect(within(document.querySelector<HTMLElement>('[data-tour="po-wizard-totals"]')!).getByText('$11.61')).toBeInTheDocument()
  })

  it('🔴 al editar, el impuesto y la comisión son los de la orden y se guarda con UNA sola escritura (Codex r2 #1 y #2)', async () => {
    const user = userEvent.setup()
    abrir(orden({ commissionRate: 0.05 }))
    expect(await screen.findByText('IVA (16%)')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'IVA (16%)' })).not.toBeInTheDocument()
    expect(screen.getByText('wizard.taxEditedInOrder')).toBeInTheDocument()
    expect(screen.getByText('wizard.commissionLine {"rate":5}')).toBeInTheDocument()
    // 200 + 32 de IVA + 10 de comisión, lo que guarda el SERVIDOR
    expect(within(document.querySelector<HTMLElement>('[data-tour="po-wizard-totals"]')!).getByText('$242.00')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'actions.save' }))
    await waitFor(() => expect(purchaseOrderService.updatePurchaseOrder).toHaveBeenCalledTimes(1))
    expect(purchaseOrderService.updatePurchaseOrderFees).not.toHaveBeenCalled()
  })

  it('r15-5: la captura de impuesto avisa por qué Guardar está apagado fuera de 0 a 100 %', async () => {
    const user = userEvent.setup()
    abrir(orden({ taxRate: 0 }), 'duplicar')
    await user.click(await screen.findByRole('button', { name: 'Añadir impuesto' }))
    fireEvent.change(campoDelDialogo(), { target: { value: '160' } })
    fireEvent.blur(campoDelDialogo())
    const dialog = within(screen.getAllByRole('dialog').slice(-1)[0])
    expect(dialog.getByRole('button', { name: 'Guardar' })).toBeDisabled()
    expect(dialog.getByText('validation.invalidTax')).toBeVisible()
  })

  it('🔴 $1,600.01 fijo sobre $10,000.03124999 avisa que se guarda $1,600.00, como el SERVIDOR (Codex r3 #2)', async () => {
    const user = userEvent.setup()
    abrir(
      orden({ taxRate: 0, items: [{ rawMaterialId: 'rm1', quantityOrdered: '1', unitPrice: '10000.03124999', unit: 'KILOGRAM' }] }),
      'duplicar',
    )
    await user.click(await screen.findByRole('button', { name: 'Añadir impuesto' }))
    await user.click(within(screen.getAllByRole('dialog').slice(-1)[0]).getByRole('button', { name: '$' }))
    await user.type(campoDelDialogo(), '1600.01')
    expect(screen.getByText('wizard.fixedTaxSavedAs {"rate":16,"amount":"1600.00"}')).toBeInTheDocument()
  })

  it('🔴 una orden rechazada no manda a «Editar tarifas», que el SERVIDOR rechaza en ese estado (Codex r3 #4)', async () => {
    abrir(orden({ status: 'REJECTED' }))
    expect(await screen.findByText('wizard.taxLockedForStatus')).toBeInTheDocument()
    expect(screen.queryByText('wizard.taxEditedInOrder')).not.toBeInTheDocument()
  })

  it('🔴 una recarga de la MISMA orden no borra lo que se está escribiendo', async () => {
    const user = userEvent.setup()
    const { rerender } = abrir(orden())
    const cantidad = (await screen.findAllByPlaceholderText('0'))[0] as HTMLInputElement
    await user.clear(cantidad)
    await user.type(cantidad, '5')
    rerender(orden()) // la consulta de la orden trae un objeto nuevo con los mismos datos
    expect(((await screen.findAllByPlaceholderText('0'))[0] as HTMLInputElement).value).toBe('5')
  })

  // D51 (hz:77bc0e80:D51): guardar la edición manda la versión con que se abrió; si la orden cambió mientras tanto, el SERVIDOR
  // contesta 409 y el asistente lo dice con su texto, no con «Error al actualizar».
  it('al editar, «Guardar» manda la versión con que se abrió la orden', async () => {
    const user = userEvent.setup()
    abrir(orden({ updatedAt: '2026-12-07T18:00:00.123Z' }))
    await screen.findByText('IVA (16%)')
    await user.click(screen.getByRole('button', { name: 'actions.save' }))
    await waitFor(() => expect(purchaseOrderService.updatePurchaseOrder).toHaveBeenCalledTimes(1))
    expect(vi.mocked(purchaseOrderService.updatePurchaseOrder).mock.calls[0][2]).toMatchObject({ version: '2026-12-07T18:00:00.123Z' })
  })

  it('si la orden cambió mientras se editaba (409), avisa «cambió mientras la editabas»', async () => {
    const user = userEvent.setup()
    vi.mocked(purchaseOrderService.updatePurchaseOrder).mockRejectedValue({
      response: {
        status: 409,
        data: { code: 'PURCHASE_ORDER_CHANGED', message: 'La orden cambió mientras la editabas; ábrela de nuevo.' },
      },
    })
    vi.mocked(getCurrentPurchaseOrder).mockResolvedValue(
      orden({ orderNumber: 'OC-1', notes: 'Nota vigente', total: 232, items: [] }) as unknown as PurchaseOrder,
    )
    abrir(orden({ updatedAt: '2026-12-07T18:00:00.123Z' }))
    await screen.findByText('IVA (16%)')
    const nota = screen.getByPlaceholderText('Añadir nota')
    await user.type(nota, 'Lo que escribí')
    await user.click(screen.getByRole('button', { name: 'actions.save' }))
    expect(await screen.findByText('messages.changedWhileEditing')).toBeInTheDocument()
    expect(await screen.findByText(/messages.currentOrder.*Nota vigente/)).toBeInTheDocument()
    expect(nota).toHaveValue('Lo que escribí')
    expect(toast).not.toHaveBeenCalledWith({ description: 'messages.updateError', variant: 'destructive' })
  })

  it('si la orden se recarga mientras se edita, «Guardar» manda la versión con que se abrió (Codex r1 #2)', async () => {
    const user = userEvent.setup()
    const { rerender } = abrir(orden({ updatedAt: '2026-12-07T18:00:00.123Z' }))
    await screen.findByText('IVA (16%)')
    rerender(orden({ updatedAt: '2026-12-07T18:05:00.000Z' })) // otra persona guardó; el formulario conserva lo que se vio
    await user.click(screen.getByRole('button', { name: 'actions.save' }))
    await waitFor(() => expect(purchaseOrderService.updatePurchaseOrder).toHaveBeenCalledTimes(1))
    expect(vi.mocked(purchaseOrderService.updatePurchaseOrder).mock.calls[0][2]).toMatchObject({ version: '2026-12-07T18:00:00.123Z' })
  })

  it('si se pierde la respuesta al guardar, dice que no se pudo confirmar en vez de «error» (Codex r1 #6)', async () => {
    const user = userEvent.setup()
    vi.mocked(purchaseOrderService.updatePurchaseOrder).mockRejectedValue(
      Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK' }),
    )
    abrir(orden({ updatedAt: '2026-12-07T18:00:00.123Z' }))
    await screen.findByText('IVA (16%)')
    await user.click(screen.getByRole('button', { name: 'actions.save' }))
    expect(await screen.findByText('messages.unconfirmedSave')).toBeInTheDocument()
    expect(toast).not.toHaveBeenCalledWith({ description: 'messages.updateError', variant: 'destructive' })
    // Un solo desenlace: al editar no sale también «Error al enviar la orden para aprobación» (Codex r2 #6).
    expect(toast).not.toHaveBeenCalledWith({ description: 'actions.submitApprovalError', variant: 'destructive' })
    expect(toast).not.toHaveBeenCalled()
  })

  it('🔴 un 504 del intermediario al guardar también dice que no se pudo confirmar, con un solo aviso (Codex r2 #6)', async () => {
    const user = userEvent.setup()
    vi.mocked(purchaseOrderService.updatePurchaseOrder).mockRejectedValue({ response: { status: 504, data: '<html>Gateway</html>' } })
    abrir(orden({ updatedAt: '2026-12-07T18:00:00.123Z' }))
    await screen.findByText('IVA (16%)')
    await user.click(screen.getByRole('button', { name: 'actions.save' }))
    expect(await screen.findByText('messages.unconfirmedSave')).toBeInTheDocument()
    expect(toast).not.toHaveBeenCalled()
  })

  it('🔴 «Crear Orden» confirma en el mismo POST con UN solo aviso de «creada» (Codex r3 #5)', async () => {
    const user = userEvent.setup()
    abrir(orden(), 'duplicar')
    await screen.findByText('IVA (16%)')
    await user.click(screen.getByRole('button', { name: 'wizard.submit' }))
    await waitFor(() =>
      expect(purchaseOrderService.createPurchaseOrder).toHaveBeenCalledWith('ven1', expect.objectContaining({ status: 'CONFIRMED' })),
    )
    expect(purchaseOrderService.updatePurchaseOrder).not.toHaveBeenCalled()
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ description: 'messages.createSuccess' }))
    expect(toast).toHaveBeenCalledTimes(1)
  })

  it('Guardar como Borrador deja el estado sin confirmar', async () => {
    const user = userEvent.setup()
    abrir(orden(), 'duplicar')
    await screen.findByText('IVA (16%)')
    await user.click(screen.getByRole('button', { name: 'wizard.saveDraft' }))
    await waitFor(() => expect(purchaseOrderService.createPurchaseOrder).toHaveBeenCalledTimes(1))
    expect(vi.mocked(purchaseOrderService.createPurchaseOrder).mock.calls[0][1].status).toBeUndefined()
    expect(purchaseOrderService.updatePurchaseOrder).not.toHaveBeenCalled()
  })

  it('un error del alta con respuesta (400) sigue diciendo «Error al crear la orden», una vez', async () => {
    const user = userEvent.setup()
    vi.mocked(purchaseOrderService.createPurchaseOrder).mockRejectedValue({ response: { status: 400, data: { message: 'x' } } })
    abrir(orden(), 'duplicar')
    await screen.findByText('IVA (16%)')
    await user.click(screen.getByRole('button', { name: 'wizard.submit' }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ description: 'x', variant: 'destructive' }))
    expect(toast).toHaveBeenCalledTimes(1)
  })

  it('🔴 el resumen suma renglón por renglón como el SERVIDOR: 1.001 kg × $5 al 16 % = $5.01 + $0.80 = $5.81 (D51 r4 #3)', async () => {
    abrir(orden({ items: [{ rawMaterialId: 'rm1', quantityOrdered: '1.001', unitPrice: '5', unit: 'KILOGRAM' }] }), 'duplicar')
    await screen.findByText('IVA (16%)')
    const totales = within(document.querySelector<HTMLElement>('[data-tour="po-wizard-totals"]')!)
    expect(totales.getByText('$5.01')).toBeInTheDocument()
    expect(totales.getByText('$0.80')).toBeInTheDocument()
    expect(totales.getByText('$5.81')).toBeInTheDocument()
  })

  it('🔴 dos renglones de 0.5 kg × $2.01 dicen $1.01 cada uno y el subtotal es su suma, $2.02 (D51 r4 #4)', async () => {
    abrir(
      orden({
        items: [
          { rawMaterialId: 'rm1', quantityOrdered: '0.5', unitPrice: '2.01', unit: 'KILOGRAM' },
          { rawMaterialId: 'rm2', quantityOrdered: '0.5', unitPrice: '2.01', unit: 'KILOGRAM' },
        ],
      }),
      'duplicar',
    )
    await screen.findByText('IVA (16%)')
    expect(screen.getAllByText('$1.01')).toHaveLength(2)
    const totales = within(document.querySelector<HTMLElement>('[data-tour="po-wizard-totals"]')!)
    expect(totales.getByText('$2.02')).toBeInTheDocument()
  })

  it('🔴 «Crear Orden» sigue apagado mientras espera: un segundo toque no crea otra orden (D51 r4 #1)', async () => {
    const user = userEvent.setup()
    let confirmar!: (v: unknown) => void
    vi.mocked(purchaseOrderService.createPurchaseOrder).mockImplementationOnce(() => new Promise(r => (confirmar = r)))
    abrir(orden(), 'duplicar')
    await screen.findByText('IVA (16%)')
    const crear = screen.getByRole('button', { name: 'wizard.submit' })
    await user.click(crear)
    await waitFor(() => expect(purchaseOrderService.createPurchaseOrder).toHaveBeenCalledTimes(1))
    expect(crear).toBeDisabled()
    expect(screen.getByRole('button', { name: 'wizard.saveDraft' })).toBeDisabled()
    await user.click(crear)
    expect(purchaseOrderService.createPurchaseOrder).toHaveBeenCalledTimes(1)
    confirmar({ data: { id: 'po2' } })
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ description: 'messages.createSuccess' }))
    expect(purchaseOrderService.createPurchaseOrder).toHaveBeenCalledTimes(1)
  })

  it('🔴 el aviso de un alta fallida no espera a que se recargue la lista de órdenes (D51 r4 #7)', async () => {
    const user = userEvent.setup()
    vi.mocked(purchaseOrderService.createPurchaseOrder).mockRejectedValue({ response: { status: 400, data: { message: 'x' } } })
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    // Una lista de órdenes que tarda en contestar (red lenta): su recarga no termina durante la prueba.
    const ListaLenta = () => {
      useQuery({ queryKey: ['purchase-orders', 'ven1'], queryFn: () => new Promise(() => {}) })
      return null
    }
    render(
      <QueryClientProvider client={client}>
        <ListaLenta />
        <PurchaseOrderWizard open mode="create" duplicateFrom={orden()} onClose={() => {}} />
      </QueryClientProvider>,
    )
    await screen.findByText('IVA (16%)')
    await user.click(screen.getByRole('button', { name: 'wizard.submit' }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ description: 'x', variant: 'destructive' }))
  })
})

describe('Guardado por apertura', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(supplierService.getSuppliers).mockResolvedValue(proveedorOriginal as never)
    vi.mocked(getRawMaterialPresentations).mockResolvedValue([])
    vi.mocked(rawMaterialsApi.getAll).mockResolvedValue({ data: { data: [] } } as never)
    vi.mocked(getProducts).mockResolvedValue([])
  })
  afterEach(() => {
    onlineManager.setOnline(true)
    vi.restoreAllMocks()
  })

  it('r5-1: un guardado sin red sale en el momento hacia A, aunque después se abra B', async () => {
    const guardar = vi.mocked(purchaseOrderService.updatePurchaseOrder).mockResolvedValue({ success: true, data: { id: 'po1' } })
    const { rerender } = abrir(orden({ updatedAt: '2026-12-07T18:00:00.123Z' }))
    await screen.findByText('IVA (16%)')
    act(() => onlineManager.setOnline(false))
    fireEvent.click(screen.getByRole('button', { name: 'actions.save' }))
    await waitFor(() => expect(guardar.mock.calls[0]?.slice(0, 2)).toEqual(['ven1', 'po1']))
    rerender(orden({ id: 'po2', updatedAt: '2026-12-07T18:05:00.000Z' }))
    act(() => onlineManager.setOnline(true))
    expect(guardar).toHaveBeenCalledTimes(1)
    expect(guardar.mock.calls[0][2]).toMatchObject({ version: '2026-12-07T18:00:00.123Z' })
  })

  it('r7-2: un 500 al reintentar un alta sin acuse conserva el mismo envío', async () => {
    const crear = vi
      .mocked(purchaseOrderService.createPurchaseOrder)
      .mockRejectedValueOnce(Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK' }))
      .mockRejectedValueOnce({ response: { status: 500, data: { message: 'Error interno del servidor' } } })
      .mockResolvedValueOnce({ success: true, data: { id: 'po2', orderNumber: 'OC-2' } })
    abrir(orden(), 'duplicar')
    await screen.findByText('IVA (16%)')
    fireEvent.click(screen.getByRole('button', { name: 'wizard.submit' }))
    const retry = await screen.findByRole('button', { name: 'messages.retrySave' })
    fireEvent.click(retry)
    await waitFor(() => {
      expect(crear).toHaveBeenCalledTimes(2)
      expect(retry).toBeEnabled()
    })
    fireEvent.click(retry)
    await waitFor(() => expect(crear).toHaveBeenCalledTimes(3))
    expect(crear.mock.calls[0][1]).toMatchObject({ operationId: expect.any(String), status: 'CONFIRMED' })
    expect(crear.mock.calls[1]).toEqual(crear.mock.calls[0])
    expect(crear.mock.calls[2]).toEqual(crear.mock.calls[0])
    expect(purchaseOrderService.updatePurchaseOrder).not.toHaveBeenCalled()
  })

  it('r6-1: muestra el folio de la orden igual y sólo crea otra con una llave nueva y autorización explícita', async () => {
    const crear = vi
      .mocked(purchaseOrderService.createPurchaseOrder)
      .mockRejectedValueOnce({
        response: {
          status: 409,
          data: {
            code: 'PURCHASE_ORDER_DUPLICATE',
            details: { id: 'po1', orderNumber: 'OC-1', createdAt: new Date(Date.now() - 2 * 60_000).toISOString() },
          },
        },
      })
      .mockRejectedValueOnce({
        response: { status: 409, data: { code: 'PURCHASE_ORDER_DUPLICATE', details: { id: 'po3', orderNumber: 'OC-3' } } },
      })
      .mockResolvedValueOnce({ success: true, data: { id: 'po2', orderNumber: 'OC-2' } })
    abrir(orden(), 'duplicar')
    fireEvent.click(await screen.findByRole('button', { name: 'wizard.submit' }))
    expect(await screen.findByText(/messages.duplicateCreateRecent .*"folio":"OC-1".*"count":2/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'messages.viewDuplicateOrder' })).toHaveAttribute(
      'href',
      '/wl/venues/tienda/inventory/purchase-orders/po1',
    )
    expect(screen.getByRole('link', { name: 'messages.viewDuplicateOrder' })).toHaveAttribute('target', '_blank')
    expect(screen.getByRole('link', { name: 'messages.viewDuplicateOrder' })).toHaveAttribute('rel', 'noopener')
    expect(crear).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'messages.createDuplicateAnyway' }))
    expect(await screen.findByText(/messages.duplicateCreate .*OC-3/)).toBeInTheDocument()
    expect(crear.mock.calls[1][1]).toMatchObject({ ...crear.mock.calls[0][1], operationId: expect.any(String), allowDuplicateOf: ['po1'] })
    expect(crear.mock.calls[1][1].operationId).not.toBe(crear.mock.calls[0][1].operationId)
    fireEvent.click(screen.getByRole('button', { name: 'messages.createDuplicateAnyway' }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: 'OC-2', description: 'messages.createSuccess' }))
    expect(crear.mock.calls[2][1].allowDuplicateOf).toEqual(['po1', 'po3'])
  })

  it('r8-2: la captura queda editable y al corregirla confirma con los datos nuevos', async () => {
    const crear = vi
      .mocked(purchaseOrderService.createPurchaseOrder)
      .mockRejectedValueOnce({
        response: { status: 409, data: { code: 'PURCHASE_ORDER_DUPLICATE', details: { id: 'po1', orderNumber: 'OC-1' } } },
      })
      .mockResolvedValueOnce({ success: true, data: { id: 'po2', orderNumber: 'OC-2' } })
    abrir(orden(), 'duplicar')
    const submit = await screen.findByRole('button', { name: 'wizard.submit' })
    fireEvent.click(submit)
    await screen.findByRole('link', { name: 'messages.viewDuplicateOrder' })
    const cantidad = screen.getAllByPlaceholderText('0')[0]
    expect(cantidad).toBeEnabled()
    expect(submit).toBeEnabled()
    fireEvent.change(cantidad, { target: { value: '3' } })
    expect(screen.queryByRole('button', { name: 'messages.createDuplicateAnyway' })).not.toBeInTheDocument()
    fireEvent.click(submit)
    await waitFor(() => expect(crear).toHaveBeenCalledTimes(2))
    expect(crear.mock.calls[1][1].items[0].quantityOrdered).toBe(3)
    expect(crear.mock.calls[1][1]).not.toHaveProperty('allowDuplicateOf')
  })

  it.each([400, 404, 409, 422, 429])('r9-5: muestra el mensaje del servidor para un %s de guardado', async status => {
    const message = 'La unidad de compra es incompatible con la unidad del insumo.'
    vi.mocked(purchaseOrderService.createPurchaseOrder).mockRejectedValueOnce({ response: { status, data: { message } } })
    abrir(orden(), 'duplicar')
    fireEvent.click(await screen.findByRole('button', { name: 'wizard.submit' }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ description: message, variant: 'destructive' }))
  })

  it('r9-4: Duplicar muestra 2 Caja y envía la presentación para que el servidor tome su factor vigente', async () => {
    vi.mocked(getRawMaterialPresentations).mockResolvedValue([{ name: 'Caja', factorToBase: '24' }] as never)
    abrir(
      orden({
        items: [
          {
            rawMaterialId: 'rm1',
            quantityOrdered: '2',
            unitPrice: '100',
            unit: 'KILOGRAM',
            presentationName: 'Caja',
            presentationFactor: '12',
          },
        ],
      }),
      'duplicar',
    )
    expect(await screen.findByRole('button', { name: 'wizard.purchaseUnit' })).toHaveTextContent('Caja')
    expect(screen.getAllByPlaceholderText('0')[0]).toHaveValue('2')
    fireEvent.click(screen.getByRole('button', { name: 'wizard.submit' }))
    await waitFor(() => expect(purchaseOrderService.createPurchaseOrder).toHaveBeenCalledTimes(1))
    const [item] = vi.mocked(purchaseOrderService.createPurchaseOrder).mock.calls[0][1].items
    expect(item).toMatchObject({ quantityOrdered: 2, presentationName: 'Caja' })
    expect(item).not.toHaveProperty('presentationFactor')
  })

  it.each([undefined, 408, 502, 503, 504])('r8-7: relee Pedidos ante respuesta incierta (%s)', async status => {
    let folio = 'Sin pedidos'
    const client = clienteDeCompras()
    const pedido = vi.fn(async () => folio)
    vi.mocked(purchaseOrderService.createPurchaseOrder).mockImplementationOnce(async () => {
      folio = 'OC-2'
      throw status ? { response: { status } } : new Error('Network Error')
    })
    function Lista() {
      const { data } = useQuery({ queryKey: ['purchase-orders', 'ven1', {}], queryFn: pedido })
      return (
        <>
          <p>{data}</p>
          <PurchaseOrderWizard open duplicateFrom={orden()} onClose={() => {}} />
        </>
      )
    }
    render(
      <QueryClientProvider client={client}>
        <Lista />
      </QueryClientProvider>,
    )
    await screen.findByText('Sin pedidos')
    fireEvent.click(screen.getByRole('button', { name: 'wizard.submit' }))
    await screen.findByText('messages.unconfirmedSave')
    await screen.findByText('OC-2')
  })

  it('r8-7: volver a Pedidos al cerrar la captura muestra los folios recién guardados', async () => {
    const client = clienteDeCompras()
    let folio = 'Sin pedidos'
    const pedido = async () => folio
    function Lista() {
      const [abierto, setAbierto] = useState(true)
      const { data } = useQuery({ queryKey: ['purchase-orders', 'ven1', {}], queryFn: pedido })
      return (
        <>
          <p>{data}</p>
          <PurchaseOrderWizard open={abierto} duplicateFrom={orden()} onClose={() => setAbierto(false)} />
        </>
      )
    }
    render(
      <QueryClientProvider client={client}>
        <Lista />
      </QueryClientProvider>,
    )
    await screen.findByText('Sin pedidos')
    folio = 'OC-2'
    fireEvent.click(screen.getByRole('button', { name: 'common:close' }))
    await screen.findByText('OC-2')
  })

  it('r5-5: el alta A puede refrescar la lista y su respuesta deja abierta la captura B', async () => {
    let contestar!: (v: unknown) => void
    vi.mocked(purchaseOrderService.createPurchaseOrder).mockImplementationOnce(
      () =>
        new Promise(r => {
          contestar = r
        }),
    )
    const { rerender } = abrir(orden(), 'duplicar')
    await screen.findByText('IVA (16%)')
    fireEvent.click(screen.getByRole('button', { name: 'wizard.saveDraft' }))
    await waitFor(() => expect(contestar).toBeDefined())
    fireEvent.click(screen.getByRole('button', { name: 'common:close' }))
    expect(screen.getByRole('dialog')).toBeVisible()
    rerender(orden({ id: 'po-b' }))
    await screen.findByText('IVA (16%)')
    await act(async () => {
      contestar({ success: true, data: { id: 'po2' } })
    })
    expect(screen.getByRole('button', { name: 'wizard.saveDraft' })).toBeEnabled()
    expect(toast).not.toHaveBeenCalledWith({ description: 'messages.createSuccess' })
  })

  it('r6-3: al reintentar un borrador eliminado sale su aviso, sin celebrar un folio', async () => {
    vi.mocked(purchaseOrderService.createPurchaseOrder)
      .mockRejectedValueOnce(Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK' }))
      .mockRejectedValueOnce({
        response: {
          status: 409,
          data: { code: 'PURCHASE_ORDER_OPERATION_DELETED', message: 'La orden que guardaste se eliminó después. Revisa la lista.' },
        },
      })
    abrir(orden(), 'duplicar')
    fireEvent.click(await screen.findByRole('button', { name: 'wizard.saveDraft' }))
    fireEvent.click(await screen.findByRole('button', { name: 'messages.retrySave' }))
    expect(await screen.findByText('messages.savedOrderDeleted')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'messages.retrySave' })).not.toBeInTheDocument()
    expect(toast).not.toHaveBeenCalledWith(expect.objectContaining({ description: 'messages.createSuccess' }))
  })

  it.each([500, 501, 502, 503, 504, 408, undefined])('r7-2: después de %s se reenvía la captura con la misma llave', async status => {
    const create = vi
      .mocked(purchaseOrderService.createPurchaseOrder)
      .mockRejectedValueOnce(status ? { response: { status, data: { message: 'Error interno del servidor' } } } : new Error('Sin acuse'))
      .mockResolvedValueOnce({ success: true, data: { id: 'po2' } })
    abrir(orden({ notes: 'La captura original' }), 'duplicar')
    fireEvent.click(await screen.findByRole('button', { name: 'wizard.saveDraft' }))
    const retry = await screen.findByRole('button', { name: 'messages.retrySave' })
    expect(screen.getByPlaceholderText('Añadir nota')).toHaveValue('La captura original')
    fireEvent.click(retry)
    await waitFor(() => expect(create).toHaveBeenCalledTimes(2))
    expect(create.mock.calls[1]).toEqual(create.mock.calls[0])
  })

  it('r7-2: un 400 permite corregir la captura y usar una llave nueva', async () => {
    const create = vi
      .mocked(purchaseOrderService.createPurchaseOrder)
      .mockRejectedValueOnce({ response: { status: 400, data: { message: 'Corrige la captura' } } })
      .mockResolvedValueOnce({ success: true, data: { id: 'po2' } })
    abrir(orden(), 'duplicar')
    const draft = await screen.findByRole('button', { name: 'wizard.saveDraft' })
    fireEvent.click(draft)
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive' })))
    fireEvent.change(screen.getByPlaceholderText('Añadir nota'), { target: { value: 'Corrección' } })
    fireEvent.click(draft)
    await waitFor(() => expect(create.mock.calls[1]?.[1]).toMatchObject({ notes: 'Corrección' }))
    expect(create.mock.calls[1][1].operationId).not.toBe(create.mock.calls[0][1].operationId)
  })

  async function prepararProveedor(busqueda = 'Proveedor A') {
    fireEvent.click(await screen.findByRole('button', { name: 'Seleccionar proveedor' }))
    fireEvent.change(await screen.findByPlaceholderText('wizard.searchSupplierPlaceholder'), { target: { value: busqueda } })
    fireEvent.click(await screen.findByRole('button', { name: /wizard.createSupplier/ }))
    fireEvent.change(await screen.findByLabelText('wizard.supplierName'), { target: { value: 'Proveedor A' } })
    return screen.getByRole('button', { name: 'wizard.saveSupplier' })
  }

  it.each(['éxito', 'sin acuse', 'aviso'])('b13: al enviar una orden se bloquean sus campos hasta recibir %s', async outcome => {
    let finishOrder!: () => void
    const createOrder = vi.mocked(purchaseOrderService.createPurchaseOrder).mockImplementationOnce(
      () =>
        new Promise((resolve, reject) => {
          finishOrder = () => {
            if (outcome === 'éxito') resolve({ success: true, data: { id: 'po2', orderNumber: 'OC-X' } })
            else if (outcome === 'sin acuse') reject(new Error('Sin acuse'))
            else
              reject({
                response: { status: 409, data: { code: 'PURCHASE_ORDER_DUPLICATE', details: { id: 'po-x', orderNumber: 'OC-X' } } },
              })
          }
        }),
    )
    vi.mocked(supplierService.getSuppliers).mockResolvedValue({ data: [{ id: 'sup-x', name: 'Proveedor X' }] } as never)

    abrir(orden({ supplierId: '' }), 'duplicar')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Seleccionar proveedor' }))
    await user.click(await screen.findByRole('option', { name: 'Proveedor X' }))
    fireEvent.click(screen.getByRole('button', { name: 'wizard.submit' }))
    expect(await screen.findByText('wizard.savingOrder')).toBeVisible()
    expect(screen.getByPlaceholderText('Añadir nota')).toBeDisabled()
    expect(within(screen.getByText('Nombre de proveedor').parentElement!).getByRole('button', { name: 'Cambiar' })).toBeDisabled()
    expect(supplierService.createSupplier).not.toHaveBeenCalled()
    await act(async () => finishOrder())

    if (outcome === 'éxito') {
      expect(toast).toHaveBeenCalledWith({ title: 'OC-X', description: 'messages.createSuccess' })
    } else if (outcome === 'sin acuse') {
      fireEvent.click(await screen.findByRole('button', { name: 'messages.retrySave' }))
      await waitFor(() => expect(createOrder.mock.calls[1]).toEqual(createOrder.mock.calls[0]))
    } else {
      expect(await screen.findByText(/messages.duplicateCreate .*OC-X/)).toBeVisible()
    }
  })

  it('r6-7: sin red el alta de proveedor sale una vez con plazo, sin esperar la reconexión', async () => {
    const real = await vi.importActual<typeof import('@/services/supplier.service')>('@/services/supplier.service')
    vi.mocked(supplierService.createSupplier).mockImplementationOnce(real.supplierService.createSupplier)
    const controller = new AbortController()
    const plazo = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(controller.signal)
    const post = vi
      .spyOn(api, 'post')
      .mockImplementation(
        (_url, _dto, config) =>
          new Promise((_resolve, reject) => config?.signal?.addEventListener?.('abort', () => reject(new Error('timeout')))),
      )
    abrir(orden({ supplierId: '' }), 'duplicar')
    const save = await prepararProveedor()
    act(() => onlineManager.setOnline(false))
    fireEvent.click(save)
    await waitFor(() => expect(post.mock.calls[0]?.[2]).toMatchObject({ signal: controller.signal, repetible: false }))
    expect(plazo).toHaveBeenCalledWith(20_000)
    act(() => controller.abort())
    expect(await screen.findByRole('alert')).toHaveTextContent('wizard.supplierCreateError')
    act(() => onlineManager.setOnline(true))
    expect(post).toHaveBeenCalledTimes(1)
  })

  it('r6-7: el proveedor guardado después de cerrar la captura A no cambia la captura B ni le muestra un aviso', async () => {
    let finish!: (value: unknown) => void
    vi.mocked(supplierService.createSupplier).mockImplementationOnce(
      () =>
        new Promise(resolve => {
          finish = resolve
        }),
    )
    const { rerender } = abrir(orden({ supplierId: '' }), 'duplicar')
    fireEvent.click(await prepararProveedor())
    await waitFor(() => expect(finish).toBeDefined())
    rerender(orden({ id: 'different' }))
    const draft = await screen.findByRole('button', { name: 'wizard.saveDraft' })
    await act(async () => finish({ data: { id: 'sup-a' } }))
    expect(toast).not.toHaveBeenCalledWith({ description: 'wizard.supplierCreated' })
    vi.mocked(purchaseOrderService.createPurchaseOrder).mockResolvedValueOnce({ success: true, data: { id: 'new-po' } })
    await waitFor(() => expect(draft).toBeEnabled())
    fireEvent.click(draft)
    await waitFor(() =>
      expect(vi.mocked(purchaseOrderService.createPurchaseOrder).mock.calls[0]?.[1]).toMatchObject({ supplierId: 'sup1' }),
    )
  })

  it('b13: congela el alta de proveedor hasta mostrar el nombre que confirmó el servidor', async () => {
    let resolver!: (value: Awaited<ReturnType<typeof supplierService.createSupplier>>) => void
    vi.mocked(supplierService.createSupplier).mockImplementationOnce(() => new Promise(resolve => (resolver = resolve)))
    abrir(orden({ supplierId: '' }), 'duplicar')
    const submit = screen.getByRole('button', { name: 'wizard.submit' })
    const save = await prepararProveedor()
    fireEvent.click(save)
    const nombre = screen.getByLabelText('wizard.supplierName')
    await waitFor(() => expect(nombre).toBeDisabled())
    expect(submit).toBeDisabled()
    expect(screen.getByRole('dialog', { name: 'wizard.newSupplierDetails' })).toHaveTextContent('wizard.savingSupplier')
    await userEvent.setup().keyboard('{Escape}')
    expect(nombre).toBeVisible()
    await act(async () => resolver({ data: { id: 'sup-a', name: 'Proveedor A' } } as never))
    expect(await within(screen.getByText('Nombre de proveedor').parentElement!).findByText('Proveedor A')).toBeVisible()
    expect(screen.queryByLabelText('wizard.supplierName')).not.toBeInTheDocument()
    expect(submit).toBeEnabled()
    fireEvent.click(submit)
    await waitFor(() =>
      expect(purchaseOrderService.createPurchaseOrder).toHaveBeenCalledWith('ven1', expect.objectContaining({ supplierId: 'sup-a' })),
    )
  })

  it('b13: un rechazo conserva los campos del proveedor y muestra el motivo dentro de la ventana', async () => {
    vi.mocked(supplierService.createSupplier).mockRejectedValueOnce({ response: { status: 409, data: { message: 'Ese RFC ya existe.' } } })
    abrir(orden({ supplierId: '' }), 'duplicar')
    fireEvent.click(await prepararProveedor())
    const dialog = await screen.findByRole('dialog', { name: 'wizard.newSupplierDetails' })
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Ese RFC ya existe.')
    expect(within(dialog).getByLabelText('wizard.supplierName')).toHaveValue('Proveedor A')
    expect(within(dialog).getByRole('button', { name: 'wizard.saveSupplier' })).toBeEnabled()
  })

  it.each([
    new Error('Sin acuse'),
    { response: { status: 503 } },
    { response: { status: 400, data: { message: 'Ya existe un proveedor llamado Proveedor A' } } },
  ])('r13-5/r15-6: recupera el proveedor aunque cambien las mayúsculas y espacios en los extremos (%j)', async error => {
    let guardado = false
    vi.mocked(supplierService.getSuppliers).mockImplementation(async () => ({
      data: guardado
        ? [
            { id: 'otro', name: ' Proveedor A ' },
            { id: 'sup-a', name: 'Proveedor A' },
          ]
        : [{ id: 'otro', name: 'Proveedor distinto' }],
    }))
    vi.mocked(supplierService.createSupplier).mockImplementationOnce(async () => {
      guardado = true
      throw error
    })
    abrir(orden({ supplierId: '' }), 'duplicar')
    const save = await prepararProveedor()
    fireEvent.change(screen.getByLabelText('wizard.supplierName'), { target: { value: '  PROVEEDOR a  ' } })
    fireEvent.click(save)
    const dialog = await screen.findByRole('dialog', { name: 'wizard.newSupplierDetails' })
    const elegir = await within(dialog).findByRole('button', { name: /wizard.chooseExistingSupplier.*Proveedor A/ })
    expect(within(dialog).getByRole('alert')).toHaveTextContent('wizard.supplierAlreadyExists')
    await userEvent.setup().click(elegir)
    expect(screen.queryByRole('dialog', { name: 'wizard.newSupplierDetails' })).not.toBeInTheDocument()
    expect(within(screen.getByText('Nombre de proveedor').parentElement!).getByText('Proveedor A')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'wizard.submit' }))
    await waitFor(() =>
      expect(purchaseOrderService.createPurchaseOrder).toHaveBeenCalledWith('ven1', expect.objectContaining({ supplierId: 'sup-a' })),
    )
  })

  it.each([
    { nombre: 'Proveedor A', correo: 'compras@example.com', opciones: [{ name: 'Proveedor A', correo: '' }] },
    {
      nombre: 'proveedor a',
      correo: 'compras@example.com',
      opciones: [
        { name: 'PROVEEDOR A', correo: 'ventas@example.com' },
        { name: 'Proveedor A', correo: 'compras@example.com' },
      ],
    },
    {
      nombre: 'proveedor a',
      correo: null,
      opciones: [
        { name: 'PROVEEDOR A', correo: 'ventas@example.com' },
        { name: 'Proveedor A', correo: 'wizard.supplierWithoutEmail' },
      ],
    },
  ])('r16-2: ofrece las fichas correctas al guardar $nombre (correo: $correo)', async ({ nombre, correo, opciones }) => {
    vi.mocked(supplierService.getSuppliers).mockResolvedValue({
      data: [
        { id: 'sup-otro', name: 'PROVEEDOR A', email: 'ventas@example.com' },
        { id: 'sup-exacto', name: 'Proveedor A', email: correo },
      ],
    } as never)
    vi.mocked(supplierService.createSupplier).mockRejectedValueOnce({
      response: { status: 400, data: { message: 'Ya existe un proveedor con ese nombre.' } },
    })
    abrir(orden({ supplierId: '' }), 'duplicar')
    const save = await prepararProveedor('Nombre provisional')
    fireEvent.change(screen.getByLabelText('wizard.supplierName'), { target: { value: nombre } })
    fireEvent.click(save)

    const dialog = screen.getByRole('dialog', { name: 'wizard.newSupplierDetails' })
    const elecciones = await within(dialog).findAllByRole('button', { name: /wizard.chooseExistingSupplier/ })
    expect(elecciones).toHaveLength(opciones.length)
    for (const [i, opcion] of opciones.entries()) {
      const { name, correo: email } = opcion
      expect(elecciones[i]).toHaveAccessibleName(
        email
          ? `wizard.chooseExistingSupplierWithEmail ${JSON.stringify({ name, email })}`
          : `wizard.chooseExistingSupplier ${JSON.stringify({ name })}`,
      )
    }
    await userEvent.setup().click(elecciones[elecciones.length - 1])
    fireEvent.click(screen.getByRole('button', { name: 'wizard.submit' }))
    await waitFor(() =>
      expect(purchaseOrderService.createPurchaseOrder).toHaveBeenCalledWith('ven1', expect.objectContaining({ supplierId: 'sup-exacto' })),
    )
  })

  it('b13: Reintentar conserva la misma llave y el mismo proveedor aunque desaparezca de la lista', async () => {
    const client = clienteDeCompras()
    const crear = vi.mocked(purchaseOrderService.createPurchaseOrder).mockRejectedValueOnce(new Error('Sin acuse'))
    render(
      <QueryClientProvider client={client}>
        <PurchaseOrderWizard open duplicateFrom={orden()} onClose={() => {}} />
      </QueryClientProvider>,
    )
    fireEvent.click(await screen.findByRole('button', { name: 'wizard.submit' }))
    const retry = await screen.findByRole('button', { name: 'messages.retrySave' })
    act(() => client.setQueryData(['suppliers', 'ven1', { active: true }], { data: [] }))
    await screen.findByText('wizard.selectedSupplierUnavailable')
    expect(retry).toBeEnabled()
    fireEvent.click(retry)
    await waitFor(() => expect(crear.mock.calls[1]).toEqual(crear.mock.calls[0]))
  })

  it.each(['artículo', 'misma Caja', 'Paquete y Caja'])('r13-2: al elegir %s sólo se reemplaza un renglón si cambió', async selection => {
    vi.mocked(rawMaterialsApi.getAll).mockResolvedValue({ data: { data: [{ id: 'rm1', name: 'Harina', unit: 'KILOGRAM' }] } } as never)
    vi.mocked(getRawMaterialPresentations).mockResolvedValue([
      { name: 'Caja', factorToBase: '24' },
      { name: 'Paquete', factorToBase: '6' },
    ] as never)
    vi.mocked(purchaseOrderService.updatePurchaseOrder).mockResolvedValueOnce({ data: { id: 'po1' } })
    abrir(orden({ items: [{ ...orden().items[0], id: 'saved-line', presentationName: 'Caja', presentationFactor: '12' }] }))
    const user = userEvent.setup()
    const elegirUnidad = async (name: string) => {
      await user.click(await screen.findByRole('button', { name: 'wizard.purchaseUnit' }))
      await user.click(await screen.findByRole('menuitemradio', { name }))
    }
    if (selection === 'artículo') {
      await user.click(await screen.findByText('Harina', { selector: 'span.truncate' }))
      await user.click(await screen.findByRole('option', { name: /Harina/ }))
    } else {
      if (selection === 'Paquete y Caja') await elegirUnidad('Paquete')
      await elegirUnidad('Caja')
    }
    fireEvent.click(screen.getByRole('button', { name: 'actions.save' }))
    await waitFor(() =>
      expect(purchaseOrderService.updatePurchaseOrder).toHaveBeenCalledWith(
        'ven1',
        'po1',
        expect.objectContaining({
          items: [expect.objectContaining({ id: selection === 'Paquete y Caja' ? null : 'saved-line', presentationName: 'Caja' })],
        }),
      ),
    )
  })

  it('r5-8: el alta confirmada usa un POST con plazo incluso cuando no llega ninguna respuesta', async () => {
    const real = await vi.importActual<typeof import('@/services/purchaseOrder.service')>('@/services/purchaseOrder.service')
    const controller = new AbortController()
    const plazo = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(controller.signal)
    const post = vi
      .spyOn(api, 'post')
      .mockImplementation(
        (_path, _dto, config) =>
          new Promise((_resolve, reject) =>
            config?.signal?.addEventListener?.('abort', () => reject(Object.assign(new Error('canceled'), { code: 'ERR_CANCELED' }))),
          ),
      )
    vi.mocked(purchaseOrderService.createPurchaseOrder).mockImplementationOnce(real.purchaseOrderService.createPurchaseOrder)
    abrir(orden(), 'duplicar')
    await screen.findByText('IVA (16%)')
    fireEvent.click(screen.getByRole('button', { name: 'wizard.submit' }))
    await waitFor(() =>
      expect(post.mock.calls[0]?.[2]).toEqual({
        signal: controller.signal,
        repetible: false,
      }),
    )
    expect(plazo).toHaveBeenCalledWith(20_000)
    act(() => controller.abort())
    expect(await screen.findByRole('button', { name: 'messages.retrySave' })).toBeEnabled()
    expect(purchaseOrderService.updatePurchaseOrder).not.toHaveBeenCalled()
  })
})
