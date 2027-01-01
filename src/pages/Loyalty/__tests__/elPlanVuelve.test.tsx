// hz:39ee10e9:D2 (auditorías r7 #1 y r8 #1, #2 y #4): el plan se va o vuelve con la pantalla abierta.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, expect, it, vi } from 'vitest'
import LoyaltySettings from '../LoyaltySettings'

const m = vi.hoisted(() => ({ conPlan: false, avisar: (_: boolean) => {}, getConfig: vi.fn() }))
vi.mock('@/hooks/use-tier-feature-access', async () => {
  const { useState } = await import('react')
  return {
    useTierFeatureAccess: () => {
      const [hasAccess, setHasAccess] = useState(m.conPlan)
      const antes = m.avisar
      m.avisar = v => (antes(v), setHasAccess(v))
      return { hasAccess }
    },
  }
})
vi.mock('@/services/loyalty.service', () => ({ default: { getConfig: m.getConfig, getLoGanado: () => new Promise(() => {}) } }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/x' }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: () => {} }) }))
vi.mock('@/components/billing/FeatureGate', () => ({ FeatureGate: ({ children }: { children: React.ReactNode }) => <>{children}</> }))
vi.mock('@/components/PermissionGate', () => ({ PermissionGate: ({ children }: { children: React.ReactNode }) => <>{children}</> }))
vi.mock('@/components/PageTitleWithInfo', () => ({ PageTitleWithInfo: ({ title }: { title: string }) => <h1>{title}</h1> }))
vi.mock('@/utils/datetime', () => ({ useVenueDateTime: () => ({ venueTimezone: 'America/Mexico_City' }) }))

const CONFIG = {
  venueId: 'v1',
  pointsPerDollar: 1,
  pointsPerVisit: 0,
  redemptionRate: 0.01,
  minPointsRedeem: 100,
  pointsExpireDays: null,
  active: true,
  updatedAt: '2026-11-01T00:00:00.000Z',
}
const sinPermiso = { response: { status: 403 } }
function pintar() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <LoyaltySettings />
    </QueryClientProvider>,
  )
}
const plan = (hay: boolean) => act(() => m.avisar(hay))
const ajustes = () => screen.findByRole('heading', { level: 1 })
const puntosPorPeso = () => screen.getAllByRole('spinbutton')[0] as HTMLInputElement

beforeEach(() => {
  Object.assign(m, { conPlan: false, avisar: () => {} })
  m.getConfig.mockReset()
})

it('vuelve cuando ya se había contestado «sin permiso»: los ajustes se piden otra vez y se ven', async () => {
  m.getConfig.mockRejectedValue(sinPermiso)
  pintar()
  await waitFor(() => expect(m.getConfig).toHaveBeenCalled())
  m.getConfig.mockResolvedValue(CONFIG)
  await plan(true)
  expect(await ajustes()).toBeInTheDocument()
})

it('vuelve con esa pregunta todavía en camino: el «sin permiso» que llega tarde no cierra los ajustes', async () => {
  let llegarTarde = (_: unknown) => {}
  m.getConfig.mockReturnValueOnce(new Promise((_, no) => (llegarTarde = no))).mockResolvedValue(CONFIG)
  pintar()
  await plan(true)
  await act(async () => llegarTarde(sinPermiso))
  expect(await ajustes()).toBeInTheDocument()
})

it('se va y vuelve mientras escribía: lo escrito sigue ahí, listo para guardar', async () => {
  m.conPlan = true
  m.getConfig.mockResolvedValue(CONFIG)
  pintar()
  await ajustes()
  fireEvent.change(puntosPorPeso(), { target: { value: '2.75' } })
  m.getConfig.mockRejectedValueOnce(sinPermiso)
  await plan(false)
  await plan(true)
  await ajustes()
  expect(puntosPorPeso().value).toBe('2.75')
  expect(screen.getByRole('button', { name: 'settings.save' })).toBeEnabled()
})

it('vuelve y no se pueden leer: lo dice, no enseña los de antes', async () => {
  m.conPlan = true
  m.getConfig.mockResolvedValue(CONFIG)
  pintar()
  await ajustes()
  m.getConfig.mockRejectedValue(sinPermiso)
  await plan(false)
  await act(() => new Promise(r => setTimeout(r, 20))) // la copia de antes se suelta en cuanto nadie la mira (`gcTime: 0`)
  await plan(true)
  await waitFor(() => expect(m.getConfig).toHaveBeenCalledTimes(3))
  await waitFor(() => expect(screen.queryByRole('heading', { level: 1 })).toBeNull())
})
