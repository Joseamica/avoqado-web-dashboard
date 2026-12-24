import api, { publicApi } from '@/api'
import type { CancellationInput } from '@/services/features.service'
import { z } from 'zod'
export type HybridTerms = {
  currency: 'MXN'
  /** `YEARLY` sólo para un plan por su id (planes libres, A5 del SERVIDOR). */
  interval: 'MONTHLY' | 'YEARLY'
  price: number
  taxIncluded: true
  promotionCycles: number | null
  renewal: { kind: 'SAME_PRICE' | 'END' } | { kind: 'REPRICE'; price: number }
}
export type HybridDefinition = { schemaVersion: 1; terms: HybridTerms } &
  /** Clásico: por su tier. Planes libres: por su id (`planId`), con su tope de `usuarios` (null = sin tope). Uno de los dos. */
  (
    | { kind: 'PLAN'; planTier?: 'PRO' | 'PREMIUM'; planId?: string; usuarios?: number | null }
    /** `basicPlan`: the Plan Básico marker (the SERVIDOR's `isBasicPlanDefinition`); the Básico is recognised by it, never by slug or name. */
    | { kind: 'FEATURES'; featureCodes: string[]; basicPlan?: true }
    | { kind: 'CHOICE_BUNDLE'; choiceCount: number; eligibleFeatureCodes: string[] }
  )
