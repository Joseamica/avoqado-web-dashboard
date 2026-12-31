import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import i18n from '@/i18n'
import type { PermissionSet } from '@/services/permissionSet.service'

/**
 * Ajustes → Roles y permisos → conjuntos de permisos (hz:1c2e2347:D3): las casillas que se necesitan se prenden y se apagan
 * juntas, como en el editor de puestos («También se activará X» con sus dos botones). El mapa es el del SERVIDOR. Al crear,
 * el guardado lleva el nivel del que partió para que el SERVIDOR sólo rechace lo que el editor deja sin su dependencia.
 */
const ESPERA = { timeout: 15000 }
vi.setConfig({ testTimeout: 60000 })

const DEPS = {
  'orders:merge': ['orders:read', 'tables:read'],
  'payments:refund': ['payments:read'],
}

const h = vi.hoisted(() => ({ update: vi.fn(), create: vi.fn(), hierarchy: vi.fn(), toast: vi.fn() }))

vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ checkModuleAccess: () => false }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: h.toast }) }))
vi.mock('@/services/permissionSet.service', () => ({
  default: { update: (...a: unknown[]) => h.update(...a), create: (...a: unknown[]) => h.create(...a) },
}))
vi.mock('@/services/rolePermission.service', () => ({
  default: {
    getAllRolePermissions: async () => ({ success: true, data: [] }),
    getRoleHierarchyInfo: (...a: unknown[]) => h.hierarchy(...a),
  },
}))

import PermissionSetEditorModal from '../components/PermissionSetEditorModal'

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

function renderEditor(permissionSet?: PermissionSet) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <PermissionSetEditorModal open onClose={() => {}} permissionSet={permissionSet} venueId="v-1" />
    </QueryClientProvider>,
  )
}

async function buscar(texto: string) {
  await userEvent.type(await screen.findByPlaceholderText('Buscar permisos...', {}, ESPERA), texto)
}
const casilla = async (nombre: RegExp) => (await screen.findAllByRole('checkbox', { name: nombre }, ESPERA))[0]

beforeAll(async () => {
  Element.prototype.hasPointerCapture = () => false
  Element.prototype.releasePointerCapture = () => {}
  await i18n.changeLanguage('es')
})

beforeEach(() => {
  for (const f of [h.update, h.create, h.hierarchy, h.toast]) f.mockReset()
  h.hierarchy.mockResolvedValue({ success: true, data: { dependenciasDelEditor: DEPS } })
  h.update.mockResolvedValue({ success: true, data: conjunto([]) })
  h.create.mockResolvedValue({ success: true, data: conjunto([]) })
})

