/**
 * hz:1931f580:D1: con el candado «Incluido en Pro», Saldo Disponible pedía el saldo de todos modos y detrás del cartel se leía
 * «No tienes permiso para ver esta información». Con el candado puesto no se pide nada.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const red = vi.hoisted(() => ({ abierto: false, leyendo: false, pedidos: [] as string[], pregunta: [] as unknown[], t: (k: string) => k }))
vi.mock('@/api', () => {
  const pedir = async (url: string) => {
    red.pedidos.push(url)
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
vi.mock('@/hooks/use-tier-feature-access', () => ({
  useTierFeatureAccess: (...pregunta: unknown[]) => {
    red.pregunta = pregunta
    return { hasAccess: red.abierto, isLoading: red.leyendo, isResolved: !red.leyendo, requiredTier: 'PRO' }
  },
}))
// El candado de verdad tiene su propia prueba; aquí sólo importa qué se monta detrás.
vi.mock('@/components/billing/FeatureGate', () => ({ FeatureGate: ({ children }: { children: ReactNode }) => <>{children}</> }))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'v1', venueSlug: 'mi-negocio', fullBasePath: '/venues/mi-negocio' }),
}))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: { id: 'v1', timezone: 'America/Mexico_City' } }) }))
vi.mock('react-i18next', async original => ({
  ...(await original<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: red.t, i18n: { language: 'es' } }),
}))

import AvailableBalance from '@/pages/AvailableBalance/AvailableBalance'

const pintar = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <AvailableBalance />
      </MemoryRouter>
    </QueryClientProvider>,
  )

beforeEach(() => {
  red.pedidos = []
  red.leyendo = false
})
afterEach(cleanup)

describe('Saldo Disponible y el candado del plan', () => {
  it('🔴 con el candado puesto no pide nada', () => {
    red.abierto = false
    pintar()
    expect(red.pedidos).toEqual([])
  })

  // Recién cargada, el candado todavía no sabe: deja pasar (`hasAccess`), y sin esperar salían las peticiones igual.
  it('🔴 mientras el plan se está leyendo tampoco pide nada', () => {
    red.abierto = true
    red.leyendo = true
    pintar()
    expect(red.pedidos).toEqual([])
  })

  it('con la función abierta pide el saldo como siempre', () => {
    red.abierto = true
    pintar()
    expect(red.pedidos.some(url => url.includes('/available-balance'))).toBe(true)
    // En marca blanca se prende aparte de los Reportes (hz:9b2c2411:D2).
    expect(red.pregunta).toEqual(['ADVANCED_REPORTS', undefined, 'AVOQADO_BALANCE'])
  })
})
