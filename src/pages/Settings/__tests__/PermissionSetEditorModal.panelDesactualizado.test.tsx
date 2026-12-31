import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import i18n from '@/i18n'
import type { PermissionSet } from '@/services/permissionSet.service'

/**
 * Permisos 4d-1 (hz:a3cf9914:D28): una pestaña abierta antes de que las casillas cambien de significado guarda un conjunto y el
 * SERVIDOR contesta 409 PANEL_DESACTUALIZADO sin escribir nada. El editor lo dice con el texto del SERVIDOR y «Recargar», que carga
 * el panel nuevo (releer el conjunto no bastaría: las casillas viejas vienen dentro de esta página). Otro error sigue en el aviso.
 */
const ESPERA = { timeout: 15000 }
vi.setConfig({ testTimeout: 60000 })
const PANEL = 'Hay una versión nueva del panel: recarga la página del navegador para guardar los permisos.'

const h = vi.hoisted(() => ({ update: vi.fn(), create: vi.fn(), toast: vi.fn(), recargarPanel: vi.fn() }))

vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ checkModuleAccess: () => false }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: h.toast }) }))
// hz:1c2e2347:D3: el editor no abre sin el mapa de dependencias del SERVIDOR; aquí uno vacío (estas pruebas no son de dependencias).
vi.mock('@/services/rolePermission.service', () => ({
  default: {
    getAllRolePermissions: async () => ({ success: true, data: [] }),
    getRoleHierarchyInfo: async () => ({ success: true, data: { dependenciasDelEditor: {} } }),
  },
}))
vi.mock('@/services/permissionSet.service', () => ({
  default: { update: (...a: unknown[]) => h.update(...a), create: (...a: unknown[]) => h.create(...a) },
}))
vi.mock('@/lib/permissions/editorDePermisos', async importOriginal => ({
  ...(await importOriginal<object>()),
  recargarElPanel: () => h.recargarPanel(),
}))

import PermissionSetEditorModal from '../components/PermissionSetEditorModal'

const conjunto: PermissionSet = {
  id: 'ps-1',
  venueId: 'v-1',
  name: 'Caja',
  description: null,
  permissions: ['panel:access', 'home:read', 'orders:read', 'orders:comp'],
  color: null,
  createdBy: null,
  createdAt: '2026-11-01T00:00:00.000Z',
  updatedAt: '2026-11-01T00:00:00.000Z',
  _count: { staffVenues: 0 },
}

async function guardar() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <PermissionSetEditorModal open onClose={() => {}} permissionSet={conjunto} venueId="v-1" />
    </QueryClientProvider>,
  )
  await screen.findByPlaceholderText('Buscar permisos...', {}, ESPERA)
  await userEvent.click(screen.getByRole('button', { name: 'Guardar Cambios' }))
  await waitFor(() => expect(h.update).toHaveBeenCalled(), ESPERA)
}

beforeAll(async () => {
  Element.prototype.hasPointerCapture = () => false
  Element.prototype.releasePointerCapture = () => {}
  await i18n.changeLanguage('es')
})

beforeEach(() => {
  h.update.mockReset()
  h.create.mockReset()
  h.toast.mockReset()
  h.recargarPanel.mockReset()
})

