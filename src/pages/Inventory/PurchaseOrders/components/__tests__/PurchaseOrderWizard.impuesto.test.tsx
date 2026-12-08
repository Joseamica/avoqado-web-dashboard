import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// D43 (hz:77bc0e80:D43, Codex r1 #3, #4, #7 y r2 #1-#4, #6): el impuesto que se ve es el que se guarda, con UNA escritura, y una
// recarga no borra lo escrito.
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string, o?: object) => (o ? `${k} ${JSON.stringify(o)}` : k), i18n: { language: 'es' } }),
}))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venue: { id: 'ven1', name: 'Tienda' } }) }))
vi.mock('@/services/supplier.service', () => ({ supplierService: { getSuppliers: vi.fn() } }))
vi.mock('@/services/inventory.service', () => ({ rawMaterialsApi: { getAll: vi.fn() } }))
vi.mock('@/services/menu.service', () => ({ getProducts: vi.fn() }))
const toast = vi.hoisted(() => vi.fn())
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/services/purchaseOrder.service', async importOriginal => {
  const real = await importOriginal<typeof import('@/services/purchaseOrder.service')>()
  return {
    ...real,
    purchaseOrderService: {
      ...real.purchaseOrderService,
      createPurchaseOrder: vi.fn(),
      updatePurchaseOrder: vi.fn(),
      updatePurchaseOrderFees: vi.fn(),
    },
  }
})

import { rawMaterialsApi } from '@/services/inventory.service'
import { getProducts } from '@/services/menu.service'
import { purchaseOrderService } from '@/services/purchaseOrder.service'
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

/** `editar` abre «Editar orden»; si no, «Duplicar» (el impuesto se puede cambiar, como en una orden nueva). */
function abrir(po: ReturnType<typeof orden>, modo: 'editar' | 'duplicar' = 'editar') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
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
    vi.mocked(supplierService.getSuppliers).mockResolvedValue({ data: [] } as never)
    vi.mocked(rawMaterialsApi.getAll).mockResolvedValue({ data: { data: [] } } as never)
    vi.mocked(getProducts).mockResolvedValue([])
    vi.mocked(purchaseOrderService.createPurchaseOrder).mockResolvedValue({ data: { id: 'po2' } } as never)
    vi.mocked(purchaseOrderService.updatePurchaseOrder).mockResolvedValue({ data: {} } as never)
    vi.mocked(purchaseOrderService.updatePurchaseOrderFees).mockResolvedValue({ data: {} } as never)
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
    abrir(orden({ updatedAt: '2026-12-07T18:00:00.123Z' }))
    await screen.findByText('IVA (16%)')
    await user.click(screen.getByRole('button', { name: 'actions.save' }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ description: 'messages.changedWhileEditing', variant: 'destructive' }))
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
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ description: 'messages.unconfirmedSave', variant: 'destructive' }))
    expect(toast).not.toHaveBeenCalledWith({ description: 'messages.updateError', variant: 'destructive' })
    // Un solo desenlace: al editar no sale también «Error al enviar la orden para aprobación» (Codex r2 #6).
    expect(toast).not.toHaveBeenCalledWith({ description: 'actions.submitApprovalError', variant: 'destructive' })
    expect(toast).toHaveBeenCalledTimes(1)
  })

  it('🔴 un 504 del intermediario al guardar también dice que no se pudo confirmar, con un solo aviso (Codex r2 #6)', async () => {
    const user = userEvent.setup()
    vi.mocked(purchaseOrderService.updatePurchaseOrder).mockRejectedValue({ response: { status: 504, data: '<html>Gateway</html>' } })
    abrir(orden({ updatedAt: '2026-12-07T18:00:00.123Z' }))
    await screen.findByText('IVA (16%)')
    await user.click(screen.getByRole('button', { name: 'actions.save' }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ description: 'messages.unconfirmedSave', variant: 'destructive' }))
    expect(toast).toHaveBeenCalledTimes(1)
  })

  it('🔴 «Crear Orden» crea y la confirma con UN solo aviso de «creada» (Codex r3 #5)', async () => {
    const user = userEvent.setup()
    abrir(orden(), 'duplicar')
    await screen.findByText('IVA (16%)')
    await user.click(screen.getByRole('button', { name: 'wizard.submit' }))
    await waitFor(() => expect(purchaseOrderService.updatePurchaseOrder).toHaveBeenCalledWith('ven1', 'po2', { status: 'CONFIRMED' }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ description: 'messages.createSuccess' }))
    expect(toast).toHaveBeenCalledTimes(1)
  })

  it('🔴 si se pierde la respuesta del alta, dice que no se pudo confirmar si se creó (no «Error al crear») y no la confirma a ciegas (Codex r3 #5)', async () => {
    const user = userEvent.setup()
    vi.mocked(purchaseOrderService.createPurchaseOrder).mockRejectedValue(
      Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK' }),
    )
    abrir(orden(), 'duplicar')
    await screen.findByText('IVA (16%)')
    await user.click(screen.getByRole('button', { name: 'wizard.submit' }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ description: 'messages.unconfirmedCreate', variant: 'destructive' }))
    expect(toast).toHaveBeenCalledTimes(1)
    expect(purchaseOrderService.updatePurchaseOrder).not.toHaveBeenCalled()
  })

  it('🔴 si se creó pero no se pudo pasar a «Confirmada», lo dice así y no como un error de aprobación (Codex r3 #5)', async () => {
    const user = userEvent.setup()
    vi.mocked(purchaseOrderService.updatePurchaseOrder).mockRejectedValue({ response: { status: 500, data: { message: 'x' } } })
    abrir(orden(), 'duplicar')
    await screen.findByText('IVA (16%)')
    await user.click(screen.getByRole('button', { name: 'wizard.submit' }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ description: 'messages.createdNotConfirmed', variant: 'destructive' }))
    expect(toast).toHaveBeenCalledTimes(1)
  })

  it('un error del alta con respuesta (400) sigue diciendo «Error al crear la orden», una vez', async () => {
    const user = userEvent.setup()
    vi.mocked(purchaseOrderService.createPurchaseOrder).mockRejectedValue({ response: { status: 400, data: { message: 'x' } } })
    abrir(orden(), 'duplicar')
    await screen.findByText('IVA (16%)')
    await user.click(screen.getByRole('button', { name: 'wizard.submit' }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ description: 'messages.createError', variant: 'destructive' }))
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

  it('🔴 «Crear Orden» sigue apagado mientras la pasa a «Confirmada»: un segundo toque no crea otra orden (D51 r4 #1)', async () => {
    const user = userEvent.setup()
    let confirmar!: (v: unknown) => void
    vi.mocked(purchaseOrderService.updatePurchaseOrder).mockImplementation(() => new Promise(r => (confirmar = r)) as never)
    abrir(orden(), 'duplicar')
    await screen.findByText('IVA (16%)')
    const crear = screen.getByRole('button', { name: 'wizard.submit' })
    await user.click(crear)
    await waitFor(() => expect(purchaseOrderService.updatePurchaseOrder).toHaveBeenCalledWith('ven1', 'po2', { status: 'CONFIRMED' }))
    expect(crear).toBeDisabled()
    expect(screen.getByRole('button', { name: 'wizard.saveDraft' })).toBeDisabled()
    await user.click(crear)
    expect(purchaseOrderService.createPurchaseOrder).toHaveBeenCalledTimes(1)
    confirmar({ data: {} })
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
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ description: 'messages.createError', variant: 'destructive' }))
  })
})
