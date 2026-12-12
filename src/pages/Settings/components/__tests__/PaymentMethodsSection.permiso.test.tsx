/**
 * La tarjeta del plan se administra con «Gestionar métodos de pago» (`billing:payment-methods:manage`), el MISMO nombre que piden
 * sus rutas en el SERVIDOR (hz:54570a1c:D4). Sin él: «Agregar» se ve apagado con el aviso de a quién pedírselo, y cada tarjeta no
 * trae «Predeterminada» ni «Eliminar» (antes se veían y daban 403, o pasaban con «Editar sucursal»).
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import es from '@/locales/es/billing.json'

const mockCan = vi.fn()
const TARJETAS = [
  { id: 'pm1', isDefault: true, card: { brand: 'visa', last4: '4242', exp_month: 1, exp_year: 2030 } },
  { id: 'pm2', isDefault: false, card: { brand: 'mastercard', last4: '5555', exp_month: 2, exp_year: 2031 } },
]
vi.mock('@/api', () => ({ default: { get: async () => ({ data: { data: TARJETAS } }), put: vi.fn(), delete: vi.fn() } }))
const acceso = { role: 'ADMIN' as string | null }
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: mockCan, role: acceso.role }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/components/AddPaymentMethodDialog', () => ({ AddPaymentMethodDialog: () => null }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key.split('.').reduce<any>((o, k) => o?.[k], es) ?? key }),
}))

import { PaymentMethodsSection } from '../PaymentMethodsSection'

const ADMINISTRAR = 'billing:payment-methods:manage'
const pintar = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <PaymentMethodsSection venueId="v1" />
    </QueryClientProvider>,
  )
const agregar = () => screen.getByRole('button', { name: es.paymentMethods.addButton })

describe('PaymentMethodsSection · permiso de la tarjeta del plan', () => {
  beforeEach(() => {
    mockCan.mockReset()
    acceso.role = 'ADMIN'
  })

  it('sin «Gestionar métodos de pago»: ve sus tarjetas, «Agregar» apagado con el aviso y sin acciones por tarjeta', async () => {
    mockCan.mockImplementation((p: string) => p === 'venues:manage' || p === 'billing:payment-methods:read')
    pintar()
    await screen.findAllByText(es.paymentMethods.cardEnding)
    expect(agregar()).toBeDisabled()
    expect(screen.getByText(es.paymentMethods.needManage)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: es.paymentMethods.setDefaultButton })).toBeNull()
    expect(screen.queryByRole('button', { name: es.paymentMethods.removeButton })).toBeNull()
    expect(mockCan).toHaveBeenCalledWith(ADMINISTRAR)
  })

  it('con «Gestionar métodos de pago»: «Agregar», «Predeterminada» y «Eliminar» como siempre, sin el aviso', async () => {
    mockCan.mockImplementation((p: string) => p === ADMINISTRAR || p === 'billing:payment-methods:read')
    pintar()
    await screen.findAllByText(es.paymentMethods.cardEnding)
    expect(agregar()).toBeEnabled()
    expect(screen.queryByText(es.paymentMethods.needManage)).toBeNull()
    expect(screen.getByRole('button', { name: es.paymentMethods.setDefaultButton })).toBeEnabled()
    expect(screen.getByRole('button', { name: es.paymentMethods.removeButton })).toBeEnabled()
  })

  it('mientras carga el acceso: «Agregar» espera apagado, pero sin decirle al dueño que lo pida', async () => {
    acceso.role = null
    mockCan.mockReturnValue(false)
    pintar()
    await screen.findAllByText(es.paymentMethods.cardEnding)
    expect(agregar()).toBeDisabled()
    expect(screen.queryByText(es.paymentMethods.needManage)).toBeNull()
  })
})
