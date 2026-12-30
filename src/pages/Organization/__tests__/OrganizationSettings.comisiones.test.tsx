import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * hz:99f43982:D1: la pestaña «Comisiones» de /organizations/:orgId/settings. Esa dirección no trae sucursal: al recargarla no hay
 * ninguna activa y salía vacía; y con la de OTRA organización activa enseñaba (y guardaba) las comisiones de ésa.
 */

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'es' } }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/services/organization.service', () => ({ getOrganization: vi.fn(async () => ({ id: 'org-1', name: 'Org Uno' })), updateOrganization: vi.fn() }))
vi.mock('@/pages/Commissions/components/wizard', () => ({ CreateCommissionWizard: () => null }))

const m = vi.hoisted(() => ({ acceso: vi.fn(), reglas: vi.fn(), pagos: vi.fn() }))
vi.mock('@/services/access.service', () => ({ default: { getAccess: m.acceso } }))
vi.mock('@/services/commission.service', () => ({ commissionService: { getOrgConfigs: m.reglas, getOrgPayoutConfig: m.pagos } }))

import { AuthContext } from '@/context/AuthContext'
import OrganizationSettings from '@/pages/Organization/OrganizationSettings'

const AJENA = { id: 'sede-ajena', organizationId: 'org-2', slug: 'ajena', timezone: 'America/Cancun' }
const NORTE = { id: 'sede-norte', organizationId: 'org-1', slug: 'norte', timezone: 'America/Mexico_City' }
const SUR = { id: 'sede-sur', organizationId: 'org-1', slug: 'sur', timezone: 'America/Mexico_City' }
const REGLA = { id: 'r1', name: 'Estilistas', active: true, calcType: 'TIERED', defaultRate: 0.01, effectiveFrom: '2026-12-01T06:00:00.000Z' }

const abrirComisiones = async (activeVenue: unknown, venues: unknown[] = [AJENA, NORTE, SUR]) => {
  const user = { role: 'OWNER', venues, organizationMemberships: [{ organizationId: 'org-1', role: 'OWNER' }] }
  const auth = { user, activeVenue, allVenues: venues, getVenueBySlug: () => null, checkVenueAccess: () => true, isAuthenticated: true }
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AuthContext.Provider value={auth as never}>
        <MemoryRouter initialEntries={['/organizations/org-1/settings']}>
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

  it('sin permiso, lo explica', async () => {
    m.acceso.mockResolvedValue({ role: 'OWNER', corePermissions: ['home:read'] })
    await abrirComisiones(null)
    expect(await screen.findByText('common:routeProtection.noPermissionSection')).toBeInTheDocument()
    await waitFor(() => expect(m.reglas).not.toHaveBeenCalled())
  })
})
