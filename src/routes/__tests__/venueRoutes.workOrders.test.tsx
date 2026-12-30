// Encargos: la dirección directa de Configuración. La página es la de verdad; se finge la sesión, los permisos y la API.
import { Suspense } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import i18next from 'i18next'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, useRoutes, type RouteObject } from 'react-router-dom'
import common from '@/locales/es/common.json'
import workOrders from '@/locales/es/workOrders.json'
import { createVenueRoutes } from '@/routes/venueRoutes'
import { PermissionProtectedRoute } from '@/routes/PermissionProtectedRoute'

const m = vi.hoisted(() => ({ denied: '' as string, get: (): Promise<unknown> => Promise.resolve({ data: { available: false } }) }))
vi.mock('@/api', () => ({ default: { get: () => m.get() } }))
vi.mock('@/hooks/use-access', () => ({
  useAccess: () => ({ can: (p: string) => p !== m.denied, canAny: () => true, canAll: () => true, isLoading: false, role: 'OWNER' }),
}))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/demo' }) }))

const ruta = () =>
  createVenueRoutes()
    .find(x => x.path === 'settings')!
    .children!.find(x => x.path === 'work-orders')!
/** La de Ventas: la lista y el tablero. */
const rutaDeLista = () => createVenueRoutes().find(x => x.path === 'work-orders')!
const guarda = (r: RouteObject) => r.element as { type: unknown; props: { permission?: string } }

function Arbol() {
  return useRoutes([{ path: 'settings', children: [ruta()] }])
}
function pintar() {
  const i18n = i18next.createInstance()
  void i18n.use(initReactI18next).init({ lng: 'es', defaultNS: 'common', resources: { es: { common, workOrders } } })
  render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retryDelay: 1 } } })}>
        <MemoryRouter initialEntries={['/settings/work-orders']}>
          <Suspense fallback={null}>
            <Arbol />
          </Suspense>
        </MemoryRouter>
      </QueryClientProvider>
    </I18nextProvider>,
  )
}

beforeEach(() => {
  m.denied = ''
  m.get = () => Promise.resolve({ data: { available: false } })
})

describe('ruta directa de Configuración › Encargos', () => {
  it('la protege work-orders:configure', () => {
    expect(guarda(ruta()).type).toBe(PermissionProtectedRoute)
    expect(guarda(ruta()).props.permission).toBe('work-orders:configure')
  })

  it.each([
    ['escondida', { available: false }],
    ['una respuesta vacía', {}],
    ['una respuesta rara', '<html></html>'],
  ])('%s: «Esta página no está disponible», sin nombrar la función ni ofrecer guardar', async (_caso, data) => {
    m.get = () => Promise.resolve({ data })
    pintar()
    expect(await screen.findByRole('heading', { name: 'Esta página no está disponible' })).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/encargo/i)
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('con el SERVIDOR caído dice lo mismo y deja reintentar', async () => {
    m.get = () => Promise.reject({ response: { status: 500 } })
    pintar()
    expect(await screen.findByRole('heading', { name: 'Esta página no está disponible' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Guardar' })).not.toBeInTheDocument()
    m.get = () => Promise.resolve({ data: { available: false } })
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    expect(await screen.findByText(workOrders.unavailable.description)).toBeInTheDocument()
  })

  it('sin work-orders:configure no monta la página', async () => {
    m.denied = 'work-orders:configure'
    pintar()
    expect(await screen.findByText(common.routeProtection.accessDenied)).toBeInTheDocument()
    expect(screen.queryByText('Esta página no está disponible')).not.toBeInTheDocument()
  })
})

describe('ruta directa de Encargos', () => {
  it('la protege work-orders:read, y no tapa a la de una ficha', () => {
    expect(guarda(rutaDeLista()).type).toBe(PermissionProtectedRoute)
    expect(guarda(rutaDeLista()).props.permission).toBe('work-orders:read')
    expect(
      createVenueRoutes()
        .filter(x => x.path?.startsWith('work-orders'))
        .map(x => x.path),
    ).toEqual(['work-orders', 'work-orders/:workOrderId'])
  })
})
