import { describe, expect, it } from 'vitest'

import type { OfertaDePlanes } from '@/hooks/usePlanOffer'
import type { PlanPublico } from '@/services/planOffer.service'

import { planesDelAlta } from '../planesDelAlta'

const precio = (gross: number) => ({ netCents: Math.round(gross / 1.16), grossCents: gross })
const plan = (id: string, rango: number, over: Partial<PlanPublico> = {}): PlanPublico => ({
  id,
  displayName: id === 'BASICO_2' ? 'Básico' : id,
  rango,
  features: [],
  usuarios: null,
  monthly: precio(57884),
  annual: precio(578840),
  requiresCard: false,
  trialDays: 30,
  ...over,
})
const FREE = plan('FREE', 0, { monthly: null, annual: null, trialDays: null })
const BASICO = plan('BASICO_2', 1)
const PRO = plan('PRO', 2, { requiresCard: true, trialDays: 30 })
const PREMIUM = plan('PREMIUM', 3, { requiresCard: true, trialDays: 30 })
const oferta = (planes: PlanPublico[] | undefined, offerVersion: number | null = 2): OfertaDePlanes =>
  ({ estado: 'servidor', offerVersion, planes }) as unknown as OfertaDePlanes
const cargando = { estado: 'cargando' } as OfertaDePlanes

describe('planesDelAlta (planes libres D2-3)', () => {
  it('sin planes, con la v1 o con otra versión que la que cobra (interruptor apagado), el alta de hoy, sin aviso aunque haya liga', () => {
    const vacio = { nuevos: [], orden: [], deLaLiga: null, ligaMuerta: false }
    expect(planesDelAlta({ global: oferta(undefined), conLiga: null, versionQueCobra: 2, liga: null })).toEqual(vacio)
    expect(planesDelAlta({ global: oferta([FREE, BASICO, PRO], null), conLiga: null, versionQueCobra: null, liga: null })).toEqual(vacio)
    expect(planesDelAlta({ global: oferta([FREE, BASICO, PRO], 2), conLiga: oferta([FREE, PRO]), versionQueCobra: 1, liga: 'tok' })).toEqual(
      vacio,
    )
    expect(planesDelAlta({ global: cargando, conLiga: null, versionQueCobra: 2, liga: null })).toEqual(vacio)
  })

  it('con la v2 que cobra: los nuevos por rango junto a Pro y Premium; Gratis nunca', () => {
    const r = planesDelAlta({ global: oferta([FREE, BASICO, PRO, PREMIUM]), conLiga: null, versionQueCobra: 2, liga: null })
    expect(r.nuevos.map(p => [p.id, p.camino])).toEqual([['BASICO_2', 'PRUEBA_LOCAL']])
    expect(r.orden).toEqual(['BASICO_2', 'PRO', 'PREMIUM'])
    expect(r.deLaLiga).toBeNull()
    expect(r.ligaMuerta).toBe(false)
  })

  it('con tarjeta y 0 días es una compra; sin precio mensual o con una prueba que no se puede entregar, no sale', () => {
    const DIARIO = plan('DIARIO', 4, { requiresCard: true, trialDays: 0 })
    const SIN_PRECIO = plan('SIN_PRECIO', 5, { monthly: null })
    const RARO = plan('RARO', 6, { requiresCard: true, trialDays: 30 })
    const r = planesDelAlta({ global: oferta([FREE, BASICO, PRO, DIARIO, SIN_PRECIO, RARO]), conLiga: null, versionQueCobra: 2, liga: null })
    expect(r.nuevos.map(p => [p.id, p.camino])).toEqual([
      ['BASICO_2', 'PRUEBA_LOCAL'],
      ['DIARIO', 'COMPRA'],
    ])
    expect(r.orden).toEqual(['BASICO_2', 'PRO', 'DIARIO'])
  })

  it('la liga: el plan que está con ella y no sin ella es «Para ti» (también un Pro oculto)', () => {
    const OCULTO = plan('OCULTO_3', 2, { displayName: 'Especial' })
    const r = planesDelAlta({
      global: oferta([FREE, BASICO, PRO]),
      conLiga: oferta([FREE, BASICO, OCULTO, PRO]),
      versionQueCobra: 2,
      liga: 'tok',
    })
    expect(r.deLaLiga).toBe('OCULTO_3')
    expect(r.nuevos.map(p => p.id)).toEqual(['BASICO_2', 'OCULTO_3'])
    expect(r.ligaMuerta).toBe(false)

    const proOculto = planesDelAlta({ global: oferta([FREE, BASICO]), conLiga: oferta([FREE, BASICO, PRO]), versionQueCobra: 2, liga: 'tok' })
    expect(proOculto.deLaLiga).toBe('PRO')
    expect(proOculto.orden).toEqual(['BASICO_2', 'PRO'])
  })

  it('una liga que ya no agrega nada (rotada o retirada) es «ya no está disponible»; mientras carga, ni aviso ni «Para ti»', () => {
    const muerta = planesDelAlta({ global: oferta([FREE, BASICO, PRO]), conLiga: oferta([FREE, BASICO, PRO]), versionQueCobra: 2, liga: 'tok' })
    expect(muerta.deLaLiga).toBeNull()
    expect(muerta.ligaMuerta).toBe(true)
    expect(muerta.orden).toEqual(['BASICO_2', 'PRO'])

    const esperando = planesDelAlta({ global: oferta([FREE, BASICO, PRO]), conLiga: cargando, versionQueCobra: 2, liga: 'tok' })
    expect(esperando.ligaMuerta).toBe(false)
    expect(esperando.deLaLiga).toBeNull()
    expect(esperando.orden).toEqual(['BASICO_2', 'PRO'])
  })
})
