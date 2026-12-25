/**
 * hz:866db0a4:D2 · Reembolsar desde el panel un cobro con tarjeta sólo lo anota: ni Stripe ni la terminal devuelven nada. La ventana lo
 * dice antes de confirmar (aviso, fila, botón y aviso final) y a dónde ir. En efectivo y lo demás, todo queda como estaba.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import i18next from 'i18next'
import type { ComponentProps } from 'react'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import paymentEn from '@/locales/en/payment.json'
import paymentEs from '@/locales/es/payment.json'

const post = vi.hoisted(() => vi.fn())
const toast = vi.hoisted(() => vi.fn())
vi.mock('@/api', () => ({ default: { post, get: async () => ({ data: {} }) } }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/components/ui/select', () => import('@/test/nativeSelectShim'))
vi.mock('react-i18next', async () => {
  const { default: i18n } = await import('i18next')
  return { useTranslation: (ns = 'common') => ({ t: i18n.getFixedT(null, ns) }) }
})

import { IssueRefundSheet } from '../IssueRefundSheet'

const SOLO = 'Aquí sólo se anota el reembolso: a tu cliente no le llega dinero.'
const AVISOS = {
  STRIPE: `${SOLO} Si todavía no se lo devuelves, hazlo desde tu cuenta de Stripe.`,
  MERCADO_PAGO: `${SOLO} Si todavía no se lo devuelves, hazlo desde tu cuenta de Mercado Pago.`,
  EN_LINEA: `${SOLO} Si todavía no se lo devuelves, hazlo desde la cuenta con la que cobras en línea.`,
  TERMINAL_AVOQADO: `${SOLO} Para devolvérselo, haz el reembolso en la terminal; ahí se anota solo, no lo anotes también aquí. Si la terminal no te deja, pídelo a soporte y, cuando lo devuelvan, anótalo aquí.`,
  APP_DE_REPARTO: `${SOLO} Devuélveselo desde la app y, antes de anotarlo aquí, revisa que no se haya anotado solo.`,
  CREDITO_DE_CAMBIO:
    'Aquí sólo se anota el reembolso. Se pagó con el crédito de un cambio: devuélvele el dinero a tu cliente como pagó la compra original. Si fue en efectivo, sale de tu caja.',
  POR_FUERA: `${SOLO} Si todavía no se lo devuelves, hazlo por donde pagó: la terminal, la app o el banco.`,
} as const
const CASOS = Object.entries(AVISOS) as [keyof typeof AVISOS, string][]

type Props = ComponentProps<typeof IssueRefundSheet>
function montar(props: Partial<Props> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <IssueRefundSheet
        venueId="v1"
        paymentId="p1"
        maxRefundable={5000}
        methodLabel="Tarjeta de crédito"
        open
        onOpenChange={() => {}}
        onRefunded={() => {}}
        {...props}
      />
    </QueryClientProvider>,
  )
  return userEvent.setup()
}

const conProductos: Partial<Props> = {
  orderItems: [{ id: 'i1', productId: 'prod1', productName: 'Playera', quantity: 1, unitPrice: 1200, total: 1200 }],
  remainingSaleAmount: 1200,
}

describe('IssueRefundSheet — un cobro con tarjeta sólo se anota', () => {
  beforeAll(async () => {
    await i18next.init({
      lng: 'es',
      resources: { es: { payment: paymentEs }, en: { payment: paymentEn } },
      interpolation: { escapeValue: false },
    })
  })
  afterAll(async () => {
    await i18next.changeLanguage('es')
  })
  beforeEach(async () => {
    await i18next.changeLanguage('es')
    post.mockReset().mockResolvedValue({ data: { success: true } })
    toast.mockReset()
  })

  it.each(CASOS)(
    '🔴 %s, por importe: aviso, «Se cobró con», «Anotar reembolso de $1,200.00» y «Reembolso anotado»',
    async (caso, aviso) => {
      const user = montar({ caso })
      expect(screen.getByRole('note')).toHaveTextContent(aviso)
      expect(screen.getByText('Se cobró con')).toBeInTheDocument()
      expect(screen.queryByText('Reembolsar a')).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Anotar reembolso' })).toBeDisabled()

      await user.type(screen.getByRole('textbox'), '1,200')
      await user.selectOptions(screen.getByRole('combobox'), 'OTHER')
      await user.click(screen.getByRole('button', { name: 'Anotar reembolso de $1,200.00' }))

      await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: 'Reembolso anotado' }))
      // Sólo cambian los textos: al SERVIDOR le llega lo mismo que siempre.
      expect(post.mock.calls[0][1]).toEqual({ amount: 120000, reason: 'OTHER', idempotencyKey: expect.any(String) })
    },
  )

  it('🔴 por productos: el aviso está al elegir y en el último paso, con su fila y su botón', async () => {
    const user = montar({ ...conProductos, caso: 'STRIPE' })
    expect(screen.getByRole('note')).toHaveTextContent(AVISOS.STRIPE)
    await user.click(screen.getByText('Playera'))
    const pasos = screen.getAllByRole('button', { name: 'Reembolsar productos' })
    await user.click(pasos[pasos.length - 1])

    expect(screen.getByRole('note')).toHaveTextContent(AVISOS.STRIPE)
    expect(screen.getByText('Se cobró con')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Anotar reembolso de $1,200.00' })).toBeInTheDocument()
  })

  it('🔴 si falla, dice que no se pudo anotar', async () => {
    post.mockReset().mockRejectedValue(Object.assign(new Error('400'), { response: { status: 400, data: { message: 'No cabe' } } }))
    const user = montar({ caso: 'POR_FUERA' })
    await user.type(screen.getByRole('textbox'), '50')
    await user.selectOptions(screen.getByRole('combobox'), 'OTHER')
    await user.click(screen.getByRole('button', { name: 'Anotar reembolso de $50.00' }))
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'No se pudo anotar el reembolso', description: 'No cabe' })),
    )
  })

  it('en inglés también', async () => {
    await i18next.changeLanguage('en')
    montar({ caso: 'STRIPE' })
    expect(screen.getByRole('note')).toHaveTextContent(/only records the refund.*from your Stripe account/)
    expect(screen.getByText('Paid with')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Record refund' })).toBeDisabled()
  })

  it('sin caso (efectivo, transferencia, saldo…) todo sigue igual, sólo el botón dice la cantidad', async () => {
    const user = montar({ methodLabel: 'Efectivo' })
    expect(screen.queryByRole('note')).not.toBeInTheDocument()
    expect(screen.getByText('Reembolsar a')).toBeInTheDocument()
    await user.type(screen.getByRole('textbox'), '1,200')
    await user.selectOptions(screen.getByRole('combobox'), 'OTHER')
    await user.click(screen.getByRole('button', { name: 'Reembolsar $1,200.00' }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: 'Reembolso emitido' }))
  })
})
