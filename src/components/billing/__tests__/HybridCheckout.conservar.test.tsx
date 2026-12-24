// hz:e5b93316:D6 · «Pasar a Gratis y conservar funciones»: la misma ventana de compra, abierta desde la columna Gratis. Reemplaza el plan
// (CAMBIAR) o elige en sus 3 días (ELEGIR); lo que se cobra, se descuenta y se deja sale de la cotización del SERVIDOR.
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createInstance } from 'i18next'
import { I18nextProvider } from 'react-i18next'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import billing from '@/locales/es/billing.json'
import common from '@/locales/es/common.json'
import { readHybridDraft, saveHybridAttempt, saveHybridDraft } from '@/lib/hybridIntent'
import { getDowngradePreview, type PasarAGratisConNombres } from '@/services/features.service'
import { hybridBilling, type FeatureGridEntry } from '@/services/hybridBilling.service'
import { HybridCheckout } from '../HybridCheckout'

vi.mock('@/services/hybridBilling.service', () => ({
  hybridBilling: Object.fromEntries(
    ['offers', 'offer', 'current', 'purchase', 'quote', 'accept', 'resume', 'cancel', 'replacements', 'featureGrid'].map(k => [k, vi.fn()]),
  ),
}))
vi.mock('@/services/features.service', () => ({ getDowngradePreview: vi.fn() }))
vi.mock('@/api', () => ({
  getConnectionStatus: () => ({ isOnline: true, isServerReachable: true }),
  subscribeToConnection: () => () => {},
}))
vi.mock('../FeatureCatalogBrowser', () => ({ FeatureCatalogBrowser: () => null }))
// La cuadrícula: sus fechas no importan aquí.
vi.mock('@/utils/datetime', () => ({ useVenueDateTime: () => ({ formatDate: (v: string) => v.slice(0, 10) }) }))
vi.mock('@/hooks/usePlanOffer', async () => {
  const f = await import('@/hooks/__tests__/planOfferFixtures')
  return f.moduloDelHookConOferta(() => f.ofertaActual.valor)
})

const i18n = createInstance()
beforeAll(async () => {
  await i18n.init({ lng: 'es', fallbackLng: false, interpolation: { escapeValue: false }, resources: { es: { billing, common } } })
})

const NOMBRE = billing.hybrid.featureNames
const funcion = (code: string, price: number, source: FeatureGridEntry['access']['source'], soloPorLaGracia = false): FeatureGridEntry => ({
  id: code,
  featureCode: code,
  names: { es: code, en: code, fr: code },
  description: '',
  category: 'money',
  minimumTier: 'PRO',
  offering: 'CONFIGURABLE',
  access: { source, contractId: null, paidThrough: null, cancelAt: null, ...(soloPorLaGracia ? { soloPorLaGracia: true } : {}) },
  offer: {
    publicationId: `pub_${code}`,
    campaignId: 'c',
    name: code,
    kind: 'FEATURES',
    planTier: null,
    price,
    renewal: 'SAME_PRICE',
    renewalPrice: null,
    promotionCycles: null,
    includedFeatureCodes: [code],
    listPrice: price,
  },
})
const CAMBIAR: PasarAGratisConNombres = {
  como: 'CAMBIAR',
  motivo: null,
  planName: 'Pro',
  subscriptionId: 'sub_plan',
  seRenueva: true,
  termina: '2027-01-04T16:34:00.000Z',
  eligeHasta: '2027-01-07T16:34:00.000Z',
  plan: 'Pro',
  gratis: 'Gratis',
}
const ELEGIR: PasarAGratisConNombres = { ...CAMBIAR, como: 'ELEGIR', subscriptionId: null, seRenueva: false }

const cotizacion = (quote: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) => ({
  id: 'compra1',
  status: 'QUOTED',
  quoteHash: 'h',
  quoteExpiresAt: '2099-01-01T00:00:00.000Z',
  paymentExpiresAt: null,
  lastIssue: null,
  quote: {
    schemaVersion: 1,
    lines: [
      {
        publicationId: 'pub_RESERVATIONS',
        name: 'Reservas y citas',
        kind: 'FEATURES',
        featureCodes: ['RESERVATIONS'],
        terms: {
          currency: 'MXN',
          interval: 'MONTHLY',
          price: 350,
          taxIncluded: true,
          promotionCycles: null,
          renewal: { kind: 'SAME_PRICE' },
        },
      },
    ],
    total: '350.00',
    credit: '411.19',
    dueNow: '0.00',
    creditBalanceAfter: '61.19',
    existingBalance: '0.00',
    replaces: ['sub_plan'],
    droppedFeatureCodes: ['LOYALTY_PROGRAM'],
    featureCodes: ['RESERVATIONS'],
    ...quote,
  },
  ...extra,
})

