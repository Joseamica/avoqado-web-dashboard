// Planes libres D3a: con planes libres la compra de funciones sueltas no vende planes; el plan se elige en «Tu plan» (Codex d3 plan r1 #7).
import { render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, expect, it, vi } from 'vitest'
import { hybridBilling, type HybridOffer } from '@/services/hybridBilling.service'
import { saveHybridDraft } from '@/lib/hybridIntent'
import { HybridCheckout } from '../HybridCheckout'

vi.mock('@/services/hybridBilling.service', () => ({
  hybridBilling: Object.fromEntries(
    ['offers', 'offer', 'current', 'purchase', 'quote', 'accept', 'resume', 'cancel', 'replacements'].map(k => [k, vi.fn()]),
  ),
}))
vi.mock('@/api', () => ({
  getConnectionStatus: () => ({ isOnline: true, isServerReachable: true }),
  subscribeToConnection: () => () => {},
}))
vi.mock('../FeatureCatalogBrowser', () => ({ FeatureCatalogBrowser: () => <div>Full catalog</div> }))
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

const terms = {
  currency: 'MXN',
  interval: 'MONTHLY',
  price: 599,
  taxIncluded: true,
  promotionCycles: null,
  renewal: { kind: 'SAME_PRICE' },
}
const PLAN = {
  id: 'pub_plan',
  name: 'Básico',
  slug: 'basico',
  definition: { schemaVersion: 1, kind: 'PLAN', planId: 'basico', terms },
  includedFeatureCodes: ['RESERVATIONS'],
  purchaseAvailable: true,
  placesRemaining: null,
  endsAt: null,
} as unknown as HybridOffer
const FUNCION = {
  id: 'pub_cfdi',
  name: 'Invoicing',
  slug: 'invoicing',
  definition: { schemaVersion: 1, kind: 'FEATURES', featureCodes: ['CFDI'], terms },
  includedFeatureCodes: ['CFDI'],
  purchaseAvailable: true,
  placesRemaining: null,
  endsAt: null,
} as unknown as HybridOffer
const NOTA = 'Plans are chosen in «Your plan», above.'
/** La tarjeta de la oferta (con su botón), no su renglón en «Your selection». */
const tarjetaDe = (nombre: string) =>
  screen
    .getAllByRole('heading', { name: nombre })
    .map(h => h.closest('article'))
    .find(a => a && within(a).queryByRole('button', { name: /offer$/ })) as HTMLElement
const montar = (sinPlanes?: boolean) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      <HybridCheckout venueId="venue" sinPlanes={sinPlanes} />
    </QueryClientProvider>,
  )

beforeEach(() => {
  const values = new Map<string, string>()
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => values.get(k) ?? null,
      setItem: (k: string, v: string) => values.set(k, v),
      removeItem: (k: string) => values.delete(k),
    },
  })
  vi.mocked(hybridBilling.offers)
    .mockReset()
    .mockResolvedValue({ items: [PLAN, FUNCION], total: 2, page: 1, pageSize: 6 } as never)
  vi.mocked(hybridBilling.offer)
    .mockReset()
    .mockImplementation(async slug => (slug === 'basico' ? PLAN : FUNCION))
  vi.mocked(hybridBilling.current).mockReset().mockResolvedValue(null)
  vi.mocked(hybridBilling.replacements).mockReset().mockResolvedValue({ items: [], total: 0, standaloneFeatureCodes: [] })
})

it('sinPlanes: la oferta de un plan se ve con su aviso y su botón apagado; la de funciones se sigue eligiendo', async () => {
  montar(true)
  await waitFor(() => expect(within(tarjetaDe('Invoicing')).getByRole('button', { name: 'Add offer' })).toBeEnabled())
  expect(within(tarjetaDe('Básico')).getByRole('button', { name: 'Add offer' })).toBeDisabled()
  expect(within(tarjetaDe('Básico')).getByText(NOTA)).toBeInTheDocument()
})

it('sinPlanes: una selección guardada con un plan vuelve sin el plan', async () => {
  saveHybridDraft('venue', {
    lines: [
      { id: 'pub_plan', slug: 'basico', codes: [] },
      { id: 'pub_cfdi', slug: 'invoicing', codes: [] },
    ],
    replace: [],
    drop: [],
  })
  montar(true)
  await waitFor(() => expect(within(tarjetaDe('Invoicing')).getByRole('button', { name: 'Remove offer' })).toBeInTheDocument())
  expect(within(tarjetaDe('Básico')).getByRole('button', { name: 'Add offer' })).toBeDisabled()
})

it('sin sinPlanes (la compra de hoy): el plan se elige como siempre', async () => {
  montar()
  await waitFor(() => expect(within(tarjetaDe('Básico')).getByRole('button', { name: 'Add offer' })).toBeEnabled())
  expect(screen.queryByText(NOTA)).toBeNull()
})
