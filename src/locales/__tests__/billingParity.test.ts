/**
 * Paridad de traducciones es ↔ en para `billing`.
 *
 * fr queda excluido a propósito: el francés dejó de soportarse (founder, 2026-09-28).
 * Que a fr le falten llaves no es un defecto — no se agregan ni se borran llaves de fr.
 */
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import es from '@/locales/es/billing.json'
import en from '@/locales/en/billing.json'
import rhEs from '@/locales/es/rh.json'
import rhEn from '@/locales/en/rh.json'

const leaves = (value: unknown, prefix = ''): string[] =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? Object.entries(value as Record<string, unknown>).flatMap(([key, child]) => leaves(child, prefix ? `${prefix}.${key}` : key))
    : [prefix]
const at = (source: unknown, path: string) => path.split('.').reduce((node: any, key) => node?.[key], source)

describe('billing translations', () => {
  it('es and en carry exactly the same keys', () => {
    expect(leaves(en).sort()).toEqual(leaves(es).sort())
  })

  it('no plan text is empty in es or en', () => {
    for (const source of [es, en])
      for (const key of leaves(source).filter(item => item.startsWith('plan.'))) {
        const value = at(source, key)
        expect(typeof value === 'string' ? value.trim().length : 1).toBeGreaterThan(0)
      }
  })

  // El menú sale de `rh.json`: con otro nombre, estos textos mandan a una pantalla que no encuentra.
  it.each([
    ['es', es, rhEs],
    ['en', en, rhEn],
  ])('🔴 dónde volver a activar a alguien se llama como en el menú (%s)', (_, billing, rh) => {
    const { explainBody, explainBodyNow, reassurance } = billing.plan.downgrade
    const { alComprar, alQuitarConFecha, alQuitarSinFecha } = billing.tuPlan.d3b.quien
    for (const texto of [explainBody, explainBodyNow, reassurance, alComprar, alQuitarConFecha, alQuitarSinFecha])
      expect(texto).toContain(` ${rh.menu.title} › ${rh.menu.people} `)
  })

  // Mandaban a «Tus compras», que no existe: la sección se llama «Tus contratos».
  it.each([
    ['es', es],
    ['en', en],
  ])('los textos que mandan a la sección de contratos la llaman por su título (%s)', (_, { hybrid, tuPlan }) => {
    for (const texto of [hybrid.managePlan, tuPlan.d3b.compra.registrada]) expect(texto).toContain(hybrid.contracts)
  })

  // Al borrar una tarjeta, el botón enseñaba «paymentMethods.removing»: la pantalla pedía una llave que no existía (hz:b3728f6e:D2).
  it.each([
    ['es', es],
    ['en', en],
  ])('«Métodos de pago» tiene todos los textos que pide su pantalla (%s)', (_, billing) => {
    const pantalla = fs.readFileSync(path.resolve(__dirname, '../../pages/Settings/components/PaymentMethodsSection.tsx'), 'utf8')
    const pedidas = [...pantalla.matchAll(/\bt\(\s*'(paymentMethods\.[A-Za-z.]+)'/g)].map(m => m[1])
    expect(pedidas.length).toBeGreaterThan(0)
    expect(pedidas.filter(llave => typeof at(billing, llave) !== 'string')).toEqual([])
  })
})
