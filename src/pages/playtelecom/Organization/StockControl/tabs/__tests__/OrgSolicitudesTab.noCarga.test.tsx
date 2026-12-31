import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import i18n from '@/i18n'
import api from '@/api'
import { OrgSolicitudesTab } from '../OrgSolicitudesTab'

// hz:cd104650:D1: si la lista no carga, la pantalla decía «No hay solicitudes pendientes», como si no hubiera nada que aprobar.
vi.mock('@/api', () => ({ default: { get: vi.fn(), post: vi.fn() } }))

const porAprobar = { id: 's1', serialNumber: 'STOCK-1', custodyState: 'ADMIN_HELD', category: null, registeredFromVenue: null }
const solicitud = {
  id: 'r1',
  status: 'PENDING',
  createdAt: '2026-01-01T12:00:00.000Z',
  items: [{ id: 'a1', serialNumber: 'ALTA-1', status: 'PENDING', rejectionReason: null }],
  requestedBy: null,
  registeredFromVenue: null,
  proposedCategory: null,
  totalSims: 1,
  pendingSims: 1,
}

const contesta = (items: unknown[], requests: unknown[], nextCursor: string | null = null) =>
  vi.mocked(api.get).mockImplementation(async (url: string) => {
    if (url.endsWith('/count')) return { data: { data: { count: 1 } } }
    if (url.includes('pending-stock-approvals')) return { data: { data: { items, nextCursor } } }
    return { data: { data: { requests, nextCursor } } }
  })
const falla = (status: number) => vi.mocked(api.get).mockRejectedValue({ response: { status } })

const VACIAS = /No hay (solicitudes|SIMs) pendientes/
const NO_CARGO = 'No pudimos cargar esta información. Inténtalo de nuevo.'
const SIN_PERMISO = 'No tienes permiso para ver esta información.'
const VIEJA = 'No pudimos actualizar esta información: puede estar incompleta o desactualizada.'
const dosVeces = (texto: string) => waitFor(() => expect(screen.getAllByText(texto)).toHaveLength(2), { timeout: 4000 })

let qc: QueryClient
const pintar = () => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <OrgSolicitudesTab orgId="org" />
    </QueryClientProvider>,
  )
}
const cargadas = async () => {
  await screen.findByText('STOCK-1')
  await screen.findByLabelText('Expandir')
}

describe('OrgSolicitudesTab cuando la lista no carga', () => {
  beforeAll(async () => {
    await i18n.changeLanguage('es')
  })
  beforeEach(() => {
    vi.mocked(api.get).mockReset()
  })
  afterEach(() => onlineManager.setOnline(true))

  it('si falla, lo dice en las dos listas y «Reintentar» las trae', async () => {
    falla(500)
    pintar()
    await dosVeces(NO_CARGO)
    expect(screen.queryByText(VACIAS)).toBeNull()

    contesta([porAprobar], [solicitud])
    screen.getAllByRole('button', { name: 'Reintentar' }).forEach(b => fireEvent.click(b))
    await cargadas()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('sin permiso lo dice, y no ofrece «Reintentar»', async () => {
    falla(403)
    pintar()
    await dosVeces(SIN_PERMISO)
    expect(screen.queryByText(VACIAS)).toBeNull()
    expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull()
  })

  it('si le quitan el permiso con la lista abierta, al releer se van la lista y sus botones', async () => {
    contesta([porAprobar], [solicitud])
    pintar()
    await cargadas()
    falla(403)
    void qc.invalidateQueries()
    await dosVeces(SIN_PERMISO)
    expect(screen.queryByText('STOCK-1')).toBeNull()
    expect(screen.queryByLabelText('Expandir')).toBeNull()
    expect(screen.queryByRole('button', { name: /Aprobar|Rechazar/ })).toBeNull()
    expect(screen.queryByText(VACIAS)).toBeNull()
  })

  it('si falla al releer, la lista sigue a la vista y avisa que puede ser vieja', async () => {
    contesta([porAprobar], [solicitud])
    pintar()
    await cargadas()
    falla(500)
    void qc.invalidateQueries()
    await dosVeces(VIEJA)
    await cargadas()
  })

  it('sin internet no dice que no hay nada', async () => {
    onlineManager.setOnline(false)
    pintar()
    await dosVeces(NO_CARGO)
    expect(screen.queryByText(VACIAS)).toBeNull()
  })

  it.each([
    { status: 500, aviso: 'No se pudieron cargar más. Inténtalo otra vez.', siguen: 1 },
    { status: 403, aviso: SIN_PERMISO, siguen: 0 },
  ])('si «Cargar más» contesta $status, lo dice en las dos listas', async ({ status, aviso, siguen }) => {
    contesta([porAprobar], [solicitud], 'c2')
    pintar()
    await cargadas()
    falla(status)
    screen.getAllByRole('button', { name: 'Cargar más' }).forEach(b => fireEvent.click(b))
    await dosVeces(aviso)
    expect(screen.queryAllByText('STOCK-1')).toHaveLength(siguen)
    expect(screen.queryAllByLabelText('Expandir')).toHaveLength(siguen)
  })

  it('vacías de verdad: lo dice, sin aviso de error', async () => {
    contesta([], [])
    pintar()
    await screen.findByText('No hay SIMs pendientes de aprobación')
    await screen.findByText('No hay solicitudes pendientes')
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
