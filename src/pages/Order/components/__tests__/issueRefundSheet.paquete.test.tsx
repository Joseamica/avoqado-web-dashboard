/**
 * hz:433063d4:D18 · La devolución por renglones de siempre no ofrece el renglón del paquete (su dinero está apartado: sólo «Devolver
 * paquete» lo devuelve) y lo dice; «Otro importe» (sin producto y sin paquete) se sigue ofreciendo. Sin paquete, la hoja no cambia.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import i18next from 'i18next'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import paymentEs from '@/locales/es/payment.json'
import commonEs from '@/locales/es/common.json'

vi.mock('@/api', () => ({ default: { post: vi.fn() } }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/components/ui/select', () => import('@/test/nativeSelectShim'))
vi.mock('react-i18next', async () => {
  const { default: i18n } = await import('i18next')
  return { useTranslation: (ns = 'common') => ({ t: i18n.getFixedT(null, ns) }) }
})

import { IssueRefundSheet } from '@/pages/Payment/IssueRefundSheet'
import { refundableItemsFromOrder, type RefundableItem } from '@/pages/Payment/refundAmount'

const renglon = (r: Partial<RefundableItem> & { id: string }): RefundableItem => ({
  productId: null,
  productName: null,
  quantity: 1,
  unitPrice: 100,
  total: 100,
  priorRefundedQty: 0,
  priorRefundedAmount: 0,
  ...r,
})
const PAQUETE = renglon({ id: 'oi-pack', productName: 'Paquete 10 clases', unitPrice: 1000, total: 1000, creditPackId: 'cp1' })
const SHAKE = renglon({ id: 'oi-shake', productId: 'p-shake', productName: 'Shake de fresa' })
const OTRO_IMPORTE = renglon({ id: 'oi-libre', unitPrice: 50, total: 50 })

const abrir = (orderItems: RefundableItem[]) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <IssueRefundSheet
        venueId="v1"
        paymentId="p1"
        maxRefundable={1150}
        methodLabel="Efectivo"
        orderItems={orderItems}
        remainingSaleAmount={1150}
        open
        onOpenChange={() => {}}
        onRefunded={() => {}}
      />
    </QueryClientProvider>,
  )

describe('IssueRefundSheet · renglón del paquete', () => {
  beforeAll(async () => {
    await i18next.init({ lng: 'es', resources: { es: { payment: paymentEs, common: commonEs } }, interpolation: { escapeValue: false } })
  })

  it('por renglones no ofrece el paquete y dice «Lo del paquete se devuelve con «Devolver paquete»»', () => {
    abrir([PAQUETE, SHAKE])
    expect(screen.getByText('Lo del paquete se devuelve en la venta, con «Devolver paquete»')).toBeInTheDocument()
    expect(screen.queryByText('Paquete 10 clases')).not.toBeInTheDocument()
    expect(screen.getByText('Shake de fresa')).toBeInTheDocument()
    expect(screen.getAllByRole('checkbox')).toHaveLength(1)
  })

  it('«Otro importe» se sigue ofreciendo', () => {
    abrir([PAQUETE, OTRO_IMPORTE])
    expect(screen.getByText('Importe personalizado')).toBeInTheDocument()
    expect(screen.getAllByRole('checkbox')).toHaveLength(1)
  })

  it('un folio sólo con el paquete: la pestaña de productos no se puede usar y abre en «por importe», con la misma nota', () => {
    abrir([PAQUETE])
    expect(screen.getByRole('button', { name: 'Reembolsar productos' })).toBeDisabled()
    expect(screen.getByRole('textbox')).toBeInTheDocument()
    expect(screen.getByText('Lo del paquete se devuelve en la venta, con «Devolver paquete»')).toBeInTheDocument()
  })

  it('refundableItemsFromOrder conserva creditPackId', () => {
    const items = refundableItemsFromOrder(
      [
        {
          id: 'oi-pack',
          productId: null,
          productName: 'Paquete 10 clases',
          quantity: 1,
          unitPrice: '1000',
          total: '1000',
          creditPackId: 'cp1',
        },
        { id: 'oi-shake', productId: 'p-shake', productName: 'Shake', quantity: 1, unitPrice: '100', total: '100' },
      ],
      [],
    )
    expect(items.map(i => i.creditPackId)).toEqual(['cp1', null])
  })

  it('regresión · sin paquete: todos los renglones se ofrecen y no sale la nota', () => {
    abrir([SHAKE, OTRO_IMPORTE])
    expect(screen.queryByText('Lo del paquete se devuelve en la venta, con «Devolver paquete»')).not.toBeInTheDocument()
    expect(screen.getAllByRole('checkbox')).toHaveLength(2)
  })
})
