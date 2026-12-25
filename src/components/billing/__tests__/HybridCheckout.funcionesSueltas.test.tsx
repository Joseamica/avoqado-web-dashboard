// Planes libres B4: con `sinPlanes`, la compra enseña arriba las funciones con precio que la dueña puede agregar hoy; las promociones,
// si hay, siguen debajo. Sin `sinPlanes` (la página de hoy y el alta) ni siquiera se lee la cuadrícula.
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createInstance } from 'i18next'
import { I18nextProvider } from 'react-i18next'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import billing from '@/locales/es/billing.json'
import common from '@/locales/es/common.json'
import { readHybridDraft, saveHybridDraft } from '@/lib/hybridIntent'
import { hybridBilling, type FeatureGridEntry, type FeatureGridOffer, type HybridOffer } from '@/services/hybridBilling.service'
import { HybridCheckout } from '../HybridCheckout'

vi.mock('@/services/hybridBilling.service', () => ({
  hybridBilling: Object.fromEntries(
    ['offers', 'offer', 'current', 'purchase', 'quote', 'accept', 'resume', 'cancel', 'replacements', 'featureGrid'].map(k => [k, vi.fn()]),
  ),
}))
vi.mock('@/api', () => ({
  getConnectionStatus: () => ({ isOnline: true, isServerReachable: true }),
  subscribeToConnection: () => () => {},
}))
vi.mock('../FeatureCatalogBrowser', () => ({
  FeatureCatalogBrowser: ({ selection }: { selection: { selectedCodes: string[]; onChange: (codes: string[]) => void } }) => (
    <button onClick={() => selection.onChange([...selection.selectedCodes, ['CFDI', 'LOYALTY_PROGRAM'][selection.selectedCodes.length]])}>
      Elegir otra
    </button>
  ),
}))
vi.mock('@/utils/datetime', () => ({ useVenueDateTime: () => ({ formatDate: (value: string) => value.slice(0, 10) }) }))
vi.mock('@/hooks/usePlanOffer', async () => {
  const f = await import('@/hooks/__tests__/planOfferFixtures')
  return f.moduloDelHookConOferta(() => f.ofertaActual.valor)
})

const i18n = createInstance()
beforeAll(async () => {
  await i18n.init({ lng: 'es', fallbackLng: false, interpolation: { escapeValue: false }, resources: { es: { billing, common } } })
})

const funcion = (code: string, price: number | null, extra: Partial<FeatureGridEntry> = {}): FeatureGridEntry => ({
  id: code,
  featureCode: code,
  names: { es: code, en: code, fr: code },
  description: '',
  category: 'money',
  minimumTier: 'PRO',
  offering: 'CONFIGURABLE',
  access: { source: 'NONE', contractId: null, paidThrough: null, cancelAt: null },
  offer:
    price === null
      ? null
      : {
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
  ...extra,
})
const deTuPlan = { access: { source: 'PLAN', contractId: null, paidThrough: null, cancelAt: null } } as const
const LEALTAD = funcion('LOYALTY_PROGRAM', 230.84, { category: 'customers' }) // $199 + IVA
const CFDI = funcion('CFDI', 288.84) // $249 + IVA
const RESERVAS = funcion('RESERVATIONS', 230.84, { category: 'team', ...deTuPlan })

const promocion = (id: string, name: string, codes: string[]) =>
  ({
    id,
    name,
    slug: id.replace('pub_', '').toLowerCase(),
    definition: {
      schemaVersion: 1,
      kind: 'FEATURES',
      featureCodes: codes,
      terms: {
        currency: 'MXN',
        interval: 'MONTHLY',
        price: 199,
        taxIncluded: true,
        promotionCycles: null,
        renewal: { kind: 'SAME_PRICE' },
      },
    },
    includedFeatureCodes: codes,
    purchaseAvailable: true,
    placesRemaining: null,
    endsAt: null,
  }) as unknown as HybridOffer

const cuadricula = (entries: FeatureGridEntry[], purchasesEnabled = true, planesDeLaOferta?: Record<string, FeatureGridOffer>) =>
  vi
    .mocked(hybridBilling.featureGrid)
    .mockResolvedValue({ catalogVersion: '1', purchasesEnabled, plans: { PRO: null, PREMIUM: null }, planesDeLaOferta, entries } as never)
const promociones = (...items: HybridOffer[]) =>
  vi.mocked(hybridBilling.offers).mockResolvedValue({ items, total: items.length, page: 1, pageSize: 6 } as never)

let client: QueryClient
const montar = (sinPlanes = true, onClose?: () => void) =>
  render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={client}>
        <HybridCheckout venueId="venue" sinPlanes={sinPlanes} onClose={onClose} />
      </QueryClientProvider>
    </I18nextProvider>,
  )
