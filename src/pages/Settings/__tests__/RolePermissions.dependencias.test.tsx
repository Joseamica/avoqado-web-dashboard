import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import i18n from '@/i18n'
import { StaffRole } from '@/types'
import { PERMISSION_CATEGORIES } from '@/lib/permissions/roleHierarchy'
import { formatPermissionLabel } from '@/lib/permissions/permissionGroups'

/**
 * Ajustes → Roles y permisos con el SERVIDOR de la fase 3 («Permisos como Square», hz:e255fb63:D3): el editor manda sólo
 * las casillas que el dueño tocó (`cambios`) con la `version` que leyó, y enseña las dependencias como Square.
 */
const ESPERA = { timeout: 15000 }
vi.setConfig({ testTimeout: 60000 })

const V1 = '2026-12-01T10:00:00.000Z'
const V2 = '2026-12-01T11:00:00.000Z'
const DEPS = {
  'orders:merge': ['orders:read', 'tables:read'],
  'payments:refund': ['payments:read'],
  'payments:refund-to-cash': ['payments:refund'],
  'tpv:command:bulk': ['tpv:read', 'tpv-commands:bulk'],
}
const TODAS = Object.values(PERMISSION_CATEGORIES).flatMap(c => c.permissions as readonly string[])

const h = vi.hoisted(() => ({
  getAll: vi.fn(),
  hierarchy: vi.fn(),
  update: vi.fn(),
  guardar: vi.fn(),
  borrar: vi.fn(),
  onClose: vi.fn(),
  toast: vi.fn(),
  roleConfig: {
    getDisplayName: (r: string) => r,
    configs: [] as unknown[],
    configQuery: { data: [] as unknown[], dataUpdatedAt: Number.MAX_SAFE_INTEGER },
    updateConfigsAsync: async () => {},
    isUpdating: false,
  },
}))

const auth = { staffInfo: { role: 'OWNER' }, checkFeatureAccess: () => true, checkModuleAccess: () => true }
vi.mock('@/context/AuthContext', () => ({ useAuth: () => auth }))
vi.mock('@/hooks/use-role-config', () => ({ useRoleConfig: () => h.roleConfig, roleConfigQueryKey: (v: string | null) => ['role-config', v] }))
// El nombre que el dueño no tocó se lee justo antes de escribir la Apariencia (Codex r11 #1): sale de la misma simulada.
vi.mock('@/services/role-config.service', async importOriginal => ({
  ...(await importOriginal<object>()),
  default: { getRoleConfigs: (...a: unknown[]) => (h as { leerApariencia?: (...x: unknown[]) => unknown }).leerApariencia?.(...a) ?? Promise.resolve({ configs: h.roleConfig.configs }) },
}))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: h.toast }) }))
vi.mock('@/services/rolePermission.service', () => ({
  default: {
    getAllRolePermissions: (...a: unknown[]) => h.getAll(...a),
    getRoleHierarchyInfo: (...a: unknown[]) => h.hierarchy(...a),
    updateRolePermissions: (...a: unknown[]) => h.update(...a),
    guardarCambios: (...a: unknown[]) => h.guardar(...a),
    deleteRolePermissions: (...a: unknown[]) => h.borrar(...a),
  },
}))

import PermissionEditorModal from '../components/PermissionEditorModal'

type Cambios = { marcar: string[]; desmarcar: string[]; accesoTotal?: boolean }

function puesto(abiertos: string[], extra: Record<string, unknown> = {}) {
  return {
    success: true,
    data: [
      {
        role: StaffRole.MANAGER,
        permissions: abiertos,
        deniedPermissions: [],
        isCustom: true,
        modifiedBy: null,
        modifiedAt: null,
        listaExacta: true,
        admiteCambios: true,
        accesoTotal: false,
        permisosAbiertos: abiertos,
        version: V1,
        ...extra,
      },
    ],
  }
}

