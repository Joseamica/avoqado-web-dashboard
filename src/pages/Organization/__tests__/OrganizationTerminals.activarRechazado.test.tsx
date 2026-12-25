// hz:7d798c6d:D2 — si el SERVIDOR rechaza el código o la activación a distancia (p. ej. la terminal se retiró mientras el cajón
// estaba abierto), Mi Organización dice por qué. Antes el botón se quedaba callado.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { expect, it, vi } from 'vitest'
import OrganizationTerminals from '../OrganizationTerminals'

const avisos: Array<{ variant?: string; description?: string }> = []
const MOTIVO = 'Esta terminal está retirada y ya no se puede activar.'

vi.mock('react-i18next', () => {
  const traduccion = { t: (k: string) => k, i18n: { language: 'es' } }
  return { useTranslation: () => traduccion }
})
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: (a: object) => avisos.push(a) }) }))
vi.mock('@/services/organization.service', () => ({ getOrganizationVenues: async () => [] }))
vi.mock('@/services/organizationDashboard.service', () => {
  const rechaza = () => Promise.reject({ message: 'Request failed', response: { status: 400, data: { message: MOTIVO } } })
  return {
    getOrgTerminals: async () => ({ terminals: [], total: 0, page: 1, pageSize: 20, totalPages: 0 }),
    generateOrgTerminalActivationCode: rechaza,
    sendOrgTerminalRemoteActivation: rechaza,
  }
})
vi.mock('../components/OrgTerminalDrawer', () => ({
  OrgTerminalDrawer: (p: Record<string, (t: { id: string }) => void>) => (
    <>
      <button onClick={() => p.onGenerateActivationCode({ id: 't1' })}>código</button>
      <button onClick={() => p.onRemoteActivate({ id: 't1' })}>a distancia</button>
    </>
  ),
}))
vi.mock('../components/OrgTerminalDialog', () => ({ OrgTerminalDialog: () => null }))
vi.mock('../components/OrgTerminalMerchantDialog', () => ({ OrgTerminalMerchantDialog: () => null }))
vi.mock('../components/OrgMigrateTerminalWizard', () => ({ default: () => null }))
vi.mock('../components/OrgGrantAccessDialog', () => ({ default: () => null }))
vi.mock('../components/OrgTerminalsTable', () => ({ OrgTerminalsTable: () => null }))
vi.mock('../components/OrgTerminalsToolbar', () => ({ OrgTerminalsToolbar: () => null }))
vi.mock('../components/OrgTerminalsBulkBar', () => ({ OrgTerminalsBulkBar: () => null }))

it.each(['código', 'a distancia'])('🔴 «%s» rechazado: dice el motivo del SERVIDOR', async boton => {
  avisos.length = 0
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/organizations/org-1/terminals?terminal=t1']}>
        <Routes>
          <Route path="/organizations/:orgId/terminals" element={<OrganizationTerminals />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  fireEvent.click(await screen.findByText(boton))
  await waitFor(() => expect(avisos).toEqual([expect.objectContaining({ variant: 'destructive', description: MOTIVO })]))
})
