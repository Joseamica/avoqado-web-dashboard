/**
 * hz:be9ff982:D1 · La casilla «Cobrar con tarjeta aunque no haya nadie en caja», con los textos REALES en español: qué falta para prenderla,
 * la confirmación con lo de la comisión, lo que dice el SERVIDOR si no la acepta y si ahora se ofrece.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

vi.mock('react-i18next', async () => {
  const { createInstance } = await import('i18next')
  const i18n = createInstance()
  await i18n.init({
    lng: 'es',
    resources: { es: { onlineOrdering: (await import('@/locales/es/onlineOrdering.json')).default } },
    interpolation: { escapeValue: false },
  })
  const t = i18n.getFixedT('es', 'onlineOrdering')
  return { useTranslation: () => ({ t, i18n }) }
})
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'venue-1', venueSlug: 'tienda', fullBasePath: '/venues/tienda' }),
}))
vi.mock('@/utils/datetime', () => ({
  useVenueDateTime: () => ({ formatTime: (d: string) => `T(${d})`, formatDateTime: (d: string) => `DT(${d})` }),
}))
const toast = vi.fn()
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/pages/Reservations/components/OperatingHoursEditor', () => ({ OperatingHoursEditor: () => null }))
vi.mock('@/pages/Customers/components/PrivacyNoticeModal', () => ({ PrivacyNoticeModal: () => null }))
vi.mock('qrcode.react', () => ({ QRCodeCanvas: () => null }))
vi.mock('@/hooks/use-access', () => ({
  useAccess: () => ({ can: () => true, canAny: () => true, canAll: () => true, role: 'ADMIN' }),
}))
const getSettings = vi.fn()
const updateSettings = vi.fn()
const getToPay = vi.fn()
vi.mock('@/services/onlineOrdering.service', async importOriginal => ({
  ...(await importOriginal<typeof import('@/services/onlineOrdering.service')>()),
  getSettings: (...a: unknown[]) => getSettings(...a),
  updateSettings: (...a: unknown[]) => updateSettings(...a),
  getToPay: (...a: unknown[]) => getToPay(...a),
}))

import { SettingsTab } from '../components/SettingsTab'

const CASILLA = 'Cobrar con tarjeta aunque no haya nadie en caja'
const AL_LLEGAR = 'Recibir pedidos aunque no haya nadie en caja'
const NO_COBRA_ANTES = /No se cobra nada antes\./
const SOLO_APARTA = /^El cliente paga con tarjeta al pedir: su dinero se aparta/
const COMISION = /Los reembolsos no regresan la comisión del cobro\./

/** Todo listo para prenderla: «No, entran solos», «al llegar» y «Pagar en línea» prendidas, con una caja capaz. */
const ajustes = (over: Record<string, unknown> = {}) => ({
  enabled: true,
  minOrderAmount: 50,
  defaultPrepMinutes: 20,
  acceptsPayAtPickup: true,
  acceptsCardOnline: false,
  card: { enabled: false, merchantStatus: 'READY' },
  requiresAcceptance: false,
  prepareOnArrival: true,
  cardOnlineNadie: true,
  cardNadie: { enabled: true, lastAlertAt: null, offeredNow: false },
  cardAlLlegar: false,
  cardLlegada: { enabled: false, cajaCapaz: true, offeredNow: false },
  manualPause: false,
  pausedUntil: null,
  hours: null,
  lastInboxPollAt: null,
  store: { status: 'OFFLINE', reason: 'NO_DEVICE', pausedUntil: null, manualPause: false },
  requirements: { address: true, phone: true, privacyNotice: true },
  ...over,
})
const prendida = (over: Record<string, unknown> = {}, llegada: Record<string, unknown> = {}) =>
  ajustes({ cardAlLlegar: true, cardLlegada: { enabled: true, cajaCapaz: true, offeredNow: false, ...llegada }, ...over })

let qc: QueryClient
const abrir = async (s: Record<string, unknown>) => {
  getSettings.mockResolvedValue(s)
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <SettingsTab />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  await waitFor(() => expect(screen.getByLabelText(/Pedido mínimo/)).not.toHaveValue(null))
}
const casilla = () => screen.getByRole('switch', { name: CASILLA })
const caja = () => within(screen.getByTestId('card-al-llegar'))
const guardar = () => userEvent.click(screen.getByRole('button', { name: 'Guardar' }))
const prender = async () => {
  await userEvent.click(casilla())
  await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Sí, cobrar al pedir' }))
}