let client: QueryClient
const montar = (pasarAGratis: PasarAGratisConNombres | null = CAMBIAR, conservando = true) =>
  render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={client}>
        <HybridCheckout venueId="venue" sinPlanes pasarAGratis={pasarAGratis} conservando={conservando} />
      </QueryClientProvider>
    </I18nextProvider>,
  )
const casilla = (nombre: string) => screen.findByRole('checkbox', { name: `Marcar ${nombre}` })
const revisar = async () => {
  const boton = screen.getByRole('button', { name: 'Revisar cotización' })
  await waitFor(() => expect(boton).toBeEnabled())
  await userEvent.click(boton)
}

beforeEach(() => {
  const values = new Map<string, string>()
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => values.get(k) ?? null,
      setItem: (k: string, v: string) => values.set(k, v),
      removeItem: (k: string) => values.delete(k),
    },
  })
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  for (const leer of Object.values(hybridBilling)) vi.mocked(leer).mockReset()
  vi.mocked(getDowngradePreview).mockReset()
  vi.mocked(getDowngradePreview).mockResolvedValue({ required: false, cap: 2, currentActive: 1, keepMax: 2, staff: [] })
  vi.mocked(hybridBilling.current).mockResolvedValue(null)
  vi.mocked(hybridBilling.offers).mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 6 } as never)
  vi.mocked(hybridBilling.replacements).mockResolvedValue({
    items: [
      { subscriptionId: 'sub_plan', featureCodes: ['RESERVATIONS', 'LOYALTY_PROGRAM', 'CHATBOT'], replaceable: true },
      { subscriptionId: 'sub_suelta', featureCodes: ['COMMISSIONS'], replaceable: true },
    ],
    total: 2,
    standaloneFeatureCodes: ['CHATBOT'],
  })
  vi.mocked(hybridBilling.featureGrid).mockResolvedValue({
    catalogVersion: '1',
    purchasesEnabled: true,
    plans: { PRO: null, PREMIUM: null },
    entries: [
      funcion('RESERVATIONS', 350, 'PLAN'),
      funcion('LOYALTY_PROGRAM', 290, 'PLAN'),
      funcion('COMMISSIONS', 230, 'CONTRACT'),
      funcion('CFDI', 288, 'NONE'),
    ],
  } as never)
  vi.mocked(hybridBilling.quote).mockResolvedValue(cotizacion() as never)
})

