import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderHook } from '@testing-library/react'
import {
  OFERTA_CARGANDO,
  OFERTA_CON_LISTAS,
  OFERTA_SIN_DATO,
  OFERTA_V1,
  OFERTA_V1_CON_LISTAS,
  OFERTA_V2_PLUS,
  ofertaActual,
} from '@/hooks/__tests__/planOfferFixtures'

const NOMBRES: Record<string, string> = {
  'plan.tiers.free.name': 'Gratis',
  'plan.tiers.pro.name': 'Pro',
  'plan.tiers.premium.name': 'Premium',
}
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => NOMBRES[k] ?? k, i18n: { language: 'es-MX' } }) }))
vi.mock('@/hooks/usePlanOffer', async () => {
  const f = await import('@/hooks/__tests__/planOfferFixtures')
  return f.moduloDelHookConOferta(() => f.ofertaActual.valor)
})

// Planes libres: el plan que abre la función según /plan-tier (por defecto, sin v2: se decide como hoy).
const venue = vi.hoisted(() => ({ tier: {} as Record<string, unknown> }))
vi.mock('@/hooks/use-tier-feature-access', () => ({ useVenueTier: () => venue.tier }))

import { usePlanQueTrae } from '../usePlanQueTrae'

const leer = (code: string) => renderHook(() => usePlanQueTrae()(code)).result.current

describe('usePlanQueTrae · el plan que trae una función, para los textos', () => {
  afterEach(() => {
    ofertaActual.valor = OFERTA_V1
  })

  it('con la v1 de producción (listas incluidas) los textos dicen lo de siempre: Pro y Premium con sus mayúsculas', () => {
    ofertaActual.valor = OFERTA_V1_CON_LISTAS
    expect(leer('PRODUCT_VARIANTS')).toEqual({ plan: 'Pro', planes: 'Pro y Premium' })
    expect(leer('INVENTORY_TRACKING')).toEqual({ plan: 'Premium', planes: 'Premium' })
    expect(leer('CUSTOMER_DISPLAY_PROMOS')).toEqual({ plan: 'Pro', planes: 'Pro y Premium' })
    expect(leer('CFDI')).toEqual({ plan: 'Premium', planes: 'Premium' })
  })

  it('mientras carga, falla o el servidor no manda listas: el mapa fijo de hoy, nunca un hueco', () => {
    for (const o of [OFERTA_CARGANDO, OFERTA_SIN_DATO, OFERTA_V1]) {
      ofertaActual.valor = o
      expect(leer('PRODUCT_VARIANTS')).toEqual({ plan: 'Pro', planes: 'Pro y Premium' })
      expect(leer('TRANSACTION_EXPORT')).toEqual({ plan: 'Premium', planes: 'Premium' })
    }
  })

  it('con una versión del editor: el plan que dan las listas y su nombre', () => {
    ofertaActual.valor = OFERTA_CON_LISTAS // Promociones sube a Premium; Pro se llama «Plus»
    expect(leer('PROMOTIONS')).toEqual({ plan: 'Premium', planes: 'Premium' })
    expect(leer('PRODUCT_VARIANTS')).toEqual({ plan: 'Plus', planes: 'Plus y Premium' })
  })

  it('una función que ningún plan trae da null (nunca recomienda un plan)', () => {
    ofertaActual.valor = OFERTA_CON_LISTAS
    expect(leer('VARIABLE_WEIGHT_BARCODE')).toBeNull()
  })

  it('un plan renombrado sin listas (v2): el nombre del servidor', () => {
    ofertaActual.valor = OFERTA_V2_PLUS
    expect(leer('PRODUCT_VARIANTS')).toEqual({ plan: 'Plus', planes: 'Plus y Premium' })
  })
})

