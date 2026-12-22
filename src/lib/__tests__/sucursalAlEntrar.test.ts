import { describe, expect, it, vi } from 'vitest'
import { sucursalAlEntrar } from '../sucursalAlEntrar'

const A = { slug: 'a', role: 'OWNER', status: 'SUSPENDED' }
const B = { slug: 'b', role: 'CASHIER', status: 'ACTIVE' }
const C = { slug: 'c', role: 'ADMIN', status: 'TRIAL' }

describe('sucursalAlEntrar', () => {
  it.each([
    ['sin última usada: donde se tiene el puesto más alto', null, [B, C], 'c'],
    ['la última usada', 'b', [B, C], 'b'],
    ['la última usada está suspendida: entra a una que opera', 'a', [A, B, C], 'c'],
    ['todas suspendidas: entra a ésa, para poder reactivarla', 'a', [A], 'a'],
    ['un servidor que no manda el estado: como siempre', 'x', [{ slug: 'x', role: 'WAITER' }, C], 'x'],
    ['sin sucursales', 'a', [], undefined],
  ])('%s', (_n, ultima, venues, slug) => {
    vi.mocked(localStorage.getItem).mockReturnValue(ultima)
    expect(sucursalAlEntrar(venues)?.slug).toBe(slug)
  })
})
