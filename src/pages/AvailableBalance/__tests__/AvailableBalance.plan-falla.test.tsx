/**
 * hz:1931f580:D1: Saldo Disponible espera sólo la PRIMERA lectura del plan. Con el gancho de verdad: releer un plan que falló
 * regresa la consulta a «cargando», y eso no puede cerrar la pantalla (se perdía lo que se estaba capturando).
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, render, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const red = vi.hoisted(() => ({
  plan: 'cuelga' as 'cuelga' | 'falla',
  rol: 'OWNER',
  sucursal: 'v1',
  pedidos: [] as string[],
  t: (k: string) => k,
}))
vi.mock('@/api', () => {
  const pedir = async (url: string) => {
    red.pedidos.push(url)
    if (url.includes('plan-tier') && red.plan === 'falla') throw new Error('500')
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
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ canFeature: () => false, role: red.rol, isWhiteLabelEnabled: false }) }))
vi.mock('@/hooks/usePlanOffer', () => ({ usePlanQueAbre: () => () => undefined }))
vi.mock('@/components/billing/FeatureGate', () => ({ FeatureGate: ({ children }: { children: ReactNode }) => <>{children}</> }))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({
    venueId: red.sucursal,
    venueSlug: 'mi-negocio',
    fullBasePath: '/venues/mi-negocio',
    venue: { status: 'ACTIVE' },
  }),
}))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: { id: 'v1', timezone: 'America/Mexico_City' } }) }))
vi.mock('react-i18next', async original => ({
  ...(await original<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: red.t, i18n: { language: 'es' } }),
}))

import { planTierQueryKey } from '@/hooks/use-tier-feature-access'
import AvailableBalance from '@/pages/AvailableBalance/AvailableBalance'

const saldo = () => red.pedidos.filter(url => url.includes('/available-balance'))
const nuevo = () => new QueryClient({ defaultOptions: { queries: { retry: false } } })
const arbol = (client: QueryClient) => (
  <QueryClientProvider client={client}>
    <MemoryRouter>
      <AvailableBalance />
    </MemoryRouter>
  </QueryClientProvider>
)
const pintar = (client: QueryClient) => render(arbol(client))

beforeEach(() => {
  red.pedidos = []
  red.plan = 'cuelga'
  red.rol = 'OWNER'
  red.sucursal = 'v1'
})
afterEach(cleanup)

describe('Saldo Disponible mientras se lee el plan', () => {
  it('la primera lectura todavía en camino: no pide el saldo', () => {
    pintar(nuevo())
    expect(saldo()).toEqual([])
  })

  it('🔴 si el plan falla y luego se relee, la pantalla abierta no se desmonta', async () => {
    red.plan = 'falla'
    const client = nuevo()
    const { container } = pintar(client)
    await waitFor(() => expect(saldo().length).toBeGreaterThan(0))
    const abierta = container.firstElementChild!
    red.plan = 'cuelga'
    // TanStack avisa en el siguiente turno del reloj: sin esperarlo, se mira la pantalla antes de que React repinte.
    await act(async () => {
      void client.refetchQueries({ queryKey: planTierQueryKey('v1') })
      await new Promise(listo => setTimeout(listo, 20))
    })
    expect(client.getQueryState(planTierQueryKey('v1'))?.fetchStatus).toBe('fetching')
    expect(abierta.isConnected).toBe(true)
  })

  it('🔴 el superadmin no espera la lectura del plan que hace otra pieza de la pantalla', () => {
    red.rol = 'SUPERADMIN'
    const client = nuevo()
    void client.prefetchQuery({ queryKey: planTierQueryKey('v1'), queryFn: () => new Promise(() => {}) })
    pintar(client)
    expect(saldo().length).toBeGreaterThan(0)
  })

  it('al cambiar de sucursal vuelve a esperar el plan de la nueva', async () => {
    red.plan = 'falla'
    const client = nuevo()
    const { rerender } = pintar(client)
    await waitFor(() => expect(saldo().length).toBeGreaterThan(0))
    red.plan = 'cuelga'
    red.sucursal = 'v2'
    rerender(arbol(client))
    expect(saldo().filter(url => url.includes('/v2/'))).toEqual([])
  })
})
