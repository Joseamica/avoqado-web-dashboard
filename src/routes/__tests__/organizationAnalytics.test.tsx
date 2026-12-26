import { render, screen } from '@testing-library/react'
import { createMemoryRouter, Outlet, RouterProvider, useLocation, useNavigationType, type RouteObject } from 'react-router-dom'
import { expect, it } from 'vitest'
import router from '@/routes/router'

const Donde = () => (
  <p>
    {useNavigationType()} {useLocation().pathname}
  </p>
)

/** La rama de verdad de `/organizations/:orgId`, sin sus guardias ni sus pantallas. */
const rama = (function buscar(rutas: RouteObject[]): RouteObject | undefined {
  for (const r of rutas) {
    const hallada = r.path === '/organizations/:orgId' ? r : buscar(r.children ?? [])
    if (hallada) return hallada
  }
})(router.routes as RouteObject[])!

it('🔴 la analítica de un negocio, guardada en favoritos, cae en su panel y no en un 404', async () => {
  const analytics = rama.children![0].children!.find(r => r.path === 'analytics')
  render(
    <RouterProvider
      router={createMemoryRouter(
        [
          {
            path: rama.path,
            element: <Outlet />,
            children: [{ element: <Outlet />, children: [{ index: true, element: <Donde /> }, ...(analytics ? [{ path: 'analytics', element: analytics.element }] : [])] }],
          },
        ],
        { initialEntries: ['/organizations/org-1/analytics'] },
      )}
    />,
  )
  // REPLACE: «atrás» no vuelve a caer en la dirección vieja.
  expect(await screen.findByText('REPLACE /organizations/org-1')).toBeInTheDocument()
})
