import { describe, expect, it } from 'vitest'
import { DEFAULT_PERMISSIONS } from '@/lib/permissions/defaultPermissions'
import { PERMISSION_CATEGORIES } from '@/lib/permissions/roleHierarchy'

/**
 * Permisos 4d-1, opción 3 (founder, 15-dic; hz:a3cf9914:D28). El caso que encontró la ronda de dirección: «Crear conjunto» →
 * «Mejorado» (la fábrica del GERENTE) → «Personalizar» → apagar «Dar cortesía a una cuenta». Si la plantilla trajera el nombre viejo
 * de la cortesía de la terminal, el conjunto lo guardaría escondido. Ninguna plantilla ni casilla del panel lo trae: la cortesía
 * tiene un solo nombre (`orders:comp`), y el SERVIDOR rechaza el viejo al guardar.
 */
describe('la cortesía tiene un solo nombre en el panel', () => {
  it('ninguna plantilla de fábrica («Estándar», «Mejorado», …) trae el nombre viejo', () => {
    for (const [puesto, lista] of Object.entries(DEFAULT_PERMISSIONS)) {
      expect([puesto, (lista as readonly string[]).includes('tpv-orders:comp')]).toEqual([puesto, false])
    }
  })

  it('«Mejorado» trae la cortesía con su nombre, así que apagar su casilla la apaga', () => {
    expect(DEFAULT_PERMISSIONS.MANAGER).toContain('orders:comp')
  })

  it('el editor enseña la casilla de la cortesía y no la vieja', () => {
    const casillas = Object.values(PERMISSION_CATEGORIES).flatMap(c => c.permissions as readonly string[])
    expect(casillas).toContain('orders:comp')
    expect(casillas).not.toContain('tpv-orders:comp')
  })
})