describe('usePlanQueTrae con planes libres', () => {
  const escalera = [
    { id: 'FREE', nombre: 'Gratis', rango: 0 },
    { id: 'BASICO_2', nombre: 'Básico', rango: 1 },
    { id: 'PRO', nombre: 'Pro', rango: 2 },
    { id: 'PREMIUM', nombre: 'Premium', rango: 3 },
  ]
  const mapa: Record<string, string> = { INVENTORY_TRACKING: 'BASICO_2', CFDI: 'PREMIUM', RESERVATIONS: 'NONE' }
  afterEach(() => {
    venue.tier = {}
    ofertaActual.valor = OFERTA_V1
  })

  it('el plan y los de arriba salen de la escalera del SERVIDOR', () => {
    venue.tier = { escalera, planDeLaFuncion: (c: string) => (mapa[c] === 'NONE' ? null : escalera.find(p => p.id === mapa[c])) }
    expect(leer('INVENTORY_TRACKING')).toEqual({ plan: 'Básico', planes: 'Básico, Pro y Premium' })
    expect(leer('CFDI')).toEqual({ plan: 'Premium', planes: 'Premium' })
    expect(leer('RESERVATIONS')).toBeNull()
  })

  it('🔴 Codex D1 código r1 #2: el plan del negocio (retirado, en la versión de su contrato) no se anuncia si no es el que la abre', () => {
    const conElSuyo = [
      ...escalera.slice(0, 2),
      { id: 'STARTER_3', nombre: 'Starter', rango: 2 },
      ...escalera.slice(2).map(p => ({ ...p, rango: p.rango + 1 })),
    ]
    const planDeLaFuncion = (c: string) => conElSuyo.find(p => p.id === mapa[c])
    venue.tier = { escalera: conElSuyo, planDeLaFuncion, planDelNegocio: 'STARTER_3' }
    expect(leer('INVENTORY_TRACKING')).toEqual({ plan: 'Básico', planes: 'Básico, Pro y Premium' })
    // Si el suyo es el que la abre (p. ej. su cobro está pendiente), sí se nombra.
    venue.tier = { escalera: conElSuyo, planDeLaFuncion, planDelNegocio: 'BASICO_2' }
    expect(leer('INVENTORY_TRACKING')).toEqual({ plan: 'Básico', planes: 'Básico, Starter, Pro y Premium' })
  })

  it('🔴 Codex D1 código r2 #3: para OTRA sucursal manda la oferta pública, no el plan que esta sucursal puede comprar', () => {
    // Esta sucursal compra «Starter» (su contrato viejo) y por eso su mapa lo nombra; la otra sólo puede comprar lo que está a la venta.
    venue.tier = { escalera, planDeLaFuncion: () => ({ id: 'STARTER_3', nombre: 'Starter', rango: 1 }), planDelNegocio: 'STARTER_3' }
    const precio = { netCents: 49900, grossCents: 57884 }
    const publico = (id: string, displayName: string, rango: number, features: string[]) => ({
      id,
      displayName,
      rango,
      features,
      usuarios: null,
      monthly: rango ? precio : null,
      annual: rango ? precio : null,
      requiresCard: true,
      trialDays: 30,
    })
    ofertaActual.valor = {
      ...OFERTA_CON_LISTAS,
      planes: [
        publico('FREE', 'Gratis', 0, []),
        publico('BASICO_2', 'Básico', 1, ['SERVICE_PAY']),
        publico('PRO', 'Pro', 2, ['SERVICE_PAY']),
        publico('PREMIUM', 'Premium', 3, ['SERVICE_PAY', 'CFDI']),
      ],
    } as never
    const deOtra = (code: string) => renderHook(() => usePlanQueTrae({ deOtraSucursal: true })(code)).result.current
    expect(leer('SERVICE_PAY')?.plan).toBe('Starter')
    expect(deOtra('SERVICE_PAY')).toEqual({ plan: 'Básico', planes: 'Básico, Pro y Premium' })
    expect(deOtra('CFDI')).toEqual({ plan: 'Premium', planes: 'Premium' })
    expect(deOtra('RESERVATIONS')).toBeNull()
  })

  it('🔴 Codex D1 código r3 #4: «y los de arriba» son sólo los que de verdad la traen (la oferta pública dice qué trae cada plan)', () => {
    // Su Starter retirado (por renovar, sin variantes) está en su escalera, y Premium ya no trae variantes en la v2.
    const conSuStarter = [
      ...escalera.slice(0, 2),
      { id: 'STARTER_3', nombre: 'Starter', rango: 2 },
      ...escalera.slice(2).map(p => ({ ...p, rango: p.rango + 1 })),
    ]
    venue.tier = { escalera: conSuStarter, planDeLaFuncion: () => conSuStarter[1], planDelNegocio: 'BASICO_2' }
    const precio = { netCents: 49900, grossCents: 57884 }
    const publico = (id: string, displayName: string, rango: number, features: string[]) => ({
      id,
      displayName,
      rango,
      features,
      usuarios: null,
      monthly: rango ? precio : null,
      annual: rango ? precio : null,
      requiresCard: true,
      trialDays: 30,
    })
    ofertaActual.valor = {
      ...OFERTA_CON_LISTAS,
      planes: [
        publico('FREE', 'Gratis', 0, []),
        publico('BASICO_2', 'Básico', 1, ['PRODUCT_VARIANTS']),
        publico('PRO', 'Pro', 3, ['PRODUCT_VARIANTS']),
        publico('PREMIUM', 'Premium', 4, ['CFDI']),
      ],
    } as never
    expect(leer('PRODUCT_VARIANTS')).toEqual({ plan: 'Básico', planes: 'Básico y Pro' })
  })

  it('🔴 Codex D1 código r4 #2 y #3: para otra sucursal, una función de Gratis dice Gratis; sin la oferta pública, nunca el plan de ESTA', () => {
    const precio = { netCents: 49900, grossCents: 57884 }
    const publico = (id: string, displayName: string, rango: number, features: string[]) => ({
      id,
      displayName,
      rango,
      features,
      usuarios: null,
      monthly: rango ? precio : null,
      annual: rango ? precio : null,
      requiresCard: true,
      trialDays: 30,
    })
    ofertaActual.valor = {
      ...OFERTA_CON_LISTAS,
      planes: [publico('FREE', 'Gratis', 0, ['TABLE_SERVICE']), publico('BASICO_2', 'Básico', 1, ['TABLE_SERVICE'])],
    } as never
    const deOtra = (code: string) => renderHook(() => usePlanQueTrae({ deOtraSucursal: true })(code)).result.current
    expect(deOtra('TABLE_SERVICE')).toEqual({ plan: 'Gratis', planes: 'Gratis y Básico' })
    // Cargando o con error: el mapa de hoy, no el plan que sólo compra esta sucursal (su Starter).
    venue.tier = { escalera, planDeLaFuncion: () => ({ id: 'STARTER_3', nombre: 'Starter', rango: 1 }), planDelNegocio: 'STARTER_3' }
    for (const o of [OFERTA_CARGANDO, OFERTA_SIN_DATO]) {
      ofertaActual.valor = o
      expect(deOtra('PRODUCT_VARIANTS')).toEqual({ plan: 'Pro', planes: 'Pro y Premium' })
    }
  })

  it('regresión: si /plan-tier no lo dice (o el gancho viene a medias), el mapa de hoy', () => {
    ofertaActual.valor = OFERTA_V1_CON_LISTAS
    venue.tier = { hasFeatureAccess: () => true }
    expect(leer('INVENTORY_TRACKING')).toEqual({ plan: 'Premium', planes: 'Premium' })
  })
})
