/** Al abrir, el resumen llega después de pintar «Cuentas»: la 2.ª y la 3.ª quedaban escondidas aunque el menú decía «3 cuentas» (na86e4ce). */
import { render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'

vi.mock('@/services/paymentProvider.service', () => ({ paymentProviderAPI: {} }))
import { MerchantStep } from '../wizard-steps/MerchantStep'

const cuenta = (n: number) => ({ mode: 'existing', merchantId: `acc-${n}`, merchant: { id: `acc-${n}`, displayName: `Cuenta ${n}` } })
const paso = (merchants: any) => (
  <MerchantStep
    state={{ merchants } as any}
    dispatch={() => {}}
    allMerchants={[]}
    existingSummary={null}
    context={{ organizationId: 'org-1' } as any}
    onMerchantsRefresh={() => {}}
  />
)

it('enseña la 2.ª y la 3.ª cuenta aunque lleguen después de abrir', () => {
  const { rerender } = render(paso({ primary: null, secondary: null, tertiary: null }))
  expect(screen.queryByText('Cuenta 2')).toBeNull()
  rerender(paso({ primary: cuenta(1), secondary: cuenta(2), tertiary: cuenta(3) }))
  expect(screen.getByText('Cuenta 2')).toBeInTheDocument()
  expect(screen.getByText('Cuenta 3')).toBeInTheDocument()
})