describe('conjunto guardado desde un panel viejo', () => {
  it('dice el texto del SERVIDOR y «Recargar» carga la página completa', async () => {
    h.update.mockRejectedValue({ response: { status: 409, data: { message: PANEL, code: 'PANEL_DESACTUALIZADO' } } })
    await guardar()
    expect(await screen.findByText(PANEL, {}, ESPERA)).toBeInTheDocument()
    expect(h.toast).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Recargar' }))
    expect(h.recargarPanel).toHaveBeenCalledTimes(1)
  })

  it('otra persona cambió el conjunto mientras estaba abierto: su texto y «Recargar» (Codex 4d código r4 #4)', async () => {
    const OTRA = 'Recarga la página: los permisos cambiaron desde que la abriste.'
    h.update.mockRejectedValue({ response: { status: 409, data: { message: OTRA, code: 'EDITOR_DESACTUALIZADO' } } })
    await guardar()
    expect(await screen.findByText(OTRA, {}, ESPERA)).toBeInTheDocument()
    expect(h.toast).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Recargar' }))
    expect(h.recargarPanel).toHaveBeenCalledTimes(1)
  })

  it('🔴 hz:58b9ff48:D4: el nombre ya lo usa otro conjunto: el aviso dice el motivo del SERVIDOR y no pide recargar', async () => {
    const REPETIDO = 'Ya existe un conjunto de permisos con ese nombre. Elige otro.'
    h.update.mockRejectedValue({ response: { status: 409, data: { message: REPETIDO, code: 'NOMBRE_REPETIDO' } } })
    await guardar()
    await waitFor(
      () => expect(h.toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive', description: REPETIDO })),
      ESPERA,
    )
    expect(screen.queryByRole('button', { name: 'Recargar' })).not.toBeInTheDocument()
  })

  describe('🔴 hz:76b83345:D1: quien guarda no puede otorgar una casilla: el aviso dice cuál', () => {
    const TECHO = 'No puedes otorgar permisos que tu rol no tiene: Cerrar periodos y registrar pagos, Ver tokens de IA'
    const message = 'No puedes otorgar permisos que tu rol no tiene: staffpay:close, billing:tokens:read'
    const rechazo = { response: { status: 403, data: { message, code: 'TECHO_DE_PERMISOS' } } }

    it('al editar', async () => {
      h.update.mockRejectedValue(rechazo)
      await guardar()
      await waitFor(
        () =>
          expect(h.toast).toHaveBeenCalledWith({
            title: 'Error al actualizar el conjunto de permisos',
            description: TECHO,
            variant: 'destructive',
          }),
        ESPERA,
      )
    })

    it('al crear', async () => {
      h.create.mockRejectedValue(rechazo)
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
      render(
        <QueryClientProvider client={qc}>
          <PermissionSetEditorModal open onClose={() => {}} permissionSet={null} venueId="v-1" />
        </QueryClientProvider>,
      )
      await userEvent.type(await screen.findByPlaceholderText('Ej: Líder de Barra', {}, ESPERA), 'Barra')
      await userEvent.click(screen.getByRole('button', { name: /^Estándar/ }))
      await userEvent.click(screen.getByRole('button', { name: 'Guardar' }))
      await waitFor(
        () =>
          expect(h.toast).toHaveBeenCalledWith({
            title: 'Error al crear el conjunto de permisos',
            description: TECHO,
            variant: 'destructive',
          }),
        ESPERA,
      )
    })
  })

  it('otro error sigue con su aviso de siempre y sin «Recargar»', async () => {
    h.update.mockRejectedValue({ response: { status: 500, data: { message: 'falló' } } })
    await guardar()
    await waitFor(
      () => expect(h.toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive', description: undefined })),
      ESPERA,
    )
    expect(screen.queryByRole('button', { name: 'Recargar' })).not.toBeInTheDocument()
  })
})

describe('doble clic en «Guardar» (hz:7930a176:D1)', () => {
  it('sólo sale UNA petición aunque el segundo clic llegue antes de que el botón se apague', async () => {
    h.update.mockReturnValue(new Promise(() => {})) // sigue en vuelo
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
    render(
      <QueryClientProvider client={qc}>
        <PermissionSetEditorModal open onClose={() => {}} permissionSet={conjunto} venueId="v-1" />
      </QueryClientProvider>,
    )
    await screen.findByPlaceholderText('Buscar permisos...', {}, ESPERA)
    const boton = screen.getByRole('button', { name: 'Guardar Cambios' })
    // Los dos clics caen en el mismo instante: el estado «guardando» de la mutación todavía no llega al botón.
    await act(async () => {
      boton.click()
      boton.click()
    })
    expect(h.update).toHaveBeenCalledTimes(1)
  })
})
