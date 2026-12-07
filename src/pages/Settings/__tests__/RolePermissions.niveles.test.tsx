import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query'
import i18n from '@/i18n'
import { StaffRole } from '@/types'
import { PERMISSION_CATEGORIES } from '@/lib/permissions/roleHierarchy'
import { DEPENDENCIAS_DEL_EDITOR } from '@/lib/permissions/__fixtures__/dependenciasDelEditor.fixture'
import { casillasDelNivel, aplicarNivel, CASILLAS_DE_DINERO } from '@/lib/permissions/nivelesDePermisos'
import { cambiosDelRol } from '@/lib/permissions/cambiosDelRol'
import { formatPermissionLabel } from '@/lib/permissions/permissionGroups'
import { DEFAULT_PERMISSIONS } from '@/lib/permissions/defaultPermissions'
import { resolvePermissions } from '@/lib/permissions/permissionDependencies'
import { expandirComodines } from '@/lib/permissions/comodines'

/**
 * Roles y permisos con niveles (D12, hz:1d10e3f9:D12) sobre el SERVIDOR de la fase 3 («Permisos como Square», hz:e255fb63:D3): el editor manda sólo
 * las casillas que el dueño tocó (`cambios`) con la `version` que leyó, y enseña las dependencias como Square.
 */
const ESPERA = { timeout: 15000 }
vi.setConfig({ testTimeout: 60000 })

const V1 = '2026-12-01T10:00:00.000Z'
const V2 = '2026-12-01T11:00:00.000Z'
const DEPS = DEPENDENCIAS_DEL_EDITOR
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
    // dataUpdatedAt: una lectura de la Apariencia que terminó después de abrir el editor y de la última escritura.
    configQuery: { data: [], dataUpdatedAt: Number.MAX_SAFE_INTEGER } as { data: unknown; isFetching?: boolean; isStale?: boolean; dataUpdatedAt?: number; refetch?: () => unknown },
    updateConfigsAsync: async (_c?: unknown[]): Promise<unknown> => undefined,
    isUpdating: false,
  },
}))

const auth = { staffInfo: { role: 'OWNER' }, checkFeatureAccess: (_f: string) => true, checkModuleAccess: () => true }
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
        staffCount: 3,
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

// Vuelve a pintar el último editor (p. ej. tras cambiar lo que devuelve `useRoleConfig`).
let volverAPintar = () => {}

function renderEditor(
  qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } }),
  role: StaffRole = StaffRole.MANAGER,
) {
  const editor = () => (
    <QueryClientProvider client={qc}>
      <PermissionEditorModal open onClose={h.onClose} role={role} venueId="v-1" />
    </QueryClientProvider>
  )
  const r = render(editor())
  volverAPintar = () => r.rerender(editor())
  return qc
}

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
  auth.checkFeatureAccess = () => true
  h.hierarchy.mockResolvedValue({ success: true, data: { dependenciasDelEditor: DEPS } })
  h.update.mockResolvedValue({ success: true, data: {} })
  h.guardar.mockResolvedValue({ success: true, data: {} })
  h.borrar.mockResolvedValue({ success: true, data: {} })
})

const nivelesDeFabrica = (n: 'basico' | 'ampliado' | 'completo') => [...casillasDelNivel(n)]
const radio = (n: string) => screen.getByTestId(`nivel-${n}`)

describe('Roles y permisos — niveles', () => {
  it('lo que no es ningún nivel sale «Personalizado» y dice a cuál se parece', async () => {
    h.getAll.mockResolvedValue(puesto([...nivelesDeFabrica('basico'), 'payments:refund', 'payments:read']))
    renderEditor()
    expect(await screen.findByTestId('nivel-personalizado', {}, ESPERA)).toHaveTextContent(
      /Personalizado\..*Básico: le sobran 1 casillas y le faltan 0/,
    )
  })

  it('subir a Ampliado marca las casillas al momento, dice el dinero que se prendió y guarda lo que se ve', async () => {
    h.getAll.mockResolvedValue(puesto(nivelesDeFabrica('basico')))
    renderEditor()
    await userEvent.click(await screen.findByTestId('nivel-ampliado', {}, ESPERA))
    await waitFor(() => expect(radio('ampliado')).toHaveAttribute('aria-checked', 'true'), ESPERA)
    expect(screen.getByTestId('nota-de-nivel')).toHaveTextContent(/Dinero que se prendió:.*Realizar reembolsos/)
    expect(h.guardar).not.toHaveBeenCalled()

    const [, , cambios, version] = await guardar()
    expect(cambios.desmarcar).toEqual([])
    expect(cambios.marcar).toEqual(expect.arrayContaining(['payments:refund', 'orders:comp', 'orders:void']))
    expect(version).toBe(V1)
  })

  it('bajar a Básico quita las casillas al momento y manda lo quitado', async () => {
    h.getAll.mockResolvedValue(puesto(nivelesDeFabrica('ampliado')))
    renderEditor()
    expect(await screen.findByTestId('nivel-ampliado', {}, ESPERA)).toHaveAttribute('aria-checked', 'true')
    await userEvent.click(radio('basico'))
    await waitFor(() => expect(radio('basico')).toHaveAttribute('aria-checked', 'true'), ESPERA)
    expect(screen.getByTestId('nota-de-nivel')).not.toHaveTextContent('Dinero que se prendió')
    const [, , cambios] = await guardar()
    expect(cambios.marcar).toEqual([])
    expect(cambios.desmarcar).toEqual(expect.arrayContaining(['payments:refund', 'orders:comp']))
  })

  it('tocar el nivel que ya tiene dice «Ya tiene ese nivel» y no cambia nada', async () => {
    h.getAll.mockResolvedValue(puesto(nivelesDeFabrica('basico')))
    renderEditor()
    await userEvent.click(await screen.findByTestId('nivel-basico', {}, ESPERA))
    expect(await screen.findByTestId('nota-de-nivel')).toHaveTextContent('Ya tiene ese nivel.')
    expect(screen.getByRole('button', { name: 'Guardar Cambios' })).toBeDisabled()
  })

  it('prender y apagar «Todos los permisos» no deja lo oculto que el interruptor marcó: Guardar no escribe nada (Codex r5 #2)', async () => {
    h.getAll.mockResolvedValue(puesto(nivelesDeFabrica('basico')))
    renderEditor()
    const todos = await screen.findByRole('switch', { name: 'Todos los permisos' }, ESPERA)
    await userEvent.click(todos)
    await userEvent.click(todos)
    await waitFor(() => expect(radio('basico')).toHaveAttribute('aria-checked', 'true'), ESPERA)
    await userEvent.click(screen.getByRole('button', { name: 'Guardar Cambios' }))
    await waitFor(() => expect(h.onClose).toHaveBeenCalled(), ESPERA)
    expect(h.guardar).not.toHaveBeenCalled()
  })

  it('«Ya tiene ese nivel» sólo sale si el nivel que se ve en pantalla es el tocado (Codex r5 #7)', async () => {
    h.getAll.mockResolvedValue(puesto(nivelesDeFabrica('completo')))
    renderEditor()
    await userEvent.click(await screen.findByTestId('nivel-completo', {}, ESPERA))
    const nota = await screen.findByTestId('nota-de-nivel')
    const marcado = radio('completo').getAttribute('aria-checked') === 'true'
    expect(nota.textContent?.includes('Ya tiene ese nivel.')).toBe(marcado)
  })

  it('mientras dice «Guardando…» la confirmación «También se apagarán…» no se puede aceptar (Codex r6 #1)', async () => {
    let terminar: (v: unknown) => void = () => {}
    h.guardar.mockImplementation(() => new Promise(r => (terminar = r)))
    h.getAll.mockResolvedValue(puesto(nivelesDeFabrica('basico')))
    renderEditor()
    await userEvent.click(await screen.findByTestId('nivel-ampliado', {}, ESPERA))
    await userEvent.click((await screen.findAllByText('Pagos', {}, ESPERA))[0])
    await userEvent.click(await casilla(/^Ver pagos y transacciones$/))
    const aviso = (await screen.findAllByRole('status')).find(e => /También se apagar/.test(e.textContent ?? ''))!
    await userEvent.click(screen.getByRole('button', { name: 'Guardar Cambios' }))
    await waitFor(() => expect(h.guardar).toHaveBeenCalled(), ESPERA)
    expect(within(aviso).getByRole('button', { name: /^Apagar/ })).toBeDisabled()
    await act(async () => terminar({ success: true, data: {} }))
  })

  it('«Confirmar entrega externa» cuenta como dinero en la nota de Ampliado (Codex r6 #4)', async () => {
    h.getAll.mockResolvedValue(puesto(nivelesDeFabrica('basico')))
    renderEditor()
    await userEvent.click(await screen.findByTestId('nivel-ampliado', {}, ESPERA))
    const nota = await screen.findByTestId('nota-de-nivel')
    expect(nota.textContent).toMatch(/Confirmar entrega externa/)
  })

  it('Básico → Ampliado → Básico en pantalla reemplaza lo de Ampliado y no guarda reembolsos (Codex r4 #1)', async () => {
    h.getAll.mockResolvedValue(puesto(nivelesDeFabrica('basico')))
    renderEditor()
    await userEvent.click(await screen.findByTestId('nivel-ampliado', {}, ESPERA))
    await waitFor(() => expect(radio('ampliado')).toHaveAttribute('aria-checked', 'true'), ESPERA)
    await userEvent.click(radio('basico'))
    await waitFor(() => expect(radio('basico')).toHaveAttribute('aria-checked', 'true'), ESPERA)
    await userEvent.click(screen.getByRole('button', { name: 'Guardar Cambios' }))
    await waitFor(() => expect(h.onClose).toHaveBeenCalled(), ESPERA)
    expect(h.guardar).not.toHaveBeenCalled()
  })

  it('en su propio puesto el selector está apagado y lo explica', async () => {
    auth.staffInfo.role = StaffRole.MANAGER
    h.getAll.mockResolvedValue(puesto(nivelesDeFabrica('basico')))
    renderEditor()
    expect(await screen.findByText(/No puedes cambiar el nivel de tu propio puesto/, {}, ESPERA)).toBeInTheDocument()
    expect(radio('ampliado')).toBeDisabled()
  })

  it('tras un 409 el selector se apaga hasta recargar', async () => {
    h.getAll.mockResolvedValue(puesto(nivelesDeFabrica('basico')))
    h.guardar.mockRejectedValue({
      response: { status: 409, data: { code: 'EDITOR_DESACTUALIZADO', message: 'Otra persona cambió este puesto.' } },
    })
    renderEditor()
    await userEvent.click(await screen.findByTestId('nivel-ampliado', {}, ESPERA))
    await guardar()
    expect(await screen.findByText('Otra persona cambió este puesto.', {}, ESPERA)).toBeInTheDocument()
    expect(radio('completo')).toBeDisabled()
    expect(screen.getByText('Resuelve primero el aviso de arriba.')).toBeInTheDocument()
  })

  it('un nivel no se aplica a una casilla que quien edita no puede conceder', async () => {
    auth.staffInfo.role = StaffRole.OWNER
    h.getAll.mockResolvedValue(puesto(nivelesDeFabrica('basico')))
    renderEditor()
    await userEvent.click(await screen.findByTestId('nivel-completo', {}, ESPERA))
    const [, , cambios] = await guardar()
    // Lo que el DUEÑO de fábrica no posee jamás viaja en `marcar`.
    expect(cambios.marcar).not.toContain('billing:subscriptions:manage')
  })
})

describe('Roles y permisos — categoría anidada y su interruptor', () => {
  it('lo avanzado cuelga de lo básico y la casilla del padre sale «a medias»', async () => {
    h.getAll.mockResolvedValue(puesto(['orders:read', 'orders:create']))
    renderEditor()
    await userEvent.click((await screen.findAllByText('Órdenes', {}, ESPERA))[0])
    const padre = await casilla(/^Ver pedidos$/)
    expect(padre).toHaveAttribute('data-state', 'indeterminate')
  })

  it('tocar el padre a medias apaga el padre y lo que cuelga', async () => {
    h.getAll.mockResolvedValue(puesto(['orders:read', 'orders:create']))
    renderEditor()
    await userEvent.click((await screen.findAllByText('Órdenes', {}, ESPERA))[0])
    await userEvent.click(await casilla(/^Ver pedidos$/))
    const avisos = screen.queryAllByRole('button', { name: 'Apagar las dos' })
    if (avisos.length) await userEvent.click(avisos[0])
    const [, , cambios] = await guardar()
    expect(cambios.marcar).toEqual([])
    expect(cambios.desmarcar).toEqual(expect.arrayContaining(['orders:read', 'orders:create']))
  })

  it('el interruptor de una categoría a medias APAGA, no completa (Pagos)', async () => {
    h.getAll.mockResolvedValue(puesto(['payments:read', 'payments:create']))
    renderEditor()
    await userEvent.click((await screen.findAllByText('Pagos', {}, ESPERA))[0])
    await userEvent.click(await screen.findByRole('switch', { name: 'Deseleccionar Todo' }))
    const avisos = screen.queryAllByRole('button', { name: /Apagar las dos|Aplicar/ })
    if (avisos.length) await userEvent.click(avisos[0])
    const [, , cambios] = await guardar()
    expect(cambios.marcar).toEqual([])
    expect(cambios.desmarcar).toEqual(expect.arrayContaining(['payments:read', 'payments:create']))
    expect(cambios.desmarcar).not.toContain('payments:refund')
  })

  it('cada categoría dice qué le queda a la persona', async () => {
    h.getAll.mockResolvedValue(puesto(['payments:read']))
    renderEditor()
    await userEvent.click((await screen.findAllByText('Pagos', {}, ESPERA))[0])
    expect(await screen.findByTestId('categoria-le-queda')).toHaveTextContent('A la persona le queda: Ver pagos y transacciones.')
  })
})

