import { describe, expect, it } from 'vitest'
import { lineasDelRolAGuardar } from '../guardarRol'

const DE_FABRICA = ['orders:read', 'orders:read-all', 'area-tickets:checkout', 'menu:read']
const CONOCIDOS = [...DE_FABRICA, 'payments:create', 'reports:read']

describe('lineasDelRolAGuardar', () => {
  it('apagar un permiso de fábrica manda SÓLO esa negación y ninguna línea suelta', () => {
    const seleccionados = DE_FABRICA.filter(p => p !== 'orders:read-all')
    expect(lineasDelRolAGuardar({ seleccionados, deFabrica: DE_FABRICA, conocidos: CONOCIDOS, negadosGuardados: [] })).toEqual({
      permissions: [],
      denied: ['orders:read-all'],
    })
  })

  it('🔴 no reenvía como líneas sueltas lo que ya viene de fábrica (una línea suelta puede revivir una negación por dependencia)', () => {
    // El ADMIN trae `payments:create` de fábrica y el dueño se lo quitó: no está marcado.
    const deFabrica = [...DE_FABRICA, 'payments:create']
    const r = lineasDelRolAGuardar({
      seleccionados: [...DE_FABRICA, 'reports:read'],
      deFabrica,
      conocidos: CONOCIDOS,
      negadosGuardados: ['payments:create'],
    })
    expect(r.permissions).toEqual(['reports:read'])
    expect(r.denied).toEqual(['payments:create'])
  })

  it('conserva las negaciones de permisos que este editor no conoce', () => {
    const r = lineasDelRolAGuardar({
      seleccionados: DE_FABRICA,
      deFabrica: DE_FABRICA,
      conocidos: CONOCIDOS,
      negadosGuardados: ['sale-verifications:approve'],
    })
    expect(r.denied).toEqual(['sale-verifications:approve'])
  })
})
