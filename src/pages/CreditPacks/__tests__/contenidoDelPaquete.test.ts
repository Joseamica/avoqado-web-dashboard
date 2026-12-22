/**
 * hz:cf6cbc51:D5 · Qué trae un paquete, en una frase: la usan el resumen del formulario y la lista. Los nombres de un renglón van
 * SIEMPRE en orden alfabético español, también con el panel en inglés, y sin repetir (el SERVIDOR los junta igual); los renglones, en
 * su orden.
 */
import i18next from 'i18next'
import { describe, expect, it } from 'vitest'
import en from '@/locales/en/creditPacks.json'
import es from '@/locales/es/creditPacks.json'
import { contenidoDelPaquete } from '../contenidoDelPaquete'

const i18n = i18next.createInstance()
i18n.init({
  lng: 'es',
  resources: { es: { creditPacks: es }, en: { creditPacks: en } },
  interpolation: { escapeValue: false },
})

type Renglones = Parameters<typeof contenidoDelPaquete>[2]
const contenido = (lang: 'es' | 'en', renglones: Renglones) => contenidoDelPaquete(i18n.getFixedT(lang, 'creditPacks'), lang, renglones)

const SEIS = ['Vinyasa', 'Yin', 'Hatha', 'Restaurativo', 'Ashtanga', 'Prenatal']
const de8 = (nombre: string) => ({ nombres: [nombre], quantity: 8 })

describe('contenidoDelPaquete', () => {
  it.each<['es' | 'en', string[], string]>([
    ['es', ['Hatha'], '8 de Hatha'],
    ['es', ['Yin', 'Hatha'], '8 en Hatha o Yin'],
    ['es', ['Yin', 'Vinyasa', 'Hatha'], '8 en Hatha, Vinyasa o Yin'],
    ['es', ['Ola', 'Hatha'], '8 en Hatha u Ola'],
    ['es', ['Yin', 'Ánanda', 'Hatha', 'Vinyasa'], '8 en Ánanda, Hatha y 2 más'],
    ['es', SEIS, '8 en Ashtanga, Hatha y 4 más'],
    ['en', ['Hatha'], '8 for Hatha'],
    ['en', ['Yin', 'Hatha'], '8 for Hatha or Yin'],
    ['en', SEIS, '8 for Ashtanga, Hatha, and 4 more'],
    ['es', ['Niñas', 'Ninjas'], '8 en Ninjas o Niñas'],
    ['en', ['Niñas', 'Ninjas'], '8 for Ninjas or Niñas'],
    ['es', ['Yoga', 'Yoga'], '8 en Yoga'],
    ['es', ['Yoga', 'Hatha', 'Yoga', 'Yin'], '8 en Hatha, Yin o Yoga'],
  ])('%s %j → «%s»', (lang, nombres, esperado) => {
    expect(contenido(lang, [{ nombres, quantity: 8 }])).toBe(esperado)
  })

  it('un Ilimitado dice «sin límite», nunca el 99,999 de por dentro', () => {
    expect(contenido('es', [{ nombres: SEIS, quantity: 99_999, unlimited: true }])).toBe('sin límite en Ashtanga, Hatha y 4 más')
    expect(contenido('en', [{ nombres: ['Hatha'], quantity: 99_999, unlimited: true }])).toBe('unlimited for Hatha')
  })

  it('los renglones van en su orden; de más de tres, los primeros tres y «…»', () => {
    expect(contenido('es', ['Yin', 'Hatha', 'Vinyasa'].map(de8))).toBe('8 de Yin, 8 de Hatha, 8 de Vinyasa')
    expect(contenido('es', ['Hatha', 'Yin', 'Vinyasa', 'Ashtanga'].map(de8))).toBe('8 de Hatha, 8 de Yin, 8 de Vinyasa…')
  })
})

it('español e inglés tienen las mismas llaves', () => {
  const llaves = (o: object, antes = ''): string[] =>
    Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' ? llaves(v, `${antes}${k}.`) : [antes + k]))
  expect(llaves(en).sort()).toEqual(llaves(es).sort())
})
