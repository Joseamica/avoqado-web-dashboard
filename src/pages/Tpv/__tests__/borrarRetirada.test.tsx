// hz:7d798c6d:D7 — el dueño puede borrar una terminal retirada, pero su serie queda bloqueada (founder, 25-dic): las dos ventanas de
// «Eliminar» (Dispositivos y Mi Organización) lo dicen antes de confirmar, y sólo si está retirada.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { expect, it, vi } from 'vitest'
import OrganizationTerminals from '../../Organization/OrganizationTerminals'
import Tpvs from '../Tpvs'

let status = 'RETIRED'
const terminal = () => ({ id: 't1', name: 'Caja 1', status })

vi.mock('react-i18next', () => {
  const traduccion = { t: (k: string) => k, i18n: { language: 'es' } }
  return { useTranslation: () => traduccion }
})
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: () => undefined }) }))
vi.mock('@/hooks/useTpvTour', () => ({ useTpvTour: () => ({ start: () => undefined }) }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { role: 'OWNER' } }) }))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'v1', venue: { id: 'v1' }, fullBasePath: '/venues/v1' }),
}))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true, canAny: () => true, canAll: () => true, role: 'OWNER' }) }))
vi.mock('@/hooks/use-terminal-waits-for-documents', () => ({ useTerminalWaitsForDocuments: () => false }))
vi.mock('@/components/PermissionGate', () => ({ PermissionGate: () => null }))
vi.mock('@/services/tpv.service', async original => ({
  ...(await original<object>()),
  getTpvs: async () => ({ data: [terminal()], meta: { total: 1 } }),
}))
// La tabla real pinta mucho más; aquí sólo importa la columna de acciones, con su menú abierto.
vi.mock('@/components/data-table', () => ({
  default: ({ columns, data }: { columns: Array<{ id?: string; cell?: (c: unknown) => ReactNode }>; data: unknown[] }) => (
    <>{data[0] ? columns.find(c => c.id === 'actions')?.cell?.({ row: { original: data[0] } }) : null}</>
  ),
}))
vi.mock('../components/DeviceRowMenu', () => ({
  DeviceRowMenu: ({ device, onDelete }: { device: object; onDelete: (d: object) => void }) => (
    <button onClick={() => onDelete(device)}>eliminar</button>
  ),
}))
vi.mock('../components/DeviceMobileList', () => ({ DeviceMobileList: () => null }))
vi.mock('../components/purchase-wizard/TerminalPurchaseWizard', () => ({ TerminalPurchaseWizard: () => null }))

vi.mock('@/services/organization.service', () => ({ getOrganizationVenues: async () => [] }))
vi.mock('@/services/organizationDashboard.service', () => ({
  getOrgTerminals: async () => ({ terminals: [], total: 0, page: 1, pageSize: 20, totalPages: 0 }),
}))
vi.mock('../../Organization/components/OrgTerminalDrawer', () => ({
  OrgTerminalDrawer: ({ onDelete }: { onDelete: (t: object) => void }) => <button onClick={() => onDelete(terminal())}>eliminar</button>,
}))
vi.mock('../../Organization/components/OrgTerminalDialog', () => ({ OrgTerminalDialog: () => null }))
vi.mock('../../Organization/components/OrgTerminalMerchantDialog', () => ({ OrgTerminalMerchantDialog: () => null }))
vi.mock('../../Organization/components/OrgMigrateTerminalWizard', () => ({ default: () => null }))
vi.mock('../../Organization/components/OrgGrantAccessDialog', () => ({ default: () => null }))
vi.mock('../../Organization/components/OrgTerminalsTable', () => ({ OrgTerminalsTable: () => null }))
vi.mock('../../Organization/components/OrgTerminalsToolbar', () => ({ OrgTerminalsToolbar: () => null }))
vi.mock('../../Organization/components/OrgTerminalsBulkBar', () => ({ OrgTerminalsBulkBar: () => null }))

it.each([
  ['Dispositivos', '/venues/v1/tpv', 'delete.description', 'delete.retired'],
  ['Mi Organización', '/organizations/org-1/terminals', 'terminals.confirm.delete.description', 'terminals.confirm.delete.retired'],
])('%s: la confirmación dice que la serie queda bloqueada, sólo en una retirada', async (_pantalla, ruta, texto, aviso) => {
  for (const [cual, dice] of [
    ['RETIRED', `${texto} ${aviso}`],
    ['INACTIVE', texto],
  ]) {
    status = cual
    const { unmount } = render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[ruta]}>
          <Routes>
            <Route path="/venues/:slug/tpv" element={<Tpvs />} />
            <Route path="/organizations/:orgId/terminals" element={<OrganizationTerminals />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )
    fireEvent.click(await screen.findByText('eliminar'))
    expect((await screen.findByRole('alertdialog')).querySelector('p')?.textContent).toBe(dice)
    unmount()
  }
})
