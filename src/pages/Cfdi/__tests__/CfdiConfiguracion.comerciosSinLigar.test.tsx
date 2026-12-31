/**
 * hz:0e700fcf:D1: a un negocio que ya facturaba se le pone una terminal. Antes, Facturación › Configuración no decía nada de ella y, al
 * agregarla a mano, nacía con la «Autofactura» apagada: eso apagaba también el QR de lo cobrado sin terminal. Página, hooks y servicio de
 * facturas REALES; sólo la red es falsa (con el servicio falso no se vio que `getFiscalConfig` tiraba el dato nuevo).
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

const m = vi.hoisted(() => ({ config: vi.fn(), guardar: vi.fn(), cuentas: vi.fn() }))
vi.mock('@/api', () => ({
  default: {
    get: (url: string) => (url.endsWith('/fiscal/config') ? m.config().then((data: unknown) => ({ data })) : new Promise(() => {})),
    put: m.guardar,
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
const nueva = { kind: 'merchantAccount', id: 'ma-nueva', nombre: 'PAX barra', seAgrega: true }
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
const web = { kind: 'ecommerceMerchant', id: 'web', nombre: 'Tienda Web', seAgrega: true }
const ajena = { kind: 'merchantAccount', id: 'ma-ajena', nombre: 'Terminal prestada', seAgrega: false }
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

it('🔴 el que no se puede agregar aquí no se ofrece: la tarjeta manda a soporte y no pide «agrégalo abajo»', async () => {
  m.config.mockResolvedValue(conf({ emisores: variosRfc, comerciosSinLigar: [ajena] }))
  pintar()
  const r = within(await tarjeta())
  expect(r.getByText(u.bySupport.replace('{{nombres}}', 'Terminal prestada'))).toBeInTheDocument()
  expect(r.queryByText(u.addBelow)).not.toBeInTheDocument()
  // Tampoco «no entran hasta que lo agregues»: aquí no se puede agregar.
  expect(r.queryByText(u.notInGlobal)).not.toBeInTheDocument()
  expect(r.getByText(u.notInGlobalBySupport)).toBeInTheDocument()
  expect(screen.queryByText(es.merchants.add.title)).not.toBeInTheDocument()
  expect(screen.queryByText(es.merchants.add.allConfigured)).not.toBeInTheDocument()
})

it('con uno que sí y otro que no: ofrece sólo el que sí', async () => {
  m.config.mockResolvedValue(conf({ emisores: variosRfc, comerciosSinLigar: [nueva, ajena] }))
  const user = userEvent.setup()
  pintar()
  expect(within(await tarjeta()).getByText(u.addBelow)).toBeInTheDocument()
  await user.click(screen.getAllByRole('combobox')[0])
  expect((await screen.findAllByRole('option')).map(o => o.textContent)).toEqual([`PAX barra${es.merchants.add.tagInPerson}`])
})

describe('El interruptor «Que el cliente se facture solo con el QR del ticket» dice a qué ventas aplica', () => {
  const conNuevos = f.autofacturaConNuevosHint.replace('{{nombres}}', 'PAX barra, Tienda Web')
  async function abrir(respuesta: unknown, boton: string) {
    m.config.mockResolvedValue(respuesta)
    const user = userEvent.setup()
    pintar()
    await user.click(await screen.findByRole('button', { name: boton }))
    await screen.findByRole('dialog')
  }

  it('🔴 el PRIMER RFC de un negocio que ya cobra con terminal: nombra sus terminales y no dice «sin terminal»', async () => {
    await abrir(conf({ emisores: [] }), es.emisores.new)
    expect(screen.getByRole('switch', { name: f.autofacturaConNuevos })).toBeInTheDocument()
    expect(screen.getByText(conNuevos)).toBeInTheDocument()
    expect(screen.queryByText(f.autofacturaSinComercio)).not.toBeInTheDocument()
  })

  it('🔴 un RFC sin comercios agregados: lo mismo al editarlo', async () => {
    await abrir(conf(), es.emisores.edit)
    expect(screen.getByRole('switch', { name: f.autofacturaConNuevos })).toBeInTheDocument()
    expect(screen.getByText(conNuevos)).toBeInTheDocument()
  })

  it('🔴 al registrar un SEGUNDO RFC: avisa que lo cobrado con ellos deja de facturarse hasta elegir el suyo', async () => {
    await abrir(conf(), es.emisores.new)
    expect(screen.getByText(new RegExp(f.autofacturaVariosRfcNuevos.replace('{{nombres}}', 'PAX barra, Tienda Web')))).toBeInTheDocument()
    expect(screen.queryByText(conNuevos)).not.toBeInTheDocument()
  })

  it('control — con un comercio ya ligado manda «Comercios», aunque falte otro por agregar', async () => {
    await abrir(conf({ merchantConfigs: [ligado()] }), es.emisores.edit)
    expect(screen.getByText(f.autofacturaSinComercioConComercios)).toBeInTheDocument()
    expect(screen.queryByText(f.autofacturaConNuevos)).not.toBeInTheDocument()
  })

  it('control — sin comercios por agregar: los textos de siempre', async () => {
    await abrir(conf({ comerciosSinLigar: [] }), es.emisores.edit)
    expect(screen.getByRole('switch', { name: f.autofacturaSinComercio })).toBeInTheDocument()
    expect(screen.getByText(f.autofacturaSinComercioHint)).toBeInTheDocument()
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

  it('SERVIDOR anterior (la exige) ⇒ apagada, como antes', async () => {
    m.config.mockResolvedValue(conf({ comerciosSinLigar: undefined }))
    expect(await agregar()).toMatchObject({ autofacturaEnabled: false })
  })
})
