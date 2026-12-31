/**
 * hz:9b2c2411:D1: en marca blanca Promociones, Historial de cocina y Asistencia a clases salían siempre con candado, porque la marca
 * blanca no conoce esos códigos. Ahí se le pregunta al SERVIDOR, y sólo su «no viene en tu plan» cierra la pantalla.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const red = vi.hoisted(() => ({ sinPlan: false, pedidos: [] as string[], t: (k: string) => k }))
vi.mock('@/api', () => {
  const pedir = async (url: string) => {
    red.pedidos.push(url)
    if (red.sinPlan) throw { response: { status: 403, data: { subscriptionRequired: true } } }
    return new Promise(() => {})
  }
  const cliente = { get: pedir, post: pedir, interceptors: { request: { use() {} }, response: { use() {} } } }
  return {
    default: cliente,
    publicApi: cliente,
    getConnectionStatus: () => ({ isOnline: true, isServerReachable: true }),
    subscribeToConnection: () => () => {},
  }
})
// Así contesta en marca blanca: «no lo tiene» a cualquier código que su configuración no conozca.
vi.mock('@/hooks/use-tier-feature-access', () => ({
  useTierFeatureAccess: () => ({ hasAccess: false, isLoading: false, isResolved: true, porMarcaBlanca: true, requiredTier: 'PRO' }),
}))
vi.mock('@/components/billing/FeatureGate', () => ({
  FeatureGate: ({ children, cerrado }: { children: ReactNode; cerrado?: boolean }) => (
    <div data-testid="candado" data-cerrado={String(cerrado)}>
      {children}
    </div>
  ),
}))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true }) }))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'v1', venueSlug: 'mi-negocio', fullBasePath: '/wl/venues/mi-negocio' }),
}))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: { id: 'v1', timezone: 'America/Mexico_City' } }) }))
vi.mock('react-i18next', async original => ({
  ...(await original<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: red.t, i18n: { language: 'es' } }),
}))

import ClassAttendance from '@/pages/Reports/ClassAttendance'
import KitchenHistory from '@/pages/Reports/KitchenHistory'
import PromotionSales from '@/pages/Reports/PromotionSales'

const PANTALLAS = [
  ['Promociones', PromotionSales, '/promotions'],
  ['Historial de cocina', KitchenHistory, '/kitchen-history'],
  ['Asistencia a clases', ClassAttendance, '/class-attendance'],
] as const

const pintar = (Pantalla: () => ReactNode) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <Pantalla />
      </MemoryRouter>
    </QueryClientProvider>,
  )
const cerrado = () => screen.getByTestId('candado').getAttribute('data-cerrado')

beforeEach(() => {
  red.pedidos = []
  red.sinPlan = false
})
afterEach(cleanup)

describe.each(PANTALLAS)('%s en marca blanca', (_nombre, Pantalla, ruta) => {
  it('🔴 sin un «no» del SERVIDOR va abierta y pide su reporte', async () => {
    pintar(Pantalla)
    await waitFor(() => expect(red.pedidos.some(url => url.includes(ruta))).toBe(true))
    expect(cerrado()).toBe('false')
  })

  it('🔴 si el SERVIDOR dice que no viene en el plan, sale el candado', async () => {
    red.sinPlan = true
    pintar(Pantalla)
    await waitFor(() => expect(cerrado()).toBe('true'))
  })
})
