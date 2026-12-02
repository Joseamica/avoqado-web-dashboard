import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import i18n from '@/i18n'
import type { PermissionSet } from '@/services/permissionSet.service'

/**
 * Ajustes → Roles y permisos → conjuntos de permisos: «Ver el historial de ventas de todo el equipo» (`orders:read-all`).
 * Un conjunto reemplaza al rol y el SERVIDOR conserva ese permiso salvo que se quite A PROPÓSITO (un panel que no lo conoce
 * lo guardaría sin él). Este panel sí lo conoce, así que al guardar dice si la casilla quedó apagada.
 */
const ESPERA = { timeout: 15000 }
vi.setConfig({ testTimeout: 60000 })

const h = vi.hoisted(() => ({ update: vi.fn() }))

vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ checkModuleAccess: () => false }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: () => {} }) }))
vi.mock('@/services/permissionSet.service', () => ({
  default: { update: (...a: unknown[]) => h.update(...a), create: async () => ({}) },
}))

import PermissionSetEditorModal from '../components/PermissionSetEditorModal'
import { quitoElHistorialDelEquipo } from '@/lib/permissions/comodines'

const conjunto = (permissions: string[]): PermissionSet => ({
  id: 'ps-1',
  venueId: 'v-1',
  name: 'Caja',
  description: null,
  permissions,
  color: null,
  createdBy: null,
  createdAt: '2026-11-01T00:00:00.000Z',
  updatedAt: '2026-11-01T00:00:00.000Z',
  _count: { staffVenues: 0 },
})

async function guardar(permissions: string[]) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <PermissionSetEditorModal open onClose={() => {}} permissionSet={conjunto(permissions)} venueId="v-1" />
    </QueryClientProvider>,
  )
  await screen.findAllByRole('checkbox', {}, ESPERA)
  await userEvent.click(screen.getByRole('button', { name: 'Guardar Cambios' }))
  await waitFor(() => expect(h.update).toHaveBeenCalled(), ESPERA)
  return h.update.mock.calls[0][2] as { permissions: string[]; withoutTeamSalesHistory?: boolean }
}

beforeAll(async () => {
  Element.prototype.hasPointerCapture = () => false
  Element.prototype.releasePointerCapture = () => {}
  await i18n.changeLanguage('es')
})

beforeEach(() => {
  h.update.mockReset()
  h.update.mockResolvedValue({ success: true, data: conjunto([]) })
})

describe('Conjuntos de permisos — historial de ventas de todo el equipo', () => {
  it('un conjunto que ya venía sin el permiso no manda la marca: el SERVIDOR lo deja como lo tiene guardado', async () => {
    const enviado = await guardar(['home:read', 'orders:read'])
    expect(enviado.permissions).not.toContain('orders:read-all')
    expect(enviado.withoutTeamSalesHistory).toBe(false)
  })

  it('con la casilla prendida no lo marca como quitado', async () => {
    const enviado = await guardar(['home:read', 'orders:read', 'orders:read-all'])
    expect(enviado.permissions).toContain('orders:read-all')
    expect(enviado.withoutTeamSalesHistory).toBe(false)
  })

  it('si lo concede un comodín tampoco lo marca como quitado', async () => {
    const enviado = await guardar(['home:read', 'orders:*'])
    expect(enviado.withoutTeamSalesHistory).toBe(false)
  })
})

describe('quitoElHistorialDelEquipo — cuándo el guardado dice «lo quité a propósito»', () => {
  const catalogo = ['home:read', 'orders:read', 'orders:read-all', 'orders:create']

  it('🔴 al EDITAR: lo traía prendido y quedó apagado', () => {
    expect(quitoElHistorialDelEquipo(['orders:read', 'orders:read-all'], ['orders:read'], catalogo)).toBe(true)
    expect(quitoElHistorialDelEquipo(['orders:*'], ['orders:read'], catalogo)).toBe(true)
  })

  it('🔴 al EDITAR: si ya venía apagado no dice nada (una pestaña abierta antes de la migración no borra lo que ésta agregó)', () => {
    expect(quitoElHistorialDelEquipo(['orders:read'], ['orders:read'], catalogo)).toBe(false)
  })

  it('al EDITAR: si sigue prendido (con su nombre o por comodín) no dice nada', () => {
    expect(quitoElHistorialDelEquipo(['orders:read', 'orders:read-all'], ['orders:read', 'orders:read-all'], catalogo)).toBe(false)
    expect(quitoElHistorialDelEquipo(['orders:read'], ['*:*'], catalogo)).toBe(false)
  })

  it('al CREAR: lo dice si la casilla quedó apagada', () => {
    expect(quitoElHistorialDelEquipo(null, ['orders:read'], catalogo)).toBe(true)
    expect(quitoElHistorialDelEquipo(null, ['orders:read', 'orders:read-all'], catalogo)).toBe(false)
    expect(quitoElHistorialDelEquipo(null, ['orders:*'], catalogo)).toBe(false)
  })
})
