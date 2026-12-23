import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AxiosError } from 'axios'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// D56 (hz:77bc0e80:D56): lo raro de la pantalla de «Orden de compra».
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'es' } }),
}))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venue: { id: 'ven1', name: 'Tienda', timezone: 'America/Mexico_City' } }),
}))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'comprador1' } }) }))
const can = vi.hoisted(() => vi.fn((_permiso: string) => true))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can }) }))
vi.mock('@/services/supplier.service', () => ({ supplierService: { getSuppliers: vi.fn() } }))
vi.mock('@/services/inventory.service', () => ({ rawMaterialsApi: { getAll: vi.fn() }, getRawMaterialPresentations: async () => [] }))
vi.mock('@/services/menu.service', () => ({ getProducts: vi.fn() }))
vi.mock('@/services/purchaseOrder.service', async importOriginal => ({
  ...(await importOriginal<typeof import('@/services/purchaseOrder.service')>()),
  purchaseOrderService: { createPurchaseOrder: vi.fn(), updatePurchaseOrder: vi.fn() },
}))
const toast = vi.hoisted(() => vi.fn())
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))

import { rawMaterialsApi } from '@/services/inventory.service'
import { getProducts } from '@/services/menu.service'
import { purchaseOrderService } from '@/services/purchaseOrder.service'
import { supplierService } from '@/services/supplier.service'
import { PurchaseOrderWizard } from '../PurchaseOrderWizard'

const renglon = {
  rawMaterialId: 'cinsumo000000000000000001',
  rawMaterial: { id: 'cinsumo000000000000000001', name: 'Leche', unit: 'LITER' },
  quantityOrdered: 2,
  unit: 'LITER',
  unitPrice: 180,
  ivaCompra: 'IVA_16', // D8: sin IVA conocido el asistente no deja guardar
}
const proveedor = { id: 'cprov00000000000000000001', name: 'Proveedor Uno' }

function abrir(items: unknown[] = [renglon]) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <PurchaseOrderWizard open onClose={() => {}} duplicateFrom={{ supplierId: proveedor.id, supplier: proveedor, items } as never} />
    </QueryClientProvider>,
  )
  return userEvent.setup()
}
function editar(extra: Record<string, unknown> = {}) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <PurchaseOrderWizard
        open
        onClose={() => {}}
        mode="edit"
        purchaseOrder={
          {
            id: 'cpo0000000000000000000001',
            supplierId: proveedor.id,
            supplier: proveedor,
            status: 'DRAFT',
            updatedAt: '2026-12-08T00:00:00.000Z',
            orderDate: '2026-12-08T06:00:00.000Z',
            taxRate: 0,
            commissionRate: 0,
            items: [{ id: 'crenglon00000000000000001', ...renglon }],
            ...extra,
          } as never
        }
      />
    </QueryClientProvider>,
  )
}
const campo = (nombre: string) => document.querySelector<HTMLInputElement>(`input[name='${nombre}']`)!
const guardar = () => screen.getByRole('button', { name: 'wizard.submit' })
// Al «Duplicar», «Guardar» sigue apagado hasta que llega el catálogo fresco con el IVA (D8): con una máquina lenta, un clic
// inmediato no hace nada. Siempre se espera a que el botón esté listo antes de tocarlo.
const guardarListo = async () => {
  await waitFor(() => expect(guardar()).toBeEnabled())
  return guardar()
}

// El asistente es pesado: con la suite completa en paralelo, 1 s se queda corto para esperar un botón.
configure({ asyncUtilTimeout: 5_000 })
vi.setConfig({ testTimeout: 20_000 }) // la prueba espera hasta 5 s por paso: su tope no puede ser también de 5 s

