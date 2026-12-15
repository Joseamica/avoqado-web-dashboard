import { Suspense } from 'react'
import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, useRoutes, type RouteObject } from 'react-router-dom'
import { createVenueRoutes } from '@/routes/venueRoutes'
import { PermissionProtectedRoute } from '@/routes/PermissionProtectedRoute'

const m = vi.hoisted(() => ({ denied: '' as string }))

// Sólo se finge lo que está fuera de la guardia: el permiso y la página (para no cargar el módulo entero).
vi.mock('@/hooks/use-access', () => ({
  useAccess: () => ({
    can: (p: string) => p !== m.denied,
    canAny: (ps: string[]) => ps.some(p => p !== m.denied),
    canAll: (ps: string[]) => ps.every(p => p !== m.denied),
    isLoading: false,
    role: 'ADMIN',
  }),
}))
vi.mock('react-i18next', async importOriginal => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (k: string) => k }),
}))
vi.mock('@/pages/Venue/Edit/PrivacyNotice', () => ({ default: () => <p>PAGINA_AVISO</p> }))

/** settings → local (ADMIN) → VenueEditLayout → privacy */
const aviso = () =>
  createVenueRoutes()
    .find(x => x.path === 'settings')!
    .children!.find(x => x.path === 'local')!
    .children![0].children!.find(x => x.path === 'privacy')!

const guarda = (r: RouteObject) => r.element as { type: unknown; props: { permissions?: string[]; requireAll?: boolean } }

function Arbol({ routes }: { routes: RouteObject[] }) {
  return useRoutes(routes)
}
function pintar(url: string, routes: RouteObject[]) {
  render(
    <MemoryRouter initialEntries={[url]}>
      <Suspense fallback={null}>
        <Arbol routes={routes} />
      </Suspense>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  m.denied = ''
})

describe('ruta settings/local/privacy (la casa del aviso de privacidad)', () => {
  // D31 (Codex r19 #4): la página lee el aviso con marketing:read y lo guarda con marketing:manage; pide los dos, como la pestaña.
  it('existe dentro de la configuración del negocio y la protegen marketing:read y marketing:manage, con los que se lee y se edita el aviso', () => {
    const r = aviso()
    expect(r).toBeDefined()
    expect(guarda(r).type).toBe(PermissionProtectedRoute)
    expect(guarda(r).props.permissions).toEqual(['marketing:read', 'marketing:manage'])
    expect(guarda(r).props.requireAll).toBe(true)
    expect(r.children?.[0]?.index).toBe(true)
  })

  it('con los dos permisos monta la página del aviso', async () => {
    pintar('/privacy', [aviso()])
    expect(await screen.findByText('PAGINA_AVISO')).toBeInTheDocument()
  })

  it('sin marketing:manage no monta la página', async () => {
    m.denied = 'marketing:manage'
    pintar('/privacy', [aviso()])
    expect(await screen.findByText('routeProtection.accessDenied')).toBeInTheDocument()
    expect(screen.queryByText('PAGINA_AVISO')).not.toBeInTheDocument()
  })

  it('sin marketing:read (sólo con el de editar) tampoco monta la página', async () => {
    m.denied = 'marketing:read'
    pintar('/privacy', [aviso()])
    expect(await screen.findByText('routeProtection.accessDenied')).toBeInTheDocument()
    expect(screen.queryByText('PAGINA_AVISO')).not.toBeInTheDocument()
  })
})
