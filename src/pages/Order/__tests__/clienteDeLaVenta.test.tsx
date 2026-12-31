// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { Order } from '@/types'

// hz:77a5490e:D1: la mesa del POS guarda a su clienta en la cabecera (`customerId`) y no en la lista `orderCustomers`: el panel no
// decía quién era ni ofrecía su premio. La regla es la del servidor (`beneficiarioDeLaVenta`): primaria y, sin ella, la cabecera.
const m = vi.hoisted(() => ({ getStatus: vi.fn(), redeem: vi.fn() }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/hooks/use-terminology', () => ({ useTerminology: () => ({ category: 'FOOD_SERVICE', term: (k: string) => k }) }))
vi.mock('@/utils/datetime', () => ({ useVenueDateTime: () => ({ formatDate: (d: string) => d }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: () => {} }) }))
vi.mock('@/components/PermissionGate', () => ({ PermissionGate: ({ children }: { children: React.ReactNode }) => <>{children}</> }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))
vi.mock('@/services/walletCard.service', () => ({ stampCardService: { getStatus: m.getStatus, redeem: m.redeem } }))

import { clienteDeLaVenta, idDelClienteDeLaVenta, nombreDelClienteDeLaVenta } from '@/pages/Order/clienteDeLaVenta'
import { DetailsSection } from '@/pages/Order/components/sections/DetailsSection'
import { StampRewardsSection } from '@/pages/Order/components/StampRewardsSection'

afterEach(cleanup)

const beto = { id: 'c-beto', firstName: 'Beto', lastName: 'Ruiz', phone: '5550000002', email: null }
const ana = { id: 'c-ana', firstName: 'Ana', lastName: 'López', phone: '5550000001', email: 'ana@example.test' }
const liga = (c: typeof ana, isPrimary: boolean) => ({ customerId: c.id, isPrimary, customer: c })
const venta = (extra: object) =>
  ({ id: 'o1', type: 'DINE_IN', source: 'POS', createdAt: '2026-12-22T12:00:00Z', paymentStatus: 'PENDING', ...extra }) as unknown as Order

// Lo que manda el servidor de la cabecera: sólo el nombre.
const anaEnLaCabecera = { id: 'c-ana', firstName: 'Ana', lastName: 'López' }
const mesaDelPos = venta({ customerId: 'c-ana', customer: anaEnLaCabecera, orderCustomers: [] })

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

  it('servidor anterior (manda el id de la cabecera y no la ficha): se queda como antes, sin nombre ni premio', () => {
    const o = venta({ customerId: 'c-ana', orderCustomers: [] })
    expect([idDelClienteDeLaVenta(o), clienteDeLaVenta(o), nombreDelClienteDeLaVenta(o)]).toEqual([null, null, ''])
    const conLista = venta({ customerId: 'c-ana', orderCustomers: [liga(beto, false)] })
    expect([idDelClienteDeLaVenta(conLista), clienteDeLaVenta(conLista)?.id]).toEqual(['c-beto', 'c-beto'])
  })

  it('sin cliente: nada', () => {
    const o = venta({ customerId: null, orderCustomers: [] })
    expect([clienteDeLaVenta(o), idDelClienteDeLaVenta(o), nombreDelClienteDeLaVenta(o)]).toEqual([null, null, ''])
  })
})

describe('«Detalles» y «Premio por cobrar» de una mesa del POS', () => {
  it('«Detalles» dice quién es; una ficha sin nombre lo dice, y sin clienta no sale el renglón', () => {
    const { rerender } = render(<DetailsSection order={mesaDelPos} venueTimezone="America/Mexico_City" />)
    expect(screen.getByText('Ana López')).toBeTruthy()
    rerender(
      <DetailsSection order={venta({ customer: { id: 'c-x', firstName: null, lastName: null } })} venueTimezone="America/Mexico_City" />,
    )
    expect(screen.getByText('customerWithoutName')).toBeTruthy()
    rerender(<DetailsSection order={venta({ customer: null })} venueTimezone="America/Mexico_City" />)
    expect(screen.queryByText('drawer.details.customer')).toBeNull()
  })

  it('«Detalles»: el teléfono escrito en la cuenta se dice «en la cuenta», salvo que sea el de su ficha o no haya clienta', () => {
    const etiqueta = (o: object) => {
      cleanup()
      render(<DetailsSection order={venta({ customerPhone: '555', ...o })} venueTimezone="America/Mexico_City" />)
      return screen.getByText('555').previousSibling?.textContent
    }
    expect(etiqueta({ customer: anaEnLaCabecera, customerName: 'Ana López' })).toBe('drawer.details.accountPhone')
    expect(etiqueta({ orderCustomers: [liga({ ...beto, phone: '555' }, true)] })).toBe('drawer.details.phone')
    expect(etiqueta({ customer: null })).toBe('drawer.details.phone')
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

  const conPremio = (order: Order, cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } })) => {
    m.getStatus.mockClear().mockResolvedValue({ rewardsToClaim: [{ id: 'r1', rewardLabel: '20 % en tu cuenta', createdAt: '2026-12-09' }] })
    render(
      <QueryClientProvider client={cliente}>
        <StampRewardsSection order={order} />
      </QueryClientProvider>,
    )
    return cliente
  }

  it('ofrece su premio con «Aplicar», y al aplicarlo se vuelven a pedir la cuenta, el listado y su resumen', async () => {
    const releidas: unknown[] = []
    const cliente = conPremio(mesaDelPos)
    vi.spyOn(cliente, 'invalidateQueries').mockImplementation(async f => void releidas.push(f?.queryKey))
    vi.spyOn(cliente, 'resetQueries').mockImplementation(async f => void releidas.push(f?.queryKey))
    m.redeem.mockResolvedValue({ rewardLabel: '20 % en tu cuenta', discountAmount: 22 })
    fireEvent.click(await screen.findByRole('button', { name: 'card.redeem.action' }))
    await waitFor(() => expect(releidas).toHaveLength(8))
    expect(m.getStatus).toHaveBeenCalledWith('v1', 'c-ana')
    expect(m.redeem).toHaveBeenCalledWith('v1', 'r1', 'o1')
    expect(releidas).toEqual([
      ['order', 'v1', 'o1'],
      ['stamp-card', 'v1', 'c-ana'],
      ['orders-infinite', 'v1'],
      ['payments-infinite', 'v1'],
      ['orders-summary', 'v1'],
      ['pay-later-summary', 'v1'],
      ['payments-summary', 'v1'],
      ['salesSummary'],
    ])
  })

  it('pedido de la tienda en línea al que ya le ligaron a su clienta (paga al recoger): sigue ofreciendo su premio', async () => {
    conPremio(venta({ source: 'WEB' as Order['source'], customer: anaEnLaCabecera, orderCustomers: [liga(ana, true)] }))
    expect(await screen.findByRole('button', { name: 'card.redeem.action' })).toBeTruthy()
  })

  it.each([
    ['cancelada (queda con el pago pendiente)', { status: 'CANCELLED' }],
    ['ya pagada', { paymentStatus: 'PAID' }],
    ['de la tienda en línea sin clienta ligada (con tarjeta su total es fijo)', { source: 'WEB' }],
    ['de un servidor anterior, que no dice de quién es', { customer: undefined }],
  ])('cuenta %s: ni pregunta por premios ni los ofrece', async (_n, extra) => {
    conPremio({ ...mesaDelPos, ...extra } as Order)
    await new Promise(r => setTimeout(r, 20))
    expect(m.getStatus).not.toHaveBeenCalled()
    expect(screen.queryByRole('button')).toBeNull()
  })
})
