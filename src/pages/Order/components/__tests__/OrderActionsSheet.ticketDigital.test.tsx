/**
 * hz:828283a6:D2 · Pedidos → ⋯ → «Enviar ticket» manda el ticket del pago: sale sólo a quien puede ver pagos, lo mismo que pide su ruta.
 * hz:828283a6:D7 · «Ver la información de la transacción» igual: a los demás los llevaba a «Acceso denegado».
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import es from '@/locales/es/orders.json'
import type { Order } from '@/types'

const leer = (key: string) => key.split('.').reduce<any>((o, s) => o?.[s], es as any)
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => (typeof leer(key) === 'string' ? leer(key) : key) }) }))

const m = vi.hoisted(() => ({ permisos: [] as string[], post: vi.fn(async (..._a: unknown[]) => ({ data: {} })) }))
vi.mock('@/api', () => ({ default: { post: m.post } }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: (p: string) => m.permisos.includes(p) }) }))
vi.mock('@/hooks/use-tier-feature-access', () => ({ useTierFeatureAccess: () => ({ hasAccess: false }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/pages/Cfdi/components/faltaParaFacturar', () => ({ useFaltaParaFacturar: () => null }))
vi.mock('@/pages/Cfdi/components/FaltaParaFacturarDialog', () => ({ FaltaParaFacturarDialog: () => null }))
vi.mock('@/pages/Cfdi/components/IssueCfdiDialog', () => ({ IssueCfdiDialog: () => null }))

import { OrderActionsSheet } from '../OrderActionsSheet'

const orden = { id: 'o1', payments: [{ id: 'p1', method: 'CASH', amount: 100, tipAmount: 0 }], customerEmail: null } as unknown as Order
const abrir = (venta = orden) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <OrderActionsSheet order={venta} open onOpenChange={() => {}} fullBasePath="/venues/demo" />
      </MemoryRouter>
    </QueryClientProvider>,
  )
const enviar = () => screen.queryByRole('button', { name: es.drawer.actions.sendReceipt })
const verTransaccion = () => screen.queryByRole('button', { name: es.drawer.actions.viewTransaction })

beforeEach(() => m.post.mockClear())

describe('OrderActionsSheet · Enviar ticket', () => {
  it('sin «Ver pagos y transacciones» no sale, ni el botón que lleva a la transacción', () => {
    m.permisos = ['orders:read']
    abrir()
    expect(enviar()).not.toBeInTheDocument()
    expect(verTransaccion()).not.toBeInTheDocument()
  })

  it('con ver pagos y sin reembolsar (un mesero) sale y manda el ticket de ese pago', async () => {
    m.permisos = ['orders:read', 'payments:read']
    abrir()
    expect(verTransaccion()).toBeInTheDocument()
    fireEvent.click(enviar()!)
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'cliente@example.test' } })
    fireEvent.click(enviar()!)
    await waitFor(() =>
      expect(m.post).toHaveBeenCalledWith('/api/v1/dashboard/venues/v1/payments/p1/send-receipt', {
        recipientEmail: 'cliente@example.test',
      }),
    )
  })

  it('🔴 un cobro que falló no tiene ticket: con otro bueno manda el bueno, y solo apaga el botón (hz:2949dded:D4)', async () => {
    m.permisos = ['orders:read', 'payments:read']
    const fallido = { id: 'p0', method: 'CASH', amount: 500, tipAmount: 0, status: 'FAILED' }
    const { unmount } = abrir({ ...orden, payments: [fallido, ...orden.payments!] } as unknown as Order)
    fireEvent.click(enviar()!)
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'cliente@example.test' } })
    fireEvent.click(enviar()!)
    await waitFor(() => expect(m.post).toHaveBeenCalledWith('/api/v1/dashboard/venues/v1/payments/p1/send-receipt', expect.anything()))
    unmount()

    abrir({ ...orden, payments: [fallido] } as unknown as Order)
    expect(enviar()).toBeDisabled()
    expect(verTransaccion()).toBeEnabled()
    cleanup()

    abrir({ ...orden, payments: [fallido, ...orden.payments!] } as unknown as Order)
    fireEvent.click(verTransaccion()!)
    expect(screen.getByRole('button', { name: /500/ })).toHaveTextContent(es.detail.statuses.FAILED)
    expect(screen.getByRole('button', { name: /100/ })).not.toHaveTextContent(es.detail.statuses.FAILED)
  })
})

describe('OrderActionsSheet · correo que esta persona no puede ver (hz:e255fb63:D1)', () => {
  const conOculto = {
    ...orden,
    contactoOculto: { telefono: false, correo: true },
    customer: { id: 'c1', firstName: 'Rosa', lastName: null, email: null, contactoOculto: { telefono: false, correo: true } },
  } as unknown as Order
  const RUTA = '/api/v1/dashboard/venues/v1/payments/p1/send-receipt'
  beforeEach(() => (m.permisos = ['payments:read']))

  it('🔴 dice a quién y manda la ficha, no el correo', async () => {
    abrir(conOculto)
    fireEvent.click(enviar()!)
    expect(screen.getByRole('textbox')).toHaveAccessibleDescription(/contactoOculto\.alCorreoDe/)
    fireEvent.click(enviar()!)
    await waitFor(() => expect(m.post).toHaveBeenCalledWith(RUTA, { recipientCustomerId: 'c1' }))
  })

  it('otro correo escrito a mano gana', async () => {
    abrir(conOculto)
    fireEvent.click(enviar()!)
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'otro@example.test' } })
    fireEvent.click(enviar()!)
    await waitFor(() => expect(m.post).toHaveBeenCalledWith(RUTA, { recipientEmail: 'otro@example.test' }))
  })

  it('sin campos nuevos se ve igual que hoy: sin correo no se manda', () => {
    abrir()
    fireEvent.click(enviar()!)
    expect(enviar()).toBeDisabled()
    expect(screen.queryByText(/contactoOculto/)).not.toBeInTheDocument()
  })
})