export type HybridOffer = {
  id: string
  name: string
  slug: string
  definition: HybridDefinition
  includedFeatureCodes: string[]
  purchaseAvailable: boolean
  /** null = no seat cap and no end date: the Plan Básico, a list price that never ends. */
  placesRemaining: number | null
  endsAt: string | null
}
export type HybridPage<T> = { items: T[]; total: number; page: number; pageSize: number; totalPages?: number }
export type HybridLineInput = { publicationId: string; selectedFeatureCodes: string[] }
export type HybridQuote = {
  schemaVersion: 1
  lines: {
    publicationId: string
    name: string
    kind: HybridDefinition['kind']
    planId?: string
    featureCodes: string[]
    terms: HybridTerms
  }[]
  total: string
  credit: string
  dueNow: string
  creditBalanceAfter: string
  existingBalance: string
  replaces: string[]
  droppedFeatureCodes: string[]
  featureCodes: string[]
  /** Spec §4.5: a function a replaced contract paid alone moves to today's price (pesos strings, '599.00'). */
  repriced?: { featureCode: string; from: string; to: string }[]
  /** Planes libres: hoy tocaba menos de $10; no se cobra y se suma al siguiente cobro (pesos, '3.20'). */
  seSumaAlSiguiente?: string
  /** The one-click Plan Básico: the saved card frozen in the quote, charged at acceptance (absent = hosted «Pagar»). */
  paymentMethodId?: string
}
export type HybridPurchase = {
  id: string
  status: string
  quote: HybridQuote
  quoteHash: string
  quoteExpiresAt: string
  paymentExpiresAt: string | null
  lastIssue: string | null
  /** Only on the quote response: the card `quote.paymentMethodId` charges or, with $0 today, the one the next charges go to. */
  paymentCard?: { last4: string | null; brand: string | null }
}
export type HybridPayment = { purchaseId: string; status: string; paymentUrl?: string | null }
export type HybridContract = {
  paymentIssue?: string | null
  id: string
  purchaseId: string
  name: string
  kind: HybridDefinition['kind']
  definition: HybridDefinition
  featureCodes: string[]
  startsAt: string | null
  paidThrough: string | null
  cancelAt: string | null
  endedAt: string | null
  pendingFeatureCodes: string[]
  pendingEffectiveAt: string | null
  revision: number
  /**
   * hz:126035cb:D19: su mes pagado se acabó y no vemos el cobro de la renovación; `cancelsWith` son las de la misma compra que se cancelan
   * con ella. `null` si no es el caso; un SERVIDOR anterior no lo manda.
   */
  unpaidRenewal?: UnpaidRenewal | null
}
export type UnpaidRenewal = {
  cancelsWith: { id: string; name: string }[]
  /** hz:126035cb:D20: hasta cuándo la conserva aunque no se haya cobrado (3 días). Sin él, ya está apagada. */
  accessUntil?: string | null
}
export type FeatureAccessSource = 'GRANDFATHERED' | 'FREE' | 'PLAN' | 'CONTRACT' | 'STANDALONE' | 'NONE'
export type FeatureGridOffer = {
  publicationId: string
  campaignId: string
  name: string
  kind: 'PLAN' | 'FEATURES'
  planTier: 'PRO' | 'PREMIUM' | null
  price: number
  renewal: 'SAME_PRICE' | 'REPRICE' | 'END'
  renewalPrice: number | null
  promotionCycles: number | null
  includedFeatureCodes: string[]
  /** The product's active list price, when it has one (servers since 2026-10). */
  listPrice?: number | null
  /** Planes libres, sólo en `planesDeLaOferta`: la versión del contrato de este negocio, si es titular del plan y no es la de arriba. */
  suVersion?: { ofertaNumero: number; publicationId: string; price: number; includedFeatureCodes: string[]; usuarios: number | null }
  /** Planes libres: el plan ya no se vende y sólo sale porque este negocio es su titular. */
  fueraDeVenta?: true
  /** Con `fueraDeVenta`: no está retirado sino oculto; se sigue vendiendo con su liga, que es como entró su titular. */
  oculto?: true
  /** Planes libres, sólo en `planesDeLaOferta`: el tope público de usuarios del plan (`null` = sin tope; los planes por tier no lo traen). */
  usuarios?: number | null
}
export type FeatureGridEntry = {
  id: string
  featureCode: string | null
  names: { es: string; en: string; fr: string }
  description: string
  category: 'sell' | 'customers' | 'inventory' | 'money' | 'team' | 'ai' | 'custom'
  minimumTier: 'FREE' | 'PRO' | 'PREMIUM' | 'ENTERPRISE' | null
  offering: 'INCLUDED' | 'CONFIGURABLE' | 'CONTACT'
  access: {
    source: FeatureAccessSource
    contractId: string | null
    paidThrough: string | null
    cancelAt: string | null
    /** Con `PLAN`: su plan ya terminó y sólo la conserva por sus 3 días, así que ya la puede comprar suelta. */
    soloPorLaGracia?: true
  }
  offer: FeatureGridOffer | null
  /** The function's LIST offer, only when it is not `offer` itself (spec §5). */
  listOffer?: FeatureGridOffer | null
}
export type FeatureGrid = {
  catalogVersion: string
  purchasesEnabled: boolean
  plans: { PRO: FeatureGridOffer | null; PREMIUM: FeatureGridOffer | null }
  /** The plans' LIST offers (may equal `plans`). */
  planListOffers?: { PRO: FeatureGridOffer | null; PREMIUM: FeatureGridOffer | null }
  /** Planes libres (servidor prendido con una v2): la oferta de cada plan por su id; llaves `<id>` (al mes) y `<id>:YEARLY`. */
  planesDeLaOferta?: Record<string, FeatureGridOffer>
  /** Planes libres: `false` si alguna versión de este negocio no se pudo leer (sus precios no son de fiar: «Tu plan» no se pinta). */
  versionesCompletas?: false
  entries: FeatureGridEntry[]
}
export type HybridReplacementOptions = {
  standaloneFeatureCodes: string[]
  items: { subscriptionId: string; featureCodes: string[]; replaceable: boolean }[]
  total: number
}
export type HybridQuoteBody = {
  lines: HybridLineInput[]
  replaceSubscriptionIds: string[]
  dropFeatureCodes: string[]
  /** "Who stays" if this purchase leaves the venue on Gratis (spec §4.1). */
  keepStaffVenueIds?: string[]
}
// This client supports v1 only; unknown terms must show the existing retry/error state.
const amount = z
  .number()
  .finite()
  .min(10)
  .max(100000)
  .refine(value => Number(value.toFixed(2)) === value)
const codes = z
  .array(z.string().regex(/^[A-Z][A-Z0-9_]{0,63}$/))
  .max(100)
  .refine(values => new Set(values).size === values.length)
const terms = z
  .object({
    currency: z.literal('MXN'),
    interval: z.enum(['MONTHLY', 'YEARLY']),
    price: amount,
    taxIncluded: z.literal(true),
    promotionCycles: z.number().int().min(1).max(24).nullable(),
    renewal: z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('SAME_PRICE') }),
      z.object({ kind: z.literal('END') }),
      z.object({ kind: z.literal('REPRICE'), price: amount }),
    ]),
  })
  .refine(value => value.promotionCycles !== null || value.renewal.kind === 'SAME_PRICE')
  // Como el SERVIDOR (`hybridOffer.schema.ts`): por año se vende siempre al mismo precio, sin ciclos de promoción (Codex D1 código r1 #6).
  .refine(value => value.interval !== 'YEARLY' || (value.promotionCycles === null && value.renewal.kind === 'SAME_PRICE'))
