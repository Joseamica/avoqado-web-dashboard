// src/pages/Settings/Billing/plan/__tests__/planActions.test.ts
import { describe, expect, it } from 'vitest'
import type { CotizacionDeTuPlan, EstadoDeLaPrueba, OpcionCotizada, PlanOrigin, PlanState } from '@/services/features.service'
import type { FeatureAccessSource, FeatureGrid, FeatureGridEntry, FeatureGridOffer } from '@/services/hybridBilling.service'
import {
  NO_ORIGIN,
  basicNotice,
  chosenOffer,
  chosenPlanOffer,
  classicPrice,
  currentTarget,
  dependencyFix,
  gridMode,
  isMarkable,
  mixedChange,
  originOf,
  planOperation,
  planPillPrice,
  summarizeSelection,
  tierFeatureCount,
} from '../planActions'
import { OFERTA_CARGANDO, OFERTA_SIN_DATO, OFERTA_V1, OFERTA_V2_PLUS, OFERTA_V3_PREMIUM_FUERA } from '@/hooks/__tests__/planOfferFixtures'

const offer = (id: string, price: number, extra: Partial<FeatureGridOffer> = {}): FeatureGridOffer => ({
  publicationId: `pub_${id}`,
  campaignId: `camp_${id}`,
  name: id,
  kind: 'FEATURES',
  planTier: null,
  price,
  renewal: 'SAME_PRICE',
  renewalPrice: null,
  promotionCycles: null,
  includedFeatureCodes: [id],
  ...extra,
})
const entry = (
  id: string,
  minimumTier: FeatureGridEntry['minimumTier'],
  source: FeatureAccessSource = 'NONE',
  price: number | null = null,
  offering: FeatureGridEntry['offering'] = minimumTier === 'FREE' ? 'INCLUDED' : 'CONFIGURABLE',
): FeatureGridEntry => ({
  id,
  featureCode: id.startsWith('BASE_') ? null : id,
  names: { es: id, en: id, fr: id },
  description: '',
  category: 'sell',
  minimumTier,
  offering,
  access: { source, contractId: null, paidThrough: null, cancelAt: null },
  offer: price == null ? null : offer(id, price),
})
const PLANS = {
  PRO: offer('PRO', 999, { kind: 'PLAN', planTier: 'PRO', includedFeatureCodes: ['LOYALTY_PROGRAM', 'RESERVATIONS'] }),
  PREMIUM: offer('PREMIUM', 1999, { kind: 'PLAN', planTier: 'PREMIUM', includedFeatureCodes: ['LOYALTY_PROGRAM', 'RESERVATIONS', 'CFDI'] }),
}
const ENTRIES = [
  entry('BASE_POS', 'FREE', 'FREE'),
  entry('CHATBOT', 'FREE', 'FREE'),
  entry('LOYALTY_PROGRAM', 'PRO', 'NONE', 199),
  entry('RESERVATIONS', 'PRO', 'NONE', 129),
  entry('CFDI', 'PREMIUM', 'NONE', 249),
  entry('COMMISSIONS', 'PREMIUM'),
  entry('WHITE_LABEL_DASHBOARD', 'ENTERPRISE', 'NONE', null, 'CONTACT'),
]
const grid = (entries = ENTRIES, over: Partial<FeatureGrid> = {}): FeatureGrid => ({
  catalogVersion: 'v',
  purchasesEnabled: true,
  plans: PLANS,
  entries,
  ...over,
})
const origin = (over: Partial<PlanOrigin>): PlanOrigin => ({ ...NO_ORIGIN, ...over })
const CLASSIC_PRO = origin({ kind: 'CLASSIC', tier: 'PRO', subscriptionId: 'sub_classic' })
// A plan bought through a hybrid contract, on the same subscription id the classic fixtures use: the cases that
// test the replacement itself (spec §4.5), now that a classic plan changing tier is an assisted change (§4.2 (c)).
const CONTRACT_PRO = origin({ kind: 'CONTRACT', tier: 'PRO', subscriptionId: 'sub_classic', contractId: 'hc_pro', contractRevision: 1 })
const CONTRACT_PREMIUM = origin({
  kind: 'CONTRACT',
  tier: 'PREMIUM',
  subscriptionId: 'sub_contract',
  contractId: 'hc_1',
  contractRevision: 3,
})
const replacements = (items: { subscriptionId: string; featureCodes: string[]; replaceable: boolean }[]) => ({
  standaloneFeatureCodes: ['CHATBOT'],
  items,
  total: items.length,
})
const base = {
  oferta: OFERTA_V1,
  grandfathered: false,
  marked: [] as string[],
  grid: grid(),
  replacements: replacements([]),
  classicRejected: false,
}
const classicSource = replacements([
  { subscriptionId: 'sub_classic', featureCodes: ['LOYALTY_PROGRAM', 'RESERVATIONS'], replaceable: true },
])
const PRO_CODES = ['LOYALTY_PROGRAM', 'RESERVATIONS']
const contractOrigin = (tier: 'PRO' | 'PREMIUM', subscriptionId: string) =>
  origin({ kind: 'CONTRACT', tier, subscriptionId, contractId: `hc_${subscriptionId}`, contractRevision: 1 })
const planOffer = (tier: 'PRO' | 'PREMIUM', price: number, publicationId = `pub_${tier}`) =>
  offer(tier, price, { publicationId, kind: 'PLAN', planTier: tier, includedFeatureCodes: PLANS[tier].includedFeatureCodes })
/** A function whose best offer is a promotion and whose list is another publication. */
const promoWithList = (code: string, minimumTier: FeatureGridEntry['minimumTier'] = 'PREMIUM'): FeatureGridEntry => ({
  ...entry(code, minimumTier),
  offer: offer(code, 479.2, {
    publicationId: 'pub_promo',
    listPrice: 599,
    renewal: 'REPRICE',
    renewalPrice: 599,
    promotionCycles: 3,
  }),
  listOffer: offer(code, 599, { publicationId: 'pub_list', listPrice: 599 }),
})
const INVENTORY = promoWithList('INVENTORY_TRACKING')

describe('originOf', () => {
  it('uses the server origin when there is one', () => {
    expect(originOf({ origin: CONTRACT_PREMIUM } as PlanState)).toBe(CONTRACT_PREMIUM)
  })

  it('rebuilds a classic plan from the fields every server sends (a server without origin)', () => {
    const plan = {
      hasPlan: true,
      state: 'active',
      planTier: 'PRO',
      stripeSubscriptionId: 'sub_1',
      cancelAtPeriodEnd: false,
      currentPeriodEnd: '2026-10-27T00:00:00.000Z',
      price: { base: 999, gross: 1158.84, currency: 'MXN' },
      interval: 'month',
    } as PlanState
    expect(originOf(plan)).toMatchObject({ kind: 'CLASSIC', tier: 'PRO', subscriptionId: 'sub_1', cancelAt: null })
    expect(currentTarget(originOf(plan))).toBe('PRO')
  })

  it('an ended or absent plan is Gratis', () => {
    expect(originOf(undefined)).toEqual(NO_ORIGIN)
    expect(originOf({ hasPlan: true, state: 'canceled', stripeSubscriptionId: 'sub_1' } as PlanState).kind).toBe('NONE')
  })
})

