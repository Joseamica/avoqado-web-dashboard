/**
 * hz:a3cf9914:D31 (hz:abdd85a0:D1, founder «A»): «Gestionar Facturación» del aviso de prueba abre el portal de Stripe, que pone la
 * tarjeta del plan y deja cancelarlo. Su ruta pide «Gestionar Suscripciones» Y «Gestionar Métodos de Pago»: el botón pide lo mismo
 * y, sin uno de los dos, sale apagado y dice por qué (regla 1 de permissions-policy.md).
 */
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi, beforeEach } from 'vitest'

const access = { subs: true, card: true, isLoading: false }
const getBillingPortalUrl = vi.fn()

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'venue1', venue: null }) }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ staffInfo: null, allVenues: [{ id: 'venue1', role: 'ADMIN' }] }) }))
vi.mock('@/hooks/use-access', () => ({
  useAccess: () => ({
    isLoading: access.isLoading,
    can: (p: string) => (p === 'billing:subscriptions:manage' ? access.subs : p === 'billing:payment-methods:manage' ? access.card : true),
  }),
}))
vi.mock('@/services/features.service', () => ({
  getVenueFeatures: async () => [
    { active: true, endDate: new Date(Date.now() + 2 * 86_400_000).toISOString(), feature: { name: 'Inventario' } },
  ],
  getBillingPortalUrl: (...a: unknown[]) => getBillingPortalUrl(...a),
}))

import { TrialStatusBanner } from '../TrialStatusBanner'

const boton = () => screen.findByRole('button', { name: /trialBanner\.manageButton/ })

describe('TrialStatusBanner · «Gestionar Facturación» pide los dos permisos del portal', () => {
  beforeEach(() => {
    access.subs = true
    access.card = true
    access.isLoading = false
    getBillingPortalUrl.mockReset()
  })

  it('con los dos, el botón abre el portal y no hay aviso', async () => {
    getBillingPortalUrl.mockResolvedValue({ url: '#portal' })
    render(<TrialStatusBanner />)
    const b = await boton()
    expect(b).toBeEnabled()
    expect(screen.queryByText('trialBanner.needCardPermission')).toBeNull()
    await userEvent.click(b)
    await waitFor(() => expect(getBillingPortalUrl).toHaveBeenCalledWith('venue1'))
  })

  it.each([
    ['sin «Gestionar Métodos de Pago»', { card: false }],
    ['sin «Gestionar Suscripciones»', { subs: false }],
  ])('🔴 %s: apagado, con el aviso, y no abre el portal', async (_n, cambio) => {
    Object.assign(access, cambio)
    render(<TrialStatusBanner />)
    const b = await boton()
    expect(b).toBeDisabled()
    expect(screen.getByText('trialBanner.needCardPermission')).toBeInTheDocument()
    await userEvent.click(b)
    expect(getBillingPortalUrl).not.toHaveBeenCalled()
  })

  it('mientras carga el acceso no enseña el aviso', async () => {
    Object.assign(access, { card: false, isLoading: true })
    render(<TrialStatusBanner />)
    await boton()
    expect(screen.queryByText('trialBanner.needCardPermission')).toBeNull()
  })
})