describe('con su plan corriendo (CAMBIAR)', () => {
  it('salen las de su plan con su precio; lo que no marca se dice como lo que deja, y todo viaja en la cotización', async () => {
    montar()
    expect(await casilla(NOMBRE.LOYALTY_PROGRAM)).toHaveTextContent('/mes')
    // Ni la que ya paga aparte ni una que su plan no trae.
    expect(screen.getAllByRole('checkbox')).toHaveLength(2)
    await userEvent.click(await casilla(NOMBRE.RESERVATIONS))
    const dejas = await screen.findByTestId('conservar-dejas')
    expect(dejas).toHaveTextContent(NOMBRE.LOYALTY_PROGRAM)
    expect(dejas).not.toHaveTextContent(NOMBRE.CHATBOT) // Gratis la trae: no la deja.
    await revisar()
    await waitFor(() =>
      expect(hybridBilling.quote).toHaveBeenCalledWith('venue', {
        lines: [{ publicationId: 'pub_RESERVATIONS', selectedFeatureCodes: [] }],
        replaceSubscriptionIds: ['sub_plan'],
        dropFeatureCodes: ['LOYALTY_PROGRAM'],
      }),
    )
  })

  it('dice qué pasa con su plan y cómo usarlo hasta el final: con un plan nuevo, hasta cuándo elige', async () => {
    montar()
    expect(await screen.findByText(/Tu Pro termina en cuanto se confirme tu pago/)).toBeInTheDocument()
    expect(screen.getByText(/hasta el 4 ene 2027, 10:34 a.m..*quita tu tarjeta.*hasta el 7 ene 2027, 10:34 a.m./)).toBeInTheDocument()
  })

  it.each([
    [true, /se cobra otra vez el 4 ene 2027, 10:34 a.m./],
    [false, /termina el 4 ene 2027, 10:34 a.m. y a esa hora se apagan/],
  ])('un plan de antes (se renueva: %s) no promete 3 días: dice el día y la hora', async (seRenueva, texto) => {
    montar({ ...CAMBIAR, planName: null, eligeHasta: null, seRenueva })
    expect(await screen.findByText(texto)).toBeInTheDocument()
    expect(screen.queryByText(/quita tu tarjeta/)).toBeNull()
  })

  it('con personas de más, elige quién se queda antes de cotizar', async () => {
    vi.mocked(getDowngradePreview).mockResolvedValue({
      required: true,
      cap: 2,
      currentActive: 3,
      keepMax: 2,
      staff: [{ staffVenueId: 'sv1', isOwner: true, firstName: 'Ana', lastName: 'A', role: 'OWNER', email: null }],
    } as never)
    montar()
    await userEvent.click(await casilla(NOMBRE.RESERVATIONS))
    await revisar()
    await userEvent.click(await screen.findByRole('button', { name: billing.plan.downgrade.payCta }))
    await waitFor(() => expect(hybridBilling.quote).toHaveBeenCalledTimes(1))
    expect(vi.mocked(hybridBilling.quote).mock.calls[0][1]).toMatchObject({ keepStaffVenueIds: ['sv1'] })
  })

  it('no lee ni pisa la selección guardada de la compra de siempre', async () => {
    const guardada = { lines: [{ id: 'pub_x', slug: 'x', codes: [] }], replace: [], drop: [] }
    saveHybridDraft('venue', guardada)
    montar()
    await userEvent.click(await casilla(NOMBRE.RESERVATIONS))
    expect(hybridBilling.offer).not.toHaveBeenCalled()
    expect(readHybridDraft('venue')).toMatchObject(guardada)
  })
})

