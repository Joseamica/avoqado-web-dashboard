/**
 * hz:0e700fcf:D1: a un negocio que ya facturaba se le pone una terminal. Antes, Facturación › Configuración no decía nada de ella y, al
 * agregarla a mano, nacía con la «Autofactura» apagada. hz:9d7aece9:D2: un comercio agregado es una excepción que no toca a los demás y que se
 * puede regresar. Página, hooks y servicio de facturas REALES; sólo la red es falsa (con el servicio falso no se vio que `getFiscalConfig`
 * tiraba el dato nuevo).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import es from '@/locales/es/cfdi.json'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, o?: Record<string, string>) => {
      const raw = key.split('.').reduce<any>((v, k) => v?.[k], es as any)
      return typeof raw === 'string' ? raw.replace(/{{(\w+)}}/g, (_, k) => o?.[k] ?? '') : key
    },
    i18n: { language: 'es' },
  }),
}))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/hooks/use-tier-feature-access', () => ({ useTierFeatureAccess: () => ({ hasAccess: true }) }))
vi.mock('@/components/billing/FeatureGate', () => ({ FeatureGate: ({ children }: any) => <>{children}</> }))
vi.mock('@/utils/datetime', () => ({ useVenueDateTime: () => ({ formatDate: (d: string) => d, formatDateTime: (d: string) => d }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('../components/ManifiestoSection', () => ({ ManifiestoSection: () => null }))

const m = vi.hoisted(() => ({ config: vi.fn(), guardar: vi.fn(), quitar: vi.fn(), cuentas: vi.fn(), periodos: vi.fn() }))
vi.mock('@/api', () => ({
  default: {
    get: (url: string) =>
      url.endsWith('/fiscal/config')
        ? m.config().then((data: unknown) => ({ data }))
        : url.endsWith('/global/periodos')
          ? m.periodos().then((data: unknown) => ({ data }))
          : new Promise(() => {}),
    put: m.guardar,
    delete: m.quitar,
  },
}))
vi.mock('@/services/paymentProvider.service', () => ({ paymentProviderAPI: { getVenueMerchantAccountsByVenueId: m.cuentas } }))
vi.mock('@/services/ecommerceMerchant.service', () => ({ ecommerceMerchantAPI: { listByVenue: () => Promise.resolve([]) } }))

import CfdiConfiguracion from '../CfdiConfiguracion'

// jsdom no los trae y el menú de Radix los llama al abrirse.
Element.prototype.hasPointerCapture ??= () => false
Element.prototype.scrollIntoView ??= () => {}

const u = es.merchants.unlinked
const f = es.emisorForm
const rfc = { id: 'e1', legalName: 'Estética Luna', rfc: 'ABC123456T1A', csdStatus: 'ACTIVE', globalPeriodicity: 'MENSUAL' }
const nueva = { kind: 'merchantAccount', id: 'ma-nueva', nombre: 'PAX barra' }
const ligado = (o = {}) => ({
  id: 'mc1',
  merchantAccountId: 'ma1',
  ecommerceMerchantId: null,
  fiscalEmisorId: 'e1',
  facturacionEnabled: true,
  autofacturaEnabled: true,
  includeInGlobal: false,
  includeInAccounting: true,
  merchantAccount: { id: 'ma1', alias: 'Caja', displayName: 'Caja' },
  ...o,
})
const web = { kind: 'ecommerceMerchant', id: 'web', nombre: 'Tienda Web' }
const conf = (o = {}) => ({ emisores: [rfc], merchantConfigs: [], comerciosSinLigar: [nueva, web], ...o })
const variosRfc = [rfc, { ...rfc, id: 'e2', rfc: 'XYZ123456T1A' }]

function pintar() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <CfdiConfiguracion />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}
const tarjeta = () => screen.findByTestId('comercios-sin-ligar')

beforeEach(() => {
  m.cuentas.mockResolvedValue([{ id: 'ma-nueva', displayName: 'PAX barra' }])
  m.guardar.mockReset().mockResolvedValue({ data: { config: {} } })
  m.quitar.mockReset().mockResolvedValue({ data: { ok: true } })
  m.periodos.mockReset().mockReturnValue(new Promise(() => {}))
})

describe('Comercios que nadie ha agregado', () => {
  it.each([
    ['🔴 un solo RFC', {}, u.sameAsBusiness, u.badge],
    ['🔴 varios RFC', { emisores: variosRfc }, u.severalRfc, u.badgeSeveralRfc],
  ])('%s ⇒ salen en la lista y dice qué pasa con sus ventas', async (_n, o, texto, etiqueta) => {
    m.config.mockResolvedValue(conf(o))
    pintar()
    const r = within(await tarjeta())
    expect(r.getAllByRole('listitem').map(li => li.textContent)).toEqual(['PAX barra', 'Tienda Web'])
    expect(r.getByText(texto)).toBeInTheDocument()
    expect(r.getByText(etiqueta)).toBeInTheDocument()
    expect(r.getByText(u.notInGlobal)).toBeInTheDocument()
    expect(screen.queryByText(es.merchants.empty)).not.toBeInTheDocument()
  })

  it.each([
    ['sin RFC todavía (lo dice «Emisores»)', conf({ emisores: [] })],
    ['SERVIDOR anterior, sin el dato', conf({ comerciosSinLigar: undefined })],
  ])('%s ⇒ la lista queda como antes', async (_n, respuesta) => {
    m.config.mockResolvedValue(respuesta)
    pintar()
    expect(await screen.findByText(es.merchants.empty)).toBeInTheDocument()
    expect(screen.queryByTestId('comercios-sin-ligar')).not.toBeInTheDocument()
  })
})

it('🔴 «Agregar comercio» ofrece los mismos que la tarjeta: sin esperar otra consulta ni decir «ya están configurados»', async () => {
  m.cuentas.mockReturnValue(new Promise(() => {})) // red lenta, o sin permiso de ver las cuentas de cobro
  m.config.mockResolvedValue(conf())
  const user = userEvent.setup()
  pintar()
  await tarjeta()
  expect(screen.queryByText(es.merchants.add.allConfigured)).not.toBeInTheDocument()
  await user.click(screen.getAllByRole('combobox')[0])
  expect((await screen.findAllByRole('option')).map(o => o.textContent)).toEqual([
    `PAX barra${es.merchants.add.tagInPerson}`,
    `Tienda Web${es.merchants.add.tagOnline}`,
  ])
})

describe('El interruptor «Que el cliente se facture solo con el QR del ticket» dice a qué ventas aplica', () => {
  const nombres = f.autofacturaDelNegocioNuevos.replace('{{nombres}}', 'PAX barra, Tienda Web')
  async function abrir(respuesta: unknown, boton: string) {
    m.config.mockResolvedValue(respuesta)
    const user = userEvent.setup()
    pintar()
    await user.click(await screen.findByRole('button', { name: boton }))
    await screen.findByRole('dialog')
  }

  it.each([
    ['el PRIMER RFC de un negocio que ya cobra con terminal', conf({ emisores: [] }), es.emisores.new],
    ['un RFC sin comercios agregados', conf(), es.emisores.edit],
    [
      'con un comercio ya agregado, que tiene lo suyo',
      conf({ merchantConfigs: [ligado({ autofacturaEnabled: false })] }),
      es.emisores.edit,
    ],
  ])('🔴 %s: se puede mover, y nombra los que van igual que el negocio', async (_n, respuesta, boton) => {
    await abrir(respuesta, boton)
    expect(screen.getByRole('switch', { name: f.autofacturaDelNegocio })).toBeEnabled()
    expect(screen.getByText(`${f.autofacturaDelNegocioHint} ${nombres}`)).toBeInTheDocument()
  })

  it('🔴 al registrar un SEGUNDO RFC: avisa que lo cobrado con ellos deja de facturarse hasta elegir el suyo', async () => {
    await abrir(conf(), es.emisores.new)
    expect(screen.getByText(new RegExp(f.autofacturaVariosRfcNuevos.replace('{{nombres}}', 'PAX barra, Tienda Web')))).toBeInTheDocument()
    expect(screen.getByRole('switch', { name: f.autofacturaDelNegocio })).toBeDisabled()
  })

  it('control — sin comercios por agregar: sólo la pista', async () => {
    await abrir(conf({ comerciosSinLigar: [] }), es.emisores.edit)
    expect(screen.getByText(f.autofacturaDelNegocioHint)).toBeInTheDocument()
  })
})

describe('«Agregar comercio» no cambia lo que sus ventas ya hacían', () => {
  async function agregar() {
    const user = userEvent.setup()
    pintar()
    const [comercio, emisor] = await screen.findAllByRole('combobox')
    await waitFor(() => expect(emisor).toBeEnabled())
    await user.click(comercio)
    await user.click(await screen.findByRole('option', { name: /PAX barra/ }))
    await user.click(emisor)
    await user.click(await screen.findByRole('option', { name: /Estética Luna/ }))
    await user.click(screen.getByRole('button', { name: es.merchants.add.button }))
    await waitFor(() => expect(m.guardar).toHaveBeenCalled())
    return m.guardar.mock.calls[0].slice(-1)[0]
  }

  it('🔴 no manda la autofactura: nace como la tenían sus ventas y lo decide el SERVIDOR, no una pestaña vieja', async () => {
    m.config.mockResolvedValue(conf())
    const enviado = await agregar()
    expect(enviado).toMatchObject({ merchantAccountId: 'ma-nueva', fiscalEmisorId: 'e1', facturacionEnabled: true, includeInGlobal: false })
    expect(enviado).not.toHaveProperty('autofacturaEnabled')
  })

  it('🔴 otra persona ya lo agregó con otra configuración ⇒ la lista se lee otra vez y ya no lo ofrece', async () => {
    m.config.mockResolvedValue(conf())
    m.guardar.mockImplementation(async () => {
      m.config.mockResolvedValue(conf({ comerciosSinLigar: [web], merchantConfigs: [ligado({ merchantAccountId: 'ma-nueva' })] }))
      throw { response: { status: 409, data: { error: 'Alguien ya agregó este comercio' } } }
    })
    await agregar()
    await waitFor(() => expect(within(screen.getByTestId('comercios-sin-ligar')).queryByText('PAX barra')).not.toBeInTheDocument())
    expect(screen.queryByRole('button', { name: es.merchants.add.button })).toBeDisabled()
  })

  it('🔴 hz:9d7aece9:D3 · tampoco manda la factura global: agregar una terminal que ya entraba no la saca', async () => {
    m.config.mockResolvedValue(conf({ emisores: [{ ...rfc, globalDelNegocio: true }] }))
    expect(await agregar()).not.toHaveProperty('includeInGlobal')
  })

  it('SERVIDOR anterior (la exige) ⇒ apagada, como antes', async () => {
    m.config.mockResolvedValue(conf({ comerciosSinLigar: undefined }))
    expect(await agregar()).toMatchObject({ autofacturaEnabled: false })
  })
})

it('🔴 la cuenta con que ya no se cobra sale por sus ventas pasadas, y lo dice; la que sí, no', async () => {
  m.config.mockResolvedValue(
    conf({
      comerciosSinLigar: [
        { ...nueva, enUso: true },
        { ...web, enUso: false },
      ],
    }),
  )
  const user = userEvent.setup()
  pintar()
  const filas = within(await tarjeta()).getAllByRole('listitem')
  expect(filas.map(li => li.textContent)).toEqual([nueva.nombre, `Tienda Web ${u.notInUse}`])
  await user.click(screen.getAllByRole('combobox')[0])
  expect((await screen.findByRole('option', { name: /Tienda Web/ })).textContent).toContain(u.notInUse)
})

describe('Un comercio agregado: lo suyo es sólo suyo, y se puede regresar', () => {
  const propia = es.merchants.own
  const conQr = { ...rfc, autofacturaSinComercio: true }
  const boton = () => screen.findByRole('button', { name: propia.button })

  it('🔴 cambiarle algo manda su `configId`; mientras se guarda, los demás interruptores esperan', async () => {
    m.config.mockResolvedValue(conf({ merchantConfigs: [ligado()] }))
    let terminar = (_: unknown) => {}
    m.guardar.mockReturnValue(new Promise(r => (terminar = r)))
    const user = userEvent.setup()
    pintar()
    const [, autofactura, , contabilidad] = await screen.findAllByRole('switch')
    await user.click(autofactura)
    expect(m.guardar.mock.calls[0][1]).toMatchObject({ configId: 'mc1', merchantAccountId: 'ma1', autofacturaEnabled: false })
    expect(contabilidad).toBeDisabled()
    expect(await boton()).toBeDisabled()
    m.config.mockResolvedValue(conf({ merchantConfigs: [ligado({ autofacturaEnabled: false })] }))
    terminar({ data: { config: {} } })
    await waitFor(() => expect(contabilidad).toBeEnabled())
    await user.click(contabilidad)
    // El segundo cambio parte de lo que quedó guardado: no vuelve a prender el primero.
    expect(m.guardar.mock.calls[1][1]).toMatchObject({ autofacturaEnabled: false, includeInAccounting: false })
  })

  it('🔴 «Volver a igual que tu negocio»: dice qué cambia, lo quita y aparece entre los que van igual que el negocio', async () => {
    m.config.mockResolvedValue(
      conf({
        emisores: [conQr],
        merchantConfigs: [ligado({ autofacturaEnabled: false, includeInGlobal: true, includeInAccounting: false })],
      }),
    )
    m.quitar.mockImplementation(async () => {
      m.config.mockResolvedValue(conf({ comerciosSinLigar: [{ kind: 'merchantAccount', id: 'ma1', nombre: 'Caja' }] }))
      return { data: { ok: true } }
    })
    const user = userEvent.setup()
    pintar()
    await user.click(await boton())
    const d = within(await screen.findByRole('alertdialog'))
    expect(d.getByText(propia.title.replace('{{nombre}}', 'Caja'))).toBeInTheDocument()
    expect(d.getAllByRole('listitem').map(li => li.textContent)).toEqual([propia.qrOn, propia.global, propia.accounting])
    expect(m.quitar).not.toHaveBeenCalled()
    await user.click(d.getByRole('button', { name: propia.confirm }))
    expect(m.quitar).toHaveBeenCalledWith('/api/v1/dashboard/venues/v1/fiscal/merchant-config/mc1')
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    expect(within(await tarjeta()).getByText('Caja')).toBeInTheDocument()
    expect(screen.queryByText(propia.badge)).not.toBeInTheDocument()
  })

  it.each([
    ['nada cambia', {}, conQr, []],
    ['pierde el QR', {}, rfc, [propia.qrOff]],
    ['no promete el QR con el sello sin activar', { autofacturaEnabled: false }, { ...conQr, csdStatus: 'NONE' }, []],
    ['ni con el sello vencido', { autofacturaEnabled: false }, { ...conQr, csdExpiresAt: '2020-01-01T00:00:00Z' }, []],
    ['🔴 empieza a entrar a la factura global', {}, { ...rfc, globalDelNegocio: true }, [propia.qrOff, propia.globalOn]],
    ['ya entraba y sigue entrando', { includeInGlobal: true }, { ...conQr, globalDelNegocio: true }, []],
    ['estaba apagado del todo', { facturacionEnabled: false, includeInGlobal: true }, conQr, [propia.facturacion, propia.qrOn]],
  ])('el aviso sólo dice lo que de verdad cambia: %s', async (_n, fila, emisorDelNegocio, esperado) => {
    m.config.mockResolvedValue(conf({ emisores: [emisorDelNegocio], merchantConfigs: [ligado(fila)] }))
    const user = userEvent.setup()
    pintar()
    await user.click(await boton())
    const d = within(await screen.findByRole('alertdialog'))
    expect(d.queryAllByRole('listitem').map(li => li.textContent)).toEqual(esperado)
  })

  it('🔴 con el sello vencido pero OTRO comercio agregado, el QR sí va a salir: lo dice', async () => {
    const otro = ligado({ id: 'mc2', merchantAccountId: 'ma2', merchantAccount: { id: 'ma2', alias: 'Barra', displayName: 'Barra' } })
    const vencido = { ...conQr, csdExpiresAt: '2020-01-01T00:00:00Z' }
    m.config.mockResolvedValue(conf({ emisores: [vencido], merchantConfigs: [ligado({ autofacturaEnabled: false }), otro] }))
    const user = userEvent.setup()
    pintar()
    await user.click((await screen.findAllByRole('button', { name: propia.button }))[0])
    const d = within(await screen.findByRole('alertdialog'))
    expect(d.getAllByRole('listitem').map(li => li.textContent)).toEqual([propia.qrOn])
  })

  it('🔴 si falla, se queda como estaba y la lista se lee otra vez', async () => {
    m.config.mockResolvedValue(conf({ merchantConfigs: [ligado()] }))
    m.quitar.mockRejectedValue({ response: { status: 500, data: {} } })
    const user = userEvent.setup()
    pintar()
    await user.click(await boton())
    const antes = m.config.mock.calls.length
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: propia.confirm }))
    await waitFor(() => expect(m.config.mock.calls.length).toBeGreaterThan(antes))
    expect(await screen.findByText(propia.badge)).toBeInTheDocument()
  })

  it('🔴 con varios RFC el comercio necesita el suyo: no se ofrece regresarlo', async () => {
    m.config.mockResolvedValue(conf({ emisores: variosRfc, merchantConfigs: [ligado()] }))
    pintar()
    expect(await screen.findByText(propia.badge)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: propia.button })).not.toBeInTheDocument()
  })
})

describe('La factura global y los comercios que nadie ha agregado (hz:9d7aece9:D3)', () => {
  const prender = es.merchants.confirmGlobal
  const sacar = es.merchants.leaveGlobal
  const apagado = { ...rfc, globalDelNegocio: false }
  const prendido = { ...rfc, globalDelNegocio: true }
  const deLaGlobal = async () => (await screen.findAllByRole('switch', { name: es.merchants.includeInGlobal }))[0]
  const dialogo = async () => within(await screen.findByRole('alertdialog'))
  const casilla = (d: Awaited<ReturnType<typeof dialogo>>) => d.queryByRole('checkbox')
  const cuerpo = () => m.guardar.mock.calls[0][1]
  async function tocar(respuesta: unknown) {
    m.config.mockResolvedValue(respuesta)
    const user = userEvent.setup()
    pintar()
    await user.click(await deLaGlobal())
    return user
  }

  it('🔴 prenderla en un comercio: la casilla viene marcada, nombra a los demás y todo va en UN guardado', async () => {
    m.periodos.mockResolvedValue({
      periodos: [],
      globalApagada: true,
      enCurso: { desde: '2026-12-01T06:00:00.000Z', hasta: '2027-01-01T06:00:00.000Z' },
    })
    const comerciosSinLigar = [nueva, { ...web, enUso: false }]
    const user = await tocar(conf({ emisores: [apagado], merchantConfigs: [ligado()], comerciosSinLigar }))
    const d = await dialogo()
    expect(casilla(d)).toBeChecked()
    expect(d.getByText(prender.alsoRestNamed.replace('{{nombres}}', `PAX barra, Tienda Web ${u.notInUse}`))).toBeInTheDocument()
    expect(await d.findByText(/Cuenta desde el periodo en curso \(1 dic\.? 2026 – 31 dic\.? 2026\)/)).toBeInTheDocument()
    await user.click(d.getByRole('button', { name: prender.confirm }))
    expect(cuerpo()).toMatchObject({ configId: 'mc1', includeInGlobal: true, globalDelNegocio: true })
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    expect(m.guardar).toHaveBeenCalledTimes(1)
  })

  it('🔴 con otro que ya entra, la casilla viene SIN marcar: dejar fuera a los demás fue decisión del dueño', async () => {
    const otro = ligado({ id: 'mc2', merchantAccountId: 'ma2', includeInGlobal: true })
    const user = await tocar(conf({ emisores: [apagado], merchantConfigs: [ligado(), otro] }))
    const d = await dialogo()
    expect(casilla(d)).not.toBeChecked()
    await user.click(d.getByRole('button', { name: prender.confirm }))
    expect(cuerpo()).not.toHaveProperty('globalDelNegocio')
  })

  it('🔴 sin la casilla entra sólo ese comercio: no se manda nada del negocio', async () => {
    const user = await tocar(conf({ emisores: [apagado], merchantConfigs: [ligado()] }))
    const d = await dialogo()
    await user.click(casilla(d)!)
    await user.click(d.getByRole('button', { name: prender.confirm }))
    expect(cuerpo()).toMatchObject({ includeInGlobal: true })
    expect(cuerpo()).not.toHaveProperty('globalDelNegocio')
  })

  it('🔴 mientras guarda no se puede cerrar ni tocar otra vez', async () => {
    m.guardar.mockReturnValue(new Promise(() => {}))
    const user = await tocar(conf({ emisores: [apagado], merchantConfigs: [ligado()] }))
    const d = await dialogo()
    await user.click(d.getByRole('button', { name: prender.confirm }))
    expect(d.getByRole('button', { name: prender.confirm })).toBeDisabled()
    expect(d.getByRole('button', { name: prender.cancel })).toBeDisabled()
    expect(casilla(d)).toBeDisabled()
    await user.keyboard('{Escape}')
    expect(screen.getByRole('alertdialog')).toBeInTheDocument()
  })

  it.each([
    ['ya está prendida la del negocio', { emisores: [prendido] }],
    ['hay varios RFC', { emisores: [apagado, { ...apagado, id: 'e2', rfc: 'XYZ123456T1A' }] }],
    ['SERVIDOR anterior', {}],
  ])('sin casilla cuando %s: sólo confirma el comercio', async (_n, o) => {
    const user = await tocar(conf({ merchantConfigs: [ligado()], ...o }))
    const d = await dialogo()
    expect(casilla(d)).not.toBeInTheDocument()
    await user.click(d.getByRole('button', { name: prender.confirm }))
    expect(cuerpo()).not.toHaveProperty('globalDelNegocio')
  })

  // El SERVIDOR deja `ACTIVE` un sello vencido: la fecha es la que manda.
  const vencido = { csdStatus: 'ACTIVE', csdExpiresAt: '2026-01-01T06:00:00.000Z' }
  it.each([
    ['sin CSD', { csdStatus: 'NONE' }],
    ['🔴 con el CSD vencido', vencido],
  ])('dice cuando todavía no va a pasar nada: %s, o con «Facturación activa» apagada', async (_n, sello) => {
    await tocar(conf({ emisores: [{ ...apagado, ...sello }], merchantConfigs: [ligado({ facturacionEnabled: false })] }))
    const d = await dialogo()
    expect(d.getByText(prender.withoutCsd)).toBeInTheDocument()
    expect(d.getByText(prender.invoicingOff)).toBeInTheDocument()
  })

  it.each([
    ['🔴 el único que entraba ⇒ marcada: casi siempre quiere que Avoqado ya no la haga', [], true],
    [
      '🔴 con otro que sigue entrando ⇒ sin marcar: sólo quiere sacar ése',
      [ligado({ id: 'mc2', merchantAccountId: 'ma2', includeInGlobal: true })],
      false,
    ],
  ])('sacar un comercio con la del negocio prendida · %s', async (_n, otros, marcada) => {
    const user = await tocar(conf({ emisores: [prendido], merchantConfigs: [ligado({ includeInGlobal: true }), ...otros] }))
    const d = await dialogo()
    expect(d.getByText(sacar.title.replace('{{nombre}}', 'Caja'))).toBeInTheDocument()
    expect(casilla(d)!.getAttribute('aria-checked')).toBe(String(marcada))
    await user.click(d.getByRole('button', { name: sacar.confirm }))
    expect(cuerpo()).toMatchObject({ includeInGlobal: false })
    expect(cuerpo().globalDelNegocio).toBe(marcada ? false : undefined)
  })

  it('🔴 semanal y la semana empezó el mes pasado: avisa, porque el contador pudo ya facturar ese mes', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-02T18:00:00Z') })
    try {
      await tocar(conf({ emisores: [{ ...apagado, globalPeriodicity: 'SEMANAL' }], merchantConfigs: [ligado()] }))
      const d = await dialogo()
      expect(d.getByText(/esta semana empezó en noviembre \(30 nov\.? 2026\).*préndela el 7 dic\.? 2026/)).toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  it('control — sacar un comercio con la del negocio apagada sigue siendo inmediato', async () => {
    await tocar(conf({ emisores: [apagado], merchantConfigs: [ligado({ includeInGlobal: true })] }))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(cuerpo()).toMatchObject({ includeInGlobal: false })
  })

  it.each([
    ['prendida', prendido, u.inGlobal],
    ['prendida, sin CSD', { ...prendido, csdStatus: 'NONE' }, u.inGlobalWithoutCsd],
    ['🔴 prendida, con el CSD vencido', { ...prendido, ...vencido }, u.inGlobalWithoutCsd],
  ])('la tarjeta de los que nadie ha agregado dice cómo están: %s', async (_n, emisor, texto) => {
    m.config.mockResolvedValue(conf({ emisores: [emisor] }))
    pintar()
    const r = within(await tarjeta())
    expect(r.getByText(texto)).toBeInTheDocument()
    expect(r.queryByRole('button', { name: u.includeButton })).not.toBeInTheDocument()
  })

  it.each([
    ['ya entra un comercio agregado', { merchantConfigs: [ligado({ includeInGlobal: true })] }, apagado, u.globalWithoutThem],
    ['ya entra lo cobrado fuera de la terminal', {}, { ...apagado, includeOffTerminalSalesInGlobal: true }, u.globalWithoutThem],
    ['no entra nadie', {}, apagado, u.globalOff],
  ])('🔴 si %s y éstos no, lo dice y el botón lo lleva al interruptor', async (_n, o, emisor, texto) => {
    m.config.mockResolvedValue(conf({ emisores: [emisor], ...o }))
    const user = userEvent.setup()
    pintar()
    const r = within(await tarjeta())
    expect(r.getByText(texto)).toBeInTheDocument()
    await user.click(r.getByRole('button', { name: u.includeButton }))
    await waitFor(() => expect(screen.getByRole('switch', { name: f.globalDelNegocio })).toHaveFocus())
  })
})
