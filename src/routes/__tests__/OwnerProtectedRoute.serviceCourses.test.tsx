import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, expect, it, vi } from 'vitest'
import { OwnerProtectedRoute } from '../OwnerProtectedRoute'

const state = vi.hoisted(() => ({
  role: 'ADMIN',
  memberships: [{ organizationId: 'o1', role: 'OWNER' }],
  venues: [{ organizationId: 'o1', role: 'ADMIN', organization: { id: 'o1', slug: 'la-mesa' } }],
}))
vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    user: { role: state.role, organizationMemberships: state.memberships },
    isAuthenticated: true,
    isLoading: false,
    allVenues: state.venues,
  }),
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
function page(url: string, wl = false) {
  render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path={wl ? '/wl/organizations/:orgSlug' : '/organizations/:orgId'} element={<OwnerProtectedRoute />}>
          <Route path="settings/service-courses" element={<p>Shared courses</p>} />
          <Route path="settings" element={<p>Legacy settings</p>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  )
}
beforeEach(() => {
  state.role = 'ADMIN'
  state.memberships = [{ organizationId: 'o1', role: 'OWNER' }]
  state.venues[0].role = 'ADMIN'
})
it('a canonical organization OWNER can configure courses even when their branch role is ADMIN', () => {
  page('/organizations/o1/settings/service-courses')
  expect(screen.getByText('Shared courses')).toBeInTheDocument()
})
it('a white-label slug resolves to the same canonical organization membership', () => {
  page('/wl/organizations/la-mesa/settings/service-courses', true)
  expect(screen.getByText('Shared courses')).toBeInTheDocument()
})
it('ownership of another organization does not grant target access', () => {
  page('/organizations/o2/settings/service-courses')
  expect(screen.queryByText('Shared courses')).not.toBeInTheDocument()
})
it('venue OWNER alone cannot configure the organization catalog', () => {
  state.role = 'OWNER'
  state.memberships = []
  state.venues[0].role = 'OWNER'
  page('/organizations/o1/settings/service-courses')
  expect(screen.queryByText('Shared courses')).not.toBeInTheDocument()
})
// hz:0817eb11:D2: todas las pantallas del negocio preguntan lo mismo, no sólo los tiempos de servicio.
it('the organization owner opens every organization page, whatever her branch role', () => {
  page('/organizations/o1/settings')
  expect(screen.getByText('Legacy settings')).toBeInTheDocument()
  page('/wl/organizations/la-mesa/settings', true)
  expect(screen.getAllByText('Legacy settings')).toHaveLength(2)
})
it.each([
  ['member', [{ organizationId: 'o1', role: 'MEMBER' }]],
  ['not a member', []],
  ['owner of another organization', [{ organizationId: 'o2', role: 'OWNER' }]],
])('a branch OWNER does not open the organization pages: %s', (_, memberships) => {
  state.role = 'OWNER'
  state.venues[0].role = 'OWNER'
  state.memberships = memberships
  page('/organizations/o1/settings')
  page('/wl/organizations/la-mesa/settings', true)
  expect(screen.queryByText('Legacy settings')).not.toBeInTheDocument()
})
it('a SUPERADMIN opens any organization', () => {
  state.role = 'SUPERADMIN'
  state.memberships = []
  page('/organizations/o1/settings')
  expect(screen.getByText('Legacy settings')).toBeInTheDocument()
})