function renderEditor(
  qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } }),
  role: StaffRole = StaffRole.MANAGER,
) {
  render(
    <QueryClientProvider client={qc}>
      <PermissionEditorModal open onClose={h.onClose} role={role} venueId="v-1" />
    </QueryClientProvider>,
  )
  return qc
}

async function buscar(texto: string) {
  await userEvent.type(await screen.findByPlaceholderText('Buscar permisos...', {}, ESPERA), texto)
}

const etiqueta = (p: string) => formatPermissionLabel(p, i18n.getFixedT('es', 'settings'))

const casilla = async (nombre: RegExp) => (await screen.findAllByRole('checkbox', { name: nombre }, ESPERA))[0]

async function guardar() {
  await userEvent.click(screen.getByRole('button', { name: 'Guardar Cambios' }))
  await waitFor(() => expect(h.guardar).toHaveBeenCalled(), ESPERA)
  return h.guardar.mock.calls[0] as [string, StaffRole, Cambios, string]
}

beforeAll(async () => {
  Element.prototype.hasPointerCapture = () => false
  Element.prototype.releasePointerCapture = () => {}
  await i18n.changeLanguage('es')
})

const roleConfigDeFabrica = h.roleConfig

beforeEach(() => {
  h.roleConfig = roleConfigDeFabrica
  for (const f of [h.getAll, h.hierarchy, h.update, h.guardar, h.borrar, h.onClose, h.toast]) f.mockReset()
  auth.staffInfo.role = 'OWNER'
  h.hierarchy.mockResolvedValue({ success: true, data: { dependenciasDelEditor: DEPS } })
  h.update.mockResolvedValue({ success: true, data: {} })
  h.guardar.mockResolvedValue({ success: true, data: {} })
  h.borrar.mockResolvedValue({ success: true, data: {} })
})

describe('Roles y permisos — dependencias a la vista', () => {
  it('casilla con dependencia apagada sale en gris con Necesita', async () => {
    h.getAll.mockResolvedValue(puesto(['orders:read']))
    renderEditor()
    await buscar('Fusionar')
    expect(await casilla(/Fusionar cuentas/)).not.toBeChecked()
    expect(screen.getAllByText('Necesita: Ver mesas').length).toBeGreaterThan(0)
  })

  it('activar las dos marca la casilla y su dependencia', async () => {
    h.getAll.mockResolvedValue(puesto(['orders:read']))
    renderEditor()
    await buscar('Fusionar')
    await userEvent.click(await casilla(/Fusionar cuentas/))
    expect(screen.getAllByText('También se activará Ver mesas').length).toBeGreaterThan(0)
    expect(await casilla(/Fusionar cuentas/)).not.toBeChecked()
    await userEvent.click(screen.getAllByRole('button', { name: 'Activar las dos' })[0])
    await waitFor(async () => expect(await casilla(/Fusionar cuentas/)).toBeChecked(), ESPERA)

    const [, , cambios, version] = await guardar()
    expect(cambios.marcar).toEqual(expect.arrayContaining(['orders:merge', 'tables:read']))
    expect(cambios.desmarcar).toEqual([])
    expect(version).toBe(V1)
  })

  it('Cancelar deja todo como estaba', async () => {
    h.getAll.mockResolvedValue(puesto(['orders:read']))
    renderEditor()
    await buscar('Fusionar')
    await userEvent.click(await casilla(/Fusionar cuentas/))
    await userEvent.click(screen.getAllByRole('button', { name: 'Cancelar' })[0])
    expect(screen.queryByText('También se activará Ver mesas')).not.toBeInTheDocument()
    expect(await casilla(/Fusionar cuentas/)).not.toBeChecked()
  })

  it('apagar una dependencia avisa y apaga las que la necesitan', async () => {
    h.getAll.mockResolvedValue(puesto(['payments:read', 'payments:refund']))
    renderEditor()
    await buscar('pagos y transacciones')
    await userEvent.click(await casilla(/Ver pagos y transacciones/))
    expect(screen.getAllByText('También se apagará Realizar reembolsos (la necesita)').length).toBeGreaterThan(0)
    await userEvent.click(screen.getAllByRole('button', { name: 'Apagar las dos' })[0])
    // Con la categoría toda apagada, su lista se pliega (como hoy): basta con que el aviso se fue.
    await waitFor(() => expect(screen.queryByText('También se apagará Realizar reembolsos (la necesita)')).not.toBeInTheDocument(), ESPERA)

    const [, , cambios] = await guardar()
    expect({ ...cambios, desmarcar: [...cambios.desmarcar].sort() }).toEqual({
      marcar: [],
      desmarcar: ['payments:read', 'payments:refund'],
    })
  })

  it('marcar Comandos masivos manda tpv-commands:bulk', async () => {
    h.getAll.mockResolvedValue(puesto(['tpv:read']))
    renderEditor()
    await buscar('masivos')
    await userEvent.click(await casilla(/Enviar comandos masivos/))
    await userEvent.click(screen.getAllByRole('button', { name: 'Activar las dos' })[0])
    const [, , cambios] = await guardar()
    expect(cambios.marcar).toEqual(expect.arrayContaining(['tpv:command:bulk', 'tpv-commands:bulk']))
  })

  it('*:refund pinta Reembolsar marcado', async () => {
    // `permissions` viene sin el comodín abierto; las casillas se pintan con `permisosAbiertos` (r1 #12).
    h.getAll.mockResolvedValue(
      puesto(['payments:read'], { permissions: ['payments:read', '*:refund'], permisosAbiertos: ['payments:read', 'payments:refund'] }),
    )
    renderEditor()
    await buscar('Realizar reembolsos')
    expect(await casilla(/^Realizar reembolsos/)).toBeChecked()
  })
})

