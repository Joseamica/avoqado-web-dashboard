import { configure, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, expect, it, vi } from 'vitest'
import OrganizationLayout from '../OrganizationLayout'

// En una máquina cargada, la primera búsqueda pasa del segundo que da Testing Library.
configure({ asyncUtilTimeout: 5_000 })

// Quién entra a las páginas de un negocio. Lo de adentro (menú, campana) no importa aquí.
const m = vi.hoisted(() => ({ user: {} as object, allVenues: [] as object[], get: vi.fn() }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ ...m, isAuthenticated: true, isLoading: false }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venue: null }) }))
vi.mock('@/api', () => ({ default: { get: (url: string) => m.get(url) } }))
vi.mock('../components/OrgSidebar', () => ({ default: () => null }))
vi.mock('@/components/notifications/NotificationBell', () => ({ NotificationBell: () => null }))
vi.mock('@/components/language-switcher', () => ({ default: () => null }))
vi.mock('@/components/theme-toggle', () => ({ ThemeToggle: () => null }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))

const montar = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={['/organizations/a']}>
        <Routes>
          <Route path="/organizations/:orgId" element={<OrganizationLayout />}>
            <Route index element={<p>Su negocio</p>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )

beforeEach(() => {
  m.allVenues = [
    { id: '1', organizationId: 'a', role: 'ADMIN' },
    { id: '2', organizationId: 'b', role: 'OWNER' },
  ]
  m.get.mockReset().mockResolvedValue({ data: { id: 'a', name: 'Negocio Norte' } })
})

it('entra al que el SERVIDOR dice que es suyo, con su nombre, aunque ahí su ficha sea de ADMIN', async () => {
  m.user = { role: 'OWNER', businessPanel: { entry: null, organizations: [{ id: 'a', name: 'Negocio Norte' }] } }
  montar()
  expect(screen.getByText('Su negocio')).toBeInTheDocument()
  expect(await screen.findByRole('link', { name: 'Negocio Norte' })).toBeInTheDocument()
})

it('con el SERVIDOR de antes manda su ficha: ADMIN no entra', () => {
  m.user = { role: 'OWNER' }
  montar()
  expect(screen.queryByText('Su negocio')).not.toBeInTheDocument()
  expect(screen.getByText('accessDenied.title')).toBeInTheDocument()
  expect(m.get).not.toHaveBeenCalled()
})