const casilla = (nombre: string) => screen.findByRole('checkbox', { name: `Marcar ${nombre}` })
const NOMBRE = { cfdi: billing.hybrid.featureNames.CFDI, lealtad: billing.hybrid.featureNames.LOYALTY_PROGRAM }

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
  vi.mocked(hybridBilling.current).mockResolvedValue(null)
  vi.mocked(hybridBilling.replacements).mockResolvedValue({ items: [], total: 0, standaloneFeatureCodes: [] })
  cuadricula([LEALTAD, CFDI, RESERVAS])
  promociones()
})

it('sin promociones: ve sus funciones con precio, marca una y la cotiza por su publicación', async () => {
  vi.mocked(hybridBilling.quote).mockRejectedValue(new Error('hasta aquí'))
  montar()
  expect(await screen.findByRole('heading', { name: 'Funciones' })).toBeInTheDocument()
  expect(await casilla(NOMBRE.lealtad)).toHaveTextContent('199.00/mes + IVA')
  const cfdi = await casilla(NOMBRE.cfdi)
  await userEvent.click(cfdi)
  expect(cfdi).toBeChecked()
  const seleccion = screen.getByRole('heading', { name: 'Tu selección' }).parentElement as HTMLElement
  expect(within(seleccion).getByRole('heading', { name: NOMBRE.cfdi })).toBeInTheDocument()
  // La barra dice las dos cifras, con las palabras de la página de siempre.
  expect(screen.getByTestId('hybrid-cart-bar')).toHaveTextContent(/249\.00 \+ IVA = .*288\.84 al mes/)
  const revisar = screen.getByRole('button', { name: 'Revisar cotización' })
  await waitFor(() => expect(revisar).toBeEnabled())
  await userEvent.click(revisar)
  await waitFor(() =>
    expect(hybridBilling.quote).toHaveBeenCalledWith('venue', {
      lines: [{ publicationId: 'pub_CFDI', selectedFeatureCodes: [] }],
      replaceSubscriptionIds: [],
      dropFeatureCodes: [],
    }),
  )
})

it('sólo salen las que puede agregar: ni la de su plan, ni la que no tiene precio, ni una etiqueta de plan', async () => {
  cuadricula([LEALTAD, CFDI, RESERVAS, funcion('CHATBOT', null, { category: 'ai' })])
  montar()
  await casilla(NOMBRE.cfdi)
  expect(screen.getAllByRole('checkbox')).toHaveLength(2)
  expect(screen.queryByText(billing.hybrid.featureNames.RESERVATIONS)).toBeNull()
  expect(screen.queryByText(billing.hybrid.featureNames.CHATBOT)).toBeNull()
  expect(screen.queryByText('Pro')).toBeNull()
  expect(screen.getByText('Clientes · 1')).toBeInTheDocument()
  expect(screen.getByText(billing.hybrid.introSinPlanes)).toBeInTheDocument()
})

it('sin promociones publicadas no salen el buscador, «0 ofertas» ni «No hay ofertas»', async () => {
  montar()
  await casilla(NOMBRE.cfdi)
  await waitFor(() => expect(screen.queryByRole('status')).toBeNull())
  expect(screen.queryByRole('textbox')).toBeNull()
  expect(screen.queryByText('0 ofertas')).toBeNull()
  expect(screen.queryByText(billing.hybrid.empty)).toBeNull()
})

