import { renderHook } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'

const estado = vi.hoisted(() => ({ tipo: 'RESTAURANT', idioma: 'es', puestos: [] as { role: string; displayName: string }[] }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: { type: estado.tipo } }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ i18n: { language: estado.idioma } }) }))
vi.mock('@/hooks/use-role-config', () => ({ useRoleConfig: () => ({ configs: estado.puestos }) }))

import { useTerminology } from '../use-terminology'

const mesero = (tipo: string, idioma: string, nombreDelServidor: string) => {
  Object.assign(estado, { tipo, idioma, puestos: [{ role: 'WAITER', displayName: nombreDelServidor }] })
  const { term } = renderHook(() => useTerminology()).result.current
  return [term('waiter'), term('waiterPlural')]
}

beforeEach(() => Object.assign(estado, { tipo: 'RESTAURANT', idioma: 'es', puestos: [] }))

// El SERVIDOR manda siempre un nombre por puesto; si el negocio no lo cambió, es el de su giro, en español.
it.each([
  ['RESTAURANT', 'es', 'Mesero', ['Mesero', 'Meseros']],
  ['RESTAURANT', 'en', 'Mesero', ['Waiter', 'Waiters']],
  ['SALON', 'en', 'Especialista', ['Specialist', 'Specialists']],
  ['RETAIL_STORE', 'es', 'Vendedor', ['Vendedor', 'Vendedores']],
])('el nombre de fábrica no tapa la palabra del idioma (%s, %s)', (tipo, idioma, delServidor, esperado) => {
  expect(mesero(tipo, idioma, delServidor)).toEqual(esperado)
})

it.each(['es', 'en'])('un nombre propio del negocio manda en los dos idiomas (%s)', idioma => {
  expect(mesero('RETAIL_STORE', idioma, 'Promotor')).toEqual(['Promotor', 'Promotor'])
})
