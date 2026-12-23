import { describe, expect, it } from 'vitest'
import es from '@/locales/es/billing.json'
import en from '@/locales/en/billing.json'
import { getTierForFeature, PLAN_TIERS } from '@/config/plan-catalog'
import { FUNCIONES_SIN_LANZAR, PLAN_COMPARISON } from '@/config/plan-comparison'

describe('DEVICE_MENUS en el catálogo de planes (espejo del server: Pro)', () => {
  it('el tier más bajo que lo incluye es PRO', () => {
    expect(getTierForFeature('DEVICE_MENUS')).toBe('PRO')
  })
  it('Gratis no lo incluye; aparece una sola vez', () => {
    const free = PLAN_TIERS.find(t => t.id === 'FREE')!
    expect(free.includes).not.toContain('DEVICE_MENUS')
    expect(PLAN_TIERS.flatMap(t => t.includes).filter(c => c === 'DEVICE_MENUS')).toHaveLength(1)
  })
  // Ruling 16, Parte E paso 4: ya salieron las apps que aplican el filtro (ANDROID y WINDOWS 2.25.26, iOS 1.15.12), así que la
  // tabla lo anuncia en «Vender», una sola vez.
  it('🔴 ya no está en FUNCIONES_SIN_LANZAR y tiene su fila en «sell»', () => {
    expect(FUNCIONES_SIN_LANZAR).not.toContain('DEVICE_MENUS')
    const sell = PLAN_COMPARISON.find(c => c.key === 'sell')!
    expect(sell.rows).toContainEqual({ key: 'deviceMenus', codes: ['DEVICE_MENUS'] })
    expect(PLAN_COMPARISON.flatMap(c => c.rows.flatMap(r => r.codes ?? [])).filter(c => c === 'DEVICE_MENUS')).toHaveLength(1)
  })
  it('sus textos están escritos en es y en', () => {
    expect(es.hybrid.featureNames.DEVICE_MENUS).toBe('Menú de cada aparato')
    expect(en.hybrid.featureNames.DEVICE_MENUS).toBe('Menu per device')
    expect(es.plan.compare.rows.deviceMenus).toBeTruthy()
    expect(en.plan.compare.rows.deviceMenus).toBeTruthy()
  })
})
