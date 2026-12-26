import type { ComponentType } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { SidebarProvider, SidebarTrigger } from '@/components/ui/sidebar'
import i18n from '@/i18n'
import WLOrgSidebar from '@/pages/organizations/components/WLOrgSidebar'
import OrgSidebar from '../components/OrgSidebar'

// Los dos menús de un negocio (el normal y el de marca blanca) con el menú de verdad: en el teléfono es una hoja encima de la página.
const m = vi.hoisted(() => ({ base: '' }))
vi.mock('@/hooks/use-current-organization', () => ({
  useCurrentOrganization: () => ({
    organization: { id: 'a', name: 'Negocio Norte' },
    basePath: m.base,
    venues: [],
    venuesQuery: { data: [] },
    statsQuery: { data: undefined },
    hasSerializedInventory: false,
  }),
}))
const sesion = {
  user: { role: 'OWNER', firstName: 'Ana', lastName: 'Luna', email: 'ana@example.com' },
  allVenues: [{ id: 'v1', name: 'Centro', slug: 'centro', organizationId: 'a', role: 'OWNER', modules: [] }],
  getVenueBySlug: (slug: string) => ({ slug }),
  getVenueBasePath: (v: { slug: string }) => `/venues/${v.slug}`,
}
vi.mock('@/context/AuthContext', () => ({ useAuth: () => sesion }))
vi.mock('@/components/Sidebar/nav-user', () => ({
  NavUser: ({ outsideVenue }: { outsideVenue?: boolean }) => <output data-testid="fuera">{String(!!outsideVenue)}</output>,
}))

const Donde = () => <output data-testid="ruta">{useLocation().pathname}</output>
const ruta = () => screen.getByTestId('ruta').textContent
const abierto = () => document.querySelector('[data-sidebar="mobile-overlay"]') !== null
const abrir = () => fireEvent.click(document.querySelector('[data-sidebar="trigger"]')!)
const tocar = (name: string) => fireEvent.click(screen.getByRole('link', { name }))
const marcados = () => [...document.querySelectorAll('[data-active="true"]')].map(r => r.textContent)

function montar(Menu: ComponentType, base: string, en = '') {
  m.base = base
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[base + en]}>
        <SidebarProvider>
          <Routes>
            {['/organizations/:orgId/*', '/wl/organizations/:orgSlug/*'].map(path => (
              <Route key={path} path={path} element={<Menu />} />
            ))}
          </Routes>
          <SidebarTrigger />
        </SidebarProvider>
        <Donde />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

const anchoDeAntes = window.innerWidth
beforeAll(async () => void (await i18n.changeLanguage('es')))
beforeEach(() => void (window.innerWidth = 390))
afterEach(() => void (window.innerWidth = anchoDeAntes))

describe.each([
  ['el del negocio', OrgSidebar, '/organizations/a', 'Inicio'],
  ['el de marca blanca', WLOrgSidebar, '/wl/organizations/norte', 'Visión Global'],
])('%s', (_, Menu, base, primero) => {
  it('en el teléfono, al tocar un renglón se quita de encima: también si lleva a donde ya está', () => {
    montar(Menu, base)
    abrir()
    expect(abierto()).toBe(true)
    tocar('Sucursales')
    expect(ruta()).toBe(`${base}/venues`)
    expect(abierto()).toBe(false)

    abrir()
    expect(abierto()).toBe(true)
    tocar('Sucursales')
    expect(abierto()).toBe(false)
  })

  it.each([
    ['', primero],
    ['/venues', 'Sucursales'],
    ['/settings/service-courses', 'Tiempos de servicio'],
  ])('en «%s» marca sólo «%s»', (en, renglon) => {
    montar(Menu, base, en)
    expect(marcados()).toEqual([renglon])
    expect(screen.getAllByRole('link', { current: 'page' }).map(r => r.textContent)).toEqual([renglon])
  })

  it('el menú de la persona sabe que no está en una sucursal', () => {
    montar(Menu, base)
    expect(screen.getByTestId('fuera')).toHaveTextContent('true')
  })
})

it.each(['/items', '/items/new', '/items/abc'])('en el catálogo maestro, «%s» marca «Productos»', en => {
  montar(() => <OrgSidebar catalogOnly />, '/organizations/a/master-catalog', en)
  expect(marcados()).toEqual(['Productos'])
})
