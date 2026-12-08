import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import i18next from 'i18next'
import { I18nextProvider } from 'react-i18next'
import { MemoryRouter } from 'react-router-dom'
import { expect, it, vi } from 'vitest'
import inventory from '@/locales/es/inventory.json'
import purchaseOrders from '@/locales/es/purchaseOrders.json'
import { Unit } from '@/services/purchaseOrder.service'
import { AutoReorderReviewPanel } from './AutoReorderReviewPanel'

vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true }) }))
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
