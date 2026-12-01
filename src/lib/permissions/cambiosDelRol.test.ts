import { describe, expect, it } from 'vitest'
import { PERMISSION_CATEGORIES } from './generated/permissionCatalog.generated'
import { cambiosDeCasillas, desmarcar, incluidosEn, marcarConLoQueNecesita, quitablesJuntos } from './cambiosDelRol'
import { PERMISSION_DEPENDENCIES } from './permissionDependencies'

const catalogo = Object.values(PERMISSION_CATEGORIES).flatMap(c => [...c.permissions]) as string[]
const sin = (lista: string[], ...quitar: string[]) => lista.filter(p => !quitar.includes(p))

describe('cambiosDeCasillas — el editor manda SÓLO lo que el admin movió', () => {
  it('🔴 caso 1 y 2: cambiar una casilla manda sólo esa (no reenvía lo que venía de fábrica o de un comodín)', () => {
    const inicial = sin(catalogo, 'payments:create')
    expect(cambiosDeCasillas({ catalogo, inicial, final: sin(inicial, 'orders:merge') })).toEqual({
      marcar: [],
      desmarcar: ['orders:merge'],
    })
  })

  it('🔴 caso 3: desmarcar y volver a marcar no manda nada (un `*:*` guardado no se toca)', () => {
    const inicial = [...catalogo]
    expect(cambiosDeCasillas({ catalogo, inicial, final: [...sin(inicial, 'orders:merge'), 'orders:merge'] })).toBeNull()
  })

  it('guardar sin tocar nada no manda permisos, aunque cambie el orden', () => {
    expect(cambiosDeCasillas({ catalogo, inicial: catalogo, final: [...catalogo].reverse() })).toBeNull()
  })

  it('lo que no tiene casilla no cuenta como cambio (el SERVIDOR manda permisos fuera del catálogo del editor)', () => {
    expect(cambiosDeCasillas({ catalogo, inicial: ['orders:read', 'system:manage'], final: ['orders:read'] })).toBeNull()
  })

  it('marcar y desmarcar a la vez', () => {
    expect(cambiosDeCasillas({ catalogo, inicial: ['orders:read', 'reviews:read'], final: ['orders:read', 'orders:merge'] })).toEqual({
      marcar: ['orders:merge'],
      desmarcar: ['reviews:read'],
    })
  })

  it('«Todos los permisos» prendido manda `*:*`, también si las casillas ya estaban todas marcadas (v4-r3 #5)', () => {
    expect(cambiosDeCasillas({ catalogo, inicial: ['orders:read'], final: catalogo, accesoTotal: 'prender' })!.marcar).toContain('*:*')
    expect(cambiosDeCasillas({ catalogo, inicial: catalogo, final: catalogo, accesoTotal: 'prender' })).toEqual({ marcar: ['*:*'], desmarcar: [] })
  })

  it('«Todos los permisos» apagado quita `*:*` y manda marcar lo que quedó', () => {
    expect(cambiosDeCasillas({ catalogo, inicial: catalogo, final: ['teams:read'], accesoTotal: 'apagar' })).toMatchObject({
      marcar: ['teams:read'],
      desmarcar: expect.arrayContaining(['*:*', 'orders:read']),
    })
  })

  it('sin tocar el interruptor, una casilla nunca quita el comodín', () => {
    expect(cambiosDeCasillas({ catalogo, inicial: catalogo, final: catalogo.filter(p => p !== 'orders:merge') })).toEqual({
      marcar: [],
      desmarcar: ['orders:merge'],
    })
  })
})

describe('la selección del editor sigue la regla de la lista exacta (hz:e255fb63:D3)', () => {
  it('marcar trae lo que necesita, en cadena', () => {
    const sel = marcarConLoQueNecesita(['orders:read'], 'orders:merge')
    for (const d of PERMISSION_DEPENDENCIES['orders:merge']) expect(sel).toContain(d)
    for (const d of PERMISSION_DEPENDENCIES['orders:update'] ?? []) expect(sel).toContain(d)
  })

  it('🔴 (v4-r2 #4) la cadena se recorre completa aunque una intermedia ya esté marcada', () => {
    const sel = marcarConLoQueNecesita(['orders:update'], 'orders:merge')
    for (const d of PERMISSION_DEPENDENCIES['orders:update'] ?? []) expect(sel).toContain(d)
  })

  it('«viene incluido en» sólo bloquea casillas MARCADAS (una apagada se puede marcar)', () => {
    expect(incluidosEn(['orders:merge', 'orders:update']).get('orders:update')).toBe('orders:merge')
    expect(incluidosEn(['orders:merge']).has('orders:update')).toBe(false)
  })

  it('una pareja que se necesita entre sí no se bloquea y se apaga junta', () => {
    const sel = marcarConLoQueNecesita([], 'shifts:close')
    expect(sel).toContain('tpv-shifts:close')
    expect(incluidosEn(sel).has('shifts:close')).toBe(false)
    expect(incluidosEn(sel).has('tpv-shifts:close')).toBe(false)
    const sin = desmarcar(sel, 'shifts:close')
    expect(sin).not.toContain('shifts:close')
    expect(sin).not.toContain('tpv-shifts:close')
  })

  it('«Deseleccionar todo» deja lo que necesita una casilla de fuera de la categoría', () => {
    const sel = marcarConLoQueNecesita(['tables:read'], 'orders:merge')
    // Quitar la categoría «mesas» no puede quitar `tables:read` mientras `orders:merge` (otra categoría) lo necesite.
    expect(quitablesJuntos(sel, ['tables:read'])).toEqual([])
    // `orders:read` se queda: `payments:read`, que sigue marcada, lo necesita.
    const quitables = quitablesJuntos(sel, ['orders:merge', 'orders:update', 'orders:read', 'tables:read'])
    expect(quitables).toEqual(expect.arrayContaining(['orders:merge', 'tables:read']))
    expect(quitables).not.toContain('orders:read')
  })

  it('🔴 (v4-r2 #5) lo que necesita un permiso que el editor no enseña no se quita en bloque', () => {
    const bloqueos = new Map([['inventory:org-manage', 'serialized-inventory:change-category']])
    const sel = ['inventory:org-manage', 'serialized-inventory:change-category', 'inventory:read']
    expect(quitablesJuntos(sel, ['inventory:org-manage'], bloqueos)).toEqual([])
  })
})
