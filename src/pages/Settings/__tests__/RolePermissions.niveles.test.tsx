import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import i18n from '@/i18n'
import { StaffRole } from '@/types'
import { PERMISSION_CATEGORIES } from '@/lib/permissions/roleHierarchy'
import { DEPENDENCIAS_DEL_EDITOR } from '@/lib/permissions/__fixtures__/dependenciasDelEditor.fixture'
import { casillasDelNivel } from '@/lib/permissions/nivelesDePermisos'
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
    configQuery: { data: [] as unknown[] },
    updateConfigsAsync: async () => {},
    isUpdating: false,
  },
}))

const auth = { staffInfo: { role: 'OWNER' }, checkFeatureAccess: (_f: string) => true, checkModuleAccess: () => true }
vi.mock('@/context/AuthContext', () => ({ useAuth: () => auth }))
vi.mock('@/hooks/use-role-config', () => ({ useRoleConfig: () => h.roleConfig }))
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

  it('subir a Ampliado avisa a cuánta gente cambia y qué dinero sube, y guarda el mismo cambios de siempre', async () => {
    h.getAll.mockResolvedValue(puesto(nivelesDeFabrica('basico')))
    renderEditor()
    await userEvent.click(await screen.findByTestId('nivel-ampliado', {}, ESPERA))
    const aviso = await screen.findByRole('dialog')
    expect(aviso).toHaveTextContent('Esto cambia lo que pueden hacer 3 personas con este puesto.')
    expect(aviso).toHaveTextContent(/Dinero que sube:.*Realizar reembolsos/)
    expect(h.guardar).not.toHaveBeenCalled()
    await userEvent.click(within(aviso).getByRole('button', { name: 'Aplicar nivel' }))
    await waitFor(() => expect(radio('ampliado')).toHaveAttribute('aria-checked', 'true'), ESPERA)

    const [, , cambios, version] = await guardar()
    expect(cambios.desmarcar).toEqual([])
    expect(cambios.marcar).toEqual(expect.arrayContaining(['payments:refund', 'orders:comp', 'orders:void']))
    expect(version).toBe(V1)
  })

  it('bajar a Básico avisa el dinero que baja y manda lo quitado', async () => {
    h.getAll.mockResolvedValue(puesto(nivelesDeFabrica('ampliado')))
    renderEditor()
    expect(await screen.findByTestId('nivel-ampliado', {}, ESPERA)).toHaveAttribute('aria-checked', 'true')
    await userEvent.click(radio('basico'))
    const aviso = await screen.findByRole('dialog')
    expect(aviso).toHaveTextContent(/Dinero que baja:.*Realizar reembolsos/)
    await userEvent.click(within(aviso).getByRole('button', { name: 'Aplicar nivel' }))
    const [, , cambios] = await guardar()
    expect(cambios.marcar).toEqual([])
    expect(cambios.desmarcar).toEqual(expect.arrayContaining(['payments:refund', 'orders:comp']))
  })

  it('Cancelar el aviso no cambia nada', async () => {
    h.getAll.mockResolvedValue(puesto(nivelesDeFabrica('basico')))
    renderEditor()
    await userEvent.click(await screen.findByTestId('nivel-completo', {}, ESPERA))
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancelar' }))
    expect(radio('basico')).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByRole('button', { name: 'Guardar Cambios' })).toBeDisabled()
  })

  it('con «Todos los permisos» prendido el selector está apagado y lo explica', async () => {
    h.getAll.mockResolvedValue(puesto(TODAS as string[], { accesoTotal: true }))
    renderEditor()
    expect(await screen.findByText('Apaga «Todos los permisos» para elegir un nivel.', {}, ESPERA)).toBeInTheDocument()
    expect(radio('basico')).toBeDisabled()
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
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Aplicar nivel' }))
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
    const aviso = await screen.findByRole('dialog')
    await userEvent.click(within(aviso).getByRole('button', { name: 'Aplicar nivel' }))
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

  it('un aviso de nivel abierto se cierra si el puesto cambió por detrás (otra persona lo guardó)', async () => {
    h.getAll.mockResolvedValue(puesto(nivelesDeFabrica('basico')))
    const qc = renderEditor()
    await userEvent.click(await screen.findByTestId('nivel-ampliado', {}, ESPERA))
    await screen.findByRole('dialog')
    h.getAll.mockResolvedValue(puesto([...nivelesDeFabrica('basico'), 'payments:refund'], { version: V2 }))
    await act(async () => {
      await qc.invalidateQueries({ queryKey: ['rolePermissions', 'v-1'] })
    })
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Aplicar nivel' })).not.toBeInTheDocument(), ESPERA)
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
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Aplicar nivel' }))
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
    expect(screen.queryByRole('button', { name: 'Aplicar nivel' })).not.toBeInTheDocument()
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

describe('Roles y permisos — rumbo C: el aviso es lo que se guarda', () => {
  const marcarDelAviso = () =>
    screen
      .getAllByTestId(/^aviso-marcar-/)
      .map(e => e.getAttribute('data-testid')!.replace('aviso-marcar-', ''))
      .sort()

  it('el aviso lista TODO lo que sube, también «Gestionar tipos de pago» que no está en la lista de dinero, igual que el PUT', async () => {
    h.getAll.mockResolvedValue(puesto(nivelesDeFabrica('basico')))
    renderEditor()
    await userEvent.click(await screen.findByTestId('nivel-completo', {}, ESPERA))
    const aviso = await screen.findByRole('dialog')
    expect(aviso).toHaveTextContent('Gestionar tipos de pago')
    const delAviso = marcarDelAviso()
    await userEvent.click(within(aviso).getByRole('button', { name: 'Aplicar nivel' }))
    const [, , cambios] = await guardar()
    expect([...cambios.marcar].sort()).toEqual(delAviso)
  })

  it('el aviso lista TODO lo que baja, igual que el PUT', async () => {
    h.getAll.mockResolvedValue(puesto(nivelesDeFabrica('ampliado')))
    renderEditor()
    await userEvent.click(await screen.findByTestId('nivel-basico', {}, ESPERA))
    const aviso = await screen.findByRole('dialog')
    const bajan = screen
      .getAllByTestId(/^aviso-desmarcar-/)
      .map(e => e.getAttribute('data-testid')!.replace('aviso-desmarcar-', ''))
      .sort()
    await userEvent.click(within(aviso).getByRole('button', { name: 'Aplicar nivel' }))
    const [, , cambios] = await guardar()
    expect([...cambios.desmarcar].sort()).toEqual(bajan)
  })

  it('repetir un nivel con casillas omitidas no dice «ya tiene exactamente ese nivel»', async () => {
    auth.staffInfo.role = StaffRole.ADMIN
    h.getAll.mockResolvedValue(puesto(nivelesDeFabrica('basico')))
    renderEditor()
    await userEvent.click(await screen.findByTestId('nivel-completo', {}, ESPERA))
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Aplicar nivel' }))
    await userEvent.click(await screen.findByTestId('nivel-completo', {}, ESPERA))
    const aviso = await screen.findByRole('dialog')
    expect(aviso).not.toHaveTextContent('ya tiene exactamente ese nivel')
    expect(aviso).toHaveTextContent('No se aplicaron')
  })
})

/**
 * La prueba que cierra la familia «el aviso no dice lo que se guarda» (D12, r3): en cada combinación de puesto, toques a mano,
 * nivel y funciones apagadas, lo que lista el aviso es EXACTAMENTE el cuerpo del PUT, y ese cuerpo nunca manda lo que el puesto
 * ya tenía ni quita lo que no tenía.
 */
describe('Roles y permisos — el aviso del nivel es el cuerpo del PUT (tabla)', () => {
  const delAviso = (prefijo: 'marcar' | 'desmarcar') =>
    screen
      .queryAllByTestId(new RegExp(`^aviso-${prefijo}-`))
      .map(e => e.getAttribute('data-testid')!.replace(`aviso-${prefijo}-`, ''))
      .sort()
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
        (['basico', 'ampliado', 'completo'] as const).map(nivel => [nombre, inicial, aMano, sinMesas, nivel] as const),
      ),
    ),
  )
  for (const [n, inicial, aMano, sinMesas, nivel] of casos)
    it(`${n} · a mano ${aMano} · sin mesas ${sinMesas} · nivel ${nivel}`, async () => {
      ;(auth as { checkFeatureAccess: (f: string) => boolean }).checkFeatureAccess = f => !(sinMesas && f === 'RESERVATIONS')
      h.getAll.mockResolvedValue(puesto(inicial))
      renderEditor()
      await screen.findByTestId('nivel-basico', {}, ESPERA)
      if (aMano) {
        for (const [texto, nombre] of [
          ['Exportar datos de analíticas', /Exportar datos de analíticas/],
          ['Fusionar cuentas', /Fusionar cuentas/],
        ] as const) {
          const caja = await screen.findByPlaceholderText('Buscar permisos...', {}, ESPERA)
          await userEvent.clear(caja)
          await userEvent.type(caja, texto)
          await userEvent.click(await casilla(nombre))
          for (const b of ['Activar las dos', 'Apagar las dos']) {
            const confirmar = screen.queryAllByRole('button', { name: b })
            if (confirmar.length) await userEvent.click(confirmar[0])
          }
        }
      }
      await userEvent.click(screen.getByTestId(`nivel-${nivel}`))
      const aviso = await screen.findByRole('dialog')
      const marcar = delAviso('marcar')
      const desmarcar = delAviso('desmarcar')
      const aplicar = within(aviso).getByRole('button', { name: 'Aplicar nivel' })
      if (marcar.length + desmarcar.length === 0) {
        expect(aplicar).toBeDisabled()
        return
      }
      await userEvent.click(aplicar)
      const [, , cambios] = await guardar()
      expect([...cambios.marcar].sort()).toEqual(marcar)
      expect([...cambios.desmarcar].sort()).toEqual(desmarcar)
      for (const p of cambios.marcar) expect(inicial).not.toContain(p)
      for (const p of cambios.desmarcar) expect(inicial).toContain(p)
    })
})

describe('Roles y permisos — nada se toca mientras se guarda (r3 #1)', () => {
  it('mientras responde el guardado de la apariencia el selector de nivel está apagado', async () => {
    let terminar: () => void = () => {}
    h.roleConfig = {
      ...roleConfigDeFabrica,
      configQuery: { data: [{ role: StaffRole.MANAGER, displayName: 'Gerente', isActive: true }] },
      updateConfigsAsync: () => new Promise<void>(r => (terminar = r)),
    }
    h.getAll.mockResolvedValue(puesto(nivelesDeFabrica('basico')))
    renderEditor()
    await userEvent.click((await screen.findAllByText('Apariencia', {}, ESPERA))[0])
    await userEvent.type(await screen.findByLabelText(/Nombre/, {}, ESPERA), ' X')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar Cambios' }))
    await waitFor(() => expect(radio('completo')).toBeDisabled(), ESPERA)
    await act(async () => terminar())
  })
})
