import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/api', () => ({ default: { post: vi.fn() } }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string, o?: any) => o?.defaultValue ?? k }),
}))
vi.mock('@/components/ui/select', () => import('@/test/nativeSelectShim'))

import { IssueRefundSheet } from '../IssueRefundSheet'
import type { RefundableItem } from '../refundAmount'

// hz:fadcb147:D36 — «Reabastecer existencias» decía «2x Taza $200.00» (el renglón entero) al devolver 1 de 2:
// hacía creer que regresan 2 al almacén. La fila dice lo que de verdad regresa y su importe.
const taza = (over: Partial<RefundableItem> = {}): RefundableItem => ({
  id: 'a',
  productId: 'pa',
  productName: 'Taza',
  quantity: 2,
  unitPrice: 100,
  total: 200,
  trackInventory: true,
  ...over,
})

function mount(item: RefundableItem) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <IssueRefundSheet
        venueId="v1"
        paymentId="p1"
        maxRefundable={item.total}
        methodLabel="Efectivo"
        orderItems={[item]}
        remainingSaleAmount={item.total}
        venueName="Sucursal"
        open
        onOpenChange={() => {}}
        onRefunded={() => {}}
      />
    </QueryClientProvider>,
  )
}

// El botón del pie es el último: la pestaña de arriba se llama igual.
const next = () => {
  const botones = screen.getAllByRole('button', { name: 'Reembolsar artículos' })
  return botones[botones.length - 1]
}
const menos = () => screen.getByRole('button', { name: '-' })
const atras = () => screen.getAllByRole('button')[0]

describe('IssueRefundSheet: «Reabastecer existencias» muestra lo que regresa', () => {
  it('1 de 2 ⇒ «1x Taza $100.00», no el renglón entero', async () => {
    const user = userEvent.setup()
    mount(taza())
    await user.click(screen.getByText('Taza'))
    await user.click(menos())
    await user.click(next())
    expect(screen.getByText('Seleccionar artículos para reabastecer')).toBeInTheDocument()
    expect(screen.getByText('1x')).toBeInTheDocument()
    expect(screen.getByText('$100.00')).toBeInTheDocument()
    expect(screen.queryByText('2x')).not.toBeInTheDocument()
    expect(screen.queryByText('$200.00')).not.toBeInTheDocument()
  })

  it('2 de 3 ⇒ «2x Taza $200.00»', async () => {
    const user = userEvent.setup()
    mount(taza({ quantity: 3, total: 300 }))
    await user.click(screen.getByText('Taza'))
    await user.click(menos())
    await user.click(next())
    expect(screen.getByText('2x')).toBeInTheDocument()
    expect(screen.getByText('$200.00')).toBeInTheDocument()
    expect(screen.queryByText('3x')).not.toBeInTheDocument()
  })

  it('cambia en vivo: vuelve, sube a 2 de 2 ⇒ «2x Taza $200.00»', async () => {
    const user = userEvent.setup()
    mount(taza())
    await user.click(screen.getByText('Taza'))
    await user.click(menos())
    await user.click(next())
    expect(screen.getByText('1x')).toBeInTheDocument()
    await user.click(atras())
    await user.click(screen.getByRole('button', { name: '+' }))
    await user.click(next())
    expect(screen.getByText('2x')).toBeInTheDocument()
    expect(screen.getByText('$200.00')).toBeInTheDocument()
  })

  it('con 1 de 3 ya devuelto ⇒ regresan las 2 que quedan: «2x Taza $200.00»', async () => {
    const user = userEvent.setup()
    mount(taza({ quantity: 3, total: 300, priorRefundedQty: 1, priorRefundedAmount: 100 }))
    await user.click(screen.getByText('Taza'))
    await user.click(next())
    expect(screen.getByText('2x')).toBeInTheDocument()
    expect(screen.getByText('$200.00')).toBeInTheDocument()
  })

  it('el importe es el mismo reparto del servidor: 1 de 3 de $10.00 ⇒ $3.34', async () => {
    const user = userEvent.setup()
    mount(taza({ quantity: 3, unitPrice: 3.33, total: 10 }))
    await user.click(screen.getByText('Taza'))
    await user.click(menos())
    await user.click(menos())
    await user.click(next())
    expect(screen.getByText('1x')).toBeInTheDocument()
    expect(screen.getByText('$3.34')).toBeInTheDocument()
  })
})
