import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const tier = vi.hoisted(() => ({ hasAccess: false }))

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venue: { id: 'venue' }, fullBasePath: '/venues/test' }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true }) }))
vi.mock('@/hooks/use-tier-feature-access', () => ({ useTierFeatureAccess: () => ({ hasAccess: tier.hasAccess }) }))
// El candado real trae precios y planes; aquí sólo importa que SE PINTE cuando no hay función y que el recuadro quede detrás.
vi.mock('@/components/billing/FeatureGate', () => ({
  FeatureGate: ({ children }: { children: React.ReactNode }) =>
    tier.hasAccess ? <>{children}</> : <div data-testid="candado-de-plan"><div aria-hidden>{children}</div></div>,
}))
vi.mock('@/components/PermissionGate', () => ({ PermissionGate: ({ children }: { children: React.ReactNode }) => <>{children}</> }))
vi.mock('@/utils/datetime', () => ({ useVenueDateTime: () => ({ formatCalendarDate: (d: string) => d }) }))
vi.mock('@/services/purchaseOrderInvoice.service', () => ({
  purchaseOrderInvoiceService: { list: vi.fn(), attach: vi.fn() },
}))

import { purchaseOrderInvoiceService } from '@/services/purchaseOrderInvoice.service'
import { InvoiceSection } from './InvoiceSection'

const pintar = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <InvoiceSection venueId="venue" purchaseOrderId="po" />
      </MemoryRouter>
    </QueryClientProvider>,
  )

beforeEach(() => vi.mocked(purchaseOrderInvoiceService.list).mockReset().mockResolvedValue([]))
afterEach(cleanup)

// D60: un DUEÑO en plan Gratis veía en rojo «No tienes permiso para ver esta información.» (el 403 era de PLAN, no de permiso).
it('🔴 sin la función CFDI: candado de plan, no se pregunta al servidor y «Subir factura» no se puede usar', async () => {
  tier.hasAccess = false
  pintar()
  expect(screen.getByTestId('candado-de-plan')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'invoices.upload', hidden: true })).toBeDisabled()
  await new Promise(r => setTimeout(r, 20))
  expect(purchaseOrderInvoiceService.list).not.toHaveBeenCalled()
  expect(screen.queryByText('loadFailure.forbidden')).toBeNull()
})

it('con la función CFDI: sin candado y lee las facturas de la orden', async () => {
  tier.hasAccess = true
  pintar()
  await waitFor(() => expect(purchaseOrderInvoiceService.list).toHaveBeenCalledWith('venue', 'po'))
  expect(screen.queryByTestId('candado-de-plan')).toBeNull()
  expect(screen.getByRole('button', { name: 'invoices.upload' })).toBeEnabled()
})
