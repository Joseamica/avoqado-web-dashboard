import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import i18n from '@/i18n'
import { DEFAULT_PERMISSIONS } from '@/lib/permissions/defaultPermissions'
import type { PermissionSet } from '@/services/permissionSet.service'
import { StaffRole } from '@/types'

/**
 * Ajustes → Roles y permisos → «Crear Conjunto» (hz:e255fb63:D8): si el servidor rechaza el conjunto, el aviso dice el
 * motivo que mandó («No puedes otorgar permisos que tu rol no tiene: …»). Antes sólo salía «Error al crear el conjunto de
 * permisos» y el motivo se tiraba.
 */
const ESPERA = { timeout: 15000 }
vi.setConfig({ testTimeout: 60000 })

const h = vi.hoisted(() => ({ toast: vi.fn(), create: vi.fn(), update: vi.fn() }))

const auth = { checkModuleAccess: () => false }
vi.mock('@/context/AuthContext', () => ({ useAuth: () => auth }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: h.toast }) }))
vi.mock('@/services/permissionSet.service', () => ({
  default: { create: (...a: unknown[]) => h.create(...a), update: (...a: unknown[]) => h.update(...a) },
}))

import PermissionSetEditorModal from '../components/PermissionSetEditorModal'

const MOTIVO = 'No puedes otorgar permisos que tu rol no tiene: commissions:payout'
const rechazo = { response: { status: 403, data: { message: MOTIVO } } }

const conjunto: PermissionSet = {
  id: 'ps-1',
  venueId: 'v-1',
  name: 'Líder de barra',
  description: null,
  permissions: ['home:read'],
  color: null,
  createdBy: null,
  createdAt: '2026-11-01T00:00:00.000Z',
  updatedAt: '2026-11-01T00:00:00.000Z',
  _count: { staffVenues: 0 },
}

function renderEditor(permissionSet: PermissionSet | null) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <PermissionSetEditorModal open onClose={() => {}} permissionSet={permissionSet} venueId="v-1" />
    </QueryClientProvider>,
  )
}

async function crearConNivel(nivel: string) {
  renderEditor(null)
  await userEvent.type(await screen.findByPlaceholderText('Ej: Líder de Barra', {}, ESPERA), 'Líder de barra')
  await userEvent.click(screen.getByRole('button', { name: new RegExp(`^${nivel}`) }))
  await userEvent.click(screen.getByRole('button', { name: 'Guardar' }))
  await waitFor(() => expect(h.create).toHaveBeenCalled(), ESPERA)
}

beforeAll(async () => {
  Element.prototype.hasPointerCapture = () => false
  Element.prototype.releasePointerCapture = () => {}
  await i18n.changeLanguage('es')
})

beforeEach(() => {
  h.toast.mockReset()
  h.create.mockReset()
  h.update.mockReset()
})

describe('Conjuntos de permisos — el aviso de error dice el motivo del servidor', () => {
  it('🔴 al crear: «Error al crear…» con el motivo que mandó el servidor', async () => {
    h.create.mockRejectedValue(rechazo)
    await crearConNivel('Estándar')

    await waitFor(() => expect(h.toast).toHaveBeenCalled(), ESPERA)
    expect(h.toast).toHaveBeenCalledWith({
      title: 'Error al crear el conjunto de permisos',
      description: MOTIVO,
      variant: 'destructive',
    })
  })

  it('🔴 al editar: «Error al actualizar…» con el motivo que mandó el servidor', async () => {
    h.update.mockRejectedValue(rechazo)
    renderEditor(conjunto)
    await screen.findAllByRole('checkbox', {}, ESPERA)
    await userEvent.click(screen.getByRole('button', { name: 'Guardar Cambios' }))

    await waitFor(() => expect(h.toast).toHaveBeenCalled(), ESPERA)
    expect(h.toast).toHaveBeenCalledWith({
      title: 'Error al actualizar el conjunto de permisos',
      description: MOTIVO,
      variant: 'destructive',
    })
  })

  it('sin motivo del servidor (se cayó la red) queda el texto fijo, sin inventar otro', async () => {
    h.create.mockRejectedValue(new Error('Network Error'))
    await crearConNivel('Estándar')

    await waitFor(() => expect(h.toast).toHaveBeenCalled(), ESPERA)
    expect(h.toast).toHaveBeenCalledWith({
      title: 'Error al crear el conjunto de permisos',
      description: undefined,
      variant: 'destructive',
    })
  })
})

describe('Conjuntos de permisos — cada nivel manda la fábrica de su rol', () => {
  it.each([
    ['Estándar', StaffRole.CASHIER],
    ['Mejorado', StaffRole.MANAGER],
    ['Completo', StaffRole.ADMIN],
  ])('«%s» guarda los permisos de fábrica de %s, comodines incluidos', async (nivel, rol) => {
    h.create.mockResolvedValue({ success: true, data: conjunto })
    await crearConNivel(nivel)

    // Los tres niveles traen «Ver el historial de ventas de todo el equipo»: el guardado no lo marca como quitado.
    expect(h.create.mock.calls[0][1]).toEqual({
      name: 'Líder de barra',
      permissions: DEFAULT_PERMISSIONS[rol],
      withoutTeamSalesHistory: false,
    })
    expect(h.toast).toHaveBeenCalledWith({ title: 'Conjunto de permisos creado' })
  })

  it('el nivel «Completo» lleva los comodines que el servidor le pide igual a dueño y administrador', () => {
    for (const rol of [StaffRole.ADMIN, StaffRole.OWNER]) {
      expect(DEFAULT_PERMISSIONS[rol]).toEqual(expect.arrayContaining(['tpv-payments:*', 'serialized-inventory:*']))
    }
  })
})