it('la compra de hoy (sin `sinPlanes`) no cambia: ni una lectura de más, y su lista vacía dice lo de siempre', async () => {
  montar(false)
  expect(await screen.findByText(billing.hybrid.empty)).toBeInTheDocument()
  expect(screen.getByText('0 ofertas')).toBeInTheDocument()
  expect(screen.getByRole('textbox', { name: billing.hybrid.search })).toBeInTheDocument()
  expect(screen.getByText(billing.hybrid.intro)).toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: 'Funciones' })).toBeNull()
  expect(hybridBilling.featureGrid).not.toHaveBeenCalled()
})

describe('la cuadrícula no cargó', () => {
  const vacios = [billing.hybrid.yaLasTrae, billing.hybrid.sinMasFunciones, billing.hybrid.empty]

  it('lo dice con «Reintentar», nunca «no hay», y al reintentar salen', async () => {
    vi.mocked(hybridBilling.featureGrid).mockRejectedValueOnce(new Error('network'))
    montar()
    const aviso = await screen.findByRole('alert')
    expect(aviso).toHaveTextContent(billing.plan.page.gridError)
    await waitFor(() => expect(screen.queryByRole('status')).toBeNull())
    for (const vacio of vacios) expect(screen.queryByText(vacio)).toBeNull()
    await userEvent.click(within(aviso).getByRole('button', { name: 'Reintentar' }))
    expect(await casilla(NOMBRE.cfdi)).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  // «Tu plan» lee `['featureGrid', venueId]`: si esa lectura falla deja de pintarse y cierra esta ventana. La de aquí no la toca.
  it('no deja en error la lectura de «Tu plan», y lo que refresca a aquélla refresca a ésta', async () => {
    client.setQueryData(['featureGrid', 'venue'], { entries: [] })
    vi.mocked(hybridBilling.featureGrid).mockRejectedValueOnce(new Error('network'))
    montar()
    await screen.findByRole('alert')
    expect(client.getQueryState(['featureGrid', 'venue'])?.status).toBe('success')
    await act(() => client.invalidateQueries({ queryKey: ['featureGrid', 'venue'] }))
    expect(await casilla(NOMBRE.cfdi)).toBeInTheDocument()
  })

  it('un precio guardado de una apertura anterior no se enseña', async () => {
    const { unmount } = montar()
    await casilla(NOMBRE.cfdi)
    unmount()
    let responder: (error: Error) => void = () => undefined
    vi.mocked(hybridBilling.featureGrid).mockReturnValue(new Promise((_, rechazar) => void (responder = rechazar)) as never)
    montar()
    expect(await screen.findByRole('status')).toHaveTextContent(billing.catalog.loading)
    expect(screen.queryByRole('checkbox')).toBeNull()
    await act(async () => responder(new Error('network')))
    expect(await screen.findByText(billing.plan.page.gridError)).toBeInTheDocument()
    expect(screen.queryByRole('checkbox')).toBeNull()
  })
})

describe('nada que agregar y ninguna promoción', () => {
  it.each([
    ['todas las trae su plan', [RESERVAS, funcion('CFDI', 288.84, deTuPlan)], billing.hybrid.yaLasTrae],
    ['hay una sin precio', [RESERVAS, funcion('CHATBOT', null)], billing.hybrid.sinMasFunciones],
    [
      'una la compró aparte',
      [RESERVAS, funcion('CFDI', null, { access: { source: 'CONTRACT', contractId: 'c1', paidThrough: null, cancelAt: null } })],
      billing.hybrid.sinMasFunciones,
    ],
  ])('%s: lo dice en llano', async (_, entries, frase) => {
    cuadricula(entries)
    montar()
    expect(await screen.findByText(frase)).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Funciones' })).toBeNull()
    expect(screen.queryByRole('textbox')).toBeNull()
  })

  it('con las promociones caídas no dice que no hay: enseña su error', async () => {
    cuadricula([RESERVAS])
    vi.mocked(hybridBilling.offers).mockRejectedValue(new Error('network'))
    montar()
    expect(await screen.findByRole('alert')).toHaveTextContent(billing.hybrid.error)
    expect(screen.queryByText(billing.hybrid.yaLasTrae)).toBeNull()
  })
})

it('con las compras cerradas: las que no tiene, sin precio ni casilla', async () => {
  cuadricula([funcion('CFDI', null), RESERVAS], false)
  montar()
  expect(await screen.findByText(NOMBRE.cfdi)).toBeInTheDocument()
  expect(screen.getByText(billing.plan.grid.closedAdd)).toBeInTheDocument()
  expect(screen.queryByRole('checkbox')).toBeNull()
  expect(screen.queryByText(/\$/)).toBeNull()
  expect(screen.queryByText(billing.hybrid.featureNames.RESERVATIONS)).toBeNull()
})

describe('con promociones publicadas, siguen debajo', () => {
  const tarjeta = (nombre: string) =>
    screen
      .getAllByRole('heading', { name: nombre })
      .map(h => h.closest('article'))
      .find(a => a && within(a).queryByRole('button', { name: /oferta$/ })) as HTMLElement

  it('la misma publicación arriba y abajo es un solo renglón', async () => {
    promociones(promocion('pub_CFDI', 'Factura en oferta', ['CFDI']))
    montar()
    await userEvent.click(await casilla(NOMBRE.cfdi))
    const quitar = within(tarjeta('Factura en oferta')).getByRole('button', { name: 'Quitar oferta' })
    await userEvent.click(quitar)
    expect(await casilla(NOMBRE.cfdi)).not.toBeChecked()
    await userEvent.click(within(tarjeta('Factura en oferta')).getByRole('button', { name: 'Agregar oferta' }))
    expect(await casilla(NOMBRE.cfdi)).toBeChecked()
    const seleccion = screen.getByRole('heading', { name: 'Tu selección' }).parentElement as HTMLElement
    expect(within(seleccion).getAllByRole('article')).toHaveLength(1)
  })

  it('una función que ya trae otra oferta de la selección no se marca, y dice por qué', async () => {
    promociones(promocion('pub_combo', 'Combo fiscal', ['CFDI', 'ACCOUNTING']))
    montar()
    await casilla(NOMBRE.cfdi)
    await userEvent.click(within(tarjeta('Combo fiscal')).getByRole('button', { name: 'Agregar oferta' }))
    expect(screen.queryByRole('checkbox', { name: `Marcar ${NOMBRE.cfdi}` })).toBeNull()
    expect(screen.getByText(/ya elegiste en «Combo fiscal»/)).toBeInTheDocument()
    expect(await casilla(NOMBRE.lealtad)).toBeInTheDocument()
  })

  it('el tope de 8 cuenta todo el carrito, también lo que viene de abajo', async () => {
    const siete = ['A', 'B', 'C', 'D', 'E', 'F', 'G'].map(code => funcion(code, 100))
    cuadricula([...siete, CFDI])
    promociones(promocion('pub_extra', 'Extra', ['ACCOUNTING']))
    montar()
    for (const code of ['A', 'B', 'C', 'D', 'E', 'F', 'G']) await userEvent.click(await casilla(code))
    expect(await casilla(NOMBRE.cfdi)).toBeInTheDocument()
    await userEvent.click(within(tarjeta('Extra')).getByRole('button', { name: 'Agregar oferta' }))
    expect(screen.queryByRole('checkbox', { name: `Marcar ${NOMBRE.cfdi}` })).toBeNull()
    expect(screen.getByText(billing.plan.grid.maxOffers)).toBeInTheDocument()
  })

  it('buscar sin resultados no quita el buscador ni el foco', async () => {
    vi.mocked(hybridBilling.offers).mockImplementation(
      async ({ q }) =>
        ({
          items: q ? [] : [promocion('pub_extra', 'Extra', ['ACCOUNTING'])],
          total: q ? 0 : 1,
          page: 1,
          pageSize: 6,
        }) as never,
    )
    montar()
    const buscador = await screen.findByRole('textbox', { name: billing.hybrid.search })
    await userEvent.type(buscador, 'zzz')
    expect(await screen.findByText('0 ofertas')).toBeInTheDocument()
    expect(buscador).toHaveFocus()
    await userEvent.clear(buscador)
    expect(await screen.findByRole('heading', { name: 'Extra' })).toBeInTheDocument()
    expect(buscador).toBeInTheDocument()
    expect(buscador).toHaveFocus()
  })
})

// La página de hoy lo dice al marcar; aquí siete sueltas sumaban más que Pro y nada lo avisaba.
describe('un plan ya trae lo que lleva', () => {
  const plan = (name: string, price: number, codes: string[], extra: Partial<FeatureGridOffer> = {}) =>
    ({ ...CFDI.offer, publicationId: `pub_${name}`, name, kind: 'PLAN', price, includedFeatureCodes: codes, ...extra }) as FeatureGridOffer
  const DOS = ['CFDI', 'LOYALTY_PROGRAM']
  const PRO = plan('Plan Pro', 926.84, [...DOS, 'RESERVATIONS', 'ACCOUNTING']) // $799 + IVA
  const PREMIUM = plan('Plan Premium', 1472.04, [...PRO.includedFeatureCodes, 'CHATBOT', 'COMMISSIONS'])
  const AVISO = /incluye est/
  const conPlanes = (planes: Record<string, FeatureGridOffer>) => cuadricula([LEALTAD, CFDI], true, planes)

  it('dice el más barato que las trae todas, con su precio más IVA; con una sola también se lee bien', async () => {
    conPlanes({ PREMIUM, PRO, BASICO_2: plan('Plan Básico', 578.84, ['CFDI', 'ACCOUNTING', 'RESERVATIONS']) })
    montar()
    await userEvent.click(await casilla(NOMBRE.cfdi))
    // En la barra fija, junto al precio y donde un lector de pantalla ya escucha: al final de la lista nadie lo veía.
    const aviso = within(screen.getByTestId('hybrid-cart-bar')).getByText(AVISO)
    expect(aviso).toHaveTextContent(/^Plan Básico incluye esta y 2 funciones más, por .*499\.00 \+ IVA al mes\.$/)
    expect(aviso.closest('[aria-live="polite"]')).toHaveTextContent(/al mes\.\s*Tu selección · /)
    await userEvent.click(await casilla(NOMBRE.lealtad))
    expect(screen.getByText(AVISO)).toHaveTextContent(/^Plan Pro incluye estas 2 y 2 funciones más, por .*799\.00 \+ IVA al mes\.$/)
  })

  it.each([
    ['justo ésas', DOS, /^Plan Básico incluye estas 2, por .*499\.00 \+ IVA al mes\.$/],
    ['ésas y una', [...DOS, 'ACCOUNTING'], /^Plan Básico incluye estas 2 y una función más, por .*499\.00 \+ IVA al mes\.$/],
  ])('si el plan trae %s, no dice «0» ni «1 funciones más»', async (_, codes, frase) => {
    conPlanes({ BASICO_2: plan('Plan Básico', 578.84, codes) })
    montar()
    await userEvent.click(await casilla(NOMBRE.cfdi))
    await userEvent.click(await casilla(NOMBRE.lealtad))
    expect(screen.getByText(AVISO)).toHaveTextContent(frase)
  })

  it.each<[string, Record<string, FeatureGridOffer>]>([
    ['ninguno las trae todas', { BASICO_2: plan('Plan Básico', 578.84, ['CFDI']) }],
    ['es el precio del año', { 'PRO:YEARLY': PRO }],
    ['ya no se vende', { PRO: { ...PRO, fueraDeVenta: true } }],
    ['es oculto', { PRO: { ...PRO, oculto: true } }],
    ['no tiene precio', { PRO: { ...PRO, price: 0 } }],
    ['es el suyo, en una versión de antes: no lo puede elegir', { PRO: { ...PRO, suVersion: { includedFeatureCodes: [] } as never } }],
  ])('si %s, no lo dice', async (_, planes) => {
    conPlanes(planes)
    montar()
    await userEvent.click(await casilla(NOMBRE.cfdi))
    await userEvent.click(await casilla(NOMBRE.lealtad))
    // La barra queda como siempre: sólo el precio, sin un renglón vacío.
    expect(screen.getByText(/^Tu selección · /).children).toHaveLength(0)
    expect(screen.queryByText(AVISO)).toBeNull()
  })

  // Codex b4 sueltas r1 #5: con una versión nueva que agrega la función a todos, a quien paga Pro le sugería Básico.
  it('nunca uno que le quite lo que su plan ya le da; lo que compró aparte no cuenta, porque lo conserva', async () => {
    const BASICO_2 = plan('Plan Básico', 578.84, ['CFDI'])
    const aparte = funcion('COMMISSIONS', null, { access: { source: 'CONTRACT', contractId: 'c1', paidThrough: null, cancelAt: null } })
    cuadricula([CFDI, RESERVAS, aparte], true, { BASICO_2, PRO })
    const { unmount } = montar()
    await userEvent.click(await casilla(NOMBRE.cfdi))
    expect(screen.getByText(AVISO)).toHaveTextContent(/^Plan Pro incluye esta y 3 funciones más/)
    unmount()
    cuadricula([CFDI, RESERVAS], true, { BASICO_2 })
    montar()
    await userEvent.click(await casilla(NOMBRE.cfdi))
    expect(screen.queryByText(AVISO)).toBeNull()
  })

  it('un paquete a elección cuenta por lo que eligió, y vacío no dice nada', async () => {
    const elegir2 = promocion('pub_elige', 'Elige 2', ['CFDI', 'LOYALTY_PROGRAM', 'CHATBOT'])
    Object.assign(elegir2.definition, { kind: 'CHOICE_BUNDLE', choiceCount: 2, eligibleFeatureCodes: elegir2.includedFeatureCodes })
    promociones(elegir2)
    // Pro no trae CHATBOT, que el paquete deja elegir: cuenta lo elegido, no lo que se podía elegir.
    conPlanes({ PRO })
    montar()
    await casilla(NOMBRE.cfdi)
    await userEvent.click(screen.getByRole('button', { name: 'Agregar oferta' }))
    const elegir = screen.getByRole('button', { name: 'Elegir otra' })
    expect(screen.queryByText(AVISO)).toBeNull()
    await userEvent.click(elegir)
    expect(screen.getByText(AVISO)).toHaveTextContent(/^Plan Pro incluye esta y 3 funciones más/)
    await userEvent.click(elegir)
    expect(screen.getByText(AVISO)).toHaveTextContent(/^Plan Pro incluye estas 2 y 2 funciones más/)
  })

  it('«Ver» cierra la ventana; si no hay cómo cerrarla, sale sólo la frase', async () => {
    const cerrar = vi.fn()
    conPlanes({ PRO })
    const { unmount } = montar(true, cerrar)
    await userEvent.click(await casilla(NOMBRE.cfdi))
    await userEvent.click(screen.getByRole('button', { name: 'Ver Plan Pro' }))
    expect(cerrar).toHaveBeenCalledTimes(1)
    expect(cerrar).toHaveBeenCalledWith('PRO') // en el celular, quien abrió la ventana baja a ESE plan
    unmount()
    montar()
    await userEvent.click(await casilla(NOMBRE.cfdi))
    expect(screen.getByText(AVISO)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Ver / })).toBeNull()
  })
})

