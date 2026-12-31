/** hz:e255fb63:D1, fase 6 · Qué ventas enseña y PIDE «Inicio» según las casillas de la persona. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  permisos: [] as string[],
  cargando: false,
  pedidas: [] as string[],
  hoy: (() => Promise.resolve({})) as () => Promise<unknown>,
}))
const cifra = (nombre: string) => () => {
  m.pedidas.push(nombre)
  return Promise.resolve({})
}
// Enseña lo que se le pasa al texto: la fecha y la hora van ahí.
vi.mock('react-i18next', async importOriginal => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({
    t: (k: string, o?: unknown) => (o && typeof o === 'object' ? `${k} ${JSON.stringify(o)}` : k),
    i18n: { language: 'es' },
  }),
}))
vi.mock('@/services/dashboard.progressive.service', () => ({
  DashboardProgressiveService: class {
    getBasicMetrics = () => {
      m.pedidas.push('basic')
      return m.permisos.includes('analytics:read') ? Promise.resolve({}) : Promise.reject({ response: { status: 403 } })
    }
    getVentasDelInicio = cifra('ventas')
    getIndicadores = cifra('indicadores')
    getVentasPorHoraLaboral = cifra('porHora')
  },
}))
vi.mock('@/api', () => ({
  default: {
    get: (url: string) => {
      m.pedidas.push(url)
      return m.hoy()
    },
  },
}))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: { id: 'v1', timezone: 'America/Mexico_City' } }) }))
vi.mock('@/hooks/use-socket-events', () => ({ useSocketEvents: () => undefined }))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/x', venue: { name: 'Mi negocio' } }),
}))
vi.mock('@/hooks/use-tier-feature-access', () => ({ useVenueTier: () => ({ hasFeatureAccess: () => false }) }))
vi.mock('@/hooks/use-access', () => ({
  useAccess: () => ({ role: 'CASHIER', isLoading: m.cargando, can: (p: string) => m.permisos.includes(p) }),
}))
vi.mock('@/hooks/use-dashboard-sector', () => ({ useDashboardSector: () => ({ category: 'FOOD_SERVICE' }) }))
vi.mock('@/components/KYCStatusBanner', () => ({ KYCStatusBanner: () => null }))
vi.mock('@/components/home/McpAnnouncementBanner', () => ({ McpAnnouncementBanner: () => null }))
vi.mock('@/components/home/McpConnectCard', () => ({ McpConnectCard: () => null }))
vi.mock('@/components/announcements/AnnouncementBanner', () => ({ AnnouncementBanner: () => null }))
vi.mock('@/components/onboarding/HomeSetupChecklist', () => ({ HomeSetupChecklist: () => null }))
vi.mock('@/components/onboarding/PaymentActivationCard', () => ({ PaymentActivationCard: () => null }))
vi.mock('@/components/home/PerformanceChart', () => ({ PerformanceChart: () => null }))

import Home from '../Home'

const HOY = {
  dia: '2026-12-30',
  hasta: '2026-12-31T09:59:59.999Z',
  cobrado: 900,
  cobros: 3,
  devoluciones: 1100,
  formasDePago: [
    { clave: 'CARD', importe: 0 },
    { clave: 'CASH', importe: 900 },
  ],
}
const abre = (permisos: string[]) => {
  m.permisos = ['home:read', ...permisos]
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retryDelay: 1 } } })}>
      <MemoryRouter>
        <Home />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}
beforeEach(() => {
  m.pedidas = []
  m.cargando = false
  m.hoy = () => Promise.resolve({ data: { data: HOY } })
})
afterEach(() => vi.useRealTimers())

it('🔴 con sólo la casilla de hoy: sus cifras, sin fecha que elegir, y no pide las de otros días', async () => {
  abre(['sales:view-today'])
  const tarjeta = await screen.findByTestId('ventas-de-hoy')
  await waitFor(() => expect(tarjeta.textContent).toContain('$900'))
  expect(tarjeta.textContent).toContain('$1,100')
  expect(tarjeta.textContent).toContain('30 dic')
  expect(document.querySelector('[data-tour="home-performance-section"]')).toBeNull()
  expect(m.pedidas).toEqual(['/api/v1/dashboard/venues/v1/ventas-de-hoy'])
})

it('🔴 sin ninguna casilla de ventas no hay tarjeta y no se pide nada', async () => {
  abre([])
  await new Promise(r => setTimeout(r, 50))
  expect(screen.queryByTestId('ventas-de-hoy')).toBeNull()
  expect(document.querySelector('[data-tour="home-performance-section"]')).toBeNull()
  expect(m.pedidas).toEqual([])
})

it('quien ve todas las ventas sigue como siempre, aunque también tenga la de hoy', async () => {
  abre(['analytics:read', 'sales:view-today'])
  await waitFor(() => expect(m.pedidas).toContain('basic'))
  expect(document.querySelector('[data-tour="home-performance-section"]')).not.toBeNull()
  expect(screen.queryByTestId('ventas-de-hoy')).toBeNull()
  expect(m.pedidas.some(p => p.includes('ventas-de-hoy'))).toBe(false)
  // Opus, panel r1 #1: el atajo «Reportes» no se le va a nadie que hoy lo tiene (aquí, sin `reports:read`).
  expect(screen.queryByText('newHome.side.actions.reports')).not.toBeNull()
})

it('si le quitan las ventas con «Inicio» abierto, ni el reloj vuelve a pedirlas (Opus, panel r1 #2)', async () => {
  const cliente = new QueryClient()
  const arbol = () => (
    <QueryClientProvider client={cliente}>
      <MemoryRouter>
        <Home />
      </MemoryRouter>
    </QueryClientProvider>
  )
  m.permisos = ['home:read', 'analytics:read']
  const { rerender } = render(arbol())
  await waitFor(() => expect(m.pedidas).toContain('ventas'))
  m.permisos = ['home:read']
  rerender(arbol())
  await waitFor(() => expect(document.querySelector('[data-tour="home-performance-section"]')).toBeNull())
  m.pedidas = []
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 6 * 60_000 })
  fireEvent(window, new Event('visibilitychange'))
  await new Promise(r => setTimeout(r, 100))
  expect(m.pedidas).toEqual([])
})

it('si no se pudo leer lo dice, sin «$0»', async () => {
  m.hoy = () => Promise.reject(Object.assign(new Error('x'), { response: { status: 500 } }))
  abre(['sales:view-today'])
  const tarjeta = await screen.findByTestId('ventas-de-hoy')
  await waitFor(() => expect(tarjeta.querySelector('button')).not.toBeNull(), { timeout: 5000 })
  expect(tarjeta.textContent).not.toContain('$0')
})

it('«Actualizar» vuelve a leer', async () => {
  abre(['sales:view-today'])
  const tarjeta = await screen.findByTestId('ventas-de-hoy')
  await waitFor(() => expect(tarjeta.textContent).toContain('$900'))
  m.hoy = () => Promise.resolve({ data: { data: { ...HOY, cobrado: -300 } } })
  fireEvent.click(tarjeta.querySelector('button')!)
  await waitFor(() => expect(tarjeta.textContent).toMatch(/-\s?\$300|\$-300/))
})

it('🔴 con red lenta, mientras llegan los permisos: la sección ya está y sus cifras ya se piden (la dueña no espera una vuelta más)', async () => {
  m.cargando = true
  abre([])
  await waitFor(() => expect(m.pedidas).toContain('basic'))
  expect(document.querySelector('[data-tour="home-performance-section"]')).not.toBeNull()
  expect(screen.queryByTestId('ventas-de-hoy')).toBeNull()
  expect(screen.queryByText('newHome.side.actions.reports')).not.toBeNull()
  await new Promise(r => setTimeout(r, 50))
  expect(m.pedidas).toEqual(['basic', 'basic']) // el periodo y su comparación: un «no tienes permiso» no se reintenta (Opus, panel r1 #3)
})

it('🔴 la pestaña que amaneció abierta no enseña lo de ayer como «hoy» si la lectura nueva falla', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-12-31T03:00:00Z') })
  abre(['sales:view-today'])
  const tarjeta = await screen.findByTestId('ventas-de-hoy')
  await waitFor(() => expect(tarjeta.textContent).toContain('$900'))
  m.hoy = () => Promise.reject(Object.assign(new Error('x'), { response: { status: 500 } }))
  vi.setSystemTime(Date.parse('2026-12-31T15:00:00Z'))
  fireEvent(window, new Event('visibilitychange'))
  await waitFor(() => expect(tarjeta.textContent).toContain('loadFailure'), { timeout: 8000 })
  expect(tarjeta.textContent).not.toContain('$900')
}, 15_000)
