// hz:7d798c6d:D7 — el dueño puede borrar una terminal retirada, pero su serie queda bloqueada (founder, 25-dic): las dos ventanas de
// «Eliminar» (Dispositivos y Mi Organización) lo dicen antes de confirmar, y sólo si está retirada.
// hz:7d798c6d:D12 — y mientras elimina lo dicen, y al terminar se cierran con la verdad.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, expect, it, vi } from 'vitest'
import OrganizationTerminals from '../../Organization/OrganizationTerminals'
import Tpvs from '../Tpvs'

let status = 'RETIRED'
const terminal = () => ({ id: 't1', name: 'Caja 1', status })
const { borrar, avisos } = vi.hoisted(() => ({ borrar: vi.fn(), avisos: [] as Array<{ title?: string; variant?: string }> }))
beforeEach(() => {
  borrar.mockReset()
  avisos.length = 0
})

vi.mock('react-i18next', () => {
  const traduccion = { t: (k: string) => k, i18n: { language: 'es' } }
  return { useTranslation: () => traduccion }
})
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: (a: object) => avisos.push(a) }) }))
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
  deleteTpv: (_venueId: string, id: string) => borrar(id),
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
  deleteOrgTerminal: (_orgId: string, id: string) => borrar(id),
}))
vi.mock('../../Organization/components/OrgTerminalDrawer', () => ({
  OrgTerminalDrawer: ({ terminalId, onDelete }: { terminalId: string | null; onDelete: (t: object) => void }) => (
    <button onClick={() => onDelete(terminal())}>{terminalId ? 'eliminar' : 'cajón cerrado'}</button>
  ),
}))
vi.mock('../../Organization/components/OrgTerminalDialog', () => ({ OrgTerminalDialog: () => null }))
vi.mock('../../Organization/components/OrgTerminalMerchantDialog', () => ({ OrgTerminalMerchantDialog: () => null }))
vi.mock('../../Organization/components/OrgMigrateTerminalWizard', () => ({ default: () => null }))
vi.mock('../../Organization/components/OrgGrantAccessDialog', () => ({ default: () => null }))
vi.mock('../../Organization/components/OrgTerminalsTable', () => ({ OrgTerminalsTable: () => null }))
vi.mock('../../Organization/components/OrgTerminalsToolbar', () => ({ OrgTerminalsToolbar: () => null }))
vi.mock('../../Organization/components/OrgTerminalsBulkBar', () => ({ OrgTerminalsBulkBar: () => null }))

const abrir = (ruta: string) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[ruta]}>
        <Routes>
          <Route path="/venues/:slug/tpv" element={<Tpvs />} />
          <Route path="/organizations/:orgId/terminals" element={<OrganizationTerminals />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )

it.each([
  ['Dispositivos', '/venues/v1/tpv', 'delete.description', 'delete.retired'],
  ['Mi Organización', '/organizations/org-1/terminals?terminal=t1', 'terminals.confirm.delete.description', 'terminals.confirm.delete.retired'],
])('%s: la confirmación dice que la serie queda bloqueada, sólo en una retirada', async (_pantalla, ruta, texto, aviso) => {
  for (const [cual, dice] of [
    ['RETIRED', `${texto} ${aviso}`],
    ['INACTIVE', texto],
  ]) {
    status = cual
    const { unmount } = abrir(ruta)
    fireEvent.click(await screen.findByText('eliminar'))
    expect((await screen.findByRole('alertdialog')).querySelector('p')?.textContent).toBe(dice)
    unmount()
  }
})

const PANTALLAS = [
  ['Dispositivos', '/venues/v1/tpv', 'delete', 'deleting', 'messages.deleted', 'messages.alreadyGone'],
  [
    'Mi Organización',
    '/organizations/org-1/terminals?terminal=t1',
    'terminals.confirm.confirm',
    'common:deleting',
    'terminals.toast.deleted',
    'terminals.toast.alreadyGone',
  ],
] as const

it.each(PANTALLAS)('%s: mientras elimina la ventana lo dice y no deja tocar otra vez; al terminar se cierra', async (...caso) => {
  const [pantalla, ruta, boton, eliminando, listo] = caso
  let contesta = () => {}
  borrar.mockReturnValue(new Promise<void>(r => (contesta = r)))
  abrir(ruta)
  fireEvent.click(await screen.findByText('eliminar'))
  const confirmar = await screen.findByText(boton)
  // Doble clic: el segundo llega antes de que React apague el botón.
  act(() => {
    confirmar.click()
    confirmar.click()
  })

  const enVuelo = await screen.findByText(eliminando)
  fireEvent.click(enVuelo)
  fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' })
  expect(screen.getByRole('alertdialog')).toBeTruthy()
  expect(borrar).toHaveBeenCalledTimes(1)
  expect(avisos).toEqual([])

  await act(async () => contesta())
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  expect(avisos).toEqual([expect.objectContaining({ title: listo })])
  if (pantalla === 'Mi Organización') expect(screen.getByText('cajón cerrado')).toBeTruthy()
})

// La petición se repite sola tras un corte (src/api.ts): si la primera sí la borró, la segunda contesta 404.
it.each(PANTALLAS)('%s: un 404 al eliminar no es un error, la terminal ya no está', async (...caso) => {
  const [pantalla, ruta, boton, , , yaNoEsta] = caso
  borrar.mockRejectedValue({ message: 'x', response: { status: 404, data: { message: 'Terminal con ID t1 no encontrada' } } })
  abrir(ruta)
  fireEvent.click(await screen.findByText('eliminar'))
  fireEvent.click(await screen.findByText(boton))
  await waitFor(() => expect(avisos).toEqual([{ title: yaNoEsta }]))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  if (pantalla === 'Mi Organización') expect(screen.getByText('cajón cerrado')).toBeTruthy()
})

it.each(PANTALLAS)('%s: si el SERVIDOR la rechaza, dice por qué y la terminal sigue ahí', async (_pantalla, ruta, boton) => {
  borrar.mockRejectedValue({ message: 'x', response: { status: 400, data: { message: 'Está activa' } } })
  abrir(ruta)
  fireEvent.click(await screen.findByText('eliminar'))
  fireEvent.click(await screen.findByText(boton))
  await waitFor(() => expect(avisos).toEqual([expect.objectContaining({ variant: 'destructive', description: 'Está activa' })]))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  expect(screen.getByText('eliminar')).toBeTruthy()
})
