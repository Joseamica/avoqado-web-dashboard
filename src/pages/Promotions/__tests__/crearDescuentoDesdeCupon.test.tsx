import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import CouponForm from '../CouponForm'

// La ventana «Crear Descuento» vivía dentro del formulario del cupón: al guardarla, React también enviaba el del cupón y éste se
// guardaba solo, con el descuento de antes. Aquí la lista es la de verdad (Radix), porque es ella la que borraba la elección
// nueva cuando el descuento todavía no estaba entre sus opciones.

const svc = vi.hoisted(() => ({
  params: {} as Record<string, string>,
  getCoupon: vi.fn(),
  updateCoupon: vi.fn(),
  toast: vi.fn(),
  navigate: vi.fn(),
  createCoupon: vi.fn(),
  getDiscounts: vi.fn(),
  createDiscount: vi.fn(),
}))

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'es' } }) }))
vi.mock('react-router-dom', () => ({ useNavigate: () => svc.navigate, useParams: () => svc.params }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: svc.toast }) }))
vi.mock('@/utils/datetime', async orig => ({
  ...(await orig<typeof import('@/utils/datetime')>()),
  useVenueDateTime: () => ({ venueTimezone: 'America/Mexico_City' }),
}))
vi.mock('../components/DiscountFormFields', () => ({ DiscountFormFields: () => null }))
vi.mock('../hooks/useDiscountFormData', () => ({
  useDiscountFormData: () => ({ products: [], categoryOptions: [], customerGroupOptions: [], dayOptions: [], isLoading: false }),
}))
vi.mock('@/services/coupon.service', () => ({ default: svc }))
vi.mock('@/services/discount.service', () => ({ default: svc }))

const MAYO = { id: 'd1', venueId: 'v1', name: 'Mayo', type: 'PERCENTAGE', value: 10, scope: 'ORDER', active: true }
const NUEVO = { ...MAYO, id: 'd2', name: 'Nuevo', value: 25 }

const lista = () => screen.getAllByRole('combobox', { hidden: true }).find(e => e.tagName === 'BUTTON')!
const abrirLista = () => fireEvent.keyDown(lista(), { key: 'Enter' })
const reposo = () => act(() => new Promise(r => setTimeout(r, 50)))

const pintar = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <CouponForm />
    </QueryClientProvider>,
  )

const crearDescuento = async () => {
  abrirLista()
  fireEvent.click(await screen.findByRole('button', { name: 'discounts.create.title' }))
  const crear = await screen.findByRole('button', { name: 'discounts.actions.create' })
  // Con la ventana abierta la lista ya se cerró: si no, tomaría lo tecleado como búsqueda y le robaría el foco al campo.
  expect(screen.queryByRole('listbox', { hidden: true })).toBeNull()
  fireEvent.click(crear)
  await waitFor(() => expect(svc.createDiscount).toHaveBeenCalledTimes(1))
  await reposo()
}

beforeEach(() => {
  vi.clearAllMocks()
  svc.params = {}
  svc.getDiscounts.mockResolvedValue({ data: [MAYO] })
  svc.createDiscount.mockResolvedValue(NUEVO)
  svc.createCoupon.mockResolvedValue({ id: 'c1' })
})
afterEach(cleanup)

it.each([
  ['con otro descuento ya elegido', true],
  ['sin haber elegido ninguno', false],
])(
  'crear el descuento %s no guarda el cupón, y el nuevo queda elegido',
  async (_caso, elegirAntes) => {
    // La lista nueva tarda: la elección no puede depender de que ya haya llegado.
    svc.getDiscounts.mockResolvedValueOnce({ data: [MAYO] }).mockImplementation(() => new Promise(() => {}))
    pintar()
    await screen.findByText('coupons.form.fields.discount')
    if (elegirAntes) {
      abrirLista()
      fireEvent.keyDown(await screen.findByRole('option', { name: /Mayo/ }), { key: 'Enter' })
      await waitFor(() => expect(lista().textContent).toContain('Mayo'))
    }

    await crearDescuento()

    expect(svc.createCoupon).not.toHaveBeenCalled()
    expect(svc.navigate).not.toHaveBeenCalled()
    expect(screen.queryByText('coupons.form.validation.discountRequired')).toBeNull()
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(lista().textContent).toContain('Nuevo')

    fireEvent.click(screen.getByRole('button', { name: 'coupons.actions.save' }))
    await waitFor(() => expect(svc.createCoupon).toHaveBeenCalledTimes(1))
    expect(svc.createCoupon.mock.calls[0][1]).toMatchObject({ discountId: 'd2' })
  },
  15_000,
)

it('editar un cupón cuyo descuento está apagado (no viene en la lista) enseña su nombre y sí se guarda', async () => {
  svc.params = { couponId: 'c1' }
  svc.getDiscounts.mockResolvedValue({ data: [MAYO] })
  svc.getCoupon.mockResolvedValue({
    id: 'c1',
    discountId: 'd9',
    discount: { ...MAYO, id: 'd9', name: 'Apagado' },
    code: 'VIEJO',
    active: true,
  })
  svc.updateCoupon.mockResolvedValue({})
  pintar()
  await screen.findByText('coupons.form.fields.discount')
  await waitFor(() => expect(lista().textContent).toContain('Apagado'))

  fireEvent.click(screen.getByRole('button', { name: 'coupons.actions.save' }))
  await waitFor(() => expect(svc.updateCoupon).toHaveBeenCalledTimes(1))
})
