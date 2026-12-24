import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import i18n from '@/i18n'
import { StaffRole } from '@/types'
import { casillasDelNivel } from '@/lib/permissions/nivelesDePermisos'
import { DEPENDENCIAS_DEL_EDITOR } from '@/lib/permissions/__fixtures__/dependenciasDelEditor.fixture'

/**
 * hz:99e19f75:D6 — «Roles y permisos» escondía Reservaciones y Mesas a quien las tiene por su PLAN: sólo miraba la función
 * suelta. Aquí corre el candado de verdad (`useVenueTier`), el mismo del menú; sólo se simulan las lecturas al SERVIDOR.
 */
const ESPERA = { timeout: 10000 }
vi.setConfig({ testTimeout: 60000 })

const h = vi.hoisted(() => ({
  plan: vi.fn(),
  acceso: vi.fn(),
  getAll: vi.fn(),
  guardar: vi.fn(),
  sueltas: [] as string[],
}))

const venue = { id: 'v-1', slug: 'negocio', status: 'ACTIVE' }
const auth = {
  user: { venues: [venue] } as { venues: (typeof venue)[] } | null,
  activeVenue: venue as typeof venue | null,
  staffInfo: { role: 'OWNER' },
  checkFeatureAccess: (f: string) => h.sueltas.includes(f),
  checkModuleAccess: () => true,
  getVenueBySlug: () => auth.activeVenue,
  checkVenueAccess: () => true,
  isAuthenticated: true,
  isLoading: false,
}
vi.mock('@/context/AuthContext', () => ({ useAuth: () => auth }))
// El mismo objeto en cada vuelta, como la consulta de verdad: uno nuevo reinicia el editor.
const apariencia = {
  getDisplayName: (r: string) => r,
  configs: [],
  configQuery: { data: [], dataUpdatedAt: Number.MAX_SAFE_INTEGER },
  isUpdating: false,
}
vi.mock('@/hooks/use-role-config', () => ({
  useRoleConfig: () => apariencia,
  roleConfigQueryKey: (v: string | null) => ['role-config', v],
}))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: () => {} }) }))
vi.mock('@/services/access.service', () => ({ default: { getAccess: () => h.acceso() } }))
vi.mock('@/services/planOffer.service', () => ({ planOfferService: { get: () => Promise.reject(new Error('sin oferta')) } }))
vi.mock('@/services/features.service', async importOriginal => ({
  ...(await importOriginal<object>()),
  getVenuePlanTierInfo: () => h.plan(),
}))
vi.mock('@/services/permissionSet.service', () => ({ default: { getAll: async () => ({ data: [] }) } }))
vi.mock('@/services/rolePermission.service', () => ({
  default: {
    getAllRolePermissions: () => h.getAll(),
    getRoleHierarchyInfo: async () => ({ success: true, data: { dependenciasDelEditor: DEPENDENCIAS_DEL_EDITOR } }),
    guardarCambios: (...a: unknown[]) => h.guardar(...a),
  },
}))

import RolePermissions from '../RolePermissions'

// Como contesta hoy `/plan-tier`: `grantedFeatureCodes` es la lista completa de lo que tiene, sueltas incluidas; el plan es sólo el nombre.
const DEL_PLAN: Record<string, string[]> = { FREE: [], PRO: ['RESERVATIONS', 'TABLE_SERVICE', 'LOYALTY_PROGRAM'] }
const plan = (tier: string, extra: object = {}) => ({
  tier,
  accessSchemaVersion: 1,
  grandfathered: false,
  exempt: false,
  grantedFeatureCodes: DEL_PLAN[tier],
  ...extra,
})
const DE_FABRICA = ['home:read', 'analytics:read', 'orders:read', 'orders:create', 'menu:read', 'products:read']

const pintar = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const pagina = () => (
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/venues/negocio/settings/roles']}>
        <Routes>
          <Route path="/venues/:slug/settings/roles" element={<RolePermissions />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  )
  const { rerender } = render(pagina())
  return () => rerender(pagina())
}
const abrir = async () => userEvent.click(await screen.findByRole('button', { name: /CASHIER/ }, ESPERA))
const buscador = () => screen.findByPlaceholderText('Buscar permisos...', {}, ESPERA)
// La lista de celular (en jsdom se pintan las dos): enseña cada casilla aunque la categoría esté apagada entera.
const casilla = async (nombre: RegExp) => (await screen.findAllByRole('switch', { name: nombre }, ESPERA))[0]
const nadaEncontrado = () => screen.findAllByText(i18n.t('rolePermissions.noResultsFound', { ns: 'settings' }), {}, ESPERA)
const buscarReserv = async () => userEvent.type(await buscador(), 'reserv')

