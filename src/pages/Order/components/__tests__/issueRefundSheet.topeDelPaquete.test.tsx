/**
 * hz:433063d4:D18 · «Reembolsos por importe» en el cobro de una venta con paquete: el máximo es lo que se puede devolver SIN «Devolver paquete»
 * (`topeSinPaqueteCents` del folio), con su línea y la liga a la venta; y si aun así llega `PACK_MONEY_RESERVED`, el texto dice hasta cuánto.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import i18next from 'i18next'
import { MemoryRouter } from 'react-router-dom'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import paymentEn from '@/locales/en/payment.json'
import paymentEs from '@/locales/es/payment.json'
import commonEs from '@/locales/es/common.json'

const post = vi.hoisted(() => vi.fn())
const get = vi.hoisted(() => vi.fn())
const toast = vi.hoisted(() => vi.fn())
vi.mock('@/api', () => ({ default: { post, get } }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/components/ui/select', () => import('@/test/nativeSelectShim'))
vi.mock('react-i18next', async () => {
  const { default: i18n } = await import('i18next')
  return { useTranslation: (ns = 'common') => ({ t: i18n.getFixedT(null, ns) }) }
})

import { IssueRefundSheet } from '@/pages/Payment/IssueRefundSheet'
import type { RefundableItem } from '@/pages/Payment/refundAmount'

const PAQUETE: RefundableItem = {
  id: 'oi-pack',
  productId: null,
  productName: 'Paquete 5 clases',
  quantity: 1,
  unitPrice: 1700,
  total: 1700,
  priorRefundedQty: 0,
  priorRefundedAmount: 0,
  creditPackId: 'cp1',
}
const SHAKE: RefundableItem = {
  ...PAQUETE,
  id: 'oi-shake',
  productId: 'p1',
  productName: 'Shake',
  unitPrice: 85,
  total: 85,
  creditPackId: undefined,
}

function abrir(
  props: {
    topeSinPaquete?: number
    orderHref?: string
    items?: RefundableItem[]
    orderId?: string
    venta?: number
    propina?: number
    maxRefundable?: number
    topeSinLeer?: 'cargando' | 'fallo'
    onReintentarTope?: () => void
  } = {},
) {
  const user = userEvent.setup()
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const invalidar = vi.spyOn(client, 'invalidateQueries')
  render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <IssueRefundSheet
          venueId="v1"
          paymentId="p1"
          maxRefundable={props.maxRefundable ?? 1785}
          methodLabel="Efectivo"
          orderItems={props.items ?? [PAQUETE, SHAKE]}
          remainingSaleAmount={props.venta ?? 1785}
          remainingTipAmount={props.propina ?? 0}
          paymentTipAmount={props.propina ?? 0}
          topeSinPaquete={props.topeSinPaquete}
          orderHref={props.orderHref}
          orderId={props.orderId}
          topeSinLeer={props.topeSinLeer}
          onReintentarTope={props.onReintentarTope}
          open
          onOpenChange={() => {}}
          onRefunded={() => {}}
        />
      </QueryClientProvider>
    </MemoryRouter>,
  )
  return Object.assign(user, { client, invalidar })
}

describe('IssueRefundSheet · tope sin paquete', () => {
  beforeAll(async () => {
    await i18next.init({
      lng: 'es',
      resources: { es: { payment: paymentEs, common: commonEs }, en: { payment: paymentEn, common: commonEs } },
      interpolation: { escapeValue: false },
    })
  })
  beforeEach(async () => {
    post.mockReset()
    get.mockReset()
    toast.mockReset()
    await i18next.changeLanguage('es')
  })

  it('«por importe» dice el máximo sin el paquete, con la línea y la liga a la venta', async () => {
    const user = abrir({ topeSinPaquete: 85, orderHref: '/venues/t/orders/o1' })
    await user.click(screen.getByRole('button', { name: 'Reembolsos por importe' }))
    expect(screen.getByText('$85.00 como máximo')).toBeInTheDocument()
    expect(screen.getByText('Lo del paquete se devuelve en la venta, con «Devolver paquete»')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ir a la venta' })).toHaveAttribute('href', '/venues/t/orders/o1')
  })

  it('el tope nunca sube lo que le queda al cobro', async () => {
    const user = abrir({ topeSinPaquete: 5000 })
    await user.click(screen.getByRole('button', { name: 'Reembolsos por importe' }))
    expect(screen.getByText('$1,785.00 como máximo')).toBeInTheDocument()
  })

  it('sin el campo (servidor anterior o sin permiso) el máximo es el de siempre', async () => {
    const user = abrir()
    await user.click(screen.getByRole('button', { name: 'Reembolsos por importe' }))
    expect(screen.getByText('$1,785.00 como máximo')).toBeInTheDocument()
  })

  it('en inglés', async () => {
    await i18next.changeLanguage('en')
    const user = abrir({ topeSinPaquete: 85, orderHref: '/venues/t/orders/o1' })
    await user.click(screen.getByRole('button', { name: 'Refund by amount' }))
    expect(screen.getByText('$85.00 maximum')).toBeInTheDocument()
    expect(screen.getByText('The pack is refunded on the order, with «Refund pack»')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Go to the order' })).toBeInTheDocument()
  })

  it('una venta sin paquete: sin la línea ni la liga', async () => {
    const user = abrir({ items: [SHAKE], orderHref: '/venues/t/orders/o1' })
    await user.click(screen.getByRole('button', { name: 'Reembolsos por importe' }))
    expect(screen.queryByText(/Devolver paquete/)).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Ir a la venta' })).not.toBeInTheDocument()
  })

  const rechazo = () =>
    post.mockRejectedValueOnce(
      Object.assign(new Error('Request failed with status code 400'), {
        response: {
          status: 400,
          data: { code: 'PACK_MONEY_RESERVED', message: 'Texto del servidor que habla de «Ya se devolvió por fuera».' },
        },
      }),
    )
  const folio = (topeSinPaqueteCents?: number) => ({
    data: { puede: {}, caso: null, avisos: [], devolucionesDelFolio: [], paquetes: [], topeSinPaqueteCents },
  })

  async function reembolsar(user: ReturnType<typeof abrir>, monto = '80') {
    await user.click(screen.getByRole('button', { name: 'Reembolsos por importe' }))
    await user.type(screen.getByRole('textbox'), monto)
    await user.selectOptions(screen.getByRole('combobox'), 'OTHER')
    await user.click(screen.getByRole('button', { name: 'Reembolsar' }))
  }

  it('si llega PACK_MONEY_RESERVED, vuelve a leer el folio y dice hasta cuánto de esa lectura (no el tope viejo), sin hablar de «por fuera»', async () => {
    rechazo()
    get.mockResolvedValue(folio(5000))
    // $80 cabe en el tope que la pantalla conocía ($85); entre tanto otra devolución lo bajó a $50.
    const user = abrir({ topeSinPaquete: 85, orderHref: '/venues/t/orders/o1', orderId: 'o1' })
    await reembolsar(user)
    await waitFor(() => expect(toast).toHaveBeenCalled())
    const mostrado = toast.mock.calls[0][0]
    expect(get).toHaveBeenCalledWith('/api/v1/dashboard/venues/v1/orders/o1/credit-packs')
    expect(mostrado.description).toBe(
      'Ese importe tocaría el dinero del paquete. Por importe puedes devolver hasta $50.00; el paquete se devuelve en la venta, con «Devolver paquete».',
    )
    expect(mostrado.description).not.toMatch(/por fuera/)
    expect(mostrado.action.props.children.props.to).toBe('/venues/t/orders/o1')
  })

  it('si la relectura falla (o no hay cuenta), el aviso va sin cifra', async () => {
    rechazo()
    get.mockRejectedValue(new Error('Network Error'))
    const user = abrir({ topeSinPaquete: 85, orderId: 'o1' })
    await reembolsar(user)
    await waitFor(() => expect(toast).toHaveBeenCalled())
    expect(toast.mock.calls[0][0].description).toBe(
      'Ese importe tocaría el dinero del paquete: el paquete se devuelve en la venta, con «Devolver paquete».',
    )
  })

  it('PACK_MONEY_RESERVED sin el tope a la mano: el mismo aviso sin la cifra', async () => {
    rechazo()
    const user = abrir()
    await reembolsar(user, '500')
    await waitFor(() => expect(toast).toHaveBeenCalled())
    expect(toast.mock.calls[0][0].description).toBe(
      'Ese importe tocaría el dinero del paquete: el paquete se devuelve en la venta, con «Devolver paquete».',
    )
    expect(get).not.toHaveBeenCalled()
  })

  it('tras reembolsar, el folio (de donde sale el tope) se vuelve a leer', async () => {
    post.mockResolvedValueOnce({ data: {} })
    const user = abrir({ topeSinPaquete: 85, orderId: 'o1' })
    await reembolsar(user)
    await waitFor(() => expect(user.invalidar).toHaveBeenCalledWith({ queryKey: ['creditPackFolio', 'v1', 'o1'] }))
  })

  // El tope del folio es sólo de VENTA; el servidor manda a la propina lo que pase de la venta: el máximo la cuenta.
  it('cobro de $1,785 + $100 de propina con el shake ya devuelto (tope 0): el máximo es la propina, y sin la casilla, $0.00', async () => {
    const user = abrir({ topeSinPaquete: 0, venta: 0, propina: 100, maxRefundable: 100 })
    await user.click(screen.getByRole('button', { name: 'Reembolsos por importe' }))
    expect(screen.getByText('$100.00 como máximo')).toBeInTheDocument()
    await user.click(screen.getByRole('checkbox', { name: /propina/i }))
    expect(screen.getByText('$0.00 como máximo')).toBeInTheDocument()
  })

  it('con venta, tope y propina: tope + propina, sin pasar de lo que queda', async () => {
    const user = abrir({ topeSinPaquete: 85, venta: 1785, propina: 100, maxRefundable: 1885 })
    await user.click(screen.getByRole('button', { name: 'Reembolsos por importe' }))
    expect(screen.getByText('$185.00 como máximo')).toBeInTheDocument()
  })

  it('mientras el tope se lee: lo dice, no enseña máximo y «Reembolsar» queda apagado', async () => {
    const user = abrir({ topeSinLeer: 'cargando' })
    await user.click(screen.getByRole('button', { name: 'Reembolsos por importe' }))
    expect(screen.getByText('Leyendo cuánto se puede devolver sin tocar el paquete…')).toBeInTheDocument()
    expect(screen.queryByText(/como máximo/)).not.toBeInTheDocument()
    await user.type(screen.getByRole('textbox'), '50')
    await user.selectOptions(screen.getByRole('combobox'), 'OTHER')
    expect(screen.getByRole('button', { name: 'Reembolsar' })).toBeDisabled()
  })

  it('si no se pudo leer: lo dice y «Reintentar» lo vuelve a pedir', async () => {
    const reintentar = vi.fn()
    const user = abrir({ topeSinLeer: 'fallo', onReintentarTope: reintentar })
    await user.click(screen.getByRole('button', { name: 'Reembolsos por importe' }))
    expect(screen.getByText('No se pudo leer cuánto se puede devolver sin tocar el paquete.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Reintentar' }))
    expect(reintentar).toHaveBeenCalledTimes(1)
  })
})