describe('Roles y permisos — tu propio puesto y la carga', () => {
  it('en tu propio puesto no se apaga un permiso crítico arrastrado: se bloquea con el aviso de siempre', async () => {
    auth.staffInfo.role = StaffRole.MANAGER
    h.hierarchy.mockResolvedValue({ success: true, data: { dependenciasDelEditor: { 'settings:manage': ['payments:read'] } } })
    h.getAll.mockResolvedValue(puesto(['payments:read', 'settings:manage', 'settings:read', 'teams:read', 'teams:update']))
    renderEditor()
    await buscar('pagos y transacciones')
    await userEvent.click(await casilla(/Ver pagos y transacciones/))
    expect(screen.queryByText(/También se apagará/)).not.toBeInTheDocument()
    expect(await casilla(/Ver pagos y transacciones/)).toBeChecked()
    expect(h.toast).toHaveBeenCalledWith(
      expect.objectContaining({
        description: 'Este es un permiso crítico que no puede ser eliminado de tu propio rol para prevenir auto-bloqueo',
      }),
    )
  })

  it('mientras carga la jerarquía se ve el esqueleto y no las casillas', async () => {
    h.hierarchy.mockReturnValue(new Promise(() => {}))
    h.getAll.mockResolvedValue(puesto(['orders:read']))
    renderEditor()
    await waitFor(() => expect(h.getAll).toHaveBeenCalled(), ESPERA)
    // Deja que la lectura del puesto (que sí contesta) termine: el esqueleto debe seguir por la jerarquía.
    await act(async () => {
      await new Promise(r => setTimeout(r, 100))
    })
    expect(document.querySelector('.h-96.animate-pulse')).not.toBeNull()
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0)
  })
})

