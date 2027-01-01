import { describe, expect, it } from 'vitest'
import { CASILLAS_SIN_USO, sinCasillasSinUso } from './casillasSinUso'
import { PERMISSION_CATEGORIES } from './defaultPermissions'

const CATALOGO = Object.values(PERMISSION_CATEGORIES).flatMap(c => [...c.permissions])
const comodines = (permisos: Iterable<string>) => {
  const partes = [...permisos].map(p => p.split(':'))
  return new Set([...partes.map(([r]) => `${r}:*`), ...partes.map(([, a]) => `*:${a}`)])
}

describe('sinCasillasSinUso', () => {
  it('ningún nombre sin uso sigue teniendo casilla', () => {
    expect(CATALOGO.filter(p => CASILLAS_SIN_USO.has(p))).toEqual([])
  })
  it('de TODOS los comodines posibles, sólo se quitan los que nada más alcanzan nombres sin uso', () => {
    const conCasilla = comodines(CATALOGO)
    const quitados = [...comodines(CASILLAS_SIN_USO), ...conCasilla].filter(c => sinCasillasSinUso([c]).length === 0)
    expect(quitados.filter(c => conCasilla.has(c))).toEqual([])
    expect(quitados.sort()).toEqual([
      '*:assign',
      '*:send-receipt',
      '*:simulate',
      '*:tokens',
      'products:*',
      'tpv-customers:*',
      'tpv-devices:*',
    ])
  })
  it('conserva todo lo que abre algo, con casilla o sin ella, y «Todos los permisos»', () => {
    const vivos = [...CATALOGO, '*:*', 'venues:manage', 'sim-custody:*', 'platform-billing:view', 'loyalty:*', '*:read']
    expect(sinCasillasSinUso(vivos)).toEqual(vivos)
  })
})
