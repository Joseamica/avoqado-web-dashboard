import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venue: { id: 'venue' }, fullBasePath: '/venues/test' }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true }) }))
vi.mock('@/hooks/use-tier-feature-access', () => ({ useTierFeatureAccess: () => ({ hasAccess: true }) }))
vi.mock('@/components/PermissionGate', () => ({ PermissionGate: ({ children }: { children: React.ReactNode }) => <>{children}</> }))
vi.mock('@/utils/datetime', () => ({ useVenueDateTime: () => ({ formatCalendarDate: (d: string) => d }) }))
vi.mock('@/services/purchaseOrderInvoice.service', () => ({
  purchaseOrderInvoiceService: {
    list: vi.fn().mockResolvedValue([]),
    attach: vi.fn().mockResolvedValue({ id: 'inv', matchStatus: 'MATCHED' }),
  },
}))

import { InvoiceSection } from './InvoiceSection'

afterEach(cleanup)

// D51 (Codex r2 #1): conciliar la factura cambia la versión de la orden en el SERVIDOR. Si la pantalla no vuelve a leer la orden,
// «Editar tarifas» o «Editar» abiertos después en la misma pantalla mandan una versión vencida y la persona ve «La orden cambió
// mientras la editabas» por su propio cambio.
it('🔴 al conciliar una factura vuelve a leer la orden, no sólo sus facturas', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const invalidar = vi.spyOn(client, 'invalidateQueries')
  const { container } = render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <InvoiceSection venueId="venue" purchaseOrderId="po" />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  const archivo = new File(['<cfdi/>'], 'factura.xml', { type: 'text/xml' })
  Object.defineProperty(archivo, 'text', { value: async () => '<cfdi/>' })
  fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [archivo] } })
  await waitFor(() => expect(invalidar).toHaveBeenCalledWith({ queryKey: ['purchase-order', 'venue', 'po'] }))
  expect(invalidar).toHaveBeenCalledWith({ queryKey: ['purchase-orders', 'venue'] })
})