describe('Conjuntos de permisos — dependencias a la vista (hz:1c2e2347:D3)', () => {
  it('marcar una casilla pregunta por lo que necesita y «Activar las dos» guarda las dos', async () => {
    renderEditor(conjunto(['home:read', 'orders:read']))
    await buscar('Fusionar')
    await userEvent.click(await casilla(/Fusionar cuentas/))
    expect(screen.getAllByText('También se activará Ver mesas').length).toBeGreaterThan(0)
    expect(await casilla(/Fusionar cuentas/)).not.toBeChecked()
    await userEvent.click(screen.getAllByRole('button', { name: 'Activar las dos' })[0])
    await waitFor(async () => expect(await casilla(/Fusionar cuentas/)).toBeChecked(), ESPERA)
    await userEvent.click(screen.getByRole('button', { name: 'Guardar Cambios' }))
    await waitFor(() => expect(h.update).toHaveBeenCalled(), ESPERA)
    expect(h.update.mock.calls[0][2].permissions).toEqual(expect.arrayContaining(['orders:merge', 'tables:read']))
  })

  it('«Cancelar» deja todo como estaba', async () => {
    renderEditor(conjunto(['home:read', 'orders:read']))
    await buscar('Fusionar')
    await userEvent.click(await casilla(/Fusionar cuentas/))
    await userEvent.click(screen.getAllByRole('button', { name: 'Cancelar' })[0])
    expect(screen.queryByText('También se activará Ver mesas')).not.toBeInTheDocument()
    expect(await casilla(/Fusionar cuentas/)).not.toBeChecked()
  })

  it('apagar una dependencia avisa y apaga también lo que la necesita', async () => {
    renderEditor(conjunto(['home:read', 'payments:read', 'payments:refund']))
    await buscar('pagos y transacciones')
    await userEvent.click(await casilla(/Ver pagos y transacciones/))
    expect(screen.getAllByText('También se apagará Realizar reembolsos (la necesita)').length).toBeGreaterThan(0)
    await userEvent.click(screen.getAllByRole('button', { name: 'Apagar las dos' })[0])
    await userEvent.click(screen.getByRole('button', { name: 'Guardar Cambios' }))
    await waitFor(() => expect(h.update).toHaveBeenCalled(), ESPERA)
    const guardado = h.update.mock.calls[0][2].permissions as string[]
    expect(guardado).not.toContain('payments:read')
    expect(guardado).not.toContain('payments:refund')
  })

  // Codex r2 #3: antes, tras el error las casillas iban solas y el guardado podía recibir 409 sin haber avisado.
  it('🔴 si la lectura del mapa falla no se edita ni se guarda: sale el aviso con «Reintentar», y al reintentar pregunta como siempre', async () => {
    // La lectura con plazo hace hasta 4 intentos antes de rendirse; los cuatro fallan.
    for (let i = 0; i < 4; i++) h.hierarchy.mockRejectedValueOnce(new Error('sin red'))
    renderEditor(conjunto(['home:read', 'orders:read']))
    const reintentar = await screen.findByRole('button', { name: 'Reintentar' }, ESPERA)
    expect(screen.getByText('No pudimos cargar esta información. Inténtalo de nuevo.')).toBeInTheDocument()
    expect(screen.queryByPlaceholderText('Buscar permisos...')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Guardar Cambios' })).toBeDisabled()

    await userEvent.click(reintentar)
    await buscar('Fusionar')
    await userEvent.click(await casilla(/Fusionar cuentas/))
    expect((await screen.findAllByText('También se activará Ver mesas', {}, ESPERA)).length).toBeGreaterThan(0)
  })

  it('al crear, el guardado dice de qué nivel de fábrica partió (el SERVIDOR pone su lista)', async () => {
    renderEditor()
    await userEvent.type(await screen.findByPlaceholderText('Ej: Líder de Barra', {}, ESPERA), 'Caja nueva')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(h.create).toHaveBeenCalled(), ESPERA)
    const datos = h.create.mock.calls[0][1]
    expect(datos.nivel).toBe('CASHIER')
    expect(datos).not.toHaveProperty('basePermissions')
  })

  // hz:58b9ff48:D2: un conjunto es lista exacta (concede sólo lo marcado), así que cada nivel abre con lo que necesita para
  // funcionar YA marcado y a la vista: «Inicio» llega con «Analítica», «Cobrar después» con «Crear cuentas».
  it.each([
    ['Estándar', 'CASHIER', ['home:read', 'analytics:read', 'tpv-payments:pay-later', 'orders:create']],
    ['Completo', 'ADMIN', ['settings:manage', 'settings:read']],
  ] as const)('🔴 crear con el nivel %s guarda su plantilla con las dependencias marcadas', async (nombre, nivel, deben) => {
    renderEditor()
    await userEvent.type(await screen.findByPlaceholderText('Ej: Líder de Barra', {}, ESPERA), 'Conjunto nuevo')
    await userEvent.click(screen.getByText(nombre))
    await userEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(h.create).toHaveBeenCalled(), ESPERA)
    const datos = h.create.mock.calls[0][1]
    expect(datos.nivel).toBe(nivel)
    expect(datos.permissions).toEqual(expect.arrayContaining([...deben]))
  })

  // Codex r3 #1: sin la sucursal, el SERVIDOR evaluaba el permiso en la de la sesión (otra pestaña en otra sucursal) y daba 403.
  it('🔴 lee el mapa en la sucursal que se está editando, no en la de la sesión', async () => {
    renderEditor(conjunto(['home:read', 'orders:read']))
    await waitFor(() => expect(h.hierarchy).toHaveBeenCalled(), ESPERA)
    expect(h.hierarchy.mock.calls[0][1]).toBe('v-1')
  })

  it('🔴 mientras se lee el mapa no se puede editar ni guardar (Codex r1 #5)', async () => {
    h.hierarchy.mockReturnValue(new Promise(() => {}))
    renderEditor(conjunto(['home:read', 'orders:read']))
    expect(await screen.findByRole('status', {}, ESPERA)).toBeInTheDocument()
    expect(screen.queryByPlaceholderText('Buscar permisos...')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Guardar Cambios' })).toBeDisabled()
  })

  it('una dependencia que no es casilla (no se puede guardar en un conjunto) no se pide (Codex r1 #2)', async () => {
    h.hierarchy.mockResolvedValue({
      success: true,
      data: { dependenciasDelEditor: { ...DEPS, 'payments:refund': ['payments:read', 'tpv-commands:bulk'] } },
    })
    renderEditor(conjunto(['home:read', 'payments:read']))
    await buscar('reembolsos')
    await userEvent.click(await casilla(/Realizar reembolsos/))
    await waitFor(async () => expect(await casilla(/Realizar reembolsos/)).toBeChecked(), ESPERA)
    expect(screen.queryByText(/También se activará/)).not.toBeInTheDocument()
    expect(screen.queryByText(/Necesita/)).not.toBeInTheDocument()
  })
})
