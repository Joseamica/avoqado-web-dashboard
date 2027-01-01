/** El aviso del panel abre Actividad con la persona y el día puestos (hz:fefe1a4f:D11). */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactElement } from 'react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import i18n from '@/i18n'
import VenueActivityLog from '@/pages/Venue/VenueActivityLog'

const m = vi.hoisted(() => ({ get: vi.fn(), equipo: vi.fn(), renglones: [] as object[] }))
vi.mock('@/api', async original => ({ ...(await original<object>()), default: { get: m.get } }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/components/billing/FeatureGate', () => ({ FeatureGate: ({ children }: { children: ReactElement }) => children }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: { id: 'v1', timezone: 'America/Mexico_City' } }) }))
vi.mock('@/services/team.service', () => ({ teamService: { getTeamMembers: m.equipo } }))

const renglon = (staff: object | null) => ({
  id: 'log1',
  action: 'ORDER_CANCELLED',
  entity: null,
  entityId: null,
  data: null,
  ipAddress: null,
  createdAt: '2026-12-31T07:30:00Z',
  staff,
  venueName: 'Centro',
})

const Direccion = () => <output>{useLocation().search}</output>
const direccion = () => screen.getByRole('status').textContent
function abrir(busqueda: string) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[`/venues/centro/settings/activity-log${busqueda}`]}>
        <VenueActivityLog />
        <Direccion />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}
/** Con qué se pidió la bitácora la última vez. */
const pedido = () => {
  const url = m.get.mock.calls
    .map(([u]) => String(u))
    .filter(u => u.includes('/activity-log?'))
    .pop()!
  return Object.fromEntries(new URLSearchParams(url.split('?')[1]))
}
const pastilla = (nombre: RegExp) => screen.findByRole('button', { name: nombre })

beforeEach(async () => {
  await i18n.changeLanguage('es')
  m.renglones = [renglon(null)]
  m.equipo.mockReset().mockResolvedValue({ data: [{ staffId: 'ana1', firstName: 'Ana', lastName: 'Prueba' }] })
  m.get.mockReset().mockImplementation(async (url: string) => ({
    data: {
      data: url.endsWith('/actions')
        ? []
        : { logs: m.renglones, pagination: { page: 1, pageSize: 25, total: m.renglones.length, totalPages: 1 } },
    },
  }))
})

describe('Actividad desde un aviso', () => {
  it('abre con la persona y su día de negocio, a la vista', async () => {
    abrir('?dia=2026-12-30&persona=ana1')
    expect(await pastilla(/Quién.*Ana Prueba/)).toBeInTheDocument()
    expect(await pastilla(/Fecha.*30 dic 2026/)).toBeInTheDocument()
    // El renglón de la 1:30 a. m. del 31 es del día 30: la pantalla dice de qué hora a qué hora va.
    expect(screen.getByText('Días de 4:00 a. m. a 4:00 a. m. del día siguiente')).toBeInTheDocument()
    expect(pedido()).toEqual({ page: '1', pageSize: '25', staffId: 'ana1', businessDay: '2026-12-30' })
  })

  it('cada filtro se quita con un toque, y se va también de la dirección', async () => {
    abrir('?dia=2026-12-30&persona=ana1&otra=1')
    await pastilla(/Quién.*Ana Prueba/)
    await userEvent.click(screen.getByRole('button', { name: /clear quién/i }))
    expect(direccion()).toBe('?dia=2026-12-30&otra=1')
    await waitFor(() => expect(pedido()).toEqual({ page: '1', pageSize: '25', businessDay: '2026-12-30' }))

    await userEvent.click(screen.getByRole('button', { name: /clear fecha/i }))
    expect(direccion()).toBe('?otra=1')
    await waitFor(() => expect(pedido()).toEqual({ page: '1', pageSize: '25' }))
    expect(screen.queryByText(/^Días de 4:00/)).not.toBeInTheDocument()
  })

  it('«Borrar filtros» quita los dos a la vez', async () => {
    abrir('?dia=2026-12-30&persona=ana1')
    await pastilla(/Quién.*Ana Prueba/)
    await userEvent.click(screen.getByRole('button', { name: 'Borrar filtros' }))
    expect(direccion()).toBe('')
    await waitFor(() => expect(pedido()).toEqual({ page: '1', pageSize: '25' }))
  })

  it('elegir a la persona aquí mismo también queda en la dirección', async () => {
    abrir('')
    await userEvent.click(await pastilla(/^Quién$/))
    await userEvent.click(await screen.findByText('Ana Prueba'))
    const aplicar = screen.queryByRole('button', { name: 'Aplicar' })
    if (aplicar) await userEvent.click(aplicar)
    expect(direccion()).toBe('?persona=ana1')
    await waitFor(() => expect(pedido()).toMatchObject({ staffId: 'ana1' }))
  })

  it('alguien fuera de los primeros 100: su nombre sale de lo que hizo', async () => {
    m.renglones = [renglon({ id: 'luis1', firstName: 'Luis', lastName: 'Prueba' })]
    abrir('?persona=luis1')
    expect(await pastilla(/Quién.*Luis Prueba/)).toBeInTheDocument()
  })

  it('y si tampoco ahí está, «Una persona»: el filtro puesto siempre se ve', async () => {
    m.renglones = []
    abrir('?persona=luis1')
    expect(await pastilla(/Quién.*Una persona/)).toBeInTheDocument()
  })

  it.each(['el equipo', 'la bitácora'])('mientras carga %s, no dice «Una persona»: todavía puede llegar su nombre', async cual => {
    m.renglones = []
    let llega: (v: unknown) => void = () => {}
    const enCamino = new Promise(resolve => (llega = resolve))
    const responde = m.get.getMockImplementation()!
    if (cual === 'el equipo') m.equipo.mockReturnValue(enCamino)
    else m.get.mockImplementation((url: string) => (url.endsWith('/actions') ? responde(url) : enCamino))
    abrir('?persona=luis1')
    expect(await pastilla(/Quién.*…/)).toBeInTheDocument()
    await act(() => new Promise(r => setTimeout(r, 50))) // la otra lectura ya llegó
    expect(screen.queryByRole('button', { name: /Una persona/ })).not.toBeInTheDocument()

    llega(cual === 'el equipo' ? { data: [] } : await responde('/activity-log?'))
    expect(await pastilla(/Quién.*Una persona/)).toBeInTheDocument()
  })

  it.each(['2026-02-31', 'ayer', '30/12/2026'])('un día que no existe («%s») se ignora', async dia => {
    abrir(`?dia=${encodeURIComponent(dia)}`)
    expect(await pastilla(/^Fecha$/)).toBeInTheDocument()
    await waitFor(() => expect(pedido()).toEqual({ page: '1', pageSize: '25' }))
  })
})
