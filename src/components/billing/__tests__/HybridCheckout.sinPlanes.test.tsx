// Planes libres D3a: con planes libres la compra de funciones sueltas no vende planes; el plan se elige en «Tu plan» (Codex d3 plan r1 #7).
import { render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, it, vi } from 'vitest'
import { hybridBilling, type HybridOffer } from '@/services/hybridBilling.service'
import { saveHybridAttempt, saveHybridDraft } from '@/lib/hybridIntent'
import { HybridCheckout } from '../HybridCheckout'

vi.mock('@/services/hybridBilling.service', () => ({
  hybridBilling: Object.fromEntries(
    ['offers', 'offer', 'current', 'purchase', 'quote', 'accept', 'resume', 'cancel', 'replacements', 'featureGrid'].map(k => [k, vi.fn()]),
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
  // Las funciones con precio tienen sus pruebas en `HybridCheckout.funcionesSueltas.test.tsx`.
  vi.mocked(hybridBilling.featureGrid)
    .mockReset()
    .mockResolvedValue({ purchasesEnabled: true, entries: [] } as never)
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

// Codex d3a r1: sin planes, nada que reemplace, retome o pague un plan; las funciones sueltas siguen igual.
const SUB_DEL_PLAN = {
  items: [{ subscriptionId: 'sub_plan', featureCodes: ['RESERVATIONS'], replaceable: true }],
  total: 1,
  standaloneFeatureCodes: [],
}
const linea = (extra: object = {}) => ({
  publicationId: 'pub_cfdi',
  name: 'Invoicing',
  kind: 'FEATURES',
  featureCodes: ['CFDI'],
  terms,
  ...extra,
})
const cotizada = (lines: object[], extra: object = {}) => ({
  id: 'purchase_1',
  status: 'QUOTED',
  quoteHash: 'hash',
  quoteExpiresAt: '2030-01-01T00:00:00.000Z',
  paymentExpiresAt: null,
  lastIssue: null,
  quote: {
    schemaVersion: 1,
    lines,
    total: '599.00',
    dueNow: '599.00',
    credit: '0.00',
    existingBalance: '0.00',
    creditBalanceAfter: '0.00',
    replaces: [],
    droppedFeatureCodes: [],
    featureCodes: ['CFDI'],
    ...extra,
  },
})

it('sinPlanes (H2): no ofrece reemplazar suscripciones', async () => {
  vi.mocked(hybridBilling.replacements).mockResolvedValue(SUB_DEL_PLAN)
  montar(true)
  await waitFor(() => expect(within(tarjetaDe('Invoicing')).getByRole('button', { name: 'Add offer' })).toBeEnabled())
  expect(screen.queryByText('Subscriptions to replace')).toBeNull()
})

it('sinPlanes (H2): una selección guardada que reemplazaba una suscripción vuelve sin reemplazar ni quitar nada', async () => {
  vi.mocked(hybridBilling.replacements).mockResolvedValue(SUB_DEL_PLAN)
  vi.mocked(hybridBilling.quote)
    .mockReset()
    .mockResolvedValue(cotizada([linea()]) as never)
  saveHybridDraft('venue', { lines: [{ id: 'pub_cfdi', slug: 'invoicing', codes: [] }], replace: ['sub_plan'], drop: ['RESERVATIONS'] })
  montar(true)
  const revisar = await screen.findByRole('button', { name: 'Review quote' })
  await waitFor(() => expect(revisar).toBeEnabled())
  await userEvent.click(revisar)
  await waitFor(() =>
    expect(hybridBilling.quote).toHaveBeenCalledWith('venue', {
      lines: [{ publicationId: 'pub_cfdi', selectedFeatureCodes: [] }],
      replaceSubscriptionIds: [],
      dropFeatureCodes: [],
    }),
  )
})

it('sinPlanes (H5): el Básico híbrido de antes es un plan: se ve con su aviso y su botón apagado', async () => {
  const BASICO_VIEJO = {
    ...FUNCION,
    id: 'pub_basico_viejo',
    name: 'Plan Básico',
    slug: 'plan-basico',
    definition: { schemaVersion: 1, kind: 'FEATURES', featureCodes: ['RESERVATIONS'], basicPlan: true, terms },
    includedFeatureCodes: ['RESERVATIONS'],
  } as unknown as HybridOffer
  vi.mocked(hybridBilling.offers).mockResolvedValue({ items: [BASICO_VIEJO, FUNCION], total: 2, page: 1, pageSize: 6 } as never)
  montar(true)
  await waitFor(() => expect(within(tarjetaDe('Invoicing')).getByRole('button', { name: 'Add offer' })).toBeEnabled())
  expect(within(tarjetaDe('Plan Básico')).getByRole('button', { name: 'Add offer' })).toBeDisabled()
  expect(within(tarjetaDe('Plan Básico')).getByText(NOTA)).toBeInTheDocument()
})

it.each([
  ['con un plan', [linea({ publicationId: 'pub_plan', name: 'Básico', kind: 'PLAN', planId: 'basico' })], {}],
  ['que cobra la tarjeta guardada del Básico', [linea()], { paymentMethodId: 'pm_1' }],
])('sinPlanes (H3): una cotización guardada %s no se paga aquí: «habla con nosotros»', async (_, lines, extra) => {
  saveHybridAttempt('venue', { id: 'purchase_1', clientKey: 'k' })
  vi.mocked(hybridBilling.purchase)
    .mockReset()
    .mockResolvedValue(cotizada(lines, extra) as never)
  montar(true)
  expect(await screen.findByText('To change your plan, talk to us.')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Talk to us' })).toHaveAttribute('href', expect.stringContaining('https://wa.me/'))
  expect(screen.queryByRole('button', { name: /^Accept/ })).toBeNull()
  expect(screen.queryByRole('checkbox')).toBeNull()
})

it.each([
  ['', {}],
  // hz:e5b93316:D6 · «Pasar a Gratis y conservar funciones»: cambia su plan por funciones, y eso sí se paga aquí.
  [' que reemplaza su plan', { replaces: ['sub_plan'] }],
])('sinPlanes: una cotización guardada de funciones sueltas%s se sigue pagando', async (_, extra) => {
  saveHybridAttempt('venue', { id: 'purchase_1', clientKey: 'k' })
  vi.mocked(hybridBilling.purchase)
    .mockReset()
    .mockResolvedValue(cotizada([linea()], extra) as never)
  montar(true)
  expect(await screen.findByRole('button', { name: 'Accept terms and continue to payment' })).toBeInTheDocument()
  expect(screen.queryByText('To change your plan, talk to us.')).toBeNull()
})
