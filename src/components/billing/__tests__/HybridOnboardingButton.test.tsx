import { render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const getPublicBasicPlan = vi.fn()
const offers = vi.fn()
vi.mock('@/services/hybridBilling.service', () => ({
  getPublicBasicPlan: (...a: unknown[]) => getPublicBasicPlan(...a),
  hybridBilling: { offers: (...a: unknown[]) => offers(...a) },
}))
vi.mock('../HybridCheckout', () => ({ HybridCheckout: () => <div data-testid="checkout" /> }))
vi.mock('@/components/ui/full-screen-modal', () => ({
  FullScreenModal: ({ open, children }: any) => (open ? <div data-testid="modal">{children}</div> : null),
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))

import { HybridOnboardingButton } from '../HybridOnboardingButton'

beforeEach(() => {
  localStorage.clear()
  getPublicBasicPlan.mockReset()
  offers.mockReset()
  offers.mockResolvedValue({ items: [{ id: 'o1' }], total: 1 })
})

describe('HybridOnboardingButton — recomendación hybridOffer', () => {
  it('slug del Básico: NO abre la compra inmediata', async () => {
    getPublicBasicPlan.mockResolvedValue({ slug: 'plan-basico' })
    render(<HybridOnboardingButton venueId="v1" initialSlug="plan-basico" onNext={() => {}} />)
    await waitFor(() => expect(getPublicBasicPlan).toHaveBeenCalled())
    await new Promise(r => setTimeout(r, 20))
    expect(screen.queryByTestId('modal')).not.toBeInTheDocument()
  })

  it('regresión: otro slug abre la compra como hoy', async () => {
    getPublicBasicPlan.mockResolvedValue({ slug: 'plan-basico' })
    render(<HybridOnboardingButton venueId="v1" initialSlug="paquete-x" onNext={() => {}} />)
    await waitFor(() => expect(screen.getByTestId('modal')).toBeInTheDocument())
  })

  it('regresión: si el Básico no responde, otro slug abre igual (un error nunca bloquea)', async () => {
    getPublicBasicPlan.mockRejectedValue(new Error('x'))
    render(<HybridOnboardingButton venueId="v1" initialSlug="paquete-x" onNext={() => {}} />)
    await waitFor(() => expect(screen.getByTestId('modal')).toBeInTheDocument())
  })

  it('sin recomendación no abre ni pide el Básico', async () => {
    render(<HybridOnboardingButton venueId="v1" onNext={() => {}} />)
    expect(getPublicBasicPlan).not.toHaveBeenCalled()
    expect(screen.queryByTestId('modal')).not.toBeInTheDocument()
  })
})

describe('HybridOnboardingButton — «Ver ofertas y funciones» sólo si hay algo que ver', () => {
  const abrir = () => screen.queryByRole('button', { name: 'hybrid.open' })

  it('con ofertas publicadas el enlace se ve', async () => {
    render(<HybridOnboardingButton venueId="v1" onNext={() => {}} />)
    expect(await screen.findByRole('button', { name: 'hybrid.open' })).toBeInTheDocument()
  })

  it('lista vacía: no hay enlace', async () => {
    offers.mockResolvedValue({ items: [], total: 0 })
    render(<HybridOnboardingButton venueId="v1" onNext={() => {}} />)
    await waitFor(() => expect(offers).toHaveBeenCalled())
    await new Promise(r => setTimeout(r, 20))
    expect(abrir()).not.toBeInTheDocument()
  })

  it('lista que no cargó: no hay enlace', async () => {
    offers.mockRejectedValue(new Error('x'))
    render(<HybridOnboardingButton venueId="v1" onNext={() => {}} />)
    await waitFor(() => expect(offers).toHaveBeenCalled())
    await new Promise(r => setTimeout(r, 20))
    expect(abrir()).not.toBeInTheDocument()
  })

  it('mientras carga: no se pinta (sin parpadeo)', () => {
    offers.mockReturnValue(new Promise(() => {}))
    render(<HybridOnboardingButton venueId="v1" onNext={() => {}} />)
    expect(abrir()).not.toBeInTheDocument()
  })

  it('lista vacía pero con un intento de compra sin cerrar: el enlace sigue para retomarlo', async () => {
    offers.mockResolvedValue({ items: [], total: 0 })
    // setup.ts sustituye localStorage por stubs de vi.fn(): se lee con getItem, no se guarda con setItem.
    vi.mocked(localStorage.getItem).mockImplementation(key =>
      key === 'avq_hybrid_attempt_v1:v1' ? JSON.stringify({ id: 'p1', clientKey: 'k1' }) : null,
    )
    render(<HybridOnboardingButton venueId="v1" onNext={() => {}} />)
    expect(await screen.findByRole('button', { name: 'hybrid.open' })).toBeInTheDocument()
  })
})
