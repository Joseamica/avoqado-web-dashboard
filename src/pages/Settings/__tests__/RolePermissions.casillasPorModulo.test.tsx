import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import i18n from '@/i18n'
import { StaffRole } from '@/types'
import { PERMISSION_CATEGORIES } from '@/lib/permissions/roleHierarchy'
import { casillasDeCategorias, casillasDelNivel, nivelDeLaLista } from '@/lib/permissions/nivelesDePermisos'
import {
  DASHBOARD_SUPER_CATEGORIES,
  TPV_SUPER_CATEGORIES,
  filterCategoriesByModules,
  filterPermissionsBySearch,
} from '@/lib/permissions/permissionGroups'

/**
 * Ajustes → Roles y permisos (hz:99e19f75:D27; founder, 26-dic): las casillas de una función que se prende por módulo sólo las ve el
 * negocio que tiene ese módulo. Un dueño marcó «Retirar efectivo» (comisiones de promotores) creyendo que era sacar dinero de la caja.
 * Esconder no quita: lo que el puesto ya tenía guardado se manda igual.
 */
const ESPERA = { timeout: 15000 }
vi.setConfig({ testTimeout: 60000 })

const SERIALIZADO = [
  'cash-out:read',
  'cash-out:view_own',
  'cash-out:withdraw',
  'cash-out:manage',
  'cash-out:report',
  'manual-sales:create',
  'inventory:org-manage',
]
const MARCA_BLANCA = ['goals:org-manage']
const POR_MODULO = [...SERIALIZADO, ...MARCA_BLANCA]

const h = vi.hoisted(() => ({
  modules: new Set<string>(),
  getAll: vi.fn(),
  update: vi.fn(),
  roleConfig: {
    getDisplayName: (r: string) => r,
    configs: [] as unknown[],
    configQuery: { data: [] as unknown[], dataUpdatedAt: Number.MAX_SAFE_INTEGER },
    updateConfigsAsync: async () => {},
    isUpdating: false,
  },
}))

const auth = {
  staffInfo: { role: 'OWNER' },
  checkFeatureAccess: () => true,
  checkModuleAccess: (code: string) => h.modules.has(code),
}
vi.mock('@/context/AuthContext', () => ({ useAuth: () => auth }))
vi.mock('@/hooks/use-tier-feature-access', () => ({
  useVenueTier: () => ({ hasFeatureAccess: () => false, isLoading: false, isResolved: true }),
}))
vi.mock('@/hooks/use-role-config', () => ({
  useRoleConfig: () => h.roleConfig,
  roleConfigQueryKey: (v: string | null) => ['role-config', v],
}))
vi.mock('@/services/role-config.service', async importOriginal => ({
  ...(await importOriginal<object>()),
  default: { getRoleConfigs: () => Promise.resolve({ configs: h.roleConfig.configs }) },
}))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: () => {} }) }))
vi.mock('@/services/rolePermission.service', () => ({
  default: {
    getAllRolePermissions: (...a: unknown[]) => h.getAll(...a),
    updateRolePermissions: (...a: unknown[]) => h.update(...a),
    deleteRolePermissions: async () => ({}),
    getRoleHierarchyInfo: async () => ({ success: true, data: {} }),
  },
}))

import PermissionEditorModal from '../components/PermissionEditorModal'

function renderEditor() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <PermissionEditorModal open onClose={() => {}} role={StaffRole.WAITER} venueId="v-1" />
    </QueryClientProvider>,
  )
}

const visiblesCon = (...modulos: string[]) => {
  const tiene = (m: string) => modulos.includes(m)
  return [...filterCategoriesByModules(DASHBOARD_SUPER_CATEGORIES, tiene), ...filterCategoriesByModules(TPV_SUPER_CATEGORIES, tiene)]
}
const casillasCon = (...modulos: string[]) => casillasDeCategorias(visiblesCon(...modulos).flatMap(s => s.categoryKeys))

beforeAll(async () => {
  Element.prototype.hasPointerCapture = () => false
  Element.prototype.releasePointerCapture = () => {}
  await i18n.changeLanguage('es')
})

beforeEach(() => {
  h.modules = new Set()
  h.getAll.mockReset()
  h.update.mockReset()
  h.getAll.mockResolvedValue({
    success: true,
    data: [
      {
        role: StaffRole.WAITER,
        permissions: ['panel:access', 'home:read', 'menu:read', 'orders:read', ...POR_MODULO],
        deniedPermissions: [],
        isCustom: true,
        modifiedBy: null,
        modifiedAt: null,
      },
    ],
  })
  h.update.mockResolvedValue({ success: true, data: {} })
})

