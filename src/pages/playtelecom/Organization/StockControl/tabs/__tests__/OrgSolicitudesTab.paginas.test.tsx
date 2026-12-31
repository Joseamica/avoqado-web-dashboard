// hz:f8cb3d68:D1 — las altas de SIM cargan por páginas; aprobar sin marcar nada sigue aprobando todas, y el botón lo dice.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import api from '@/api'
import { OrgSolicitudesTab } from '../OrgSolicitudesTab'

vi.mock('@/api', () => ({ default: { get: vi.fn(), post: vi.fn() } }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true }) }))
vi.mock('../../components/StockApprovalQueue', () => ({ StockApprovalQueue: () => null }))

const sim = (n: string) => ({ id: n, serialNumber: n, status: 'PENDING', rejectionReason: null })
const request = (items: ReturnType<typeof sim>[]) => ({
  id: 'r1',
  status: 'PENDING',
  createdAt: '2026-01-01T12:00:00.000Z',
  requestedBy: null,
  registeredFromVenue: null,
  proposedCategory: { id: 'c1', name: 'SIM' },
  totalSims: 3,
  pendingSims: 3,
  items,
})

describe('OrgSolicitudesTab por páginas', () => {
  beforeEach(() => {
    vi.mocked(api.get).mockImplementation(async (_url: string, config?: any) => ({
      data: {
        data: config?.params?.cursor
          ? { requests: [request([sim('SIM-3')])], nextCursor: null }
          : { requests: [request([sim('SIM-1'), sim('SIM-2')])], nextCursor: 'SIM-2' },
      },
    }))
    vi.mocked(api.post).mockResolvedValue({ data: { data: {} } })
  })

  it('al rechazar conserva la marca hecha mientras se guardaba, y la ventana no se cierra a media', async () => {
    let finish = () => {}
    vi.mocked(api.post).mockImplementation(() => new Promise(resolve => (finish = () => resolve({ data: { data: {} } }))))
    render(
      <QueryClientProvider client={new QueryClient()}>
        <OrgSolicitudesTab orgId="org" />
      </QueryClientProvider>,
    )
    fireEvent.click(await screen.findByLabelText('Expandir'))
    const [first, second] = screen.getAllByRole('checkbox')
    fireEvent.click(first)
    fireEvent.click(screen.getByRole('button', { name: 'Rechazar' }))
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'motivo' } })
    fireEvent.click(screen.getAllByRole('button', { name: 'Rechazar' }).slice(-1)[0])
    await waitFor(() => expect(api.post).toHaveBeenCalled())
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    expect(screen.getByRole('dialog')).toBeTruthy()
    // La ventana tapa las casillas; se marca por debajo para probar que esa marca no se borra al terminar.
    fireEvent.click(second)
    finish()
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(second.getAttribute('aria-checked')).toBe('true'))
    expect(first.getAttribute('aria-checked')).toBe('false')
  })

  it('junta las páginas en una sola solicitud y aprueba todas sin mandar números', async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <OrgSolicitudesTab orgId="org" />
      </QueryClientProvider>,
    )
    fireEvent.click(await screen.findByLabelText('Expandir'))
    expect(screen.getByText('Se ven 2 de 3 SIMs')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Aprobar las 3 pendientes' }))
    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith(expect.stringContaining('/r1/approve'), { categoryId: 'c1', serialNumbers: undefined }),
    )

    await waitFor(() => expect((screen.getByRole('button', { name: 'Cargar más' }) as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(screen.getByRole('button', { name: 'Cargar más' }))
    expect(await screen.findByText('SIM-3', { exact: false })).toBeTruthy()
    expect(screen.getAllByLabelText('Colapsar')).toHaveLength(1)
    // Marcada una y aprobada, la marca se limpia: el siguiente «Aprobar» vuelve a ser de todas.
    fireEvent.click(screen.getAllByRole('checkbox')[2])
    fireEvent.click(screen.getByRole('button', { name: 'Aprobar' }))
    await waitFor(() => expect(api.post).toHaveBeenLastCalledWith(expect.any(String), { categoryId: 'c1', serialNumbers: ['SIM-3'] }))
    await waitFor(() => expect(screen.getAllByRole('checkbox').every(c => c.getAttribute('aria-checked') === 'false')).toBe(true))
    expect(api.get).toHaveBeenCalledWith(expect.any(String), { params: { cursor: 'SIM-2', limit: 50 } })
  })
})
