/**
 * hz:828283a6:D5 · dos toques en el mismo instante a «Enviar» mandaban dos peticiones y al cliente le llegaban dos correos iguales:
 * `isPending` cambia hasta el siguiente pintado. Los dos formularios que mandan el ticket digital: el del pago y el de la venta.
 * hz:828283a6:D6 · y con un correo incompleto lo dicen junto al campo, sin mandar nada.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import type { ReactElement } from 'react'
import type { Order } from '@/types'

const m = vi.hoisted(() => ({ post: vi.fn(), toast: vi.fn() }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, opts?: { defaultValue?: string }) => opts?.defaultValue ?? key, i18n: { language: 'es' } }),
}))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'v1', venue: { name: 'Estética' }, fullBasePath: '/venues/demo' }),
}))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: m.toast }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: (p: string) => p !== 'cfdi:issue', isLoading: false }) }))
vi.mock('@/hooks/use-tier-feature-access', () => ({ useTierFeatureAccess: () => ({ hasAccess: false }) }))
vi.mock('@/pages/Cfdi/components/faltaParaFacturar', () => ({ useFaltaParaFacturar: () => null }))
vi.mock('@/pages/Cfdi/components/FaltaParaFacturarDialog', () => ({ FaltaParaFacturarDialog: () => null }))
vi.mock('@/pages/Cfdi/components/IssueCfdiDialog', () => ({ IssueCfdiDialog: () => null }))
vi.mock('../IssueRefundSheet', () => ({ IssueRefundSheet: () => null }))
vi.mock('../RefundCreditNotePanel', () => ({ RefundCreditNotePanel: () => null }))
vi.mock('../CustomerSheets', () => ({ AddCustomerSheet: () => null, CustomerFormSheet: () => null }))
vi.mock('@/api', () => ({
  default: {
    post: m.post,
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
          createdAt: '2026-12-25T18:00:00Z',
          order: { id: 'o1', items: [] },
        },
      }
    },
  },
}))

import { OrderActionsSheet } from '@/pages/Order/components/OrderActionsSheet'
import { PaymentDrawerContent } from '../PaymentDrawerContent'

const orden = { id: 'o1', payments: [{ id: 'p1', amount: 100, tipAmount: 0 }], customerEmail: 'ana@correo.mx' } as unknown as Order
const pintar = (ui: ReactElement) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  )

/** Cada uno abre su formulario con el correo puesto y devuelve cómo se toca «Enviar». */
const FORMULARIOS: [string, () => Promise<() => void>][] = [
  [
    'pago (Transacciones)',
    async () => {
      pintar(<PaymentDrawerContent paymentId="p1" onClose={() => {}} venueTimezone="America/Mexico_City" />)
      fireEvent.click(await screen.findByRole('button', { name: 'Enviar ticket' }))
      const campo = await screen.findByPlaceholderText('cliente@ejemplo.com')
      fireEvent.change(campo, { target: { value: 'ana@correo.mx' } })
      const formulario = campo.closest('form')!
      return () => fireEvent.submit(formulario)
    },
  ],
  [
    'venta (Historial de ventas › Acciones)',
    async () => {
      pintar(<OrderActionsSheet order={orden} open onOpenChange={() => {}} fullBasePath="/venues/demo" />)
      fireEvent.click(screen.getByRole('button', { name: 'drawer.actions.sendReceipt' }))
      const boton = screen.getByRole('button', { name: 'drawer.actions.sendReceipt' })
      return () => fireEvent.click(boton)
    },
  ],
]

beforeEach(() => {
  m.post.mockReset().mockResolvedValue({ data: {} })
  m.toast.mockReset()
})
afterEach(cleanup)

describe.each(FORMULARIOS)('hz:828283a6:D5 · mandar el ticket desde %s', (_nombre, abrir) => {
  it('🔴 dos toques en el mismo instante ⇒ un solo correo', async () => {
    const enviar = await abrir()
    // Un solo `act`: React no alcanza a pintar el botón apagado entre un toque y el otro, como en un doble toque de verdad.
    await act(async () => {
      enviar()
      enviar()
    })
    expect(m.post).toHaveBeenCalledTimes(1)
    expect(m.post.mock.calls[0]).toEqual(['/api/v1/dashboard/venues/v1/payments/p1/send-receipt', { recipientEmail: 'ana@correo.mx' }])
  })

  it('si falla, avisa y se puede intentar otra vez al momento', async () => {
    m.post.mockRejectedValueOnce(new Error('500'))
    const enviar = await abrir()
    await act(async () => enviar())
    await vi.waitFor(() => expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive' })))
    await act(async () => enviar())
    expect(m.post).toHaveBeenCalledTimes(2)
  })
})

describe.each(FORMULARIOS)('hz:828283a6:D6 · un correo que no sirve, desde %s', (_nombre, abrir) => {
  const campo = () => screen.getByRole('textbox')
  const escribir = (correo: string) => fireEvent.change(campo(), { target: { value: correo } })
  // El botón de verdad, no `submit`: en el pago el navegador frenaría antes con su propio globo.
  const tocarEnviar = () => act(async () => screen.getByRole('button', { name: /^(Enviar|drawer\.actions\.sendReceipt)$/ }).click())

  it.each(['cliente', 'cliente@', 'cliente@gmail'])('🔴 «%s» ⇒ no se manda y el campo dice por qué, hasta corregirlo', async correo => {
    await abrir()
    escribir(correo)
    await tocarEnviar()
    expect(m.post).not.toHaveBeenCalled()
    expect(campo()).toBeInvalid()
    expect(campo()).toHaveAccessibleDescription('deliveryActions.errors.email')

    escribir('cliente@correo.mx')
    expect(campo()).not.toHaveAccessibleDescription()
    await tocarEnviar()
    expect(m.post).toHaveBeenCalledWith(expect.any(String), { recipientEmail: 'cliente@correo.mx' })
  })

  // Con `userEvent`: `fireEvent.change` escribe aunque el campo esté bloqueado.
  it('🔴 mientras dice «Enviando...» el correo no se puede cambiar: «Ticket enviado» es de ese correo y no de otro', async () => {
    let fallo = (_: Error) => {}
    m.post.mockReturnValueOnce(new Promise((_, no) => (fallo = no)))
    await abrir()
    escribir('ana@gmial.com')
    await tocarEnviar()
    await userEvent.type(campo(), 'x')
    expect(campo()).toHaveValue('ana@gmial.com')

    await act(async () => fallo(new Error('500')))
    await userEvent.type(campo(), 'x')
    expect(campo()).toHaveValue('ana@gmial.comx')
  })

  it('si el SERVIDOR contesta error, la ventana sigue abierta con el correo escrito', async () => {
    m.post.mockRejectedValueOnce(new Error('500'))
    await abrir()
    escribir('cliente@correo.mx')
    await tocarEnviar()
    await vi.waitFor(() => expect(m.toast).toHaveBeenCalledWith({ title: 'No se pudo enviar el ticket', variant: 'destructive' }))
    expect(campo()).toHaveValue('cliente@correo.mx')
  })
})
