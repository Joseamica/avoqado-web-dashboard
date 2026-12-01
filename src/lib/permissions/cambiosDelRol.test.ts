import { describe, expect, it } from 'vitest'
import { PERMISSION_CATEGORIES } from './generated/permissionCatalog.generated'
import { cambiosDeCasillas } from './cambiosDelRol'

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

  it('«Acceso total» prendido sobre un rol parcial agrega `*:*`; sin cambios no manda nada', () => {
    expect(cambiosDeCasillas({ catalogo, inicial: ['orders:read'], final: catalogo, accesoTotal: true })!.marcar).toContain('*:*')
    expect(cambiosDeCasillas({ catalogo, inicial: catalogo, final: catalogo, accesoTotal: true })).toBeNull()
  })
})