describe('Roles y permisos — recuperaciones', () => {
  const buscarPermiso = async (texto: string) => {
    const caja = await screen.findByPlaceholderText('Buscar permisos...', {}, ESPERA)
    await userEvent.clear(caja)
    await userEvent.type(caja, texto)
  }

  it('«Recargar» sigue avisando hasta que las dos lecturas nuevas llegan, y guarda con la versión nueva', async () => {
    const aviso = 'Recarga la página: los permisos cambiaron desde que la abriste.'
    h.getAll.mockResolvedValue(puesto(['orders:read']))
    h.guardar.mockRejectedValueOnce({ response: { status: 409, data: { message: aviso, code: 'EDITOR_DESACTUALIZADO' } } })
    renderEditor()
    await buscarPermiso('Fusionar')
    await userEvent.click(await casilla(/Fusionar cuentas/))
    await userEvent.click((await screen.findAllByRole('button', { name: 'Activar las dos' }))[0])
    await guardar()
    expect(await screen.findByText(aviso, {}, ESPERA)).toBeInTheDocument()

    let llega: (v: unknown) => void = () => {}
    h.getAll.mockImplementationOnce(() => new Promise(r => (llega = r)))
    await userEvent.click(screen.getByRole('button', { name: 'Recargar' }))
    // Mientras la lectura nueva no llega, el editor no finge estar al día.
    expect(screen.getByText(aviso)).toBeInTheDocument()
    llega(puesto(['orders:read'], { version: V2 }))
    await waitFor(() => expect(screen.queryByText(aviso)).not.toBeInTheDocument(), ESPERA)

    h.guardar.mockClear()
    await userEvent.click(await casilla(/Fusionar cuentas/))
    await userEvent.click((await screen.findAllByRole('button', { name: 'Activar las dos' }))[0])
    const [, , , version] = await guardar()
    expect(version).toBe(V2)
  })

  it('«Apagar las dos» manda también lo que se tocó después del aviso', async () => {
    h.getAll.mockResolvedValue(puesto(['payments:read', 'tables:read']))
    const mensaje = 'No se puede quitar «payments:read»: lo necesita «payments:hidden». Quita las dos.'
    h.guardar.mockRejectedValueOnce({
      response: {
        status: 400,
        data: { message: mensaje, code: 'PERMISO_NECESARIO', details: { permiso: 'payments:read', loNecesita: 'payments:hidden' } },
      },
    })
    renderEditor()
    await buscarPermiso('pagos y transacciones')
    await userEvent.click(await casilla(/Ver pagos y transacciones/))
    await guardar()
    await screen.findByRole('button', { name: 'Apagar las dos' }, ESPERA)
    // Después del aviso, el dueño apaga otra casilla.
    await buscarPermiso('Ver mesas')
    await userEvent.click(await casilla(/^Ver mesas/))
    await userEvent.click(screen.getByRole('button', { name: 'Apagar las dos' }))
    await waitFor(() => expect(h.guardar).toHaveBeenCalledTimes(2), ESPERA)
    const [, , cambios] = h.guardar.mock.calls[1] as [string, StaffRole, Cambios, string]
    expect([...cambios.desmarcar].sort()).toEqual(['payments:hidden', 'payments:read', 'tables:read'])
  })

  it('tocar la casilla padre avisa lo que apaga en otras categorías antes de apagarlo', async () => {
    h.getAll.mockResolvedValue(puesto(['payments:read', 'payments:refund', 'payments:refund-to-cash']))
    renderEditor()
    await userEvent.click((await screen.findAllByText('Pagos', {}, ESPERA))[0])
    await userEvent.click(await casilla(/^Ver pagos y transacciones$/))
    expect(screen.getAllByText(/También se apagar/).length).toBeGreaterThan(0)
    expect(h.guardar).not.toHaveBeenCalled()
  })

  it('si falla la lectura al «Recargar», el aviso se queda y el selector sigue apagado', async () => {
    const aviso = 'Recarga la página: los permisos cambiaron desde que la abriste.'
    h.getAll.mockResolvedValue(puesto(nivelesDeFabrica('basico')))
    h.guardar.mockRejectedValueOnce({ response: { status: 409, data: { message: aviso, code: 'EDITOR_DESACTUALIZADO' } } })
    renderEditor()
    await userEvent.click(await screen.findByTestId('nivel-ampliado', {}, ESPERA))
    await guardar()
    await screen.findByText(aviso, {}, ESPERA)
    h.getAll.mockRejectedValueOnce(new Error('sin red'))
    await userEvent.click(screen.getByRole('button', { name: 'Recargar' }))
    await waitFor(() => expect(h.getAll).toHaveBeenCalledTimes(2), ESPERA)
    expect(screen.getByText(aviso)).toBeInTheDocument()
    expect(radio('completo')).toBeDisabled()
  })

  it('«Apagar las dos» apaga sólo esas dos, nunca una tercera que se volvió a marcar', async () => {
    h.getAll.mockResolvedValue(puesto(['payments:read', 'orders:read', 'orders:create']))
    const mensaje = 'No se puede quitar «payments:read»: lo necesita «payments:hidden». Quita las dos.'
    h.guardar.mockRejectedValueOnce({
      response: {
        status: 400,
        data: { message: mensaje, code: 'PERMISO_NECESARIO', details: { permiso: 'payments:read', loNecesita: 'payments:hidden' } },
      },
    })
    renderEditor()
    await buscarPermiso('pagos y transacciones')
    await userEvent.click(await casilla(/^Ver pagos y transacciones$/))
    await buscarPermiso('Crear pedidos')
    await userEvent.click(await casilla(/^Crear pedidos/))
    await guardar()
    await screen.findByRole('button', { name: 'Apagar las dos' }, ESPERA)
    // Después del aviso el dueño vuelve a marcar «Crear pedidos»: no es una de las dos.
    await buscarPermiso('Crear pedidos')
    await userEvent.click(await casilla(/^Crear pedidos/))
    const activar = screen.queryAllByRole('button', { name: 'Activar las dos' })
    if (activar.length) await userEvent.click(activar[0])
    await waitFor(async () => expect(await casilla(/^Crear pedidos/)).toBeChecked(), ESPERA)
    await userEvent.click(screen.getByRole('button', { name: 'Apagar las dos' }))
    await waitFor(() => expect(h.guardar).toHaveBeenCalledTimes(2), ESPERA)
    const [, , cambios] = h.guardar.mock.calls[1] as [string, StaffRole, Cambios, string]
    expect([...cambios.desmarcar].sort()).toEqual(['payments:hidden', 'payments:read'])
  })
})

describe('Roles y permisos — Personalizar', () => {
  it('hay una opción «Personalizar» que no cambia nada y queda marcada cuando la lista no es ningún nivel', async () => {
    h.getAll.mockResolvedValue(puesto([...nivelesDeFabrica('basico'), 'payments:refund']))
    renderEditor()
    const opcion = await screen.findByTestId('nivel-personalizar', {}, ESPERA)
    expect(opcion).toHaveAttribute('aria-checked', 'true')
    await userEvent.click(opcion)
    expect(screen.queryByTestId('nota-de-nivel')).not.toBeInTheDocument()
  })
})

describe('Roles y permisos — vista del celular', () => {
  it('«Seleccionar Todo» de una categoría a medias apaga, no concede reembolsos', async () => {
    h.getAll.mockResolvedValue(puesto(['payments:read', 'payments:create']))
    renderEditor()
    await userEvent.type(await screen.findByPlaceholderText('Buscar permisos...', {}, ESPERA), 'pagos y transacciones')
    const botones = await screen.findAllByRole('button', { name: 'Deseleccionar Todo' }, ESPERA)
    await userEvent.click(botones[botones.length - 1])
    const avisos = screen.queryAllByRole('button', { name: /Apagar las dos|Aplicar/ })
    if (avisos.length) await userEvent.click(avisos[0])
    const [, , cambios] = await guardar()
    expect(cambios.marcar).toEqual([])
    expect(cambios.desmarcar).toEqual(expect.arrayContaining(['payments:read', 'payments:create']))
  })
})

describe('Roles y permisos — «Recargar» no pierde lo que se toca mientras espera', () => {
  it('mientras la lectura nueva no llega, las casillas y «Guardar Cambios» están apagados', async () => {
    const aviso = 'Recarga la página: los permisos cambiaron desde que la abriste.'
    h.getAll.mockResolvedValue(puesto(['orders:read']))
    h.guardar.mockRejectedValueOnce({ response: { status: 409, data: { message: aviso, code: 'EDITOR_DESACTUALIZADO' } } })
    renderEditor()
    await userEvent.type(await screen.findByPlaceholderText('Buscar permisos...', {}, ESPERA), 'Fusionar')
    await userEvent.click(await casilla(/Fusionar cuentas/))
    await userEvent.click((await screen.findAllByRole('button', { name: 'Activar las dos' }))[0])
    await guardar()
    await screen.findByText(aviso, {}, ESPERA)

    let llega: (v: unknown) => void = () => {}
    h.getAll.mockImplementationOnce(() => new Promise(r => (llega = r)))
    await userEvent.click(screen.getByRole('button', { name: 'Recargar' }))
    expect(await casilla(/Fusionar cuentas/)).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Guardar Cambios' })).toBeDisabled()
    llega(puesto(['orders:read'], { version: V2 }))
    await waitFor(() => expect(screen.queryByText(aviso)).not.toBeInTheDocument(), ESPERA)
    await waitFor(async () => expect(await casilla(/Fusionar cuentas/)).toBeEnabled(), ESPERA)
  })
})

describe('Roles y permisos — «Todos los permisos» se llama igual en la tabla y en el editor', () => {
  it('con acceso total el editor lo dice y no pretende ser «Personalizado»', async () => {
    h.getAll.mockResolvedValue(puesto(TODAS as string[], { accesoTotal: true }))
    renderEditor()
    const etiqueta = await screen.findByTestId('nivel-todos', {}, ESPERA)
    expect(etiqueta).toHaveTextContent(i18n.t('rolePermissions.allPermissions', { ns: 'settings' }))
    expect(screen.queryByTestId('nivel-personalizado')).not.toBeInTheDocument()
    expect(radio('personalizar')).toHaveAttribute('aria-checked', 'false')
  })
})

/**
 * La prueba que cierra la familia «lo que se ve ≠ lo que se guarda» (D12, rumbo A): tocar un nivel marca el borrador al momento;
 * en cada combinación de puesto, toque a mano, nivel y funciones apagadas, la nota dice EXACTAMENTE el dinero que se prendió en
 * ese toque, «Guardar» manda cambiosDelRol(puesto al abrir, borrador).
 */
