/**
 * La tabla de comparación de planes sale del MISMO mapa que decide el acceso (`includes`). Estas pruebas
 * impiden las dos formas de mentir: omitir una función que el plan sí da (la tarjeta de Premium mostraba
 * 6 de 12) o palomear una que no da.
 */
import { describe, expect, it } from 'vitest'
import { PLAN_TIERS } from '../plan-catalog'
import {
  FUNCIONES_SIN_LANZAR,
  PLAN_COMPARISON,
  TIERS_COMPARADOS,
  beneficiosDelPlan,
  comparacionConNombres,
  novedadesDelPlan,
  valorDeCelda,
} from '../plan-comparison'
import { OFERTA_CON_LISTAS, OFERTA_V1_CON_LISTAS } from '@/hooks/__tests__/planOfferFixtures'
import { listasDelEditor, listasDelServidor, planDeFuncionDe } from '@/hooks/usePlanOffer'
import { PLAN_TIERS as TARJETAS } from '../plan-catalog'
import { totalDeBeneficios } from '../plan-comparison'

const fila = (key: string) => PLAN_COMPARISON.flatMap(c => c.rows).find(r => r.key === key)!

describe('tabla de comparación de planes', () => {
  it('🔴 cada función de Free, Pro y Premium aparece en alguna fila', () => {
    const enTabla = new Set(PLAN_COMPARISON.flatMap(c => c.rows.flatMap(r => r.codes ?? [])))
    const faltan = PLAN_TIERS.filter(t => TIERS_COMPARADOS.includes(t.id as never))
      .flatMap(t => t.includes)
      .filter(code => !enTabla.has(code) && !FUNCIONES_SIN_LANZAR.includes(code))
    expect(faltan).toEqual([])
  })

  it('«Bancos» (banca en vivo y SPEI) es legacy: no sale en la tabla, y «Saldo disponible» queda solo (D35, 15-nov)', () => {
    const enTabla = new Set(PLAN_COMPARISON.flatMap(c => c.rows.flatMap(r => r.codes ?? [])))
    expect(enTabla.has('BANKING_HUB')).toBe(false)
    expect(fila('balance').codes).toEqual(['AVAILABLE_BALANCE'])
  })

  it('el chatbot del panel es legacy: no sale en la tabla (hz:957077e6:D1)', () => {
    expect(PLAN_COMPARISON.flatMap(c => c.rows.flatMap(r => r.codes ?? []))).not.toContain('CHATBOT')
  })

  it('la pantalla de cocina ya se anuncia: tiene su fila y no está «sin lanzar» (founder, 1-nov)', () => {
    const enTabla = new Set(PLAN_COMPARISON.flatMap(c => c.rows.flatMap(r => r.codes ?? [])))
    expect(enTabla.has('KITCHEN_DISPLAY')).toBe(true)
    expect(FUNCIONES_SIN_LANZAR).not.toContain('KITCHEN_DISPLAY')
  })

  it('cada función «sin lanzar» sigue en el catálogo (la lista no se queda con basura)', () => {
    const delCatalogo = new Set(PLAN_TIERS.flatMap(t => t.includes))
    expect(FUNCIONES_SIN_LANZAR.filter(code => !delCatalogo.has(code))).toEqual([])
  })

  it('las palomitas siguen al catálogo: CFDI sólo Premium, lealtad desde Pro', () => {
    expect(TIERS_COMPARADOS.map(t => valorDeCelda(fila('cfdi'), t))).toEqual([false, false, true])
    expect(TIERS_COMPARADOS.map(t => valorDeCelda(fila('loyalty'), t))).toEqual([false, true, true])
    expect(TIERS_COMPARADOS.map(t => valorDeCelda(fila('scale'), t))).toEqual([false, false, true])
  })

  it('las filas sin código usan su valor escrito (usuarios)', () => {
    expect(valorDeCelda(fila('seats'), 'FREE')).toBe('upTo2')
    expect(valorDeCelda(fila('seats'), 'PREMIUM')).toBe('unlimited')
  })

  it('no hay filas repetidas (cada llave de texto es única)', () => {
    const keys = PLAN_COMPARISON.flatMap(c => c.rows.map(r => r.key))
    expect(new Set(keys).size).toBe(keys.length)
  })
})

import { esComun, nadieLaTrae } from '../plan-comparison'