describe('Roles y permisos — «Todos los permisos» como el «Acceso completo» de Square', () => {
  it('prendido: todas marcadas y en gris', async () => {
    h.getAll.mockResolvedValue(puesto([...TODAS, 'orders:delete'], { accesoTotal: true }))
    renderEditor()
    await buscar('Realizar reembolsos')
    const c = await casilla(/^Realizar reembolsos/)
    expect(c).toBeChecked()
    expect(c).toBeDisabled()
  })

  it('apagar Todos y guardar manda accesoTotal false sin la lista de casillas', async () => {
    h.getAll.mockResolvedValue(puesto([...TODAS, 'orders:delete'], { accesoTotal: true }))
    renderEditor()
    await userEvent.click(await screen.findByRole('switch', { name: 'Todos los permisos' }, ESPERA))
    expect(screen.getByText('Desde ahora este puesto no recibe solo los permisos nuevos de Avoqado')).toBeInTheDocument()
    expect(screen.queryByText(/Además, este puesto dejará de usar/)).not.toBeInTheDocument()
    const [, , cambios] = await guardar()
    expect(cambios).toEqual({ marcar: [], desmarcar: [], accesoTotal: false })
  })

  it('apagar Todos y quitar una casilla manda sólo esa (y lo que la necesita)', async () => {
    h.getAll.mockResolvedValue(puesto([...TODAS, 'orders:delete'], { accesoTotal: true }))
    renderEditor()
    await userEvent.click(await screen.findByRole('switch', { name: 'Todos los permisos' }, ESPERA))
    await buscar('Realizar reembolsos')
    await userEvent.click(await casilla(/^Realizar reembolsos/))
    await userEvent.click(screen.getAllByRole('button', { name: 'Apagar las dos' })[0])
    const [, , cambios] = await guardar()
    expect({ ...cambios, desmarcar: [...cambios.desmarcar].sort() }).toEqual({
      marcar: [],
      desmarcar: ['payments:refund', 'payments:refund-to-cash'],
      accesoTotal: false,
    })
  })

  it('prenderlo manda accesoTotal true', async () => {
    h.getAll.mockResolvedValue(puesto(['orders:read']))
    renderEditor()
    await userEvent.click(await screen.findByRole('switch', { name: 'Todos los permisos' }, ESPERA))
    const [, , cambios] = await guardar()
    expect(cambios).toEqual({ marcar: [], desmarcar: [], accesoTotal: true })
  })
})