describe('Roles y permisos — tocar un nivel marca el borrador y «Guardar» manda lo que se ve (tabla)', () => {
  const cajero = expandirComodines(resolvePermissions(DEFAULT_PERMISSIONS[StaffRole.CASHIER] || []), [...TODAS]).filter(p =>
    TODAS.includes(p),
  )
  const puestos: Array<[string, string[]]> = [
    ['Básico', nivelesDeFabrica('basico')],
    ['Ampliado', nivelesDeFabrica('ampliado')],
    ['CAJERO de fábrica', cajero],
  ]
  const casos = puestos.flatMap(([nombre, inicial]) =>
    [false, true].flatMap(aMano =>
      [false, true].flatMap(sinMesas =>
        (['basico', 'ampliado', 'completo'] as const).map(nivel => ({ nombre, inicial, aMano, sinMesas, nivel })),
      ),
    ),
  )
  const OCULTAS = new Set([...PERMISSION_CATEGORIES.TABLES.permissions, ...PERMISSION_CATEGORIES.RESERVATIONS.permissions] as string[])
  const etiqueta = (p: string) => formatPermissionLabel(p, i18n.getFixedT('es', 'settings'))
  const tocarAMano = async () => {
    const caja = await screen.findByPlaceholderText('Buscar permisos...', {}, ESPERA)
    await userEvent.clear(caja)
    await userEvent.type(caja, 'Exportar datos de analíticas')
    await userEvent.click(await casilla(/Exportar datos de analíticas/))
  }
  const prepara = async (c: (typeof casos)[number]) => {
    auth.checkFeatureAccess = f => !(c.sinMesas && f === 'RESERVATIONS')
    h.getAll.mockResolvedValue(puesto(c.inicial))
    renderEditor()
    await screen.findByTestId('nivel-basico', {}, ESPERA)
    const borrador = c.aMano
      ? c.inicial.includes('analytics:export')
        ? c.inicial.filter(p => p !== 'analytics:export')
        : [...c.inicial, 'analytics:export']
      : c.inicial
    if (c.aMano) await tocarAMano()
    const visibles = new Set(TODAS.filter(p => !(c.sinMesas && OCULTAS.has(p))))
    const r = aplicarNivel(c.nivel, { visibles, dependencias: DEPS, puestoDeQuienEdita: StaffRole.OWNER, actuales: borrador })
    return { borrador, r }
  }
  const nombreDe = (c: (typeof casos)[number]) => `${c.nombre} · a mano ${c.aMano} · sin mesas ${c.sinMesas} · nivel ${c.nivel}`

  for (const c of casos)
    it(`${nombreDe(c)}: la nota es el dinero de ese toque y Guardar manda lo de pantalla`, async () => {
      const { borrador, r } = await prepara(c)
      await userEvent.click(screen.getByTestId(`nivel-${c.nivel}`))
      const nota = await screen.findByTestId('nota-de-nivel')
      const dinero = r.cambios.marcar.filter(p => CASILLAS_DE_DINERO.includes(p))
      if (dinero.length === 0) expect(nota).not.toHaveTextContent('Dinero que se prendió')
      else for (const p of dinero) expect(nota).toHaveTextContent(etiqueta(p))
      const esperado = cambiosDelRol(c.inicial, r.marcadas, DEPS)
      const vacio = esperado.marcar.length + esperado.desmarcar.length === 0
      if (vacio) {
        // Nada que mandar: «Guardar» está apagado (sin toques a mano) o cierra sin escribir.
        const boton = screen.getByRole('button', { name: 'Guardar Cambios' })
        if (!c.aMano) expect(boton).toBeDisabled()
        else {
          await userEvent.click(boton)
          await waitFor(() => expect(h.onClose).toHaveBeenCalled(), ESPERA)
        }
        expect(h.guardar).not.toHaveBeenCalled()
        return
      }
      const [, , cambios] = await guardar()
      expect([...cambios.marcar].sort()).toEqual([...esperado.marcar].sort())
      expect([...cambios.desmarcar].sort()).toEqual([...esperado.desmarcar].sort())
      for (const p of cambios.marcar) expect(c.inicial).not.toContain(p)
      for (const p of cambios.desmarcar) expect(c.inicial).toContain(p)
      expect(borrador).toBeDefined()
    })
})

describe('Roles y permisos — nada se toca mientras se guarda (r3 #1)', () => {
  it('mientras responde el guardado de la apariencia el selector de nivel está apagado', async () => {
    let terminar: () => void = () => {}
    h.roleConfig = {
      ...roleConfigDeFabrica,
      configQuery: { data: [{ role: StaffRole.MANAGER, displayName: 'Gerente', isActive: true }], dataUpdatedAt: Number.MAX_SAFE_INTEGER },
      updateConfigsAsync: () => new Promise<void>(r => (terminar = r)),
    }
    h.getAll.mockResolvedValue(puesto(nivelesDeFabrica('basico')))
    renderEditor()
    await userEvent.click((await screen.findAllByText('Apariencia', {}, ESPERA))[0])
    await userEvent.type(await screen.findByLabelText(/Nombre/, {}, ESPERA), ' X')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar Cambios' }))
    await waitFor(() => expect(radio('completo')).toBeDisabled(), ESPERA)
    // «Revertir» tampoco: su respuesta podría cruzarse con el guardado que está en vuelo (Codex r4 #2).
    expect(screen.getByRole('button', { name: 'Revertir a Predeterminados' })).toBeDisabled()
    await act(async () => terminar())
  })
})

/**
 * Rumbo B (founder, 6-dic, «b»), como el «Acceso completo» de Square: con «Todos los permisos» prendido, niveles, casillas e
 * interruptores se ven marcados y en gris; mientras dice «Guardando…» el editor entero queda inerte; y una lectura nueva del
 * puesto no se mezcla con un borrador.
 */
