// hz:7d798c6d:D5 — el cajón de una terminal enseñaba dos «X» encimadas: la suya y la que SheetContent ya trae.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { OrgTerminalDrawer } from '../components/OrgTerminalDrawer'

vi.mock('react-i18next', () => {
  const traduccion = { t: (k: string) => k, i18n: { language: 'es' } }
  return { useTranslation: () => traduccion }
})
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: null }) }))
vi.mock('@/utils/datetime', () => ({ useVenueDateTime: () => ({ formatDateTime: () => '' }) }))
vi.mock('@/services/organizationDashboard.service', () => ({ getOrgTerminalById: vi.fn(), getOrgAppVersions: vi.fn() }))

it('🔴 el cajón tiene UN solo botón de cerrar, y cierra', () => {
  const onClose = vi.fn()
  const terminal = { id: 't1', name: 'Caja 1', status: 'ACTIVE', type: 'TPV', venue: { name: 'Sucursal' }, assignedMerchantIds: [] }
  render(
    <QueryClientProvider client={new QueryClient()}>
      <OrgTerminalDrawer orgId="org-1" terminalId="t1" fromCache={terminal as never} onClose={onClose} onCommand={vi.fn()} />
    </QueryClientProvider>,
  )
  const botones = screen.getAllByRole('button', { name: /close/i })
  expect(botones).toHaveLength(1)
  fireEvent.click(botones[0])
  expect(onClose).toHaveBeenCalledTimes(1)
})