beforeAll(async () => {
  Element.prototype.hasPointerCapture = () => false
  Element.prototype.releasePointerCapture = () => {}
  await i18n.changeLanguage('es')
})

beforeEach(() => {
  h.sueltas = []
  Object.assign(auth, { user: { venues: [venue] }, activeVenue: venue })
  h.plan.mockReset().mockResolvedValue(plan('PRO'))
  h.acceso
    .mockReset()
    .mockResolvedValue({ role: 'OWNER', whiteLabelEnabled: false, corePermissions: ['*:*'], enabledFeatures: [], featureAccess: {} })
  h.guardar.mockReset().mockResolvedValue({ success: true, data: {} })
  puesto(DE_FABRICA)
})

function puesto(abiertos: string[]) {
  h.getAll.mockReset().mockResolvedValue({
    success: true,
    data: [
      {
        role: StaffRole.CASHIER,
        permissions: abiertos,
        deniedPermissions: [],
        isCustom: true,
        staffCount: 1,
        listaExacta: true,
        admiteCambios: true,
        accesoTotal: false,
        permisosAbiertos: abiertos,
        version: '2026-12-01T10:00:00.000Z',
      },
    ],
  })
}

describe('Roles y permisos — las casillas de lo que trae el plan (hz:99e19f75:D6)', () => {
  const casos: Array<[string, () => void, boolean]> = [
    ['Pro sin la función suelta', () => {}, true],
    ['Gratis', () => h.plan.mockResolvedValue(plan('FREE')), false],
    [
      'Gratis con la función suelta',
      () => {
        h.sueltas = ['RESERVATIONS']
        h.plan.mockResolvedValue(plan('FREE', { grantedFeatureCodes: ['RESERVATIONS'] }))
      },
      true,
    ],
    ['el plan no se pudo leer (como el menú: se ven)', () => h.plan.mockRejectedValue(new Error('500')), true],
    [
      'marca blanca con la función suelta (no pierde lo que hoy ve)',
      () => {
        h.sueltas = ['RESERVATIONS']
        h.acceso.mockResolvedValue({
          role: 'OWNER',
          whiteLabelEnabled: true,
          corePermissions: ['*:*'],
          enabledFeatures: [],
          featureAccess: {},
        })
      },
      true,
    ],
  ]
  for (const [nombre, prepara, seVen] of casos)
    it(`${nombre}: al buscar «reserv» ${seVen ? 'salen' : 'no salen'} las casillas`, async () => {
      prepara()
      pintar()
      await abrir()
      await buscarReserv()
      if (seVen) expect(await casilla(/^Ver reservaciones/)).not.toBeChecked()
      else {
        await nadaEncontrado()
        expect(screen.queryByText('Ver reservaciones')).not.toBeInTheDocument()
      }
    })

  it.each(['TABLE_SERVICE', 'RESERVATIONS'])('Gratis que compró sólo %s: encuentra «Actualizar estado de mesas»', async suelta => {
    h.plan.mockResolvedValue(plan('FREE', { grantedFeatureCodes: [suelta] }))
    pintar()
    await abrir()
    await userEvent.type(await buscador(), 'estado de mesas')
    expect(await casilla(/^Actualizar estado de mesas/)).toBeInTheDocument()
  })

  it('el Pro ve Lealtad, que sí trae su plan', async () => {
    pintar()
    await abrir()
    await buscador()
    expect((await screen.findAllByText('Programa de Lealtad', {}, ESPERA)).length).toBeGreaterThan(0)
  })

  // hz:99e19f75:D16: contar piezas por producto y ver existencias en el POS es de todos los planes, y lo deciden estas casillas.
  it.each(['FREE', 'PRO'])('%s ve Inventario y puede quitarle al puesto la sección del punto de venta', async tier => {
    h.plan.mockResolvedValue(plan(tier))
    puesto([...DE_FABRICA, 'inventory:read', 'inventory:adjust', 'inventory:pos-section'])
    pintar()
    await abrir()
    await userEvent.type(await buscador(), 'inventory:')
    expect(await casilla(/^Ajustar cantidades de inventario/)).toBeChecked()
    await userEvent.click(await casilla(/^Entrar a «Inventario» en el punto de venta/))
    await userEvent.click(screen.getByRole('button', { name: 'Guardar Cambios' }))
    await waitFor(() => expect(h.guardar).toHaveBeenCalledTimes(1), ESPERA)
    expect(h.guardar.mock.calls[0][2]).toMatchObject({ marcar: [], desmarcar: ['inventory:pos-section'] })
  })

  it('mientras el plan carga no se enseña una lista que luego cambie: ni casillas en el editor ni nivel en la tabla', async () => {
    let llega: (v: unknown) => void = () => {}
    h.plan.mockImplementation(() => new Promise(r => (llega = r)))
    pintar()
    expect(await screen.findByTestId('nivel-de-CASHIER', {}, ESPERA)).toBeEmptyDOMElement()
    await abrir()
    await act(async () => void (await new Promise(r => setTimeout(r, 300))))
    expect(screen.queryByPlaceholderText('Buscar permisos...')).not.toBeInTheDocument()
    await act(async () => llega(plan('FREE')))
    await buscarReserv()
    await nadaEncontrado()
    expect(screen.getByTestId('nivel-de-CASHIER')).not.toBeEmptyDOMElement()
  })

  it('al recargar la página la sesión llega después que la pantalla: el nivel tampoco se adelanta', async () => {
    h.plan.mockImplementation(() => new Promise(() => {}))
    Object.assign(auth, { user: null, activeVenue: null })
    const repintar = pintar()
    await act(async () => void (await new Promise(r => setTimeout(r, 100))))
    Object.assign(auth, { user: { venues: [venue] }, activeVenue: venue })
    repintar()
    expect(await screen.findByTestId('nivel-de-CASHIER', {}, ESPERA)).toBeEmptyDOMElement()
  })

  it('una lectura del plan que no termina no deja el editor cargando para siempre', async () => {
    h.plan.mockImplementation(() => new Promise(() => {}))
    pintar()
    await abrir()
    await buscarReserv()
    expect(await casilla(/^Ver reservaciones/)).toBeInTheDocument()
  })

  it('un puesto que ya traía permisos escondidos los enseña como están', async () => {
    puesto([...DE_FABRICA, 'reservations:read'])
    pintar()
    await abrir()
    await buscarReserv()
    expect(await casilla(/^Ver reservaciones/)).toBeChecked()
    expect(await casilla(/^Crear reservaciones/)).not.toBeChecked()
  })

  for (const [nombre, extra] of [
    ['los traía', ['reservations:read', 'tables:read']],
    ['no los traía', []],
  ] as const)
    it(`guardar OTRA casilla no toca Reservaciones ni Mesas (${nombre})`, async () => {
      puesto([...DE_FABRICA, ...extra])
      pintar()
      await abrir()
      await userEvent.type(await buscador(), 'Exportar datos de analíticas')
      await userEvent.click(await casilla(/^Exportar datos de analíticas/))
      const juntas = screen.queryAllByRole('button', { name: /^Activar/ })
      if (juntas.length) await userEvent.click(juntas[0])
      await userEvent.click(screen.getByRole('button', { name: 'Guardar Cambios' }))
      await waitFor(() => expect(h.guardar).toHaveBeenCalledTimes(1), ESPERA)
      const cambios = h.guardar.mock.calls[0][2] as { marcar: string[]; desmarcar: string[] }
      expect(cambios.marcar).toContain('analytics:export')
      expect(cambios.desmarcar).toEqual([])
      expect([...cambios.marcar, ...cambios.desmarcar].filter(p => /^(reservations|tables):/.test(p))).toEqual([])
    })

  // A este puesto sólo le falta una casilla de Lealtad para ser «Básico»: el nivel depende de si el plan la enseña.
  it.each([
    ['PRO', 'Personalizado', 'nivel-personalizado'],
    ['FREE', 'Básico', 'nivel-basico'],
  ])('la tabla y el editor dicen el mismo nivel con las casillas del plan (%s: %s)', async (tier, nivel, enEditor) => {
    h.plan.mockResolvedValue(plan(tier))
    puesto(casillasDelNivel('basico').filter(c => c !== 'loyalty:read'))
    pintar()
    const enTabla = await screen.findByTestId('nivel-de-CASHIER', {}, ESPERA)
    await waitFor(() => expect(enTabla).toHaveTextContent(nivel), ESPERA)
    await abrir()
    const marca = await screen.findByTestId(enEditor, {}, ESPERA)
    if (tier === 'FREE') expect(marca).toHaveAttribute('aria-checked', 'true')
  })
})