describe('la cotización', () => {
  const abrir = async (quote = {}, extra = {}, pasar: PasarAGratisConNombres | null = CAMBIAR, conservando = false) => {
    // Como al recargar: la compra cotizada se retoma sin haber tocado el botón.
    saveHybridAttempt('venue', { id: 'compra1', clientKey: 'k' })
    vi.mocked(hybridBilling.purchase).mockResolvedValue(cotizacion(quote, extra) as never)
    montar(pasar, conservando)
    await screen.findByRole('heading', { name: billing.hybrid.quoteTitle })
  }

  it('reemplaza su plan por funciones: se paga aquí, también tras recargar', async () => {
    await abrir()
    expect(screen.getByText('En cuanto se confirme, tu Pro termina.')).toBeInTheDocument()
    expect(screen.queryByText(billing.hybrid.planHablar)).toBeNull()
    await userEvent.click(screen.getByRole('checkbox'))
    expect(screen.getByRole('button', { name: 'Aceptar y confirmar' })).toBeEnabled()
  })

  const cuenta = () =>
    [...document.querySelectorAll('[data-tour="hybrid-quote"] dl > div')].map(d =>
      [...d.children].map(x => x.textContent!.replace(/[\u00a0\u202f]/g, ' ')),
    )
  it.each([
    [
      'baja de plan: lo no usado resta, y el $0 no se pinta',
      { credit: '210.86', dueNow: '139.14', creditBalanceAfter: '0.00' },
      [
        ['Precio mensual inicial', '$350.00'],
        ['Descuento por lo que ya habías pagado y no usaste', '−$210.86'],
        ['Total a pagar hoy', '$139.14'],
      ],
    ],
    [
      'ya tenía saldo a favor, y le sobra',
      { existingBalance: '-20.00', creditBalanceAfter: '81.19' },
      [
        ['Precio mensual inicial', '$350.00'],
        ['Descuento por lo que ya habías pagado y no usaste', '−$411.19'],
        ['Saldo a favor que ya tenías', '−$20.00'],
        ['Total a pagar hoy', '$0.00'],
        ['Saldo a favor después de este pago', '$81.19'],
      ],
    ],
    [
      'debía algo de antes; una función suelta, sin descuento',
      { replaces: [], droppedFeatureCodes: [], credit: '0.00', existingBalance: '4.56', dueNow: '354.56', creditBalanceAfter: '0.00' },
      [
        ['Precio mensual inicial', '$350.00'],
        ['Saldo pendiente', '+$4.56'],
        ['Total a pagar hoy', '$354.56'],
      ],
    ],
  ])('la cuenta se lee como suma: %s', async (_caso, quote, esperada) => {
    await abrir(quote)
    expect(cuenta()).toEqual(esperada)
    // A 390 px el «−» se quedaba solo en un renglón y el importe bajaba al siguiente.
    document.querySelectorAll('[data-tour="hybrid-quote"] dd').forEach(dd => expect(dd).toHaveClass('whitespace-nowrap'))
  })

  it('una cotización que SÍ trae un plan sigue diciendo que hable con nosotros', async () => {
    const [linea] = cotizacion().quote.lines
    await abrir({ lines: [{ ...linea, kind: 'PLAN' }] })
    expect(screen.getByText(billing.hybrid.planHablar)).toBeInTheDocument()
    expect(screen.queryByRole('checkbox')).toBeNull()
  })

  it('con $0 hoy dice a qué tarjeta van los siguientes, y que su saldo a favor se usa solo', async () => {
    await abrir({}, { paymentCard: { last4: '4242', brand: 'visa' } })
    expect(screen.getByText('Tus siguientes cobros van a tu tarjeta ••4242.')).toBeInTheDocument()
    expect(screen.getByText(/Tu saldo a favor se usa solo en tus siguientes cobros/)).toBeInTheDocument()
  })

  it('menos de $10 hoy: dice que se suman al siguiente cobro', async () => {
    await abrir({ creditBalanceAfter: '0.00', seSumaAlSiguiente: '3.20' })
    expect(screen.getByText(/3\.20 de hoy se suman a tu siguiente cobro/)).toBeInTheDocument()
    expect(screen.queryByText(/saldo a favor se usa solo/)).toBeNull()
  })

  it('lo que ya paga aparte sigue siendo otro cobro; en una compra que no toca su plan no se dice', async () => {
    await abrir()
    expect(await screen.findByText(`Aparte sigues pagando ${NOMBRE.COMMISSIONS}: es otro cobro.`)).toBeInTheDocument()
  })

  it('una compra suelta de siempre no nombra su plan', async () => {
    await abrir({ replaces: [], droppedFeatureCodes: [] })
    await waitFor(() => expect(hybridBilling.replacements).toHaveBeenCalled())
    expect(screen.queryByText(/tu Pro termina/)).toBeNull()
    expect(screen.queryByText(/es otro cobro/)).toBeNull()
  })
})

describe('en sus 3 días (ELEGIR)', () => {
  beforeEach(() => {
    vi.mocked(hybridBilling.replacements).mockResolvedValue({ items: [], total: 0, standaloneFeatureCodes: ['CHATBOT'] })
    vi.mocked(hybridBilling.featureGrid).mockResolvedValue({
      catalogVersion: '1',
      purchasesEnabled: true,
      plans: { PRO: null, PREMIUM: null },
      entries: [funcion('RESERVATIONS', 350, 'PLAN', true), funcion('LOYALTY_PROGRAM', 290, 'PLAN', true)],
    } as never)
  })

  it('elige sin reemplazar nada, sin preguntar quién se queda, y dice hasta cuándo', async () => {
    montar(ELEGIR)
    expect(await screen.findByText(/Tu Pro ya terminó.*antes del 7 ene 2027, 10:34 a.m./)).toBeInTheDocument()
    await userEvent.click(await casilla(NOMBRE.RESERVATIONS))
    await revisar()
    await waitFor(() => expect(hybridBilling.quote).toHaveBeenCalled())
    expect(vi.mocked(hybridBilling.quote).mock.calls[0][1]).toEqual({
      lines: [{ publicationId: 'pub_RESERVATIONS', selectedFeatureCodes: [] }],
      replaceSubscriptionIds: [],
      dropFeatureCodes: [],
    })
    expect(getDowngradePreview).not.toHaveBeenCalled()
  })

  it('la compra de siempre también las deja marcar, con su precio', async () => {
    montar(ELEGIR, false)
    const reservas = await casilla(NOMBRE.RESERVATIONS)
    expect(within(reservas).getByText(/\/mes/)).toBeInTheDocument()
  })
})
