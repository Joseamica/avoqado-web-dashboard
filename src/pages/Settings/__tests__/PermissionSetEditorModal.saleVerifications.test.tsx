import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import i18n from '@/i18n'
import type { PermissionSet } from '@/services/permissionSet.service'

/**
 * Ajustes → Roles y permisos → conjuntos de permisos: «Verificación de ventas» es de PlayTelecom
 * (founder, 2-nov), así que sólo aparece en tiendas con SERIALIZED_INVENTORY. Esconderla no le
 * quita nada al conjunto: lo que ya tenía se guarda igual.
 */
const ESPERA = { timeout: 15000 }
vi.setConfig({ testTimeout: 60000 })

const h = vi.hoisted(() => ({ modules: new Set<string>(), update: vi.fn(), create: vi.fn() }))

const auth = { checkModuleAccess: (code: string) => h.modules.has(code) }
vi.mock('@/context/AuthContext', () => ({ useAuth: () => auth }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: () => {} }) }))
// hz:1c2e2347:D3: el editor no abre sin el mapa de dependencias del SERVIDOR; aquí uno vacío (estas pruebas no son de dependencias).
vi.mock('@/services/rolePermission.service', () => ({
  default: { getRoleHierarchyInfo: async () => ({ success: true, data: { dependenciasDelEditor: {} } }) },
}))
vi.mock('@/services/permissionSet.service', () => ({
  default: { update: (...a: unknown[]) => h.update(...a), create: (...a: unknown[]) => h.create(...a) },
}))

import PermissionSetEditorModal from '../components/PermissionSetEditorModal'

const conjunto: PermissionSet = {
  id: 'ps-1',
  venueId: 'v-1',
  name: 'Back-office',
  description: null,
  permissions: ['home:read', 'sale-verifications:review'],
  color: null,
  createdBy: null,
  createdAt: '2026-11-01T00:00:00.000Z',
  updatedAt: '2026-11-01T00:00:00.000Z',
  _count: { staffVenues: 0 },
}

function renderEditor(permissionSet: PermissionSet | null = conjunto) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <PermissionSetEditorModal open onClose={() => {}} permissionSet={permissionSet} venueId="v-1" />
    </QueryClientProvider>,
  )
}

beforeAll(async () => {
  Element.prototype.hasPointerCapture = () => false
  Element.prototype.releasePointerCapture = () => {}
  await i18n.changeLanguage('es')
})

beforeEach(() => {
  h.modules = new Set()
  h.update.mockReset()
  h.update.mockResolvedValue({ success: true, data: conjunto })
  h.create.mockReset()
  h.create.mockResolvedValue({ success: true, data: conjunto })
})

describe('Conjuntos de permisos — «Verificación de ventas»', () => {
  it('no aparece en una tienda sin SERIALIZED_INVENTORY, y guardar conserva lo que el conjunto ya tenía', async () => {
    renderEditor()
    await screen.findAllByRole('checkbox', {}, ESPERA)
    expect(screen.queryByText('Verificación de ventas')).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Guardar Cambios' }))
    await waitFor(() => expect(h.update).toHaveBeenCalled(), ESPERA)
    expect(h.update.mock.calls[0][2].permissions).toContain('sale-verifications:review')
  })

  it('aparece en una tienda con SERIALIZED_INVENTORY', async () => {
    h.modules = new Set(['SERIALIZED_INVENTORY'])
    renderEditor()
    expect(await screen.findByText('Verificación de ventas', {}, ESPERA)).toBeInTheDocument()
  })
})

// hz:99e19f75:D27: lo mismo para las demás casillas que se prenden por módulo.
describe('Conjuntos de permisos — casillas de una función que se prende por módulo', () => {
  const NOMBRES = ['Retiros de comisiones', 'Metas del negocio', 'Ventas manuales', 'Inventario a nivel negocio']

  it('sin módulos no salen, y guardar conserva lo que el conjunto ya tenía', async () => {
    renderEditor({ ...conjunto, permissions: ['home:read', 'cash-out:withdraw', 'goals:org-manage', 'inventory:org-manage'] })
    await screen.findAllByRole('checkbox', {}, ESPERA)
    for (const nombre of [...NOMBRES, 'Retiros de efectivo']) expect(screen.queryByText(nombre)).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Guardar Cambios' }))
    await waitFor(() => expect(h.update).toHaveBeenCalled(), ESPERA)
    expect(h.update.mock.calls[0][2].permissions).toEqual(
      expect.arrayContaining(['cash-out:withdraw', 'goals:org-manage', 'inventory:org-manage']),
    )
  })

  it('con los módulos salen todas', async () => {
    h.modules = new Set(['SERIALIZED_INVENTORY', 'WHITE_LABEL_DASHBOARD'])
    renderEditor()
    await screen.findAllByRole('checkbox', {}, ESPERA)
    for (const nombre of NOMBRES) expect(screen.getAllByText(nombre).length).toBeGreaterThan(0)
  })

  // Codex r1 #1: el nivel de fábrica trae permisos de módulo; el conjunto nuevo se guardaba con casillas que el dueño no ve.
  const crearDesdeElNivel = async (nivel: RegExp) => {
    renderEditor(null)
    await userEvent.type(await screen.findByPlaceholderText(/Líder de Barra/, {}, ESPERA), 'Encargada')
    await userEvent.click(screen.getByRole('button', { name: nivel }))
    await userEvent.click(screen.getByRole('button', { name: /Personalizar/ }))
    await screen.findAllByRole('checkbox', {}, ESPERA)
    await userEvent.click(screen.getByRole('button', { name: /^Guardar/ }))
    await waitFor(() => expect(h.create).toHaveBeenCalled(), ESPERA)
    return h.create.mock.calls[0][1].permissions as string[]
  }
  const deModulo = (l: string[]) =>
    l.filter(p => /^(cash-out|goals|manual-sales|sale-verifications):|^inventory:org-manage$/.test(p)).sort()

  it.each([
    [/^Mejorado/, ['cash-out:read', 'cash-out:report', 'sale-verifications:approve', 'sale-verifications:review']],
    [
      /^Completo/,
      [
        'cash-out:manage',
        'cash-out:read',
        'cash-out:report',
        'inventory:org-manage',
        'sale-verifications:approve',
        'sale-verifications:review',
      ],
    ],
  ])('un conjunto nuevo desde %s no guarda lo que no se ve; con los módulos sí lo trae', async (nivel, conModulo) => {
    const sin = await crearDesdeElNivel(nivel)
    expect(deModulo(sin)).toEqual([])
    cleanup()
    h.create.mockClear()
    h.modules = new Set(['SERIALIZED_INVENTORY', 'WHITE_LABEL_DASHBOARD'])
    const con = await crearDesdeElNivel(nivel)
    expect(deModulo(con)).toEqual(conModulo)
    // Lo demás del nivel es idéntico: sólo se quitó lo de módulo.
    expect(con.filter(p => !conModulo.includes(p)).sort()).toEqual([...sin].sort())
  })
})
