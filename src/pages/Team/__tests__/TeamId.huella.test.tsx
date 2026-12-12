// Huella en lugar del PIN (hz:45c542ef:D1): la ficha enseña la huella registrada y, con teams:update, la quita.
// Sin huella (SERVIDOR viejo, o `null`) la ficha se ve igual que hoy.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import TeamId from '../TeamId'

type Mutacion = {
  mutate: ReturnType<typeof vi.fn>
  mutateAsync: ReturnType<typeof vi.fn>
  isPending: boolean
  isPaused: boolean
  cancelarEnPausa: ReturnType<typeof vi.fn>
}
const m = vi.hoisted(() => ({
  // No son vi.fn: `mockReset: true` (vitest.config) los borraría antes de cada prueba.
  sinPermiso: [] as string[],
  rolDeQuienMira: 'OWNER',
  rolDelServidor: null as string | null,
  marcaBlanca: false,
  modoMarcaBlanca: false,
  getTeamMember: vi.fn(),
  historial: vi.fn(),
  resumen: vi.fn(),
  positions: vi.fn(),
  asignarHook: vi.fn(),
  cambiarHook: vi.fn(),
  terminarHook: vi.fn(),
  quitarMiembro: vi.fn(),
  quitarHuella: vi.fn(),
  toast: vi.fn(),
}))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, o?: unknown) => (o && typeof o === 'object' && !('defaultValue' in o) ? `${k}:${JSON.stringify(o)}` : k),
    i18n: { language: 'es' },
  }),
}))
vi.mock('@/hooks/use-access', () => ({
  useAccess: () => ({ can: (p: string) => !m.sinPermiso.includes(p), role: m.rolDelServidor }),
}))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({
    venueId: 'v1',
    venueSlug: 'centro',
    isWhiteLabelMode: m.modoMarcaBlanca,
    venue: { settings: { attendanceEnabled: true } },
    fullBasePath: '/venues/centro',
  }),
}))
vi.mock('@/hooks/useWhiteLabelConfig', () => ({ useWhiteLabelConfig: () => ({ isWhiteLabelEnabled: m.marcaBlanca }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: m.toast }) }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ staffInfo: { role: m.rolDeQuienMira } }) }))
vi.mock('@/context/BreadcrumbContext', () => ({ useBreadcrumb: () => ({ setCustomSegment: () => {}, clearCustomSegment: () => {} }) }))
vi.mock('@/hooks/use-role-config', () => ({
  useRoleConfig: () => ({ getDisplayName: (r: string) => `rol:${r}`, isRoleActive: () => true }),
}))
vi.mock('@/utils/datetime', () => ({
  useVenueDateTime: () => ({
    formatDate: (d: unknown) => `sede:${String(d)}`,
    formatCalendarDate: (d: string) => d,
    // UTC+14: el día de la sede casi nunca coincide con el del navegador (ni con UTC), así que no puede pasar por casualidad.
    venueTimezone: 'Pacific/Kiritimati',
  }),
}))
vi.mock('@/services/team.service', () => ({
  default: {
    getTeamMember: (...a: unknown[]) => m.getTeamMember(...a),
    getDeactivationImpact: () => Promise.resolve({}),
    removeTeamMember: (...a: unknown[]) => m.quitarMiembro(...a),
    quitarHuella: (...a: unknown[]) => m.quitarHuella(...a),
  },
}))
// `useInvalidarConteosDePuesto` y `rhKeys` son los de verdad (se prueba que la ficha refresca [rh, sede]); lo demás se finge.
vi.mock('@/hooks/useRh', async importOriginal => ({
  ...(await importOriginal<typeof import('@/hooks/useRh')>()),
  useStaffAssignments: (s?: string, p?: number) => m.historial(s, p),
  usePayOverview: (s?: string, e?: boolean) => m.resumen(s, e),
  usePositions: (o: unknown, e?: boolean) => m.positions(o, e),
  useAssignPosition: () => m.asignarHook(),
  useChangeAssignment: () => m.cambiarHook(),
  useEndAssignment: () => m.terminarHook(),
}))
vi.mock('../components/WorkScheduleSection', () => ({ WorkScheduleSection: () => <div data-testid="seccion-horario" /> }))
vi.mock('../components/NivelDePagoSection', () => ({ NivelDePagoSection: () => <div data-testid="seccion-nivel" /> }))
vi.mock('../components/StaffDocuments', () => ({ StaffDocuments: () => <div data-testid="seccion-expediente" /> }))
vi.mock('../components/TeamCommissionSection', () => ({ default: () => <div data-testid="seccion-comisiones" /> }))
vi.mock('../components/EditTeamMemberForm', () => ({ default: () => <div data-testid="form-editar-miembro" /> }))
vi.mock('@/components/ui/full-screen-modal', () => ({
  // El Dialog de editar miembro (real) pregunta si vive dentro de un modal de pantalla completa.
  useIsInsideFullScreenModal: () => false,
  FullScreenModal: ({
    open,
    children,
    actions,
    onClose,
  }: {
    open: boolean
    children: ReactNode
    actions?: ReactNode
    onClose: () => void
  }) =>
    open ? (
      <div>
        <button type="button" onClick={onClose}>
          cerrar-modal
        </button>
        {actions}
        {children}
      </div>
    ) : null,
}))
vi.mock('@/components/ui/select', () => import('@/test/nativeSelectShim'))