const definition = z
  .discriminatedUnion('kind', [
    z.object({
      schemaVersion: z.literal(1),
      kind: z.literal('PLAN'),
      planTier: z.enum(['PRO', 'PREMIUM']).optional(),
      // Planes libres: el plan por su id, con su tope (como `hybridOffer.schema.ts` del SERVIDOR).
      planId: z
        .string()
        .regex(/^[A-Z][A-Z0-9_]{1,23}$/)
        .optional(),
      usuarios: z.number().int().min(1).nullable().optional(),
      terms,
    }),
    z.object({
      schemaVersion: z.literal(1),
      kind: z.literal('FEATURES'),
      featureCodes: codes.refine(values => values.length > 0),
      // Kept (zod drops unknown keys): «Ver ofertas» hides a Básico the editor's version took off sale by this marker (B2).
      basicPlan: z.literal(true).optional(),
      terms,
    }),
    z.object({
      schemaVersion: z.literal(1),
      kind: z.literal('CHOICE_BUNDLE'),
      eligibleFeatureCodes: codes,
      choiceCount: z.number().int().positive(),
      terms,
    }),
  ])
  .refine(value => value.kind !== 'CHOICE_BUNDLE' || value.choiceCount <= value.eligibleFeatureCodes.length)
  // Un plan se nombra por su tier o por su id, uno de los dos, como el SERVIDOR: con los dos, se leería como el clásico.
  .refine(value => value.kind !== 'PLAN' || (value.planTier === undefined) !== (value.planId === undefined))
  // Por año sólo se vende un plan por su id: los paquetes, las elecciones y el plan por su tier se cobran por mes (Codex D1 código r1 #6).
  .refine(value => value.terms.interval === 'MONTHLY' || (value.kind === 'PLAN' && value.planId !== undefined))
const hybridOfferSchema = z.object({
  id: z.string().min(1).max(100),
  name: z.string().trim().min(1).max(120),
  slug: z.string().regex(/^[a-z0-9][a-z0-9-]{0,99}$/),
  definition,
  includedFeatureCodes: codes,
  purchaseAvailable: z.boolean(),
  placesRemaining: z.number().int().nonnegative().nullable(),
  endsAt: z.string().datetime().nullable(),
})
// Required fields are runtime-validated; this project's non-strict TS mode makes Zod infer optional keys.
export const parseHybridOffer = (value: unknown): HybridOffer => hybridOfferSchema.parse(value) as HybridOffer
const money = z.string().regex(/^\d{1,12}\.\d{2}$/)
const identifier = z.string().min(1).max(100)
const kind = z.enum(['PLAN', 'FEATURES', 'CHOICE_BUNDLE'])
const hybridPurchaseSchema = z.object({
  id: identifier,
  status: z.enum([
    'QUOTED',
    'ACCEPTED',
    'PROVISIONING',
    'PAYMENT_PENDING',
    'PAID',
    'DELIVERING',
    'REQUIRES_REVIEW',
    'COMPLETED',
    'CANCELLED',
    'EXPIRED',
  ]),
  quoteHash: z.string().min(1),
  quoteExpiresAt: z.string().datetime(),
  paymentExpiresAt: z.string().datetime().nullable(),
  lastIssue: z.string().nullable(),
  paymentCard: z.object({ last4: z.string().max(4).nullable(), brand: z.string().max(40).nullable() }).optional(),
  quote: z.object({
    schemaVersion: z.literal(1),
    lines: z
      .array(
        z
          .object({ publicationId: identifier, name: z.string().min(1), kind, planId: identifier.optional(), featureCodes: codes, terms })
          // Codex D1 código r2 #5: como el contrato (y `hybridQuote.ts` del SERVIDOR), por año sólo un plan por su id.
          .refine(line => line.terms.interval === 'MONTHLY' || (line.kind === 'PLAN' && line.planId !== undefined)),
      )
      .min(1)
      .max(8),
    total: money,
    credit: money,
    dueNow: money,
    creditBalanceAfter: money,
    existingBalance: z.string().regex(/^-?\d{1,12}\.\d{2}$/),
    replaces: z.array(identifier).max(100),
    droppedFeatureCodes: codes,
    featureCodes: codes,
    repriced: z
      .array(z.object({ featureCode: z.string().regex(/^[A-Z][A-Z0-9_]{0,63}$/), from: money, to: money }))
      .max(100)
      .optional(),
    seSumaAlSiguiente: money.optional(),
    paymentMethodId: z.string().min(1).max(255).optional(),
  }),
})
export const parseHybridPurchase = (value: unknown): HybridPurchase => hybridPurchaseSchema.parse(value) as HybridPurchase
const hybridContractSchema = z
  .object({
    paymentIssue: z.string().max(100).nullable().optional().default(null),
    id: identifier,
    purchaseId: identifier,
    name: z.string().min(1),
    kind,
    definition,
    featureCodes: codes,
    startsAt: z.string().datetime().nullable(),
    paidThrough: z.string().datetime().nullable(),
    cancelAt: z.string().datetime().nullable(),
    endedAt: z.string().datetime().nullable(),
    pendingFeatureCodes: codes.nullable().transform(value => value ?? []),
    pendingEffectiveAt: z.string().datetime().nullable(),
    revision: z.number().int().positive(),
    unpaidRenewal: z
      .object({
        cancelsWith: z.array(z.object({ id: identifier, name: z.string().min(1) })).max(8),
        accessUntil: z.string().datetime().nullable().optional(),
      })
      .nullable()
      .optional()
      .default(null),
  })
  .refine(value => value.kind === value.definition.kind)
