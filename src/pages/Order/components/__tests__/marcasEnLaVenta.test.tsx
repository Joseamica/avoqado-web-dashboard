/**
 * hz:8c329ffe:D3 · En el detalle de una venta, la marca de la tarjeta se lee como la dice una persona («American Express»,
 * «Otra»), y un pago sin marca dice su método en español, nunca el código. Con las traducciones reales de es.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeAll, describe, expect, it, vi } from 'vitest'

import i18n from '@/i18n'
import type { Order } from '@/types'

vi.mock('@/api', () => ({ default: { post: async () => ({ data: {} }) } }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true }) }))
vi.mock('@/hooks/use-tier-feature-access', () => ({ useTierFeatureAccess: () => ({ hasAccess: false }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/demo' }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: () => {} }) }))
vi.mock('@/pages/Cfdi/components/faltaParaFacturar', () => ({ useFaltaParaFacturar: () => null }))
vi.mock('@/pages/Cfdi/components/FaltaParaFacturarDialog', () => ({ FaltaParaFacturarDialog: () => null }))
vi.mock('@/pages/Cfdi/components/IssueCfdiDialog', () => ({ IssueCfdiDialog: () => null }))

import { OrderActionsSheet } from '../OrderActionsSheet'
import { ActivitySection } from '../sections/ActivitySection'
import { PaymentsSection } from '../sections/PaymentsSection'

const pago = (id: string, over: Record<string, unknown>) => ({
  id,
  amount: '100',
  tipAmount: '0',
  method: 'CREDIT_CARD',
  status: 'COMPLETED',
  createdAt: '2026-12-26T18:00:00.000Z',
  ...over,
})

const venta = {
  id: 'o1',
  status: 'COMPLETED',
  paymentStatus: 'PAID',
  remainingBalance: 0,
  createdAt: '2026-12-26T17:00:00.000Z',
  items: [],
  payments: [
    pago('p1', { cardBrand: 'AMERICAN_EXPRESS', maskedPan: '**** 1234' }),
    pago('p2', { cardBrand: 'OTHER' }),
    pago('p3', { method: 'DEBIT_CARD' }),
    pago('p4', { method: 'CASH' }),
  ],
} as unknown as Order

const pintar = (ui: React.ReactElement) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  )

beforeAll(() => i18n.changeLanguage('es'))

describe('marcas y métodos en el detalle de la venta', () => {
  it('«Pagos»', () => {
    pintar(<PaymentsSection order={venta} venueTimezone="America/Mexico_City" />)

    for (const texto of ['American Express ····1234', 'Otra', 'Tarjeta de Débito', 'Efectivo']) {
      expect(screen.getByText(texto)).toBeInTheDocument()
    }
  })

  it('«Actividad»', () => {
    pintar(<ActivitySection order={venta} venueTimezone="America/Mexico_City" />)

    const texto = document.body.textContent
    for (const nombre of ['American Express', 'Otra', 'Tarjeta de Débito', 'Efectivo']) expect(texto).toContain(nombre)
    expect(texto).not.toMatch(/AMERICAN_EXPRESS|OTHER|DEBIT_CARD|CASH/)
  })

  it('⋯ → elegir a qué pago', () => {
    pintar(<OrderActionsSheet order={venta} open onOpenChange={() => {}} fullBasePath="/venues/demo" />)
    fireEvent.click(screen.getByRole('button', { name: i18n.t('orders:drawer.actions.viewTransaction') }))

    const botones = screen.getAllByRole('button').map(b => b.textContent)
    for (const nombre of ['American Express', 'Otra', 'Tarjeta de Débito', 'Efectivo']) {
      expect(botones.some(texto => texto?.startsWith(nombre))).toBe(true)
    }
  })
})
