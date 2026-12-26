/**
 * hz:866db0a4:D7 · «Emitir reembolso» le salía a cualquiera que viera pagos (p. ej. un mesero): llenaba la ventana y el SERVIDOR
 * contestaba «No tienes permiso para realizar esta acción». La opción sale sólo con `payments:refund`, lo mismo que pide la ruta.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

const m = vi.hoisted(() => ({ permisos: [] as string[], cashMachineRef: null as string | null }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, opts?: { defaultValue?: string }) => opts?.defaultValue ?? key, i18n: { language: 'es' } }),
}))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', venue: { name: 'Café' } }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: () => {} }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: (p: string) => m.permisos.includes(p), isLoading: false }) }))
vi.mock('../IssueRefundSheet', () => ({ IssueRefundSheet: ({ open }: { open: boolean }) => (open ? <p>ventana de reembolso</p> : null) }))
vi.mock('../RefundCreditNotePanel', () => ({ RefundCreditNotePanel: () => null }))
vi.mock('../CustomerSheets', () => ({ AddCustomerSheet: () => null, CustomerFormSheet: () => null }))
vi.mock('@/api', () => ({
  default: {
    get: async (url: string) => {
      if (url.endsWith('/refunds')) return { data: { data: [] } }
      if (url.endsWith('/receipts')) return { data: [] }
      return {
        data: {
          id: 'p1',
          type: 'REGULAR',
          amount: '100.00',
          tipAmount: '0',
          method: 'CASH',
          source: 'POS',
          cashMachineRef: m.cashMachineRef,
          createdAt: '2026-12-25T18:00:00Z',
          order: { id: 'o1', items: [] },
        },
      }
    },
  },
}))

import { PaymentDrawerContent } from '../PaymentDrawerContent'

/** Abre el menú «···» del pago y espera a que esté pintado. */
async function abrirElMenu() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <PaymentDrawerContent paymentId="p1" onClose={() => {}} venueTimezone="America/Mexico_City" />
    </QueryClientProvider>,
  )
  await screen.findAllByText(/\$100\.00/)
  fireEvent.keyDown(document.querySelector('button.h-10.w-10')!, { key: 'Enter' })
  await screen.findByRole('menuitem', { name: 'Añadir cliente' })
}
const opcion = () => screen.queryByRole('menuitem', { name: 'Emitir reembolso' })

beforeEach(() => {
  m.permisos = []
  m.cashMachineRef = null
})

describe('hz:866db0a4:D7 · «Emitir reembolso» sólo para quien puede reembolsar', () => {
  it('sin `payments:refund` no sale, y lo demás del menú sigue', async () => {
    m.permisos = ['payments:read', 'orders:read', 'orders:update']
    await abrirElMenu()
    expect(opcion()).not.toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: 'Adjuntar un contrato' })).toBeInTheDocument()
  })

  it('con `payments:refund` sale y abre la ventana', async () => {
    m.permisos = ['payments:read', 'payments:refund']
    await abrirElMenu()
    fireEvent.click(opcion()!)
    expect(await screen.findByText('ventana de reembolso')).toBeInTheDocument()
  })

  // Una venta de la máquina de efectivo se devuelve con billetes de la caja: el SERVIDOR pide ese otro permiso, no el de siempre.
  it.each([
    ['payments:refund', false],
    ['payments:refund-to-cash', true],
  ])('venta de la máquina de efectivo con `%s`: sale = %s', async (permiso, sale) => {
    m.permisos = ['payments:read', permiso]
    m.cashMachineRef = 'APS-1'
    await abrirElMenu()
    expect(!!opcion()).toBe(sale)
  })
})