describe('planOperation — the table of spec §4.1', () => {
  it('Gratis → Pro goes to the classic checkout', () => {
    expect(planOperation({ ...base, origin: NO_ORIGIN, target: 'PRO' })).toEqual({ kind: 'CLASSIC_CHECKOUT', tier: 'PRO' })
  })

  it('when the classic checkout refused (PLAN_ABSORBE_SUELTA), replaces the absorbed function with credit', () => {
    const op = planOperation({
      ...base,
      origin: NO_ORIGIN,
      target: 'PRO',
      classicRejected: true,
      replacements: replacements([{ subscriptionId: 'sub_loyalty', featureCodes: ['LOYALTY_PROGRAM'], replaceable: true }]),
    })
    expect(op).toEqual({
      kind: 'HYBRID_REPLACE',
      tier: 'PRO',
      lines: [{ publicationId: 'pub_PRO', selectedFeatureCodes: [] }],
      replaceSubscriptionIds: ['sub_loyalty'],
      dropFeatureCodes: [],
    })
  })

  it('… and without a purchasable Pro offer it is an assisted change', () => {
    const op = planOperation({
      ...base,
      origin: NO_ORIGIN,
      target: 'PRO',
      classicRejected: true,
      grid: grid(ENTRIES, { plans: { PRO: null, PREMIUM: null } }),
    })
    expect(op).toEqual({ kind: 'ASSISTED', tier: 'PRO' })
  })

  it('Pro (classic) → Premium is an assisted change in phase 1: the classic subscription may be annual (§4.2 (c))', () => {
    expect(planOperation({ ...base, origin: CLASSIC_PRO, target: 'PREMIUM', replacements: classicSource })).toEqual({
      kind: 'ASSISTED',
      tier: 'PREMIUM',
    })
  })

  it('Pro (contract) → Premium replaces the plan subscription; Premium keeps everything', () => {
    expect(planOperation({ ...base, origin: CONTRACT_PRO, target: 'PREMIUM', replacements: classicSource })).toEqual({
      kind: 'HYBRID_REPLACE',
      tier: 'PREMIUM',
      lines: [{ publicationId: 'pub_PREMIUM', selectedFeatureCodes: [] }],
      replaceSubscriptionIds: ['sub_classic'],
      dropFeatureCodes: [],
    })
  })

  it('Pro (contract) → Premium also replaces a standalone function Premium absorbs', () => {
    const op = planOperation({
      ...base,
      origin: CONTRACT_PRO,
      target: 'PREMIUM',
      replacements: replacements([
        { subscriptionId: 'sub_classic', featureCodes: ['LOYALTY_PROGRAM', 'RESERVATIONS'], replaceable: true },
        { subscriptionId: 'sub_cfdi', featureCodes: ['CFDI'], replaceable: true },
      ]),
    })
    expect(op).toMatchObject({ kind: 'HYBRID_REPLACE', tier: 'PREMIUM', dropFeatureCodes: [] })
    const ids = op.kind === 'HYBRID_REPLACE' ? op.replaceSubscriptionIds : []
    expect(ids).toEqual(expect.arrayContaining(['sub_classic', 'sub_cfdi']))
    expect(ids).toHaveLength(2)
  })

  it('a standalone function the new plan does not include is neither replaced nor dropped (spec §4.5)', () => {
    // Commissions (Premium) bought alone stays on its own subscription at its own rate; loyalty, in Pro, is absorbed.
    const op = planOperation({
      ...base,
      origin: NO_ORIGIN,
      classicRejected: true,
      target: 'PRO',
      replacements: replacements([
        { subscriptionId: 'sub_loyalty', featureCodes: ['LOYALTY_PROGRAM'], replaceable: true },
        { subscriptionId: 'sub_commissions', featureCodes: ['COMMISSIONS'], replaceable: true },
      ]),
    })
    expect(op).toMatchObject({ kind: 'HYBRID_REPLACE', replaceSubscriptionIds: ['sub_loyalty'], dropFeatureCodes: [] })
  })

  it('a plan that cannot be replaced stays assisted even if a standalone function could be absorbed', () => {
    const op = planOperation({
      ...base,
      origin: CONTRACT_PRO,
      target: 'PREMIUM',
      replacements: replacements([
        { subscriptionId: 'sub_classic', featureCodes: ['LOYALTY_PROGRAM', 'RESERVATIONS'], replaceable: false },
        { subscriptionId: 'sub_cfdi', featureCodes: ['CFDI'], replaceable: true },
      ]),
    })
    expect(op).toEqual({ kind: 'ASSISTED', tier: 'PREMIUM' })
  })

  it('more than eight subscriptions to replace is an assisted change (the server takes at most eight)', () => {
    const standalone = Array.from({ length: 8 }, (_, index) => ({
      subscriptionId: `sub_cfdi_${index}`,
      featureCodes: ['CFDI'],
      replaceable: true,
    }))
    const op = planOperation({
      ...base,
      origin: CONTRACT_PRO,
      target: 'PREMIUM',
      replacements: replacements([
        { subscriptionId: 'sub_classic', featureCodes: ['LOYALTY_PROGRAM', 'RESERVATIONS'], replaceable: true },
        ...standalone,
      ]),
    })
    expect(op).toEqual({ kind: 'ASSISTED', tier: 'PREMIUM' })
  })

  it('Premium (contract) → Pro drops what Pro does not include', () => {
    const op = planOperation({
      ...base,
      origin: CONTRACT_PREMIUM,
      target: 'PRO',
      replacements: replacements([
        { subscriptionId: 'sub_contract', featureCodes: ['LOYALTY_PROGRAM', 'RESERVATIONS', 'CFDI'], replaceable: true },
      ]),
    })
    expect(op).toMatchObject({ kind: 'HYBRID_REPLACE', replaceSubscriptionIds: ['sub_contract'], dropFeatureCodes: ['CFDI'] })
  })

  it('a plan whose subscription cannot be replaced is an assisted change (never "Cambiar selección")', () => {
    const op = planOperation({
      ...base,
      origin: CONTRACT_PRO,
      target: 'PREMIUM',
      replacements: replacements([{ subscriptionId: 'sub_classic', featureCodes: ['LOYALTY_PROGRAM'], replaceable: false }]),
    })
    expect(op).toEqual({ kind: 'ASSISTED', tier: 'PREMIUM' })
  })

  it('with sales closed there is no replacement: assisted', () => {
    expect(
      planOperation({
        ...base,
        origin: CONTRACT_PRO,
        target: 'PREMIUM',
        replacements: classicSource,
        grid: grid(ENTRIES, { purchasesEnabled: false }),
      }),
    ).toEqual({
      kind: 'ASSISTED',
      tier: 'PREMIUM',
    })
  })

  it('Pro (classic) → Gratis schedules the classic downgrade', () => {
    expect(planOperation({ ...base, origin: CLASSIC_PRO, target: 'FREE' })).toEqual({ kind: 'DOWNGRADE_CLASSIC' })
  })

  it('Premium (contract) → Gratis cancels that contract renewal', () => {
    expect(planOperation({ ...base, origin: CONTRACT_PREMIUM, target: 'FREE' })).toEqual({
      kind: 'CANCEL_CONTRACT',
      contractId: 'hc_1',
      revision: 3,
    })
  })

  it('Pro → Gratis keeping a function replaces the plan by that function today', () => {
    expect(planOperation({ ...base, origin: CLASSIC_PRO, target: 'FREE', marked: ['RESERVATIONS'], replacements: classicSource })).toEqual({
      kind: 'HYBRID_DROP',
      lines: [{ publicationId: 'pub_RESERVATIONS', selectedFeatureCodes: [] }],
      replaceSubscriptionIds: ['sub_classic'],
      dropFeatureCodes: ['LOYALTY_PROGRAM'],
    })
  })

  it('keeping a function when the plan cannot be replaced is an assisted change', () => {
    expect(planOperation({ ...base, origin: CLASSIC_PRO, target: 'FREE', marked: ['RESERVATIONS'] })).toEqual({
      kind: 'ASSISTED',
      tier: 'FREE',
    })
  })

  it('a comped plan has no self-serve change, and a founder never pays', () => {
    expect(planOperation({ ...base, origin: origin({ kind: 'COMP', tier: 'PRO' }), target: 'FREE' })).toEqual({ kind: 'COMP' })
    expect(planOperation({ ...base, origin: NO_ORIGIN, target: 'PRO', grandfathered: true })).toEqual({ kind: 'FOUNDER' })
  })

  it('adding functions without changing plan quotes one line per function; nothing chosen is nothing to do', () => {
    expect(planOperation({ ...base, origin: NO_ORIGIN, target: 'FREE', marked: ['LOYALTY_PROGRAM', 'CFDI'] })).toEqual({
      kind: 'FEATURES',
      lines: [
        { publicationId: 'pub_LOYALTY_PROGRAM', selectedFeatureCodes: [] },
        { publicationId: 'pub_CFDI', selectedFeatureCodes: [] },
      ],
    })
    expect(planOperation({ ...base, origin: NO_ORIGIN, target: 'FREE' })).toEqual({ kind: 'NONE' })
  })
})

describe('mixed changes are assisted in phase 1 (spec §4.2)', () => {
  it('(c) a classic plan changing tier stays assisted even with a plan LIST offer', () => {
    const op = planOperation({
      ...base,
      origin: origin({ kind: 'CLASSIC', tier: 'PRO', subscriptionId: 'sub_c' }),
      target: 'PREMIUM',
      grid: grid(ENTRIES, { plans: { PRO: null, PREMIUM: planOffer('PREMIUM', 1970.84) } }),
      replacements: replacements([{ subscriptionId: 'sub_c', featureCodes: PRO_CODES, replaceable: true }]),
    })
    expect(op).toEqual({ kind: 'ASSISTED', tier: 'PREMIUM' })
  })

  it('(a) the plan subscription also carrying a standalone function is assisted', () => {
    const op = planOperation({
      ...base,
      origin: contractOrigin('PRO', 'sub_h'),
      target: 'PREMIUM',
      grid: grid(ENTRIES, { plans: { PRO: null, PREMIUM: planOffer('PREMIUM', 1970.84) } }),
      replacements: replacements([{ subscriptionId: 'sub_h', featureCodes: [...PRO_CODES, 'COMMISSIONS'], replaceable: true }]),
    })
    expect(op.kind).toBe('ASSISTED')
  })

  it('(a) … also when going to Gratis keeping a function: the replacement would take the standalone one along', () => {
    const op = planOperation({
      ...base,
      origin: contractOrigin('PRO', 'sub_h'),
      target: 'FREE',
      marked: ['RESERVATIONS'],
      replacements: replacements([{ subscriptionId: 'sub_h', featureCodes: [...PRO_CODES, 'COMMISSIONS'], replaceable: true }]),
    })
    expect(op).toEqual({ kind: 'ASSISTED', tier: 'FREE' })
  })

  it('(b) an unabsorbed subscription holding a plan function is assisted', () => {
    const op = planOperation({
      ...base,
      origin: NO_ORIGIN,
      classicRejected: true,
      target: 'PRO',
      grid: grid([...ENTRIES, entry('INVENTORY_TRACKING', 'PREMIUM')], { plans: { PRO: planOffer('PRO', 1158.84), PREMIUM: null } }),
      replacements: replacements([
        { subscriptionId: 'sub_mix', featureCodes: ['LOYALTY_PROGRAM', 'INVENTORY_TRACKING'], replaceable: true },
        { subscriptionId: 'sub_res', featureCodes: ['RESERVATIONS'], replaceable: true },
      ]),
    })
    expect(op.kind).toBe('ASSISTED')
  })

  it('classic plan dropping to Gratis keeping a function is HYBRID_DROP', () => {
    const op = planOperation({
      ...base,
      origin: origin({ kind: 'CLASSIC', tier: 'PRO', subscriptionId: 'sub_c' }),
      target: 'FREE',
      marked: ['LOYALTY_PROGRAM'],
      replacements: replacements([{ subscriptionId: 'sub_c', featureCodes: PRO_CODES, replaceable: true }]),
    })
    expect(op.kind).toBe('HYBRID_DROP')
  })

  it('… also when the classic subscription lists what every plan has and quote-only functions (server projection)', () => {
    // The server's projection of a classic plan carries the free functions (CHATBOT) and, before 2026-09-29, a quote-only
    // one: none of them is a function bought alone, so (a) does not apply.
    const op = planOperation({
      ...base,
      origin: CLASSIC_PRO,
      target: 'FREE',
      marked: ['RESERVATIONS'],
      replacements: replacements([
        { subscriptionId: 'sub_classic', featureCodes: [...PRO_CODES, 'CHATBOT', 'WHITE_LABEL_DASHBOARD'], replaceable: true },
      ]),
    })
    expect(op.kind).toBe('HYBRID_DROP')
    expect(mixedChange({ ...base, origin: CLASSIC_PRO, target: 'FREE', marked: ['RESERVATIONS'] })).toBe(false)
  })
})

