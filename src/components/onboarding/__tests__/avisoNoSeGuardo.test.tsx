import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { HomeSetupChecklist } from '../HomeSetupChecklist'
import { TourDiscoveryBanner } from '../TourDiscoveryBanner'

// Si «No mostrar de nuevo» no se puede guardar, la tarjeta regresa: la persona tiene que saber por qué.
const m = vi.hoisted(() => ({ toast: vi.fn(), getAll: vi.fn(), set: vi.fn() }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('@/hooks/use-toast', () => ({ toast: m.toast, useToast: () => ({ toast: m.toast }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/cafe' }) }))
vi.mock('@/hooks/usePlatformWelcomeTour', () => ({ usePlatformWelcomeTour: () => ({ start: vi.fn() }) }))
vi.mock('@/services/onboardingState.service', () => ({ onboardingStateService: { getAll: m.getAll, set: m.set, clear: vi.fn() } }))

const pintar = (ui: ReactNode) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  )

const elAviso = expect.objectContaining({ title: 'onboardingSaveFailed.title', variant: 'destructive' })

let servidor: Record<string, unknown> = {}
const aceptar = async (_venue: string, key: string, value: unknown) => {
  servidor = { ...servidor, [key]: value }
}

describe('aviso cuando no se guarda lo que la persona tocó', () => {
  beforeEach(() => {
    m.toast.mockReset()
    servidor = {}
    m.getAll.mockReset().mockImplementation(async () => servidor)
    m.set.mockReset().mockRejectedValue(new Error('500'))
  })

  it('«No mostrar de nuevo»: la tarjeta regresa y avisa', async () => {
    pintar(<HomeSetupChecklist />)
    fireEvent.click(await screen.findByText('newHome.setup.dismiss'))

    await waitFor(() => expect(m.toast).toHaveBeenCalledWith(elAviso))
    expect(await screen.findByText('newHome.setup.dismiss')).toBeInTheDocument()
    expect(m.toast).toHaveBeenCalledTimes(1)
  })

  it('dos «Omitir» seguidos que fallan: los dos pasos regresan, con un aviso por cada uno', async () => {
    const fallar: Array<(error: Error) => void> = []
    m.set.mockImplementation(() => new Promise((_, reject) => fallar.push(reject)))
    pintar(<HomeSetupChecklist />)
    const omitir = () => screen.queryAllByText('newHome.setup.skip')
    await screen.findAllByText('newHome.setup.skip')
    const todos = omitir().length

    fireEvent.click(omitir()[0])
    await waitFor(() => expect(omitir()).toHaveLength(todos - 1))
    fireEvent.click(omitir()[0])
    await waitFor(() => expect(omitir()).toHaveLength(todos - 2))
    await waitFor(() => expect(fallar).toHaveLength(2))
    fallar[0](new Error('500'))
    await waitFor(() => expect(m.toast).toHaveBeenCalledTimes(1))
    fallar[1](new Error('500'))

    // Primero el segundo aviso: antes de él la pantalla todavía enseña lo que dejó el primer fallo.
    await waitFor(() => expect(m.toast).toHaveBeenCalledTimes(2))
    await act(() => new Promise(resolve => setTimeout(resolve, 50)))
    expect(omitir()).toHaveLength(todos)
  })

  it('falla el primer «Omitir» y el segundo sí se guarda: la pantalla termina igual que el servidor', async () => {
    const escrituras: Array<{ fallar: () => void; guardar: () => void }> = []
    m.set.mockImplementation(
      (venue: string, key: string, value: unknown) =>
        new Promise<void>((resolve, reject) =>
          escrituras.push({ fallar: () => reject(new Error('500')), guardar: () => void aceptar(venue, key, value).then(resolve) }),
        ),
    )
    pintar(<HomeSetupChecklist />)
    const omitir = () => screen.queryAllByText('newHome.setup.skip')
    await screen.findAllByText('newHome.setup.skip')
    const todos = omitir().length

    fireEvent.click(omitir()[0])
    await waitFor(() => expect(omitir()).toHaveLength(todos - 1))
    fireEvent.click(omitir()[0])
    await waitFor(() => expect(omitir()).toHaveLength(todos - 2))
    await waitFor(() => expect(escrituras).toHaveLength(2))
    escrituras[0].fallar()
    await waitFor(() => expect(omitir()).toHaveLength(todos))
    escrituras[1].guardar() // manda el objeto entero: el servidor queda con los dos pasos omitidos

    await waitFor(() => expect(omitir()).toHaveLength(todos - 2))
  })

  it('si ni siquiera se pudo leer lo guardado, lo rechazado tampoco se queda en pantalla', async () => {
    m.getAll.mockRejectedValue(new Error('403'))
    pintar(<HomeSetupChecklist />)
    fireEvent.click(await screen.findByText('newHome.setup.dismiss'))

    await waitFor(() => expect(m.toast).toHaveBeenCalledWith(elAviso))
    expect(await screen.findByText('newHome.setup.dismiss')).toBeInTheDocument()
  })

  it('la X de un aviso de recorrido: regresa y avisa', async () => {
    pintar(<TourDiscoveryBanner storageKey="menu-products" title="Recorrido" description="Corto" onStart={() => {}} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Cerrar' }))

    await waitFor(() => expect(m.toast).toHaveBeenCalledWith(elAviso))
    expect(await screen.findByRole('button', { name: 'Cerrar' })).toBeInTheDocument()
  })

  it('«Empezar» sólo marca «En curso» por su cuenta: si no se guarda, no molesta', async () => {
    let fallar: (error: Error) => void = () => {}
    m.set.mockImplementation(() => new Promise((_, reject) => (fallar = reject)))
    pintar(<HomeSetupChecklist />)
    fireEvent.click((await screen.findAllByText('newHome.setup.start'))[0])
    await screen.findByText('newHome.setup.inProgress')

    fallar(new Error('500'))

    await waitFor(() => expect(screen.queryByText('newHome.setup.inProgress')).not.toBeInTheDocument())
    expect(m.toast).not.toHaveBeenCalled()
  })

  it('si sí se guarda, no hay aviso y la tarjeta no vuelve', async () => {
    m.set.mockImplementation(aceptar)
    pintar(<HomeSetupChecklist />)
    fireEvent.click(await screen.findByText('newHome.setup.dismiss'))

    await waitFor(() => expect(screen.queryByText('newHome.setup.dismiss')).not.toBeInTheDocument())
    expect(m.toast).not.toHaveBeenCalled()
  })
})
