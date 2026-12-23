import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import i18next from 'i18next'
import { I18nextProvider } from 'react-i18next'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import api from '@/api'
import inventory from '@/locales/es/inventory.json'
import purchaseOrders from '@/locales/es/purchaseOrders.json'
import { Unit } from '@/services/purchaseOrder.service'
import { AutoReorderReviewPanel } from './AutoReorderReviewPanel'

const access = vi.hoisted(() => ({ can: true }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => access.can }) }))
const toast = vi.hoisted(() => vi.fn())
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  toast.mockClear()
  access.can = true
})
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ fullBasePath: '/venues/test' }) }))

it('distingue lata, litro y kilogramo en la revisión de una orden Por enviar', async () => {
  const i18n = i18next.createInstance()
  await i18n.init({ lng: 'es', resources: { es: { inventory, purchaseOrders } } })
  const items = [
    { name: 'Tomate', unit: Unit.CAN },
    { name: 'Aceite', unit: Unit.LITER },
    { name: 'Harina', unit: Unit.KILOGRAM },
  ].map(item => ({ ...item, quantity: '1', unitPrice: '10.00', total: '10.00' }))
  render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <AutoReorderReviewPanel
            venueId="venue"
            orderId="po"
            orderNumber="PO-1"
            orderQuery={{ isError: false, isFetching: false, isPaused: false, error: null, refetch: vi.fn() }}
            state={{
              state: 'PENDING',
              reviewKey: 'seen',
              review: {
                orderNumber: 'PO-1',
                venueName: 'Sucursal',
                supplierName: 'Proveedor',
                to: 'qa@example.invalid',
                shippingAddress: 'Domicilio',
                items,
                subtotal: '30.00',
                tax: '4.80',
                total: '34.80',
              },
            }}
          />
        </MemoryRouter>
      </QueryClientProvider>
    </I18nextProvider>,
  )
  expect(within(screen.getByRole('row', { name: /Tomate/ })).getByText('1 Lata')).toBeVisible()
  expect(within(screen.getByRole('row', { name: /Aceite/ })).getByText('1 Litro')).toBeVisible()
  expect(within(screen.getByRole('row', { name: /Harina/ })).getByText('1 Kilogramo')).toBeVisible()
})

const review = {
  state: 'PENDING' as const,
  reviewKey: 'seen',
  review: {
    orderNumber: 'PO-1',
    venueName: 'Sucursal',
    supplierName: 'Proveedor',
    to: 'qa@example.invalid',
    shippingAddress: 'Domicilio',
    items: [{ name: 'Tomate', unit: Unit.CAN, quantity: '1', unitPrice: '10.00', total: '10.00' }],
    subtotal: '10.00',
    tax: '1.60',
    total: '11.60',
  },
}

async function mountPanel(client = new QueryClient()) {
  const i18n = i18next.createInstance()
  await i18n.init({ lng: 'es', resources: { es: { inventory, purchaseOrders } } })
  render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <AutoReorderReviewPanel
            venueId="venue"
            orderId="po"
            orderNumber="PO-1"
            orderQuery={{ isError: false, isFetching: false, isPaused: false, error: null, refetch: vi.fn() }}
            state={review}
          />
        </MemoryRouter>
      </QueryClientProvider>
    </I18nextProvider>,
  )
  return client
}

const rechazo = { isAxiosError: true, response: { status: 409, data: { message: 'Esta orden ya no está «Por enviar».' } } }

it('full-testing F1: si otra pestaña ya la envió, el motivo del rechazo sale en un aviso que no se va con el panel', async () => {
  const client = new QueryClient()
  // Lo que la relectura trae: la orden ya no está «Por enviar».
  client.setQueryData(['purchase-order', 'venue', 'po'], { data: { autoReorderReview: { state: 'SENT' } } })
  vi.spyOn(api, 'post').mockRejectedValue(rechazo)
  await mountPanel(client)
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar pedido' }))
  fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Cancelar pedido' }))
  await waitFor(() => expect(toast).toHaveBeenCalledWith({ description: 'Esta orden ya no está «Por enviar».', variant: 'destructive' }))
})

it('full-testing F1: si la orden sigue «Por enviar», el rechazo se queda en el aviso del panel, sin repetirlo', async () => {
  const client = new QueryClient()
  client.setQueryData(['purchase-order', 'venue', 'po'], { data: { autoReorderReview: { state: 'PENDING' } } })
  vi.spyOn(api, 'post').mockRejectedValue(rechazo)
  await mountPanel(client)
  fireEvent.click(screen.getByRole('button', { name: 'Enviar al proveedor' }))
  expect(await screen.findByText('Esta orden ya no está «Por enviar».')).toBeVisible()
  expect(toast).not.toHaveBeenCalled()
})

it('full-testing W2: sin permiso de cambiar el inventario, el borrador dice por qué no hay botones', async () => {
  access.can = false
  await mountPanel()
  expect(screen.getByText('No tienes permiso para enviar ni cancelar esta orden. Pídeselo a tu administrador.')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Enviar al proveedor' })).not.toBeInTheDocument()
})

it('full-testing F-1: tras enviar, los botones siguen apagados aunque la pantalla todavía muestre «Por enviar»', async () => {
  // La relectura termina sin traer el estado nuevo (el aviso del socket la canceló): el panel sigue montado con el estado viejo.
  const post = vi.spyOn(api, 'post').mockResolvedValue({ data: {} })
  await mountPanel()
  fireEvent.click(screen.getByRole('button', { name: 'Enviar al proveedor' }))
  await waitFor(() => expect(post).toHaveBeenCalledTimes(1))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Enviar al proveedor' })).toBeDisabled())
  // Se le da tiempo a la mutación de terminar: no vuelven a quedar activos.
  await new Promise(resolve => setTimeout(resolve, 50))
  expect(screen.getByRole('button', { name: 'Enviar al proveedor' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Cancelar pedido' })).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: 'Enviar al proveedor' }))
  expect(post).toHaveBeenCalledTimes(1)
})

it('re-prueba W-n1: con la cancelación en curso, Escape no cierra la ventana ni vuelve a ofrecer los botones', async () => {
  let responder: (value: unknown) => void = () => undefined
  const post = vi.spyOn(api, 'post').mockReturnValue(new Promise(resolve => (responder = resolve)) as any)
  await mountPanel()
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar pedido' }))
  const ventana = await screen.findByRole('alertdialog')
  fireEvent.click(within(ventana).getByRole('button', { name: 'Cancelar pedido' }))
  await waitFor(() => expect(post).toHaveBeenCalledTimes(1))
  fireEvent.keyDown(ventana, { key: 'Escape' })
  expect(screen.getByRole('alertdialog')).toBeInTheDocument()
  expect(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Cancelar pedido' })).toBeDisabled()
  responder({ data: {} })
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
})
