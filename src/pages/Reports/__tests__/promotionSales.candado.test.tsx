/**
 * hz:4830814c:D1: con el candado «Incluido en Pro», Promociones pedía el reporte de todos modos (4 veces) y detrás del cartel se
 * leía una caja roja de error. Con el candado puesto no se pide nada.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const red = vi.hoisted(() => ({ abierto: false, leyendo: false, resuelto: false, pedidos: [] as string[], t: (k: string) => k }))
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
  useTierFeatureAccess: () => ({ hasAccess: red.abierto, isLoading: red.leyendo, isResolved: red.resuelto || !red.leyendo, requiredTier: 'PRO' }),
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

import PromotionSales from '@/pages/Reports/PromotionSales'

const pintar = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <PromotionSales />
      </MemoryRouter>
    </QueryClientProvider>,
  )

beforeEach(() => {
  red.pedidos = []
  red.leyendo = false
  red.resuelto = false
})
afterEach(cleanup)

describe('Promociones y el candado del plan', () => {
  it('🔴 con el candado puesto no pide nada', () => {
    red.abierto = false
    pintar()
    expect(red.pedidos).toEqual([])
  })

  // Recién cargada, el candado todavía no sabe: deja pasar (`hasAccess`), y sin esperar salía la petición igual.
  it('🔴 mientras el plan se está leyendo tampoco pide nada', () => {
    red.abierto = true
    red.leyendo = true
    pintar()
    expect(red.pedidos).toEqual([])
  })

  // Superadmin y sucursal demo no dependen del plan, pero otra pieza de la pantalla lo lee y `isLoading` se comparte.
  it('🔴 quien no depende del plan no espera a que alguien más termine de leerlo', () => {
    red.abierto = true
    red.leyendo = true
    red.resuelto = true
    pintar()
    expect(red.pedidos.some(url => url.includes('/reports/promotions'))).toBe(true)
  })

  it('con la función abierta pide el reporte como siempre', () => {
    red.abierto = true
    pintar()
    expect(red.pedidos.some(url => url.includes('/reports/promotions'))).toBe(true)
  })
})
