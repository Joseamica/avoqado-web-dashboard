import { renderHook } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { useVerCostos } from './use-ver-costos'

const access = vi.hoisted(() => ({ value: null as null | { costosOcultos?: boolean }, isLoading: false }))
vi.mock('./use-access', () => ({ useAccess: () => ({ access: access.value, isLoading: access.isLoading }) }))

// hz:e255fb63:D1 · Sólo se oculta cuando el SERVIDOR lo dice: uno anterior no manda la marca y todo sigue como hoy.
it.each([
  [null, true],
  [{}, true],
  [{ costosOcultos: false }, true],
  [{ costosOcultos: true }, false],
])('con %j ve costos: %s', (value, ve) => {
  access.value = value
  expect(renderHook(() => useVerCostos()).result.current).toBe(ve)
})

it('🔴 mientras llegan los permisos no se pinta nada: con la red lenta salía «$0.00»', () => {
  access.value = null
  access.isLoading = true
  expect(renderHook(() => useVerCostos()).result.current).toBe(false)
  access.isLoading = false
})