// Codex b4 sueltas r1 #3: la otra se la da su prueba (o una cortesía, o un prepago), así que no sale en la lista: «agrégalo o consérvalo»
// no tenía salida.
describe('depende de una que ya tiene, pero que termina antes', () => {
  const MENSAJE = 'mensaje del SERVIDOR'
  // `requiredUntil` es hasta cuándo dura la que compra, no cuándo termina la que ya tiene: nunca se enseña.
  const DETALLE = {
    featureCode: 'UPSELL_AI',
    requiredFeatureCode: 'UPSELL',
    requiredUntil: '2027-03-24T06:00:00.000Z',
    unit: { kind: 'RETAINED', source: 'manual' },
  }
  const cotizar = async (detalle: object, sinPlanes = true, ...otras: FeatureGridEntry[]) => {
    const ia = funcion('UPSELL_AI', 115.84, { category: 'ai' })
    cuadricula([ia, CFDI, ...otras])
    promociones(...(sinPlanes ? [] : [promocion('pub_UPSELL_AI', 'Sugerencias', ['UPSELL_AI'])]))
    vi.mocked(hybridBilling.quote).mockRejectedValue({
      response: { status: 409, data: { code: 'HYBRID_DEPENDENCY_TERM', message: MENSAJE, details: [detalle] } },
    })
    montar(sinPlanes)
    await userEvent.click(
      sinPlanes ? await casilla(billing.hybrid.featureNames.UPSELL_AI) : await screen.findByRole('button', { name: 'Agregar oferta' }),
    )
    const revisar = screen.getByRole('button', { name: 'Revisar cotización' })
    await waitFor(() => expect(revisar).toBeEnabled())
    await userEvent.click(revisar)
    return screen.findByRole('alert')
  }

  it('dice qué puede hacer, sin una fecha que no es', async () => {
    expect(await cotizar(DETALLE)).toHaveTextContent(
      /^Sugerencias escritas con IA necesita Sugerencias «¿algo más\?» al cobrar, y hoy la tienes sólo por un tiempo\. Quita Sugerencias escritas con IA de tu selección o elige un plan que traiga las dos\.$/,
    )
  })

  it.each([
    ['la trae otra oferta de la compra', { ...DETALLE, unit: { kind: 'LINE', publicationId: 'pub_x' } }],
    ['nadie la trae', { ...DETALLE, unit: null }],
    ['la que depende no está en su selección: no la puede quitar', { ...DETALLE, featureCode: 'AUTO_REORDER' }],
  ])('si %s, el mensaje del SERVIDOR', async (_, detalle) => {
    expect(await cotizar(detalle)).toHaveTextContent(MENSAJE)
  })

  it('en la compra de hoy, el mensaje del SERVIDOR', async () => {
    expect(await cotizar(DETALLE, false)).toHaveTextContent(MENSAJE)
  })

  it('quitar la función borra el aviso', async () => {
    await cotizar(DETALLE)
    await userEvent.click(await casilla(billing.hybrid.featureNames.UPSELL_AI))
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
  })

  it('agregar la que pide, también', async () => {
    await cotizar({ ...DETALLE, unit: null }, true, funcion('UPSELL', 173.84, { category: 'ai' }))
    await userEvent.click(await casilla(billing.hybrid.featureNames.UPSELL))
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
  })

  it('si lo que falló fue leer su compra pendiente, cambiar la selección no lo borra', async () => {
    vi.mocked(hybridBilling.current).mockRejectedValue(new Error('sin servidor'))
    montar()
    expect(await screen.findByRole('alert')).toHaveTextContent(billing.hybrid.error)
    const cfdi = await casilla(NOMBRE.cfdi)
    await waitFor(() => expect(cfdi).toBeEnabled())
    await userEvent.click(cfdi)
    expect(cfdi).toBeChecked()
    expect(screen.getByRole('alert')).toHaveTextContent(billing.hybrid.error)
  })
})

