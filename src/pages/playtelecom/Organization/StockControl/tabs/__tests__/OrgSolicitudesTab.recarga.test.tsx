// hz:f8cb3d68:D4 — al recargar no hay sucursal abierta y `useAccess` no concede nada: quien manda es el SERVIDOR, que ya pidió el permiso
// de aprobar para entregar cada lista.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import api from '@/api'
import { OrgSolicitudesTab } from '../OrgSolicitudesTab'

vi.mock('@/api', () => ({ default: { get: vi.fn(), post: vi.fn() } }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ access: null, can: () => false }) }))

const solicitud = {
  id: 'r1',
  status: 'PENDING',
  createdAt: '2026-01-01T12:00:00.000Z',
  requestedBy: null,
  registeredFromVenue: null,
  proposedCategory: { id: 'c1', name: 'SIM' },
  totalSims: 1,
  pendingSims: 1,
  items: [{ id: 'a1', serialNumber: 'ALTA-1', status: 'PENDING', rejectionReason: null }],
}
const porAprobar = { id: 's1', serialNumber: 'STOCK-1', custodyState: 'ADMIN_HELD', category: null, registeredFromVenue: null }

const pintar = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <OrgSolicitudesTab orgId="org" />
    </QueryClientProvider>,
  )

describe('OrgSolicitudesTab al recargar (sin sucursal abierta)', () => {
  beforeEach(() => {
    vi.mocked(api.post)
      .mockReset()
      .mockResolvedValue({ data: { data: {} } })
    vi.mocked(api.get).mockImplementation(async (url: string) => {
      if (url.endsWith('/count')) return { data: { data: { count: 1 } } }
      if (url.includes('pending-stock-approvals')) return { data: { data: { items: [porAprobar], nextCursor: null } } }
      return { data: { data: { requests: [solicitud], nextCursor: null } } }
    })
  })

  it('las SIM por aprobar traen casilla y «Aprobar», y se aprueban', async () => {
    pintar()
    fireEvent.click(await screen.findByLabelText('Seleccionar STOCK-1'))
    fireEvent.click(screen.getByRole('button', { name: 'Aprobar seleccionados (1)' }))
    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith(
        expect.stringContaining('/pending-stock-approvals/approve'),
        { serializedItemIds: ['s1'] },
        expect.anything(),
      ),
    )
  })

  it('las altas de la TPV traen casilla, «Aprobar» y «Rechazar»', async () => {
    pintar()
    fireEvent.click(await screen.findByLabelText('Expandir'))
    expect(document.getElementById('sim-a1')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Rechazar' })).toBeTruthy()
    expect(screen.getAllByRole('button', { name: 'Aprobar' })).toHaveLength(2)
  })

  it('a quien el SERVIDOR le niega las listas no le sale ningún botón', async () => {
    vi.mocked(api.get).mockRejectedValue({ response: { status: 403 } })
    pintar()
    // Las altas reintentan una vez (~1 s): sin esperarlas, la prueba acababa antes de su respuesta.
    await screen.findByText('No hay SIMs pendientes de aprobación')
    await screen.findByText('No hay solicitudes pendientes', {}, { timeout: 4000 })
    expect(screen.queryByRole('button', { name: /Aprobar|Rechazar/ })).toBeNull()
    expect(screen.queryByRole('checkbox')).toBeNull()
  })
})
