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

const NOMBRES: Record<string, string> = { 'plan.tiers.free.name': 'Gratis', 'plan.tiers.pro.name': 'Pro', 'plan.tiers.premium.name': 'Premium' }
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => NOMBRES[k] ?? k, i18n: { language: 'es-MX' } }) }))
vi.mock('@/hooks/usePlanOffer', async () => {
  const f = await import('@/hooks/__tests__/planOfferFixtures')
  return f.moduloDelHookConOferta(() => f.ofertaActual.valor)
})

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
