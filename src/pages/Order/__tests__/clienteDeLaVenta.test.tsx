// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { Order } from '@/types'

// hz:77a5490e:D1: la mesa del POS guarda a su clienta en la cabecera (`customerId`) y no en la lista `orderCustomers`: el panel no
// decía quién era ni ofrecía su premio. La regla es la del servidor (`beneficiarioDeLaVenta`): primaria y, sin ella, la cabecera.
const m = vi.hoisted(() => ({ getStatus: vi.fn() }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/hooks/use-terminology', () => ({ useTerminology: () => ({ category: 'FOOD_SERVICE', term: (k: string) => k }) }))
vi.mock('@/utils/datetime', () => ({ useVenueDateTime: () => ({ formatDate: (d: string) => d }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: () => {} }) }))
vi.mock('@/components/PermissionGate', () => ({ PermissionGate: ({ children }: { children: React.ReactNode }) => <>{children}</> }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))
vi.mock('@/services/walletCard.service', () => ({ stampCardService: { getStatus: m.getStatus, redeem: vi.fn() } }))

import { clienteDeLaVenta, idDelClienteDeLaVenta, nombreDelClienteDeLaVenta } from '@/pages/Order/clienteDeLaVenta'
import { DetailsSection } from '@/pages/Order/components/sections/DetailsSection'
import { StampRewardsSection } from '@/pages/Order/components/StampRewardsSection'

const beto = { id: 'c-beto', firstName: 'Beto', lastName: 'Ruiz', phone: '5550000002', email: null }
const ana = { id: 'c-ana', firstName: 'Ana', lastName: 'López', phone: '5550000001', email: 'ana@example.test' }
const liga = (c: typeof ana, isPrimary: boolean) => ({ customerId: c.id, isPrimary, customer: c })
const venta = (extra: object) =>
  ({ id: 'o1', type: 'DINE_IN', source: 'POS', createdAt: '2026-12-22T12:00:00Z', paymentStatus: 'PENDING', ...extra }) as unknown as Order

const mesaDelPos = venta({ customerId: 'c-ana', customer: ana, orderCustomers: [] })

describe('clienteDeLaVenta', () => {
  it('mesa del POS: la clienta sale de la cabecera', () => {
    expect(clienteDeLaVenta(mesaDelPos)?.id).toBe('c-ana')
    expect(idDelClienteDeLaVenta(mesaDelPos)).toBe('c-ana')
    expect(nombreDelClienteDeLaVenta(mesaDelPos)).toBe('Ana López')
  })

  it('la primaria de la lista manda sobre la cabecera, venga en el lugar que venga', () => {
    const o = venta({ customerId: 'c-ana', customer: ana, orderCustomers: [liga(ana, false), liga(beto, true)] })
    expect(clienteDeLaVenta(o)?.id).toBe('c-beto')
    expect(idDelClienteDeLaVenta(o)).toBe('c-beto')
  })

  it('lista sin primaria: manda la cabecera, como en el servidor', () => {
    const o = venta({ customerId: 'c-ana', customer: ana, orderCustomers: [liga(beto, false)] })
    expect(clienteDeLaVenta(o)?.id).toBe('c-ana')
    expect(idDelClienteDeLaVenta(o)).toBe('c-ana')
  })

  it('lista sin primaria y sin cabecera: la primera de la lista se sigue viendo', () => {
    const o = venta({ customerId: null, orderCustomers: [liga(beto, false)] })
    expect(clienteDeLaVenta(o)?.id).toBe('c-beto')
    expect(idDelClienteDeLaVenta(o)).toBe('c-beto')
  })

  it('servidor anterior (manda el id y no la ficha): se sabe el id y no se inventa un nombre', () => {
    const o = venta({ customerId: 'c-ana', orderCustomers: [] })
    expect(idDelClienteDeLaVenta(o)).toBe('c-ana')
    expect(clienteDeLaVenta(o)).toBeNull()
    expect(nombreDelClienteDeLaVenta(o)).toBe('')
  })

  it('servidor anterior con lista sin primaria: el nombre nunca es de otra persona que el id', () => {
    const o = venta({ customerId: 'c-ana', orderCustomers: [liga(beto, false)] })
    expect(idDelClienteDeLaVenta(o)).toBe('c-ana')
    expect(clienteDeLaVenta(o)).toBeNull()
  })

  it('sin cliente: nada', () => {
    const o = venta({ customerId: null, orderCustomers: [] })
    expect([clienteDeLaVenta(o), idDelClienteDeLaVenta(o), nombreDelClienteDeLaVenta(o)]).toEqual([null, null, ''])
  })
})

describe('«Detalles» y «Premio por cobrar» de una mesa del POS', () => {
  it('«Detalles» dice quién es, con su teléfono y correo', () => {
    render(<DetailsSection order={mesaDelPos} venueTimezone="America/Mexico_City" />)
    expect(screen.getByText('Ana López')).toBeTruthy()
    expect(screen.getByText('5550000001')).toBeTruthy()
    expect(screen.getByText('ana@example.test')).toBeTruthy()
  })

  it('«Detalles»: nombre, teléfono y correo son de la MISMA persona', () => {
    render(
      <DetailsSection
        order={venta({ customerId: 'c-ana', customer: ana, orderCustomers: [liga(beto, true)] })}
        venueTimezone="America/Mexico_City"
      />,
    )
    expect(screen.getByText('Beto Ruiz')).toBeTruthy()
    expect(screen.getByText('5550000002')).toBeTruthy()
    expect(screen.queryByText('5550000001')).toBeNull()
    expect(screen.queryByText('ana@example.test')).toBeNull()
  })

  it('ofrece su premio con «Aplicar», pedido con el id de la clienta', async () => {
    m.getStatus.mockResolvedValue({ rewardsToClaim: [{ id: 'r1', rewardLabel: '20 % en tu cuenta', createdAt: '2026-12-09' }] })
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <StampRewardsSection order={mesaDelPos} />
      </QueryClientProvider>,
    )
    await waitFor(() => expect(screen.getByText('20 % en tu cuenta')).toBeTruthy())
    expect(m.getStatus).toHaveBeenCalledWith('v1', 'c-ana')
    expect(screen.getAllByRole('button', { name: 'card.redeem.action' })).toHaveLength(1)
  })
})
