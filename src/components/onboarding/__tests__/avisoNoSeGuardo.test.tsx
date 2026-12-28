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

const pintar = (ui: ReactNode) => {
  const client = new QueryClient()
  return render(ui, {
    wrapper: ({ children }) => (
      <QueryClientProvider client={client}>
        <MemoryRouter>{children}</MemoryRouter>
      </QueryClientProvider>
    ),
  })
}

const elAviso = expect.objectContaining({ title: 'onboardingSaveFailed.title', variant: 'destructive' })

describe('aviso cuando no se guarda lo que la persona tocó', () => {
  beforeEach(() => {
    m.toast.mockReset()
    m.getAll.mockReset().mockResolvedValue({})
    m.set.mockReset().mockRejectedValue(new Error('500'))
  })

  it('«No mostrar de nuevo»: la tarjeta regresa y avisa', async () => {
    pintar(<HomeSetupChecklist />)
    fireEvent.click(await screen.findByText('newHome.setup.dismiss'))

    await waitFor(() => expect(m.toast).toHaveBeenCalledWith(elAviso))
    expect(await screen.findByText('newHome.setup.dismiss')).toBeInTheDocument()
    expect(m.toast).toHaveBeenCalledTimes(1)
    expect(m.set).toHaveBeenLastCalledWith('v1', expect.any(String), expect.anything(), undefined) // lo pidió la persona: va protegido
  })

  // Codex código r4 #2: con la sesión vencida a medio averiguar decía «No se pudo guardar» sin saberlo. Eso ya lo dice el panel.
  it('si el panel todavía lo está averiguando, no dice que no se guardó', async () => {
    m.set.mockRejectedValue({ response: { status: 401, data: { code: 'GUARDADO_POR_CONFIRMAR', message: 'x' } } })
    pintar(<HomeSetupChecklist />)
    fireEvent.click(await screen.findByText('newHome.setup.dismiss'))
    await waitFor(() => expect(m.set).toHaveBeenCalled())
    expect(await screen.findByText('newHome.setup.dismiss')).toBeInTheDocument()
    expect(m.toast).not.toHaveBeenCalled()
  })

  // Cada guardado manda la lista entera: dos encimados dejan en pantalla (o en el servidor) lo que no es.
  it('mientras se guarda, los demás botones esperan: no se enciman dos guardados', async () => {
    let fallar: (error: Error) => void = () => {}
    m.set.mockImplementation(() => new Promise((_, reject) => (fallar = reject)))
    pintar(<HomeSetupChecklist />)
    const omitir = () => screen.queryAllByText('newHome.setup.skip')
    await screen.findAllByText('newHome.setup.skip')
    const todos = omitir().length

    fireEvent.click(omitir()[0])
    await waitFor(() => expect(omitir()).toHaveLength(todos - 1))
    expect(omitir()[0]).toHaveAttribute('aria-disabled', 'true')
    expect(screen.getByText('newHome.setup.dismiss')).toBeDisabled()
    fireEvent.click(omitir()[0])
    await act(() => new Promise(resolve => setTimeout(resolve, 50)))
    expect(m.set).toHaveBeenCalledTimes(1)
    expect(screen.queryByText('newHome.setup.inProgress')).not.toBeInTheDocument() // el toque no cae en «Empezar» del renglón

    fallar(new Error('500'))
    await waitFor(() => expect(omitir()).toHaveLength(todos))
    await waitFor(() => expect(omitir()[0]).toHaveAttribute('aria-disabled', 'false'))
    expect(screen.getByText('newHome.setup.dismiss')).toBeEnabled()
    expect(m.toast).toHaveBeenCalledTimes(1)
  })

  // «Inicio» tiene pestañas: al volver, la tarjeta se monta de nuevo y el guardado sigue en el aire.
  it('si la tarjeta se vuelve a montar mientras se guarda, sigue esperando', async () => {
    m.set.mockImplementation(() => new Promise(() => {}))
    const { rerender } = pintar(<HomeSetupChecklist key="antes" />)
    fireEvent.click((await screen.findAllByText('newHome.setup.skip'))[0])
    await waitFor(() => expect(screen.getByText('newHome.setup.dismiss')).toBeDisabled())

    rerender(<HomeSetupChecklist key="despues" />)

    expect(screen.getByText('newHome.setup.dismiss')).toBeDisabled()
    expect(screen.getAllByText('newHome.setup.skip')[0]).toHaveAttribute('aria-disabled', 'true')
  })

  it('un guardado rechazado no deshace otro que sí quedó', async () => {
    m.getAll.mockRejectedValue(new Error('403'))
    let fallar: (error: Error) => void = () => {}
    m.set.mockImplementation((_venue: string, key: string) =>
      key.endsWith('menu-products') ? new Promise((_, reject) => (fallar = reject)) : Promise.resolve(),
    )
    const aviso = (key: string) => <TourDiscoveryBanner storageKey={key} title={key} description="Corto" onStart={() => {}} />
    pintar(
      <>
        {aviso('menu-products')}
        {aviso('menu-categories')}
      </>,
    )
    const [productos, categorias] = await screen.findAllByRole('button', { name: 'Cerrar' })
    fireEvent.click(productos)
    fireEvent.click(categorias)
    await waitFor(() => expect(m.set).toHaveBeenCalledTimes(2))

    fallar(new Error('500'))

    expect(await screen.findByText('menu-products')).toBeInTheDocument()
    expect(screen.queryByText('menu-categories')).not.toBeInTheDocument()
  })

  // El renglón entero es «Empezar»: una tecla en uno de sus botones no debe caer ahí.
  it('Enter sobre «Omitir» es de «Omitir», no del renglón', async () => {
    pintar(<HomeSetupChecklist />)
    const omitir = (await screen.findAllByText('newHome.setup.skip'))[0]

    expect(fireEvent.keyDown(omitir, { key: 'Enter' })).toBe(true) // sin frenar: el navegador le da clic al botón
    await act(() => new Promise(resolve => setTimeout(resolve, 50)))
    expect(m.set).not.toHaveBeenCalled()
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
    m.set.mockResolvedValue(undefined)
    pintar(<HomeSetupChecklist />)
    fireEvent.click(await screen.findByText('newHome.setup.dismiss'))

    await waitFor(() => expect(screen.queryByText('newHome.setup.dismiss')).not.toBeInTheDocument())
    expect(m.toast).not.toHaveBeenCalled()
  })
})