describe('a function the plan brought is never «bought alone» because of its minimumTier today (Codex r7 #5)', () => {
  it('🔴 a campaign Pro that came with PROMOTIONS, now moved to Premium, drops to Gratis keeping RESERVATIONS → self-serve', () => {
    const entries = [
      entry('BASE_POS', 'FREE', 'FREE'),
      entry('LOYALTY_PROGRAM', 'PRO', 'PLAN', 199),
      entry('RESERVATIONS', 'PRO', 'PLAN', 129),
      entry('PROMOTIONS', 'PREMIUM', 'PLAN', 149),
    ]
    const input = {
      ...base,
      origin: contractOrigin('PRO', 'sub_h'),
      target: 'FREE' as const,
      marked: ['RESERVATIONS'],
      grid: grid(entries),
      replacements: replacements([
        { subscriptionId: 'sub_h', featureCodes: ['LOYALTY_PROGRAM', 'RESERVATIONS', 'PROMOTIONS'], replaceable: true },
      ]),
    }
    expect(mixedChange(input)).toBe(false)
    expect(planOperation(input)).toMatchObject({ kind: 'HYBRID_DROP', replaceSubscriptionIds: ['sub_h'] })
  })

  it('NONE, GRANDFATHERED and FREE say nothing about where it came from: they fall to minimumTier, on the safe (assisted) side', () => {
    for (const source of ['NONE', 'GRANDFATHERED', 'FREE'] as const) {
      const entries = [entry('RESERVATIONS', 'PRO', 'PLAN', 129), entry('COMMISSIONS', 'PREMIUM', source, 199)]
      const input = {
        ...base,
        origin: contractOrigin('PRO', 'sub_h'),
        target: 'FREE' as const,
        marked: ['RESERVATIONS'],
        grid: grid(entries),
        replacements: replacements([{ subscriptionId: 'sub_h', featureCodes: ['RESERVATIONS', 'COMMISSIONS'], replaceable: true }]),
      }
      expect(planOperation(input)).toEqual({ kind: 'ASSISTED', tier: 'FREE' })
    }
  })

  it('… while a function the server marks as bought alone keeps it assisted', () => {
    const entries = [entry('RESERVATIONS', 'PRO', 'PLAN', 129), entry('COMMISSIONS', 'PREMIUM', 'STANDALONE', 199)]
    const input = {
      ...base,
      origin: contractOrigin('PRO', 'sub_h'),
      target: 'FREE' as const,
      marked: ['RESERVATIONS'],
      grid: grid(entries),
      replacements: replacements([{ subscriptionId: 'sub_h', featureCodes: ['RESERVATIONS', 'COMMISSIONS'], replaceable: true }]),
    }
    expect(planOperation(input)).toEqual({ kind: 'ASSISTED', tier: 'FREE' })
  })
})

describe('the chosen offer: the promotion, or its list when the owner asked for it', () => {
  it('preferList swaps a marked function to its list offer', () => {
    const op = planOperation({
      ...base,
      origin: NO_ORIGIN,
      target: 'FREE',
      marked: ['INVENTORY_TRACKING'],
      preferList: ['INVENTORY_TRACKING'],
      grid: grid([INVENTORY]),
    })
    expect(op).toEqual({ kind: 'FEATURES', lines: [{ publicationId: 'pub_list', selectedFeatureCodes: [] }] })
    expect(chosenOffer(INVENTORY)).toBe(INVENTORY.offer)
    expect(chosenOffer(INVENTORY, ['INVENTORY_TRACKING'])).toBe(INVENTORY.listOffer)
  })

  it('… and the summary shows that same offer: its price and no promotion condition', () => {
    const model = summarizeSelection({
      ...base,
      origin: NO_ORIGIN,
      target: 'FREE',
      marked: ['INVENTORY_TRACKING'],
      preferList: ['INVENTORY_TRACKING'],
      grid: grid([INVENTORY]),
      interval: 'monthly',
    })
    expect(model.lines[1]).toMatchObject({ offer: { publicationId: 'pub_list' }, price: 599 })
    expect(model.monthlyTotal).toBe(599)
  })

  it('preferList PLAN swaps the plan line, the summary and the pill to the plan list offer', () => {
    const proList = planOffer('PRO', 1158.84, 'pub_pro_list')
    const input = {
      ...base,
      origin: NO_ORIGIN,
      classicRejected: true,
      grid: grid(ENTRIES, {
        plans: { PRO: planOffer('PRO', 899, 'pub_pro_promo'), PREMIUM: null },
        planListOffers: { PRO: proList, PREMIUM: null },
      }),
      replacements: replacements([{ subscriptionId: 'sub_loyalty', featureCodes: ['LOYALTY_PROGRAM'], replaceable: true }]),
    }
    expect(planOperation({ ...input, target: 'PRO' })).toMatchObject({ lines: [{ publicationId: 'pub_pro_promo' }] })
    expect(planOperation({ ...input, target: 'PRO', preferList: ['PLAN'] })).toMatchObject({
      kind: 'HYBRID_REPLACE',
      lines: [{ publicationId: 'pub_pro_list', selectedFeatureCodes: [] }],
    })
    const model = summarizeSelection({ ...input, target: 'PRO', preferList: ['PLAN'], interval: 'monthly' })
    expect(model.lines[0]).toMatchObject({ plan: 'PRO', offer: proList, price: 1158.84 })
    expect(planPillPrice('PRO', { ...input, interval: 'monthly' }).amount).toBe(899)
    expect(planPillPrice('PRO', { ...input, preferList: ['PLAN'], interval: 'monthly' }).amount).toBe(1158.84)
    expect(chosenPlanOffer(input.grid, 'PRO', ['PLAN'])).toBe(proList)
    // A server without plan lists: the plan offer stays.
    expect(chosenPlanOffer(grid(), 'PRO', ['PLAN'])).toBe(PLANS.PRO)
  })
})

