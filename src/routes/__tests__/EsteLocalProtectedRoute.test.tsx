/**
 * hz:a3cf9914:D31 (hz:b82ca1b7:D3): «Configuración › Este local» la abre un ADMIN o DUEÑO, como siempre, o quien tiene «Editar datos de
 * la sucursal» (también un GERENTE). «Documentación» (KYC) sigue siendo de ADMIN o DUEÑO.
 */
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createVenueRoutes } from '@/routes/venueRoutes'
import { EsteLocalProtectedRoute } from '@/routes/EsteLocalProtectedRoute'
import { AdminProtectedRoute } from '@/routes/AdminProtectedRoute'

const m = vi.hoisted(() => ({ role: 'MANAGER', permisos: [] as string[], isLoading: false, marcaBlanca: false, funciones: [] as string[] }))
vi.mock('@/hooks/use-access', () => ({
  useAccess: () => ({
    can: (p: string) => m.permisos.includes(p),
    canFeature: (f: string) => !m.marcaBlanca || m.funciones.includes(f),
    isLoading: m.isLoading,
    role: m.role,
  }),
}))
vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ isAuthenticated: true, user: { role: m.role }, staffInfo: { role: m.role } }),
}))
vi.mock('react-i18next', async importOriginal => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (k: string) => k }),
}))

const pintar = () =>
  render(
    <MemoryRouter initialEntries={['/local']}>
      <Routes>
        <Route path="/local" element={<EsteLocalProtectedRoute />}>
          <Route index element={<p>ESTE_LOCAL</p>} />
        </Route>
        <Route path="/" element={<p>INICIO</p>} />
      </Routes>
    </MemoryRouter>,
  )

beforeEach(() => {
  m.role = 'MANAGER'
  m.permisos = []
  m.isLoading = false
  m.marcaBlanca = false
  m.funciones = []
})

describe('EsteLocalProtectedRoute', () => {
  it('🔴 un GERENTE con «Editar datos de la sucursal» entra', () => {
    m.permisos = ['venues:edit-info']
    pintar()
    expect(screen.getByText('ESTE_LOCAL')).toBeInTheDocument()
  })

  // Codex r10 #4: en marca blanca, si «Configuración» no está prendida para el puesto, el menú no la enseña: la ruta tampoco se abre.
  it('🔴 en marca blanca sin «Configuración», la casilla no abre «Este local» (igual que el menú)', () => {
    m.permisos = ['venues:edit-info']
    m.marcaBlanca = true
    pintar()
    expect(screen.queryByText('ESTE_LOCAL')).not.toBeInTheDocument()
    m.funciones = ['AVOQADO_SETTINGS']
    pintar()
    expect(screen.getByText('ESTE_LOCAL')).toBeInTheDocument()
  })

  it('un GERENTE sin la casilla no entra (como hoy)', () => {
    pintar()
    expect(screen.queryByText('ESTE_LOCAL')).not.toBeInTheDocument()
  })

  it('un ADMIN entra aunque su puesto no traiga la casilla (los ajustes de la página piden lo suyo)', () => {
    m.role = 'ADMIN'
    pintar()
    expect(screen.getByText('ESTE_LOCAL')).toBeInTheDocument()
  })
})

describe('las rutas de «Este local»', () => {
  const local = () =>
    createVenueRoutes()
      .find(x => x.path === 'settings')!
      .children!.find(x => x.path === 'local')!
  it('la protege EsteLocalProtectedRoute', () => {
    expect((local().element as { type: unknown }).type).toBe(EsteLocalProtectedRoute)
  })
  it('🔴 «Documentación» sigue siendo de ADMIN o DUEÑO', () => {
    const docs = local().children![0].children!.find(x => x.path === 'documents')!
    expect((docs.element as { type: unknown }).type).toBe(AdminProtectedRoute)
  })
})