export const parseHybridContract = (value: unknown): HybridContract => hybridContractSchema.parse(value) as HybridContract
const gridOffer = z.object({
  publicationId: identifier,
  campaignId: identifier,
  name: z.string().min(1),
  kind: z.enum(['PLAN', 'FEATURES']),
  planTier: z.enum(['PRO', 'PREMIUM']).nullable(),
  price: amount,
  renewal: z.enum(['SAME_PRICE', 'REPRICE', 'END']),
  renewalPrice: amount.nullable(),
  promotionCycles: z.number().int().min(1).max(24).nullable(),
  includedFeatureCodes: codes,
  listPrice: amount.nullable().optional(),
  suVersion: z
    .object({
      ofertaNumero: z.number().int().positive(),
      publicationId: identifier,
      price: amount,
      includedFeatureCodes: codes,
      usuarios: z.number().int().min(1).nullable(),
    })
    .optional(),
  fueraDeVenta: z.literal(true).optional(),
  oculto: z.literal(true).optional(),
  usuarios: z.number().int().min(1).nullable().optional(),
})
const featureGridSchema = z.object({
  catalogVersion: z.string().min(1),
  purchasesEnabled: z.boolean(),
  plans: z.object({ PRO: gridOffer.nullable(), PREMIUM: gridOffer.nullable() }),
  planListOffers: z.object({ PRO: gridOffer.nullable(), PREMIUM: gridOffer.nullable() }).optional(),
  planesDeLaOferta: z.record(z.string(), gridOffer).optional(),
  versionesCompletas: z.literal(false).optional(),
  entries: z
    .array(
      z.object({
        id: z.string().min(1).max(100),
        featureCode: z
          .string()
          .regex(/^[A-Z][A-Z0-9_]{0,63}$/)
          .nullable(),
        names: z.object({ es: z.string(), en: z.string(), fr: z.string() }),
        description: z.string(),
        category: z.enum(['sell', 'customers', 'inventory', 'money', 'team', 'ai', 'custom']),
        minimumTier: z.enum(['FREE', 'PRO', 'PREMIUM', 'ENTERPRISE']).nullable(),
        offering: z.enum(['INCLUDED', 'CONFIGURABLE', 'CONTACT']),
        access: z.object({
          source: z.enum(['GRANDFATHERED', 'FREE', 'PLAN', 'CONTRACT', 'STANDALONE', 'NONE']),
          contractId: identifier.nullable(),
          paidThrough: z.string().datetime().nullable(),
          cancelAt: z.string().datetime().nullable(),
          soloPorLaGracia: z.literal(true).optional(),
        }),
        offer: gridOffer.nullable(),
        listOffer: gridOffer.nullable().optional(),
      }),
    )
    .max(100),
})
export const parseFeatureGrid = (value: unknown): FeatureGrid => featureGridSchema.parse(value) as FeatureGrid
const base = (venueId: string) => `/api/v1/dashboard/venues/${encodeURIComponent(venueId)}/hybrid-billing`
const data = <T>(response: { data: { data: T } }) => response.data.data
/** El Plan Básico a la venta (`null` = no hay uno publicado: no hay tarjeta). Precios en pesos, como texto. */
export type PublicBasicPlan = {
  slug: string
  name: string
  priceWithTax: string
  priceWithoutTax: string
  featureCodes: string[]
  seatCap: number | null
  trialDays: number
  publicationId: string
}
export const getPublicBasicPlan = (signal?: AbortSignal) =>
  publicApi.get<{ data: PublicBasicPlan | null }>('/api/v1/public/basic-plan', { signal }).then(data)
