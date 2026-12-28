/** hz:3d4be3d8:D3: en la lista y en la ficha se lee dónde se pone solo cada descuento. Antes un «Automático» no decía dónde. */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import i18next from 'i18next'
import type { ReactNode } from 'react'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'

import comunes from '@/locales/es/common.json'
import es from '@/locales/es/promotions.json'

const svc = vi.hoisted(() => ({ getDiscounts: vi.fn(), getDiscount: vi.fn() }))

vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/utils/datetime', async orig => ({
  ...(await orig<typeof import('@/utils/datetime')>()),
  useVenueDateTime: () => ({ venueTimezone: 'America/Mexico_City' }),
}))
vi.mock('@/context/BreadcrumbContext', () => ({ useBreadcrumb: () => ({ setCustomSegment: vi.fn(), clearCustomSegment: vi.fn() }) }))
vi.mock('@/components/PermissionGate', () => ({ PermissionGate: () => null }))
vi.mock('@/components/billing/FeatureGate', () => ({ FeatureGate: ({ children }: { children: ReactNode }) => children }))
vi.mock('../components/DiscountWizard', () => ({ DiscountWizard: () => null }))
vi.mock('../hooks/useDiscountFormData', () => ({
  useDiscountFormData: () => ({ productOptions: [], categoryOptions: [], customerGroupOptions: [], dayOptions: [] }),
}))
vi.mock('@/services/discount.service', () => ({ default: svc }))

import Discounts from '../Discounts'
import DiscountDetail from '../Discounts/DiscountDetail'

const i18n = i18next.createInstance()
i18n.use(initReactI18next).init({
  lng: 'es',
  ns: ['promotions', 'common'],
  defaultNS: 'common',
  resources: { es: { promotions: es, common: comunes } },
  interpolation: { escapeValue: false },
})

const pintar = (ruta: string) =>
  render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[ruta]}>
          <Routes>
            <Route path="/" element={<Discounts />} />
            <Route path="/:discountId" element={<DiscountDetail />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </I18nextProvider>,
  )

const descuento = (name: string, donde: { autoApplyInPos?: boolean; isAutomatic: boolean }) => ({
  id: name,
  name,
  type: 'PERCENTAGE',
  value: 20,
  scope: 'ITEM',
  active: true,
  priority: 0,
  currentUses: 0,
  ...donde,
})

const CASOS = [
  [descuento('En las dos', { autoApplyInPos: true, isAutomatic: true }), 'Caja · Tienda en línea'],
  [descuento('En la caja', { autoApplyInPos: true, isAutomatic: false }), 'Caja'],
  // Uno de antes, contra un SERVIDOR que todavía no manda `autoApplyInPos`.
  [descuento('En línea', { isAutomatic: true }), 'Tienda en línea'],
  [descuento('En ninguna', { autoApplyInPos: false, isAutomatic: false }), null],
] as const

afterEach(cleanup)

it('la lista marca dónde se pone solo cada uno, y no marca al que escoge el equipo', async () => {
  svc.getDiscounts.mockResolvedValue({ data: CASOS.map(([d]) => d), meta: { totalCount: CASOS.length } })
  pintar('/')
  for (const [d, donde] of CASOS) {
    const fila = (await screen.findByText(d.name)).closest('tr')!
    if (donde) expect(within(fila).getByText(`Se pone solo: ${donde}`)).toBeInTheDocument()
    else expect(within(fila).queryByText(/Se pone solo/)).toBeNull()
  }
})

it.each(CASOS)('la ficha lo dice: $name', async (d, donde) => {
  svc.getDiscount.mockResolvedValue(d)
  pintar(`/${encodeURIComponent(d.id)}`)
  fireEvent.click(await screen.findByRole('button', { name: es.discounts.detail.tabs.config }))
  const pregunta = await screen.findByText('¿Dónde se pone solo?')
  expect(pregunta.parentElement).toHaveTextContent(donde ?? 'En ningún lado')
})
