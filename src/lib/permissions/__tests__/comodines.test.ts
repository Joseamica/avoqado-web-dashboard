import { describe, expect, it } from 'vitest'
import { concedidosPorComodin, expandirComodines } from '../comodines'

const CATALOGO = ['orders:read', 'orders:read-all', 'orders:create', 'payments:read', 'menu:read'] as const

describe('expandirComodines', () => {
  it('abre `recurso:*` en los permisos de ese recurso del catálogo y deja lo demás igual', () => {
    expect(expandirComodines(['orders:*', 'menu:read'], CATALOGO).sort()).toEqual(
      ['menu:read', 'orders:create', 'orders:read', 'orders:read-all'].sort(),
    )
  })

  it('deja `*:*` como está', () => {
    expect(expandirComodines(['*:*'], CATALOGO)).toEqual(['*:*'])
  })
})

describe('concedidosPorComodin', () => {
  it('dice qué comodín del conjunto concede cada permiso (para verlo marcado y bloqueado)', () => {
    const m = concedidosPorComodin(['orders:*', 'menu:read'], CATALOGO)
    expect(m.get('orders:read-all')).toBe('orders:*')
    expect(m.get('orders:read')).toBe('orders:*')
    expect(m.has('menu:read')).toBe(false) // está escrito y ningún comodín lo concede
    expect(m.has('payments:read')).toBe(false)
  })

  it('🔴 también lo escrito que un comodín ya concede queda bloqueado (si no, «Deseleccionar todo» borra su línea)', () => {
    expect(concedidosPorComodin(['orders:*', 'orders:create'], CATALOGO).get('orders:create')).toBe('orders:*')
  })

  it('`*:*` concede todo y `*:read` sólo la acción `read` exacta', () => {
    expect(concedidosPorComodin(['*:*'], CATALOGO).size).toBe(CATALOGO.length)
    const m = concedidosPorComodin(['*:read'], CATALOGO)
    expect(m.get('orders:read')).toBe('*:read')
    expect(m.has('orders:read-all')).toBe(false)
  })
})

import { formatPermissionLabel } from '../permissionGroups'
describe('formatPermissionLabel con comodines', () => {
  const t = ((clave: string, op?: { defaultValue?: string; categoria?: string; accion?: string }) =>
    (op?.defaultValue ?? clave).replace('{{categoria}}', op?.categoria ?? '').replace('{{accion}}', op?.accion ?? '')) as any
  it('nombra el comodín por lo que abarca, nunca con el asterisco crudo', () => {
    expect(formatPermissionLabel('*:*', t)).toBe('Acceso completo')
    expect(formatPermissionLabel('orders:*', t)).toBe('Todo en «Orders»')
    expect(formatPermissionLabel('orders:*', t)).not.toContain('*')
  })
})

import { DEFAULT_PERMISSIONS, PERMISSION_CATEGORIES } from '../defaultPermissions'
import { resolvePermissions } from '../permissionDependencies'
describe('editor de roles: lo que el ADMIN tendría de fábrica, abierto como lo manda el SERVIDOR', () => {
  it('trae «Ver el historial de ventas de todo el equipo» suelto y ningún comodín de recurso: al apagarlo se niega ese permiso exacto', () => {
    const catalogo = Object.values(PERMISSION_CATEGORIES).flatMap(cat => cat.permissions)
    const deFabrica = expandirComodines(resolvePermissions(DEFAULT_PERMISSIONS.ADMIN || []), catalogo)
    expect(deFabrica).toContain('orders:read-all')
    expect(deFabrica.filter(p => p.endsWith(':*') && p !== '*:*')).toEqual([])
  })
})
