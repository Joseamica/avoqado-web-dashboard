// src/config/__tests__/plan-catalog.test.ts
import { describe, it, expect } from 'vitest'
import { PLAN_TIERS, getTierForFeature, TIER_ORDER } from '../plan-catalog'
import { PLAN_COMPARISON, TIERS_COMPARADOS, beneficiosDelPlan, valorDeCelda } from '../plan-comparison'
import billingEn from '@/locales/en/billing.json'
import billingEs from '@/locales/es/billing.json'
import billingFr from '@/locales/fr/billing.json'

describe('plan-catalog', () => {
  it('defines exactly the four tiers in ascending order', () => {
    expect(PLAN_TIERS.map(t => t.id)).toEqual(['FREE', 'PRO', 'PREMIUM', 'ENTERPRISE'])
    expect(TIER_ORDER).toEqual(['FREE', 'PRO', 'PREMIUM', 'ENTERPRISE'])
  })

  it('maps a feature to the lowest tier that includes it', () => {
    // CFDI is a Premium differentiator
    expect(getTierForFeature('CFDI')).toBe('PREMIUM')
    // Delivery channels are Premium
    expect(getTierForFeature('DELIVERY_CHANNELS')).toBe('PREMIUM')
    // Reports/AI are Pro
    expect(getTierForFeature('ADVANCED_REPORTS')).toBe('PRO')
    // Per-shift cash reconciliation is a Pro capability.
    expect(getTierForFeature('CASH_RECONCILIATION')).toBe('PRO')
    // Chatbot ships in Free (Beta)
    expect(getTierForFeature('CHATBOT')).toBe('FREE')
  })

  it('returns null for an unknown feature code', () => {
    expect(getTierForFeature('NOPE_XYZ')).toBeNull()
  })

  describe('con las listas del servidor (planes editables, fase 2)', () => {
    const editables = new Set(['RESERVATIONS', 'DEVICE_MENUS', 'CFDI'])
    const listas = { FREE: ['RESERVATIONS'], PRO: ['RESERVATIONS', 'CFDI'], PREMIUM: ['CFDI'] }

    it('el primer plan cuya lista la trae', () => {
      expect(getTierForFeature('RESERVATIONS', { listas, editables })).toBe('FREE')
      expect(getTierForFeature('CFDI', { listas, editables })).toBe('PRO')
    })

    it('sin listas sigue el mapa de hoy', () => {
      expect(getTierForFeature('RESERVATIONS')).toBe('PRO')
    })

    it('lo no editable se decide como hoy en los dos casos', () => {
      expect(getTierForFeature('WHITE_LABEL_DASHBOARD')).toBe('ENTERPRISE')
      expect(getTierForFeature('WHITE_LABEL_DASHBOARD', { listas, editables })).toBe('ENTERPRISE')
      expect(getTierForFeature('CHATBOT', { listas, editables })).toBe('FREE')
    })

    it('editable que ningún plan trae: null («ya no está en ningún plan»), no Pro', () => {
      expect(getTierForFeature('DEVICE_MENUS', { listas, editables })).toBeNull()
    })

    it('un código que ni es editable ni está en el mapa: null', () => {
      expect(getTierForFeature('NOPE_XYZ', { listas, editables })).toBeNull()
    })
  })

  it('KITCHEN_DISPLAY es Pro (espejo del servidor, decisión D-A del 27-sep)', () => {
    expect(getTierForFeature('KITCHEN_DISPLAY')).toBe('PRO')
  })

  // H5: sin su nombre, «Tus contratos» y «Dejarás: …» enseñan el código (CUSTOMER_DISPLAY_PROMOS).
  it.each([
    ['es', billingEs],
    ['en', billingEn],
  ])('🔴 toda función de un plan tiene su nombre en %s', (_, textos) => {
    const nombres: Record<string, string | undefined> = textos.hybrid.featureNames
    expect(PLAN_TIERS.flatMap(t => t.includes).filter(code => !nombres[code]?.trim())).toEqual([])
  })

  it('Premium is self-serve and priced at $1,699', () => {
    const premium = PLAN_TIERS.find(t => t.id === 'PREMIUM')!
    expect(premium.checkout).toBe('self_serve')
    expect(premium.priceMonthly).toBe(1699)
  })

  // Uber Eats y DiDi se siguen anunciando aunque todavía no se conecten: se construyen después, no se quitan (founder, 30-dic-2026): hz:957077e6:D1.
  it('Premium card lists the delivery bullet (Uber Eats/Rappi/DiDi teaser)', () => {
    const premium = PLAN_TIERS.find(t => t.id === 'PREMIUM')!
    expect(premium.featureKeys).toContain('delivery')
  })

  it('plan.features.delivery i18n copy exists in en/es/fr billing locales', () => {
    expect(billingEn.plan.features.delivery).toBe('Delivery (Uber Eats, Rappi, DiDi)')
    expect(billingEs.plan.features.delivery).toBe('Delivery (Uber Eats, Rappi, DiDi)')
    expect((billingFr as { plan?: { features?: { delivery?: string } } }).plan?.features?.delivery).toBe(
      'Livraison (Uber Eats, Rappi, DiDi)',
    )
  })

  // hz:957077e6:D1: Mesas empieza en un plan de pago y el chatbot del panel ya no se usa; Gratis no los anuncia.
  it('🔴 Gratis no promete mesas ni chatbot', () => {
    const gratis = PLAN_TIERS.find(t => t.id === 'FREE')!
    for (const { plan } of [billingEs, billingEn]) {
      const textos = gratis.featureKeys.map(k => (plan.features as Record<string, string>)[k])
      expect(textos.filter(t => !t || /mesa|table|chatbot/i.test(t))).toEqual([])
    }
  })

  // Ver juntas todas las sucursales es de todos los planes: Premium ya no lo vende.
  describe.each([
    ['es', billingEs, 'Todas tus sucursales juntas'],
    ['en', billingEn, 'All your locations together'],
  ])('ver juntas las sucursales, en %s', (_, { plan }, texto) => {
    it('🔴 ningún texto de Premium lo promete', () => {
      const premium = PLAN_TIERS.find(t => t.id === 'PREMIUM')!
      const textos = [plan.tiers.premium.pitch, ...premium.featureKeys.map(k => (plan.features as Record<string, string>)[k])]
      expect(textos.filter(t => !t || /multi-?\s?(sucursal|location|venue)|consolidad|consolidated/i.test(t))).toEqual([])
    })

    it('🔴 Gratis lo dice, y sale en «Ver todos» de cada plan', () => {
      expect(PLAN_TIERS.find(t => t.id === 'FREE')!.featureKeys).toContain('multiVenueView')
      expect((plan.features as Record<string, string>).multiVenueView).toBe(texto)
      expect((plan.compare.rows as Record<string, string>).multiVenueView).toBe(texto)
      for (const { id } of PLAN_TIERS)
        expect(beneficiosDelPlan(id).flatMap(c => c.beneficios.map(b => b.fila.key))).toContain('multiVenueView')
    })
  })

  // Lo que se agrega a esa vista desde Pro. El SERVIDOR lo abre con ADVANCED_REPORTS.
  it.each([
    ['es', billingEs, 'Avisos de caja, cancelaciones y agotados', 'Vista para el gerente de varias sucursales'],
    ['en', billingEn, 'Alerts for cash, cancellations and out-of-stock items', 'One view for managers of several locations'],
  ])('los avisos y la vista del gerente, desde Pro, en %s', (_, { plan }, avisos, vista) => {
    expect(plan.compare.rows).toMatchObject({ reviewAlerts: avisos, managerView: vista })
    const dinero = PLAN_COMPARISON.find(c => c.key === 'money')!.rows
    expect(dinero.map(f => f.key).slice(1, 4)).toEqual(['multiVenueView', 'reviewAlerts', 'managerView'])
    for (const fila of dinero.slice(2, 4)) expect(TIERS_COMPARADOS.map(t => valorDeCelda(fila, t))).toEqual([false, true, true])
  })
})