describe('resúmenes de la tabla', () => {
  it('las filas que todos los planes tienen igual se marcan como comunes', () => {
    expect(esComun(fila('pos'))).toBe(true)
    expect(esComun(fila('cfdi'))).toBe(false)
  })

  it('esComun puede mirar sólo algunos planes (la comparación del alta no enseña Gratis)', () => {
    // Lealtad: Gratis no, Pro y Premium sí. Con los tres no es común; entre Pro y Premium sí.
    expect(esComun(fila('loyalty'))).toBe(false)
    expect(esComun(fila('loyalty'), TIERS_COMPARADOS)).toBe(false)
    expect(esComun(fila('loyalty'), ['PRO', 'PREMIUM'])).toBe(true)
    // Lo que distingue a Pro de Premium sigue sin ser común.
    expect(esComun(fila('cfdi'), ['PRO', 'PREMIUM'])).toBe(false)
  })

  it('🔴 una fila que NINGÚN plan trae (una oferta la quitó de todos) no va en «Todos los planes incluyen» ni en la tabla', () => {
    const nadie = () => null
    expect(esComun(fila('deviceMenus'), TIERS_COMPARADOS, nadie)).toBe(false)
    expect(nadieLaTrae(fila('deviceMenus'), TIERS_COMPARADOS, nadie)).toBe(true)
    // Con el mapa de hoy la traen Pro y Premium: se enseña en la tabla.
    expect(nadieLaTrae(fila('deviceMenus'))).toBe(false)
    expect(nadieLaTrae(fila('pos'))).toBe(false)
  })

  it('🔴 una fila con TEXTO nunca es común: «Usuarios» sigue diciendo «Ilimitados» aunque Pro y Premium coincidan', () => {
    expect(esComun(fila('seats'))).toBe(false)
    expect(esComun(fila('seats'), ['PRO', 'PREMIUM'])).toBe(false)
  })

  it('Pro agrega sobre Free y Premium sobre Pro, sin repetir lo de abajo', () => {
    const pro = novedadesDelPlan('PRO').flatMap(c => c.filas.map(f => f.key))
    const premium = novedadesDelPlan('PREMIUM').flatMap(c => c.filas.map(f => f.key))
    expect(pro).toEqual(expect.arrayContaining(['loyalty', 'reservations', 'seats']))
    expect(pro).not.toContain('cfdi')
    expect(premium).toEqual(expect.arrayContaining(['cfdi', 'commissions', 'delivery']))
    expect(premium).not.toContain('loyalty')
    expect(premium).not.toContain('seats')
  })
})

describe('con las listas del servidor (planes editables, fase 2)', () => {
  const tierDe = planDeFuncionDe(OFERTA_CON_LISTAS)
  const categorias = comparacionConNombres(listasDelServidor(OFERTA_CON_LISTAS)?.nombres)
  const filaDe = (key: string) => categorias.flatMap(c => c.rows).find(r => r.key === key)

  it('Reservas en Gratis: su celda sale marcada en Gratis; Promociones ya sólo en Premium', () => {
    expect(TIERS_COMPARADOS.map(t => valorDeCelda(fila('reservations'), t, tierDe))).toEqual([true, true, true])
    expect(TIERS_COMPARADOS.map(t => valorDeCelda(fila('promotions'), t, tierDe))).toEqual([false, false, true])
  })

  it('un código editable sin fila (Vales por área) sale en una fila generada, en su categoría y con su nombre', () => {
    const vales = filaDe('AREA_TICKETS')
    expect(vales).toMatchObject({ codes: ['AREA_TICKETS'], nombres: { es: 'Vales por área' } })
    expect(categorias.find(c => c.key === 'sell')!.rows).toContain(vales)
    expect(TIERS_COMPARADOS.map(t => valorDeCelda(vales!, t, tierDe))).toEqual([true, true, true])
  })

  it('lo «sin lanzar» no gana fila generada, y sin listas no se genera nada', () => {
    expect(filaDe('GIFT_CARDS')).toBeUndefined()
    // Menú del aparato ya tiene su fila escrita: no gana otra generada.
    expect(
      categorias
        .flatMap(c => c.rows)
        .filter(r => r.codes?.includes('DEVICE_MENUS'))
        .map(r => r.key),
    ).toEqual(['deviceMenus'])
    expect(comparacionConNombres(undefined)).toBe(PLAN_COMPARISON)
  })

  it('las novedades y los beneficios de Pro siguen al servidor', () => {
    const novedades = novedadesDelPlan('PRO', tierDe, categorias).flatMap(g => g.filas.map(f => f.key))
    expect(novedades).not.toContain('promotions')
    expect(novedades).not.toContain('reservations')
    const beneficiosGratis = beneficiosDelPlan('FREE', tierDe, categorias).flatMap(c => c.beneficios.map(b => b.fila.key))
    expect(beneficiosGratis).toEqual(expect.arrayContaining(['reservations', 'AREA_TICKETS']))
  })
})

describe('🔴 la v1 de producción ya trae listas (offerVersion null): lo que se enseña queda idéntico a hoy', () => {
  const tierDe = planDeFuncionDe(OFERTA_V1_CON_LISTAS)

  it('sin filas generadas: la tabla es la de siempre', () => {
    expect(listasDelEditor(OFERTA_V1_CON_LISTAS)).toBeNull()
    expect(comparacionConNombres(listasDelEditor(OFERTA_V1_CON_LISTAS)?.nombres)).toBe(PLAN_COMPARISON)
  })

  it('cada celda dice lo mismo con las listas de la v1 que con el mapa de hoy', () => {
    for (const f of PLAN_COMPARISON.flatMap(c => c.rows))
      expect(TIERS_COMPARADOS.map(t => valorDeCelda(f, t, tierDe))).toEqual(TIERS_COMPARADOS.map(t => valorDeCelda(f, t)))
  })

  it('el número de «Ver todos (N)» de cada tarjeta no cambia', () => {
    for (const tarjeta of TARJETAS) expect(totalDeBeneficios(tarjeta, tierDe, PLAN_COMPARISON)).toBe(totalDeBeneficios(tarjeta))
  })
})
