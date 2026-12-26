import { describe, expect, it } from 'vitest'
import { destinoDelPanel, sucursalPorOmision } from '../destinoAlEntrar'

const TODOS = { entry: { kind: 'ALL' as const }, organizations: [] }
const UNO = { entry: { kind: 'ORGANIZATION' as const, organizationId: 'a' }, organizations: [] }

describe('destinoDelPanel', () => {
  it('varios negocios: «Todos mis negocios»; uno solo con varias sucursales: el Inicio de ese negocio', () => {
    expect(destinoDelPanel({ role: 'OWNER', businessPanel: TODOS })).toBe('/my-businesses')
    expect(destinoDelPanel({ role: 'OWNER', businessPanel: UNO })).toBe('/organizations/a')
  })

  it.each([
    ['nadie ha entrado', null],
    ['el SERVIDOR no manda el campo', { role: 'OWNER' }],
    ['el SERVIDOR no lo pudo leer', { role: 'OWNER', businessPanel: null }],
    ['entra a donde entraba', { role: 'OWNER', businessPanel: { entry: null, organizations: [] } }],
    ['SUPERADMIN', { role: 'SUPERADMIN', businessPanel: TODOS }],
    // Los porteros de esas pantallas no lo dejarían pasar: regresaría a «/» y de ahí otra vez, sin fin.
    ['un puesto que no es de dueño', { role: 'ADMIN', businessPanel: UNO }],
  ])('no le toca: %s', (_, user) => {
    expect(destinoDelPanel(user)).toBeNull()
  })
})

describe('sucursalPorOmision', () => {
  const CAJA = { slug: 'caja', role: 'CASHIER' }
  const DUENA = { slug: 'duena', role: 'OWNER' }
  const GERENTE = { slug: 'gerente', role: 'MANAGER' }

  it('la última usada, aunque en otra tenga más puesto', () => {
    expect(sucursalPorOmision([DUENA, CAJA], 'caja')).toBe(CAJA)
  })
  it('sin última, o si ya no es suya, la de mayor puesto; si empatan, la primera', () => {
    expect(sucursalPorOmision([CAJA, GERENTE, DUENA], null)).toBe(DUENA)
    expect(sucursalPorOmision([CAJA, GERENTE], 'ya-no-es-suya')).toBe(GERENTE)
    expect(sucursalPorOmision([{ slug: 'x' }, { slug: 'y', role: 'OTRO' }], null)).toEqual({ slug: 'x' })
  })
  it('sin sucursales no hay ninguna', () => {
    expect(sucursalPorOmision([], 'caja')).toBeNull()
  })
})
