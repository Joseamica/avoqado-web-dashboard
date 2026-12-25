/**
 * hz:866db0a4:D3 · «1,200» en la ventana de reembolso se leía como 1.2: se anotaba un reembolso de $1.20 y el botón sólo decía
 * «Reembolsar», así que nadie lo notaba. El importe que se compara con el máximo, el que dice el botón y el que se manda son el mismo.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const post = vi.hoisted(() => vi.fn())
const toast = vi.hoisted(() => vi.fn())
vi.mock('@/api', () => ({ default: { post, get: async () => ({ data: {} }) } }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/components/ui/select', () => import('@/test/nativeSelectShim'))

import { IssueRefundSheet } from '../IssueRefundSheet'

const ILEGIBLE = 'Escribe el importe con números, por ejemplo 1200 o 1,200.50'

function montar(props: Partial<React.ComponentProps<typeof IssueRefundSheet>> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <IssueRefundSheet
        venueId="v1"
        paymentId="p1"
        maxRefundable={5000}
        methodLabel="Efectivo"
        open
        onOpenChange={() => {}}
        onRefunded={() => {}}
        {...props}
      />
    </QueryClientProvider>,
  )
  return userEvent.setup()
}

async function escribir(user: ReturnType<typeof userEvent.setup>, monto: string) {
  await user.type(screen.getByRole('textbox'), monto)
  await user.selectOptions(screen.getByRole('combobox'), 'OTHER')
}

describe('IssueRefundSheet — el importe escrito', () => {
  beforeEach(() => {
    post.mockReset().mockResolvedValue({ data: { success: true } })
    toast.mockReset()
  })

  it.each([
    ['1,200', 120000, 'Reembolsar $1,200.00'],
    ['$1,200', 120000, 'Reembolsar $1,200.00'],
    ['1,200.50', 120050, 'Reembolsar $1,200.50'],
    ['12,50', 1250, 'Reembolsar $12.50'],
    ['1200', 120000, 'Reembolsar $1,200.00'],
    // Más de dos decimales: lo que dice el botón es lo que se manda.
    ['10.006', 1001, 'Reembolsar $10.01'],
  ])('🔴 «%s» manda %d centavos y el botón dice «%s»', async (escrito, centavos, boton) => {
    const user = montar()
    await escribir(user, escrito)
    await user.click(screen.getByRole('button', { name: boton }))
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1))
    expect(post.mock.calls[0][1]).toMatchObject({ amount: centavos })
  })

  it('🔴 con 1,200 como máximo, «1,200» pasa y «1,201» no', async () => {
    const user = montar({ maxRefundable: 1200 })
    await escribir(user, '1,200')
    expect(screen.getByRole('button', { name: 'Reembolsar $1,200.00' })).toBeEnabled()

    await user.clear(screen.getByRole('textbox'))
    await user.type(screen.getByRole('textbox'), '1,201')
    expect(screen.getByText('El importe excede el máximo reembolsable')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Reembolsar' })).toBeDisabled()
  })

  it('🔴 lo que no se puede leer lo dice bajo el campo y el botón sigue apagado', async () => {
    const user = montar()
    expect(screen.queryByText(ILEGIBLE)).not.toBeInTheDocument()

    await escribir(user, '1200abc')
    expect(screen.getByRole('status')).toHaveTextContent(ILEGIBLE)
    expect(screen.getByRole('textbox')).toHaveAccessibleDescription(ILEGIBLE)
    expect(screen.getByRole('button', { name: 'Reembolsar' })).toBeDisabled()

    await user.clear(screen.getByRole('textbox'))
    expect(screen.queryByText(ILEGIBLE)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Reembolsar' })).toBeDisabled()
  })

  it('a media escritura («1,») todavía no regaña, y el botón sigue apagado', async () => {
    const user = montar()
    await escribir(user, '1,')
    expect(screen.queryByText(ILEGIBLE)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Reembolsar' })).toBeDisabled()
  })

  it('por productos, el último paso dice la cantidad con todo y propina', async () => {
    const user = montar({
      orderItems: [{ id: 'i1', productId: 'prod1', productName: 'Playera', quantity: 1, unitPrice: 1200, total: 1200 }],
      remainingSaleAmount: 1200,
      remainingTipAmount: 100,
      paymentTipAmount: 100,
    })
    await user.click(screen.getByText('Playera'))
    const pasos = screen.getAllByRole('button', { name: 'Reembolsar productos' })
    await user.click(pasos[pasos.length - 1])
    expect(screen.getByRole('button', { name: 'Reembolsar $1,300.00' })).toBeInTheDocument()
  })
})
