import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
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

const h = vi.hoisted(() => ({ update: vi.fn(), toast: vi.fn(), puestos: vi.fn() }))

vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ checkModuleAccess: () => false }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: h.toast }) }))
// hz:1c2e2347:D3: el editor no abre sin el mapa de dependencias del SERVIDOR; aquí uno vacío (estas pruebas no son de dependencias).
vi.mock('@/services/rolePermission.service', () => ({
  default: {
    getRoleHierarchyInfo: async () => ({ success: true, data: { dependenciasDelEditor: {} } }),
    getAllRolePermissions: () => h.puestos(),
  },
}))
vi.mock('@/services/permissionSet.service', () => ({
  default: { update: (...a: unknown[]) => h.update(...a), create: async () => ({}) },
}))

import PermissionSetEditorModal from '../components/PermissionSetEditorModal'
import { sinHistorialDelEquipo } from '@/lib/permissions/comodines'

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
  await screen.findByPlaceholderText('Buscar permisos...', {}, ESPERA)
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
  h.toast.mockReset()
  h.puestos.mockResolvedValue({ success: true, data: [], aparatosQueEnsenanElContacto: 3 })
  h.update.mockResolvedValue({ success: true, data: conjunto([]) })
})

describe('Conjuntos de permisos — historial de ventas de todo el equipo', () => {
  it('🔴 con la casilla apagada, el guardado lo dice (también si sólo se cambió otra cosa): la lista de este panel es la verdad', async () => {
    const enviado = await guardar(['home:read', 'orders:read'])
    expect(enviado.permissions).not.toContain('orders:read-all')
    expect(enviado.withoutTeamSalesHistory).toBe(true)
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

// hz:4f44541a:D3, Codex r4 #1: con la lista que tenía al abrir, el SERVIDOR sabe si quien guarda la tocó; si no, sólo renombra
// (una pestaña vieja no revive un permiso que el dueño quitó mientras tanto).
describe('Conjuntos de permisos — pestaña vieja', () => {
  it('🔴 manda también la lista con la que se abrió el editor', async () => {
    const enviado = (await guardar(['home:read', 'orders:read'])) as { basePermissions?: string[] }
    expect(enviado.basePermissions).toEqual(['home:read', 'orders:read'])
  })
})

describe('sinHistorialDelEquipo — la marca del guardado', () => {
  const catalogo = ['home:read', 'products:read', 'orders:read', 'orders:read-all', 'orders:create']

  it('🔴 un conjunto que no abría pedidos: al marcar «Ver pedidos» y dejar apagado el historial, lo dice (Codex conjuntos r2 #1)', () => {
    expect(sinHistorialDelEquipo(['products:read', 'orders:read'], catalogo)).toBe(true)
  })

  it('apagada: lo dice', () => {
    expect(sinHistorialDelEquipo(['orders:read'], catalogo)).toBe(true)
  })

  it('prendida, con su nombre o por comodín: no lo dice', () => {
    expect(sinHistorialDelEquipo(['orders:read', 'orders:read-all'], catalogo)).toBe(false)
    expect(sinHistorialDelEquipo(['orders:*'], catalogo)).toBe(false)
    expect(sinHistorialDelEquipo(['*:*'], catalogo)).toBe(false)
  })
})

// hz:828283a6:D8, auditoría r1 #1: sin ninguna casilla marcada, un nombre viejo guardado dejaba guardar un conjunto que no da nada.
describe('Conjuntos de permisos — sólo quedan casillas sin uso', () => {
  it('no se puede guardar vacío, y con algo que sí da acceso lo viejo se conserva', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const { unmount } = render(
      <QueryClientProvider client={qc}>
        <PermissionSetEditorModal open onClose={() => {}} permissionSet={conjunto(['tpv-devices:manage', 'products:*'])} venueId="v-1" />
      </QueryClientProvider>,
    )
    await screen.findByPlaceholderText('Buscar permisos...', {}, ESPERA)
    expect(screen.getByRole('button', { name: 'Guardar Cambios' })).toBeDisabled()
    unmount()
    expect((await guardar(['home:read', 'tpv-devices:manage'])).permissions).toContain('tpv-devices:manage')
  })
})

describe('Conjuntos de permisos — aparatos que siguen enseñando el contacto', () => {
  it('🔴 al apagarlo, el aviso de guardado dice en cuántos; si ya venía apagado o sigue encendido, no', async () => {
    const aviso = async (permisos: string[], apagar = false) => {
      cleanup()
      h.update.mockClear()
      h.toast.mockReset()
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
      render(
        <QueryClientProvider client={qc}>
          <PermissionSetEditorModal open onClose={() => {}} permissionSet={conjunto(permisos)} venueId="v-1" />
        </QueryClientProvider>,
      )
      await userEvent.type(await screen.findByPlaceholderText('Buscar permisos...', {}, ESPERA), 'teléfono y correo')
      const casilla = (await screen.findAllByRole('checkbox', { name: /^Ver teléfono y correo del cliente/ }, ESPERA)).slice(-1)[0]
      if (apagar) await userEvent.click(casilla)
      await userEvent.click(screen.getByRole('button', { name: 'Guardar Cambios' }))
      await waitFor(() => expect(h.toast).toHaveBeenCalled(), ESPERA)
      return h.toast.mock.calls[0][0].description as string | undefined
    }
    expect(await aviso(['home:read', 'customers:view-contact'], true)).toBe(
      'El teléfono y el correo del cliente se siguen viendo en 3 aparatos con una versión anterior de la app.',
    )
    expect(await aviso(['home:read', 'customers:view-contact'])).toBeUndefined()
    expect(await aviso(['home:read'])).toBeUndefined()
  })
  it('🔴 «Guardar» espera a saber cuántos aparatos son; si esa lectura falla, no se queda apagado', async () => {
    let contesta: (v: unknown) => void = () => {}
    const abrir = () => {
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
      render(
        <QueryClientProvider client={qc}>
          <PermissionSetEditorModal open onClose={() => {}} permissionSet={conjunto(['home:read'])} venueId="v-1" />
        </QueryClientProvider>,
      )
      return screen.findByPlaceholderText('Buscar permisos...', {}, ESPERA)
    }
    h.puestos.mockReturnValue(new Promise(r => (contesta = r)))
    await abrir()
    const guardarBoton = () => screen.getByRole('button', { name: 'Guardar Cambios' })
    expect(guardarBoton()).toBeDisabled()
    contesta({ success: true, data: [], aparatosQueEnsenanElContacto: 3 })
    await waitFor(() => expect(guardarBoton()).toBeEnabled(), ESPERA)
    cleanup()
    h.puestos.mockRejectedValue({ response: { status: 403 } })
    await abrir()
    await waitFor(() => expect(guardarBoton()).toBeEnabled(), ESPERA)
  })
  it('🔴 al crear, el «Guardar» del primer paso también espera', async () => {
    let contesta: (v: unknown) => void = () => {}
    h.puestos.mockReturnValue(new Promise(r => (contesta = r)))
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
    render(
      <QueryClientProvider client={qc}>
        <PermissionSetEditorModal open onClose={() => {}} permissionSet={null} venueId="v-1" />
      </QueryClientProvider>,
    )
    await userEvent.type((await screen.findAllByRole('textbox', {}, ESPERA))[0], 'Barra')
    const boton = () => screen.getByRole('button', { name: 'Guardar' })
    expect(boton()).toBeDisabled()
    contesta({ success: true, data: [], aparatosQueEnsenanElContacto: 3 })
    await waitFor(() => expect(boton()).toBeEnabled(), ESPERA)
    await userEvent.click(boton())
    await waitFor(() => expect(h.toast).toHaveBeenCalled(), ESPERA)
    expect(h.toast.mock.calls[0][0].description).toContain('se siguen viendo en 3 aparatos')
  })
})