const miembro = (o: Record<string, unknown> = {}) => ({
  id: 'sv1',
  staffId: 's1',
  firstName: 'Ana',
  lastName: 'Ruiz',
  email: 'ana@ejemplo.mx',
  role: 'CASHIER',
  active: true,
  startDate: '2026-01-05',
  endDate: null,
  pin: null,
  totalSales: 1000,
  totalTips: 100,
  totalOrders: 10,
  averageRating: 0,
  permissionSetId: null,
  permissionSetName: null,
  venue: { id: 'v1', name: 'Centro', organization: { name: 'Org' } },
  ...o,
})
const huella = (o: Record<string, unknown> = {}) => ({
  revision: 'rev-1',
  registradaAt: '2026-12-01T16:00:00.000Z',
  registradaPorNombre: 'Gerente de prueba',
  ...o,
})
const consulta = <T,>(data: T) => ({ data, isLoading: false, isError: false, refetch: vi.fn() })
const mutacion = () => ({
  mutate: vi.fn(),
  mutateAsync: vi.fn().mockResolvedValue({}),
  isPending: false,
  isPaused: false,
  cancelarEnPausa: vi.fn(),
})

// La respuesta del SERVIDOR se retiene a mano: así se ve qué pasa mientras la red tarda.
function respuestaRetenida<T>() {
  let resolver!: (v: T) => void
  let rechazar!: (e: unknown) => void
  const promesa = new Promise<T>((res, rej) => {
    resolver = res
    rechazar = rej
  })
  return { promesa, resolver, rechazar }
}

beforeEach(() => {
  m.sinPermiso = []
  m.rolDeQuienMira = 'OWNER'
  m.rolDelServidor = null
  m.marcaBlanca = false
  m.modoMarcaBlanca = false
  m.getTeamMember.mockResolvedValue(miembro({ huellaDactilar: huella() }))
  m.historial.mockReturnValue(consulta({ data: [], total: 0, hasMore: false }))
  m.resumen.mockReturnValue(consulta({ comisiones: [], nivelDeClase: null, propinas: { regla: 'ATIENDE_LUEGO_COBRA' } }))
  m.positions.mockReturnValue(consulta({ data: [], total: 0, hasMore: false }))
  m.asignarHook.mockReturnValue(mutacion())
  m.cambiarHook.mockReturnValue(mutacion())
  m.terminarHook.mockReturnValue(mutacion())
})

async function montar() {
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  render(
    <QueryClientProvider client={cliente}>
      <MemoryRouter initialEntries={['/venues/centro/team/sv1']}>
        <Routes>
          <Route path="/venues/:slug/team/:memberId" element={<TeamId />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  await screen.findByRole('heading', { name: 'Ana Ruiz' })
  return cliente
}
// TanStack avisa del dato nuevo un instante después de que termina el refetch: se espera a que la pantalla lo pinte.
const recargada = () =>
  act(async () => {
    await new Promise(r => setTimeout(r, 20))
  })
const abrirDialogo = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'detail.labels.huellaQuitar' }))
  return within(await screen.findByRole('alertdialog'))
}