it('el borrador: vuelve la promoción guardada; una función de la cuadrícula no se guarda ni lo echa a perder', async () => {
  const extra = promocion('pub_extra', 'Extra', ['ACCOUNTING'])
  promociones(extra)
  vi.mocked(hybridBilling.offer).mockResolvedValue(extra)
  saveHybridDraft('venue', { lines: [{ id: 'pub_extra', slug: 'extra', codes: [] }], replace: [], drop: [] })
  const { unmount } = montar()
  const seleccion = (await screen.findByRole('heading', { name: 'Tu selección' })).parentElement as HTMLElement
  expect(within(seleccion).getByRole('heading', { name: 'Extra' })).toBeInTheDocument()
  await userEvent.click(await casilla(NOMBRE.cfdi))
  expect(within(seleccion).getByRole('heading', { name: NOMBRE.cfdi })).toBeInTheDocument()
  expect(readHybridDraft('venue')?.lines).toEqual([{ id: 'pub_extra', slug: 'extra', codes: [] }])
  unmount()
  montar()
  const otraVez = (await screen.findByRole('heading', { name: 'Tu selección' })).parentElement as HTMLElement
  expect(within(otraVez).getAllByRole('article')).toHaveLength(1)
  expect(await casilla(NOMBRE.cfdi)).not.toBeChecked()
})