describe('Roles y permisos — errores del SERVIDOR y compatibilidad', () => {
  it('sin admiteCambios manda permissions como hoy', async () => {
    h.getAll.mockResolvedValue(
      puesto(['orders:read'], { admiteCambios: undefined, listaExacta: undefined, permisosAbiertos: undefined, version: undefined }),
    )
    renderEditor()
    await buscar('Fusionar')
    await userEvent.click(await casilla(/Fusionar cuentas/))
    await userEvent.click(screen.getByRole('button', { name: 'Guardar Cambios' }))
    await waitFor(() => expect(h.update).toHaveBeenCalled(), ESPERA)
    expect(h.guardar).not.toHaveBeenCalled()
    expect((h.update.mock.calls[0] as unknown[])[2]).toContain('orders:merge')
  })

  it('sin dependenciasDelEditor también manda permissions como hoy', async () => {
    h.hierarchy.mockResolvedValue({ success: true, data: {} })
    h.getAll.mockResolvedValue(puesto(['orders:read']))
    renderEditor()
    await buscar('Fusionar')
    await userEvent.click(await casilla(/Fusionar cuentas/))
    await userEvent.click(screen.getByRole('button', { name: 'Guardar Cambios' }))
    await waitFor(() => expect(h.update).toHaveBeenCalled(), ESPERA)
    expect(h.guardar).not.toHaveBeenCalled()
  })

  it('409 enseña Recargar', async () => {
    h.getAll.mockResolvedValue(puesto(['orders:read', 'tables:read']))
    h.guardar.mockRejectedValue({
      response: {
        status: 409,
        data: { message: 'Recarga la página: los permisos cambiaron desde que la abriste.', code: 'EDITOR_DESACTUALIZADO' },
      },
    })
    renderEditor()
    await buscar('Fusionar')
    await userEvent.click(await casilla(/Fusionar cuentas/))
    await guardar()
    expect(await screen.findByText('Recarga la página: los permisos cambiaron desde que la abriste.', {}, ESPERA)).toBeInTheDocument()
    h.getAll.mockResolvedValue(puesto(['orders:read', 'tables:read'], { version: V2 }))
    await userEvent.click(screen.getByRole('button', { name: 'Recargar' }))
    await waitFor(() => expect(h.getAll).toHaveBeenCalledTimes(2), ESPERA)
    // También relee las dependencias: pudieron cambiar con el SERVIDOR.
    await waitFor(() => expect(h.hierarchy).toHaveBeenCalledTimes(2), ESPERA)
    await waitFor(() =>
      expect(screen.queryByText('Recarga la página: los permisos cambiaron desde que la abriste.')).not.toBeInTheDocument(),
    )
    expect(await casilla(/Fusionar cuentas/)).not.toBeChecked()
  })

  it('400 PERMISO_NECESARIO: «Apagar las dos» manda también el que obliga, aunque no tenga casilla', async () => {
    h.getAll.mockResolvedValue(puesto(['payments:read']))
    const mensaje = 'No se puede quitar «payments:read»: lo necesita «payments:hidden». Quita las dos.'
    h.guardar.mockRejectedValueOnce({ response: { status: 400, data: { message: mensaje, code: 'PERMISO_NECESARIO' } } })
    renderEditor()
    await buscar('pagos y transacciones')
    await userEvent.click(await casilla(/Ver pagos y transacciones/))
    await guardar()
    expect(await screen.findByText(mensaje, {}, ESPERA)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Apagar las dos' }))
    await waitFor(() => expect(h.guardar).toHaveBeenCalledTimes(2), ESPERA)
    const [, , cambios, version] = h.guardar.mock.calls[1] as [string, StaffRole, Cambios, string]
    expect([...cambios.desmarcar].sort()).toEqual(['payments:hidden', 'payments:read'])
    expect(version).toBe(V1)
  })

  it('400 PERMISO_NECESARIO con details: el aviso usa los nombres del editor y «Apagar las dos» manda details.loNecesita', async () => {
    h.getAll.mockResolvedValue(puesto(['payments:read']))
    // El texto del servidor nombra otra clave: debe ganar `details`.
    const message = 'No se puede quitar «payments:read»: lo necesita «otra:clave». Quita las dos.'
    h.guardar.mockRejectedValueOnce({
      response: {
        status: 400,
        data: { message, code: 'PERMISO_NECESARIO', details: { permiso: 'payments:read', loNecesita: 'payments:hidden' } },
      },
    })
    renderEditor()
    await buscar('pagos y transacciones')
    await userEvent.click(await casilla(/Ver pagos y transacciones/))
    await guardar()
    // Los nombres salen de `formatPermissionLabel`, como en el resto del editor.
    const texto = `No se puede quitar «Ver pagos y transacciones»: lo necesita «${etiqueta('payments:hidden')}». Quita las dos.`
    expect(await screen.findByText(texto, {}, ESPERA)).toBeInTheDocument()
    expect(screen.queryByText(message)).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Apagar las dos' }))
    await waitFor(() => expect(h.guardar).toHaveBeenCalledTimes(2), ESPERA)
    const [, , cambios] = h.guardar.mock.calls[1] as [string, StaffRole, Cambios, string]
    expect([...cambios.desmarcar].sort()).toEqual(['payments:hidden', 'payments:read'])
  })

  it('Restablecer manda la versión del momento en que se abrió la confirmación', async () => {
    h.getAll.mockResolvedValue(puesto(['orders:read']))
    const qc = renderEditor()
    await userEvent.click(await screen.findByRole('button', { name: 'Revertir a Predeterminados' }, ESPERA))
    const dialogo = (await screen.findByText('¿Revertir MANAGER a Predeterminados?', {}, ESPERA)).closest('[role="dialog"]') as HTMLElement
    // La lista se recarga en segundo plano con otra versión mientras la confirmación está abierta.
    h.getAll.mockResolvedValue(puesto(['orders:read'], { version: V2 }))
    await qc.invalidateQueries({ queryKey: ['rolePermissions', 'v-1'] })
    await waitFor(() => expect(h.getAll).toHaveBeenCalledTimes(2), ESPERA)
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Revertir a Predeterminados' }))
    await waitFor(() => expect(h.borrar).toHaveBeenCalled(), ESPERA)
    expect(h.borrar.mock.calls[0]).toEqual(['v-1', StaffRole.MANAGER, V1])
  })
})

describe('Roles y permisos — ronda final (Codex f3 r1 #3 #4 #5 y revisión)', () => {
  it('un borrador abierto en el modo viejo sigue en el modo viejo aunque la lectura cambie al nuevo: el 409 enseña Recargar', async () => {
    const viejo = { admiteCambios: undefined, listaExacta: undefined, permisosAbiertos: undefined, version: undefined }
    h.getAll.mockResolvedValue(puesto(['orders:read', 'tables:read'], viejo))
    h.update.mockRejectedValue({
      response: {
        status: 409,
        data: { message: 'Recarga la página: este puesto ya se guarda con su lista exacta.', code: 'PUESTO_CON_LISTA_EXACTA' },
      },
    })
    const qc = renderEditor()
    await buscar('Fusionar')
    await userEvent.click(await casilla(/Fusionar cuentas/))
    expect(await casilla(/Fusionar cuentas/)).toBeChecked()
    // El corte llega con la pestaña abierta: la lectura se refresca en segundo plano con el formato nuevo.
    h.getAll.mockResolvedValue(puesto(['orders:read', 'tables:read']))
    await qc.invalidateQueries({ queryKey: ['rolePermissions', 'v-1'] })
    await waitFor(() => expect(h.getAll).toHaveBeenCalledTimes(2), ESPERA)
    await userEvent.click(screen.getByRole('button', { name: 'Guardar Cambios' }))
    await waitFor(() => expect(h.update).toHaveBeenCalled(), ESPERA)
    expect(h.guardar).not.toHaveBeenCalled()
    expect(await screen.findByText('Recarga la página: este puesto ya se guarda con su lista exacta.', {}, ESPERA)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Recargar' })).toBeInTheDocument()
  })

  it('un 400 que pide recargar («Falta la versión…») también enseña Recargar', async () => {
    h.getAll.mockResolvedValue(puesto(['orders:read', 'tables:read']))
    // La forma real del SERVIDOR: `{ error, code: 'CAMBIOS_INVALIDOS' }`, sin `message`.
    h.guardar.mockRejectedValue({
      response: { status: 400, data: { error: 'Falta la versión que se leyó; recarga la página', code: 'CAMBIOS_INVALIDOS' } },
    })
    renderEditor()
    await buscar('Fusionar')
    await userEvent.click(await casilla(/Fusionar cuentas/))
    await guardar()
    expect(await screen.findByText('Falta la versión que se leyó; recarga la página', {}, ESPERA)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Recargar' })).toBeInTheDocument()
  })

  it('casilla MARCADA con su dependencia apagada: «Necesita» y «Activar» prende la dependencia', async () => {
    h.getAll.mockResolvedValue(puesto(['tpv:read', 'tpv:command:bulk']))
    renderEditor()
    await buscar('masivos')
    expect(await casilla(/Enviar comandos masivos/)).toBeChecked()
    expect(screen.getAllByText(`Necesita: ${etiqueta('tpv-commands:bulk')}`).length).toBeGreaterThan(0)
    await userEvent.click(screen.getAllByRole('button', { name: 'Activar' })[0])
    await waitFor(() => expect(screen.queryByText(`Necesita: ${etiqueta('tpv-commands:bulk')}`)).not.toBeInTheDocument(), ESPERA)
    const [, , cambios] = await guardar()
    expect(cambios).toEqual({ marcar: ['tpv-commands:bulk'], desmarcar: [] })
  })

  it('SUPERADMIN tras el corte: sólo lectura, con el aviso y sin Restablecer', async () => {
    const base = puesto(['orders:read'])
    h.getAll.mockResolvedValue({
      success: true,
      data: [...base.data, { ...base.data[0], role: StaffRole.SUPERADMIN, admiteCambios: false, listaExacta: true, accesoTotal: true }],
    })
    renderEditor(undefined, StaffRole.SUPERADMIN)
    expect(await screen.findByText('Este puesto no se edita desde «Roles y permisos».', {}, ESPERA)).toBeInTheDocument()
    expect(screen.getByRole('switch', { name: 'Todos los permisos' })).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Revertir a Predeterminados' })).not.toBeInTheDocument()
    await buscar('Fusionar')
    expect(await casilla(/Fusionar cuentas/)).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Guardar Cambios' })).toBeDisabled()
  })

  it('400 PUESTO_NO_EDITABLE: enseña el texto del servidor sin «Recargar» y deja el editor en sólo lectura', async () => {
    h.getAll.mockResolvedValue(puesto(['orders:read', 'tables:read']))
    h.guardar.mockRejectedValue({
      response: { status: 400, data: { message: 'Este puesto no se edita desde «Roles y permisos».', code: 'PUESTO_NO_EDITABLE' } },
    })
    renderEditor()
    await buscar('Fusionar')
    await userEvent.click(await casilla(/Fusionar cuentas/))
    await guardar()
    expect(await screen.findByText('Este puesto no se edita desde «Roles y permisos».', {}, ESPERA)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Recargar' })).not.toBeInTheDocument()
    expect(await casilla(/Fusionar cuentas/)).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Guardar Cambios' })).toBeDisabled()
  })

  it('Restablecer en el modo nuevo dice que el puesto ya no recibe solo los permisos nuevos', async () => {
    h.getAll.mockResolvedValue(puesto(['orders:read']))
    renderEditor()
    await userEvent.click(await screen.findByRole('button', { name: 'Revertir a Predeterminados' }, ESPERA))
    expect(
      await screen.findByText(
        'Este puesto se guardará con los permisos predeterminados de Avoqado y desde ahora no recibe solo los permisos nuevos de Avoqado. Esta acción no se puede deshacer.',
        {},
        ESPERA,
      ),
    ).toBeInTheDocument()
  })

  it('un 400 CAMBIOS_INVALIDOS que no pide recargar no enseña «Recargar»', async () => {
    h.getAll.mockResolvedValue(puesto(['orders:read', 'tables:read']))
    h.guardar.mockRejectedValue({ response: { status: 400, data: { error: 'Puesto inválido', code: 'CAMBIOS_INVALIDOS' } } })
    renderEditor()
    await buscar('Fusionar')
    await userEvent.click(await casilla(/Fusionar cuentas/))
    await guardar()
    await waitFor(() => expect(h.toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'Puesto inválido' })), ESPERA)
    expect(screen.queryByRole('button', { name: 'Recargar' })).not.toBeInTheDocument()
  })
})

describe('Roles y permisos — la apariencia llega tarde (Codex f3 r2 #3)', () => {
  const ENCARGADO = {
    role: StaffRole.MANAGER,
    displayName: 'Encargado',
    description: '',
    color: '#22C55E',
    isActive: true,
    showAsSeller: true,
  }

  function montar() {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
    const ui = () => (
      <QueryClientProvider client={qc}>
        <PermissionEditorModal open onClose={h.onClose} role={StaffRole.MANAGER} venueId="v-1" />
      </QueryClientProvider>
    )
    const { rerender } = render(ui())
    return {
      llegaLaApariencia: (config: typeof ENCARGADO = ENCARGADO, updateConfigsAsync = roleConfigDeFabrica.updateConfigsAsync) => {
        h.roleConfig = { ...roleConfigDeFabrica, configs: [config], configQuery: { data: [config], dataUpdatedAt: Number.MAX_SAFE_INTEGER }, updateConfigsAsync }
        act(() => rerender(ui()))
      },
    }
  }

  it('no borra el borrador ni apaga «Guardar Cambios»; llena la apariencia que nadie tocó', async () => {
    h.getAll.mockResolvedValue(puesto(['orders:read', 'tables:read']))
    const { llegaLaApariencia } = montar()
    await buscar('Fusionar')
    await userEvent.click(await casilla(/Fusionar cuentas/))
    expect(await casilla(/Fusionar cuentas/)).toBeChecked()

    llegaLaApariencia()

    expect(await screen.findByText('Encargado', {}, ESPERA)).toBeInTheDocument()
    expect(await casilla(/Fusionar cuentas/)).toBeChecked()
    expect(screen.getByRole('button', { name: 'Guardar Cambios' })).toBeEnabled()
    const [, , cambios] = await guardar()
    expect(cambios.marcar).toContain('orders:merge')
    expect(cambios.desmarcar).toEqual([])
  })

  it('no pisa el nombre que el dueño ya escribió', async () => {
    h.getAll.mockResolvedValue(puesto(['orders:read']))
    const { llegaLaApariencia } = montar()
    await userEvent.click(await screen.findByRole('button', { name: /Apariencia/ }, ESPERA))
    const nombre = await screen.findByLabelText('Nombre a Mostrar', {}, ESPERA)
    await userEvent.clear(nombre)
    await userEvent.type(nombre, 'Jefa de piso')

    llegaLaApariencia()

    await waitFor(() => expect(screen.getByLabelText('Nombre a Mostrar')).toHaveValue('Jefa de piso'), ESPERA)
    expect(screen.getByRole('button', { name: 'Guardar Cambios' })).toBeEnabled()
  })

  it('se conserva campo por campo: el nombre que el dueño escribió se queda, «vendedor» apagado en el servidor llega apagado (Codex f3 r3, regresión 1)', async () => {
    h.getAll.mockResolvedValue(puesto(['orders:read']))
    const { llegaLaApariencia } = montar()
    await userEvent.click(await screen.findByRole('button', { name: /Apariencia/ }, ESPERA))
    const nombre = await screen.findByLabelText('Nombre a Mostrar', {}, ESPERA)
    await userEvent.clear(nombre)
    await userEvent.type(nombre, 'Jefa de piso')
    expect(screen.getByRole('switch', { name: 'Aparece como vendedor en el punto de venta' })).toBeChecked()

    const updateConfigsAsync = vi.fn(async () => {})
    llegaLaApariencia({ ...ENCARGADO, showAsSeller: false }, updateConfigsAsync)

    await waitFor(
      () => expect(screen.getByRole('switch', { name: 'Aparece como vendedor en el punto de venta' })).not.toBeChecked(),
      ESPERA,
    )
    expect(screen.getByLabelText('Nombre a Mostrar')).toHaveValue('Jefa de piso')

    await userEvent.click(screen.getByRole('button', { name: 'Guardar Cambios' }))
    await waitFor(() => expect(updateConfigsAsync).toHaveBeenCalled(), ESPERA)
    expect(updateConfigsAsync).toHaveBeenCalledWith([expect.objectContaining({ role: StaffRole.MANAGER, displayName: 'Jefa de piso' })])
    // Lo que el dueño no tocó no viaja: el SERVIDOR conserva «vendedor» apagado y su color (Codex r10 #2).
    const enviado = (updateConfigsAsync.mock.calls[0] as unknown as [Array<Record<string, unknown>>])[0][0]
    expect(enviado).not.toHaveProperty('showAsSeller')
    expect(enviado).not.toHaveProperty('color')
  })
})