export const hybridBilling = {
  offers: (params: { page: number; pageSize: number; q?: string }, signal?: AbortSignal) => {
    const pedir = (extra: { includeBasic?: 'true' }) =>
      publicApi.get<{ data: HybridPage<HybridOffer> }>('/api/v1/public/hybrid-offers', { params: { ...params, ...extra }, signal })
    // includeBasic: the Plan Básico on sale comes pinned first (servers since Task 5). An older server validates the list
    // strictly and answers 400 to the unknown filter: ask again without it, so this dashboard can ship before that server.
    return pedir({ includeBasic: 'true' })
      .catch((error: { response?: { status?: number } }) => (error?.response?.status === 400 ? pedir({}) : Promise.reject(error)))
      .then(data)
      .then(page => ({ ...page, items: page.items.map(parseHybridOffer) }))
  },
  offer: (slug: string, signal?: AbortSignal) =>
    publicApi
      .get<{ data: HybridOffer }>(`/api/v1/public/hybrid-offers/${encodeURIComponent(slug)}`, { signal })
      .then(data)
      .then(parseHybridOffer),
  quote: (venueId: string, body: HybridQuoteBody) =>
    api
      .post<{ data: HybridPurchase }>(`${base(venueId)}/quotes`, body)
      .then(data)
      .then(parseHybridPurchase),
  current: (venueId: string, opts?: { signal?: AbortSignal; deFondo?: boolean }) =>
    api
      .get<{ data: HybridPurchase | null }>(`${base(venueId)}/purchases/current`, opts)
      .then(data)
      .then(value => (value === null ? null : parseHybridPurchase(value))),
  purchase: (venueId: string, id: string) =>
    api
      .get<{ data: HybridPurchase }>(`${base(venueId)}/purchases/${encodeURIComponent(id)}`)
      .then(data)
      .then(parseHybridPurchase),
  accept: (venueId: string, id: string, body: { quoteHash: string; clientKey: string }) =>
    api.post<{ data: HybridPayment }>(`${base(venueId)}/purchases/${encodeURIComponent(id)}/accept`, body).then(data),
  resume: (venueId: string, id: string) =>
    api.post<{ data: HybridPayment }>(`${base(venueId)}/purchases/${encodeURIComponent(id)}/resume`).then(data),
  cancel: (venueId: string, id: string) =>
    api.post<{ data: HybridPayment }>(`${base(venueId)}/purchases/${encodeURIComponent(id)}/cancel`).then(data),
  replacements: (venueId: string) => api.get<{ data: HybridReplacementOptions }>(`${base(venueId)}/replacement-options`).then(data),
  contracts: (venueId: string, page: number) =>
    api
      .get<{ data: HybridPage<HybridContract> }>(`${base(venueId)}/contracts`, { params: { page, pageSize: 10 } })
      .then(data)
      .then(page => ({ ...page, items: page.items.map(parseHybridContract) })),
  selection: (venueId: string, id: string, expectedRevision: number, featureCodes: string[] | null) =>
    api.post(`${base(venueId)}/contracts/${encodeURIComponent(id)}/selection`, { expectedRevision, featureCodes }),
  /** `alsoCancelContractIds`: las de `unpaidRenewal.cancelsWith`, que ella vio con su nombre antes de confirmar. */
  cancelContract: (
    venueId: string,
    id: string,
    expectedRevision: number,
    input: CancellationInput & { alsoCancelContractIds?: string[] } = {},
  ): Promise<{ cancelAt?: string }> =>
    api
      .post(`${base(venueId)}/contracts/${encodeURIComponent(id)}/cancel`, { expectedRevision, ...input }, { repetible: true })
      .then(data<{ cancelAt?: string }>),
  featureGrid: (venueId: string) =>
    api
      .get<{ data: FeatureGrid }>(`${base(venueId)}/feature-grid`)
      .then(data)
      .then(parseFeatureGrid),
}