describe('Roles y permisos — rumbo B', () => {
  const apagarSiPregunta = async () => {
    const botones = screen.queryAllByRole('button', { name: /^Apagar/ })
    if (botones.length) await userEvent.click(botones[0])
  }

  it('con «Todos los permisos» prendido, niveles, casillas e interruptores se ven marcados, en gris y lo explica', async () => {
    h.getAll.mockResolvedValue(puesto(TODAS as string[], { accesoTotal: true }))
    renderEditor()
    await screen.findByTestId('nivel-todos', {}, ESPERA)
    for (const n of ['basico', 'ampliado', 'completo', 'personalizar']) expect(radio(n)).toBeDisabled()
    expect(screen.getByText('Apaga «Todos los permisos» para elegir un nivel.')).toBeInTheDocument()
    await userEvent.click((await screen.findAllByText('Pagos', {}, ESPERA))[0])
    const reembolsos = await casilla(/^Realizar reembolsos/)
    expect(reembolsos).toBeChecked()
    expect(reembolsos).toBeDisabled()
    const interruptor = screen.getByRole('switch', { name: 'Deseleccionar Todo' })
    expect(interruptor).toBeChecked()
    expect(interruptor).toBeDisabled()
  })

  it('prender y apagar «Todos los permisos» regresa exactamente el borrador de antes', async () => {
    h.getAll.mockResolvedValue(puesto(nivelesDeFabrica('basico')))
    renderEditor()
    await userEvent.click(await screen.findByTestId('nivel-ampliado', {}, ESPERA))
    await waitFor(() => expect(radio('ampliado')).toHaveAttribute('aria-checked', 'true'), ESPERA)
    const todos = screen.getByRole('switch', { name: 'Todos los permisos' })
    await userEvent.click(todos)
    expect(radio('basico')).toBeDisabled()
    await userEvent.click(todos)
    await waitFor(() => expect(radio('ampliado')).toHaveAttribute('aria-checked', 'true'), ESPERA)
    const [, , cambios] = await guardar()
    expect(cambios.accesoTotal).toBeUndefined()
    expect(cambios.desmarcar).toEqual([])
    expect(cambios.marcar).toEqual(expect.arrayContaining(['payments:refund']))
  })

  it('en un puesto que ya tenía «Todos»: apagar, quitar una, prender y apagar conserva lo quitado', async () => {
    h.getAll.mockResolvedValue(puesto(TODAS as string[], { accesoTotal: true }))
    renderEditor()
    const todos = await screen.findByRole('switch', { name: 'Todos los permisos' }, ESPERA)
    await userEvent.click(todos)
    await userEvent.click((await screen.findAllByText('Pagos', {}, ESPERA))[0])
    await userEvent.click(await casilla(/^Realizar reembolsos/))
    await apagarSiPregunta()
    await waitFor(async () => expect(await casilla(/^Realizar reembolsos/)).not.toBeChecked(), ESPERA)
    await userEvent.click(todos)
    expect(await casilla(/^Realizar reembolsos/)).toBeChecked()
    await userEvent.click(todos)
    await waitFor(async () => expect(await casilla(/^Realizar reembolsos/)).not.toBeChecked(), ESPERA)
    const [, , cambios] = await guardar()
    expect(cambios.accesoTotal).toBe(false)
    expect(cambios.desmarcar).toContain('payments:refund')
  })

  it('mientras dice «Guardando…» todo el editor queda inerte, lo dice, y lo que se toque no cambia nada', async () => {
    let terminar: (v: unknown) => void = () => {}
    h.guardar.mockImplementation(() => new Promise(r => (terminar = r)))
    h.getAll.mockResolvedValue(puesto(nivelesDeFabrica('basico')))
    renderEditor()
    await userEvent.click(await screen.findByTestId('nivel-ampliado', {}, ESPERA))
    await userEvent.click((await screen.findAllByText('Pagos', {}, ESPERA))[0])
    await userEvent.click(await casilla(/^Ver pagos y transacciones$/))
    const aviso = (await screen.findAllByRole('status')).find(e => /También se apagar/.test(e.textContent ?? ''))!
    await userEvent.click(screen.getByRole('button', { name: 'Guardar Cambios' }))
    await waitFor(() => expect(h.guardar).toHaveBeenCalled(), ESPERA)

    const cancelar = within(aviso).getByRole('button', { name: 'Cancelar' })
    expect(cancelar).toBeDisabled()
    expect(within(aviso).getByRole('button', { name: /^Apagar/ })).toBeDisabled()
    for (const n of ['basico', 'ampliado', 'completo']) expect(radio(n)).toBeDisabled()
    expect(await casilla(/^Realizar reembolsos/)).toBeDisabled()
    expect(screen.getByRole('switch', { name: 'Deseleccionar Todo' })).toBeDisabled()
    expect(screen.getByRole('switch', { name: 'Todos los permisos' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Revertir a Predeterminados' })).toBeDisabled()
    expect(radio('basico').closest('fieldset')).toHaveAttribute('aria-disabled', 'true')
    expect(screen.getAllByText(/Guardando/).length).toBeGreaterThan(0)

    // Aunque un clic llegara (el editor tampoco responde a clics: r8 #6), no cambia nada.
    const aLaFuerza = userEvent.setup({ pointerEventsCheck: 0 })
    await aLaFuerza.click(cancelar)
    await aLaFuerza.click(radio('basico'))
    expect(screen.getAllByText(/También se apagar/).length).toBeGreaterThan(0)
    expect(radio('ampliado')).toHaveAttribute('aria-checked', 'true')
    expect(h.guardar).toHaveBeenCalledTimes(1)
    await act(async () => terminar({ success: true, data: {} }))
  })

  it('doble clic en «Guardar Cambios» manda una sola petición', async () => {
    let terminar: (v: unknown) => void = () => {}
    h.guardar.mockImplementation(() => new Promise(r => (terminar = r)))
    h.getAll.mockResolvedValue(puesto(nivelesDeFabrica('basico')))
    renderEditor()
    await userEvent.click(await screen.findByTestId('nivel-ampliado', {}, ESPERA))
    await userEvent.dblClick(screen.getByRole('button', { name: 'Guardar Cambios' }))
    await waitFor(() => expect(h.guardar).toHaveBeenCalled(), ESPERA)
    expect(h.guardar).toHaveBeenCalledTimes(1)
    await act(async () => terminar({ success: true, data: {} }))
  })

  it('una lectura nueva con «Todos los permisos» no se mezcla con el borrador: el guardado da su 409 con «Recargar»', async () => {
    h.getAll.mockResolvedValue(puesto(nivelesDeFabrica('basico')))
    const qc = renderEditor()
    await userEvent.click(await screen.findByTestId('nivel-ampliado', {}, ESPERA))
    await waitFor(() => expect(radio('ampliado')).toHaveAttribute('aria-checked', 'true'), ESPERA)

    h.getAll.mockResolvedValue(puesto(TODAS as string[], { accesoTotal: true, version: V2 }))
    await act(async () => {
      await qc.invalidateQueries({ queryKey: ['rolePermissions', 'v-1'] })
    })
    await waitFor(() => expect(h.getAll).toHaveBeenCalledTimes(2), ESPERA)
    expect(screen.getByRole('switch', { name: 'Todos los permisos' })).not.toBeChecked()
    expect(radio('ampliado')).toHaveAttribute('aria-checked', 'true')

    // La lectura nueva ya dice que otra pestaña guardó: «Recargar» al momento, sin escribir nada (r8 #3, r9 puerta única).
    expect(await screen.findByRole('button', { name: 'Recargar' }, ESPERA)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Guardar Cambios' })).toBeDisabled()
    expect(radio('basico')).toBeDisabled()
    expect(h.guardar).not.toHaveBeenCalled()
  })

  it('sin borrador, una lectura nueva se toma entera', async () => {
    h.getAll.mockResolvedValue(puesto(nivelesDeFabrica('basico')))
    const qc = renderEditor()
    expect(await screen.findByTestId('nivel-basico', {}, ESPERA)).toHaveAttribute('aria-checked', 'true')

    h.getAll.mockResolvedValue(puesto(TODAS as string[], { accesoTotal: true, version: V2 }))
    await act(async () => {
      await qc.invalidateQueries({ queryKey: ['rolePermissions', 'v-1'] })
    })
    const todos = screen.getByRole('switch', { name: 'Todos los permisos' })
    await waitFor(() => expect(todos).toBeChecked(), ESPERA)
    expect(radio('basico')).toBeDisabled()

    await userEvent.click(todos)
    const [, , cambios, version] = await guardar()
    expect(cambios.accesoTotal).toBe(false)
    expect(version).toBe(V2)
  })

  it('mientras dice «Guardando…» la X no abre «Cambios sin Guardar» ni cierra el editor (Codex r7 #1)', async () => {
    let terminar: (v: unknown) => void = () => {}
    h.guardar.mockImplementation(() => new Promise(r => (terminar = r)))
    h.getAll.mockResolvedValue(puesto(nivelesDeFabrica('basico')))
    renderEditor()
    await userEvent.click(await screen.findByTestId('nivel-ampliado', {}, ESPERA))
    await userEvent.click(screen.getByRole('button', { name: 'Guardar Cambios' }))
    await waitFor(() => expect(h.guardar).toHaveBeenCalled(), ESPERA)

    const cerrar = screen.getByRole('button', { name: 'Cerrar' })
    expect(cerrar).toBeDisabled()
    await userEvent.click(cerrar)
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('button', { name: 'Descartar' })).not.toBeInTheDocument()
    expect(h.onClose).not.toHaveBeenCalled()
    await act(async () => terminar({ success: true, data: {} }))
  })

  it('con «Todos los permisos» prendido otra vez, «Apagar las dos» queda en gris y no guarda (Codex r7 #2)', async () => {
    h.getAll.mockResolvedValue(puesto(TODAS as string[], { accesoTotal: true }))
    h.guardar.mockRejectedValueOnce({
      response: {
        status: 400,
        data: {
          message: 'No se puede quitar «payments:read»: lo necesita «payments:hidden». Quita las dos.',
          code: 'PERMISO_NECESARIO',
          details: { permiso: 'payments:read', loNecesita: 'payments:hidden' },
        },
      },
    })
    renderEditor()
    const todos = await screen.findByRole('switch', { name: 'Todos los permisos' }, ESPERA)
    await userEvent.click(todos)
    await userEvent.click((await screen.findAllByText('Pagos', {}, ESPERA))[0])
    await userEvent.click(await casilla(/^Ver pagos y transacciones$/))
    await apagarSiPregunta()
    await guardar()
    const apagarLasDos = await screen.findByRole('button', { name: 'Apagar las dos' }, ESPERA)

    await userEvent.click(todos)
    await waitFor(() => expect(todos).toBeChecked(), ESPERA)
    expect(apagarLasDos).toBeDisabled()
    await userEvent.click(apagarLasDos)
    expect(h.guardar).toHaveBeenCalledTimes(1)
  })

  it('«Revertir a Predeterminados» con borrador usa la versión con que se abrió: da su 409 con «Recargar» (Codex r7 #3)', async () => {
    h.getAll.mockResolvedValue(puesto(nivelesDeFabrica('basico')))
    renderEditor()
    await userEvent.click(await screen.findByTestId('nivel-ampliado', {}, ESPERA))
    await waitFor(() => expect(radio('ampliado')).toHaveAttribute('aria-checked', 'true'), ESPERA)

    // Otra pestaña guardó y su lectura todavía no llega: el SERVIDOR lo descubre con la versión (con la lectura ya aquí,
    // «Recargar» sale antes y «Revertir» queda en gris: Codex r9 #1 y #7).
    h.borrar.mockRejectedValueOnce({
      response: { status: 409, data: { code: 'EDITOR_DESACTUALIZADO', message: 'Otra persona cambió este puesto.' } },
    })
    await userEvent.click(screen.getByRole('button', { name: 'Revertir a Predeterminados' }))
    const dialogos = await screen.findAllByRole('dialog', {}, ESPERA)
    const dialogo = dialogos[dialogos.length - 1]
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Revertir a Predeterminados' }))
    await waitFor(() => expect(h.borrar).toHaveBeenCalled(), ESPERA)
    expect(h.borrar.mock.calls[0][2]).toBe(V1)
    expect(await screen.findByRole('button', { name: 'Recargar' }, ESPERA)).toBeInTheDocument()
  })
})

describe('Roles y permisos — Codex r8', () => {
  const apagarSiPregunta = async () => {
    const botones = screen.queryAllByRole('button', { name: /^Apagar/ })
    if (botones.length) await userEvent.click(botones[0])
  }
  const lecturaNueva = async (qc: QueryClient, respuesta: unknown) => {
    h.getAll.mockResolvedValue(respuesta)
    await act(async () => {
      await qc.invalidateQueries({ queryKey: ['rolePermissions', 'v-1'] })
    })
    await waitFor(() => expect(h.getAll).toHaveBeenCalledTimes(2), ESPERA)
  }

  it('en un puesto con «Todos»: apagar, quitar algo que arrastra un permiso sin casilla y volver a prender no guarda ninguna baja (#1)', async () => {
    h.hierarchy.mockResolvedValue({ success: true, data: { dependenciasDelEditor: { ...DEPS, 'x-oculto:manage': ['payments:read'] } } })
    h.getAll.mockResolvedValue(puesto([...TODAS, 'x-oculto:manage'], { accesoTotal: true }))
    renderEditor()
    const todos = await screen.findByRole('switch', { name: 'Todos los permisos' }, ESPERA)
    await userEvent.click(todos)
    await userEvent.click((await screen.findAllByText('Pagos', {}, ESPERA))[0])
    await userEvent.click(await casilla(/^Ver pagos y transacciones$/))
    await apagarSiPregunta()
    await waitFor(async () => expect(await casilla(/^Ver pagos y transacciones$/)).not.toBeChecked(), ESPERA)
    await userEvent.click(todos)
    await waitFor(() => expect(todos).toBeChecked(), ESPERA)
    await userEvent.click(screen.getByRole('button', { name: 'Guardar Cambios' }))
    await waitFor(() => expect(h.onClose).toHaveBeenCalled(), ESPERA)
    expect(h.guardar).not.toHaveBeenCalled()
  })

  it('si falla la lectura de dependencias con un SERVIDOR que edita por cambios, no abre el editor viejo: avisa y reintenta (#2)', async () => {
    // Falla en cada intento (la lectura reintenta sola un 500) hasta que la persona toca «Reintentar».
    h.hierarchy.mockRejectedValue({ response: { status: 500, data: {} } })
    h.getAll.mockResolvedValue(puesto(TODAS as string[], { accesoTotal: true }))
    renderEditor()
    const reintentar = await screen.findByRole('button', { name: 'Reintentar' }, { timeout: 30000 })
    expect(screen.queryByRole('switch', { name: 'Todos los permisos' })).not.toBeInTheDocument()
    h.hierarchy.mockResolvedValue({ success: true, data: { dependenciasDelEditor: DEPS } })
    await userEvent.click(reintentar)
    await screen.findByTestId('nivel-todos', {}, ESPERA)
    expect(radio('basico')).toBeDisabled()
  })

  it('con borrador y una lectura nueva, «Guardar Cambios» enseña «Recargar» sin escribir nada, ni la apariencia (#3)', async () => {
    const updateConfigsAsync = vi.fn(async () => {})
    h.roleConfig = { ...roleConfigDeFabrica, updateConfigsAsync }
    h.getAll.mockResolvedValue(puesto(nivelesDeFabrica('basico')))
    const qc = renderEditor()
    await userEvent.click(await screen.findByTestId('nivel-ampliado', {}, ESPERA))
    await userEvent.click(await screen.findByRole('button', { name: /Apariencia/ }, ESPERA))
    const nombre = await screen.findByLabelText('Nombre a Mostrar', {}, ESPERA)
    await userEvent.clear(nombre)
    await userEvent.type(nombre, 'Jefa de piso')
    await lecturaNueva(qc, puesto(nivelesDeFabrica('ampliado'), { version: V2 }))

    await userEvent.click(screen.getByRole('button', { name: 'Guardar Cambios' }))
    expect(await screen.findByRole('button', { name: 'Recargar' }, ESPERA)).toBeInTheDocument()
    expect(updateConfigsAsync).not.toHaveBeenCalled()
    expect(h.guardar).not.toHaveBeenCalled()
    // Con el aviso, «Guardar Cambios» espera a «Recargar»: otro intento chocaría igual.
    expect(screen.getByRole('button', { name: 'Guardar Cambios' })).toBeDisabled()
  })

  it('prender y apagar «Todos» sin cambiar nada, con una lectura nueva: «Guardar Cambios» enseña «Recargar» en vez de cerrar (#5)', async () => {
    h.getAll.mockResolvedValue(puesto(nivelesDeFabrica('basico')))
    const qc = renderEditor()
    const todos = await screen.findByRole('switch', { name: 'Todos los permisos' }, ESPERA)
    await userEvent.click(todos)
    await userEvent.click(todos)
    await lecturaNueva(qc, puesto(nivelesDeFabrica('ampliado'), { version: V2 }))

    await userEvent.click(screen.getByRole('button', { name: 'Guardar Cambios' }))
    expect(await screen.findByRole('button', { name: 'Recargar' }, ESPERA)).toBeInTheDocument()
    expect(h.onClose).not.toHaveBeenCalled()
    expect(h.guardar).not.toHaveBeenCalled()
  })

  it('mientras dice «Guardando…» no responde a clics, tampoco los encabezados que pliegan secciones (#6)', async () => {
    let terminar: (v: unknown) => void = () => {}
    h.guardar.mockImplementation(() => new Promise(r => (terminar = r)))
    h.getAll.mockResolvedValue(puesto(nivelesDeFabrica('basico')))
    renderEditor()
    await userEvent.click(await screen.findByTestId('nivel-ampliado', {}, ESPERA))
    await userEvent.click(screen.getByRole('button', { name: 'Guardar Cambios' }))
    await waitFor(() => expect(h.guardar).toHaveBeenCalled(), ESPERA)
    const editor = screen.getByTestId('nivel-ampliado').closest('fieldset') as HTMLElement
    expect(getComputedStyle(editor).pointerEvents).toBe('none')
    await act(async () => terminar({ success: true, data: {} }))
  })

  it('si el SERVIDOR publica otras dependencias con un borrador abierto, lo que se manda sale de las de antes (#7)', async () => {
    const { 'orders:merge': _fusionar, ...sinFusionar } = DEPS
    h.hierarchy.mockResolvedValue({ success: true, data: { dependenciasDelEditor: sinFusionar } })
    h.getAll.mockResolvedValue(puesto(['orders:read']))
    const qc = renderEditor()
    await userEvent.type(await screen.findByPlaceholderText('Buscar permisos...', {}, ESPERA), 'Fusionar')
    await userEvent.click(await casilla(/Fusionar cuentas/))
    await waitFor(async () => expect(await casilla(/Fusionar cuentas/)).toBeChecked(), ESPERA)

    h.hierarchy.mockResolvedValue({ success: true, data: { dependenciasDelEditor: DEPS } })
    await act(async () => {
      await qc.invalidateQueries({ queryKey: ['roleHierarchyInfo'] })
    })
    await waitFor(() => expect(h.hierarchy).toHaveBeenCalledTimes(2), ESPERA)

    const [, , cambios] = await guardar()
    expect(cambios.marcar).toEqual(['orders:merge'])
  })
})

describe('Roles y permisos — una sola puerta de escritura (Codex r9)', () => {
  const lecturaNueva = async (qc: QueryClient, respuesta: unknown) => {
    h.getAll.mockResolvedValue(respuesta)
    await act(async () => {
      await qc.invalidateQueries({ queryKey: ['rolePermissions', 'v-1'] })
    })
    await waitFor(() => expect(h.getAll).toHaveBeenCalledTimes(2), ESPERA)
  }
  const editarNombre = async (texto: string) => {
    await userEvent.click(await screen.findByRole('button', { name: /Apariencia/ }, ESPERA))
    const nombre = await screen.findByLabelText('Nombre a Mostrar', {}, ESPERA)
    await userEvent.clear(nombre)
    await userEvent.type(nombre, texto)
  }
  const buscarPermiso = async (texto: string) => {
    const caja = await screen.findByPlaceholderText('Buscar permisos...', {}, ESPERA)
    await userEvent.clear(caja)
    await userEvent.type(caja, texto)
  }
  const permisoNecesario = (permiso: string, loNecesita: string) => ({
    response: {
      status: 400,
      data: {
        message: `No se puede quitar «${permiso}»: lo necesita «${loNecesita}». Quita las dos.`,
        code: 'PERMISO_NECESARIO',
        details: { permiso, loNecesita },
      },
    },
  })
  const etiqueta = (p: string) => formatPermissionLabel(p, i18n.getFixedT('es', 'settings'))
  // La Apariencia del SERVIDOR: guarda lo que llega (el nombre sin espacios al final) y la lectura de después ya lo trae.
  type Config = { role: StaffRole; displayName?: string; [k: string]: unknown }
  const leida = (configs: Config[], extra: Record<string, unknown> = {}) => ({
    configs,
    configQuery: { data: { configs }, dataUpdatedAt: Number.MAX_SAFE_INTEGER, ...extra },
  })
  const aparienciaEnElServidor = (inicial: Config[]) => {
    let guardadas = inicial
    const updateConfigsAsync = vi.fn(async (c?: unknown[]): Promise<unknown> => {
      for (const u of c as Config[]) {
        const antes = guardadas.find(g => g.role === u.role)
        guardadas = [...guardadas.filter(g => g.role !== u.role), { ...antes, ...u, displayName: String(u.displayName).trim() }]
      }
      h.roleConfig = { ...h.roleConfig, ...leida(guardadas) }
      return { configs: guardadas }
    })
    h.roleConfig = { ...roleConfigDeFabrica, ...leida(inicial), updateConfigsAsync }
    return updateConfigsAsync
  }
  // La lectura de la Apariencia que se pidió después de escribir todavía no llega.
  const lecturaEnCamino = () => {
    h.roleConfig = { ...h.roleConfig, configQuery: { ...h.roleConfig.configQuery, isFetching: true, dataUpdatedAt: 0 } }
  }

  it('#1 con sólo la apariencia sin guardar, una lectura nueva enseña «Recargar», «Revertir» no escribe y recargar conserva la apariencia', async () => {
    h.getAll.mockResolvedValue(puesto(['orders:read', 'payments:read', 'payments:refund']))
    const qc = renderEditor()
    await editarNombre('Jefa de piso')
    await lecturaNueva(qc, puesto(['orders:read', 'payments:read'], { version: V2 }))
    const recargar = await screen.findByRole('button', { name: 'Recargar' }, ESPERA)
    expect(screen.getByRole('button', { name: 'Revertir a Predeterminados' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Guardar Cambios' })).toBeDisabled()
    expect(h.borrar).not.toHaveBeenCalled()

    await userEvent.click(recargar)
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Recargar' })).not.toBeInTheDocument(), ESPERA)
    expect(screen.getByLabelText('Nombre a Mostrar')).toHaveValue('Jefa de piso')
    expect(screen.getByRole('button', { name: 'Revertir a Predeterminados' })).toBeEnabled()
  })

  it('#2 «Apagar las dos» dice lo que arrastra y lo apaga en pantalla: lo que manda es lo que se ve', async () => {
    const { 'payments:refund': _viejo, ...viejas } = DEPS
    h.hierarchy.mockResolvedValue({ success: true, data: { dependenciasDelEditor: viejas } })
    h.getAll.mockResolvedValue(puesto(['payments:read', 'payments:refund', 'payments:refund-to-cash']))
    h.guardar.mockRejectedValueOnce(permisoNecesario('payments:read', 'payments:refund'))
    renderEditor()
    await buscarPermiso('pagos y transacciones')
    await userEvent.click(await casilla(/^Ver pagos y transacciones$/))
    await guardar()
    const boton = await screen.findByRole('button', { name: 'Apagar las dos' }, ESPERA)
    const aviso = boton.closest('[role="alert"]') as HTMLElement
    expect(aviso).toHaveTextContent(/También se apagará/)
    expect(aviso).toHaveTextContent(etiqueta('payments:refund-to-cash'))
    await userEvent.click(boton)
    await waitFor(() => expect(h.guardar).toHaveBeenCalledTimes(2), ESPERA)
    const [, , cambios] = h.guardar.mock.calls[1] as [string, StaffRole, Cambios, string]
    expect([...cambios.desmarcar].sort()).toEqual(['payments:read', 'payments:refund', 'payments:refund-to-cash'])
  })

  it('#3 (r12: la Apariencia va primero) si el SERVIDOR contesta 409 a los permisos, dice que la apariencia sí quedó y pide «Recargar»', async () => {
    const orden: string[] = []
    const updateConfigsAsync = vi.fn(async () => {
      orden.push('apariencia')
    })
    h.roleConfig = { ...roleConfigDeFabrica, updateConfigsAsync }
    h.getAll.mockResolvedValue(puesto(nivelesDeFabrica('basico')))
    h.guardar.mockImplementationOnce(async () => {
      orden.push('permisos')
      throw { response: { status: 409, data: { code: 'EDITOR_DESACTUALIZADO', message: 'Recarga la página: los permisos cambiaron desde que la abriste.' } } }
    })
    renderEditor()
    await userEvent.click(await screen.findByTestId('nivel-ampliado', {}, ESPERA))
    await editarNombre('Jefa de piso')
    await guardar()
    expect(await screen.findByRole('button', { name: 'Recargar' }, ESPERA)).toBeInTheDocument()
    expect(orden).toEqual(['apariencia', 'permisos'])
    expect(h.toast).toHaveBeenCalledWith(expect.objectContaining({ title: expect.stringMatching(/apariencia de «.*» sí se guardó/) }))
    expect(h.onClose).not.toHaveBeenCalled()
  })

  it('#4 sin red, con la lista ya leída y las dependencias en espera, no abre el editor viejo ni deja revertir', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
    qc.setQueryData(['rolePermissions', 'v-1'], puesto(TODAS as string[], { accesoTotal: true }))
    onlineManager.setOnline(false)
    try {
      renderEditor(qc)
      await act(async () => {
        await new Promise(r => setTimeout(r, 50))
      })
      expect(screen.queryByRole('switch', { name: 'Todos los permisos' })).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Revertir a Predeterminados' })).not.toBeInTheDocument()
    } finally {
      onlineManager.setOnline(true)
    }
  })

  it('#4 si falla la lectura de dependencias, «Revertir a Predeterminados» no sale', async () => {
    h.hierarchy.mockRejectedValue({ response: { status: 500, data: {} } })
    h.getAll.mockResolvedValue(puesto(['orders:read']))
    renderEditor()
    await screen.findByRole('button', { name: 'Reintentar' }, ESPERA)
    expect(screen.queryByRole('button', { name: 'Revertir a Predeterminados' })).not.toBeInTheDocument()
  })

  it('#5 «Revertir a Predeterminados» con cambios sin guardar avisa que se descartan y al terminar cierra el editor', async () => {
    h.getAll.mockResolvedValue(puesto(['orders:read']))
    renderEditor()
    await editarNombre('Jefa de piso')
    await userEvent.click(screen.getByRole('button', { name: 'Revertir a Predeterminados' }))
    const dialogos = await screen.findAllByRole('dialog', {}, ESPERA)
    const dialogo = dialogos[dialogos.length - 1]
    expect(dialogo).toHaveTextContent(/sin guardar.*se descartan/)
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Revertir a Predeterminados' }))
    await waitFor(() => expect(h.onClose).toHaveBeenCalled(), ESPERA)
    expect(h.borrar.mock.calls[0][2]).toBe(V1)
  })

  it('#6 «Apagar las dos» guarda también la apariencia editada después del aviso', async () => {
    const updateConfigsAsync = vi.fn(async (_c: unknown[]) => {})
    h.roleConfig = { ...roleConfigDeFabrica, updateConfigsAsync }
    h.getAll.mockResolvedValue(puesto(['payments:read', 'tables:read']))
    h.guardar.mockRejectedValueOnce(permisoNecesario('payments:read', 'payments:hidden'))
    renderEditor()
    await buscarPermiso('pagos y transacciones')
    await userEvent.click(await casilla(/Ver pagos y transacciones/))
    await guardar()
    await screen.findByRole('button', { name: 'Apagar las dos' }, ESPERA)
    await editarNombre('Jefa de piso')
    await userEvent.click(screen.getByRole('button', { name: 'Apagar las dos' }))
    await waitFor(() => expect(updateConfigsAsync).toHaveBeenCalled(), ESPERA)
    expect((updateConfigsAsync.mock.calls[0][0] as Array<{ displayName: string }>)[0].displayName).toBe('Jefa de piso')
    expect(h.guardar).toHaveBeenCalledTimes(2)
    await waitFor(() => expect(h.onClose).toHaveBeenCalled(), ESPERA)
  })

  it('#7 una lectura nueva no cambia el encabezado de un borrador: «Revertir» sale de la lectura con que se armó', async () => {
    h.getAll.mockResolvedValue(puesto(nivelesDeFabrica('basico'), { isCustom: false, version: 'fabrica' }))
    const qc = renderEditor()
    await userEvent.click(await screen.findByTestId('nivel-ampliado', {}, ESPERA))
    await waitFor(() => expect(radio('ampliado')).toHaveAttribute('aria-checked', 'true'), ESPERA)
    expect(screen.queryByRole('button', { name: 'Revertir a Predeterminados' })).not.toBeInTheDocument()
    await lecturaNueva(qc, puesto(nivelesDeFabrica('basico'), { isCustom: true, version: V2 }))
    expect(await screen.findByRole('button', { name: 'Recargar' }, ESPERA)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Revertir a Predeterminados' })).not.toBeInTheDocument()
  })

  // Codex r10 (D12): un guardado se completa o no deja nada a medias, y nada espera sin salida.
  it('r10 #1 con las dependencias todavía cargando, la apariencia tampoco se guarda', async () => {
    const updateConfigsAsync = vi.fn(async (_c?: unknown[]) => {})
    h.roleConfig = { ...roleConfigDeFabrica, updateConfigsAsync }
    h.hierarchy.mockImplementation(() => new Promise(() => {}))
    h.getAll.mockResolvedValue(puesto(['orders:read']))
    renderEditor()
    await editarNombre('Jefa de piso')
    const boton = screen.getByRole('button', { name: 'Guardar Cambios' })
    expect(boton).toBeDisabled()
    await userEvent.click(boton)
    expect(updateConfigsAsync).not.toHaveBeenCalled()
  })

  it('r10 #2 la apariencia manda sólo lo que el dueño cambió (y el nombre, que el SERVIDOR pide)', async () => {
    const updateConfigsAsync = vi.fn(async (_c?: unknown[]) => {})
    h.roleConfig = {
      ...roleConfigDeFabrica,
      configs: [{ role: StaffRole.MANAGER, displayName: 'Gerente', description: 'Turno', color: '#6366F1', showAsSeller: false }],
      updateConfigsAsync,
    }
    h.getAll.mockResolvedValue(puesto(['orders:read']))
    renderEditor()
    await editarNombre('Jefa de piso')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar Cambios' }))
    await waitFor(() => expect(updateConfigsAsync).toHaveBeenCalled(), ESPERA)
    const enviado = (updateConfigsAsync.mock.calls[0][0] as Array<Record<string, unknown>>)[0]
    expect(enviado.displayName).toBe('Jefa de piso')
    expect(enviado).not.toHaveProperty('showAsSeller')
    expect(enviado).not.toHaveProperty('description')
    expect(enviado).not.toHaveProperty('color')
  })

  it('r10 #3 y #4, r12 #1 si la apariencia falla, no se manda nada más y el editor sigue abierto con todo su borrador', async () => {
    // r12 #1: el ADMINISTRADOR que se quita el permiso de editar nombres en el mismo guardado ya no se queda a medias: la
    // Apariencia sale antes que los permisos. Aquí el SERVIDOR la rechaza: nada más se manda.
    const updateConfigsAsync = vi
      .fn(async (_c?: unknown[]) => {})
      .mockRejectedValueOnce({ response: { status: 403, data: { message: 'No tienes permiso para editar nombres de roles' } } })
    h.roleConfig = { ...roleConfigDeFabrica, updateConfigsAsync }
    h.getAll.mockResolvedValue(puesto(nivelesDeFabrica('basico')))
    renderEditor()
    await userEvent.click(await screen.findByTestId('nivel-ampliado', {}, ESPERA))
    await editarNombre('Jefa de piso')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar Cambios' }))
    await waitFor(
      () => expect(h.toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'No se guardó nada: No tienes permiso para editar nombres de roles' })),
      ESPERA,
    )
    expect(h.guardar).not.toHaveBeenCalled()
    expect(h.onClose).not.toHaveBeenCalled()
    expect(screen.getByLabelText('Nombre a Mostrar')).toHaveValue('Jefa de piso')
    expect(screen.getByTestId('nivel-ampliado')).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByRole('button', { name: 'Guardar Cambios' })).toBeEnabled()
  })

  it('r12 #2 si falla la lectura del nombre antes de guardar, no se manda nada y el borrador sigue entero', async () => {
    const updateConfigsAsync = vi.fn(async (_c?: unknown[]) => {})
    h.roleConfig = { ...roleConfigDeFabrica, updateConfigsAsync }
    ;(h as { leerApariencia?: unknown }).leerApariencia = vi.fn(async () => {
      throw { code: 'ECONNABORTED', message: 'timeout of 30000ms exceeded' }
    })
    try {
      h.getAll.mockResolvedValue(puesto(nivelesDeFabrica('basico')))
      renderEditor()
      await userEvent.click(await screen.findByTestId('nivel-ampliado', {}, ESPERA))
      await userEvent.click(await screen.findByRole('button', { name: /Apariencia/ }, ESPERA))
      const desc = await screen.findByLabelText(/^Descripción/, {}, ESPERA)
      await userEvent.type(desc, 'Abre y cierra')
      await userEvent.click(screen.getByRole('button', { name: 'Guardar Cambios' }))
      await waitFor(
        () => expect(h.toast).toHaveBeenCalledWith(expect.objectContaining({ description: expect.stringMatching(/^No se guardó nada: no pudimos leer/) })),
        ESPERA,
      )
      expect(updateConfigsAsync).not.toHaveBeenCalled()
      expect(h.guardar).not.toHaveBeenCalled()
      expect(h.onClose).not.toHaveBeenCalled()
      expect(screen.getByLabelText(/^Descripción/)).toHaveValue('Abre y cierra')
      expect(screen.getByRole('button', { name: 'Guardar Cambios' })).toBeEnabled()
    } finally {
      delete (h as { leerApariencia?: unknown }).leerApariencia
    }
  })

  it('r12 #3 al abrir con la lectura de la Apariencia vieja y otra en camino, los campos esperan la nueva', async () => {
    const viejo = { role: StaffRole.MANAGER, displayName: 'Gerente', isActive: true }
    h.roleConfig = { ...roleConfigDeFabrica, configs: [viejo], configQuery: { data: { configs: [viejo] }, isFetching: true } }
    h.getAll.mockResolvedValue(puesto(['orders:read']))
    renderEditor()
    await screen.findByTestId('nivel-basico', {}, ESPERA)
    expect(screen.getByRole('button', { name: /Apariencia/ })).toBeDisabled()
    const nuevo = { ...viejo, displayName: 'Jefa de piso' }
    h.roleConfig = { ...roleConfigDeFabrica, configs: [nuevo], configQuery: { data: { configs: [nuevo] }, isFetching: false, dataUpdatedAt: Number.MAX_SAFE_INTEGER } }
    volverAPintar()
    await waitFor(() => expect(screen.getByRole('button', { name: /Apariencia/ })).toBeEnabled(), ESPERA)
    await userEvent.click(screen.getByRole('button', { name: /Apariencia/ }))
    expect(await screen.findByLabelText('Nombre a Mostrar', {}, ESPERA)).toHaveValue('Jefa de piso')
  })

  it('r12 #4 una lectura nueva no pisa un campo que el dueño editó, aunque vuelva a teclear el valor de antes', async () => {
    const leido = { role: StaffRole.MANAGER, displayName: 'Gerente', isActive: true }
    h.roleConfig = { ...roleConfigDeFabrica, configs: [leido], configQuery: { data: { configs: [leido] }, dataUpdatedAt: Number.MAX_SAFE_INTEGER } }
    h.getAll.mockResolvedValue(puesto(['orders:read']))
    renderEditor()
    await editarNombre('Jefa de piso')
    const nombre = screen.getByLabelText('Nombre a Mostrar')
    await userEvent.clear(nombre)
    await userEvent.type(nombre, 'Gerente')
    const otra = { ...leido, displayName: 'Encargada' }
    h.roleConfig = { ...roleConfigDeFabrica, configs: [otra], configQuery: { data: { configs: [otra] }, dataUpdatedAt: Number.MAX_SAFE_INTEGER } }
    volverAPintar()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Guardar Cambios' })).toBeEnabled(), ESPERA)
    expect(screen.getByLabelText('Nombre a Mostrar')).toHaveValue('Gerente')
  })

  it('r12 #6 un 504 o un 500 al guardar no dice «no se guardó»: dice que no se sabe y pide «Recargar»', async () => {
    h.getAll.mockResolvedValue(puesto(nivelesDeFabrica('basico')))
    h.guardar.mockRejectedValueOnce({ response: { status: 504, data: '<html>Gateway Timeout</html>' } })
    renderEditor()
    await userEvent.click(await screen.findByTestId('nivel-ampliado', {}, ESPERA))
    await guardar()
    expect(await screen.findByText(/No pudimos confirmar si se guardó/, {}, ESPERA)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Guardar Cambios' })).toBeDisabled()
    expect(h.toast).not.toHaveBeenCalledWith(expect.objectContaining({ description: expect.stringMatching(/Error al actualizar permisos/) }))
  })

  it('r12 #6 la apariencia con un 500 dice que no se sabe si quedó y que repetirla no duplica', async () => {
    const updateConfigsAsync = vi.fn(async (_c?: unknown[]) => {}).mockRejectedValueOnce({ response: { status: 500, data: { message: 'Falló el servidor' } } })
    h.roleConfig = { ...roleConfigDeFabrica, updateConfigsAsync }
    h.getAll.mockResolvedValue(puesto(['orders:read']))
    renderEditor()
    await editarNombre('Jefa de piso')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar Cambios' }))
    await waitFor(
      () =>
        expect(h.toast).toHaveBeenCalledWith(
          expect.objectContaining({ description: expect.stringMatching(/No pudimos confirmar si se guardó la apariencia.*Nada más se mandó.*no duplica/s) }),
        ),
      ESPERA,
    )
    expect(h.onClose).not.toHaveBeenCalled()
  })

  it('r10 #5 mientras «Recargar» espera una lectura que no llega (sin red), la X sí deja salir', async () => {
    h.getAll.mockResolvedValue(puesto(nivelesDeFabrica('basico')))
    h.guardar.mockRejectedValueOnce({
      response: { status: 409, data: { code: 'EDITOR_DESACTUALIZADO', message: 'Recarga la página: los permisos cambiaron desde que la abriste.' } },
    })
    renderEditor()
    await userEvent.click(await screen.findByTestId('nivel-ampliado', {}, ESPERA))
    await guardar()
    h.getAll.mockImplementation(() => new Promise(() => {}))
    await userEvent.click(await screen.findByRole('button', { name: 'Recargar' }, ESPERA))
    const cerrar = screen.getByRole('button', { name: 'Cerrar' })
    expect(cerrar).toBeEnabled()
    await userEvent.click(cerrar)
    await userEvent.click(await screen.findByRole('button', { name: 'Descartar' }, ESPERA))
    expect(h.onClose).toHaveBeenCalled()
  })

  it('r10 #5 y #6 si se pierde la respuesta del guardado, dice que no se sabe si quedó y pide «Recargar»', async () => {
    h.getAll.mockResolvedValue(puesto(nivelesDeFabrica('basico')))
    h.guardar.mockRejectedValueOnce({ code: 'ECONNABORTED', message: 'timeout of 30000ms exceeded' })
    renderEditor()
    await userEvent.click(await screen.findByTestId('nivel-ampliado', {}, ESPERA))
    await guardar()
    expect(await screen.findByText(/No pudimos confirmar si se guardó/, {}, ESPERA)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Recargar' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Guardar Cambios' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Cerrar' })).toBeEnabled()
  })

  it('r11 #1 el nombre que el dueño no tocó se lee justo antes de escribir: no pisa el que otra persona guardó mientras', async () => {
    const updateConfigsAsync = vi.fn(async (_c?: unknown[]) => {})
    const leido = { role: StaffRole.MANAGER, displayName: 'Gerente', description: 'Turno', color: '#6366F1', showAsSeller: false }
    h.roleConfig = { ...roleConfigDeFabrica, configs: [leido], updateConfigsAsync }
    // Desde la última lectura, otra persona le puso «Jefa de piso».
    const leer = vi.fn(async () => ({ configs: [{ ...leido, displayName: 'Jefa de piso' }] }))
    ;(h as { leerApariencia?: unknown }).leerApariencia = leer
    try {
      h.getAll.mockResolvedValue(puesto(nivelesDeFabrica('basico')))
      h.guardar.mockResolvedValue({ success: true, data: { version: V2 } })
      renderEditor()
      await userEvent.click(await screen.findByTestId('nivel-ampliado', {}, ESPERA))
      await userEvent.click(await screen.findByRole('button', { name: /Apariencia/ }, ESPERA))
      const desc = await screen.findByLabelText(/^Descripción/, {}, ESPERA)
      await userEvent.clear(desc)
      await userEvent.type(desc, 'Abre y cierra')
      await guardar()
      await waitFor(() => expect(updateConfigsAsync).toHaveBeenCalled(), ESPERA)
      expect(leer).toHaveBeenCalledWith('v-1', { timeout: 30_000 })
      const enviado = (updateConfigsAsync.mock.calls[0][0] as Array<Record<string, unknown>>)[0]
      expect(enviado).toMatchObject({ displayName: 'Jefa de piso', description: 'Abre y cierra' })
    } finally {
      delete (h as { leerApariencia?: unknown }).leerApariencia
    }
  })

  it('r11 #2 sólo Apariencia y sin respuesta: dice que no se sabe si quedó, que repetirla no duplica, y no cierra', async () => {
    const updateConfigsAsync = vi.fn(async (_c?: unknown[]) => {}).mockRejectedValueOnce({ code: 'ERR_NETWORK', message: 'Network Error' })
    h.roleConfig = { ...roleConfigDeFabrica, updateConfigsAsync }
    h.getAll.mockResolvedValue(puesto(['orders:read']))
    renderEditor()
    await editarNombre('Jefa de piso')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar Cambios' }))
    await waitFor(
      () =>
        expect(h.toast).toHaveBeenCalledWith(
          expect.objectContaining({ description: expect.stringMatching(/No pudimos confirmar si se guardó la apariencia.*no duplica/s) }),
        ),
      ESPERA,
    )
    expect(h.onClose).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Guardar Cambios' })).toBeEnabled()
  })

  it('r11 #3 sin respuesta, salir no dice «sin guardar»: dice que no se sabe si quedó y cómo revisarlo', async () => {
    h.getAll.mockResolvedValue(puesto(nivelesDeFabrica('basico')))
    h.guardar.mockRejectedValueOnce({ code: 'ECONNABORTED', message: 'timeout of 30000ms exceeded' })
    renderEditor()
    await userEvent.click(await screen.findByTestId('nivel-ampliado', {}, ESPERA))
    await guardar()
    expect(await screen.findByText(/si no quedó, vuelve a hacer tus cambios/, {}, ESPERA)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Cerrar' }))
    expect(await screen.findByText(/No pudimos confirmar si tus últimos cambios se guardaron/, {}, ESPERA)).toBeInTheDocument()
  })

  it('r11 #4 «Recargar» con una lectura que no contesta se suelta a los 20 s con su aviso y vuelve a servir', async () => {
    h.getAll.mockResolvedValue(puesto(nivelesDeFabrica('basico')))
    h.guardar.mockRejectedValueOnce({
      response: { status: 409, data: { code: 'EDITOR_DESACTUALIZADO', message: 'Recarga la página: los permisos cambiaron desde que la abriste.' } },
    })
    renderEditor()
    await userEvent.click(await screen.findByTestId('nivel-ampliado', {}, ESPERA))
    await guardar()
    const recargar = await screen.findByRole('button', { name: 'Recargar' }, ESPERA)
    h.getAll.mockImplementation(() => new Promise(() => {}))
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      await userEvent.click(recargar)
      await waitFor(() => expect(screen.getByRole('button', { name: 'Recargar' })).toBeDisabled())
      await act(async () => {
        vi.advanceTimersByTime(20_000)
      })
      await waitFor(() => expect(screen.getByRole('button', { name: 'Recargar' })).toBeEnabled(), ESPERA)
      expect(h.toast).toHaveBeenCalledWith(expect.objectContaining({ description: expect.stringMatching(/No se pudo recargar|Revisa tu conexión/) }))
    } finally {
      vi.useRealTimers()
    }
  })

  it('r13 #1 vaciar «Descripción» sí se manda vacía; «Color predeterminado» está en gris si ya hay un color guardado', async () => {
    const updateConfigsAsync = vi.fn(async (_c?: unknown[]): Promise<unknown> => undefined)
    h.roleConfig = {
      ...roleConfigDeFabrica,
      configs: [{ role: StaffRole.MANAGER, displayName: 'Gerente', description: 'Turno', color: '#6366F1' }],
      updateConfigsAsync,
    }
    h.getAll.mockResolvedValue(puesto(['orders:read']))
    renderEditor()
    await userEvent.click(await screen.findByRole('button', { name: /Apariencia/ }, ESPERA))
    expect(await screen.findByRole('button', { name: /Ya tiene un color guardado/ }, ESPERA)).toBeDisabled()
    await userEvent.clear(screen.getByLabelText(/^Descripción/))
    await userEvent.click(screen.getByRole('button', { name: 'Guardar Cambios' }))
    await waitFor(() => expect(updateConfigsAsync).toHaveBeenCalled(), ESPERA)
    expect((updateConfigsAsync.mock.calls[0][0] as Array<Record<string, unknown>>)[0].description).toBe('')
  })

  it('r13 #2 y #5 tras guardar la Apariencia el campo enseña lo que guardó el SERVIDOR y no queda «sin guardar»', async () => {
    const updateConfigsAsync = aparienciaEnElServidor([{ role: StaffRole.MANAGER, displayName: 'Gerente' }])
    h.getAll.mockResolvedValue(puesto(nivelesDeFabrica('basico')))
    h.guardar.mockRejectedValueOnce(permisoNecesario('orders:read', 'orders:update'))
    renderEditor()
    await userEvent.click(await screen.findByTestId('nivel-ampliado', {}, ESPERA))
    await editarNombre('Jefa de piso ')
    await guardar()
    await waitFor(() => expect(screen.getByLabelText('Nombre a Mostrar')).toHaveValue('Jefa de piso'), ESPERA)
    await userEvent.click(await screen.findByRole('button', { name: 'Apagar las dos' }, ESPERA))
    await waitFor(() => expect(h.guardar).toHaveBeenCalledTimes(2), ESPERA)
    expect(updateConfigsAsync).toHaveBeenCalledTimes(1)
  })

  it('r13 #3 si falla la Apariencia en «Apagar las dos», el aviso y su botón siguen', async () => {
    const updateConfigsAsync = vi.fn(async (_c?: unknown[]): Promise<unknown> => undefined)
    h.roleConfig = { ...roleConfigDeFabrica, updateConfigsAsync }
    h.getAll.mockResolvedValue(puesto(['payments:read', 'tables:read']))
    h.guardar.mockRejectedValueOnce(permisoNecesario('payments:read', 'payments:hidden'))
    renderEditor()
    await buscarPermiso('pagos y transacciones')
    await userEvent.click(await casilla(/Ver pagos y transacciones/))
    await guardar()
    await screen.findByRole('button', { name: 'Apagar las dos' }, ESPERA)
    await editarNombre('Jefa de piso')
    updateConfigsAsync.mockRejectedValueOnce({ response: { status: 403, data: { message: 'No tienes permiso' } } })
    await userEvent.click(screen.getByRole('button', { name: 'Apagar las dos' }))
    await waitFor(() => expect(h.toast).toHaveBeenCalledWith(expect.objectContaining({ description: expect.stringMatching(/No se guardó nada/) })), ESPERA)
    expect(screen.getByRole('button', { name: 'Apagar las dos' })).toBeInTheDocument()
    expect(h.guardar).toHaveBeenCalledTimes(1)
  })

  it('r13 #4 al abrir con la Apariencia vieja, si la lectura nueva falla o se pausa, los campos no enseñan la vieja', async () => {
    const viejo = { role: StaffRole.MANAGER, displayName: 'Gerente', isActive: true }
    h.roleConfig = { ...roleConfigDeFabrica, configs: [viejo], configQuery: { data: { configs: [viejo] }, isFetching: false, isStale: true, dataUpdatedAt: 1 } }
    h.getAll.mockResolvedValue(puesto(['orders:read']))
    renderEditor()
    await screen.findByTestId('nivel-basico', {}, ESPERA)
    expect(screen.getByRole('button', { name: /Apariencia/ })).toBeDisabled()
    const nuevo = { ...viejo, displayName: 'Jefa de piso' }
    h.roleConfig = { ...roleConfigDeFabrica, configs: [nuevo], configQuery: { data: { configs: [nuevo] }, isFetching: false, isStale: false, dataUpdatedAt: Date.now() + 1 } }
    volverAPintar()
    await waitFor(() => expect(screen.getByRole('button', { name: /Apariencia/ })).toBeEnabled(), ESPERA)
    await userEvent.click(screen.getByRole('button', { name: /Apariencia/ }))
    expect(await screen.findByLabelText('Nombre a Mostrar', {}, ESPERA)).toHaveValue('Jefa de piso')
  })

  it('r13 #6 Apariencia sin respuesta: salir dice que no se sabe si quedó', async () => {
    const updateConfigsAsync = vi.fn(async (_c?: unknown[]): Promise<unknown> => {
      lecturaEnCamino()
      throw { code: 'ERR_NETWORK', message: 'Network Error' }
    })
    h.roleConfig = { ...roleConfigDeFabrica, updateConfigsAsync }
    h.getAll.mockResolvedValue(puesto(['orders:read']))
    renderEditor()
    await editarNombre('Jefa de piso')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar Cambios' }))
    await waitFor(() => expect(updateConfigsAsync).toHaveBeenCalled(), ESPERA)
    await userEvent.click(screen.getByRole('button', { name: 'Cerrar' }))
    expect(await screen.findByText(/No pudimos confirmar si tus últimos cambios se guardaron/, {}, ESPERA)).toBeInTheDocument()
  })

  it('r13 #6 «Revertir» sin cambios y sin respuesta: la X no cierra directo, dice que no se sabe si quedó', async () => {
    h.getAll.mockResolvedValue(puesto(['orders:read']))
    h.borrar.mockRejectedValueOnce({ response: { status: 504, data: {} } })
    renderEditor()
    await userEvent.click(await screen.findByRole('button', { name: 'Revertir a Predeterminados' }, ESPERA))
    const dialogos = await screen.findAllByRole('dialog', {}, ESPERA)
    await userEvent.click(within(dialogos[dialogos.length - 1]).getByRole('button', { name: 'Revertir a Predeterminados' }))
    await waitFor(() => expect(h.borrar).toHaveBeenCalled(), ESPERA)
    await screen.findByRole('button', { name: 'Recargar' }, ESPERA)
    await userEvent.click(screen.getByRole('button', { name: 'Cerrar' }))
    expect(await screen.findByText(/No pudimos confirmar si tus últimos cambios se guardaron/, {}, ESPERA)).toBeInTheDocument()
    expect(h.onClose).not.toHaveBeenCalled()
  })

  it('r14 #1 tras guardar la Apariencia, volver a escribir el nombre de antes sí se manda', async () => {
    const updateConfigsAsync = aparienciaEnElServidor([{ role: StaffRole.MANAGER, displayName: 'Gerente' }])
    h.getAll.mockResolvedValue(puesto(['payments:read', 'tables:read']))
    h.guardar.mockRejectedValueOnce(permisoNecesario('payments:read', 'payments:hidden'))
    renderEditor()
    await buscarPermiso('pagos y transacciones')
    await userEvent.click(await casilla(/Ver pagos y transacciones/))
    await editarNombre('Jefa de piso')
    await guardar()
    await screen.findByRole('button', { name: 'Apagar las dos' }, ESPERA)
    await waitFor(() => expect(screen.getByLabelText('Nombre a Mostrar')).toHaveValue('Jefa de piso'), ESPERA)
    const nombre = screen.getByLabelText('Nombre a Mostrar')
    await userEvent.clear(nombre)
    await userEvent.type(nombre, 'Gerente')
    await userEvent.click(screen.getByRole('button', { name: 'Apagar las dos' }))
    await waitFor(() => expect(updateConfigsAsync).toHaveBeenCalledTimes(2), ESPERA)
    expect((updateConfigsAsync.mock.calls[1][0] as Array<{ displayName: string }>)[0].displayName).toBe('Gerente')
  })

  it('r14 #2 Apariencia en duda: «Recargar» no borra la duda al salir, y «Revertir» lo dice', async () => {
    const updateConfigsAsync = vi.fn(async (_c?: unknown[]): Promise<unknown> => {
      lecturaEnCamino()
      throw { code: 'ERR_NETWORK', message: 'Network Error' }
    })
    h.roleConfig = { ...roleConfigDeFabrica, updateConfigsAsync }
    h.getAll.mockResolvedValue(puesto(['orders:read', 'payments:read', 'payments:refund']))
    const qc = renderEditor()
    // Con un cambio de permisos también: mientras la Apariencia espera su lectura, sólo ellos piden «Recargar».
    await userEvent.click(await screen.findByTestId('nivel-ampliado', {}, ESPERA))
    await editarNombre('Jefa de piso')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar Cambios' }))
    await waitFor(() => expect(updateConfigsAsync).toHaveBeenCalled(), ESPERA)
    await lecturaNueva(qc, puesto(['orders:read', 'payments:read'], { version: V2 }))
    await userEvent.click(await screen.findByRole('button', { name: 'Recargar' }, ESPERA))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Recargar' })).not.toBeInTheDocument(), ESPERA)
    await userEvent.click(screen.getByRole('button', { name: 'Revertir a Predeterminados' }))
    const dialogos = await screen.findAllByRole('dialog', {}, ESPERA)
    expect(dialogos[dialogos.length - 1]).toHaveTextContent(/Tampoco sabemos si se guardó la apariencia/)
    await userEvent.click(within(dialogos[dialogos.length - 1]).getByRole('button', { name: 'Cancelar' }))
    await userEvent.click(screen.getByRole('button', { name: 'Cerrar' }))
    expect(await screen.findByText(/No pudimos confirmar si tus últimos cambios se guardaron/, {}, ESPERA)).toBeInTheDocument()
  })

  it('r14 #3 mientras espera la Apariencia nueva, el título no la da por buena', async () => {
    const viejo = { role: StaffRole.MANAGER, displayName: 'Gerente', isActive: true }
    h.roleConfig = { ...roleConfigDeFabrica, configs: [viejo], configQuery: { data: { configs: [viejo] }, isFetching: true } }
    h.getAll.mockResolvedValue(puesto(['orders:read']))
    renderEditor()
    await screen.findByTestId('nivel-basico', {}, ESPERA)
    expect(screen.getAllByText(/^MANAGER …$/).length).toBeGreaterThan(0)
  })

  it('r14 #4 sin red, con las dos lecturas en memoria, no deja guardar ni revertir', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
    qc.setQueryData(['rolePermissions', 'v-1'], puesto(['orders:read', 'payments:read', 'payments:refund']))
    qc.setQueryData(['roleHierarchyInfo'], { success: true, data: { dependenciasDelEditor: DEPS } })
    onlineManager.setOnline(false)
    try {
      renderEditor(qc)
      await screen.findByTestId('nivel-basico', {}, ESPERA)
      await userEvent.click(screen.getByTestId('nivel-ampliado'))
      expect(screen.queryByRole('button', { name: 'Revertir a Predeterminados' })).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Guardar Cambios' })).toBeDisabled()
      expect(h.guardar).not.toHaveBeenCalled()
      expect(h.borrar).not.toHaveBeenCalled()
    } finally {
      onlineManager.setOnline(true)
    }
  })

  it('r15 #1 tras guardar la Apariencia, el nombre que se ve sale de la lectura de después, no de la respuesta del guardado', async () => {
    // Otra persona volvió a poner «Gerente» antes de la lectura: la lista en memoria no cambia (misma referencia).
    const updateConfigsAsync = vi.fn(async (c?: unknown[]): Promise<unknown> => ({ configs: c }))
    h.roleConfig = { ...roleConfigDeFabrica, ...leida([{ role: StaffRole.MANAGER, displayName: 'Gerente' }]), updateConfigsAsync }
    h.getAll.mockResolvedValue(puesto(['payments:read', 'tables:read']))
    h.guardar.mockRejectedValueOnce(permisoNecesario('payments:read', 'payments:hidden'))
    renderEditor()
    await buscarPermiso('pagos y transacciones')
    await userEvent.click(await casilla(/Ver pagos y transacciones/))
    await editarNombre('Jefa de piso')
    await guardar()
    await screen.findByRole('button', { name: 'Apagar las dos' }, ESPERA)
    await waitFor(() => expect(screen.getByLabelText('Nombre a Mostrar')).toHaveValue('Gerente'), ESPERA)
    const nombre = screen.getByLabelText('Nombre a Mostrar')
    await userEvent.clear(nombre)
    await userEvent.type(nombre, 'Jefa de piso')
    await userEvent.click(screen.getByRole('button', { name: 'Apagar las dos' }))
    await waitFor(() => expect(updateConfigsAsync).toHaveBeenCalledTimes(2), ESPERA)
    expect((updateConfigsAsync.mock.calls[1][0] as Array<{ displayName: string }>)[0].displayName).toBe('Jefa de piso')
  })

  it('r15 #2 Apariencia en duda: no deja guardar otra vez hasta que llega la lectura; si quedó, salir no pregunta', async () => {
    const updateConfigsAsync = vi.fn(async (_c?: unknown[]): Promise<unknown> => {
      lecturaEnCamino()
      throw { code: 'ERR_NETWORK', message: 'Network Error' }
    })
    h.roleConfig = { ...roleConfigDeFabrica, ...leida([{ role: StaffRole.MANAGER, displayName: 'Gerente' }]), updateConfigsAsync }
    h.getAll.mockResolvedValue(puesto(['orders:read']))
    renderEditor()
    await editarNombre('Jefa de piso')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar Cambios' }))
    await waitFor(() => expect(updateConfigsAsync).toHaveBeenCalledTimes(1), ESPERA)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Guardar Cambios' })).toBeDisabled(), ESPERA)
    // Llega la lectura: el SERVIDOR sí guardó «Jefa de piso». Lo escrito ya no cuenta como «sin guardar» ni en duda.
    h.roleConfig = { ...h.roleConfig, ...leida([{ role: StaffRole.MANAGER, displayName: 'Jefa de piso' }]) }
    volverAPintar()
    await waitFor(() => expect(screen.getByRole('button', { name: /Apariencia/ })).toBeEnabled(), ESPERA)
    await userEvent.click(screen.getByRole('button', { name: 'Cerrar' }))
    expect(h.onClose).toHaveBeenCalled()
    expect(screen.queryByText(/No pudimos confirmar/)).not.toBeInTheDocument()
  })

  it('r15 #2 Apariencia en duda y la lectura dice que no quedó: lo escrito vuelve a ser «sin guardar» y se puede mandar', async () => {
    const updateConfigsAsync = vi.fn(async (_c?: unknown[]): Promise<unknown> => {
      lecturaEnCamino()
      throw { code: 'ERR_NETWORK', message: 'Network Error' }
    })
    h.roleConfig = { ...roleConfigDeFabrica, ...leida([{ role: StaffRole.MANAGER, displayName: 'Gerente' }]), updateConfigsAsync }
    h.getAll.mockResolvedValue(puesto(['orders:read']))
    renderEditor()
    await editarNombre('Jefa de piso')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar Cambios' }))
    await waitFor(() => expect(updateConfigsAsync).toHaveBeenCalledTimes(1), ESPERA)
    h.roleConfig = { ...h.roleConfig, ...leida([{ role: StaffRole.MANAGER, displayName: 'Gerente' }]) }
    volverAPintar()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Guardar Cambios' })).toBeEnabled(), ESPERA)
    expect(screen.getByLabelText('Nombre a Mostrar')).toHaveValue('Jefa de piso')
    await userEvent.click(screen.getByRole('button', { name: 'Cerrar' }))
    expect(await screen.findByText(i18n.t('rolePermissions.unsavedChangesMessage', { ns: 'settings' }), {}, ESPERA)).toBeInTheDocument()
  })

  it('r15 #3 al abrir con la Apariencia en memoria, aunque sea reciente, se lee otra vez antes de enseñarla', async () => {
    const refetch = vi.fn()
    const viejo = { role: StaffRole.MANAGER, displayName: 'Gerente', isActive: true }
    h.roleConfig = { ...roleConfigDeFabrica, configs: [viejo], configQuery: { data: { configs: [viejo] }, isFetching: false, isStale: false, dataUpdatedAt: 1, refetch } }
    h.getAll.mockResolvedValue(puesto(['orders:read']))
    renderEditor()
    await screen.findByTestId('nivel-basico', {}, ESPERA)
    expect(refetch).toHaveBeenCalled()
    expect(screen.getByRole('button', { name: /Apariencia/ })).toBeDisabled()
    h.roleConfig = { ...roleConfigDeFabrica, ...leida([{ ...viejo, displayName: 'Jefa de piso' }]) }
    volverAPintar()
    await waitFor(() => expect(screen.getByRole('button', { name: /Apariencia/ })).toBeEnabled(), ESPERA)
    await userEvent.click(screen.getByRole('button', { name: /Apariencia/ }))
    expect(await screen.findByLabelText('Nombre a Mostrar', {}, ESPERA)).toHaveValue('Jefa de piso')
  })

  it('r15 #4 si se cae la red con el editor ya cargado, no deja guardar ni revertir hasta que vuelve', async () => {
    h.getAll.mockResolvedValue(puesto(['orders:read', 'payments:read', 'payments:refund']))
    renderEditor()
    await screen.findByTestId('nivel-basico', {}, ESPERA)
    await userEvent.click(screen.getByTestId('nivel-ampliado'))
    expect(screen.getByRole('button', { name: 'Guardar Cambios' })).toBeEnabled()
    try {
      act(() => onlineManager.setOnline(false))
      await waitFor(() => expect(screen.getByRole('button', { name: 'Guardar Cambios' })).toBeDisabled(), ESPERA)
      expect(screen.queryByRole('button', { name: 'Revertir a Predeterminados' })).not.toBeInTheDocument()
    } finally {
      act(() => onlineManager.setOnline(true))
    }
    await waitFor(() => expect(screen.getByRole('button', { name: 'Guardar Cambios' })).toBeEnabled(), ESPERA)
    expect(h.guardar).not.toHaveBeenCalled()
  })

  it('r15 #5 las lecturas del editor tienen límite: una colgada termina en error con «Reintentar» en vez de esperar siempre', async () => {
    h.getAll.mockResolvedValue(puesto(['orders:read']))
    renderEditor()
    await screen.findByTestId('nivel-basico', {}, ESPERA)
    expect(h.getAll).toHaveBeenCalledWith('v-1', { timeout: 30_000 })
    expect(h.hierarchy).toHaveBeenCalledWith({ timeout: 30_000 })
  })

  it('r16 #1 al abrir, una lectura de la Apariencia que ya iba en camino se cancela y sale otra (la que llegue es posterior)', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
    const cancelar = vi.spyOn(qc, 'cancelQueries')
    const refetch = vi.fn()
    h.roleConfig = { ...roleConfigDeFabrica, configQuery: { data: undefined, isFetching: true, refetch } }
    h.getAll.mockResolvedValue(puesto(['orders:read']))
    renderEditor(qc)
    await waitFor(() => expect(refetch).toHaveBeenCalled(), ESPERA)
    expect(cancelar).toHaveBeenCalledWith({ queryKey: ['role-config', 'v-1'] })
    expect(cancelar.mock.invocationCallOrder[0]).toBeLessThan(refetch.mock.invocationCallOrder[0])
  })

  it('r16 #2 con la Apariencia en duda esperando su lectura, una versión nueva de permisos pide «Recargar» y «Revertir» no escribe', async () => {
    const updateConfigsAsync = vi.fn(async (_c?: unknown[]): Promise<unknown> => {
      lecturaEnCamino()
      throw { code: 'ERR_NETWORK', message: 'Network Error' }
    })
    h.roleConfig = { ...roleConfigDeFabrica, ...leida([{ role: StaffRole.MANAGER, displayName: 'Gerente' }]), updateConfigsAsync }
    h.getAll.mockResolvedValue(puesto(['orders:read', 'payments:read', 'payments:refund']))
    const qc = renderEditor()
    await editarNombre('Jefa de piso')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar Cambios' }))
    await waitFor(() => expect(updateConfigsAsync).toHaveBeenCalledTimes(1), ESPERA)
    await lecturaNueva(qc, puesto(['orders:read', 'payments:read'], { version: V2 }))
    expect(await screen.findByRole('button', { name: 'Recargar' }, ESPERA)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Revertir a Predeterminados' })).toBeDisabled()
    expect(h.borrar).not.toHaveBeenCalled()
  })

  it('r16 #3 si la lectura confirma la Apariencia en duda (también sin el espacio final), deja de ser borrador y no se vuelve a mandar', async () => {
    const updateConfigsAsync = vi.fn(async (_c?: unknown[]): Promise<unknown> => {
      lecturaEnCamino()
      throw { code: 'ERR_NETWORK', message: 'Network Error' }
    })
    h.roleConfig = { ...roleConfigDeFabrica, ...leida([{ role: StaffRole.MANAGER, displayName: 'Gerente' }]), updateConfigsAsync }
    h.getAll.mockResolvedValue(puesto(nivelesDeFabrica('basico')))
    renderEditor()
    await editarNombre('Jefa de piso ')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar Cambios' }))
    await waitFor(() => expect(updateConfigsAsync).toHaveBeenCalledTimes(1), ESPERA)
    h.roleConfig = { ...h.roleConfig, ...leida([{ role: StaffRole.MANAGER, displayName: 'Jefa de piso' }]) }
    volverAPintar()
    await waitFor(() => expect(screen.getByRole('button', { name: /Apariencia/ })).toBeEnabled(), ESPERA)
    // Otra persona cambia el nombre: la pestaña lo enseña, porque lo de antes ya no es borrador.
    h.roleConfig = { ...h.roleConfig, ...leida([{ role: StaffRole.MANAGER, displayName: 'Coordinadora' }]) }
    volverAPintar()
    await waitFor(() => expect(screen.getByLabelText('Nombre a Mostrar')).toHaveValue('Coordinadora'), ESPERA)
    await userEvent.click(screen.getByTestId('nivel-ampliado'))
    await guardar()
    expect(updateConfigsAsync).toHaveBeenCalledTimes(1)
  })

  it('r16 #4 si llega otra versión de permisos mientras se lee el nombre, no se escribe nada y sale «Recargar»', async () => {
    const updateConfigsAsync = vi.fn(async (_c?: unknown[]): Promise<unknown> => undefined)
    h.roleConfig = { ...roleConfigDeFabrica, updateConfigsAsync }
    let soltar: () => void = () => {}
    ;(h as { leerApariencia?: unknown }).leerApariencia = () => new Promise(r => (soltar = () => r({ configs: [] })))
    try {
      h.getAll.mockResolvedValue(puesto(nivelesDeFabrica('basico')))
      const qc = renderEditor()
      await userEvent.click(await screen.findByTestId('nivel-ampliado', {}, ESPERA))
      await userEvent.click(await screen.findByRole('button', { name: /Apariencia/ }, ESPERA))
      await userEvent.type(await screen.findByLabelText(/^Descripción/, {}, ESPERA), 'Abre y cierra')
      await userEvent.click(screen.getByRole('button', { name: 'Guardar Cambios' }))
      await lecturaNueva(qc, puesto(nivelesDeFabrica('completo'), { version: V2 }))
      await act(async () => soltar())
      expect(await screen.findByRole('button', { name: 'Recargar' }, ESPERA)).toBeInTheDocument()
      expect(updateConfigsAsync).not.toHaveBeenCalled()
      expect(h.guardar).not.toHaveBeenCalled()
    } finally {
      delete (h as { leerApariencia?: unknown }).leerApariencia
    }
  })

  it('r16 #4 si se cae la red mientras se guarda la Apariencia, los permisos no se mandan y el borrador sigue', async () => {
    const updateConfigsAsync = vi.fn(async (_c?: unknown[]): Promise<unknown> => {
      onlineManager.setOnline(false)
      return undefined
    })
    h.roleConfig = { ...roleConfigDeFabrica, updateConfigsAsync }
    h.getAll.mockResolvedValue(puesto(nivelesDeFabrica('basico')))
    try {
      renderEditor()
      await userEvent.click(await screen.findByTestId('nivel-ampliado', {}, ESPERA))
      await editarNombre('Jefa de piso')
      await userEvent.click(screen.getByRole('button', { name: 'Guardar Cambios' }))
      await waitFor(() => expect(h.toast).toHaveBeenCalledWith(expect.objectContaining({ description: expect.stringMatching(/los permisos no se mandaron/) })), ESPERA)
      expect(h.guardar).not.toHaveBeenCalled()
      expect(h.onClose).not.toHaveBeenCalled()
      expect(screen.getByTestId('nivel-ampliado')).toHaveAttribute('aria-checked', 'true')
    } finally {
      act(() => onlineManager.setOnline(true))
    }
  })

  it('r16 #5 «Apagar las dos» no se ve disponible mientras la Apariencia en duda espera su lectura', async () => {
    const updateConfigsAsync = vi.fn(async (_c?: unknown[]): Promise<unknown> => {
      lecturaEnCamino()
      throw { code: 'ERR_NETWORK', message: 'Network Error' }
    })
    h.roleConfig = { ...roleConfigDeFabrica, ...leida([{ role: StaffRole.MANAGER, displayName: 'Gerente' }]), updateConfigsAsync }
    h.getAll.mockResolvedValue(puesto(['payments:read', 'tables:read']))
    h.guardar.mockRejectedValueOnce(permisoNecesario('payments:read', 'payments:hidden'))
    renderEditor()
    await buscarPermiso('pagos y transacciones')
    await userEvent.click(await casilla(/Ver pagos y transacciones/))
    await guardar()
    await screen.findByRole('button', { name: 'Apagar las dos' }, ESPERA)
    await editarNombre('Jefa de piso')
    await userEvent.click(screen.getByRole('button', { name: 'Apagar las dos' }))
    await waitFor(() => expect(updateConfigsAsync).toHaveBeenCalledTimes(1), ESPERA)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Apagar las dos' })).toBeDisabled(), ESPERA)
  })

  it('r16 #6 si la lectura de la Apariencia en duda dice «sin permiso», los permisos sí se pueden guardar', async () => {
    const updateConfigsAsync = vi.fn(async (_c?: unknown[]): Promise<unknown> => {
      h.roleConfig = { ...h.roleConfig, configQuery: { data: undefined, isFetching: false, isError: true, error: { response: { status: 403 } } } as never }
      throw { code: 'ERR_NETWORK', message: 'Network Error' }
    })
    h.roleConfig = { ...roleConfigDeFabrica, ...leida([{ role: StaffRole.MANAGER, displayName: 'Gerente' }]), updateConfigsAsync }
    h.getAll.mockResolvedValue(puesto(nivelesDeFabrica('basico')))
    renderEditor()
    await userEvent.click(await screen.findByTestId('nivel-ampliado', {}, ESPERA))
    await editarNombre('Jefa de piso')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar Cambios' }))
    await waitFor(() => expect(updateConfigsAsync).toHaveBeenCalledTimes(1), ESPERA)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Guardar Cambios' })).toBeEnabled(), ESPERA)
    await guardar()
    expect(updateConfigsAsync).toHaveBeenCalledTimes(1)
  })
})
