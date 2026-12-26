/**
 * hz:828283a6:D2 · Pedidos → ⋯ → «Enviar ticket» manda el ticket del pago: sale sólo a quien puede ver pagos, lo mismo que pide su ruta.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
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
const abrir = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <OrderActionsSheet order={orden} open onOpenChange={() => {}} fullBasePath="/venues/demo" />
      </MemoryRouter>
    </QueryClientProvider>,
  )
const enviar = () => screen.queryByRole('button', { name: es.drawer.actions.sendReceipt })

beforeEach(() => m.post.mockClear())

describe('OrderActionsSheet · Enviar ticket', () => {
  it('sin «Ver pagos y transacciones» no sale, y el resto del menú sigue', () => {
    m.permisos = ['orders:read']
    abrir()
    expect(enviar()).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: es.drawer.actions.viewTransaction })).toBeInTheDocument()
  })

  it('con ver pagos y sin reembolsar (un mesero) sale y manda el ticket de ese pago', async () => {
    m.permisos = ['orders:read', 'payments:read']
    abrir()
    fireEvent.click(enviar()!)
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'cliente@example.test' } })
    fireEvent.click(enviar()!)
    await waitFor(() =>
      expect(m.post).toHaveBeenCalledWith('/api/v1/dashboard/venues/v1/payments/p1/send-receipt', {
        recipientEmail: 'cliente@example.test',
      }),
    )
  })
})
