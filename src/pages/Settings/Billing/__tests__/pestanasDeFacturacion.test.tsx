/** hz:11b514ad:D1: «Plan y facturación» se abre por permiso; cada pestaña, por el suyo; «Tokens IA», sólo ADMIN/DUEÑO. */
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ permisos: [] as string[], role: 'MANAGER', isLoading: false }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ fullBasePath: '/venues/demo', venueId: 'v1' }) }))
vi.mock('@/hooks/use-access', () => ({
  useAccess: () => ({
    can: (p: string) => h.permisos.includes(p),
    role: h.role,
    isLoading: h.isLoading,
    isWhiteLabelEnabled: false,
    canFeature: () => true,
  }),
}))
vi.mock('@/hooks/use-tier-feature-access', () => ({ useVenueTier: () => ({ hasFeatureAccess: () => true }) }))
vi.mock('@/hooks/useWhiteLabelConfig', () => ({ useWhiteLabelConfig: () => ({ isWhiteLabelEnabled: false }) }))
vi.mock('@/hooks/use-work-orders', () => ({ useEncargosEnElMenu: () => ({ ofrecidos: false, enElMenu: false }) }))

import BillingLayout from '../BillingLayout'
import { PrimeraPestanaDeFacturacion } from '../pestanasDeFacturacion'
import SettingsLayout from '../../SettingsLayout'

function DondeQuedo() {
  return <p data-testid="donde">{useLocation().pathname}</p>
}
const TODOS = ['billing:read', 'billing:subscriptions:read', 'billing:history:read', 'billing:payment-methods:read', 'billing:tokens:read']

function pestanas() {
  render(
    <MemoryRouter initialEntries={['/venues/demo/settings/billing']}>
      <Routes>
        <Route path="/venues/demo/settings/billing" element={<BillingLayout />}>
          <Route index element={<PrimeraPestanaDeFacturacion />} />
          <Route path=":pestana" element={<DondeQuedo />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  )
  return screen.queryAllByRole('link').map(a => a.getAttribute('href'))
}
const enlaceDelMenu = () => {
  render(
    <MemoryRouter>
      <SettingsLayout />
    </MemoryRouter>,
  )
  return document.querySelector('[data-tour="settings-nav-billing"]')
}

beforeEach(() => {
  h.isLoading = false
})

describe('Plan y facturación por permiso (hz:11b514ad:D1)', () => {
  it('mientras cargan los permisos, la ruta índice no salta a ninguna pestaña (Codex código r2 #2)', () => {
    h.role = 'OWNER'
    h.permisos = []
    h.isLoading = true
    pestanas()
    expect(screen.queryByTestId('donde')).not.toBeInTheDocument()
  })

  it('🔴 GERENTE con «Ver suscripciones»: ve el menú y sólo la pestaña del plan', () => {
    h.role = 'MANAGER'
    h.permisos = ['billing:read', 'billing:subscriptions:read', 'venues:read', 'features:read']
    expect(pestanas()).toEqual(['/venues/demo/settings/billing/subscriptions'])
    expect(screen.getByTestId('donde')).toHaveTextContent('/venues/demo/settings/billing/subscriptions')
  })

  it('GERENTE con «Ver historial» sin «Ver suscripciones»: entra directo al historial', () => {
    h.role = 'MANAGER'
    h.permisos = ['billing:read', 'billing:history:read']
    expect(pestanas()).toEqual(['/venues/demo/settings/billing/history'])
    expect(screen.getByTestId('donde')).toHaveTextContent('/venues/demo/settings/billing/history')
  })

  it('GERENTE con todos los «Ver…»: nunca ve «Tokens IA» (su SERVIDOR pide el puesto)', () => {
    h.role = 'MANAGER'
    h.permisos = TODOS
    expect(pestanas()).toEqual([
      '/venues/demo/settings/billing/subscriptions',
      '/venues/demo/settings/billing/history',
      '/venues/demo/settings/billing/payment-methods',
    ])
  })

  it('el DUEÑO sigue viendo las cuatro', () => {
    h.role = 'OWNER'
    h.permisos = TODOS
    expect(pestanas()).toHaveLength(4)
  })

  it('el menú: GERENTE con «Ver suscripciones» lo ve; sin ningún «Ver…», no; con sólo «Ver Tokens IA», tampoco', () => {
    h.role = 'MANAGER'
    h.permisos = ['billing:read', 'billing:subscriptions:read']
    expect(enlaceDelMenu()).not.toBeNull()
    document.body.innerHTML = ''

    h.permisos = ['venues:read']
    expect(enlaceDelMenu()).toBeNull()
    document.body.innerHTML = ''

    h.permisos = ['billing:read', 'billing:tokens:read']
    expect(enlaceDelMenu()).toBeNull()
  })

  it('el DUEÑO sigue viendo el menú', () => {
    h.role = 'OWNER'
    h.permisos = TODOS
    expect(enlaceDelMenu()).not.toBeNull()
  })
})
