import { cleanup, render, screen } from '@testing-library/react'
import { isValidElement, type ReactNode } from 'react'
import { createMemoryRouter, RouterProvider, type RouteObject } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PlayTelecomCommandCenter, PlayTelecomStores } from '@/routes/lazyComponents'
import { ModuleProtectedRoute } from '@/routes/ModuleProtectedRoute'
import router from '@/routes/router'

/**
 * 🔴 «Centro de mando» y «Tiendas» enseñan TODA la cadena (hz:172a60d9:D1): un mesero las abría escribiendo la dirección. Se recorre el
 * router de verdad, así una dirección nueva que pinte esas pantallas sin pedir puesto también truena aquí.
 */
const sesion = vi.hoisted(() => ({ role: 'WAITER' }))
vi.mock('@/context/AuthContext', async original => ({
  ...(await original<object>()),
  useAuth: () => ({ checkModuleAccess: () => true, activeVenue: null, staffInfo: null, user: null, isLoading: false }),
}))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ canFeature: () => true, isLoading: false, role: sesion.role }) }))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueSlug: 'centro', venue: { slug: 'centro' }, isLoading: false }),
}))

type Ruta = { direccion: string; guardias: ReactNode[] }
const PANTALLAS: unknown[] = [PlayTelecomCommandCenter, PlayTelecomStores]
const juntar = (base: string, path = '') => (path.startsWith('/') ? path : [base, path].filter(Boolean).join('/'))

function buscar(rutas: RouteObject[], base = '', guardias: ReactNode[] = []): Ruta[] {
  return rutas.flatMap(r => {
    const direccion = juntar(base, r.path)
    const elemento = (r as { element?: ReactNode }).element
    if (isValidElement(elemento) && PANTALLAS.includes(elemento.type)) return [{ direccion, guardias }]
    const suya = isValidElement(elemento) && elemento.type === ModuleProtectedRoute ? [elemento] : []
    return buscar((r.children ?? []) as RouteObject[], direccion, [...guardias, ...suya])
  })
}
const rutas = buscar(router.routes as RouteObject[])

/** Sólo las guardias reales de esa dirección, y el inicio. */
function abrir({ direccion, guardias }: Ruta) {
  const pantalla: RouteObject = { index: true, element: <p>toda la cadena</p> }
  const arbol = guardias.reduceRight<RouteObject>((hijo, element) => ({ element, children: [hijo] }), pantalla)
  const chico = createMemoryRouter(
    [
      { path: direccion, children: [arbol] },
      { path: '/venues/:slug/home', element: <p>inicio</p> },
      { path: '/wl/venues/:slug/home', element: <p>inicio</p> },
    ],
    { initialEntries: [direccion.replace(':slug', 'centro')] },
  )
  render(<RouterProvider router={chico} />)
}

describe('pantallas de toda la cadena', () => {
  afterEach(cleanup)

  it('encuentra sus direcciones', () => {
    expect(rutas.map(r => r.direccion).sort()).toEqual([
      '/venues/:slug/command-center',
      '/venues/:slug/playtelecom',
      '/venues/:slug/playtelecom/stores',
      '/venues/:slug/stores',
      '/wl/venues/:slug/command-center',
      '/wl/venues/:slug/stores',
    ])
  })

  it.each(rutas.map(r => [r.direccion, r] as const))('🔴 %s pide un puesto o la función de la marca blanca', (_d, { guardias }) => {
    const pide = guardias.map(g => (g as { props: { allowedRoles?: unknown[]; featureCode?: string } }).props)
    expect(pide.some(p => p.allowedRoles?.length || p.featureCode)).toBe(true)
  })

  // `/venues/:slug/command-center` pide la función de la marca blanca, que ya trae sus puestos; aquí se simula prendida para todos.
  const porPuesto = rutas.filter(r => r.direccion !== '/venues/:slug/command-center')

  it.each(porPuesto.map(r => [r.direccion, r] as const))('🔴 %s: un mesero llega a su inicio, sin dar vueltas', (_d, ruta) => {
    sesion.role = 'WAITER'
    abrir(ruta)
    expect(screen.getByText('inicio')).toBeInTheDocument()
  })

  it.each(porPuesto.flatMap(r => ['MANAGER', 'ADMIN', 'OWNER'].map(puesto => [r.direccion, puesto, r] as const)))(
    '%s: %s la abre igual que antes',
    (_d, puesto, ruta) => {
      sesion.role = puesto
      abrir(ruta)
      expect(screen.getByText('toda la cadena')).toBeInTheDocument()
    },
  )
})
