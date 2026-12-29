/**
 * hz:5c5a6715:D3 — al generar pólizas, unas salen y otras no (p. ej. se pagaron en un mes ya cerrado): el SERVIDOR contesta error y dice
 * cuáles faltan. La lista se vuelve a leer: sin eso seguía diciendo «Sin póliza» de las que sí salieron.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { expect, it, vi } from 'vitest'

import Expenses from '../Expenses'

const m = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), toast: vi.fn(), t: (k: string) => k }))

vi.mock('@/api', () => ({ default: { get: m.get, post: m.post } }))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/x', venue: { id: 'v1', timezone: 'America/Mexico_City' } }),
}))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true, role: 'OWNER' }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: m.toast }) }))
vi.mock('@/hooks/use-tier-feature-access', () => ({ useTierFeatureAccess: () => ({ hasAccess: true }) }))
vi.mock('@/components/billing/FeatureGate', () => ({ FeatureGate: ({ children }: { children: ReactNode }) => <>{children}</> }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: m.t, i18n: { language: 'es' } }) }))

it('unas pólizas salieron y otras no: lo dice y la lista enseña la que sí salió', async () => {
  const gasto = (posted: boolean) => ({
    id: 'e1',
    proveedorNombre: 'Taller Ruiz',
    proveedorRfc: 'AAA010101AAA',
    fechaEmision: '2027-01-10',
    metodoPago: 'PPD',
    formaPago: null,
    categoria: 'GASTO_GENERAL',
    ivaCents: 1600,
    totalCents: 11600,
    deducible: true,
    ivaAcreditable: true,
    paymentStatus: 'UNPAID',
    posted,
  })
  const lista = (posted: boolean) => ({
    data: {
      needsFiscalSetup: false,
      rfc: 'EKU9003173C9',
      expenses: [gasto(posted)],
      summary: { count: 1, totalCents: 0, ivaCents: 0, deducibleCents: 0 },
    },
  })
  m.get.mockResolvedValue(lista(false))
  const message = 'Faltan las de los gastos que se pagaron en un mes ya cerrado (2026-12): reábrelo y vuelve a generarlas.'
  m.post.mockImplementation(async () => {
    m.get.mockResolvedValue(lista(true))
    throw { response: { status: 400, data: { message } } }
  })
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <Expenses />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  await screen.findByText('expenses.notPosted')
  fireEvent.click(screen.getByRole('button', { name: 'expenses.generate' }))
  expect(await screen.findByText('expenses.posted')).toBeInTheDocument()
  expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ description: message, variant: 'destructive' }))
})
