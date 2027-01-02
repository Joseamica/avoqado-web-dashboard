/** «Organizacional» trae las categorías de TODAS las sucursales: sólo a la dueña del negocio (hz:0817eb11:D2). */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TpvConfiguration } from '../TpvConfiguration'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'es' } }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
const auth = vi.hoisted(() => ({ activeVenue: { id: 'v1', name: 'Tienda', slug: 'tienda', organizationId: 'org' }, user: {} as object }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => auth }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true }) }))
vi.mock('@/hooks/useStoresAnalysis', () => ({ useStoresStorePerformance: () => ({ data: undefined }) }))
vi.mock('@/api', () => ({ default: { get: async () => ({ data: {} }) } }))
vi.mock('@/components/address-autocomplete', () => ({ AddressAutocomplete: () => null }))
vi.mock('@/components/timezone-combobox', () => ({ TimezoneCombobox: () => null }))
vi.mock('@/components/PageTitleWithInfo', () => ({ PageTitleWithInfo: () => null }))
vi.mock('@/pages/playtelecom/Supervisor/CreateStoreGoalDialog', () => ({ default: () => null }))
vi.mock('../components/OrgCategoryConfigSection', () => ({ default: () => <p>CATEGORÍAS DE TODAS</p> }))
vi.mock('../components', () => ({
  ModuleToggles: () => null,
  CategoryEditor: () => null,
  PhonePreview: () => null,
  TerminalManagement: () => null,
  MessagesSection: () => null,
  OrgMessagesSection: () => null,
}))

const abrir = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/wl/venues/tienda/tpv-config#organizacional']}>
        <TpvConfiguration />
      </MemoryRouter>
    </QueryClientProvider>,
  )
const de = (rolDeOrg: string) => ({ role: 'OWNER', organizationMemberships: [{ organizationId: 'org', role: rolDeOrg }] })

describe('TpvConfiguration — la pestaña «Organizacional»', () => {
  beforeEach(() => void (auth.user = {}))

  it('la dueña del negocio la abre, también por la liga', async () => {
    auth.user = de('OWNER')
    abrir()
    expect(await screen.findByText('CATEGORÍAS DE TODAS')).toBeInTheDocument()
  })

  it('a la dueña de una sucursal no le sale; por la liga cae en la primera pestaña, no en blanco', async () => {
    auth.user = de('MEMBER')
    abrir()
    expect(await screen.findByRole('tabpanel')).toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: 'Organizacional' })).toBeNull()
    expect(screen.queryByText('CATEGORÍAS DE TODAS')).toBeNull()
  })
})