describe('dependencyFix — what a refused dependency term offers (spec §5)', () => {
  const issue = (unit: Parameters<typeof dependencyFix>[0]['unit']) => ({
    featureCode: 'AUTO_REORDER',
    requiredFeatureCode: 'INVENTORY_TRACKING',
    requiredUntil: null,
    unit,
  })
  const cart = { ...base, origin: NO_ORIGIN, target: 'FREE' as const, marked: ['INVENTORY_TRACKING', 'AUTO_REORDER'] }
  const reorder = entry('AUTO_REORDER', 'PREMIUM', 'NONE', 199)

  it('a cart line with a list: use the list of THAT function', () => {
    const fix = dependencyFix(issue({ kind: 'LINE', publicationId: 'pub_promo' }), { ...cart, grid: grid([INVENTORY, reorder]) })
    expect(fix).toEqual({ kind: 'LIST', prefer: 'INVENTORY_TRACKING', entry: INVENTORY, price: 599 })
  })

  it('a plan line with a plan list: use the list of the plan, never a loose function on top', () => {
    const proList = planOffer('PRO', 1158.84, 'pub_pro_list')
    const fix = dependencyFix(issue({ kind: 'LINE', publicationId: 'pub_pro_promo' }), {
      ...base,
      origin: NO_ORIGIN,
      classicRejected: true,
      target: 'PRO',
      grid: grid(ENTRIES, {
        plans: { PRO: planOffer('PRO', 899, 'pub_pro_promo'), PREMIUM: null },
        planListOffers: { PRO: proList, PREMIUM: null },
      }),
    })
    expect(fix).toEqual({ kind: 'LIST', prefer: 'PLAN', plan: 'PRO', price: 1158.84 })
  })

  it('a line without a list asks to remove the function that cannot outlast it (spec §5)', () => {
    const plain = entry('INVENTORY_TRACKING', 'PREMIUM', 'NONE', 599)
    const withPlain = { ...cart, grid: grid([plain, reorder]) }
    // Removing the dependency itself would only turn the refusal into «add it»: what leaves is the dependent function.
    expect(dependencyFix(issue({ kind: 'LINE', publicationId: 'pub_INVENTORY_TRACKING' }), withPlain)).toEqual({
      kind: 'REMOVE',
      code: 'AUTO_REORDER',
      entry: reorder,
    })
    // A plan line without a plan list: the same.
    const promoPlan = {
      ...base,
      origin: NO_ORIGIN,
      classicRejected: true,
      target: 'PRO' as const,
      marked: ['AUTO_REORDER'],
      grid: grid([...ENTRIES, reorder], { plans: { PRO: planOffer('PRO', 899, 'pub_pro_promo'), PREMIUM: null } }),
    }
    expect(dependencyFix(issue({ kind: 'LINE', publicationId: 'pub_pro_promo' }), promoPlan)).toEqual({
      kind: 'REMOVE',
      code: 'AUTO_REORDER',
      entry: reorder,
    })
    // The dependent function is kept, not bought: nothing in the cart to remove, only the server's message.
    expect(
      dependencyFix(issue({ kind: 'LINE', publicationId: 'pub_INVENTORY_TRACKING' }), { ...withPlain, marked: ['INVENTORY_TRACKING'] }),
    ).toBeNull()
  })

  it('already on the list offers nothing; a kept contract is assisted; nothing at all asks to add it', () => {
    const plain = entry('INVENTORY_TRACKING', 'PREMIUM', 'NONE', 599)
    const withPlain = { ...cart, grid: grid([plain, reorder]) }
    const preferred = { ...cart, preferList: ['INVENTORY_TRACKING'], grid: grid([INVENTORY, reorder]) }
    expect(dependencyFix(issue({ kind: 'LINE', publicationId: 'pub_list' }), preferred)).toBeNull()
    expect(dependencyFix(issue({ kind: 'RETAINED', source: 'sub_inv' }), withPlain)).toEqual({
      kind: 'RETAINED',
      code: 'INVENTORY_TRACKING',
      entry: plain,
    })
    expect(dependencyFix(issue(null), withPlain)).toEqual({ kind: 'MISSING', code: 'INVENTORY_TRACKING', entry: plain })
  })
})

describe('which tiles can be marked', () => {
  it('without a plan change: only functions the venue lacks and that have an offer', () => {
    expect(isMarkable(entry('RESERVATIONS', 'PRO', 'NONE', 129), 'ADD')).toBe(true)
    expect(isMarkable(entry('RESERVATIONS', 'PRO', 'PLAN', 129), 'ADD')).toBe(false)
    expect(isMarkable(entry('COMMISSIONS', 'PREMIUM'), 'ADD')).toBe(false)
  })

  it('en los 3 días de su plan ya terminado, lo que conserva se puede comprar suelto', () => {
    const e = entry('RESERVATIONS', 'PRO', 'PLAN', 129)
    expect(isMarkable({ ...e, access: { ...e.access, soloPorLaGracia: true } }, 'ADD')).toBe(true)
  })

  it('dropping to Gratis: only what the plan gives today, to keep it', () => {
    expect(isMarkable(entry('RESERVATIONS', 'PRO', 'PLAN', 129), 'DROP')).toBe(true)
    expect(isMarkable(entry('CFDI', 'PREMIUM', 'NONE', 249), 'DROP')).toBe(false)
    expect(gridMode('FREE', 'PRO', true)).toBe('DROP')
    expect(gridMode('FREE', 'PRO', false)).toBe('VIEW')
    expect(gridMode('PREMIUM', 'PRO', true)).toBe('VIEW')
    expect(gridMode('PRO', 'PRO', true)).toBe('ADD')
  })
})

describe('summarizeSelection', () => {
  it('Gratis + two functions: the plan line at $0, the total, and the Pro comparison', () => {
    const model = summarizeSelection({
      ...base,
      origin: NO_ORIGIN,
      target: 'FREE',
      marked: ['LOYALTY_PROGRAM', 'RESERVATIONS'],
      interval: 'monthly',
    })
    expect(model.lines.map(line => line.price)).toEqual([0, 199, 129])
    expect(model.monthlyTotal).toBe(328)
    expect(model.payToday).toBeNull()
    expect(model.hint).toEqual({ tier: 'PRO', covered: 2, more: 1, price: 1158.84 })
  })

  it('Gratis → Pro yearly pays the classic first charge today, IVA included', () => {
    const model = summarizeSelection({ ...base, origin: NO_ORIGIN, target: 'PRO', interval: 'annual' })
    expect(model.payToday).toBe(11588.4)
    expect(model.lines).toEqual([{ key: 'plan-PRO', plan: 'PRO', offer: undefined, price: 11588.4 }])
  })

  it('dropping to Gratis lists what stops and shows the seat rule', () => {
    const inPlan = [
      entry('LOYALTY_PROGRAM', 'PRO', 'PLAN', 199),
      entry('RESERVATIONS', 'PRO', 'PLAN', 129),
      entry('CHATBOT', 'FREE', 'FREE'),
    ]
    const model = summarizeSelection({ ...base, origin: CLASSIC_PRO, target: 'FREE', grid: grid(inPlan), interval: 'monthly' })
    expect(model.operation).toEqual({ kind: 'DOWNGRADE_CLASSIC' })
    expect(model.lose.map(item => item.id)).toEqual(['LOYALTY_PROGRAM', 'RESERVATIONS'])
    expect(model.seatNotice).toBe(true)
  })

  it('dropping to Gratis keeping a function lists exactly what the quote drops', () => {
    const contractPro = origin({ kind: 'CONTRACT', tier: 'PRO', subscriptionId: 'sub_contract', contractId: 'hc_2', contractRevision: 1 })
    const inContract = [
      entry('LOYALTY_PROGRAM', 'PRO', 'PLAN', 199),
      entry('RESERVATIONS', 'PRO', 'PLAN', 129),
      entry('CFDI', 'PREMIUM', 'CONTRACT', 249),
      entry('CHATBOT', 'FREE', 'FREE'),
    ]
    const model = summarizeSelection({
      ...base,
      origin: contractPro,
      target: 'FREE',
      marked: ['RESERVATIONS'],
      grid: grid(inContract),
      // Loyalty is also held standalone, so only what nothing else keeps leaves.
      replacements: {
        ...replacements([{ subscriptionId: 'sub_contract', featureCodes: ['LOYALTY_PROGRAM', 'RESERVATIONS'], replaceable: true }]),
        standaloneFeatureCodes: ['CHATBOT', 'LOYALTY_PROGRAM'],
      },
      interval: 'monthly',
    })
    expect(model.operation).toMatchObject({ kind: 'HYBRID_DROP', dropFeatureCodes: [] })
    expect(model.lose).toEqual([])
    const alone = summarizeSelection({
      ...base,
      origin: contractPro,
      target: 'FREE',
      marked: ['RESERVATIONS'],
      grid: grid(inContract),
      replacements: replacements([
        { subscriptionId: 'sub_contract', featureCodes: ['LOYALTY_PROGRAM', 'RESERVATIONS'], replaceable: true },
      ]),
      interval: 'monthly',
    })
    expect(alone.operation).toMatchObject({ kind: 'HYBRID_DROP', dropFeatureCodes: ['LOYALTY_PROGRAM'] })
    expect(alone.lose.map(item => item.id)).toEqual(['LOYALTY_PROGRAM'])
  })

  it('a contract plan sharing its subscription with a CFDI package cannot drop to Gratis by itself (§4.2 (a))', () => {
    // The replacement would take the CFDI package along: a function with CONTRACT access cannot be marked in DROP.
    const contractPro = origin({ kind: 'CONTRACT', tier: 'PRO', subscriptionId: 'sub_contract', contractId: 'hc_2', contractRevision: 1 })
    const model = summarizeSelection({
      ...base,
      origin: contractPro,
      target: 'FREE',
      marked: ['RESERVATIONS'],
      grid: grid([
        entry('LOYALTY_PROGRAM', 'PRO', 'PLAN', 199),
        entry('RESERVATIONS', 'PRO', 'PLAN', 129),
        entry('CFDI', 'PREMIUM', 'CONTRACT', 249),
      ]),
      replacements: replacements([
        { subscriptionId: 'sub_contract', featureCodes: ['LOYALTY_PROGRAM', 'RESERVATIONS', 'CFDI'], replaceable: true },
      ]),
      interval: 'monthly',
    })
    expect(model.operation).toEqual({ kind: 'ASSISTED', tier: 'FREE' })
    expect(model.lose).toEqual([])
  })

  it('Pro → Premium never says you lose a function you never had', () => {
    // Live test 2026-09-29: the server lists WHITE_LABEL_DASHBOARD under the classic Pro subscription while the grid
    // says the venue has no access to it. The quote must still drop it (the server checks the exact set), but
    // «Dejas de tener» only names what the venue has today.
    const inPro = [
      entry('LOYALTY_PROGRAM', 'PRO', 'PLAN', 199),
      entry('RESERVATIONS', 'PRO', 'PLAN', 129),
      entry('CFDI', 'PREMIUM', 'NONE', 249),
      entry('WHITE_LABEL_DASHBOARD', 'ENTERPRISE', 'NONE', null, 'CONTACT'),
    ]
    const model = summarizeSelection({
      ...base,
      origin: CONTRACT_PRO,
      target: 'PREMIUM',
      grid: grid(inPro),
      replacements: replacements([
        { subscriptionId: 'sub_classic', featureCodes: ['LOYALTY_PROGRAM', 'RESERVATIONS', 'WHITE_LABEL_DASHBOARD'], replaceable: true },
      ]),
      interval: 'monthly',
    })
    expect(model.operation).toMatchObject({ kind: 'HYBRID_REPLACE', dropFeatureCodes: ['WHITE_LABEL_DASHBOARD'] })
    expect(model.lose).toEqual([])
  })

  it('more than eight offers cannot be reviewed', () => {
    const many = Array.from({ length: 9 }, (_, index) => entry(`FEATURE_${index}`, 'PRO', 'NONE', 99))
    const model = summarizeSelection({
      ...base,
      origin: NO_ORIGIN,
      target: 'FREE',
      grid: grid(many),
      marked: many.map(item => item.id),
      interval: 'monthly',
    })
    expect(model.tooMany).toBe(true)
  })
})

