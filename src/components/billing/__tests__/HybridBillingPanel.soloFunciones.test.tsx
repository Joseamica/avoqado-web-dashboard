// Planes libres D3a: con planes libres el plan se elige en «Tu plan»; el panel sólo maneja funciones sueltas (Codex d3 plan r1 #7).
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { expect, it, vi } from 'vitest'
import { HybridBillingPanel } from '../HybridBillingPanel'
import { hybridBilling } from '@/services/hybridBilling.service'

vi.mock('@/services/hybridBilling.service', () => ({ hybridBilling: { contracts: vi.fn(), cancelContract: vi.fn(), selection: vi.fn() } }))
vi.mock('../HybridCheckout', async () => ({
  ...(await vi.importActual('../HybridCheckout')),
  HybridCheckout: ({ sinPlanes }: { sinPlanes?: boolean }) => <p>{sinPlanes ? 'compra sin planes' : 'compra con planes'}</p>,
}))
vi.mock('react-i18next', async () => {
  const { default: d } = await import('@/locales/en/billing.json')
  return {
    useTranslation: () => ({
      i18n: { language: 'en' },
      t: (k: string, p: Record<string, unknown> = {}) =>
        String(k.split('.').reduce((v: any, s) => v?.[s], d) ?? k).replace(/\{\{(\w+)\}\}/g, (_, s) => String(p[s])),
    }),
  }
})

const contrato = (id: string, kind: 'PLAN' | 'FEATURES') => ({
  id,
  name: id,
  revision: 1,
  kind,
  definition: { kind, terms: { price: 499, currency: 'MXN', taxInclusive: true, renewal: { kind: 'SAME' } } },
  featureCodes: ['CFDI'],
  paidThrough: '2030-01-10T00:00:00Z',
  cancelAt: null,
  endedAt: null,
  pendingEffectiveAt: null,
})
const pinta = (soloFunciones?: boolean) => {
  vi.mocked(hybridBilling.contracts).mockResolvedValue({
    items: [contrato('Plan', 'PLAN'), contrato('Funciones', 'FEATURES')],
    total: 2,
    page: 1,
    pageSize: 10,
  } as never)
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>
      <HybridBillingPanel venueId="venue" canRead canManage timezone="America/Mexico_City" checkoutOpen soloFunciones={soloFunciones} />
    </QueryClientProvider>,
  )
}
// La compra abierta (pantalla completa) deja el resto fuera del árbol accesible: se busca con `hidden`.
const articulo = (nombre: string) => screen.getByRole('heading', { name: nombre, hidden: true }).closest('article') as HTMLElement

it('soloFunciones: el contrato del plan no se cancela aquí y la compra no ofrece planes; las funciones sueltas siguen', async () => {
  pinta(true)
  await screen.findByRole('heading', { name: 'Plan', hidden: true })
  expect(within(articulo('Plan')).queryByRole('button', { name: 'Cancel renewal', hidden: true })).toBeNull()
  expect(within(articulo('Funciones')).getByRole('button', { name: 'Cancel renewal', hidden: true })).toBeInTheDocument()
  expect(await screen.findByText('compra sin planes')).toBeInTheDocument()
})

it('sin soloFunciones (la página de hoy): todo igual que antes', async () => {
  pinta()
  await screen.findByRole('heading', { name: 'Plan', hidden: true })
  expect(within(articulo('Plan')).getByRole('button', { name: 'Cancel renewal', hidden: true })).toBeInTheDocument()
  expect(await screen.findByText('compra con planes')).toBeInTheDocument()
})

it('soloFunciones (Codex d3a r1 H5): el Básico híbrido de antes es el plan aunque se guarde como funciones: tampoco se cancela aquí', async () => {
  const basico = contrato('Básico', 'FEATURES')
  vi.mocked(hybridBilling.contracts).mockResolvedValue({
    items: [{ ...basico, definition: { ...basico.definition, basicPlan: true } }, contrato('Funciones', 'FEATURES')],
    total: 2,
    page: 1,
    pageSize: 10,
  } as never)
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>
      <HybridBillingPanel venueId="venue" canRead canManage timezone="America/Mexico_City" soloFunciones />
    </QueryClientProvider>,
  )
  await screen.findByRole('heading', { name: 'Básico' })
  expect(within(articulo('Básico')).queryByRole('button', { name: 'Cancel renewal' })).toBeNull()
  expect(within(articulo('Funciones')).getByRole('button', { name: 'Cancel renewal' })).toBeInTheDocument()
})

it('al pasar a soloFunciones (Codex d3a r1 H4), la cancelación que estaba abierta se cierra', async () => {
  vi.mocked(hybridBilling.contracts).mockResolvedValue({
    items: [contrato('Plan', 'PLAN')],
    total: 1,
    page: 1,
    pageSize: 10,
  } as never)
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
  const panel = (soloFunciones: boolean) => (
    <QueryClientProvider client={cliente}>
      <HybridBillingPanel venueId="venue" canRead canManage timezone="America/Mexico_City" soloFunciones={soloFunciones} />
    </QueryClientProvider>
  )
  const { rerender } = render(panel(false))
  await userEvent.click(await screen.findByRole('button', { name: 'Cancel renewal' }))
  expect(await screen.findByRole('dialog')).toBeInTheDocument()
  rerender(panel(true))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
})