describe('Huella en la ficha de la persona (hz:45c542ef:D1)', () => {
  it.each([
    ['sin el campo (SERVIDOR viejo)', {}],
    ['con huellaDactilar null', { huellaDactilar: null }],
  ])('sin huella la ficha no cambia: %s', async (_n, extra) => {
    m.getTeamMember.mockResolvedValue(miembro(extra))
    await montar()
    expect(screen.queryByText('detail.labels.huella')).toBeNull()
    expect(screen.queryByText(/huellaRegistrada/)).toBeNull()
    expect(screen.queryByRole('button', { name: 'detail.labels.huellaQuitar' })).toBeNull()
  })

  it('con huella dice cuándo (hora de la sede), quién y que sirve en todas las cajas', async () => {
    await montar()
    expect(screen.getByText('detail.labels.huella')).toBeInTheDocument()
    expect(
      screen.getByText('detail.labels.huellaRegistrada:{"fecha":"sede:2026-12-01T16:00:00.000Z","quien":"Gerente de prueba"}'),
    ).toBeInTheDocument()
  })

  it('si el SERVIDOR no sabe quién la registró, no dice «por»', async () => {
    m.getTeamMember.mockResolvedValue(miembro({ huellaDactilar: huella({ registradaPorNombre: null }) }))
    await montar()
    expect(screen.getByText('detail.labels.huellaRegistradaSinNombre:{"fecha":"sede:2026-12-01T16:00:00.000Z"}')).toBeInTheDocument()
    expect(screen.queryByText(/huellaRegistrada:/)).toBeNull()
  })

  it('sin teams:update se ve la huella pero no hay «Quitar»', async () => {
    m.sinPermiso = ['teams:update']
    await montar()
    expect(screen.getByText('detail.labels.huella')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'detail.labels.huellaQuitar' })).toBeNull()
  })

  it('Quitar confirma, llama una sola vez con la revisión que se ve y refresca la ficha (doble clic incluido)', async () => {
    const r = respuestaRetenida<{ quitada: true }>()
    m.quitarHuella.mockReturnValue(r.promesa)
    // El refetch queda retenido: la fila tiene que desaparecer ANTES de que llegue (sin el setQueryData no desaparece).
    const refetch = respuestaRetenida<ReturnType<typeof miembro>>()
    m.getTeamMember.mockResolvedValueOnce(miembro({ huellaDactilar: huella() })).mockReturnValueOnce(refetch.promesa)
    await montar()
    const dialogo = await abrirDialogo()
    expect(dialogo.getByText('detail.labels.huellaQuitarConfirmar:{"nombre":"Ana Ruiz"}')).toBeInTheDocument()
    expect(m.quitarHuella).not.toHaveBeenCalled()
    const confirmar = dialogo.getByRole('button', { name: 'detail.labels.huellaQuitar' })
    fireEvent.click(confirmar)
    fireEvent.click(confirmar)
    await waitFor(() => expect(m.quitarHuella).toHaveBeenCalledTimes(1))
    expect(m.quitarHuella).toHaveBeenCalledWith('v1', 'sv1', 'rev-1')
    r.resolver({ quitada: true })
    await waitFor(() => expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'detail.labels.huellaQuitada' })))
    await waitFor(() => expect(m.getTeamMember).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    // La fila desaparece sin esperar a la recarga.
    expect(screen.queryByText('detail.labels.huella')).toBeNull()
    refetch.resolver(miembro({ huellaDactilar: null }))
  })

  it('mientras quita, el diálogo sigue abierto y el botón dice «Quitando…» y está apagado', async () => {
    const r = respuestaRetenida<{ quitada: true }>()
    m.quitarHuella.mockReturnValue(r.promesa)
    await montar()
    const dialogo = await abrirDialogo()
    fireEvent.click(dialogo.getByRole('button', { name: 'detail.labels.huellaQuitar' }))
    const quitando = await dialogo.findByRole('button', { name: 'detail.labels.huellaQuitando' })
    expect(quitando).toBeDisabled()
    expect(screen.getByRole('alertdialog')).toBeInTheDocument()
    expect(m.toast).not.toHaveBeenCalled()
    r.resolver({ quitada: true })
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  })

  it.each(['ya-no-estaba', 'cambio'])(
    'con quitada false (%s) no dice «Huella quitada», dice que cambió y recarga la ficha',
    async motivo => {
      m.quitarHuella.mockResolvedValue({ quitada: false, motivo })
      await montar()
      const dialogo = await abrirDialogo()
      fireEvent.click(dialogo.getByRole('button', { name: 'detail.labels.huellaQuitar' }))
      await waitFor(() => expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'detail.labels.huellaCambio' })))
      expect(m.toast).not.toHaveBeenCalledWith(expect.objectContaining({ title: 'detail.labels.huellaQuitada' }))
      await waitFor(() => expect(m.getTeamMember).toHaveBeenCalledTimes(2))
      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    },
  )

  it('un 503 o un error de red deja el diálogo abierto, con el error del panel, el botón otra vez activo y sin decir «Huella quitada»', async () => {
    m.quitarHuella.mockRejectedValue({ response: { status: 503, data: { message: 'Vuelve a intentarlo en un momento.' } } })
    await montar()
    const dialogo = await abrirDialogo()
    fireEvent.click(dialogo.getByRole('button', { name: 'detail.labels.huellaQuitar' }))
    await waitFor(() =>
      expect(m.toast).toHaveBeenCalledWith(
        expect.objectContaining({ description: 'Vuelve a intentarlo en un momento.', variant: 'destructive' }),
      ),
    )
    expect(screen.getByRole('alertdialog')).toBeInTheDocument()
    expect(dialogo.getByRole('button', { name: 'detail.labels.huellaQuitar' })).toBeEnabled()
    expect(m.toast).not.toHaveBeenCalledWith(expect.objectContaining({ title: 'detail.labels.huellaQuitada' }))
    // La fila sigue ahí (y el título del diálogo también dice «Huella»).
    expect(screen.getAllByText('detail.labels.huella')).toHaveLength(2)
  })

  it('un error de red sin respuesta usa el texto de siempre', async () => {
    m.quitarHuella.mockRejectedValue(new Error('Network Error'))
    await montar()
    const dialogo = await abrirDialogo()
    fireEvent.click(dialogo.getByRole('button', { name: 'detail.labels.huellaQuitar' }))
    await waitFor(() =>
      expect(m.toast).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'detail.labels.huellaErrorTitle',
          description: 'detail.labels.huellaErrorDesc',
          variant: 'destructive',
        }),
      ),
    )
    expect(screen.getByRole('alertdialog')).toBeInTheDocument()
  })

  it('🔴 manda la revisión que se veía al abrir el diálogo, aunque la ficha se recargue con otra mientras tanto', async () => {
    m.quitarHuella.mockResolvedValue({ quitada: false, motivo: 'cambio' })
    const cliente = await montar()
    const dialogo = await abrirDialogo()
    m.getTeamMember.mockResolvedValue(miembro({ huellaDactilar: huella({ revision: 'rev-2' }) }))
    await cliente.refetchQueries({ queryKey: ['team-member', 'v1', 'sv1'] })
    await recargada()
    fireEvent.click(dialogo.getByRole('button', { name: 'detail.labels.huellaQuitar' }))
    await waitFor(() => expect(m.quitarHuella).toHaveBeenCalledTimes(1))
    expect(m.quitarHuella).toHaveBeenCalledWith('v1', 'sv1', 'rev-1')
  })

  it('si la ficha se recarga sin huella con el diálogo abierto, el diálogo sigue hasta confirmar y entonces dice que cambió', async () => {
    m.quitarHuella.mockResolvedValue({ quitada: false, motivo: 'ya-no-estaba' })
    const cliente = await montar()
    const dialogo = await abrirDialogo()
    m.getTeamMember.mockResolvedValue(miembro({ huellaDactilar: null }))
    await cliente.refetchQueries({ queryKey: ['team-member', 'v1', 'sv1'] })
    await recargada()
    // La fila ya no está (queda sólo el título del diálogo), pero el diálogo sigue.
    expect(screen.getAllByText('detail.labels.huella')).toHaveLength(1)
    expect(screen.getByRole('alertdialog')).toBeInTheDocument()
    fireEvent.click(dialogo.getByRole('button', { name: 'detail.labels.huellaQuitar' }))
    await waitFor(() => expect(m.quitarHuella).toHaveBeenCalledWith('v1', 'sv1', 'rev-1'))
    await waitFor(() => expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'detail.labels.huellaCambio' })))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  })

  it('en una persona que quien mira no puede editar (un SUPERADMIN, visto por otro) se ve la huella pero no «Quitar»', async () => {
    m.rolDeQuienMira = 'SUPERADMIN'
    m.getTeamMember.mockResolvedValue(miembro({ role: 'SUPERADMIN', huellaDactilar: huella() }))
    await montar()
    expect(screen.getByText('detail.labels.huella')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'detail.labels.huellaQuitar' })).toBeNull()
  })
})