describe('prices and counts', () => {
  it('classic prices carry IVA: Pro $1,158.84 and Premium $1,970.84 a month', () => {
    expect(classicPrice('PRO', 'monthly', OFERTA_V1)).toBe(1158.84)
    expect(classicPrice('PREMIUM', 'monthly', OFERTA_V1)).toBe(1970.84)
    expect(classicPrice('PRO', 'annual', OFERTA_V1)).toBe(11588.4)
  })

  it('counts a plan functions from the catalog, never the quoted ones nor the legacy chatbot', () => {
    expect(tierFeatureCount(ENTRIES, 'FREE')).toBe(1)
    expect(tierFeatureCount(ENTRIES, 'PRO')).toBe(3)
    expect(tierFeatureCount(ENTRIES, 'PREMIUM')).toBe(5)
  })
})

describe('planPillPrice: ivaAparte', () => {
  const pill = (tier: 'FREE' | 'PRO' | 'PREMIUM', over: Record<string, unknown> = {}) =>
    planPillPrice(tier, { ...base, origin: NO_ORIGIN, interval: 'monthly', ...over } as Parameters<typeof planPillPrice>[1])
  const proFrom = (planOfferPro: FeatureGridOffer) => ({
    classicRejected: true,
    replacements: replacements([{ subscriptionId: 'sub_loyalty', featureCodes: ['LOYALTY_PROGRAM'], replaceable: true }]),
    grid: grid(ENTRIES, { plans: { PRO: planOfferPro, PREMIUM: null } }),
  })

  it('la lista de un plan que no tienes va + IVA, y amount sigue con IVA', () => {
    expect(pill('PRO')).toMatchObject({ amount: 1158.84, ivaAparte: true })
  })
  it('el plan actual con promoción de $22 sigue con IVA incluido', () => {
    const o = origin({ kind: 'CLASSIC', tier: 'PRO', subscriptionId: 's', price: { gross: 22 } as PlanOrigin['price'], interval: 'month' })
    expect(pill('PRO', { origin: o })).toMatchObject({ amount: 22, ivaAparte: false })
  })
  it('oferta REPRICE: con IVA incluido', () => {
    expect(pill('PRO', proFrom(planOffer('PRO', 899, 'x'))).amount).toBe(899)
    expect(pill('PRO', proFrom({ ...planOffer('PRO', 899), renewal: 'REPRICE' })).ivaAparte).toBe(false)
  })
  it('SAME_PRICE sin lista: con IVA incluido; con lista igual: + IVA', () => {
    expect(pill('PRO', proFrom(planOffer('PRO', 899))).ivaAparte).toBe(false)
    expect(pill('PRO', proFrom({ ...planOffer('PRO', 899), listPrice: 899 })).ivaAparte).toBe(true)
  })
  it('Gratis: no', () => expect(pill('FREE')).toEqual({ amount: 0, per: 'month', ivaAparte: false }))
})

describe('al pagar se cobra con IVA', () => {
  it('el checkout clásico de Pro cobra 1158.84 y el anual de Premium 19708.4', () => {
    const model = summarizeSelection({ ...base, origin: NO_ORIGIN, target: 'PRO', interval: 'monthly' })
    expect(model.operation.kind).toBe('CLASSIC_CHECKOUT')
    expect(model.payToday).toBe(1158.84)
    expect(model.monthlyTotal).toBe(1158.84)
    expect(model.lines[0].price).toBe(1158.84)
    expect(classicPrice('PREMIUM', 'annual', OFERTA_V1)).toBe(19708.4)
  })
})

// D3 (5-nov-2026): con una prueba REGALADA (cortesía con fecha) el dueño puede quedarse con SU plan poniendo la tarjeta;
// el primer cobro es el día que termina la prueba («como Shopify»). `firstChargeAt` lo decide el SERVIDOR.
describe('quedarse con el plan durante una prueba regalada (D3)', () => {
  const FIN = '2026-12-05T17:19:24.498Z'
  const pruebaPro = origin({ kind: 'COMP', tier: 'PRO', currentPeriodEnd: FIN, firstChargeAt: FIN })

  it('mismo plan, sin funciones marcadas → compra clásica SIN cobro hoy, con la fecha del primer cobro', () => {
    expect(planOperation({ ...base, origin: pruebaPro, target: 'PRO' })).toEqual({
      kind: 'CLASSIC_CHECKOUT',
      tier: 'PRO',
      firstChargeAt: FIN,
    })
  })

  it('🔴 otro plan durante la prueba sigue en «escríbenos» (Premium→Pro le quitaría Premium ese día)', () => {
    expect(planOperation({ ...base, origin: pruebaPro, target: 'PREMIUM' })).toEqual({ kind: 'COMP' })
    const pruebaPremium = origin({ kind: 'COMP', tier: 'PREMIUM', currentPeriodEnd: FIN, firstChargeAt: FIN })
    expect(planOperation({ ...base, origin: pruebaPremium, target: 'PRO' })).toEqual({ kind: 'COMP' })
  })

  it('sin `firstChargeAt` (cortesía permanente, o le quedan menos de 3 días) → igual que hoy', () => {
    const sinFecha = origin({ kind: 'COMP', tier: 'PRO', currentPeriodEnd: FIN })
    expect(planOperation({ ...base, origin: sinFecha, target: 'PRO' })).toEqual({ kind: 'NONE' })
    expect(planOperation({ ...base, origin: origin({ kind: 'COMP', tier: 'PRO' }), target: 'PRO' })).toEqual({ kind: 'NONE' })
  })

  it('con funciones marcadas sigue comprando funciones (no mezcla las dos cosas)', () => {
    expect(planOperation({ ...base, origin: pruebaPro, target: 'PRO', marked: ['RESERVATIONS'] })).toMatchObject({ kind: 'FEATURES' })
  })

  it('el resumen lleva la línea del plan, hoy $0 y el primer cobro; anual cuenta por año', () => {
    const mensual = summarizeSelection({ ...base, origin: pruebaPro, target: 'PRO', interval: 'monthly' })
    expect(mensual.lines).toEqual([expect.objectContaining({ plan: 'PRO', price: classicPrice('PRO', 'monthly', OFERTA_V1) })])
    expect(mensual.payToday).toBe(0)
    expect(mensual.firstChargeAt).toBe(FIN)
    expect(mensual.monthlyTotal).toBe(classicPrice('PRO', 'monthly', OFERTA_V1))
    const anual = summarizeSelection({ ...base, origin: pruebaPro, target: 'PRO', interval: 'annual' })
    expect(anual.lines[0]).toMatchObject({ price: classicPrice('PRO', 'annual', OFERTA_V1) })
    expect(anual.payToday).toBe(0)
  })

  it('REGRESIÓN: la compra clásica desde Gratis sigue cobrando hoy y sin fecha diferida', () => {
    const model = summarizeSelection({ ...base, origin: NO_ORIGIN, target: 'PRO', interval: 'monthly' })
    expect(model.operation).toEqual({ kind: 'CLASSIC_CHECKOUT', tier: 'PRO' })
    expect(model.payToday).toBe(classicPrice('PRO', 'monthly', OFERTA_V1))
    expect(model.firstChargeAt).toBeNull()
  })
})

// D5 (5-nov-2026): con un cupón vigente, la píldora del plan actual dice lo que de verdad paga.
describe('planPillPrice con cupón (D5)', () => {
  const conPrecio = origin({
    kind: 'CLASSIC',
    tier: 'PRO',
    subscriptionId: 'sub_1',
    interval: 'month',
    price: { base: 999, gross: 1158.84, currency: 'MXN' },
  })
  it('el plan actual con cupón muestra el precio con descuento', () => {
    const conCupon = {
      ...conPrecio,
      discount: { gross: 811.19, percentOff: 30, duration: 'repeating' as const, endsAt: '2027-02-05T17:00:00.000Z' },
    }
    expect(planPillPrice('PRO', { ...base, origin: conCupon, interval: 'monthly' }).amount).toBe(811.19)
  })
  it('REGRESIÓN: sin cupón, el precio de su plan', () => {
    expect(planPillPrice('PRO', { ...base, origin: conPrecio, interval: 'monthly' }).amount).toBe(1158.84)
  })
})

