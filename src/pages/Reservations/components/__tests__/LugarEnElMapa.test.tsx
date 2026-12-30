import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import classSessionService from '@/services/classSession.service'
import reservationService from '@/services/reservation.service'
import { LugarEnElMapa } from '../LugarEnElMapa'

// hz:02940462:D1: recepción cambia a una persona de lugar en la misma clase.
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string, o?: { spots?: string; name?: string }) => (o?.spots ? `${k}:${o.spots}` : k) }),
}))
const toast = vi.hoisted(() => vi.fn())
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ fullBasePath: '/venues/estudio' }) }))
vi.mock('@/services/classSession.service', () => ({ default: { getClassSession: vi.fn() } }))
vi.mock('@/services/reservation.service', () => ({ default: { changeSpots: vi.fn() } }))
const leer = vi.mocked(classSessionService.getClassSession)
const cambiar = vi.mocked(reservationService.changeSpots)

const lugar = (n: number, enabled = true) => ({ id: `0-${n - 1}`, row: 0, col: n - 1, label: `${n}`, enabled })
const layout: any = { rows: 1, cols: 4, spots: [lugar(1), lugar(2), lugar(3), lugar(4, false)] }
const clase = (ana: string[], eva: string[] = ['0-1']): any => ({
  product: { layoutConfig: layout },
  reservations: [
    { id: 'ana', partySize: 1, spotIds: ana },
    { id: 'eva', partySize: 1, spotIds: eva },
  ],
})
const pintar = (extra: Record<string, unknown> = {}, qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })) =>
  render(
    <QueryClientProvider client={qc}>
      <LugarEnElMapa
        venueId="v1"
        classSessionId="c1"
        reserva={{ id: 'ana', partySize: 1, spotIds: ['0-0'] }}
        nombre="Ana"
        layout={layout}
        puedeCambiar
        {...extra}
      />
    </QueryClientProvider>,
  )
const abrir = async () => {
  fireEvent.click(screen.getByText('spot.change'))
  return screen.findByRole('button', { name: '3' })
}
const guardar = () => screen.getByText('spot.save') as HTMLButtonElement

beforeEach(() => {
  vi.clearAllMocks()
  leer.mockResolvedValue(clase(['0-0']))
  cambiar.mockResolvedValue({ spotIds: ['0-2'] })
})

describe('LugarEnElMapa', () => {
  it('dice su lugar; sin mapa no pinta nada, y sin permiso no ofrece cambiarlo', () => {
    expect(pintar({ puedeCambiar: false }).container).toHaveTextContent('spot.name:1')
    expect(screen.queryByText('spot.change')).toBeNull()
    expect(pintar({ layout: null }).container).toBeEmptyDOMElement()
  })

  it('si su lugar ya no está en el mapa dice que no tiene, y ofrece elegirle uno', () => {
    pintar({ reserva: { id: 'ana', partySize: 1, spotIds: ['0-3'] } })
    expect(screen.getByText('spot.none')).toBeInTheDocument()
    expect(screen.getByText('spot.choose')).toBeInTheDocument()
  })

  it('cambia al lugar libre que toca, mandando el que se veía; el ocupado no se deja tocar', async () => {
    pintar()
    const tres = await abrir()
    expect(screen.getByRole('button', { name: '1' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: '2' })).toBeDisabled()
    expect(guardar()).toBeDisabled() // todavía es el mismo lugar
    fireEvent.click(tres)
    act(() => {
      guardar().click()
      guardar().click() // dos toques seguidos: un solo envío
    })
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: 'spot.success' }))
    expect(cambiar).toHaveBeenCalledTimes(1)
    expect(cambiar).toHaveBeenCalledWith('v1', 'ana', { spotIds: ['0-2'], previousSpotIds: ['0-0'] })
    await waitFor(() => expect(screen.queryByText('spot.save')).toBeNull())
  })

  it('si alguien se lo ganó, lo dice y se queda abierta con el mapa de ahora', async () => {
    pintar()
    const tres = await abrir()
    leer.mockResolvedValue(clase(['0-0'], ['0-2']))
    cambiar.mockRejectedValue({
      response: { status: 409, data: { code: 'SPOTS_TAKEN', message: 'El lugar 3 ya está ocupado: elige otro.' } },
    })
    fireEvent.click(tres)
    fireEvent.click(guardar())
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'El lugar 3 ya está ocupado: elige otro.' })))
    await waitFor(() => expect(screen.getByRole('button', { name: '3' })).toBeDisabled())
    expect(screen.getByRole('button', { name: '1' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('🔴 si otra persona se lo cambió después de empezar a elegir, manda el lugar que se veía: el SERVIDOR lo frena', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    pintar({}, qc)
    const tres = await abrir()
    fireEvent.click(tres)
    leer.mockResolvedValue(clase(['0-1'], []))
    await act(() => qc.invalidateQueries())
    cambiar.mockRejectedValue({ response: { status: 409, data: { code: 'SPOTS_CHANGED', message: 'Alguien más ya le cambió el lugar.' } } })
    fireEvent.click(guardar())
    await waitFor(() => expect(cambiar).toHaveBeenCalledWith('v1', 'ana', { spotIds: ['0-2'], previousSpotIds: ['0-0'] }))
    await waitFor(() => expect(screen.getByRole('button', { name: '2' })).toHaveAttribute('aria-pressed', 'true')) // el de ahora
  })

  it('sin respuesta no dice que falló: que no se supo, y se cierra para volver a leer', async () => {
    pintar()
    const tres = await abrir()
    cambiar.mockRejectedValue(new Error('Network Error'))
    fireEvent.click(tres)
    fireEvent.click(guardar())
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'spot.unknownOutcome' })))
    await waitFor(() => expect(screen.queryByText('spot.save')).toBeNull())
    expect(leer).toHaveBeenCalledTimes(1)
  })

  it('para dos personas exige dos lugares', async () => {
    leer.mockResolvedValue({ ...clase([]), reservations: [{ id: 'ana', partySize: 2, spotIds: ['0-0', '0-1'] }] })
    pintar({ reserva: { id: 'ana', partySize: 2, spotIds: ['0-0', '0-1'] } })
    await abrir()
    fireEvent.click(screen.getByRole('button', { name: '1' }))
    expect(guardar()).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: '3' }))
    fireEvent.click(guardar())
    await waitFor(() => expect(cambiar).toHaveBeenCalledWith('v1', 'ana', { spotIds: ['0-1', '0-2'], previousSpotIds: ['0-0', '0-1'] }))
  })
})
