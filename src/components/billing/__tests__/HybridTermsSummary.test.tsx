import { render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { HybridTermsSummary } from '../HybridCheckout'
import type { HybridTerms } from '@/services/hybridBilling.service'
vi.mock('react-i18next', async () => {
  const { default: d } = await import('@/locales/es/billing.json')
  return {
    useTranslation: () => ({
      i18n: { language: 'es' },
      t: (k: string, p: Record<string, unknown> = {}) =>
        String(k.split('.').reduce((v: any, s) => v?.[s], d) ?? k).replace(/\{\{(\w+)\}\}/g, (_, s) => String(p[s])),
    }),
  }
})
const mensual: HybridTerms = {
  currency: 'MXN',
  interval: 'MONTHLY',
  price: 578.84,
  taxIncluded: true,
  promotionCycles: null,
  renewal: { kind: 'SAME_PRICE' },
}
// Planes libres: un plan por su id se puede pagar por año; su contrato no debe decir «al mes».
it('un plan pagado por año dice «al año»', () => {
  render(<HybridTermsSummary terms={{ ...mensual, interval: 'YEARLY', price: 4990 }} />)
  expect(screen.getByText(/al año · IVA incluido/)).toBeInTheDocument()
  expect(screen.getByText('Se renueva cada año al mismo precio hasta que canceles.')).toBeInTheDocument()
  expect(screen.queryByText(/al mes|cada mes/)).not.toBeInTheDocument()
})
it('regresión: uno mensual sigue diciendo «al mes»', () => {
  render(<HybridTermsSummary terms={mensual} />)
  expect(screen.getByText(/al mes · IVA incluido/)).toBeInTheDocument()
  expect(screen.getByText('Se renueva cada mes al mismo precio hasta que canceles.')).toBeInTheDocument()
})
