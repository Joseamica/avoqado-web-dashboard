/** hz:e255fb63:D1: quien cobra pero no entra al panel ve qué hacer, no un error ni «No tienes sucursales asignadas». */
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ sesion: {} as Record<string, unknown>, getAuthStatus: vi.fn(), toast: vi.fn(), logout: vi.fn() }))
vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    isAuthenticated: true,
    isLoading: false,
    logout: h.logout,
    getVenueBasePath: (v: { slug: string }) => `/venues/${v.slug}`,
    getVenueDefaultPage: () => 'home',
    ...h.sesion,
  }),
}))
vi.mock('@/services/auth.service', () => ({ AUTH_STATUS_QUERY_KEY: ['status'], getAuthStatus: h.getAuthStatus }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: h.toast }) }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string, o?: { venue?: string }) => k.split('.').pop() + (o?.venue ? ` ${o.venue}` : '') }),
}))

const patch = vi.hoisted(() => vi.fn())
vi.mock('@/api', () => ({ default: { patch } }))

import { separarSinPanel } from '@/lib/sinPanel'
import { ProtectedRoute } from '../ProtectedRoute'

const usuario = (venues: object[]) =>
  separarSinPanel({ user: { id: 'u', email: 'a@b.c', emailVerified: true, role: 'CASHIER', venues } } as never) as { user: object }
const CENTRO = { id: 'c', slug: 'centro', name: 'Centro', panel: false }
const LAGO = { id: 'l', slug: 'lago', name: 'Lago' }
const abrir = (ruta: string, venues: object[]) => {
  h.sesion = usuario(venues)
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[ruta]}>
        <Routes>
          <Route element={<ProtectedRoute />}>
            <Route path="*" element={<div>EL PANEL</div>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}
beforeEach(() => vi.clearAllMocks())

describe('ProtectedRoute — sin panel', () => {
  it.each(['/', '/venues/centro/orders', '/wl/venues/centro/home', '/venues/new'])(
    'sólo tiene la caja: %s dice que su cuenta está activa',
    ruta => {
      abrir(ruta, [CENTRO])
      expect(screen.getByText('titulo')).toBeTruthy()
      expect(screen.getByText('caja Centro')).toBeTruthy()
      expect(screen.queryByText('EL PANEL')).toBeNull()
      expect(screen.queryByText('noVenuesAssigned')).toBeNull()
    },
  )

  it('con panel en otra: la liga de la cerrada ofrece ir a la otra, y ésa abre', async () => {
    abrir('/venues/centro/orders', [CENTRO, LAGO])
    await userEvent.click(screen.getByText('irA Lago'))
    expect(screen.getByText('EL PANEL')).toBeTruthy()
  })

  it.each([[[LAGO]], [[{ ...LAGO, panel: true }]]])('sin el campo (SERVIDOR anterior) o con panel: entra como siempre', venues => {
    abrir('/venues/lago/orders', venues)
    expect(screen.getByText('EL PANEL')).toBeTruthy()
  })

  it('«Mis datos y mi PIN»: cambia lo suyo aunque no entre al panel', async () => {
    patch.mockResolvedValue({ data: {} })
    abrir('/venues/centro/orders', [{ ...CENTRO, pin: '4821' }])
    await userEvent.click(screen.getByText('misDatos'))
    const pin = screen.getByDisplayValue('4821')
    await userEvent.clear(pin)
    await userEvent.type(pin, '7306')
    await userEvent.click(screen.getByText('common:save'))
    await waitFor(() => expect(patch).toHaveBeenCalledWith('/api/v1/dashboard/c/account', expect.objectContaining({ pin: '7306' })))
  })

  it('«Ya me lo activaron» pregunta de nuevo: dice que todavía no, y avisa si no hubo respuesta', async () => {
    abrir('/', [CENTRO])
    h.getAuthStatus.mockResolvedValueOnce(usuario([CENTRO]))
    await userEvent.click(screen.getByText('yaMeLoActivaron'))
    await waitFor(() => expect(h.toast).toHaveBeenLastCalledWith({ title: 'todaviaNo' }))
    h.getAuthStatus.mockRejectedValueOnce(new Error('sin red'))
    await userEvent.click(screen.getByText('yaMeLoActivaron'))
    await waitFor(() => expect(h.toast).toHaveBeenLastCalledWith({ title: 'sinRespuesta', variant: 'destructive' }))
    h.getAuthStatus.mockResolvedValueOnce(usuario([{ ...CENTRO, panel: true }]))
    await userEvent.click(screen.getByText('yaMeLoActivaron'))
    await waitFor(() => expect(screen.getByText('yaMeLoActivaron').closest('button')!.disabled).toBe(false))
    expect(h.toast).toHaveBeenCalledTimes(2)
  })
})
