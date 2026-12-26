import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useAuth } from '@/context/AuthContext'
import { DashboardRouteResolver } from '../DashboardRouteResolver'

vi.mock('@/context/AuthContext', () => ({ useAuth: vi.fn() }))

const CENTRO = { slug: 'centro', role: 'MANAGER' }
const LAGO = { slug: 'lago', role: 'OWNER' }
const TODOS = { entry: { kind: 'ALL' }, organizations: [] }

const Donde = () => {
  const { pathname, search, hash } = useLocation()
  return <output>{pathname + search + hash}</output>
}
const abre = (ruta: string, user: object | null, allVenues: object[] = [CENTRO, LAGO]) => {
  vi.mocked(useAuth).mockReturnValue({
    user: user && { role: 'OWNER', venues: [CENTRO, LAGO], ...user },
    allVenues,
    isLoading: false,
    getVenueBasePath: (v: { slug: string }) => `/venues/${v.slug}`,
  } as never)
  render(
    <MemoryRouter initialEntries={[ruta]}>
      <Donde />
      <Routes>
        <Route path="/go/*" element={<DashboardRouteResolver />} />
        <Route path="*" element={null} />
      </Routes>
    </MemoryRouter>,
  )
  return screen.getByRole('status').textContent
}
beforeEach(() => vi.mocked(localStorage.getItem).mockReturnValue(null))

describe('las ligas cortas de los correos (/go/…)', () => {
  it.each(['/go', '/go/', '/go/home'])('%s va al panel de quien tiene varias sucursales', ruta => {
    expect(abre(ruta, { businessPanel: TODOS })).toBe('/my-businesses')
  })

  it('conserva lo que traiga la liga', () => {
    expect(abre('/go/home?utm_source=correo#ventas', { businessPanel: TODOS })).toBe('/my-businesses?utm_source=correo#ventas')
  })

  it('/go/reports va a la sucursal, aunque tenga panel: la última usada o la de mayor puesto', () => {
    expect(abre('/go/reports/sales?day=1', { businessPanel: TODOS })).toBe('/venues/lago/reports/sales?day=1')
  })
  it('…y la última usada gana al puesto', () => {
    vi.mocked(localStorage.getItem).mockReturnValue('centro')
    expect(abre('/go/orders', { businessPanel: TODOS })).toBe('/venues/centro/orders')
  })

  it.each([
    ['sin el campo', {}],
    ['no se pudo leer', { businessPanel: null }],
    ['le toca su sucursal', { businessPanel: { entry: null, organizations: [] } }],
    ['SUPERADMIN', { role: 'SUPERADMIN', venues: [], businessPanel: TODOS }],
  ])('/go/home sin panel sigue yendo a la sucursal: %s', (_, user) => {
    expect(abre('/go/home', user)).toBe('/venues/lago/home')
  })

  it('sin sucursales va a abrir una', () => {
    expect(abre('/go/home', { venues: [] }, [])).toBe('/venues/new')
  })
  it('sin sucursales, el SUPERADMIN va a lo suyo', () => {
    expect(abre('/go/home', { role: 'SUPERADMIN', venues: [] }, [])).toBe('/superadmin')
  })
})
