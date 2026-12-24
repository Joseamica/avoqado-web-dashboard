import { describe, expect, it } from 'vitest'
import { parseHybridContract, parseHybridOffer, parseHybridPurchase } from '@/services/hybridBilling.service'

const terms = {
  currency: 'MXN',
  interval: 'MONTHLY',
  price: 578.84,
  taxIncluded: true,
  promotionCycles: null,
  renewal: { kind: 'SAME_PRICE' },
}
const offer = {
  id: 'pub',
  name: 'Plan Básico',
  slug: 'plan-basico',
  definition: { schemaVersion: 1, kind: 'FEATURES', basicPlan: true, seatCap: 3, featureCodes: ['CFDI'], terms },
  includedFeatureCodes: ['CFDI'],
  purchaseAvailable: true,
  placesRemaining: null,
  endsAt: null,
}
describe('hybrid billing parsers', () => {
  it('accept the Plan Básico: a list offer with no seat cap and no end date', () => {
    expect(parseHybridOffer(offer)).toMatchObject({ slug: 'plan-basico', placesRemaining: null, endsAt: null })
  })
  it('keep the Plan Básico marker (definition.basicPlan): «Ver ofertas» recognises the Básico by it, not by its slug or name', () => {
    expect(parseHybridOffer(offer).definition).toMatchObject({ kind: 'FEATURES', basicPlan: true })
    const { basicPlan: _quitado, ...sinMarca } = offer.definition
    expect(parseHybridOffer({ ...offer, definition: sinMarca }).definition).not.toHaveProperty('basicPlan')
  })
  it('still validate a promotion’s places and end date', () => {
    expect(() => parseHybridOffer({ ...offer, placesRemaining: -1 })).toThrow()
    expect(() => parseHybridOffer({ ...offer, endsAt: 'mañana' })).toThrow()
    expect(parseHybridOffer({ ...offer, placesRemaining: 4, endsAt: '2030-01-01T00:00:00.000Z' })).toMatchObject({ placesRemaining: 4 })
  })
  it('keep the frozen card and its ending from the quote response', () => {
    const purchase = parseHybridPurchase({
      id: 'q',
      status: 'QUOTED',
      quoteHash: 'h',
      quoteExpiresAt: '2030-01-01T00:00:00.000Z',
      paymentExpiresAt: null,
      lastIssue: null,
      paymentCard: { last4: '4242', brand: 'visa' },
      quote: {
        schemaVersion: 1,
        lines: [{ publicationId: 'pub', name: 'Plan Básico', kind: 'FEATURES', featureCodes: ['CFDI'], terms }],
        total: '578.84',
        credit: '0.00',
        dueNow: '578.84',
        creditBalanceAfter: '0.00',
        existingBalance: '0.00',
        replaces: [],
        droppedFeatureCodes: [],
        featureCodes: ['CFDI'],
        paymentMethodId: 'pm_saved',
        seSumaAlSiguiente: '3.20',
      },
    })
    expect(purchase.quote.seSumaAlSiguiente).toBe('3.20')
    expect(purchase.paymentCard).toEqual({ last4: '4242', brand: 'visa' })
    expect(purchase.quote.paymentMethodId).toBe('pm_saved')
  })
})

// Planes libres (B2-D1): lo que el SERVIDOR ya arma para un plan nuevo (`hybridOffer.schema.ts`, `ofertaConPlanesLibres`). Con el
// interruptor prendido, un contrato o una compra así no deben tumbar «Mis contratos» ni «Ver ofertas».
const anual = { ...terms, interval: 'YEARLY', price: 4990 }
const contrato = (definition: Record<string, unknown>) => ({
  id: 'hc_1',
  purchaseId: 'hp_1',
  name: 'Básico',
  kind: 'PLAN',
  definition,
  featureCodes: ['CFDI'],
  startsAt: '2027-01-01T06:00:00.000Z',
  paidThrough: '2028-01-01T06:00:00.000Z',
  cancelAt: null,
  endedAt: null,
  pendingFeatureCodes: null,
  pendingEffectiveAt: null,
  revision: 1,
})
const compra = (line: Record<string, unknown>) => ({
  id: 'q',
  status: 'QUOTED',
  quoteHash: 'h',
  quoteExpiresAt: '2030-01-01T00:00:00.000Z',
  paymentExpiresAt: null,
  lastIssue: null,
  quote: {
    schemaVersion: 1,
    lines: [line],
    total: '4990.00',
    credit: '0.00',
    dueNow: '4990.00',
    creditBalanceAfter: '0.00',
    existingBalance: '0.00',
    replaces: [],
    droppedFeatureCodes: [],
    featureCodes: ['CFDI'],
  },
})
describe('hz:126035cb:D19: la renovación sin cobrar', () => {
  const deHoy = contrato({ schemaVersion: 1, kind: 'PLAN', planTier: 'PRO', terms })
  it('se lee con quiénes se cancela; un SERVIDOR anterior no la manda', () => {
    const cancelsWith = [{ id: 'hc_2', name: 'Lealtad' }]
    expect(parseHybridContract({ ...deHoy, unpaidRenewal: { cancelsWith } }).unpaidRenewal).toEqual({ cancelsWith })
    const kept = { cancelsWith, accessUntil: '2026-12-27T18:00:00.000Z' }
    expect(parseHybridContract({ ...deHoy, unpaidRenewal: kept }).unpaidRenewal).toEqual(kept)
    expect(parseHybridContract({ ...deHoy, unpaidRenewal: null }).unpaidRenewal).toBeNull()
    expect(parseHybridContract(deHoy).unpaidRenewal).toBeNull()
  })
})

