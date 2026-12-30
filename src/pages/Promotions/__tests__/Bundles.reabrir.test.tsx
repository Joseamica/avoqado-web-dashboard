import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { expect, it, vi } from 'vitest'

import type { Promotion } from '@/types/promotion'
import Bundles from '../Bundles'

const svc = vi.hoisted(() => ({ getPromotions: vi.fn(), publishPromotion: vi.fn(), editor: vi.fn(), contesta: '2026-12-30T12:00Z' }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'es' } }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true }) }))
vi.mock('@/hooks/use-tier-feature-access', () => ({ useTierFeatureAccess: () => ({ hasAccess: true }) }))
vi.mock('@/hooks/usePromotionCreationTour', () => ({ usePromotionCreationTour: () => ({ start: vi.fn() }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/components/billing/FeatureGate', () => ({ FeatureGate: ({ children }: { children: ReactNode }) => children }))
vi.mock('@/components/PermissionGate', () => ({ PermissionGate: () => null }))
vi.mock('@/components/PageTitleWithInfo', () => ({ PageTitleWithInfo: () => null }))
vi.mock('@/components/onboarding/TourDiscoveryBanner', () => ({ TourDiscoveryBanner: () => null }))
vi.mock('@/components/filters', () => ({ CheckboxFilterContent: () => null, FilterPill: () => null }))
vi.mock('@/components/data-table', () => ({
  default: ({ data, columns }: any) => data.map((p: Promotion) => <div key={p.id}>{columns.at(-1).cell({ row: { original: p } })}</div>),
}))
vi.mock('@/services/promotion.service', () => ({ default: svc }))
vi.mock('../components/PanelSettingsCard', () => ({ PanelSettingsCard: () => null }))
vi.mock('../components/BundleEditor', () => ({
  BundleEditor: (props: any) => {
    svc.editor(props)
    return props.open ? <button onClick={() => props.onSaved({ ...props.editPromotion, updatedAt: svc.contesta })}>guardar</button> : null
  },
}))

// hz:15ec4b14:D17 — el SERVIDOR no guarda encima de una versión vieja: con la lista sin refrescar, el dueño se estorbaba solo.
it('🔴 al publicar o guardar y volver a abrir, se edita la versión nueva aunque la lista no se haya refrescado', async () => {
  const user = userEvent.setup()
  const promo = { id: 'p1', name: '2x1', status: 'DRAFT', pricingMode: 'PER_UNIT', price: 0, updatedAt: '2026-12-30T10:00Z' }
  svc.getPromotions.mockResolvedValueOnce({ data: [promo], meta: {} }).mockReturnValue(new Promise(() => {})) // el refresco no llega
  svc.publishPromotion.mockResolvedValue({ ...promo, status: 'PUBLISHED', updatedAt: '2026-12-30T11:00Z' })
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Bundles />
    </QueryClientProvider>,
  )
  const elegir = async (accion: string) => {
    await user.click(await screen.findByRole('button'))
    await user.click(await screen.findByText(`bundles.actions.${accion}`))
  }
  const abierta = () => svc.editor.mock.lastCall![0]

  await elegir('publish')
  await waitFor(() => expect(svc.getPromotions).toHaveBeenCalledTimes(2))
  await elegir('edit')
  expect(abierta()).toMatchObject({ open: true, editPromotion: { status: 'PUBLISHED', updatedAt: '2026-12-30T11:00Z' } })

  await user.click(screen.getByText('guardar'))
  await elegir('edit')
  expect(abierta()).toMatchObject({ open: true, editPromotion: { updatedAt: '2026-12-30T12:00Z' } })

  // Una respuesta que se había perdido y llega tarde no regresa la lista a lo de antes.
  svc.contesta = '2026-12-30T10:30Z'
  await user.click(screen.getByText('guardar'))
  await elegir('edit')
  expect(abierta()).toMatchObject({ open: true, editPromotion: { updatedAt: '2026-12-30T12:00Z' } })
})

it('🔴 una lista que venía en camino desde antes de guardar no pisa lo guardado', async () => {
  const user = userEvent.setup()
  const promo = { id: 'p1', name: '2x1', status: 'DRAFT', pricingMode: 'PER_UNIT', price: 0, updatedAt: '2026-12-30T10:00Z' }
  const cliente = new QueryClient()
  let llega!: (lista: unknown) => void
  cliente.setQueryData(['promotions', 'v1', ['PUBLISHED']], { data: [promo], meta: {} })
  void cliente.fetchQuery({ queryKey: ['promotions', 'v1', ['PUBLISHED']], queryFn: () => new Promise(r => (llega = r)) }).catch(() => {})
  svc.getPromotions.mockReset().mockResolvedValue({ data: [promo], meta: {} })
  svc.publishPromotion.mockResolvedValue({ ...promo, status: 'PUBLISHED', updatedAt: '2026-12-30T11:00Z' })
  render(
    <QueryClientProvider client={cliente}>
      <Bundles />
    </QueryClientProvider>,
  )
  await user.click(await screen.findByRole('button'))
  await user.click(await screen.findByText('bundles.actions.publish'))
  await waitFor(() => expect(svc.getPromotions).toHaveBeenCalledTimes(2))
  llega({ data: [promo], meta: {} })
  await new Promise(r => setTimeout(r, 20))
  expect(cliente.getQueryData(['promotions', 'v1', ['PUBLISHED']])).toMatchObject({ data: [{ updatedAt: '2026-12-30T11:00Z' }] })
})
