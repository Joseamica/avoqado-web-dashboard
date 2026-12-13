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
  state.venues = [{ organizationId: 'o1', role: 'ADMIN', organization: { id: 'o1', slug: 'la-mesa' } }]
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
it('la dueña de la organización con fichas de ADMIN abre las pantallas de la organización (hz:f65dda20:D4)', () => {
  page('/organizations/o1/settings')
  expect(screen.getByText('Legacy settings')).toBeInTheDocument()
})
it('…también por el slug de marca blanca', () => {
  page('/wl/organizations/la-mesa/settings', true)
  expect(screen.getByText('Legacy settings')).toBeInTheDocument()
})
it('la dueña de UNA sucursal sigue entrando como hasta hoy', () => {
  state.role = 'OWNER'
  state.memberships = [{ organizationId: 'o1', role: 'MEMBER' }]
  state.venues[0].role = 'OWNER'
  page('/organizations/o1/settings')
  expect(screen.getByText('Legacy settings')).toBeInTheDocument()
})
it('un ADMIN que no es dueño de la organización no entra', () => {
  state.memberships = [{ organizationId: 'o1', role: 'ADMIN' }]
  page('/organizations/o1/settings')
  expect(screen.queryByText('Legacy settings')).not.toBeInTheDocument()
})
it('ser dueña de OTRA organización no abre ésta', () => {
  state.memberships = [{ organizationId: 'o2', role: 'OWNER' }]
  page('/organizations/o1/settings')
  expect(screen.queryByText('Legacy settings')).not.toBeInTheDocument()
})
it('un servidor viejo sin organizationMemberships falla cerrado', () => {
  state.memberships = undefined as unknown as typeof state.memberships
  page('/organizations/o1/settings')
  expect(screen.queryByText('Legacy settings')).not.toBeInTheDocument()
})
it('el slug de una org que coincide con el id de OTRA no la suplanta (Codex r1, hz:f65dda20:D4)', () => {
  state.role = 'OWNER'
  state.memberships = []
  state.venues = [
    { organizationId: 'oA', role: 'OWNER', organization: { id: 'oA', slug: 'oB' } },
    { organizationId: 'oB', role: 'ADMIN', organization: { id: 'oB', slug: 'b-slug' } },
  ]
  page('/organizations/oB/settings')
  expect(screen.queryByText('Legacy settings')).not.toBeInTheDocument()
})
it('en marca blanca el slug gana: «oB» es el slug de A aunque también sea el id de B', () => {
  state.role = 'OWNER'
  state.memberships = []
  state.venues = [
    { organizationId: 'oA', role: 'OWNER', organization: { id: 'oA', slug: 'oB' } },
    { organizationId: 'oB', role: 'ADMIN', organization: { id: 'oB', slug: 'b-slug' } },
  ]
  page('/wl/organizations/oB/settings', true)
  expect(screen.getByText('Legacy settings')).toBeInTheDocument()
})
it('una org donde la dueña por membresía no tiene ningún puesto no abre, como en develop (Codex r8 #5 y #8)', () => {
  state.memberships = [{ organizationId: 'o9', role: 'OWNER', organizationSlug: 'nueve' } as (typeof state.memberships)[number]]
  page('/wl/organizations/nueve/settings', true)
  expect(screen.queryByText('Legacy settings')).not.toBeInTheDocument()
  page('/organizations/o9/settings')
  expect(screen.queryByText('Legacy settings')).not.toBeInTheDocument()
})