describe('SettingsTab · Cobrar con tarjeta aunque no haya nadie en caja (hz:be9ff982:D1)', () => {
  beforeEach(() => {
    for (const f of [getSettings, updateSettings, getToPay, toast]) f.mockReset()
    getToPay.mockResolvedValue({ counts: { toPay: 0, toDeliver: 0 }, toPay: [], toDeliver: [], nextCursors: {} })
  })

  it('servidor viejo sin `cardLlegada`: la casilla no sale, la ayuda de «al llegar» es la de hoy y guardar no manda el campo', async () => {
    await abrir(ajustes({ cardLlegada: undefined, cardAlLlegar: undefined }))
    expect(screen.queryByText(CASILLA)).toBeNull()
    expect(screen.getByText(NO_COBRA_ANTES)).toBeInTheDocument()
    updateSettings.mockResolvedValue({})
    await userEvent.click(screen.getByRole('switch', { name: AL_LLEGAR }))
    await guardar()
    await waitFor(() => expect(updateSettings).toHaveBeenCalledWith('venue-1', { prepareOnArrival: false }))
  })

  it.each([
    ['«Mi equipo»', { requiresAcceptance: true, prepareOnArrival: false }, 'Falta poner la tienda en «No, entran solos».'],
    ['sin «al llegar»', { prepareOnArrival: false, cardOnlineNadie: false }, `Falta prender «${AL_LLEGAR}».`],
    ['sin «Pagar en línea»', { cardOnlineNadie: false }, 'Falta prender «Pagar en línea».'],
    [
      'sin una caja capaz',
      { cardLlegada: { enabled: false, cajaCapaz: false, offeredNow: false } },
      'Falta una caja que pueda recibir pedidos pagados: actualiza la terminal o el POS y ábrelo una vez con alguien que pueda cobrar.',
    ],
  ])('la casilla bloqueada dice qué falta · %s', async (_caso, over, texto) => {
    await abrir(ajustes(over))
    expect(casilla()).toBeDisabled()
    expect(casilla()).not.toBeChecked()
    expect(caja().getByText(texto)).toBeInTheDocument()
    expect(caja().getAllByText(/^Falta/)).toHaveLength(1)
  })

  it('en cuanto se prende lo que faltaba (sin guardar todavía) se puede prender, y van en el mismo guardado', async () => {
    await abrir(ajustes({ prepareOnArrival: false }))
    expect(casilla()).toBeDisabled()
    await userEvent.click(screen.getByRole('switch', { name: AL_LLEGAR }))
    expect(casilla()).toBeEnabled()
    expect(caja().queryByText(/^Falta/)).toBeNull()
    await prender()
    updateSettings.mockResolvedValue({})
    await guardar()
    await waitFor(() => expect(updateSettings).toHaveBeenCalledWith('venue-1', { prepareOnArrival: true, cardAlLlegar: true }))
  })

  it('al prender avisa que las devoluciones no regresan la comisión; «Volver» la deja apagada y nada se manda', async () => {
    await abrir(ajustes())
    await userEvent.click(casilla())
    const dialogo = await screen.findByRole('alertdialog')
    expect(dialogo).toHaveTextContent('¿Cobrar con tarjeta aunque no haya nadie en caja?')
    expect(dialogo).toHaveTextContent(COMISION)
    expect(dialogo).toHaveTextContent('«Ya llegó»')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Volver' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(casilla()).not.toBeChecked()
    expect(screen.getByRole('button', { name: 'Guardar' })).toBeDisabled()
    // Con «Sí» queda prendida, sin guardar: se manda con «Guardar».
    await prender()
    expect(casilla()).toBeChecked()
    expect(updateSettings).not.toHaveBeenCalled()
    updateSettings.mockResolvedValue({})
    await guardar()
    await waitFor(() => expect(updateSettings).toHaveBeenCalledWith('venue-1', { cardAlLlegar: true }))
  })

  it('apagarla no pregunta', async () => {
    await abrir(prendida())
    expect(casilla()).toBeChecked()
    await userEvent.click(casilla())
    expect(screen.queryByRole('alertdialog')).toBeNull()
    updateSettings.mockResolvedValue({})
    await guardar()
    await waitFor(() => expect(updateSettings).toHaveBeenCalledWith('venue-1', { cardAlLlegar: false }))
  })

  it('409 CARD_AL_LLEGAR_REQUIRES: enseña el mensaje del servidor junto a la casilla, que vuelve a apagada; nada dice «Guardado»', async () => {
    await abrir(ajustes())
    const message = 'Ninguna caja puede recibir pedidos pagados todavía.'
    updateSettings.mockRejectedValue({
      response: { status: 409, data: { code: 'CARD_AL_LLEGAR_REQUIRES', message, details: { falta: 'CAJA' } } },
    })
    await prender()
    await guardar()
    expect(await caja().findByRole('alert')).toHaveTextContent(message)
    expect(casilla()).not.toBeChecked()
    expect(toast).not.toHaveBeenCalled()
    // Volver a tocarla quita el mensaje viejo.
    await prender()
    expect(caja().queryByRole('alert')).toBeNull()
  })

  it('si apagan una de las otras, se queda prendida y dice que no se ofrece y qué falta; se puede apagar', async () => {
    await abrir(prendida({}, { offeredNow: true }))
    expect(caja().getByRole('status')).toHaveTextContent('Ahora tus clientes pueden pagar con tarjeta aunque no haya nadie en caja.')
    await userEvent.click(screen.getByRole('switch', { name: 'Pagar en línea' }))
    expect(casilla()).toBeChecked()
    expect(casilla()).toBeEnabled()
    expect(caja().getByRole('status')).toHaveTextContent('Se queda prendida, pero así no se ofrece. Falta prender «Pagar en línea».')
  })

  it('recién prendida y sin guardar, no presume que «se queda prendida»: sólo dice qué falta', async () => {
    await abrir(ajustes())
    await prender()
    expect(caja().queryByRole('status')).toBeNull()
    await userEvent.click(screen.getByRole('switch', { name: 'Pagar en línea' }))
    expect(caja().getByRole('status')).toHaveTextContent(/^Falta prender «Pagar en línea»\.$/)
  })

  it('si lo que faltaba se acaba de prender y no se ha guardado, no inventa por qué «ahora no se ofrece»', async () => {
    await abrir(prendida({ prepareOnArrival: false }))
    expect(caja().getByRole('status')).toHaveTextContent(`Se queda prendida, pero así no se ofrece. Falta prender «${AL_LLEGAR}».`)
    await userEvent.click(screen.getByRole('switch', { name: AL_LLEGAR }))
    expect(casilla()).toBeChecked()
    expect(caja().queryByRole('status')).toBeNull()
  })

  it('con la lectura fallando no dice que «ahora» se ofrece: dice a qué hora se vio', async () => {
    await abrir(prendida({}, { offeredNow: true }))
    getSettings.mockRejectedValue(new Error('sin red'))
    await act(() => qc.refetchQueries())
    await waitFor(() => expect(caja().getByRole('status')).toHaveTextContent(/^Visto a las T\(.*\); sin conexión$/))
  })

  it.each([
    ['tienda apagada', { store: { status: 'DISABLED' } }, 'Ahora no se ofrece: la tienda está apagada.'],
    ['en pausa', { store: { status: 'PAUSED' } }, 'Ahora no se ofrece: la tienda está en pausa.'],
    [
      'con una caja atendiendo',
      { store: { status: 'OPEN' }, cardNadie: { enabled: true, lastAlertAt: null, offeredNow: true } },
      'Ahora hay una caja atendiendo: tus clientes usan «Pagar en línea» como siempre. Ésta se ofrece cuando no haya nadie.',
    ],
    [
      'sin Stripe que cobre',
      { card: { enabled: false, merchantStatus: 'NOT_CHARGEABLE' } },
      'Ahora no se ofrece: falta una cuenta de Stripe que pueda cobrar.',
    ],
    ['sin saber por qué', {}, 'Ahora no se ofrece. Revisa que la tienda tenga horario para hoy o mañana y que el negocio tenga teléfono.'],
  ])('prendida pero no se ofrece ahora · %s', async (_caso, over, texto) => {
    await abrir(prendida(over))
    expect(caja().getByRole('status')).toHaveTextContent(texto)
  })

  it('la ayuda de «al llegar» no promete «no se cobra nada antes» con la casilla prendida, y dice dónde se ve en cada lado', async () => {
    await abrir(ajustes())
    expect(screen.getByText(NO_COBRA_ANTES)).toBeInTheDocument()
    await prender()
    expect(screen.queryByText(NO_COBRA_ANTES)).toBeNull()
    const ayuda = screen.getByText(/Si paga con tarjeta, se le cobra al pedir; si no, paga en caja al llegar\./)
    expect(ayuda).toHaveTextContent('en la caja, en «Se prepara al llegar»')
    expect(ayuda).toHaveTextContent('en la Bandeja de este panel lo ves en «Pagados en espera»')
  })

  it('«Pagar en línea» no dice que el dinero siempre se aparta: con la casilla prendida, sin nadie en caja se cobra al pedir', async () => {
    await abrir(ajustes())
    expect(screen.getByText(SOLO_APARTA)).toBeInTheDocument()
    await prender()
    expect(screen.queryByText(SOLO_APARTA)).toBeNull()
    expect(
      screen.getByText(
        'El cliente paga con tarjeta al pedir. Si hay una caja atendiendo, su dinero se aparta y se cobra cuando la caja abre su pedido; si nadie lo abre en 10 minutos, se libera y no se le cobra. Si no hay nadie en caja, se le cobra al pedir.',
      ),
    ).toBeInTheDocument()
  })

  it.each([
    ['«al llegar»', { prepareOnArrival: false }],
    ['«Pagar en línea»', { cardOnlineNadie: false }],
    ['una caja capaz', { cardLlegada: { enabled: true, cajaCapaz: false, offeredNow: false } }],
  ])('prendida pero le falta %s: no se ofrece, y las ayudas de las otras casillas dicen lo de siempre', async (_falta, over) => {
    await abrir(prendida(over))
    expect(casilla()).toBeChecked()
    expect(screen.getByText(NO_COBRA_ANTES)).toBeInTheDocument()
    expect(screen.getByText(SOLO_APARTA)).toBeInTheDocument()
  })

  const PUEDEN = 'Ahora tus clientes pueden pagar con tarjeta aunque no haya nadie en caja.'
  it.each([
    ['cerrada por horario', { store: { status: 'CLOSED' } }],
    ['sin una caja', {}],
    ['abierta, sin una caja que avise', { store: { status: 'OPEN' } }],
    ['abierta por otra regla', { store: { status: 'RARO' }, cardNadie: { enabled: true, lastAlertAt: null, offeredNow: true } }],
  ])('si ahora se ofrece por la casilla, «Pagar en línea» no dice que no pueden pagar · tienda %s', async (_caso, over) => {
    await abrir(prendida(over, { offeredNow: true }))
    expect(caja().getByRole('status')).toHaveTextContent(PUEDEN)
    expect(screen.queryByText(/no ven «Pagar ahora»/)).toBeNull()
    expect(screen.queryByText(/^Ahora no se ofrece/)).toBeNull()
  })

  it('si no se ofrece por la casilla, «Pagar en línea» sigue diciendo por qué no; y con una caja que avisa, que sí', async () => {
    await abrir(prendida({ store: { status: 'CLOSED' } }))
    expect(screen.getByText('Ahora tus clientes no ven «Pagar ahora»: la tienda está cerrada por horario.')).toBeInTheDocument()
    getSettings.mockResolvedValue(
      prendida({ store: { status: 'OPEN' }, cardNadie: { enabled: true, lastAlertAt: null, offeredNow: true } }, { offeredNow: true }),
    )
    await act(() => qc.refetchQueries())
    expect(await screen.findByText('Ahora tus clientes ven «Pagar ahora».')).toBeInTheDocument()
  })

  describe('«Estado de la tienda» sin caja conectada (N1)', () => {
    const SIGUE = 'Sin caja conectada: la tienda sigue recibiendo pedidos y se preparan cuando el cliente llega.'
    const DE_SIEMPRE = 'Sin aparato conectado: deja la Bandeja abierta y visible en una computadora o tableta para recibir pedidos'
    // hz:24d26862:D3: con «No, entran solos» la Bandeja no la mantiene abierta: esta pantalla ya lo decía más abajo y arriba decía lo contrario.
    const SOLOS =
      'Sin aparato conectado: la tienda recibe pedidos mientras una terminal o un POS con «Pedidos por pagar» esté conectado y con la caja abierta'
    const estado = () => document.querySelector('[data-tour="online-ordering-store-status"]')!.textContent!.replace(/^[^:]*: /, '')

    it.each([
      ['prendido «al llegar»', ajustes(), SIGUE],
      ['y se cobra al pedir', prendida({}, { offeredNow: true }), `${SIGUE} Si paga con tarjeta, se le cobra al pedir.`],
      ['la tarjeta prendida que ahora no se ofrece', prendida(), SIGUE],
      ['apagado «al llegar»', prendida({ prepareOnArrival: false }), SOLOS],
      ['ninguna caja puede recibirlos', ajustes({ alLlegarBloqueo: 'NO_AL_LLEGAR_DEVICE' }), SOLOS],
      ['«Mi equipo» con la casilla guardada', ajustes({ requiresAcceptance: true }), DE_SIEMPRE],
      ['servidor viejo', ajustes({ prepareOnArrival: undefined, cardAlLlegar: undefined, cardLlegada: undefined }), SOLOS],
    ])('dice si sigue recibiendo · %s', async (_caso, s, texto) => {
      await abrir(s)
      expect(estado()).toBe(texto)
    })

    it.each([
      ['en pausa', { status: 'PAUSED', manualPause: true }, 'Pausada desde Configuración'],
      ['apagada', { status: 'DISABLED' }, 'Apagada'],
      ['fuera de horario', { status: 'CLOSED' }, 'Cerrada por horario'],
      ['abierta', { status: 'OPEN' }, 'Abierta'],
    ])('con las dos casillas prendidas, gana el texto de siempre · %s', async (_caso, store, texto) => {
      await abrir(prendida({ store }, { offeredNow: true }))
      expect(estado()).toBe(texto)
    })

    it('habla de lo guardado: apagar la casilla sin guardar todavía no cambia el estado', async () => {
      await abrir(ajustes())
      await userEvent.click(screen.getByRole('switch', { name: AL_LLEGAR }))
      expect(estado()).toBe(SIGUE)
    })
  })
})
