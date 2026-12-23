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
  it('sin planes o con la v1, el alta de hoy, sin aviso aunque haya liga', () => {
    const vacio = {
      nuevos: [],
      orden: [],
      deLaLiga: null,
      ligaMuerta: false,
      comparar: [],
      desfase: false,
      activa: false,
      sinLectura: false,
      cargando: false,
    }
    expect(planesDelAlta({ global: oferta(undefined), conLiga: null, versionQueCobra: 2, liga: null, listos: true })).toEqual(vacio)
    expect(
      planesDelAlta({ global: oferta([FREE, BASICO, PRO], null), conLiga: null, versionQueCobra: null, liga: null, listos: true }),
    ).toEqual(vacio)
    // Mientras llega no es «v1»: lo dice (Codex D2 código r2 #5).
    expect(planesDelAlta({ global: cargando, conLiga: null, versionQueCobra: 2, liga: null, listos: true })).toEqual({
      ...vacio,
      cargando: true,
    })
  })

  it('🔴 Codex D2 plan r1 #6 / r2 #3: con el interruptor del SERVIDOR apagado, nada nuevo: ni tarjetas, ni «Para ti», ni aviso, ni columnas', () => {
    const OCULTO = plan('OCULTO_3', 2)
    expect(
      planesDelAlta({
        global: oferta([FREE, BASICO, PRO]),
        conLiga: oferta([FREE, BASICO, OCULTO, PRO]),
        versionQueCobra: 2,
        liga: 'tok',
        listos: false,
      }),
    ).toEqual({
      nuevos: [],
      orden: [],
      deLaLiga: null,
      ligaMuerta: false,
      comparar: [],
      desfase: false,
      activa: false,
      sinLectura: false,
      cargando: false,
    })
  })

  it('🔴 r1 #7 / r2 #4: el progreso y la oferta de versiones distintas → desfase (se releen las tres) y nada nuevo mientras', () => {
    const r = planesDelAlta({ global: oferta([FREE, BASICO, PRO], 3), conLiga: null, versionQueCobra: 2, liga: null, listos: true })
    expect(r.desfase).toBe(true)
    expect(r.nuevos).toEqual([])
    const conLiga = planesDelAlta({
      global: oferta([FREE, BASICO, PRO]),
      conLiga: oferta([FREE, PRO], 3),
      versionQueCobra: 2,
      liga: 'tok',
      listos: true,
    })
    expect(conLiga.desfase).toBe(true)
  })

  it('🔴 r1 #10: las columnas de «Comparar planes» son las tarjetas, en su orden, con sus funciones y su tope (también sin planes nuevos)', () => {
    const r = planesDelAlta({
      global: oferta([FREE, plan('BASICO_2', 1, { features: ['A'], usuarios: 3 }), PRO]),
      conLiga: null,
      versionQueCobra: 2,
      liga: null,
      listos: true,
    })
    expect(r.comparar).toEqual([
      { id: 'BASICO_2', nombre: 'Básico', features: ['A'], usuarios: 3 },
      { id: 'PRO', nombre: 'PRO', features: [], usuarios: null },
    ])
    const soloPremium = planesDelAlta({ global: oferta([FREE, PREMIUM]), conLiga: null, versionQueCobra: 2, liga: null, listos: true })
    expect(soloPremium.nuevos).toEqual([])
    expect(soloPremium.comparar.map(c => c.id)).toEqual(['PREMIUM'])
  })

  it('con la v2 que cobra: los nuevos por rango junto a Pro y Premium; Gratis nunca', () => {
    const r = planesDelAlta({ global: oferta([FREE, BASICO, PRO, PREMIUM]), conLiga: null, versionQueCobra: 2, liga: null, listos: true })
    expect(r.nuevos.map(p => [p.id, p.camino])).toEqual([['BASICO_2', 'PRUEBA_LOCAL']])
    expect(r.orden).toEqual(['BASICO_2', 'PRO', 'PREMIUM'])
    expect(r.deLaLiga).toBeNull()
    expect(r.ligaMuerta).toBe(false)
  })

  it('con tarjeta y 0 días es una compra; sin precio mensual o con una prueba que no se puede entregar, no sale', () => {
    const DIARIO = plan('DIARIO', 4, { requiresCard: true, trialDays: 0 })
    const SIN_PRECIO = plan('SIN_PRECIO', 5, { monthly: null })
    const RARO = plan('RARO', 6, { requiresCard: true, trialDays: 30 })
    const r = planesDelAlta({
      global: oferta([FREE, BASICO, PRO, DIARIO, SIN_PRECIO, RARO]),
      conLiga: null,
      versionQueCobra: 2,
      liga: null,
      listos: true,
    })
    expect(r.nuevos.map(p => [p.id, p.camino])).toEqual([
      ['BASICO_2', 'PRUEBA_LOCAL'],
      ['DIARIO', 'COMPRA'],
    ])
    expect(r.orden).toEqual(['BASICO_2', 'PRO', 'DIARIO'])
  })

  it('la liga: el plan que está con ella y no sin ella es «Para ti» y va primero (también un Pro oculto); los demás, por rango', () => {
    const OCULTO = plan('OCULTO_3', 2, { displayName: 'Especial' })
    const r = planesDelAlta({
      global: oferta([FREE, BASICO, PRO]),
      conLiga: oferta([FREE, BASICO, OCULTO, PRO]),
      versionQueCobra: 2,
      liga: 'tok',
      listos: true,
    })
    expect(r.deLaLiga).toBe('OCULTO_3')
    expect(r.nuevos.map(p => p.id)).toEqual(['BASICO_2', 'OCULTO_3'])
    expect(r.orden).toEqual(['OCULTO_3', 'BASICO_2', 'PRO'])
    expect(r.comparar.map(c => c.id)).toEqual(r.orden)
    expect(r.ligaMuerta).toBe(false)

    const proOculto = planesDelAlta({
      global: oferta([FREE, BASICO]),
      conLiga: oferta([FREE, BASICO, PRO]),
      versionQueCobra: 2,
      liga: 'tok',
      listos: true,
    })
    expect(proOculto.deLaLiga).toBe('PRO')
    expect(proOculto.orden).toEqual(['PRO', 'BASICO_2'])
  })

  it('una liga que ya no agrega nada (rotada o retirada) es «ya no está disponible»; mientras carga, ni aviso ni «Para ti»', () => {
    const muerta = planesDelAlta({
      global: oferta([FREE, BASICO, PRO]),
      conLiga: oferta([FREE, BASICO, PRO]),
      versionQueCobra: 2,
      liga: 'tok',
      listos: true,
    })
    expect(muerta.deLaLiga).toBeNull()
    expect(muerta.ligaMuerta).toBe(true)
    expect(muerta.orden).toEqual(['BASICO_2', 'PRO'])

    const esperando = planesDelAlta({
      global: oferta([FREE, BASICO, PRO]),
      conLiga: cargando,
      versionQueCobra: 2,
      liga: 'tok',
      listos: true,
    })
    expect(esperando.ligaMuerta).toBe(false)
    expect(esperando.deLaLiga).toBeNull()
    // Codex D2 código r2 #5: mientras llega la de la liga, «cargando» (antes, las tarjetas sin ella que luego cambiaban).
    expect(esperando).toMatchObject({ cargando: true, orden: [] })
  })

  // Codex D2 código r1 #5: una lectura fallida no es «no hay planes nuevos»: el alta lo dice y ofrece «Reintentar».
  it('🔴 la oferta (o la de la liga) que no se pudo leer → sinLectura, y nada nuevo mientras', () => {
    const sinDato = { estado: 'sinDato' } as OfertaDePlanes
    const global = planesDelAlta({ global: sinDato, conLiga: null, versionQueCobra: 2, liga: null, listos: true })
    expect(global).toMatchObject({ sinLectura: true, activa: false, nuevos: [] })
    const conLiga = planesDelAlta({ global: oferta([FREE, BASICO, PRO]), conLiga: sinDato, versionQueCobra: 2, liga: 'tok', listos: true })
    expect(conLiga).toMatchObject({ sinLectura: true, activa: false, nuevos: [], deLaLiga: null })
    // Sin la liga, la de la liga no cuenta; cargando no es fallo.
    expect(
      planesDelAlta({ global: oferta([FREE, BASICO, PRO]), conLiga: sinDato, versionQueCobra: 2, liga: null, listos: true }).sinLectura,
    ).toBe(false)
    expect(planesDelAlta({ global: cargando, conLiga: null, versionQueCobra: 2, liga: null, listos: true }).sinLectura).toBe(false)
    // Apagado, el alta de hoy: ni aviso.
    expect(planesDelAlta({ global: sinDato, conLiga: null, versionQueCobra: 2, liga: null, listos: false }).sinLectura).toBe(false)
  })

  // Codex D2 código r1 #6: con la v2 leída, sus columnas mandan aunque no quede ningún plan de pago (no vuelven Pro y Premium).
  it('🔴 con la v2 leída, activa aunque no queden planes de pago; comparar vacía', () => {
    const r = planesDelAlta({ global: oferta([FREE]), conLiga: null, versionQueCobra: 2, liga: null, listos: true })
    expect(r).toMatchObject({ activa: true, comparar: [], orden: [] })
  })

  // Codex D2 código r2 #5: mientras la oferta (o la de la liga) llega, el alta lo dice: ni tarjetas ni columnas de antes.
  it('🔴 la oferta (o la de la liga) que todavía no llega → cargando', () => {
    expect(planesDelAlta({ global: cargando, conLiga: null, versionQueCobra: 2, liga: null, listos: true }).cargando).toBe(true)
    expect(
      planesDelAlta({ global: oferta([FREE, BASICO, PRO]), conLiga: cargando, versionQueCobra: 2, liga: 'tok', listos: true }).cargando,
    ).toBe(true)
    expect(
      planesDelAlta({ global: oferta([FREE, BASICO, PRO]), conLiga: cargando, versionQueCobra: 2, liga: null, listos: true }).cargando,
    ).toBe(false)
    expect(planesDelAlta({ global: cargando, conLiga: null, versionQueCobra: 2, liga: null, listos: false }).cargando).toBe(false)
  })
})