describe('planes libres: contratos y compras de un plan por su id', () => {
  it('acepta un contrato de un plan por su id, con su tope de usuarios y pagado por año', () => {
    const leido = parseHybridContract(contrato({ schemaVersion: 1, kind: 'PLAN', planId: 'BASICO_2', usuarios: 3, terms: anual }))
    expect(leido.definition).toMatchObject({ kind: 'PLAN', planId: 'BASICO_2', usuarios: 3, terms: { interval: 'YEARLY', price: 4990 } })
  })
  it('un plan sin tope de usuarios (`usuarios: null`) también se lee', () => {
    const leido = parseHybridContract(contrato({ schemaVersion: 1, kind: 'PLAN', planId: 'PRO', usuarios: null, terms }))
    expect(leido.definition).toMatchObject({ planId: 'PRO', usuarios: null })
  })
  it('como el SERVIDOR, un plan se nombra por su tier o por su id, uno de los dos', () => {
    expect(() => parseHybridContract(contrato({ schemaVersion: 1, kind: 'PLAN', planTier: 'PRO', planId: 'PRO', terms }))).toThrow()
    expect(() => parseHybridContract(contrato({ schemaVersion: 1, kind: 'PLAN', terms }))).toThrow()
  })
  it('regresión: el contrato clásico por su tier se lee igual que hoy', () => {
    const clasico = contrato({ schemaVersion: 1, kind: 'PLAN', planTier: 'PRO', terms })
    expect(parseHybridContract(clasico).definition).toEqual({ schemaVersion: 1, kind: 'PLAN', planTier: 'PRO', terms })
  })
  it('acepta una compra de un plan por año', () => {
    const leida = parseHybridPurchase(
      compra({ publicationId: 'pub_y', name: 'Básico', kind: 'PLAN', planId: 'BASICO_2', featureCodes: ['CFDI'], terms: anual }),
    )
    expect(leida.quote.lines[0].terms.interval).toBe('YEARLY')
  })
  it('🔴 Codex D1 código r2 #5: la cotización por año, como el contrato, sólo de un plan por su id', () => {
    const renglon = { publicationId: 'pub_y', name: 'X', featureCodes: ['CFDI'], terms: anual }
    expect(() => parseHybridPurchase(compra({ ...renglon, kind: 'FEATURES' }))).toThrow()
    expect(() => parseHybridPurchase(compra({ ...renglon, kind: 'PLAN' }))).toThrow()
    // Por mes, las funciones sueltas y el plan clásico siguen leyéndose.
    expect(parseHybridPurchase(compra({ ...renglon, kind: 'FEATURES', terms })).quote.lines[0].kind).toBe('FEATURES')
  })
  it('🔴 Codex D1 código r1 #6: como el SERVIDOR, por año sólo un plan por su id y siempre al mismo precio', () => {
    const funciones = { schemaVersion: 1, kind: 'FEATURES', featureCodes: ['CFDI'] }
    expect(() => parseHybridContract({ ...contrato({ ...funciones, terms: anual }), kind: 'FEATURES' })).toThrow()
    expect(() => parseHybridContract(contrato({ schemaVersion: 1, kind: 'PLAN', planTier: 'PRO', terms: anual }))).toThrow()
    const conPromo = { ...anual, promotionCycles: 2, renewal: { kind: 'REPRICE', price: 5990 } }
    expect(() =>
      parseHybridContract(contrato({ schemaVersion: 1, kind: 'PLAN', planId: 'BASICO_2', usuarios: 3, terms: conPromo })),
    ).toThrow()
    // Por mes, la promoción de siempre sigue leyéndose.
    const mensual = { ...terms, promotionCycles: 2, renewal: { kind: 'REPRICE', price: 599 } }
    expect(parseHybridContract({ ...contrato({ ...funciones, terms: mensual }), kind: 'FEATURES' }).definition).toMatchObject({
      kind: 'FEATURES',
    })
  })
  it('un intervalo que nadie conoce sigue sin leerse', () => {
    expect(() =>
      parseHybridPurchase(
        compra({ publicationId: 'p', name: 'X', kind: 'PLAN', featureCodes: [], terms: { ...terms, interval: 'WEEKLY' } }),
      ),
    ).toThrow()
  })
})
