import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, expect, it, vi } from 'vitest'
import { hybridBilling } from '@/services/hybridBilling.service'
import { HybridCheckout } from '../HybridCheckout'
import { readHybridAttempt, saveHybridAttempt, saveHybridDraft } from '@/lib/hybridIntent'
vi.mock('@/services/hybridBilling.service', () => ({
  hybridBilling: Object.fromEntries(
    ['offers', 'offer', 'current', 'purchase', 'quote', 'accept', 'resume', 'cancel', 'replacements'].map(k => [k, vi.fn()]),
  ),
}))
vi.mock('@/api', () => ({
  getConnectionStatus: () => ({ isOnline: true, isServerReachable: true }),
  subscribeToConnection: () => () => {},
}))
vi.mock('../FeatureCatalogBrowser', () => ({
  FeatureCatalogBrowser: ({ selection }: { selection?: any }) => (
    <div>
      <p>Full catalog</p>
      {selection?.eligibleCodes.map((code: string) => (
        <label key={code}>
          <input
            type="checkbox"
            checked={selection.selectedCodes.includes(code)}
            disabled={selection.includedCodes.includes(code)}
            onChange={e =>
              selection.onChange(
                e.target.checked ? [...selection.selectedCodes, code] : selection.selectedCodes.filter((c: string) => c !== code),
              )
            }
          />
          {code}
        </label>
      ))}
    </div>
  ),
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
const terms = {
  currency: 'MXN',
  interval: 'MONTHLY',
  price: 379.5,
  taxIncluded: true,
  promotionCycles: 2,
  renewal: { kind: 'REPRICE', price: 499 },
} as const
const offer = {
  id: 'pub',
  name: 'Invoicing',
  slug: 'invoicing',
  definition: { schemaVersion: 1, kind: 'FEATURES', featureCodes: ['CFDI'], terms },
  includedFeatureCodes: ['CFDI'],
  purchaseAvailable: true,
  placesRemaining: 5,
  endsAt: '2030-01-01',
} as const
const purchase = {
  id: 'purchase',
  status: 'QUOTED',
  quoteHash: 'hash',
  quoteExpiresAt: '2030-01-01',
  paymentExpiresAt: null,
  lastIssue: null,
  quote: {
    schemaVersion: 1,
    lines: [{ publicationId: 'pub', name: 'Invoicing', kind: 'FEATURES', featureCodes: ['CFDI'], terms }],
    total: '379.50',
    dueNow: '379.50',
    credit: '0.00',
    existingBalance: '0.00',
    creditBalanceAfter: '0.00',
    replaces: [],
    droppedFeatureCodes: [],
    featureCodes: ['CFDI'],
  },
}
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
  vi.mocked(hybridBilling.offers).mockResolvedValue({ items: [offer], total: 1, page: 1, pageSize: 6 } as any)
  vi.mocked(hybridBilling.current).mockResolvedValue(null)
  vi.mocked(hybridBilling.replacements).mockResolvedValue({ items: [], total: 0, standaloneFeatureCodes: ['CHATBOT'] })
  vi.mocked(hybridBilling.quote).mockResolvedValue(purchase as any)
  vi.mocked(hybridBilling.purchase).mockResolvedValue(purchase as any)
  vi.mocked(hybridBilling.accept).mockImplementation(async (_v, id, body) => {
    expect(readHybridAttempt('venue')).toEqual({ id, clientKey: body.clientKey })
    vi.mocked(hybridBilling.purchase).mockResolvedValue({ ...purchase, status: 'PAYMENT_PENDING' } as any)
    return { purchaseId: id, status: 'PAYMENT_PENDING', paymentUrl: 'https://invoice.stripe.com/i/test' }
  })
})
function mount(onCompleted = vi.fn(), initialSlug?: string, onClose?: () => void) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <HybridCheckout venueId="venue" onCompleted={onCompleted} initialSlug={initialSlug} onClose={onClose} />
    </QueryClientProvider>,
  )
}
it('reviews server prices and renewal, persists before acceptance, and waits for paid access', async () => {
  const user = userEvent.setup()
  const done = vi.fn()
  mount(done)
  await user.click(await screen.findByRole('button', { name: 'Add offer' }))
  await user.click(screen.getByRole('button', { name: 'Review quote' }))
  expect(await screen.findByText('Confirm your purchase')).toBeInTheDocument()
  expect(screen.getAllByText(/499.00/).length).toBeGreaterThan(0)
  const accept = screen.getByRole('button', { name: 'Accept terms and continue to payment' })
  expect(accept).toBeDisabled()
  await user.click(screen.getByRole('checkbox', { name: /I accept today/ }))
  await user.click(accept)
  expect(await screen.findByRole('link', { name: 'Open secure payment' })).toHaveAttribute('href', 'https://invoice.stripe.com/i/test')
  expect(done).not.toHaveBeenCalled()
  expect(hybridBilling.accept).toHaveBeenCalledTimes(1)
})
it("says which function the change reprices, from what its contract charged to today's price (spec §4.5)", async () => {
  const user = userEvent.setup()
  const repriced = [{ featureCode: 'LOYALTY_PROGRAM', from: '599.00', to: '699.00' }]
  const quoted = { ...purchase, quote: { ...purchase.quote, repriced } }
  vi.mocked(hybridBilling.quote).mockResolvedValue(quoted as any)
  vi.mocked(hybridBilling.purchase).mockResolvedValue(quoted as any)
  mount()
  await user.click(await screen.findByRole('button', { name: 'Add offer' }))
  await user.click(screen.getByRole('button', { name: 'Review quote' }))
  expect(await screen.findByText(/Loyalty program will go from .*599\.00 to .*699\.00 with this change\./)).toBeInTheDocument()
})
it.each([
  ['PAYMENT_PENDING', 'Your purchase is in progress'],
  ['PAID', 'Payment received'],
  ['DELIVERING', 'Payment received'],
  ['REQUIRES_REVIEW', 'Your purchase is in progress'],
])('recovers %s from the server after browser storage is lost', async (status, title) => {
  vi.mocked(hybridBilling.current).mockResolvedValue({ ...purchase, status } as any)
  vi.mocked(hybridBilling.purchase).mockResolvedValue({ ...purchase, status } as any)
  mount()
  expect(await screen.findByText(title)).toBeInTheDocument()
  expect(hybridBilling.accept).not.toHaveBeenCalled()
  expect(screen.queryByRole('button', { name: 'Review quote' })).not.toBeInTheDocument()
})
it.each(['PAID', 'DELIVERING'])(
  'T5: a %s purchase after a reload says it is activating and offers no «Cancel this attempt»',
  async status => {
    vi.mocked(hybridBilling.current).mockResolvedValue({ ...purchase, status } as any)
    vi.mocked(hybridBilling.purchase).mockResolvedValue({ ...purchase, status } as any)
    mount()
    expect(await screen.findByText('We charged your card. Your features are being activated; it takes a few seconds.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Cancel this attempt' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Open secure payment' })).not.toBeInTheDocument()
  },
)
it('never treats a return from the hosted invoice as activation', async () => {
  const done = vi.fn()
  vi.mocked(hybridBilling.current).mockResolvedValue({ ...purchase, status: 'PAYMENT_PENDING' } as any)
  vi.mocked(hybridBilling.purchase).mockResolvedValue({ ...purchase, status: 'PAYMENT_PENDING' } as any)
  vi.mocked(hybridBilling.resume).mockResolvedValue({ purchaseId: 'purchase', status: 'ACTIVATION_PENDING' })
  mount(done)
  await userEvent.click(await screen.findByRole('button', { name: 'Check again' }))
  await waitFor(() => expect(hybridBilling.resume).toHaveBeenCalled())
  expect(done).not.toHaveBeenCalled()
})
it('restores the selected publication after reload using current server terms', async () => {
  vi.mocked(hybridBilling.offer).mockResolvedValue(offer as any)
  const first = mount()
  await userEvent.click(await screen.findByRole('button', { name: 'Add offer' }))
  first.unmount()
  mount()
  expect(await screen.findByRole('button', { name: 'Remove offer' })).toBeInTheDocument()
  expect(hybridBilling.offer).toHaveBeenCalledWith('invoicing', expect.any(AbortSignal))
})
it('forgets the stored attempt once the caller finishes a completed purchase', async () => {
  const done = vi.fn()
  saveHybridAttempt('venue', { id: 'purchase', clientKey: 'key' })
  vi.mocked(hybridBilling.purchase).mockResolvedValue({ ...purchase, status: 'COMPLETED' } as any)
  mount(done)
  await userEvent.click(await screen.findByRole('button', { name: 'Continue' }))
  await waitFor(() => expect(done).toHaveBeenCalledWith('purchase'))
  await waitFor(() => expect(readHybridAttempt('venue')).toBeNull())
})
it('brings a rejected quote into view, because the alert renders far above the review button', async () => {
  const scroll = vi.fn()
  Element.prototype.scrollIntoView = scroll
  vi.mocked(hybridBilling.quote).mockRejectedValue({
    response: { data: { message: 'Programa de lealtad ya está incluida; no se cobra otra vez.' } },
  })
  mount()
  await userEvent.click(await screen.findByRole('button', { name: 'Add offer' }))
  await userEvent.click(screen.getByRole('button', { name: 'Review quote' }))
  const alert = await screen.findByRole('alert')
  expect(alert).toHaveTextContent('Programa de lealtad ya está incluida')
  await waitFor(() => expect(scroll).toHaveBeenCalled())
  expect(scroll.mock.contexts[scroll.mock.contexts.length - 1]).toBe(alert)
})
const bundle = {
  ...offer,
  id: 'bundle',
  name: 'Choose 1',
  slug: 'choose-1',
  definition: { schemaVersion: 1, kind: 'CHOICE_BUNDLE', choiceCount: 1, eligibleFeatureCodes: ['LOYALTY_PROGRAM', 'CFDI'], terms },
  includedFeatureCodes: [],
} as const
const loyalty = {
  ...offer,
  id: 'loyalty',
  name: 'Loyalty',
  slug: 'loyalty',
  definition: { schemaVersion: 1, kind: 'FEATURES', featureCodes: ['LOYALTY_PROGRAM'], terms },
  includedFeatureCodes: ['LOYALTY_PROGRAM'],
} as const
const card = (name: string) => screen.getByRole('heading', { name }).closest('article') as HTMLElement
it('the rejected quote goes away when the bundle choice, the replaced subscription or a dropped function changes', async () => {
  Element.prototype.scrollIntoView = vi.fn()
  vi.mocked(hybridBilling.offers).mockResolvedValue({ items: [bundle], total: 1, page: 1, pageSize: 6 } as any)
  vi.mocked(hybridBilling.replacements).mockResolvedValue({
    items: [{ subscriptionId: 'sub', replaceable: true, featureCodes: ['CHATBOT'] }],
    total: 1,
    standaloneFeatureCodes: [],
  } as any)
  vi.mocked(hybridBilling.quote).mockRejectedValue({ response: { data: { message: 'Rejected' } } })
  mount()
  await userEvent.click(await screen.findByRole('button', { name: 'Add offer' }))
  const replaced = document.querySelector('details input') as HTMLElement
  const cfdi = screen.getByRole('checkbox', { name: 'CFDI' })
  const dropped = () => screen.getByRole('checkbox', { name: /Give up this feature/ })
  await userEvent.click(cfdi)
  await userEvent.click(replaced)
  await userEvent.click(dropped())
  // Each change undoes itself, so the next quote is asked with a complete selection again.
  for (const change of [() => cfdi, dropped, () => replaced]) {
    await userEvent.click(screen.getByRole('button', { name: 'Review quote' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Rejected')
    await userEvent.click(change())
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
    if (change() !== replaced) await userEvent.click(change())
  }
})
it('a saved selection that comes back late does not erase the rejected payment of the pending purchase', async () => {
  Element.prototype.scrollIntoView = vi.fn()
  let arrive!: (value: unknown) => void
  vi.mocked(hybridBilling.offer).mockReturnValue(new Promise(resolve => (arrive = resolve)) as any)
  saveHybridDraft('venue', { lines: [{ id: 'pub', slug: 'invoicing', codes: [] }], replace: [], drop: [] })
  vi.mocked(hybridBilling.current).mockResolvedValue(purchase as any)
  vi.mocked(hybridBilling.accept).mockRejectedValue({ response: { data: { message: 'Card declined' } } })
  mount()
  await userEvent.click(await screen.findByRole('checkbox', { name: /I accept today/ }))
  await userEvent.click(screen.getByRole('button', { name: 'Accept terms and continue to payment' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Card declined')
  await act(async () => arrive(offer))
  await waitFor(() => expect(screen.queryByRole('status')).toBeNull())
  expect(screen.getByRole('alert')).toHaveTextContent('Card declined')
})
it('the modal already carries the title, so the checkout does not repeat it; prices read as money', async () => {
  mount()
  await screen.findByRole('button', { name: 'Add offer' })
  expect(screen.queryByRole('heading', { name: 'Plans, features and bundles' })).not.toBeInTheDocument()
  expect(screen.getByText('MX$379.50 per month · tax included')).toBeInTheDocument()
})
it('marks the offer that came in the campaign link', async () => {
  vi.mocked(hybridBilling.offer).mockResolvedValue(offer as any)
  mount(vi.fn(), 'invoicing')
  expect(await screen.findByText('From your link')).toBeInTheDocument()
})
it('refuses on the card an offer whose feature is already chosen elsewhere, instead of after the quote', async () => {
  vi.mocked(hybridBilling.offers).mockResolvedValue({ items: [bundle, loyalty], total: 2, page: 1, pageSize: 6 } as any)
  const user = userEvent.setup()
  mount()
  await screen.findByRole('heading', { name: 'Choose 1' })
  await user.click(within(card('Choose 1')).getByRole('button', { name: 'Add offer' }))
  await user.click(screen.getByRole('checkbox', { name: 'LOYALTY_PROGRAM' }))
  expect(within(card('Loyalty')).getByRole('button', { name: 'Add offer' })).toBeDisabled()
  expect(
    within(card('Loyalty')).getByText('Includes features you already chose in «Choose 1». Remove them there if you prefer this offer.'),
  ).toBeInTheDocument()
})
it('an added single-feature offer takes that feature out of a bundle, so the bundle asks for another', async () => {
  vi.mocked(hybridBilling.offers).mockResolvedValue({ items: [bundle, loyalty], total: 2, page: 1, pageSize: 6 } as any)
  const user = userEvent.setup()
  mount()
  await screen.findByRole('heading', { name: 'Loyalty' })
  await user.click(within(card('Loyalty')).getByRole('button', { name: 'Add offer' }))
  await user.click(within(card('Choose 1')).getByRole('button', { name: 'Add offer' }))
  expect(screen.getByRole('checkbox', { name: 'LOYALTY_PROGRAM' })).toBeDisabled()
})
it('keeps the review button in a bar that stays in view, and says what is missing', async () => {
  vi.mocked(hybridBilling.offers).mockResolvedValue({ items: [bundle, loyalty], total: 2, page: 1, pageSize: 6 } as any)
  const scroll = vi.fn()
  Element.prototype.scrollIntoView = scroll
  const user = userEvent.setup()
  mount()
  await screen.findByRole('heading', { name: 'Choose 1' })
  await user.click(within(card('Choose 1')).getByRole('button', { name: 'Add offer' }))
  const bar = screen.getByTestId('hybrid-cart-bar')
  expect(bar).toHaveTextContent('«Choose 1»: choose 1 more')
  expect(within(bar).getByRole('button', { name: 'Review quote' })).toBeDisabled()
  await user.click(within(bar).getByRole('button', { name: 'Choose features' }))
  expect(scroll).toHaveBeenCalled()
  await user.click(screen.getByRole('checkbox', { name: 'CFDI' }))
  expect(bar).toHaveTextContent('Your selection · MX$379.50 per month')
  expect(within(bar).getByRole('button', { name: 'Review quote' })).toBeEnabled()
})
it('the one-click Plan Básico shows the saved card before accepting and, once paid, offers no payment link', async () => {
  const user = userEvent.setup()
  const basicTerms = { ...terms, price: 578.84, promotionCycles: null, renewal: { kind: 'SAME_PRICE' } } as const
  const basic = {
    ...offer,
    id: 'basic',
    name: 'Plan Básico',
    slug: 'plan-basico',
    definition: { schemaVersion: 1, kind: 'FEATURES', featureCodes: ['CFDI', 'LOYALTY_PROGRAM'], terms: basicTerms },
    includedFeatureCodes: ['CFDI', 'LOYALTY_PROGRAM'],
    placesRemaining: null,
    endsAt: null,
  } as const
  const quoted = {
    ...purchase,
    paymentCard: { last4: '4242', brand: 'visa' },
    quote: {
      ...purchase.quote,
      lines: [
        { publicationId: 'basic', name: 'Plan Básico', kind: 'FEATURES', featureCodes: basic.includedFeatureCodes, terms: basicTerms },
      ],
      total: '578.84',
      dueNow: '578.84',
      paymentMethodId: 'pm_saved',
    },
  }
  vi.mocked(hybridBilling.offers).mockResolvedValue({ items: [basic], total: 1, page: 1, pageSize: 6 } as any)
  vi.mocked(hybridBilling.quote).mockResolvedValue(quoted as any)
  vi.mocked(hybridBilling.purchase).mockResolvedValue(quoted as any)
  vi.mocked(hybridBilling.accept).mockImplementation(async (_v, id) => {
    vi.mocked(hybridBilling.purchase).mockResolvedValue({ ...quoted, status: 'PAID' } as any)
    return { purchaseId: id, status: 'ACTIVATION_PENDING', paymentUrl: null }
  })
  mount()
  await user.click(await screen.findByRole('button', { name: 'Add offer' }))
  await user.click(screen.getByRole('button', { name: 'Review quote' }))
  expect(await screen.findByText('Your card ending in 4242 will be charged today.')).toBeInTheDocument()
  await user.click(screen.getByRole('checkbox', { name: /I accept today/ }))
  await user.click(screen.getByRole('button', { name: 'Accept and pay with my card' }))
  expect(await screen.findByText('Payment received')).toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Open secure payment' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Cancel this attempt' })).not.toBeInTheDocument()
})
it('a Básico quote that needs 3DS keeps today’s «Pagar» link', async () => {
  const user = userEvent.setup()
  const quoted = { ...purchase, quote: { ...purchase.quote, paymentMethodId: 'pm_saved' } }
  vi.mocked(hybridBilling.quote).mockResolvedValue(quoted as any)
  vi.mocked(hybridBilling.purchase).mockResolvedValue(quoted as any)
  mount()
  await user.click(await screen.findByRole('button', { name: 'Add offer' }))
  await user.click(screen.getByRole('button', { name: 'Review quote' }))
  // Reloaded quote (no card ending in the stored view): still says a saved card is charged.
  expect(await screen.findByText('Your saved card will be charged today.')).toBeInTheDocument()
  await user.click(screen.getByRole('checkbox', { name: /I accept today/ }))
  await user.click(screen.getByRole('button', { name: 'Accept and pay with my card' }))
  expect(await screen.findByRole('link', { name: 'Open secure payment' })).toHaveAttribute('href', 'https://invoice.stripe.com/i/test')
  expect(screen.getByText('Your purchase is in progress')).toBeInTheDocument()
})

it('a double click on «Accept and pay with my card» sends one accept, not a 409 beside «your purchase is active» (re-prueba 18-nov)', async () => {
  const user = userEvent.setup()
  const pending: Array<() => void> = []
  const release = () => pending.splice(0).forEach(go => go())
  vi.mocked(hybridBilling.accept).mockImplementation(
    (_v, id) =>
      new Promise(resolve => {
        pending.push(() => {
          vi.mocked(hybridBilling.purchase).mockResolvedValue({ ...purchase, status: 'PAYMENT_PENDING' } as any)
          resolve({ purchaseId: id, status: 'PAYMENT_PENDING', paymentUrl: 'https://invoice.stripe.com/i/test' })
        })
      }),
  )
  mount()
  await user.click(await screen.findByRole('button', { name: 'Add offer' }))
  await user.click(screen.getByRole('button', { name: 'Review quote' }))
  await user.click(await screen.findByRole('checkbox', { name: /I accept today/ }))
  const accept = screen.getByRole('button', { name: 'Accept terms and continue to payment' })
  // Two clicks in the same instant: `busy` only disables the button after the next render.
  act(() => {
    accept.click()
    accept.click()
  })
  await waitFor(() => expect(hybridBilling.accept).toHaveBeenCalled())
  await act(async () => release())
  expect(hybridBilling.accept).toHaveBeenCalledTimes(1)
  expect(await screen.findByRole('link', { name: 'Open secure payment' })).toBeInTheDocument()
})

it('with no published offers the window is never a dead end: the notice carries a way back to the plans', async () => {
  const user = userEvent.setup()
  const close = vi.fn()
  vi.mocked(hybridBilling.offers).mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 6 } as any)
  mount(vi.fn(), undefined, close)
  expect(await screen.findByText(/No published offers are available/)).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Back to plans' }))
  expect(close).toHaveBeenCalledTimes(1)
  expect(close).toHaveBeenCalledWith() // ni el evento del clic: lo que recibe es la clave de un plan
})
it('the way back only shows when the host can close the window (the billing panel renders it inline)', async () => {
  vi.mocked(hybridBilling.offers).mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 6 } as any)
  mount()
  expect(await screen.findByText(/No published offers are available/)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Back to plans' })).not.toBeInTheDocument()
})
// Planes libres (Codex D1 plan r1 #3): una cotización de un plan por año no dice «precio mensual».
it('a yearly plan quote reads the initial yearly price and the yearly renewal, never monthly', async () => {
  const anual = { ...terms, interval: 'YEARLY', price: 4990, promotionCycles: null, renewal: { kind: 'SAME_PRICE' } }
  const yearly = {
    ...purchase,
    quote: {
      ...purchase.quote,
      lines: [{ ...purchase.quote.lines[0], name: 'Básico', kind: 'PLAN', terms: anual }],
      total: '4990.00',
      dueNow: '4990.00',
    },
  }
  vi.mocked(hybridBilling.quote).mockResolvedValue(yearly as any)
  vi.mocked(hybridBilling.purchase).mockResolvedValue(yearly as any)
  const user = userEvent.setup()
  mount()
  await user.click(await screen.findByRole('button', { name: 'Add offer' }))
  await user.click(screen.getByRole('button', { name: 'Review quote' }))
  expect(await screen.findByText('Initial yearly price')).toBeInTheDocument()
  expect(screen.queryByText('Initial monthly price')).not.toBeInTheDocument()
  expect(screen.getByText('Renews yearly at the same price until you cancel.')).toBeInTheDocument()
})