describe('Orden de compra: pulido', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    can.mockImplementation(() => true)
    vi.mocked(supplierService.getSuppliers).mockResolvedValue({ data: [proveedor] } as never)
    vi.mocked(rawMaterialsApi.getAll).mockResolvedValue({
      data: { data: [{ id: renglon.rawMaterialId, name: 'Leche', unit: 'LITER', ivaCompra: 'IVA_16' }] },
    } as never)
    vi.mocked(getProducts).mockResolvedValue([] as never)
    vi.mocked(purchaseOrderService.createPurchaseOrder).mockResolvedValue({ data: { id: 'cpo0000000000000000000001' } } as never)
  })

  it.each([
    ['borrar la nota y la fecha las manda como null', true, { notes: null, expectedDeliveryDate: null }],
    ['una orden que no las tenía no manda null', false, { notes: undefined, expectedDeliveryDate: undefined }],
  ])('#6: al editar, %s', async (_caso, tenia, esperado) => {
    vi.mocked(purchaseOrderService.updatePurchaseOrder).mockResolvedValue({ data: { id: 'cpo0000000000000000000001' } } as never)
    editar({ expectedDeliveryDate: tenia ? '2026-12-20T06:00:00.000Z' : null, notes: tenia ? 'Tocar por atrás' : null })
    const user = userEvent.setup()
    if (tenia) {
      await user.clear(screen.getByPlaceholderText('Añadir nota'))
      fireEvent.change(document.getElementById('expected-delivery-date')!, { target: { value: '' } })
    }
    await user.click(document.querySelector<HTMLButtonElement>('[data-tour=po-wizard-submit]')!)
    await waitFor(() => expect(purchaseOrderService.updatePurchaseOrder).toHaveBeenCalled())
    const enviado = vi.mocked(purchaseOrderService.updatePurchaseOrder).mock.calls[0][2]
    expect({ notes: enviado.notes, expectedDeliveryDate: enviado.expectedDeliveryDate }).toEqual(esperado)
  })

  it('#18: sin red dice que NO se guardó, sin «no pudimos confirmar»', async () => {
    vi.mocked(purchaseOrderService.createPurchaseOrder).mockRejectedValue(new AxiosError('Offline', 'ERR_INTERNET_DISCONNECTED'))
    const user = abrir()
    await user.click(await guardarListo())
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ description: 'messages.saveOffline', variant: 'destructive' }))
    expect(screen.queryByText('messages.unconfirmedSave')).toBeNull()
    expect(guardar()).toBeEnabled()
  })

  it('#18: reintentar sin red un guardado en duda no afirma que no se guardó', async () => {
    vi.mocked(purchaseOrderService.createPurchaseOrder)
      .mockRejectedValueOnce(new AxiosError('Network Error', 'ERR_NETWORK'))
      .mockRejectedValue(new AxiosError('Offline', 'ERR_INTERNET_DISCONNECTED'))
    const user = abrir()
    await user.click(await guardarListo())
    await user.click(await screen.findByRole('button', { name: 'messages.retrySave' }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ description: 'common:errors.offline', variant: 'destructive' }))
    expect(toast).not.toHaveBeenCalledWith({ description: 'messages.saveOffline', variant: 'destructive' })
    expect(screen.getByText('messages.unconfirmedSave')).toBeInTheDocument()
  })

  it.each([
    ['cantidad', { quantityOrdered: 0 }, 'items.0.quantityOrdered', 'validation.invalidQuantity'],
    ['precio', { unitPrice: 0 }, 'items.0.unitPrice', 'validation.invalidPrice'],
  ])('#20 y #25: con %s en 0 marca ese campo y lo enfoca; al corregirlo se desmarca', async (_n, cambio, nombre, aviso) => {
    const user = abrir([{ ...renglon, ...cambio }])
    await user.click(await guardarListo())
    expect(purchaseOrderService.createPurchaseOrder).not.toHaveBeenCalled()
    await waitFor(() => expect(campo(nombre)).toHaveFocus())
    expect(campo(nombre)).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByText(aviso)).toBeInTheDocument()
    await user.type(campo(nombre), '3')
    expect(screen.queryByText(aviso)).toBeNull()
    expect(campo(nombre)).toHaveAttribute('aria-invalid', 'false')
  })

  it('#19: un «-1» dice que no puede ser negativo, no que lo escribas sin comas', async () => {
    const user = abrir()
    await user.clear(campo('items.0.quantityOrdered'))
    await user.type(campo('items.0.quantityOrdered'), '-1')
    await user.click(await guardarListo())
    expect(screen.getByText('validation.negativeNumber')).toBeInTheDocument()
    expect(screen.queryByText('validation.unreadableNumber')).toBeNull()
    expect(purchaseOrderService.createPurchaseOrder).not.toHaveBeenCalled()
  })

  it('#20: con cantidad 0 se marca el campo, y tocar dos veces no apila el mismo aviso', async () => {
    const dismiss = vi.fn()
    toast.mockReturnValue({ dismiss })
    const user = abrir()
    await user.clear(campo('items.0.quantityOrdered'))
    await user.type(campo('items.0.quantityOrdered'), '0')
    await user.click(await guardarListo())
    expect(campo('items.0.quantityOrdered')).toHaveFocus()
    expect(campo('items.0.quantityOrdered')).toHaveAttribute('aria-invalid', 'true')
    expect(dismiss).not.toHaveBeenCalled()
    await user.click(await guardarListo())
    expect(dismiss).toHaveBeenCalledTimes(1)
    expect(purchaseOrderService.createPurchaseOrder).not.toHaveBeenCalled()
  })

  it('#15: sin permiso de editar, «Guardar» de un borrador ya abierto se apaga y dice por qué', async () => {
    can.mockImplementation(permiso => permiso !== 'inventory:update')
    editar()
    expect(document.querySelector('[data-tour=po-wizard-submit]')).toBeDisabled()
    expect(screen.getByText('wizard.editPermissionRequired')).toBeInTheDocument()
  })

  it('#26: al editar no se ofrece cambiar de proveedor: el SERVIDOR no lo cambia', async () => {
    editar()
    const fila = document.querySelector<HTMLElement>('[data-tour=po-wizard-supplier]')!
    expect(await within(fila).findByText('Proveedor Uno')).toBeInTheDocument()
    expect(within(fila).queryByRole('button')).toBeNull()
    expect(within(fila).getByText('wizard.supplierLocked')).toBeInTheDocument()
  })

  it('#26: «Cambiar» abre la lista sin quitar el proveedor elegido', async () => {
    const user = abrir()
    // Hay otro «Cambiar» (la dirección): el del proveedor está en su renglón.
    const fila = document.querySelector<HTMLElement>('[data-tour=po-wizard-supplier]')!
    await user.click(await within(fila).findByRole('button', { name: 'Cambiar' }))
    expect(screen.getByPlaceholderText('wizard.searchSupplierPlaceholder')).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByPlaceholderText('wizard.searchSupplierPlaceholder')).toBeNull()
    await user.click(await guardarListo())
    await waitFor(() => expect(purchaseOrderService.createPurchaseOrder).toHaveBeenCalled())
    expect((vi.mocked(purchaseOrderService.createPurchaseOrder).mock.calls[0][1] as { supplierId: string }).supplierId).toBe(proveedor.id)
  })

  it.each([
    [true, 1],
    [false, 0],
  ])('#15: con permiso de crear: %s, se ofrece dar de alta un proveedor %s veces', async (puede, veces) => {
    can.mockImplementation(permiso => permiso !== 'inventory:create' || puede)
    const user = abrir()
    const fila = document.querySelector<HTMLElement>('[data-tour=po-wizard-supplier]')!
    await user.click(await within(fila).findByRole('button', { name: 'Cambiar' }))
    await user.type(screen.getByPlaceholderText('wizard.searchSupplierPlaceholder'), 'No existe')
    expect(await screen.findByText('wizard.noSuppliersFound')).toBeInTheDocument()
    expect(screen.queryAllByRole('button', { name: 'wizard.createSupplier' })).toHaveLength(veces)
  })
})