// Planes editables (B2, Task 12): con `cotizacion` (una versión del editor) «Tu plan» compra con el comprobante del SERVIDOR, lleva la
// prueba sin tarjeta al portal de Stripe y retoma la aceptación de la demo. Sin ella, todo es lo de hoy.
describe('«Tu plan» con la cotización de la versión (B2, Task 12)', () => {
  const FIN = '2026-12-10T17:00:00.000Z'
  const opcion = (precioCents: number, netCents: number, extra: Partial<OpcionCotizada> = {}): OpcionCotizada => ({
    quoteToken: `tok_${precioCents}`,
    precioCents,
    netCents,
    firstChargeCents: precioCents,
    trialEndsAt: null,
    ...extra,
  })
  const enVenta = (displayName: string, mensual: OpcionCotizada, anual: OpcionCotizada) => ({
    displayName,
    vendible: true,
    monthly: mensual,
    annual: anual,
  })
  const fueraDeVenta = (displayName: string) => ({ displayName, vendible: false, monthly: null, annual: null })
  const V2: CotizacionDeTuPlan = {
    versionNumber: 2,
    planes: {
      PRO: enVenta('Pro', opcion(92684, 79900), opcion(926840, 799000)),
      PREMIUM: enVenta('Premium', opcion(197084, 169900), opcion(1970840, 1699000)),
    },
  }
  const SIN_PLANES: CotizacionDeTuPlan['planes'] = { PRO: fueraDeVenta('Pro'), PREMIUM: fueraDeVenta('Premium') }
  const PRUEBA_PRO = origin({ kind: 'CLASSIC', tier: 'PRO', subscriptionId: 'sub_trial', currentPeriodEnd: FIN, interval: 'month' })
  const prueba = (estado: EstadoDeLaPrueba['estado'], extra: Partial<EstadoDeLaPrueba> = {}): EstadoDeLaPrueba => ({
    estado,
    tier: 'PRO',
    interval: 'monthly',
    trialEndsAt: FIN,
    tarjeta: estado === 'CON_TARJETA' ? { brand: 'visa', last4: '4242' } : null,
    montoAlTerminarCents: estado === 'TERMINADA' ? null : 81084,
    ...extra,
  })
  const TARGETS = ['FREE', 'PRO', 'PREMIUM'] as const

  it('🔴 sin cotizacion: planOperation, planPillPrice y summarizeSelection idénticos a hoy', () => {
    const casos = [
      { origin: NO_ORIGIN, target: 'PRO' as const },
      { origin: NO_ORIGIN, target: 'PREMIUM' as const },
      { origin: NO_ORIGIN, target: 'FREE' as const },
      { origin: CLASSIC_PRO, target: 'PREMIUM' as const },
      { origin: CLASSIC_PRO, target: 'FREE' as const },
      { origin: origin({ kind: 'COMP', tier: 'PRO', currentPeriodEnd: FIN, firstChargeAt: FIN }), target: 'PRO' as const },
    ]
    for (const caso of casos) {
      for (const interval of ['monthly', 'annual'] as const) {
        const hoy = { ...base, ...caso }
        const conCampos = { ...hoy, interval, cotizacion: undefined }
        expect(planOperation(conCampos)).toEqual(planOperation(hoy))
        expect(planPillPrice(caso.target, { ...conCampos })).toEqual(planPillPrice(caso.target, { ...hoy, interval }))
        expect(summarizeSelection(conCampos)).toEqual(summarizeSelection({ ...hoy, interval }))
      }
    }
    // Lo de hoy, literal: ni comprobante ni otra forma de la operación.
    expect(planOperation({ ...base, origin: NO_ORIGIN, target: 'PRO', interval: 'monthly' })).toEqual({
      kind: 'CLASSIC_CHECKOUT',
      tier: 'PRO',
    })
    expect(planPillPrice('PRO', { ...base, origin: NO_ORIGIN, interval: 'monthly' })).toEqual({
      amount: 1158.84,
      per: 'month',
      ivaAparte: true,
    })
    expect(summarizeSelection({ ...base, origin: NO_ORIGIN, target: 'PRO', interval: 'monthly' }).payToday).toBe(1158.84)
  })

  it('🔴 estadoDeLaPrueba SIN_TARJETA → PORTAL_TARJETA con su fin y montoAlTerminarCents del SERVIDOR; CON_TARJETA → PRUEBA_CON_TARJETA; nunca CLASSIC_CHECKOUT', () => {
    const sinTarjeta = { versionNumber: 2, planes: SIN_PLANES, estadoDeLaPrueba: prueba('SIN_TARJETA') }
    expect(planOperation({ ...base, origin: PRUEBA_PRO, target: 'PRO', interval: 'monthly', cotizacion: sinTarjeta })).toEqual({
      kind: 'PORTAL_TARJETA',
      tier: 'PRO',
      interval: 'monthly',
      trialEndsAt: FIN,
      montoAlTerminarCents: 81084,
    })
    const conTarjeta = { versionNumber: 2, planes: V2.planes, estadoDeLaPrueba: prueba('CON_TARJETA', { montoAlTerminarCents: 92684 }) }
    expect(planOperation({ ...base, origin: PRUEBA_PRO, target: 'PRO', interval: 'monthly', cotizacion: conTarjeta })).toEqual({
      kind: 'PRUEBA_CON_TARJETA',
      trialEndsAt: FIN,
      tarjeta: { brand: 'visa', last4: '4242' },
      montoAlTerminarCents: 92684,
    })
    for (const cotizacion of [sinTarjeta, conTarjeta])
      for (const target of TARGETS)
        for (const interval of ['monthly', 'annual'] as const)
          expect(planOperation({ ...base, origin: PRUEBA_PRO, target, interval, cotizacion }).kind).not.toBe('CLASSIC_CHECKOUT')
    // El resumen no inventa un precio ni un «hoy pagas» para lo que sólo lleva al portal o informa.
    const resumen = summarizeSelection({ ...base, origin: PRUEBA_PRO, target: 'PRO', interval: 'monthly', cotizacion: sinTarjeta })
    expect(resumen).toMatchObject({ lines: [], monthlyTotal: null, payToday: null })
  })

  it('🔴 b2-r6 #4: TERMINADA con origin CLASSIC (la baja no llegó) → CLASSIC_CHECKOUT con su quoteToken', () => {
    const terminada = { ...V2, estadoDeLaPrueba: prueba('TERMINADA') }
    expect(planOperation({ ...base, origin: PRUEBA_PRO, target: 'PRO', interval: 'monthly', cotizacion: terminada })).toEqual({
      kind: 'CLASSIC_CHECKOUT',
      tier: 'PRO',
      quoteToken: 'tok_92684',
    })
    expect(planOperation({ ...base, origin: PRUEBA_PRO, target: 'PREMIUM', interval: 'annual', cotizacion: terminada })).toEqual({
      kind: 'CLASSIC_CHECKOUT',
      tier: 'PREMIUM',
      quoteToken: 'tok_1970840',
    })
    // Como Gratis: el resumen compra el plan entero, por el precio de la versión.
    const resumen = summarizeSelection({ ...base, origin: PRUEBA_PRO, target: 'PRO', interval: 'monthly', cotizacion: terminada })
    expect(resumen.lines).toEqual([expect.objectContaining({ plan: 'PRO', price: 926.84 })])
    expect(resumen.payToday).toBe(926.84)
  })

  it('🔴 b2-r8 #7 (el caso de Codex): la respuesta de la conversión se perdió y la v3 saca los dos planes de venta; con aceptacionPendiente → TERMINAR_ACEPTACION (no ASSISTED) y su botón abre el checkout con el acceptanceId', () => {
    const v3 = {
      versionNumber: 3,
      planes: SIN_PLANES,
      aceptacionPendiente: { acceptanceId: 'cacc1', tier: 'PREMIUM' as const, interval: 'annual' as const, expiresAt: FIN },
    }
    const esperada = { kind: 'TERMINAR_ACEPTACION', acceptanceId: 'cacc1', tier: 'PREMIUM', interval: 'annual' }
    for (const target of TARGETS)
      expect(planOperation({ ...base, origin: NO_ORIGIN, target, interval: 'monthly', cotizacion: v3 })).toEqual(esperada)
    // Sin la aceptación, la v3 sin planes es el «Cambio asistido» de un plan no vendible.
    expect(
      planOperation({
        ...base,
        origin: NO_ORIGIN,
        target: 'PREMIUM',
        interval: 'annual',
        cotizacion: { ...v3, aceptacionPendiente: undefined },
      }),
    ).toEqual({
      kind: 'ASSISTED',
      tier: 'PREMIUM',
    })
    const resumen = summarizeSelection({ ...base, origin: NO_ORIGIN, target: 'FREE', interval: 'monthly', cotizacion: v3 })
    expect(resumen).toMatchObject({ operation: esperada, lines: [], monthlyTotal: null, payToday: null })
  })

  it('🔴 fix 1 (revisión #1): con cotizacion, un plan de destino fuera de venta (o sin opción en esa periodicidad) es ASSISTED, nunca HYBRID_REPLACE ni CLASSIC_CHECKOUT; sin cotizacion, el reemplazo de hoy', () => {
    const premiumFuera = { ...V2, planes: { ...V2.planes, PREMIUM: fueraDeVenta('Premium') } }
    const sinAnual = { ...V2, planes: { ...V2.planes, PREMIUM: { ...V2.planes.PREMIUM, annual: null } } }
    const contrato = {
      ...base,
      origin: CONTRACT_PRO,
      target: 'PREMIUM' as const,
      replacements: classicSource,
      interval: 'monthly' as const,
    }
    // Hoy (y con la versión que sí vende Premium) el contrato pasa a Premium por el reemplazo híbrido.
    expect(planOperation(contrato).kind).toBe('HYBRID_REPLACE')
    expect(planOperation({ ...contrato, cotizacion: V2 }).kind).toBe('HYBRID_REPLACE')
    // La rejilla híbrida no lee la versión: con Premium fuera de venta, «Cambio asistido».
    expect(planOperation({ ...contrato, cotizacion: premiumFuera })).toEqual({ kind: 'ASSISTED', tier: 'PREMIUM' })
    expect(planOperation({ ...contrato, interval: 'annual', cotizacion: sinAnual })).toEqual({ kind: 'ASSISTED', tier: 'PREMIUM' })
    // Lo mismo desde un Pro clásico y desde Gratis con la compra clásica rechazada (PLAN_ABSORBE_SUELTA).
    const clasico = { ...base, origin: CLASSIC_PRO, target: 'PREMIUM' as const, replacements: classicSource, interval: 'monthly' as const }
    expect(planOperation({ ...clasico, cotizacion: premiumFuera })).toEqual({ kind: 'ASSISTED', tier: 'PREMIUM' })
    const rechazada = {
      ...base,
      origin: NO_ORIGIN,
      target: 'PRO' as const,
      classicRejected: true,
      replacements: replacements([{ subscriptionId: 'sub_loyalty', featureCodes: ['LOYALTY_PROGRAM'], replaceable: true }]),
      interval: 'monthly' as const,
    }
    expect(planOperation(rechazada).kind).toBe('HYBRID_REPLACE')
    expect(planOperation({ ...rechazada, cotizacion: { ...V2, planes: { ...V2.planes, PRO: fueraDeVenta('Pro') } } })).toEqual({
      kind: 'ASSISTED',
      tier: 'PRO',
    })
    // Y el resumen no ofrece «Revisar y pagar» de un plan que no se vende: es el cambio asistido.
    expect(summarizeSelection({ ...contrato, cotizacion: premiumFuera }).operation).toEqual({ kind: 'ASSISTED', tier: 'PREMIUM' })
  })

  it('🔴 fix round 2: con cotizacion, un plan fuera de venta (o sin opción en esa periodicidad) no enseña precio: ni su píldora ni la línea del cambio asistido; sin cotizacion, los precios de hoy', () => {
    const premiumFuera = { ...V2, planes: { ...V2.planes, PREMIUM: fueraDeVenta('Premium') } }
    const sinAnual = { ...V2, planes: { ...V2.planes, PREMIUM: { ...V2.planes.PREMIUM, annual: null } } }
    const pill = (tier: 'PRO' | 'PREMIUM', over: Record<string, unknown>) =>
      planPillPrice(tier, { ...base, origin: NO_ORIGIN, interval: 'monthly', ...over } as Parameters<typeof planPillPrice>[1])
    expect(pill('PREMIUM', { cotizacion: premiumFuera })).toMatchObject({ fueraDeVenta: true })
    expect(pill('PREMIUM', { cotizacion: sinAnual, interval: 'annual' })).toMatchObject({ fueraDeVenta: true })
    // Vendible: su precio de la versión, sin la marca.
    expect(pill('PREMIUM', { cotizacion: V2 })).toEqual({ amount: 1970.84, per: 'month', ivaAparte: false })
    expect(pill('PREMIUM', { cotizacion: sinAnual })).toEqual({ amount: 1970.84, per: 'month', ivaAparte: false })
    // El plan de hoy sigue diciendo lo que paga, aunque la versión ya no lo venda.
    const proConPrecio = origin({ ...CLASSIC_PRO, interval: 'month', price: { base: 999, gross: 1158.84, currency: 'MXN' } })
    const proFuera = { ...V2, planes: { ...V2.planes, PRO: fueraDeVenta('Pro') } }
    expect(pill('PRO', { origin: proConPrecio, cotizacion: proFuera })).toEqual({ amount: 1158.84, per: 'month', ivaAparte: false })
    // Sin cotización, el catálogo de hoy (y nunca la marca).
    expect(pill('PREMIUM', {})).toEqual({ amount: 1970.84, per: 'month', ivaAparte: true })

    const asistido = summarizeSelection({ ...base, origin: NO_ORIGIN, target: 'PREMIUM', interval: 'monthly', cotizacion: premiumFuera })
    expect(asistido.operation).toEqual({ kind: 'ASSISTED', tier: 'PREMIUM' })
    expect(asistido.lines).toEqual([expect.objectContaining({ plan: 'PREMIUM', price: null, fueraDeVenta: true })])
    expect(asistido.monthlyTotal).toBeNull()
    expect(asistido.payToday).toBeNull()
    // Sin cotización, el cambio asistido sigue con su precio de referencia, como hoy.
    const hoy = summarizeSelection({ ...base, origin: CLASSIC_PRO, target: 'PREMIUM', interval: 'monthly' })
    expect(hoy.operation).toEqual({ kind: 'ASSISTED', tier: 'PREMIUM' })
    expect(hoy.lines[0]).toEqual({ key: 'plan-PREMIUM', plan: 'PREMIUM', offer: undefined, price: 1970.84 })
    expect(hoy.monthlyTotal).toBe(1970.84)
    // La comparación «X incluye estas…» tampoco sugiere un plan fuera de venta.
    const marcas = { ...base, origin: NO_ORIGIN, target: 'FREE' as const, marked: ['LOYALTY_PROGRAM'], interval: 'monthly' as const }
    expect(summarizeSelection({ ...marcas, cotizacion: proFuera }).hint).toMatchObject({ tier: 'PREMIUM', price: 1970.84 })
    expect(summarizeSelection({ ...marcas, cotizacion: { ...V2, planes: SIN_PLANES } }).hint).toBeNull()
  })

  it('🔴 fix round 3: durante una prueba viva (SIN_TARJETA o CON_TARJETA) otro plan dice «No se puede cambiar de plan durante tu prueba», sin precio; «No disponible por ahora» sólo fuera de una prueba viva', () => {
    const conPrecio = origin({ ...PRUEBA_PRO, price: { base: 799, gross: 926.84, currency: 'MXN' } })
    const pill = (tier: 'PRO' | 'PREMIUM', over: Record<string, unknown>) =>
      planPillPrice(tier, { ...base, origin: conPrecio, interval: 'monthly', ...over } as Parameters<typeof planPillPrice>[1])
    const sinTarjeta = { versionNumber: 2, planes: SIN_PLANES, estadoDeLaPrueba: prueba('SIN_TARJETA') }
    // CON_TARJETA: el SERVIDOR sí cotiza Premium (está a la venta), pero no se compra encima de la prueba.
    const conTarjeta = { ...V2, estadoDeLaPrueba: prueba('CON_TARJETA') }
    for (const cotizacion of [sinTarjeta, conTarjeta]) {
      expect(pill('PREMIUM', { cotizacion })).toMatchObject({ fueraDeVenta: true, duranteLaPrueba: true })
      // El plan de la prueba sigue diciendo lo que pagará.
      expect(pill('PRO', { cotizacion })).toEqual({ amount: 926.84, per: 'month', ivaAparte: false })
      const resumen = summarizeSelection({ ...base, origin: conPrecio, target: 'PREMIUM', interval: 'monthly', cotizacion })
      expect(resumen.operation).toEqual({ kind: 'ASSISTED', tier: 'PREMIUM' })
      expect(resumen.lines).toEqual([expect.objectContaining({ plan: 'PREMIUM', price: null, fueraDeVenta: true, duranteLaPrueba: true })])
      expect(resumen.monthlyTotal).toBeNull()
      // Ni la comparación «Premium incluye estas…» sugiere cambiar durante la prueba.
      const marcas = { ...base, origin: conPrecio, target: 'PRO' as const, marked: ['CFDI'], interval: 'monthly' as const, cotizacion }
      expect(summarizeSelection(marcas).hint).toBeNull()
    }
    // Fuera de una prueba viva: el plan que el SERVIDOR no vende es «No disponible por ahora», sin la marca de la prueba.
    const premiumFuera = { ...V2, planes: { ...V2.planes, PREMIUM: fueraDeVenta('Premium') } }
    const fuera = pill('PREMIUM', { origin: NO_ORIGIN, cotizacion: premiumFuera })
    expect(fuera).toMatchObject({ fueraDeVenta: true })
    expect(fuera).not.toHaveProperty('duranteLaPrueba')
    // TERMINADA no es una prueba viva: compra como Gratis, con su precio si se vende, o «No disponible por ahora» si no.
    const terminada = { ...premiumFuera, estadoDeLaPrueba: prueba('TERMINADA') }
    expect(pill('PRO', { cotizacion: terminada })).toEqual({ amount: 926.84, per: 'month', ivaAparte: false })
    expect(pill('PREMIUM', { cotizacion: terminada })).not.toHaveProperty('duranteLaPrueba')
    expect(pill('PREMIUM', { cotizacion: terminada })).toMatchObject({ fueraDeVenta: true })
    // Sin cotización, el catálogo de hoy.
    expect(pill('PREMIUM', {})).toEqual({ amount: 1970.84, per: 'month', ivaAparte: true })
  })

  it('con cotizacion y origin NONE: CLASSIC_CHECKOUT con el quoteToken de la periodicidad elegida y precio 926.84 del SERVIDOR', () => {
    expect(planOperation({ ...base, origin: NO_ORIGIN, target: 'PRO', interval: 'monthly', cotizacion: V2 })).toEqual({
      kind: 'CLASSIC_CHECKOUT',
      tier: 'PRO',
      quoteToken: 'tok_92684',
    })
    expect(planOperation({ ...base, origin: NO_ORIGIN, target: 'PRO', interval: 'annual', cotizacion: V2 })).toEqual({
      kind: 'CLASSIC_CHECKOUT',
      tier: 'PRO',
      quoteToken: 'tok_926840',
    })
    expect(planPillPrice('PRO', { ...base, origin: NO_ORIGIN, interval: 'monthly', cotizacion: V2 })).toEqual({
      amount: 926.84,
      per: 'month',
      ivaAparte: false,
    })
    expect(planPillPrice('PRO', { ...base, origin: NO_ORIGIN, interval: 'annual', cotizacion: V2 })).toEqual({
      amount: 9268.4,
      per: 'year',
      ivaAparte: false,
    })
    const resumen = summarizeSelection({ ...base, origin: NO_ORIGIN, target: 'PRO', interval: 'monthly', cotizacion: V2 })
    expect(resumen.payToday).toBe(926.84)
    expect(resumen.monthlyTotal).toBe(926.84)
  })

  it('la comparación «Pro incluye estas…» dice el precio mensual de la versión; sin cotización, el del catálogo', () => {
    const marcas = { ...base, origin: NO_ORIGIN, target: 'FREE' as const, marked: ['LOYALTY_PROGRAM'], interval: 'monthly' as const }
    expect(summarizeSelection({ ...marcas, cotizacion: V2 }).hint).toMatchObject({ tier: 'PRO', price: 926.84 })
    expect(summarizeSelection(marcas).hint).toMatchObject({ tier: 'PRO', price: 1158.84 })
  })

  it('prueba regalada con opción diferida: CLASSIC_CHECKOUT { firstChargeAt, quoteToken } y payToday 0; plan no vendible → ASSISTED', () => {
    const regalada = origin({ kind: 'COMP', tier: 'PRO', currentPeriodEnd: FIN, firstChargeAt: FIN })
    const diferida = opcion(92684, 79900, { quoteToken: 'tok_diferido', firstChargeCents: 0, trialEndsAt: FIN })
    const conDiferida = {
      ...V2,
      planes: { ...V2.planes, PRO: enVenta('Pro', diferida, opcion(926840, 799000, { firstChargeCents: 0, trialEndsAt: FIN })) },
    }
    expect(planOperation({ ...base, origin: regalada, target: 'PRO', interval: 'monthly', cotizacion: conDiferida })).toEqual({
      kind: 'CLASSIC_CHECKOUT',
      tier: 'PRO',
      firstChargeAt: FIN,
      quoteToken: 'tok_diferido',
    })
    const resumen = summarizeSelection({ ...base, origin: regalada, target: 'PRO', interval: 'monthly', cotizacion: conDiferida })
    expect(resumen.payToday).toBe(0)
    expect(resumen.firstChargeAt).toBe(FIN)
    expect(resumen.lines).toEqual([expect.objectContaining({ plan: 'PRO', price: 926.84 })])
    // El plan no vendible en la versión: se pide con ayuda, nunca un checkout sin comprobante.
    const proFuera = { ...V2, planes: { ...V2.planes, PRO: fueraDeVenta('Pro') } }
    expect(planOperation({ ...base, origin: NO_ORIGIN, target: 'PRO', interval: 'monthly', cotizacion: proFuera })).toEqual({
      kind: 'ASSISTED',
      tier: 'PRO',
    })
  })

  it('basicNotice con cotizacion: ni BUY, ni AFTER_PRO, ni CAN_END_PRO, ni DISCOUNT_CONTINUES; CURRENT y TRIAL_ENDS_FREE siguen', () => {
    const oferta = {
      availableAt: null,
      price: { base: 499, gross: 578.84, currency: 'MXN' as const },
      canEndProNow: false,
      discountEndsAt: null,
    }
    const estado = (extra: Partial<PlanState>) => ({ grandfathered: false, basicOffer: oferta, ...extra }) as PlanState
    const casos: [PlanState, PlanOrigin, string][] = [
      [estado({}), NO_ORIGIN, 'BUY'],
      [estado({}), origin({ ...CLASSIC_PRO, cancelAt: FIN }), 'AFTER_PRO'],
      [estado({ basicOffer: { ...oferta, canEndProNow: true } }), CLASSIC_PRO, 'CAN_END_PRO'],
      [estado({}), CLASSIC_PRO, 'DISCOUNT_CONTINUES'],
    ]
    for (const [plan, de, hoy] of casos) {
      expect(basicNotice(plan, de)?.kind).toBe(hoy)
      expect(basicNotice({ ...plan, cotizacion: V2 }, de)).toBeNull()
    }
    const contrato = estado({
      basicPlan: { active: true, name: 'Básico', price: { base: 499, gross: 578.84, currency: 'MXN' } },
      cotizacion: V2,
    })
    expect(basicNotice(contrato, NO_ORIGIN)?.kind).toBe('CURRENT')
    const terminaGratis = estado({ trialModality: 'ENDS_FREE', trialEndsAt: FIN, cotizacion: V2 })
    expect(basicNotice(terminaGratis, CLASSIC_PRO)).toEqual({ kind: 'TRIAL_ENDS_FREE', date: FIN })
  })
})

