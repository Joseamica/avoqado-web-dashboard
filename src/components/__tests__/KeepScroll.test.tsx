import { act, render } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { KeepScroll } from '../KeepScroll'

const Pagina = () => (
  <main>
    <KeepScroll />
  </main>
)
const abre = (ruta: string) => {
  const router = createMemoryRouter(
    [
      { path: '/panel', element: <Pagina /> },
      { path: '/negocio/:id', element: <Pagina /> },
      { path: '/sucursal', element: <main /> },
    ],
    { initialEntries: [ruta] },
  )
  render(<RouterProvider router={router} />)
  const main = () => document.querySelector('main')!
  return {
    ve: (a: string | number, opciones?: object) => act(() => (typeof a === 'number' ? router.navigate(a) : router.navigate(a, opciones))),
    baja: (altura: number) => void (main().scrollTop = altura),
    altura: () => main().scrollTop,
  }
}

describe('KeepScroll', () => {
  it('si sólo cambia la búsqueda de la dirección, la página no brinca hasta arriba', async () => {
    const { ve, baja, altura } = abre('/panel')
    baja(700)
    await ve('/panel?open=a', { replace: true })
    expect(altura()).toBe(700)
    await ve('/panel?open=a,b', { replace: true })
    expect(altura()).toBe(700)
  })

  it('«atrás» regresa a la altura de esa entrada, también si su dirección cambió ahí mismo', async () => {
    const { ve, baja, altura } = abre('/panel')
    await ve('/panel?open=a', { replace: true })
    baja(700)
    await ve('/sucursal')
    await ve(-1)
    expect(altura()).toBe(700)
  })

  it('otra página, o la misma abierta de nuevo, empieza arriba', async () => {
    const { ve, baja, altura } = abre('/negocio/a')
    baja(500)
    await ve('/negocio/b')
    expect(altura()).toBe(0)
    baja(300)
    await ve(-1)
    expect(altura()).toBe(500)
    await ve('/sucursal')
    baja(900)
    await ve('/negocio/a')
    expect(altura()).toBe(0)
  })
})
