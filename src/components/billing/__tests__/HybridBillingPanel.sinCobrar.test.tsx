/** hz:126035cb:D19 y D20: «Tus contratos» con una función cuya renovación no se cobró: cancelarla, conservarla 3 días y pagarla. Textos reales. */
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { HybridBillingPanel } from '../HybridBillingPanel'
import { hybridBilling } from '@/services/hybridBilling.service'

const toast = vi.hoisted(() => vi.fn())
const facturas = vi.hoisted(() => vi.fn())
vi.mock('@/services/features.service', () => ({ getVenueInvoices: facturas }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/services/hybridBilling.service', () => ({ hybridBilling: { contracts: vi.fn(), cancelContract: vi.fn(), selection: vi.fn() } }))
vi.mock('../HybridCheckout', async () => ({ ...(await vi.importActual('../HybridCheckout')), HybridCheckout: () => <p>Checkout</p> }))
vi.mock('react-i18next', async () => {
  const { default: d } = await import('@/locales/es/billing.json')
  return {
    useTranslation: () => ({
      i18n: { language: 'es' },
      t: (k: string, p: Record<string, unknown> = {}) =>
        String(k.split('.').reduce((v: any, s) => v?.[s], d) ?? k).replace(/\{\{(\w+)\}\}/g, (_, s) => String(p[s])),
    }),
  }
})

const VENCIO = '2026-12-24T18:00:00.000Z'
const unMesDespues = () => new Date(Date.now() + 30 * 86_400_000).toISOString()
const contrato = (id: string, name: string, extra: object = {}) => ({
  id,
  purchaseId: 'p',
  name,
  revision: 3,
  kind: 'FEATURES',
  paymentIssue: null,
  definition: { kind: 'FEATURES', terms: { price: 230, currency: 'MXN', renewal: { kind: 'SAME_PRICE' } } },
  featureCodes: ['COMMISSIONS'],
  startsAt: '2026-11-24T18:00:00.000Z',
  paidThrough: VENCIO,
  cancelAt: null,
  endedAt: null,
  pendingFeatureCodes: [],
  pendingEffectiveAt: null,
  unpaidRenewal: { cancelsWith: [] },
  ...extra,
})
const lista = (...items: object[]) => ({ items, total: items.length, page: 1, pageSize: 10 }) as any
const COMISIONES = contrato('c1', 'Comisiones')
const pinta = (props: object = {}) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>
      <HybridBillingPanel venueId="v" canRead canManage timezone="America/Mexico_City" {...props} />
    </QueryClientProvider>,
  )
const abre = async (n = 0) => {
  await userEvent.click((await screen.findAllByRole('button', { name: 'Cancelar renovación' }))[n])
  return screen.getByRole('dialog')
}
const confirma = (dialogo: HTMLElement) => userEvent.click(within(dialogo).getByRole('button', { name: 'Sí, cancelar la renovación' }))

beforeEach(() => {
  toast.mockReset()
  facturas.mockReset().mockResolvedValue([])
  vi.mocked(hybridBilling.cancelContract).mockReset()
  vi.mocked(hybridBilling.contracts).mockReset().mockResolvedValue(lista(COMISIONES))
})

describe('«Tus contratos» con una renovación sin cobrar', () => {
  it.each([
    ['2026-12-27T18:00:00.000Z', 'La conservas hasta el 27 dic 2026.'],
    [null, 'Mientras tanto, está apagada.'],
    [undefined, 'Mientras tanto, está apagada.'],
  ])('la tarjeta dice que no vemos el pago y si la conserva (%s), y ya no «Acceso pagado hasta…»', async (accessUntil, cola) => {
    vi.mocked(hybridBilling.contracts).mockResolvedValue(lista({ ...COMISIONES, unpaidRenewal: { cancelsWith: [], accessUntil } }))
    pinta()
    expect(await screen.findByText(`Todavía no vemos el pago de la renovación del 24 dic 2026. ${cola}`)).toBeInTheDocument()
    expect(screen.queryByText(/Acceso pagado hasta/)).not.toBeInTheDocument()
  })

  it('cancela: la ventana dice que se quita hoy, manda la lista, avisa y la tarjeta cambia sin recargar', async () => {
    pinta()
    const dialogo = await abre()
    expect(dialogo).toHaveTextContent('Comisiones se quita hoy y ya no intentaremos cobrar la renovación.')
    expect(dialogo).not.toHaveTextContent('deja de renovarse')
    vi.mocked(hybridBilling.cancelContract).mockResolvedValue({ cancelAt: new Date().toISOString() } as any)
    vi.mocked(hybridBilling.contracts).mockResolvedValue(
      lista({ ...COMISIONES, unpaidRenewal: null, endedAt: new Date().toISOString(), cancelAt: new Date().toISOString() }),
    )
    await confirma(dialogo)
    expect(await screen.findByText('Contrato terminado')).toBeInTheDocument()
    expect(hybridBilling.cancelContract).toHaveBeenCalledWith('v', 'c1', 3, { alsoCancelContractIds: [] })
    expect(toast).toHaveBeenCalledWith({ title: 'Listo. Cancelamos Comisiones y no volveremos a intentar el cobro.' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('varias de la misma compra: las nombra ANTES y manda sus ids', async () => {
    const LEALTAD = contrato('c2', 'Lealtad', { unpaidRenewal: { cancelsWith: [{ id: 'c1', name: 'Comisiones' }] } })
    vi.mocked(hybridBilling.contracts).mockResolvedValue(
      lista({ ...COMISIONES, unpaidRenewal: { cancelsWith: [{ id: 'c2', name: 'Lealtad' }] } }, LEALTAD),
    )
    vi.mocked(hybridBilling.cancelContract).mockResolvedValue({ cancelAt: new Date().toISOString() } as any)
    pinta()
    const dialogo = await abre()
    expect(dialogo).toHaveTextContent(
      'Se cobran juntas y se cancelan juntas: Comisiones y Lealtad. Se quitan hoy y ya no intentaremos cobrar la renovación.',
    )
    await confirma(dialogo)
    await waitFor(() => expect(hybridBilling.cancelContract).toHaveBeenCalledWith('v', 'c1', 3, { alsoCancelContractIds: ['c2'] }))
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith({ title: 'Listo. Cancelamos Comisiones y Lealtad y no volveremos a intentar el cobro.' }),
    )
  })

  it('el banco sí había cobrado: dice hasta cuándo la conserva, nunca que se quitó', async () => {
    const fin = unMesDespues()
    vi.mocked(hybridBilling.cancelContract).mockResolvedValue({ cancelAt: fin } as any)
    pinta()
    await confirma(await abre())
    const dia = new Intl.DateTimeFormat('es-MX', { dateStyle: 'medium', timeZone: 'America/Mexico_City' }).format(new Date(fin))
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith({
        title: `El banco sí cobró la renovación: conservas Comisiones hasta el ${dia} y ya no habrá más cobros.`,
      }),
    )
  })

  it('con un ajuste puesto por Avoqado, la ventana dice que nos escriba, en su idioma y no con el texto del SERVIDOR', async () => {
    vi.mocked(hybridBilling.cancelContract).mockRejectedValueOnce({
      response: { status: 409, data: { code: 'HYBRID_CUSTOM_SUBSCRIPTION', message: 'del servidor' } },
    })
    pinta()
    const dialogo = await abre()
    await confirma(dialogo)
    expect((await within(dialogo).findByRole('alert')).textContent).toBe(
      'Tu suscripción tiene un ajuste especial. Escríbenos y la cancelamos contigo.',
    )
  })

  it('doble toque: una sola petición', async () => {
    vi.mocked(hybridBilling.cancelContract).mockReturnValue(new Promise(() => {}) as any)
    pinta()
    const boton = within(await abre()).getByRole('button', { name: 'Sí, cancelar la renovación' })
    boton.click()
    boton.click()
    await waitFor(() => expect(hybridBilling.cancelContract).toHaveBeenCalled())
    expect(hybridBilling.cancelContract).toHaveBeenCalledTimes(1)
    expect(await screen.findByText('Cancelando...')).toBeInTheDocument()
  })

  it('un rechazo deja la ventana abierta con el motivo y relee: si mientras tanto se cobró, ya no dice «se quita hoy»', async () => {
    pinta()
    const dialogo = await abre()
    const motivo = 'El banco todavía está procesando tu pago. No cancelamos nada: espera unos minutos y vuelve a intentarlo.'
    vi.mocked(hybridBilling.cancelContract).mockRejectedValueOnce({ response: { status: 409, data: { message: motivo } } })
    vi.mocked(hybridBilling.contracts).mockResolvedValue(
      lista({ ...COMISIONES, unpaidRenewal: null, revision: 4, paidThrough: '2027-01-24T18:00:00.000Z' }),
    )
    await confirma(dialogo)
    expect(await within(dialogo).findByRole('alert')).toHaveTextContent(motivo)
    await waitFor(() => expect(dialogo).toHaveTextContent('Comisiones deja de renovarse el 24 ene 2027.'))
    expect(dialogo).not.toHaveTextContent('se quita hoy')
    // Y vuelve a tocar con lo que ve ahora: la revisión nueva y sin lista.
    vi.mocked(hybridBilling.cancelContract).mockResolvedValue({ cancelAt: '2027-01-24T18:00:00.000Z' } as any)
    await confirma(dialogo)
    await waitFor(() => expect(hybridBilling.cancelContract).toHaveBeenLastCalledWith('v', 'c1', 4, {}))
  })

  it('se perdió la respuesta pero sí quedó: cierra la ventana sin decir que falló', async () => {
    pinta()
    const dialogo = await abre()
    vi.mocked(hybridBilling.cancelContract).mockRejectedValueOnce({ message: 'Network Error' })
    vi.mocked(hybridBilling.contracts).mockResolvedValue(
      lista({ ...COMISIONES, unpaidRenewal: null, endedAt: new Date().toISOString(), cancelAt: new Date().toISOString() }),
    )
    await confirma(dialogo)
    expect(await screen.findByText('Contrato terminado')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('con una devolución en revisión, la nota no pone una fecha que ya pasó', async () => {
    vi.mocked(hybridBilling.contracts).mockResolvedValue(lista({ ...COMISIONES, paymentIssue: 'HYBRID_TRANSFER_REVERSED' }))
    pinta()
    const dialogo = await abre()
    expect(dialogo).not.toHaveTextContent('La renovación terminará el')
    expect(dialogo).toHaveTextContent('Estamos revisando su acceso.')
  })

  it('quien no administra el plan no puede tocar el botón', async () => {
    pinta({ canManage: false })
    expect(await screen.findByRole('button', { name: 'Cancelar renovación' })).toBeDisabled()
  })

  it('un contrato de plan con planes libres: aquí sólo se cancela si se cobra junto con otra función', async () => {
    const plan = { definition: { ...COMISIONES.definition, basicPlan: true } }
    vi.mocked(hybridBilling.contracts).mockResolvedValue(lista({ ...COMISIONES, ...plan }))
    const { unmount } = pinta({ soloFunciones: true })
    await screen.findByRole('heading', { name: 'Comisiones' })
    expect(screen.queryByRole('button', { name: 'Cancelar renovación' })).not.toBeInTheDocument()
    unmount()
    vi.mocked(hybridBilling.contracts).mockResolvedValue(
      lista({ ...COMISIONES, ...plan, unpaidRenewal: { cancelsWith: [{ id: 'c2', name: 'Lealtad' }] } }),
    )
    pinta({ soloFunciones: true })
    expect(await screen.findByRole('button', { name: 'Cancelar renovación' })).toBeEnabled()
  })
})

describe('«Pagar»: la página de Stripe de ESA factura', () => {
  const factura = (
    hybridPurchaseId: string,
    status: string,
    hosted_invoice_url: string | null = `https://stripe.test/${hybridPurchaseId}-${status}`,
  ) => ({
    status,
    hosted_invoice_url,
    parent: { subscription_details: { metadata: { hybridPurchaseId } } },
  })
  const liga = () => screen.findByRole('link', { name: 'Pagar' })

  it('abre en otra pestaña la abierta de su compra, nunca la de otra', async () => {
    facturas.mockResolvedValue([
      factura('otra', 'open'),
      { status: 'open', hosted_invoice_url: 'https://stripe.test/plan' },
      factura('p', 'paid'),
      factura('p', 'open'),
    ])
    pinta()
    expect(await liga()).toHaveAttribute('href', 'https://stripe.test/p-open')
    expect(await liga()).toHaveAttribute('target', '_blank')
    expect(facturas).toHaveBeenCalledWith('v')
  })

  it.each([
    ['no hay factura abierta suya', {}, {}, [factura('p', 'paid'), factura('otra', 'open')]],
    ['la suya no trae página', {}, {}, [factura('p', 'open', null)]],
    ['ya terminó', { endedAt: VENCIO }, {}, [factura('p', 'open')]],
    ['ya la canceló', { cancelAt: VENCIO }, {}, [factura('p', 'open')]],
    ['está al corriente', { unpaidRenewal: null }, {}, [factura('p', 'open')]],
    ['no administra el plan', {}, { canManage: false }, [factura('p', 'open')]],
  ])('sin liga si %s', async (_, extra, props, items) => {
    facturas.mockResolvedValue(items)
    vi.mocked(hybridBilling.contracts).mockResolvedValue(lista({ ...COMISIONES, ...extra }))
    pinta(props)
    await screen.findByRole('heading', { name: 'Comisiones' })
    await new Promise(r => setTimeout(r, 20))
    expect(screen.queryByRole('link', { name: 'Pagar' })).not.toBeInTheDocument()
  })

  it('si no puede leer las facturas, la tarjeta sigue igual, sin la liga', async () => {
    facturas.mockRejectedValue({ response: { status: 403 } })
    pinta()
    expect(await screen.findByRole('button', { name: 'Cancelar renovación' })).toBeEnabled()
    await waitFor(() => expect(facturas).toHaveBeenCalled())
    expect(screen.queryByRole('link', { name: 'Pagar' })).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})