describe('rango en la ficha: a alguien de rango mayor no se le ofrece tocarlo (hz:4f44541a:D3)', () => {
  it('el GERENTE abre la ficha del DUEÑO: ve la huella pero no «Editar», «Desactivar» ni «Quitar» huella', async () => {
    m.rolDeQuienMira = 'MANAGER'
    m.getTeamMember.mockResolvedValue(miembro({ role: 'OWNER', huellaDactilar: huella() }))
    await montar()
    expect(screen.getByText('detail.labels.huella')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /actions\.edit/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /actions\.deactivate/ })).toBeNull()
    expect(screen.queryByRole('button', { name: 'detail.labels.huellaQuitar' })).toBeNull()
  })

  it('el GERENTE abre la ficha de un ADMIN: tampoco «Editar» ni «Desactivar»', async () => {
    m.rolDeQuienMira = 'MANAGER'
    m.getTeamMember.mockResolvedValue(miembro({ role: 'ADMIN' }))
    await montar()
    expect(screen.queryByRole('button', { name: /actions\.edit/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /actions\.deactivate/ })).toBeNull()
  })

  it.each([
    ['el GERENTE a una CAJERA', 'MANAGER', 'CASHIER'],
    ['el GERENTE a otro GERENTE', 'MANAGER', 'MANAGER'],
    ['el DUEÑO a un ADMIN', 'OWNER', 'ADMIN'],
  ])('%s: sigue viendo «Editar» y «Quitar» huella', async (_n, quien, aQuien) => {
    m.rolDeQuienMira = quien
    m.getTeamMember.mockResolvedValue(miembro({ role: aQuien, huellaDactilar: huella() }))
    await montar()
    expect(screen.getByRole('button', { name: /actions\.edit/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'detail.labels.huellaQuitar' })).toBeInTheDocument()
  })

  it('🔴 la dueña de la organización con puesto de GERENTE aquí cuenta como DUEÑO: el ADMIN no ve «Editar»', async () => {
    m.rolDeQuienMira = 'ADMIN'
    m.getTeamMember.mockResolvedValue(miembro({ role: 'MANAGER', effectiveRole: 'OWNER', huellaDactilar: huella() }))
    await montar()
    expect(screen.queryByRole('button', { name: /actions\.edit/ })).toBeNull()
    expect(screen.queryByRole('button', { name: 'detail.labels.huellaQuitar' })).toBeNull()
  })

  it('la dueña de la organización con puesto de GERENTE no tiene «Desactivar» en la ficha, igual que en la lista', async () => {
    m.rolDeQuienMira = 'OWNER'
    m.getTeamMember.mockResolvedValue(miembro({ role: 'MANAGER', effectiveRole: 'OWNER' }))
    await montar()
    expect(screen.getByRole('button', { name: /actions\.edit/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /actions\.deactivate/ })).toBeNull()
  })

  it('manda el rango que resolvió el servidor para quien mira (dueña de la organización con ficha de GERENTE)', async () => {
    m.rolDeQuienMira = 'MANAGER' // su ficha aquí
    m.rolDelServidor = 'OWNER' // lo que el servidor resuelve: dueña de la organización
    m.getTeamMember.mockResolvedValue(miembro({ role: 'ADMIN' }))
    await montar()
    expect(screen.getByRole('button', { name: /actions\.edit/ })).toBeInTheDocument()
  })
})
