import { describe, expect, it } from 'vitest'
import { cambiosDelRol, loQueNecesita, losQueLoNecesitan } from './cambiosDelRol'

/** Un pedazo del mapa que manda el SERVIDOR en `dependenciasDelEditor` (GET de jerarquía). */
const DEPS = {
  'orders:merge': ['orders:read', 'tables:read'],
  'orders:cancel': ['orders:update'],
  'orders:update': ['orders:read'],
  'payments:refund': ['payments:read'],
  'payments:refund-to-cash': ['payments:refund'],
  'tpv:command:bulk': ['tpv:read', 'tpv-commands:bulk'],
} as const

const ordenado = (c: { marcar: string[]; desmarcar: string[] }) => ({ marcar: [...c.marcar].sort(), desmarcar: [...c.desmarcar].sort() })

describe('cambiosDelRol', () => {
  it('cambiosDelRol manda sólo lo tocado', () => {
    const inicial = ['orders:read', 'menu:read', 'payments:read', 'reports:read']
    const actual = ['orders:read', 'payments:read', 'reports:read', 'inventory:read']
    expect(ordenado(cambiosDelRol(inicial, actual, DEPS))).toEqual({ marcar: ['inventory:read'], desmarcar: ['menu:read'] })
  })

  it('nada tocado: listas vacías', () => {
    expect(cambiosDelRol(['a:b'], ['a:b'], DEPS)).toEqual({ marcar: [], desmarcar: [] })
  })

  it('marcar Comandos masivos manda tpv-commands:bulk aunque no tenga casilla (r1 #11)', () => {
    const c = cambiosDelRol(['tpv:read'], ['tpv:read', 'tpv:command:bulk'], DEPS)
    expect(c.marcar).toContain('tpv:command:bulk')
    expect(c.marcar).toContain('tpv-commands:bulk')
    expect(c.desmarcar).toEqual([])
  })

  it('marcar recorre la cadena completa', () => {
    const c = cambiosDelRol([], ['orders:cancel'], DEPS)
    expect([...c.marcar].sort()).toEqual(['orders:cancel', 'orders:read', 'orders:update'])
  })

  it('desmarcar suma lo marcado que lo necesita, también lo que no tiene casilla y en cadena', () => {
    const inicial = ['payments:read', 'payments:refund', 'payments:refund-to-cash', 'orders:read']
    const actual = ['payments:refund', 'payments:refund-to-cash', 'orders:read']
    expect(ordenado(cambiosDelRol(inicial, actual, DEPS))).toEqual({
      marcar: [],
      desmarcar: ['payments:read', 'payments:refund', 'payments:refund-to-cash'],
    })
  })
})

describe('loQueNecesita / losQueLoNecesitan', () => {
  it('loQueNecesita es la cadena sin el propio permiso', () => {
    expect(loQueNecesita('orders:cancel', DEPS).sort()).toEqual(['orders:read', 'orders:update'])
    expect(loQueNecesita('menu:read', DEPS)).toEqual([])
  })

  it('losQueLoNecesitan sólo cuenta lo marcado', () => {
    expect(losQueLoNecesitan(['orders:read'], ['orders:read', 'orders:cancel', 'orders:update'], DEPS).sort()).toEqual([
      'orders:cancel',
      'orders:update',
    ])
    expect(losQueLoNecesitan(['orders:read'], ['orders:read'], DEPS)).toEqual([])
  })
})
