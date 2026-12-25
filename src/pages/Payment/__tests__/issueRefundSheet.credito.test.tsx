/**
 * hz:f240839f:D1 · Transacciones › «Emitir reembolso» de un pedido en línea pagado en la caja: dice, antes de confirmar, si lo que pagó con
 * su paquete vuelve solo. Lo decide el SERVIDOR (`credito`, junto a la lista de reembolsos); el panel sólo lo dice.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import i18next from 'i18next'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import paymentEn from '@/locales/en/payment.json'
import paymentEs from '@/locales/es/payment.json'

const get = vi.hoisted(() => vi.fn())
const post = vi.hoisted(() => vi.fn())
vi.mock('@/api', () => ({ default: { get, post } }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/components/ui/select', () => import('@/test/nativeSelectShim'))
vi.mock('react-i18next', async () => {
  const { default: i18n } = await import('i18next')
  return { useTranslation: (ns = 'common') => ({ t: i18n.getFixedT(null, ns) }) }
})

import { IssueRefundSheet } from '../IssueRefundSheet'

const NO_REGRESA = 'Lo que pagó con su paquete no regresa solo. Si quieres devolvérselo, usa «Ajustar Balance» en Paquetes de Créditos.'
const REGRESA =
  'Si reembolsas toda la venta (sin contar la propina) antes de que se prepare, lo que pagó con su paquete regresa solo a su paquete. Si reembolsas sólo una parte, no regresa.'

const conCredito = (credito?: string) => get.mockResolvedValue({ data: { success: true, data: [], ...(credito ? { credito } : {}) } })
const hoja = (qc: QueryClient, open: boolean) => (
  <QueryClientProvider client={qc}>
    <IssueRefundSheet
      venueId="v1"
      paymentId="p1"
      maxRefundable={80}
      methodLabel="Efectivo"
      orderItems={[{ id: 'a', productId: 'pa', productName: 'Jugo', quantity: 1, unitPrice: 80, total: 80 }]}
      remainingSaleAmount={80}
      open={open}
      onOpenChange={() => {}}
      onRefunded={() => {}}
    />
  </QueryClientProvider>
)
const abrir = (open = true) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const { rerender } = render(hoja(qc, open))
  return (abierta: boolean) => rerender(hoja(qc, abierta))
}

describe('IssueRefundSheet: el crédito de lo pagado con un paquete', () => {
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
    get.mockReset()
    post.mockReset()
    post.mockResolvedValue({ data: {} })
  })

  it('🔴 no regresa: lo dice en las dos pestañas y al confirmar por productos', async () => {
    conCredito('NO_REGRESA')
    abrir()
    const user = userEvent.setup()
    expect(await screen.findByText(NO_REGRESA)).toBeInTheDocument()
    expect(get).toHaveBeenCalledWith('/api/v1/dashboard/venues/v1/payments/p1/refunds')
    await user.click(screen.getByRole('button', { name: 'Reembolsos por importe' }))
    expect(screen.getByText('Selecciona el importe a reembolsar')).toBeInTheDocument()
    expect(screen.getByText(NO_REGRESA)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Reembolsar productos' }))
    await user.click(screen.getByText('Jugo'))
    expect(screen.getByText(NO_REGRESA)).toBeInTheDocument()
    await user.click(screen.getAllByRole('button', { name: 'Reembolsar productos' }).pop()!)
    expect(screen.getByText('Reembolso de $80.00')).toBeInTheDocument()
    expect(screen.getByText(NO_REGRESA)).toBeInTheDocument()
  })

  it('🔴 regresa: dice con qué condición, porque aquí se puede reembolsar sólo una parte', async () => {
    conCredito('REGRESA')
    abrir()
    expect(await screen.findByText(REGRESA)).toBeInTheDocument()
  })

  it('en inglés también', async () => {
    await i18next.changeLanguage('en')
    conCredito('REGRESA')
    abrir()
    expect(await screen.findByText(/^If you refund the whole sale \(not counting the tip\) before it's prepared/)).toBeInTheDocument()
  })

  it('sin el campo (nada de paquete, o un servidor anterior), o con un valor que no conoce, no dice nada', async () => {
    for (const credito of [undefined, 'OTRO']) {
      conCredito(credito)
      abrir()
      await waitFor(() => expect(get).toHaveBeenCalled())
      expect(document.body.textContent).not.toMatch(/paquete|OTRO/)
      get.mockClear()
    }
  })

  it.each([
    ['mientras se lee', () => new Promise(() => {})],
    ['si la lectura falla', () => Promise.reject(new Error('Network Error'))],
  ])('🔴 %s, se puede reembolsar igual', async (_caso, lectura) => {
    get.mockImplementation(lectura)
    abrir()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Reembolsos por importe' }))
    await user.type(screen.getByRole('textbox'), '80')
    await user.selectOptions(screen.getByRole('combobox'), 'OTHER')
    await user.click(screen.getByRole('button', { name: 'Reembolsar' }))
    await waitFor(() => expect(post).toHaveBeenCalled())
    expect(document.body.textContent).not.toMatch(/paquete/)
  })

  it('cerrada no pregunta; cada vez que se abre, lo vuelve a leer', async () => {
    conCredito('REGRESA')
    const pon = abrir(false)
    expect(get).not.toHaveBeenCalled()
    pon(true)
    expect(await screen.findByText(REGRESA)).toBeInTheDocument()
    pon(false)
    conCredito('NO_REGRESA') // mientras tanto salió a la barra
    pon(true)
    expect(await screen.findByText(NO_REGRESA)).toBeInTheDocument()
  })
})
