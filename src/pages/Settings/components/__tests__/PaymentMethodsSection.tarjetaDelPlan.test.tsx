/**
 * hz:126035cb:D13: la dueña sabe con qué tarjeta se cobra su plan antes de borrarla. El SERVIDOR lo dice por tarjeta (`cobroDelPlan`):
 * con ella se cobra, con ella no (`null`) o no se pudo saber (sin el campo); sólo en el primer caso la pantalla afirma algo.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import es from '@/locales/es/billing.json'
import en from '@/locales/en/billing.json'

const red = vi.hoisted(() => ({ tarjetas: [] as unknown[], borrar: vi.fn(), predeterminar: vi.fn() }))
vi.mock('@/api', () => ({
  default: { get: async () => ({ data: { data: red.tarjetas } }), put: red.predeterminar, delete: red.borrar },
}))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true, role: 'OWNER' }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
// La sucursal está en Tijuana: el cobro es a las 07:30 UTC del 24, que allá todavía es el 23.
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: { timezone: 'America/Tijuana' } }) }))
vi.mock('@/components/AddPaymentMethodDialog', () => ({
  AddPaymentMethodDialog: ({ open }: { open: boolean }) => (open ? <div>ventana-agregar-tarjeta</div> : null),
}))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, v: Record<string, string> = {}) =>
      String(key.split('.').reduce<any>((o, k) => o?.[k], es) ?? key).replace(/{{(\w+)}}/g, (_, k) => v[k] ?? ''),
    i18n: { language: 'es' },
  }),
}))

import { PaymentMethodsSection } from '../PaymentMethodsSection'

const FECHA = '2027-01-24T07:30:00.000Z'
const tarjeta = (id: string, o: object = {}) => ({
  id,
  isDefault: false,
  // Los mismos últimos 4 en todas: sólo el id las distingue.
  card: { brand: 'visa', last4: '4242', exp_month: 1, exp_year: 2030 },
  ...o,
})
const MARCA = 'Con ésta se paga tu plan'
const deHoy = es.paymentMethods.deleteDialog

const pintar = async (...tarjetas: object[]) => {
  red.tarjetas = tarjetas
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <PaymentMethodsSection venueId="v1" />
    </QueryClientProvider>,
  )
  await screen.findAllByText('•••• 4242')
}
const eliminar = (i = 0) => {
  fireEvent.click(screen.getAllByRole('button', { name: es.paymentMethods.removeButton })[i])
  return within(screen.getByRole('alertdialog'))
}

describe('PaymentMethodsSection · la tarjeta con la que se cobra el plan', () => {
  beforeEach(() => {
    red.borrar.mockReset().mockResolvedValue({})
    red.predeterminar.mockReset()
  })

  it('la marca sólo a ella, aunque otra termine igual y sea la predeterminada', async () => {
    await pintar(tarjeta('pm1', { isDefault: true, cobroDelPlan: null }), tarjeta('pm2', { cobroDelPlan: { fecha: FECHA } }))
    expect(screen.getAllByText(MARCA)).toHaveLength(1)
    // La de la predeterminada sigue con la ventana de hoy.
    expect(eliminar(0).getByText(deHoy.description)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'common:cancel' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(eliminar(1).queryByText(deHoy.description)).toBeNull()
  })

  it('al eliminarla dice qué día no habrá con qué cobrar, en la zona de la sucursal; «Eliminar de todas formas» la borra', async () => {
    await pintar(tarjeta('pm1', { cobroDelPlan: { fecha: FECHA } }))
    const ventana = eliminar()
    expect(
      ventana.getByText('Con esta tarjeta se cobra tu plan. Si la eliminas, el 23 ene 2027 no habrá con qué cobrarlo.'),
    ).toBeInTheDocument()
    expect(ventana.getAllByRole('button').map(b => b.textContent)).toEqual(['Elegir otra', 'Eliminar de todas formas'])
    fireEvent.click(ventana.getByRole('button', { name: 'Eliminar de todas formas' }))
    await waitFor(() => expect(red.borrar).toHaveBeenCalledWith('/api/v1/dashboard/venues/v1/payment-methods/pm1'))
  })

  it('sin una fecha segura (el pago está atrasado), lo dice sin fecha', async () => {
    await pintar(tarjeta('pm1', { cobroDelPlan: { fecha: null } }))
    expect(eliminar().getByText('Con esta tarjeta se cobra tu plan. Si la eliminas, no habrá con qué cobrarlo.')).toBeInTheDocument()
  })

  it('«Elegir otra» con otra tarjeta: regresa a la lista y no cambia nada', async () => {
    await pintar(tarjeta('pm1', { isDefault: true, cobroDelPlan: { fecha: FECHA } }), tarjeta('pm2', { cobroDelPlan: null }))
    fireEvent.click(eliminar().getByRole('button', { name: 'Elegir otra' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(screen.getByRole('button', { name: es.paymentMethods.setDefaultButton })).toBeEnabled()
    expect(screen.queryByText('ventana-agregar-tarjeta')).toBeNull()
    expect(red.borrar).not.toHaveBeenCalled()
    expect(red.predeterminar).not.toHaveBeenCalled()
  })

  it('«Elegir otra» cuando es la única: abre «Agregar»', async () => {
    await pintar(tarjeta('pm1', { isDefault: true, cobroDelPlan: { fecha: FECHA } }))
    fireEvent.click(eliminar().getByRole('button', { name: 'Elegir otra' }))
    expect(await screen.findByText('ventana-agregar-tarjeta')).toBeInTheDocument()
    expect(red.borrar).not.toHaveBeenCalled()
  })

  it('si el SERVIDOR no lo supo (o es de antes), la lista y la ventana son las de hoy, y cancelar no abre «Agregar»', async () => {
    await pintar(tarjeta('pm1', { isDefault: true }))
    expect(screen.queryByText(MARCA)).toBeNull()
    const ventana = eliminar()
    expect(ventana.getByText(deHoy.description)).toBeInTheDocument()
    expect(ventana.getAllByRole('button').map(b => b.textContent)).toEqual(['common:cancel', deHoy.confirm])
    fireEvent.click(ventana.getByRole('button', { name: 'common:cancel' }))
    expect(screen.queryByText('ventana-agregar-tarjeta')).toBeNull()
  })

  it('el inglés trae los mismos textos', () => {
    expect(Object.keys(en.paymentMethods.deleteDialog.plan)).toEqual(Object.keys(es.paymentMethods.deleteDialog.plan))
    expect(en.paymentMethods.planBadge).toBeTruthy()
  })
})
