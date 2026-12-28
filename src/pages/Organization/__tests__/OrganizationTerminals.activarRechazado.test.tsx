// hz:7d798c6d:D2 — si el SERVIDOR rechaza el código o la activación a distancia (p. ej. la terminal se retiró mientras el cajón
// estaba abierto), Mi Organización dice por qué. Antes el botón se quedaba callado.
// hz:4c6cc82a:D13 — al activar a distancia se lee lo que contestó el SERVIDOR; si su respuesta se pierde, que no se sabe y se relee.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, expect, it, vi } from 'vitest'
import OrganizationTerminals from '../OrganizationTerminals'

const avisos: Array<{ title?: string; variant?: string; description?: string }> = []
const { activar, codigo, leerLista } = vi.hoisted(() => ({ activar: vi.fn(), codigo: vi.fn(), leerLista: vi.fn() }))
const MOTIVO = 'Esta terminal está retirada y ya no se puede activar.'

vi.mock('react-i18next', () => {
  const traduccion = { t: (k: string) => k, i18n: { language: 'es' } }
  return { useTranslation: () => traduccion }
})
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: (a: object) => avisos.push(a) }) }))
vi.mock('@/services/organization.service', () => ({ getOrganizationVenues: async () => [] }))
vi.mock('@/services/organizationDashboard.service', () => ({
  getOrgTerminals: leerLista,
  generateOrgTerminalActivationCode: codigo,
  sendOrgTerminalRemoteActivation: activar,
}))
vi.mock('../components/OrgTerminalDrawer', () => ({
  OrgTerminalDrawer: ({ isRemoteActivateBusy, ...p }: Record<string, (t: { id: string }) => void>) => (
    <>
      <button onClick={() => p.onGenerateActivationCode({ id: 't1' })}>código</button>
      <button disabled={!!isRemoteActivateBusy} onClick={() => p.onRemoteActivate({ id: 't1' })}>
        a distancia
      </button>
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

const RECHAZO = { isAxiosError: true, message: 'Request failed', response: { status: 400, data: { message: MOTIVO } } }

async function tocar(boton: string) {
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  // Lo que tiene abierto el cajón cuando la terminal no viene en esta página de la lista.
  cliente.setQueryData(['org-terminal', 'org-1', 't1'], { id: 't1' })
  render(
    <QueryClientProvider client={cliente}>
      <MemoryRouter initialEntries={['/organizations/org-1/terminals?terminal=t1']}>
        <Routes>
          <Route path="/organizations/:orgId/terminals" element={<OrganizationTerminals />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  const elBoton = await screen.findByText(boton)
  await waitFor(() => expect(leerLista).toHaveBeenCalled())
  leerLista.mockClear()
  fireEvent.click(elBoton)
  await waitFor(() => expect(avisos).toHaveLength(1))
  return { releida: () => leerLista.mock.calls.length > 0 && !!cliente.getQueryState(['org-terminal', 'org-1', 't1'])?.isInvalidated }
}

beforeEach(() => {
  avisos.length = 0
  leerLista.mockReset().mockResolvedValue({ terminals: [], total: 0, page: 1, pageSize: 20, totalPages: 0 })
  activar.mockReset().mockRejectedValue(RECHAZO)
  codigo.mockReset().mockRejectedValue(RECHAZO)
})

it.each(['código', 'a distancia'])('🔴 «%s» rechazado: dice el motivo del SERVIDOR', async boton => {
  await tocar(boton)
  expect(avisos).toEqual([expect.objectContaining({ variant: 'destructive', description: MOTIVO })])
})

it('🔴 activada a distancia: se lee lo que contestó el SERVIDOR', async () => {
  activar.mockResolvedValue({ message: 'Terminal activada. En cuanto se encienda con internet, pide el PIN.' })
  const { releida } = await tocar('a distancia')
  expect(avisos).toEqual([expect.objectContaining({ description: 'Terminal activada. En cuanto se encienda con internet, pide el PIN.' })])
  expect(releida()).toBe(true)
})

it.each([
  ['sin respuesta', { isAxiosError: true, message: 'Network Error' }],
  ['con un 500', { isAxiosError: true, message: 'Request failed with status code 500', response: { status: 500, data: { message: 'x' } } }],
])('🔴 activar a distancia %s: no se sabe si quedó, y se vuelve a leer', async (_caso, error) => {
  activar.mockRejectedValue(error)
  const { releida } = await tocar('a distancia')
  expect(avisos).toEqual([expect.objectContaining({ title: 'terminals.toast.remoteActivationUnknown' })])
  expect(releida()).toBe(true)
})

it('🔴 activada con la lista todavía bajando: esa lectura es de antes, así que se pide otra', async () => {
  const lecturas: Array<(lista: object) => void> = []
  leerLista.mockImplementation(() => new Promise(resolve => lecturas.push(resolve)))
  activar.mockResolvedValue({ message: 'Terminal activada.' })
  const { releida } = await tocar('a distancia')
  expect(releida()).toBe(true)
  expect(lecturas).toHaveLength(2)
})

it('🔴 «código» sin respuesta del SERVIDOR: lo dice la app, no el error en inglés de la red', async () => {
  codigo.mockRejectedValue({ isAxiosError: true, message: 'Network Error' })
  await tocar('código')
  expect(avisos).toEqual([expect.objectContaining({ variant: 'destructive', description: 'terminals.toast.noAnswer' })])
})

it('🔴 mientras espera, el botón se apaga: un doble toque manda una sola activación', async () => {
  activar.mockImplementation(() => new Promise(resolve => setTimeout(() => resolve({ message: 'Terminal activada.' }), 50)))
  const esperando = tocar('a distancia')
  await waitFor(() => expect(screen.getByText('a distancia')).toBeDisabled())
  fireEvent.click(screen.getByText('a distancia'))
  await esperando
  expect(activar).toHaveBeenCalledTimes(1)
})
