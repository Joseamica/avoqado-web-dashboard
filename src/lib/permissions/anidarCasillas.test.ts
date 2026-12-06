import { describe, it, expect } from 'vitest'
import { anidarCasillas } from './anidarCasillas'
import { PERMISSION_CATEGORIES } from './defaultPermissions'
import { DEPENDENCIAS_DEL_EDITOR } from './__fixtures__/dependenciasDelEditor.fixture'

describe('anidarCasillas', () => {
  it('cuelga lo avanzado de lo básico de la misma categoría', () => {
    const r = anidarCasillas(['orders:read', 'orders:create', 'orders:update', 'orders:cancel'], DEPENDENCIAS_DEL_EDITOR)
    const raiz = r.find(x => x.permiso === 'orders:read')!
    expect(raiz.hijos).toEqual(expect.arrayContaining(['orders:create', 'orders:update', 'orders:cancel']))
    expect(r.map(x => x.permiso)).toEqual(['orders:read'])
  })
  it('lo que no necesita nada de la categoría queda suelto', () => {
    const r = anidarCasillas(['home:read'], DEPENDENCIAS_DEL_EDITOR)
    expect(r).toEqual([{ permiso: 'home:read', hijos: [] }])
  })
  it('no pierde ni repite ninguna casilla de ninguna categoría del catálogo', () => {
    for (const [clave, cat] of Object.entries(PERMISSION_CATEGORIES)) {
      const r = anidarCasillas(cat.permissions, DEPENDENCIAS_DEL_EDITOR)
      const todas = r.flatMap(x => [x.permiso, ...x.hijos])
      expect([clave, [...todas].sort()]).toEqual([clave, [...cat.permissions].sort()])
    }
  })
})