// Planes editables (B4, Task 7): los montos salen de la oferta del SERVIDOR; sin ella, ninguno (nunca $0.00).
describe('montos de lista desde la oferta (B4)', () => {
  it('v2 «Plus»: classicPrice y la píldora salen de la oferta, con IVA', () => {
    expect(classicPrice('PRO', 'monthly', OFERTA_V2_PLUS)).toBe(926.84)
    expect(classicPrice('PRO', 'annual', OFERTA_V2_PLUS)).toBe(9860)
    const pildora = planPillPrice('PRO', { ...base, origin: NO_ORIGIN, oferta: OFERTA_V2_PLUS, interval: 'monthly' })
    expect(pildora).toMatchObject({ amount: 926.84, ivaAparte: true })
  })

  it.each([
    ['cargando', OFERTA_CARGANDO],
    ['sinDato', OFERTA_SIN_DATO],
  ])('con %s no hay monto: classicPrice null y la píldora sin monto', (_nombre, oferta) => {
    expect(classicPrice('PRO', 'monthly', oferta)).toBeNull()
    expect(classicPrice('PRO', 'monthly', undefined)).toBeNull()
    expect(planPillPrice('PRO', { ...base, origin: NO_ORIGIN, oferta, interval: 'monthly' })).toMatchObject({ sinMonto: true })
  })

  it.each([
    ['cargando', OFERTA_CARGANDO],
    ['sinDato', OFERTA_SIN_DATO],
  ])('con %s «Tu selección» de Pro desde Gratis no trae total ni cobro de hoy (r2 #4)', (_nombre, oferta) => {
    const model = summarizeSelection({ ...base, origin: NO_ORIGIN, oferta, target: 'PRO', interval: 'monthly' })
    expect(model.monthlyTotal).toBeNull()
    expect(model.payToday).toBeNull()
  })

  it('Gratis conserva su cero real aunque la oferta no cargue', () => {
    const model = summarizeSelection({ ...base, origin: CLASSIC_PRO, oferta: OFERTA_CARGANDO, target: 'FREE', interval: 'monthly' })
    expect(model.lines.every(line => line.price !== null)).toBe(true)
  })

  it('Premium fuera de venta (v3): la píldora lo dice y no trae precio', () => {
    expect(planPillPrice('PREMIUM', { ...base, origin: NO_ORIGIN, oferta: OFERTA_V3_PREMIUM_FUERA, interval: 'monthly' })).toMatchObject({
      fueraDeVenta: true,
    })
    expect(classicPrice('PREMIUM', 'monthly', OFERTA_V3_PREMIUM_FUERA)).toBeNull()
  })

  it('includedHint: con la oferta cargando la sugerencia no sale (r3 #2); con v2 sale con el precio de Plus', () => {
    const input = { ...base, origin: NO_ORIGIN, target: 'FREE' as const, marked: ['LOYALTY_PROGRAM'], interval: 'monthly' as const }
    expect(summarizeSelection({ ...input, oferta: OFERTA_CARGANDO }).hint).toBeNull()
    expect(summarizeSelection({ ...input, oferta: OFERTA_V2_PLUS }).hint).toMatchObject({ tier: 'PRO', price: 926.84 })
  })
})
