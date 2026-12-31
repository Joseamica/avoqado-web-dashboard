import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * hz:99f43982:D1: la pestaña «Comisiones» de /organizations/:orgId/settings. Esa dirección no trae sucursal: al recargarla no hay
 * ninguna activa y salía vacía; y con la de OTRA organización activa enseñaba (y guardaba) las comisiones de ésa.
 */

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'es' } }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/services/organization.service', () => ({ getOrganization: vi.fn(async () => ({ id: 'org-1', name: 'Org Uno' })), updateOrganization: vi.fn() }))
vi.mock('@/pages/Commissions/components/wizard', () => ({ CreateCommissionWizard: () => null }))

const m = vi.hoisted(() => ({ acceso: vi.fn(), reglas: vi.fn(), pagos: vi.fn(), guardarPagos: vi.fn() }))
vi.mock('@/services/access.service', () => ({ default: { getAccess: m.acceso } }))
vi.mock('@/services/commission.service', () => ({
  commissionService: { getOrgConfigs: m.reglas, getOrgPayoutConfig: m.pagos, upsertOrgPayoutConfig: m.guardarPagos },
}))

import { AuthContext } from '@/context/AuthContext'
import { commissionKeys } from '@/hooks/useCommissions'
import OrganizationSettings from '@/pages/Organization/OrganizationSettings'

const AJENA = { id: 'sede-ajena', organizationId: 'org-2', slug: 'ajena', timezone: 'America/Cancun' }
const NORTE = { id: 'sede-norte', organizationId: 'org-1', slug: 'norte', timezone: 'America/Mexico_City' }
const SUR = { id: 'sede-sur', organizationId: 'org-1', slug: 'sur', timezone: 'America/Mexico_City' }
const REGLA = { id: 'r1', name: 'Estilistas', active: true, calcType: 'TIERED', defaultRate: 0.01, effectiveFrom: '2026-12-01T06:00:00.000Z' }

const abrirComisiones = async (
  activeVenue: unknown,
  venues: unknown[] = [AJENA, NORTE, SUR],
  cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
) => {
  const user = { role: 'OWNER', venues, organizationMemberships: [{ organizationId: 'org-1', role: 'OWNER' }] }
  const auth = { user, activeVenue, allVenues: venues, getVenueBySlug: () => null, checkVenueAccess: () => true, isAuthenticated: true }
  render(
    <QueryClientProvider client={cliente}>
      <AuthContext.Provider value={auth as never}>
        <MemoryRouter initialEntries={['/organizations/org-1/settings']}>
          <Link to="/organizations/org-1/settings">Ir a org-1</Link>
          <Link to="/organizations/org-2/settings">Ir a org-2</Link>
          <Routes>
            <Route path="/organizations/:orgId/settings" element={<OrganizationSettings />} />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>
    </QueryClientProvider>,
  )
  fireEvent.click(await screen.findByRole('button', { name: 'settings.tabCommissions' }))
}

beforeEach(() => {
  vi.clearAllMocks()
  m.acceso.mockResolvedValue({ role: 'OWNER', corePermissions: ['commissions:*'] })
  m.reglas.mockResolvedValue([REGLA])
  m.pagos.mockResolvedValue(null)
})