describe('Roles y permisos — casillas de una función que se prende por módulo', () => {
  it('un negocio sin módulos no ve ninguna; con cada módulo se ven las suyas y nada más cambia', () => {
    const sin = casillasCon()
    expect(POR_MODULO.filter(p => sin.has(p))).toEqual([])
    const conSerializado = casillasCon('SERIALIZED_INVENTORY')
    expect(SERIALIZADO.filter(p => !conSerializado.has(p))).toEqual([])
    expect(MARCA_BLANCA.filter(p => conSerializado.has(p))).toEqual([])
    const conTodo = casillasCon('SERIALIZED_INVENTORY', 'WHITE_LABEL_DASHBOARD')
    // Con los dos módulos se ve el catálogo entero: nadie pierde una casilla.
    expect(
      Object.values(PERMISSION_CATEGORIES)
        .flatMap(c => [...c.permissions])
        .filter(p => !conTodo.has(p)),
    ).toEqual([])
    // Lo único escondido son las de módulo («Verificación de ventas» ya lo estaba). «Inventario serializado» NO se esconde: se vende.
    expect([...conTodo].filter(p => !sin.has(p) && !p.startsWith('sale-verifications:')).sort()).toEqual([...POR_MODULO].sort())
    // Codex r1 #2: el stock de la marca blanca funciona con su propio módulo, así que ahí también se ve y se puede apagar.
    expect(casillasCon('WHITE_LABEL_DASHBOARD').has('inventory:org-manage')).toBe(true)
    expect(casillasCon('WHITE_LABEL_DASHBOARD').has('cash-out:withdraw')).toBe(false)
    expect(sin.has('serialized-inventory:sell')).toBe(true)
    expect(sin.has('inventory:read')).toBe(true)
  })

  it('en la pantalla: sin módulos no salen y con ellos sí, con «Retiros de comisiones» en vez de «Retiros de efectivo»', async () => {
    const { unmount } = renderEditor()
    await screen.findAllByRole('checkbox', {}, ESPERA)
    expect(screen.getAllByText('Inventario').length).toBeGreaterThan(0)
    for (const nombre of [
      'Retiros de efectivo',
      'Retiros de comisiones',
      'Metas del negocio',
      'Ventas manuales',
      'Inventario a nivel negocio',
    ]) {
      expect(screen.queryByText(nombre)).not.toBeInTheDocument()
    }
    unmount()

    h.modules = new Set(['SERIALIZED_INVENTORY', 'WHITE_LABEL_DASHBOARD'])
    renderEditor()
    await screen.findAllByRole('checkbox', {}, ESPERA)
    for (const nombre of ['Retiros de comisiones', 'Metas del negocio', 'Ventas manuales', 'Inventario a nivel negocio']) {
      expect(screen.getAllByText(nombre).length).toBeGreaterThan(0)
    }
    expect(screen.queryByText('Retiros de efectivo')).not.toBeInTheDocument()
  })

  it('buscar «retirar efectivo» sin módulos sólo lleva a «Cajón de efectivo»', () => {
    const t = i18n.getFixedT('es', 'settings') as never
    const claves = filterPermissionsBySearch(visiblesCon(), 'retirar efectivo', t).flatMap(s => s.categoryKeys)
    expect(claves).toEqual(['CASH_DRAWER'])
  })

  it('guardar sin módulos conserva lo escondido que el puesto ya tenía', async () => {
    renderEditor()
    const casillas = await screen.findAllByRole('checkbox', {}, ESPERA)
    await userEvent.click(casillas.find(c => !c.hasAttribute('disabled'))!)
    await userEvent.click(screen.getByRole('button', { name: 'Guardar Cambios' }))
    await waitFor(() => expect(h.update).toHaveBeenCalled(), ESPERA)
    const [, , permissions, denied] = h.update.mock.calls[0] as [string, StaffRole, string[], string[]]
    expect(POR_MODULO.filter(p => !permissions.includes(p))).toEqual([])
    expect((denied ?? []).filter(p => POR_MODULO.includes(p))).toEqual([])
  })

  it('el nivel no dice «le faltan casillas» por algo que no se ve', () => {
    const visibles = casillasCon()
    const marcadas = casillasDelNivel('completo').filter(p => visibles.has(p))
    expect(nivelDeLaLista(marcadas, visibles)).toEqual({ nivel: 'completo' })
  })
})
