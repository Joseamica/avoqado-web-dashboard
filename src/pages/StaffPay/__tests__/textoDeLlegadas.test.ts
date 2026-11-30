import { describe, expect, it } from 'vitest'
import { textoDeLlegadas, textoDeLlegadasDelTotal } from '../textoDeLlegadas'
import es from '@/locales/es/staffPay.json'

// Traductor mínimo con los textos REALES en español (plural _one/_other e interpolación), sin montar i18next.
const t = (k: string, o: Record<string, unknown> = {}) => {
  const [grupo, clave] = k.split('.')
  const g = (es as unknown as Record<string, Record<string, string>>)[grupo]
  const n = typeof o.count === 'number' ? (o.count === 1 ? '_one' : '_other') : ''
  const texto = g[clave + n] ?? g[clave] ?? k
  return texto.replace(/{{(\w+)}}/g, (_, v) => String(o[v] ?? ''))
}

describe('textoDeLlegadas — asistencia verificada (16-nov-2026)', () => {
  it('nombra la llegada con código del kiosco, en el mismo orden que el servidor; sin `code` no truena', () => {
    const base = { phone: 0, staff: 0, list: 0, pass: 0, sinMetodo: 0 }
    expect(textoDeLlegadas(t, { qr: 1, code: 3, ...base })).toBe('1 con celular, 3 con código del kiosco')
    expect(textoDeLlegadasDelTotal(t, { qr: 0, code: 3, ...base })).toContain('3 con código del kiosco')
    expect(textoDeLlegadas(t, { qr: 1, ...base })).toBe('1 con celular')
  })
  it('dice cómo llegó cada lugar y quién marcó a mano; lo que vale 0 no se dice', () => {
    expect(textoDeLlegadas(t, { qr: 6, phone: 1, staff: 1, list: 0, pass: 0, sinMetodo: 0, aMano: ['Ana P.'] })).toBe(
      '6 con celular, 1 con teléfono, 1 a mano por Ana P.',
    )
  })
  it('con «Corregir conteo» rotula lo registrado y a cuánto se corrigió el pago', () => {
    expect(textoDeLlegadas(t, { qr: 0, phone: 3, staff: 0, list: 0, pass: 0, sinMetodo: 0, corregidoA: 1 })).toBe(
      'llegadas registradas: 3 con teléfono · pago corregido a mano a 1 lugar',
    )
  })
  it('la lista de una app vieja dice con la sesión de quién se tocó (Codex r3 #7)', () => {
    expect(textoDeLlegadas(t, { qr: 0, phone: 0, staff: 0, list: 2, pass: 0, sinMetodo: 0, desdeLaLista: ['Ana P.'] })).toBe(
      '2 desde la lista (sesión de Ana P.)',
    )
  })
  it('sin desglose (server previo) no dice nada', () => {
    expect(textoDeLlegadas(t, null)).toBeNull()
    expect(textoDeLlegadas(t, { qr: 0, phone: 0, staff: 0, list: 0, pass: 0, sinMetodo: 0 })).toBeNull()
  })
})

// D8 (16-nov): el TOTAL de una persona (periodo abierto, cerrado y recibo) decía «5 con celular, 4 con teléfono, 1 a mano» (10)
// junto a un pago de 8 lugares. Son llegadas REGISTRADAS, y si una clase se corrigió a mano, lo dice.
describe('textoDeLlegadasDelTotal — el total de la persona (D8)', () => {
  const l = (x: Record<string, number>) => ({ qr: 0, phone: 0, staff: 0, list: 0, pass: 0, sinMetodo: 0, ...x })
  it.each([
    [
      l({ qr: 5, phone: 4, staff: 1, corregidas: 1 }),
      'Llegadas registradas: 5 con celular, 4 con teléfono, 1 a mano · 1 clase con pago corregido a mano',
    ],
    [
      l({ qr: 5, phone: 4, staff: 1, corregidas: 2 }),
      'Llegadas registradas: 5 con celular, 4 con teléfono, 1 a mano · 2 clases con pago corregido a mano',
    ],
    [l({ qr: 5 }), 'Llegadas registradas: 5 con celular'],
    [l({ corregidas: 1 }), 'Llegadas registradas: ninguna · 1 clase con pago corregido a mano'],
  ])('%o ⇒ %s', (x, esperado) => {
    expect(textoDeLlegadasDelTotal(t, x)).toBe(esperado)
  })
  it('sin desglose no dice nada', () => {
    expect(textoDeLlegadasDelTotal(t, null)).toBeNull()
    expect(textoDeLlegadasDelTotal(t, l({}))).toBeNull()
  })
})