describe('pestaña Comisiones de la organización', () => {
  it.each([
    ['recién recargada, sin sucursal activa', null, 'sede-norte'],
    ['con una sucursal de OTRA organización activa', AJENA, 'sede-norte'],
    ['con una suya activa', SUR, 'sede-sur'],
  ])('🔴 %s: enseña las comisiones de ESTA organización', async (_caso, activa, esperada) => {
    await abrirComisiones(activa)
    expect(await screen.findByText('Estilistas')).toBeInTheDocument()
    expect(screen.getByText('orgPayout.title')).toBeInTheDocument()
    for (const llamada of [m.acceso, m.reglas, m.pagos]) expect(llamada.mock.calls.map(c => c[0])).toEqual([esperada])
  })

  it('🔴 si los permisos no cargan, lo dice y deja reintentar', async () => {
    m.acceso.mockRejectedValueOnce(new Error('sin red')).mockRejectedValueOnce(new Error('sin red'))
    await abrirComisiones(null)
    fireEvent.click(await screen.findByRole('button', { name: 'common:retry' }, { timeout: 5000 }))
    expect(await screen.findByText('Estilistas')).toBeInTheDocument()
  })

  it('🔴 si las reglas no cargan, no dice que no hay ninguna', async () => {
    m.reglas.mockRejectedValue(new Error('sin red'))
    await abrirComisiones(null)
    expect(await screen.findByText('loadFailure.empty')).toBeInTheDocument()
    expect(screen.queryByText('orgConfig.empty')).toBeNull()
  })

  it('🔴 al pasar directo a otra organización ya visitada, el formulario no guarda lo de la anterior (Codex r1-8)', async () => {
    const pagos = {
      'sede-norte': { aggregationPeriod: 'MONTHLY', requireApproval: true, paymentMethods: ['CASH', 'BANK_TRANSFER'] },
      'sede-ajena': { aggregationPeriod: 'WEEKLY', requireApproval: false, paymentMethods: ['CASH', 'BANK_TRANSFER'] },
    }
    m.pagos.mockImplementation(async (sede: keyof typeof pagos) => pagos[sede])
    m.guardarPagos.mockResolvedValue({})
    await abrirComisiones(null)
    await screen.findByText('orgPayout.title')
    for (const org of ['org-2', 'org-1', 'org-2']) {
      fireEvent.click(screen.getByText(`Ir a ${org}`))
      await waitFor(() => expect(screen.getByText('orgPayout.title')).toBeInTheDocument())
    }
    fireEvent.click(screen.getByText('orgPayout.methods.CASH'))
    fireEvent.click(screen.getByRole('button', { name: 'orgPayout.save' }))
    await waitFor(() => expect(m.guardarPagos).toHaveBeenCalled())
    expect(m.guardarPagos.mock.calls[0]).toEqual(['sede-ajena', { paymentMethods: ['BANK_TRANSFER'] }])
  })

  it('🔴 lo que se cambió desde otra sucursal llega al formulario: guardar un método no regresa el periodo de antes (Codex r2-5)', async () => {
    const antes = { aggregationPeriod: 'WEEKLY', requireApproval: false, paymentMethods: ['CASH', 'BANK_TRANSFER'] }
    const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    cliente.setQueryData(commissionKeys.orgPayoutConfig('sede-norte'), antes)
    void cliente.invalidateQueries({ queryKey: commissionKeys.all })
    m.pagos.mockResolvedValue({ ...antes, aggregationPeriod: 'MONTHLY', requireApproval: true })
    m.guardarPagos.mockResolvedValue({})
    await abrirComisiones(null, undefined, cliente)
    await waitFor(() => expect(m.pagos).toHaveBeenCalled())
    expect(await screen.findByText('orgPayout.periods.MONTHLY')).toBeInTheDocument()
    fireEvent.click(screen.getByText('orgPayout.methods.CASH'))
    fireEvent.click(screen.getByRole('button', { name: 'orgPayout.save' }))
    await waitFor(() => expect(m.guardarPagos).toHaveBeenCalled())
    expect(m.guardarPagos.mock.calls[0][1]).toEqual({ paymentMethods: ['BANK_TRANSFER'] })
  })

  it('🔴 lo que se cambia mientras se guarda se queda en pantalla, sin guardar todavía (Codex r3-4)', async () => {
    const antes = { aggregationPeriod: 'WEEKLY', requireApproval: false, paymentMethods: ['CASH', 'BANK_TRANSFER'] }
    let contestar!: (v: unknown) => void
    m.pagos.mockResolvedValue(antes)
    m.guardarPagos.mockImplementationOnce(() => new Promise(r => (contestar = r)))
    await abrirComisiones(null)
    fireEvent.click(await screen.findByText('orgPayout.methods.CASH'))
    fireEvent.click(screen.getByRole('button', { name: 'orgPayout.save' }))
    await waitFor(() => expect(m.guardarPagos).toHaveBeenCalled())
    expect(screen.getByRole('button', { name: 'orgPayout.save' })).toBeDisabled()
    fireEvent.click(screen.getByRole('switch'))
    m.pagos.mockResolvedValue({ ...antes, paymentMethods: ['BANK_TRANSFER'] })
    contestar({})
    await waitFor(() => expect(m.pagos).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(screen.getByRole('button', { name: 'orgPayout.save' })).toBeEnabled())
    expect(screen.getByRole('switch')).toBeChecked()
  })

  it('🔴 si el segundo guardado falla, se queda lo que se eligió y el reintento lo manda (Codex r4-3)', async () => {
    const antes = { aggregationPeriod: 'WEEKLY', requireApproval: false, paymentMethods: ['CASH', 'BANK_TRANSFER'] }
    const guardado = { ...antes, paymentMethods: ['BANK_TRANSFER'] }
    let contestar!: (v: unknown) => void
    m.pagos.mockResolvedValue(antes)
    m.guardarPagos.mockImplementationOnce(() => new Promise(r => (contestar = r)))
    await abrirComisiones(null)
    fireEvent.click(await screen.findByText('orgPayout.methods.CASH'))
    const guardar = () => fireEvent.click(screen.getByRole('button', { name: 'orgPayout.save' }))
    const listo = () => waitFor(() => expect(screen.getByRole('button', { name: 'orgPayout.save' })).toBeEnabled())
    guardar()
    await waitFor(() => expect(m.guardarPagos).toHaveBeenCalledTimes(1))
    fireEvent.click(screen.getByRole('switch'))
    m.pagos.mockResolvedValue(guardado)
    contestar(guardado)
    await listo()
    m.guardarPagos.mockRejectedValueOnce(new Error('sin red'))
    guardar()
    expect(screen.getByRole('switch')).toBeChecked()
    await waitFor(() => expect(m.guardarPagos).toHaveBeenCalledTimes(2))
    await listo()
    expect(screen.getByRole('switch')).toBeChecked()
    m.guardarPagos.mockResolvedValueOnce({ ...guardado, requireApproval: true })
    m.pagos.mockResolvedValue({ ...guardado, requireApproval: true })
    guardar()
    await waitFor(() => expect(screen.queryByRole('button', { name: 'orgPayout.save' })).not.toBeInTheDocument())
    expect(m.guardarPagos.mock.calls.slice(1).map(c => c[1])).toEqual([{ requireApproval: true }, { requireApproval: true }]) // lo ya guardado no se vuelve a mandar (Codex r5-5)
    expect(screen.getByRole('switch')).toBeChecked()
  })

  it('🔴 lo que otra persona guardó mientras se editaba no se regresa: sólo viaja lo que se cambió (Codex r3-5)', async () => {
    const antes = { aggregationPeriod: 'WEEKLY', requireApproval: false, paymentMethods: ['CASH', 'BANK_TRANSFER'] }
    const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    m.pagos.mockResolvedValue(antes)
    await abrirComisiones(null, undefined, cliente)
    fireEvent.click(await screen.findByText('orgPayout.methods.CASH'))
    m.pagos.mockResolvedValue({ ...antes, aggregationPeriod: 'MONTHLY' })
    await cliente.invalidateQueries({ queryKey: commissionKeys.all })
    expect(await screen.findByText('orgPayout.periods.MONTHLY')).toBeInTheDocument()
    m.guardarPagos.mockResolvedValue({})
    fireEvent.click(screen.getByRole('button', { name: 'orgPayout.save' }))
    await waitFor(() => expect(m.guardarPagos.mock.calls[0][1]).toEqual({ paymentMethods: ['BANK_TRANSFER'] }))
  })

  it.each([['sede-norte'], ['sede-sur']])('🔴 una lectura de antes de guardar no se queda como buena: %s (Codex r5-6 y r6-3)', async sucursal => {
    const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const llave = commissionKeys.orgPayoutConfig(sucursal)
    let llegaTarde!: (v: unknown) => void
    let contestar!: (v: unknown) => void
    cliente.setQueryData(commissionKeys.orgPayoutConfig('sede-norte'), null, { updatedAt: 1 })
    m.pagos.mockImplementation(id => (id === sucursal ? new Promise(r => (llegaTarde = r)) : Promise.resolve(null)))
    if (sucursal !== 'sede-norte') void cliente.prefetchQuery({ queryKey: llave, queryFn: () => m.pagos(sucursal) })
    m.guardarPagos.mockImplementationOnce(() => new Promise(r => (contestar = r)))
    await abrirComisiones(null, undefined, cliente)
    fireEvent.click(await screen.findByRole('switch'))
    fireEvent.click(screen.getByRole('button', { name: 'orgPayout.save' }))
    await waitFor(() => expect(m.guardarPagos).toHaveBeenCalled())
    cleanup() // guarda y se sale
    contestar({ aggregationPeriod: 'MONTHLY', requireApproval: false, paymentMethods: ['CASH', 'BANK_TRANSFER'] })
    await waitFor(() => expect(cliente.isMutating()).toBe(0))
    llegaTarde(null)
    await new Promise(r => setTimeout(r, 20))
    const estado = cliente.getQueryState(llave)
    expect(estado?.data === undefined || estado?.isInvalidated).toBe(true) // al regresar se vuelve a leer
  })

  it('🔴 cambiar y regresar un método mientras se guarda no lo deja «sin guardar» (Codex r6-1)', async () => {
    const antes = { aggregationPeriod: 'WEEKLY', requireApproval: false, paymentMethods: ['CASH', 'BANK_TRANSFER'] }
    let contestar!: (v: unknown) => void
    m.pagos.mockResolvedValue(antes)
    m.guardarPagos.mockImplementationOnce(() => new Promise(r => (contestar = r)))
    await abrirComisiones(null)
    const efectivo = () => fireEvent.click(screen.getByText('orgPayout.methods.CASH'))
    await screen.findByText('orgPayout.methods.CASH')
    efectivo()
    fireEvent.click(screen.getByRole('button', { name: 'orgPayout.save' }))
    await waitFor(() => expect(m.guardarPagos).toHaveBeenCalled())
    efectivo()
    efectivo()
    m.pagos.mockResolvedValue({ ...antes, paymentMethods: ['BANK_TRANSFER'] })
    contestar({ ...antes, paymentMethods: ['BANK_TRANSFER'] })
    await waitFor(() => expect(screen.queryByRole('button', { name: 'orgPayout.save' })).not.toBeInTheDocument())
  })

  it('🔴 la respuesta de un guardado anterior que llega tarde no regresa lo que se guardó después (Codex r6-2)', async () => {
    const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const llave = commissionKeys.orgPayoutConfig('sede-norte')
    const antes = { aggregationPeriod: 'WEEKLY', requireApproval: false, paymentMethods: ['CASH', 'BANK_TRANSFER'] }
    let laPrimera!: (v: unknown) => void
    m.pagos.mockResolvedValue(antes)
    m.guardarPagos.mockImplementationOnce(() => new Promise(r => (laPrimera = r)))
    await abrirComisiones(null, undefined, cliente)
    fireEvent.click(await screen.findByRole('switch'))
    fireEvent.click(screen.getByRole('button', { name: 'orgPayout.save' }))
    await waitFor(() => expect(m.guardarPagos).toHaveBeenCalledTimes(1))
    cleanup() // sale de la pestaña y regresa
    await abrirComisiones(null, undefined, cliente)
    const final = { ...antes, requireApproval: true, paymentMethods: ['BANK_TRANSFER'] }
    m.guardarPagos.mockResolvedValueOnce(final)
    fireEvent.click(await screen.findByText('orgPayout.methods.CASH'))
    m.pagos.mockResolvedValue(final)
    fireEvent.click(screen.getByRole('button', { name: 'orgPayout.save' }))
    await waitFor(() => expect(cliente.getQueryData(llave)).toEqual(final))
    m.pagos.mockImplementation(() => new Promise(() => {}))
    laPrimera({ ...antes, requireApproval: true })
    await new Promise(r => setTimeout(r, 20))
    expect(cliente.getQueryData(llave)).toEqual(final)
  })

  it('sin permiso, lo explica', async () => {
    m.acceso.mockResolvedValue({ role: 'OWNER', corePermissions: ['home:read'] })
    await abrirComisiones(null)
    expect(await screen.findByText('common:routeProtection.noPermissionSection')).toBeInTheDocument()
    await waitFor(() => expect(m.reglas).not.toHaveBeenCalled())
  })
})
