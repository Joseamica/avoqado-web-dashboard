/**
 * hz:0e9fdf20:D4 — qué se hace con lo que el cliente ya pagó en línea, visto desde la ficha de la cita, con los textos reales de
 * `src/locales`. Con un SERVIDOR que no manda `depositDecision`, la prueba son los archivos de D1, que no se editan.
 */
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { InternalAxiosRequestConfig } from 'axios'
import i18next from 'i18next'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import api from '@/api'
import { BreadcrumbProvider } from '@/context/BreadcrumbContext'
import reservationsEn from '@/locales/en/reservations.json'
import commonEs from '@/locales/es/common.json'
import reservationsEs from '@/locales/es/reservations.json'
import { RATO_DEL_DOBLE_CLIC_MS } from '@/lib/llaveDeEnvio'
import type { DepositDecision, Reservation } from '@/types/reservation'

const red = vi.hoisted(() => ({
  t: {} as Record<string, unknown>,
  permisos: [] as string[],
  reserva: {} as Record<string, unknown>,
}))
const toast = vi.hoisted(() => vi.fn())
const svc = vi.hoisted(() => ({
  getReservation: vi.fn(),
  cancelReservation: vi.fn(),
  undoCheckIn: vi.fn(),
  checkIn: vi.fn(),
  markNoShow: vi.fn(),
  settleDepositRequest: vi.fn(),
  refundDepositRequest: vi.fn(),
  keepDeposit: vi.fn(),
}))

vi.mock('@/services/reservation.service', () => ({ default: svc, reservationService: svc }))
vi.mock('@/services/classSession.service', () => ({ default: {} }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: (p: string) => red.permisos.includes(p) }) }))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/mi-negocio', venue: { type: 'SALON' } }),
}))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: { timezone: 'America/Mexico_City' } }) }))
vi.mock('react-i18next', async original => ({
  ...(await original<typeof import('react-i18next')>()),
  useTranslation: (ns?: string) => ({ t: red.t[ns ?? 'common'] ?? ((k: string) => k), i18n: { language: 'es' } }),
}))

const textos = i18next.createInstance()
void textos.init({
  lng: 'es',
  initAsync: false,
  interpolation: { escapeValue: false },
  resources: { es: { common: commonEs, reservations: reservationsEs }, en: { reservations: reservationsEn } },
})
for (const ns of ['common', 'reservations']) red.t[ns] = textos.getFixedT('es', ns)

import { palabraDelDeposito } from '../../destinoDelDeposito'
import ReservationDetail from '../../ReservationDetail'

const QUE_HACEMOS = '¿Qué hacemos con sus $300.00?'
const DEVOLVER = 'Se le devuelven'
const QUEDAR = 'El negocio se los queda'
const SI_VINO_DESCONTADO = 'Sí vino: ya se los descontamos'
const CONFIRMAR = 'Confirmar Cancelación'
const NO_SE_GUARDO = 'No se guardó qué hacer con su dinero. Revisa la reservación.'
/** La hora de la cita al abrir la ventana, y la que le pone otra persona mientras tanto. */
const HORA = '2027-03-15T14:00:00.000Z'
const REAGENDADA = { startsAt: '2027-03-15T16:00:00.000Z', endsAt: '2027-03-15T17:00:00.000Z' }
const CAMBIO_DE_HORA = 'La cita cambió de hora. Revísala antes de decir qué hacemos con su dinero.'

const decision = (extra: Partial<DepositDecision> = {}): Pick<Reservation, 'depositDecision'> => ({
  depositDecision: { amount: '300', options: [], onCancel: 'REFUND', cancelOptions: [], noShowOptions: ['REFUND', 'KEEP'], ...extra },
})
const pregunta = (cancelOptions: DepositDecision['cancelOptions']) => decision({ onCancel: 'ASK', cancelOptions })
/** Pagó su depósito al reservar. */
const cita = (extra: Partial<Reservation> = {}): Partial<Reservation> => ({
  id: 'r1',
  venueId: 'v1',
  confirmationCode: 'RES-1',
  status: 'CONFIRMED',
  channel: 'WEB',
  startsAt: HORA,
  endsAt: '2027-03-15T15:00:00.000Z',
  duration: 60,
  guestName: 'Cliente',
  guestPhone: '5550000000',
  customer: null,
  partySize: 1,
  depositRequestedAt: null,
  depositPaidAt: '2027-03-03T12:00:00.000Z',
  depositAmount: 300,
  depositStatus: 'PAID',
  refundStatus: null,
  depositSettledAt: null,
  depositRefundable: true,
  tags: [],
  statusLog: [],
  ...decision(),
  ...extra,
})

const abrirFicha = async (reserva: Partial<Reservation>) => {
  red.reserva = reserva
  // Los cambios salen aunque no haya red, como en `src/lib/queryClient.ts`.
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { networkMode: 'always' } } })
  const { unmount } = render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/reservations/r1']}>
        <BreadcrumbProvider>
          <Routes>
            <Route path="/reservations/:reservationId" element={<ReservationDetail />} />
          </Routes>
        </BreadcrumbProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  await screen.findByRole('heading', { name: 'Cliente' })
  return unmount
}
const boton = (name: string | RegExp) => screen.queryByRole('button', { name }) as HTMLButtonElement | null
/** El nombre de una opción trae también su renglón: se busca por la respuesta, que va primero. */
const RECLAMADO = 'El cliente reclamó este pago a su banco y el banco ya retiró el dinero.'
const opcion = (texto: string) => screen.queryByRole('radio', { name: new RegExp(`^${texto}`) })
const opciones = () => screen.queryAllByRole('radio').map(r => (r.closest('label') ?? r).textContent)
const avisos = () => toast.mock.calls.map(([aviso]) => aviso.title)
const marcadas = () => screen.queryAllByRole('radio', { checked: true })
const DESCONTADO = { depositSettledAt: '2027-03-15T16:00:00.000Z' }
const SE_LOS_QUEDA = { description: 'Ya habían contestado: el negocio se los queda.', variant: 'destructive' }
const SE_DEVUELVEN = { description: 'Ya habían contestado: se le devuelven.', variant: 'destructive' }
const YA_SE_DESCONTO = { description: 'Ya habían contestado: ya se los descontaron en la caja.', variant: 'destructive' }
const RECHAZADA = { description: reservationsEs.detail.prepayment.refundRejected, variant: 'destructive' }
/** De dos que contestan gana la primera: el SERVIDOR contesta 200 con lo de ella. */
const DE_DOS_GANA_LA_PRIMERA: [string, string, Partial<Reservation>, object][] = [
  ['mandó devolverlo y ya se los habían quedado', DEVOLVER, { depositStatus: 'FORFEITED' }, SE_LOS_QUEDA],
  ['mandó quedárselos y ya habían pedido devolverlo', QUEDAR, { refundStatus: 'PENDING' }, SE_DEVUELVEN],
  ['mandó devolverlo y ya se lo habían descontado', DEVOLVER, DESCONTADO, YA_SE_DESCONTO],
  ['mandó quedárselos y ya se lo habían descontado', QUEDAR, DESCONTADO, YA_SE_DESCONTO],
  ['mandó devolverlo y el banco lo rechazó', DEVOLVER, { refundStatus: 'FAILED' }, RECHAZADA],
  ['mandó quedárselos, ya habían pedido devolverlo y el banco lo rechazó', QUEDAR, { refundStatus: 'FAILED' }, RECHAZADA],
  ['quedó como lo mandó: devolverlo', DEVOLVER, { refundStatus: 'PENDING' }, {}],
  // Desde otra ventana dijeron «Le cobramos todo»: también se le devuelven.
  ['quedó como lo mandó: devolverlo, porque en la caja le cobraron todo', DEVOLVER, { ...DESCONTADO, refundStatus: 'PENDING' }, {}],
  ['quedó como lo mandó: quedárselos', QUEDAR, { depositStatus: 'FORFEITED' }, {}],
]
/** «Sí vino» sólo se contesta al cancelar. */
const GANO_LA_OTRA_AL_CANCELAR: typeof DE_DOS_GANA_LA_PRIMERA = [
  ...DE_DOS_GANA_LA_PRIMERA,
  ['mandó que ya se lo descontaron y se lo habían quedado', SI_VINO_DESCONTADO, { depositStatus: 'FORFEITED' }, SE_LOS_QUEDA],
  ['mandó que ya se lo descontaron y habían pedido devolverlo', SI_VINO_DESCONTADO, { refundStatus: 'PENDING' }, SE_DEVUELVEN],
  ['quedó como lo mandó: ya se lo descontaron', SI_VINO_DESCONTADO, DESCONTADO, {}],
]
/** Ya no vuelve a contestar: lo que se ve sale de lo que dejó la acción, no de releer. */
const relecturaDetenida = () => svc.getReservation.mockReturnValue(new Promise(() => {}))
const cerrada = () => waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
/** Otra persona la cambió desde otro aparato: aquí se ve al volver a la pestaña. */
const otraPersona = async (reserva: Partial<Reservation>) => {
  red.reserva = reserva
  const leidas = svc.getReservation.mock.calls.length
  fireEvent(window, new Event('visibilitychange'))
  await waitFor(() => expect(svc.getReservation.mock.calls.length).toBeGreaterThan(leidas))
  await waitFor(() => expect(screen.getAllByText(reservationsEs.status[reserva.status!]).length).toBeGreaterThan(0))
}
/** Otra persona la reagendó; la ficha lo ve y el SERVIDOR rechaza lo que traiga la hora de antes. */
const reagendada = (llamada: typeof svc.markNoShow, suya: Partial<Reservation>) =>
  llamada.mockImplementation(async () => {
    red.reserva = { ...suya, ...REAGENDADA }
    throw { response: { status: 409, data: { code: 'APPOINTMENT_TIME_CHANGED', message: CAMBIO_DE_HORA } } }
  })
/** Llegó: ya no se cancela ni se marca «No se presentó». */
const llego = () =>
  cita({ status: 'CHECKED_IN', ...decision({ options: ['CHARGED_REMAINDER', 'CHARGED_ALL'], onCancel: null, noShowOptions: [] }) })

beforeEach(() => {
  vi.resetAllMocks()
  red.permisos = ['reservations:read', 'reservations:update', 'reservations:cancel']
  svc.getReservation.mockImplementation(async () => red.reserva)
})
afterEach(() => onlineManager.setOnline(true))

describe('Cancelar una cita que el cliente ya pagó en línea', () => {
  const abrirCancelar = async () => {
    fireEvent.click(boton('Cancelar')!)
    return within(await screen.findByRole('alertdialog'))
  }
  const confirmar = () => boton(CONFIRMAR)!
  const cancelada =
    (extra: Partial<Reservation> = {}) =>
    async () => {
      red.reserva = cita({ status: 'CANCELLED', depositDecision: null, depositRefundable: false, ...extra })
      return red.reserva
    }

  it('se le devuelven: lo dice sin preguntar, y viaja lo que dijo la ventana', async () => {
    await abrirFicha(cita())
    svc.cancelReservation.mockImplementation(cancelada({ refundStatus: 'PENDING' }))
    const ventana = await abrirCancelar()
    expect(ventana.getByText('Se le devuelven $300.00 a su tarjeta.')).toBeTruthy()
    expect(opciones()).toEqual([])
    fireEvent.click(confirmar())
    await waitFor(() => expect(svc.cancelReservation.mock.calls).toEqual([['v1', 'r1', undefined, 'REFUND', HORA]]))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  })

  it('si hay que preguntar, nada viene marcado y no se puede confirmar sin contestar; dos clics, una llamada', async () => {
    await abrirFicha(cita(pregunta(['REFUND', 'KEEP'])))
    svc.cancelReservation.mockReturnValue(new Promise(() => {}))
    const ventana = await abrirCancelar()
    expect(ventana.getByRole('radiogroup', { name: QUE_HACEMOS })).toBeTruthy()
    expect(opciones()).toEqual([`${DEVOLVER}A su tarjeta. No se puede deshacer`, `${QUEDAR}No tiene correo: avísale tú`])
    expect(marcadas()).toEqual([])
    expect(ventana.queryByText(/Se le devuelven \$/)).toBeNull()
    expect(confirmar().disabled).toBe(true)
    fireEvent.click(confirmar())
    expect(svc.cancelReservation).not.toHaveBeenCalled()

    // Se toca el renglón entero, no sólo el círculo.
    fireEvent.click(ventana.getByText(QUEDAR))
    expect(marcadas()).toEqual([opcion(QUEDAR)])
    expect(confirmar().disabled).toBe(false)
    const aceptar = confirmar()
    fireEvent.click(aceptar)
    fireEvent.click(aceptar)
    await screen.findByRole('button', { name: 'Cancelando…' })
    expect(svc.cancelReservation.mock.calls).toEqual([['v1', 'r1', undefined, 'KEEP', HORA]])
    expect(screen.getAllByRole('radio').every(r => (r as HTMLButtonElement).disabled)).toBe(true)
  })

  it('ya había empezado: también se puede decir que sí vino, y el motivo viaja junto', async () => {
    // Aquí viaja en el mismo cancelar, que no pide modificar.
    red.permisos = ['reservations:read', 'reservations:cancel']
    await abrirFicha(cita(pregunta(['REFUND', 'KEEP', 'SETTLED'])))
    svc.cancelReservation.mockImplementation(cancelada({ depositSettledAt: '2027-03-15T16:00:00.000Z' }))
    const ventana = await abrirCancelar()
    expect(opciones()[2]).toBe(`${SI_VINO_DESCONTADO}No se devuelve nada ni se le escribe. No se puede cambiar`)
    fireEvent.click(opcion(SI_VINO_DESCONTADO)!)
    fireEvent.change(ventana.getByRole('textbox'), { target: { value: 'Se equivocó de día' } })
    fireEvent.click(confirmar())
    await waitFor(() => expect(svc.cancelReservation.mock.calls).toEqual([['v1', 'r1', 'Se equivocó de día', 'SETTLED', HORA]]))
  })

  it('una sola respuesta posible: sale sólo ésa y tampoco viene marcada', async () => {
    await abrirFicha(cita(pregunta(['KEEP'])))
    await abrirCancelar()
    expect(opciones()).toEqual([`${QUEDAR}No tiene correo: avísale tú`])
    expect(marcadas()).toEqual([])
    expect(confirmar().disabled).toBe(true)
  })

  it.each([
    ['el correo de su ficha', { customer: { firstName: 'Cliente', email: 'cliente@example.com' } as Reservation['customer'] }],
    ['el correo que dejó al reservar', { guestEmail: 'cliente@example.com' }],
  ])('con %s, dice que se le avisa', async (_caso, extra) => {
    await abrirFicha(cita({ ...pregunta(['KEEP']), ...extra }))
    await abrirCancelar()
    expect(opciones()).toEqual([`${QUEDAR}Se le avisa por correo`])
  })

  it('las opciones dependen de la hora: abrir la ventana relee una vez, y lo que ya no se puede contestar no cuenta', async () => {
    await abrirFicha(cita(pregunta(['REFUND', 'KEEP', 'SETTLED'])))
    expect(svc.getReservation).toHaveBeenCalledTimes(1)
    let contestar: (r: unknown) => void = () => {}
    svc.getReservation.mockReturnValueOnce(new Promise(listo => (contestar = listo)))
    await abrirCancelar()
    expect(svc.getReservation).toHaveBeenCalledTimes(2)
    fireEvent.click(opcion(SI_VINO_DESCONTADO)!)
    expect(confirmar().disabled).toBe(false)

    contestar(cita(pregunta(['REFUND', 'KEEP'])))
    await waitFor(() => expect(opcion(SI_VINO_DESCONTADO)).toBeNull())
    expect(marcadas()).toEqual([])
    expect(confirmar().disabled).toBe(true)
    fireEvent.click(confirmar())
    expect(svc.cancelReservation).not.toHaveBeenCalled()
    expect(svc.getReservation).toHaveBeenCalledTimes(2)
  })

  it('eligió que se los queda y al releer sólo queda devolverle: no se devuelve hasta que lo diga', async () => {
    await abrirFicha(cita(pregunta(['REFUND', 'KEEP'])))
    let contestar: (r: unknown) => void = () => {}
    svc.getReservation.mockReturnValueOnce(new Promise(listo => (contestar = listo)))
    svc.cancelReservation.mockReturnValue(new Promise(() => {}))
    const ventana = await abrirCancelar()
    fireEvent.click(opcion(QUEDAR)!)
    expect(confirmar().disabled).toBe(false)

    contestar(cita())
    await waitFor(() => expect(opcion(QUEDAR)).toBeNull())
    expect(confirmar().disabled).toBe(true)
    fireEvent.click(confirmar())
    expect(svc.cancelReservation).not.toHaveBeenCalled()

    // La salida está ahí mismo: contestar otra vez.
    expect(ventana.getByRole('radiogroup', { name: QUE_HACEMOS })).toBeTruthy()
    expect(marcadas()).toEqual([])
    fireEvent.click(opcion(DEVOLVER)!)
    fireEvent.click(confirmar())
    await waitFor(() => expect(svc.cancelReservation.mock.calls).toEqual([['v1', 'r1', undefined, 'REFUND', HORA]]))
  })

  it('le cambiaron la hora con la ventana abierta y la ficha no lo sabía: no se cancela, lo dice, y al abrirla otra vez es otra cita', async () => {
    const suya = cita(pregunta(['REFUND', 'KEEP']))
    await abrirFicha(suya)
    reagendada(svc.cancelReservation, suya)
    await abrirCancelar()
    fireEvent.click(opcion(QUEDAR)!)
    fireEvent.click(confirmar())
    await cerrada()
    expect(toast.mock.calls).toEqual([[{ title: commonEs.error, description: CAMBIO_DE_HORA, variant: 'destructive' }]])
    await waitFor(() => expect(svc.getReservation).toHaveBeenCalledTimes(3))

    await abrirCancelar()
    expect(marcadas()).toEqual([])
    expect(confirmar().disabled).toBe(true)
    fireEvent.click(opcion(QUEDAR)!)
    await new Promise(listo => setTimeout(listo, RATO_DEL_DOBLE_CLIC_MS))
    fireEvent.click(confirmar())
    await waitFor(() =>
      expect(svc.cancelReservation.mock.calls).toEqual([
        ['v1', 'r1', undefined, 'KEEP', HORA],
        ['v1', 'r1', undefined, 'KEEP', REAGENDADA.startsAt],
      ]),
    )
  })

  it.each([
    ['se borra lo marcado', pregunta(['REFUND', 'KEEP']), QUEDAR, 'KEEP'],
    // Lo que diga la ventana ahora («Se le devuelven») tampoco sale sin que ella vea la hora nueva.
    ['y ahora sólo toca devolverle', decision(), null, 'REFUND'],
  ] as const)(
    'le cambian la hora con la ventana abierta y la ficha lo ve: %s, y viaja la de cuando la abrió para que el SERVIDOR lo diga',
    async (_caso, ahora, otraVez, deposit) => {
      await abrirFicha(cita(pregunta(['REFUND', 'KEEP'])))
      await abrirCancelar()
      fireEvent.click(opcion(QUEDAR)!)
      const nueva = cita({ ...ahora, ...REAGENDADA })
      await otraPersona(nueva)
      await waitFor(() => expect(marcadas()).toEqual([]))
      expect(confirmar().disabled).toBe(!!otraVez)

      reagendada(svc.cancelReservation, nueva)
      if (otraVez) fireEvent.click(opcion(otraVez)!)
      fireEvent.click(confirmar())
      await cerrada()
      expect(svc.cancelReservation.mock.calls).toEqual([['v1', 'r1', undefined, deposit, HORA]])
    },
  )

  it('otra persona la cancela con la ventana abierta: se cierra, y lo que falta contestar se ve en la ficha', async () => {
    await abrirFicha(cita(pregunta(['REFUND', 'KEEP'])))
    let contestar: (r: unknown) => void = () => {}
    svc.getReservation.mockReturnValueOnce(new Promise(listo => (contestar = listo)))
    await abrirCancelar()
    contestar(cita({ status: 'CANCELLED', ...decision({ options: ['REFUND', 'KEEP'], onCancel: null, noShowOptions: [] }) }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(screen.getByRole('region', { name: QUE_HACEMOS })).toBeTruthy()
    expect(svc.cancelReservation).not.toHaveBeenCalled()
  })

  it.each(GANO_LA_OTRA_AL_CANCELAR)('%s: el aviso dice lo que quedó', async (_caso, respuesta, extra, dice) => {
    await abrirFicha(cita(pregunta(['REFUND', 'KEEP', 'SETTLED'])))
    svc.cancelReservation.mockImplementation(cancelada(extra))
    await abrirCancelar()
    fireEvent.click(opcion(respuesta)!)
    fireEvent.click(confirmar())
    await waitFor(() => expect(toast.mock.calls).toEqual([[{ title: 'Reservación cancelada', ...dice }]]))
  })

  it('se canceló, pero su dinero sigue sin decidir: lo dice', async () => {
    await abrirFicha(cita(pregunta(['REFUND', 'KEEP'])))
    svc.cancelReservation.mockImplementation(cancelada())
    await abrirCancelar()
    fireEvent.click(opcion(QUEDAR)!)
    fireEvent.click(confirmar())
    await waitFor(() =>
      expect(toast.mock.calls).toEqual([[{ title: 'Reservación cancelada', description: NO_SE_GUARDO, variant: 'destructive' }]]),
    )
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  it('otra persona marca la llegada con la ventana abierta y luego la deshace: no vuelve sola con lo que se había marcado', async () => {
    const suya = cita(pregunta(['REFUND', 'KEEP']))
    await abrirFicha(suya)
    await abrirCancelar()
    fireEvent.click(opcion(QUEDAR)!)
    await otraPersona(llego())
    await cerrada()
    await otraPersona(suya)
    expect(boton('Cancelar')).toBeTruthy()
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  it('cerrarla y abrirla otra vez: nada marcado', async () => {
    await abrirFicha(cita(pregunta(['REFUND', 'KEEP'])))
    const ventana = await abrirCancelar()
    fireEvent.click(opcion(QUEDAR)!)
    fireEvent.click(ventana.getByRole('button', { name: 'Cancelar' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    await abrirCancelar()
    expect(marcadas()).toEqual([])
    expect(confirmar().disabled).toBe(true)
  })

  it('recién cancelada, con la relectura detenida: ya no pregunta nada de cuando seguía viva', async () => {
    const depositQuestion = { amount: '300', since: '2027-03-15T06:00:00.000Z', orderWithoutDeposit: null }
    await abrirFicha(
      cita({ ...decision({ onCancel: 'ASK', cancelOptions: ['KEEP'], options: ['CHARGED_REMAINDER', 'NO_SHOW'] }), depositQuestion }),
    )
    expect(screen.getByText(/¿Qué pasó en la caja\?/)).toBeTruthy()
    await abrirCancelar()
    fireEvent.click(opcion(QUEDAR)!)
    svc.cancelReservation.mockImplementation(async () => {
      relecturaDetenida()
      // La respuesta de cancelar no trae la decisión ni la pregunta.
      const {
        depositDecision: _d,
        depositQuestion: _q,
        depositRefundable: _r,
        ...sinEllas
      } = cita({
        status: 'CANCELLED',
        depositStatus: 'FORFEITED',
      })
      return sinEllas
    })
    fireEvent.click(confirmar())
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(screen.queryByText(/¿Qué pasó en la caja\?/)).toBeNull()
    expect(screen.queryByText(QUE_HACEMOS)).toBeNull()
    expect(opciones()).toEqual([])
    expect(screen.getByText('Retenido')).toBeTruthy()
  })

  it('sin respuesta del SERVIDOR: se cierra, avisa la duda y no se manda otra vez', async () => {
    await abrirFicha(cita())
    svc.cancelReservation.mockRejectedValue({ message: 'Network Error' })
    await abrirCancelar()
    fireEvent.click(confirmar())
    expect(await screen.findByText(reservationsEs.detail.unknownOutcome)).toBeTruthy()
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(toast).not.toHaveBeenCalled()
    expect(svc.cancelReservation).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['el SERVIDOR no manda la decisión', undefined],
    ['no hay nada que decidir', null],
  ])('%s: la ventana y la llamada de siempre', async (_caso, depositDecision) => {
    await abrirFicha(cita({ depositDecision }))
    svc.cancelReservation.mockReturnValue(new Promise(() => {}))
    const ventana = await abrirCancelar()
    // Se relee, y mientras tanto ya se puede cancelar.
    expect(svc.getReservation).toHaveBeenCalledTimes(2)
    expect(ventana.queryByText(/devuelven/)).toBeNull()
    expect(opciones()).toEqual([])
    fireEvent.click(confirmar())
    await waitFor(() => expect(svc.cancelReservation.mock.calls).toEqual([['v1', 'r1', undefined]]))
  })

  it('no había pagado y paga con la ficha abierta: al abrir la ventana se sabe, y pregunta', async () => {
    await abrirFicha(cita({ depositStatus: 'PENDING', depositPaidAt: null, depositDecision: null }))
    red.reserva = cita(pregunta(['REFUND', 'KEEP']))
    await abrirCancelar()
    expect(await screen.findByRole('radiogroup', { name: QUE_HACEMOS })).toBeTruthy()
    expect(confirmar().disabled).toBe(true)
  })

  it.each([
    ['la relectura se cae', () => svc.getReservation.mockRejectedValue(new Error('Network Error'))],
    ['no hay internet', () => onlineManager.setOnline(false)],
  ])('no había pagado nada y %s: se puede cancelar igual', async (_caso, seCae) => {
    await abrirFicha(cita({ depositDecision: null }))
    seCae()
    svc.cancelReservation.mockReturnValue(new Promise(() => {}))
    await abrirCancelar()
    await screen.findByText(commonEs.loadFailure.partial)
    expect(confirmar().disabled).toBe(false)
    fireEvent.click(confirmar())
    await waitFor(() => expect(svc.cancelReservation.mock.calls).toEqual([['v1', 'r1', undefined]]))
  })
})

describe('La ficha pregunta por lo que ya pagó', () => {
  const TODAVIA = 'Todavía no le cobramos'
  const FALTABA = 'Le cobramos sólo lo que faltaba'
  const TODO = 'Le cobramos todo'
  const NO_VINO = 'No vino'
  const EN_CAJA = 'Depósito sin usar: $300.00 · ¿Qué pasó en la caja?'
  const DESCUENTALE = 'Descuéntale los $300.00 en la caja y contesta aquí'
  const GUARDAR = 'Guardar respuesta'
  const PIDE = 'Pide a un gerente que conteste'
  const DE_LA_CAJA = ['NOT_CHARGED', 'CHARGED_REMAINDER', 'CHARGED_ALL'] as const

  const pide = (options: DepositDecision['options'], extra: Partial<Reservation> = {}) =>
    cita({ ...decision({ options, onCancel: extra.status === 'CONFIRMED' || !extra.status ? 'REFUND' : null }), ...extra })
  const panel = () => screen.queryByRole('region', { name: EN_CAJA }) ?? screen.queryByRole('region', { name: QUE_HACEMOS })
  const botones = () =>
    within(panel()!)
      .queryAllByRole('button')
      .map(b => b.textContent)
  const tocar = (texto: string) => fireEvent.click(within(panel()!).getByRole('button', { name: new RegExp(`^${texto}`) }))
  const guardar = () => boton(GUARDAR)!
  /** El SERVIDOR ya lo guardó, pero la relectura no llega. */
  const queda =
    (extra: Partial<Reservation>, conSobre = true) =>
    async () => {
      relecturaDetenida()
      const { depositDecision: _d, depositRefundable: _r, ...nueva } = cita(extra)
      return conSobre ? { reservation: nueva } : nueva
    }

  it('antes de su día no se pregunta nada, aunque venga la pregunta de antes', async () => {
    const depositQuestion = { amount: '300', since: '2027-03-15T06:00:00.000Z', orderWithoutDeposit: null }
    await abrirFicha(pide([], { depositQuestion }))
    expect(screen.queryByText(/¿Qué pasó en la caja\?/)).toBeNull()
    expect(screen.queryByText(QUE_HACEMOS)).toBeNull()
  })

  it('su día: la pregunta de la caja con sus cuatro respuestas, y dice «depósito»', async () => {
    await abrirFicha(pide([...DE_LA_CAJA, 'NO_SHOW']))
    expect(within(panel()!).getByText(EN_CAJA)).toBeTruthy()
    expect(botones()).toEqual([
      `${TODAVIA}Se marca su llegada y su cuenta sale con el depósito descontado`,
      `${FALTABA}Se marca su llegada. No se cobra ni se devuelve nada`,
      `${TODO}Se le regresan $300.00 a su tarjeta`,
      `${NO_VINO}Se marca «No se presentó»`,
    ])
    expect(screen.queryByText(DESCUENTALE)).toBeNull()
    expect(opciones()).toEqual([])
  })

  it.each(['CONFIRMED', 'CHECKED_IN'] as const)('una mesa (%s): no hay cuenta que abrir, así que dice dónde descontarlo', async status => {
    const vivas = status === 'CONFIRMED' ? (['NO_SHOW'] as const) : []
    await abrirFicha(pide(['CHARGED_REMAINDER', 'CHARGED_ALL', ...vivas], { status }))
    expect(within(panel()!).getByText(DESCUENTALE)).toBeTruthy()
    expect(panel()!.textContent).not.toContain(TODAVIA)
    expect(botones().map(b => b!.startsWith(FALTABA) || b!.startsWith(TODO) || b!.startsWith(NO_VINO))).toEqual(
      Array(2 + vivas.length).fill(true),
    )
  })

  it('su cuenta ya se abrió sin descontarlo: dice cuál, no que se lo descuente en la caja', async () => {
    const depositQuestion = { amount: '300', since: '2027-03-15T06:00:00.000Z', orderWithoutDeposit: { id: 'o1', orderNumber: 'A-15' } }
    await abrirFicha(pide(['CHARGED_REMAINDER', 'CHARGED_ALL'], { status: 'CHECKED_IN', depositQuestion }))
    expect(within(panel()!).getByText(/^Su cuenta A-15 se abrió sin descontar el depósito\./)).toBeTruthy()
    expect(screen.queryByText(DESCUENTALE)).toBeNull()
  })

  it('Completada: sólo lo que el SERVIDOR deja contestar', async () => {
    await abrirFicha(pide(['CHARGED_REMAINDER', 'CHARGED_ALL'], { status: 'COMPLETED' }))
    expect(botones()).toEqual([`${FALTABA}No se cobra ni se devuelve nada`, `${TODO}Se le regresan $300.00 a su tarjeta`])
    expect(screen.queryByText(DESCUENTALE)).toBeNull()
  })

  it('sin permiso de cancelar no sale «Le cobramos todo»; a quién pedírselo se dice sólo si se puede contestar', async () => {
    const PIDE_SI_TODO = 'Si ya le cobraron todo, pide a un gerente que conteste.'
    red.permisos = ['reservations:read', 'reservations:update']
    const cerrar = await abrirFicha(pide([...DE_LA_CAJA, 'NO_SHOW']))
    expect(botones().some(b => b!.startsWith(TODO))).toBe(false)
    expect(screen.getByText(PIDE_SI_TODO)).toBeTruthy()
    cerrar()
    await abrirFicha(pide(['NOT_CHARGED', 'CHARGED_REMAINDER', 'NO_SHOW']))
    expect(screen.queryByText(PIDE_SI_TODO)).toBeNull()
  })

  it.each([
    [TODAVIA, svc.checkIn, { status: 'CHECKED_IN' }, false],
    [FALTABA, svc.settleDepositRequest, { status: 'CHECKED_IN', depositSettledAt: '2027-03-15T16:00:00.000Z' }, true],
    [TODO, svc.refundDepositRequest, { status: 'CHECKED_IN', refundStatus: 'PENDING' }, true],
  ] as const)('contestar «%s»: la pregunta se va aunque la relectura tarde', async (texto, llamada, extra, conSobre) => {
    await abrirFicha(pide([...DE_LA_CAJA, 'NO_SHOW'], { startsAt: '2026-03-15T14:00:00.000Z', endsAt: '2026-03-15T15:00:00.000Z' }))
    llamada.mockImplementation(queda(extra, conSobre))
    tocar(texto)
    if (texto === TODO) fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: texto }))
    await waitFor(() => expect(toast).toHaveBeenCalledTimes(1))
    expect(llamada.mock.calls).toEqual([texto === FALTABA ? ['v1', 'r1'] : ['v1', 'r1', true]])
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(panel()).toBeNull()
  })

  describe.each([
    ['el botón «No se presentó»', 'No se presentó', [], undefined],
    ['«No vino»', NO_VINO, ['CHARGED_REMAINDER', 'NO_SHOW'], true],
  ] as const)('que no vino, desde %s', (_desde, texto, options, contesta) => {
    const MARCADA = 'Marcada como «No se presentó»'
    const QUEDAN_SIN_DECIDIR = 'Sus $300.00 quedan sin decidir: pide a un gerente que conteste en la reservación.'
    const ventana = () => within(screen.getByRole('alertdialog'))
    const aceptar = () => ventana().getByRole<HTMLButtonElement>('button', { name: texto })
    const tocarlo = async () => {
      fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${texto}`) }))
      await screen.findByRole('alertdialog')
    }
    const abrir = async (extra: Partial<DepositDecision> = {}) => {
      const cerrar = await abrirFicha(cita(decision({ options: [...options], ...extra })))
      await tocarlo()
      return cerrar
    }
    /** Sin nada que contestar sobre su dinero, sale lo mismo que antes. */
    const comoHoy = contesta ? ['v1', 'r1', true] : ['v1', 'r1']

    it('pregunta qué se hace con lo que pagó, y no se puede aceptar sin contestar; dos clics, una llamada', async () => {
      await abrir()
      expect(ventana().getByRole('radiogroup', { name: QUE_HACEMOS })).toBeTruthy()
      expect(opciones()).toEqual([`${DEVOLVER}A su tarjeta. No se puede deshacer`, `${QUEDAR}No tiene correo: avísale tú`])
      expect(marcadas()).toEqual([])
      expect(ventana().queryByText(QUEDAN_SIN_DECIDIR)).toBeNull()
      expect(aceptar().disabled).toBe(true)
      fireEvent.click(aceptar())
      expect(svc.markNoShow).not.toHaveBeenCalled()

      svc.markNoShow.mockReturnValue(new Promise(() => {}))
      fireEvent.click(opcion(QUEDAR)!)
      const si = aceptar()
      expect(si.disabled).toBe(false)
      fireEvent.click(si)
      fireEvent.click(si)
      await screen.findByRole('button', { name: 'Marcando…' })
      expect(svc.markNoShow.mock.calls).toEqual([['v1', 'r1', contesta, 'KEEP', HORA]])
      expect(screen.getAllByRole('radio').every(r => (r as HTMLButtonElement).disabled)).toBe(true)
    })

    it.each([
      ['se le devuelven', DEVOLVER, 'REFUND', { refundStatus: 'PENDING' }, 'En proceso: se termina sola'],
      ['se los queda', QUEDAR, 'KEEP', { depositStatus: 'FORFEITED' }, 'Retenido'],
      // Otra persona acababa de contestar que se los queda: el SERVIDOR contesta 200 sin devolver nada.
      ['pidió devolver y otra persona ya se los quedó', DEVOLVER, 'REFUND', { depositStatus: 'FORFEITED' }, 'Retenido'],
    ] as const)('%s: la ficha dice cómo quedó aunque la relectura tarde', async (_caso, respuesta, deposit, extra, seLee) => {
      await abrir()
      svc.markNoShow.mockImplementation(queda({ status: 'NO_SHOW', ...extra }, false))
      fireEvent.click(opcion(respuesta)!)
      fireEvent.click(aceptar())
      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
      expect(svc.markNoShow.mock.calls).toEqual([['v1', 'r1', contesta, deposit, HORA]])
      expect(avisos()).toEqual([MARCADA])
      expect(screen.getByText(seLee)).toBeTruthy()
      expect(screen.queryAllByText(/^(Devolución en proceso|En proceso: se termina sola)$/)).toHaveLength('refundStatus' in extra ? 1 : 0)
      // Se está releyendo, y ya no ofrece lo de cuando seguía viva.
      expect(svc.getReservation).toHaveBeenCalledTimes(2)
      expect(panel()).toBeNull()
      expect(screen.queryByRole('button', { name: 'No se presentó' })).toBeNull()
    })

    it.each(DE_DOS_GANA_LA_PRIMERA)('%s: el aviso dice lo que quedó', async (_caso, respuesta, extra, dice) => {
      await abrir()
      svc.markNoShow.mockImplementation(queda({ status: 'NO_SHOW', ...extra }, false))
      fireEvent.click(opcion(respuesta)!)
      fireEvent.click(aceptar())
      await waitFor(() => expect(toast.mock.calls).toEqual([[{ title: MARCADA, ...dice }]]))
    })

    it('la marcó, pero lo de su dinero no se guardó (perdió el permiso en ese rato): lo dice y relee', async () => {
      await abrir()
      svc.markNoShow.mockImplementation(queda({ status: 'NO_SHOW' }, false))
      fireEvent.click(opcion(DEVOLVER)!)
      fireEvent.click(aceptar())
      await waitFor(() => expect(toast.mock.calls).toEqual([[{ title: MARCADA, description: NO_SE_GUARDO, variant: 'destructive' }]]))
      await waitFor(() => expect(svc.getReservation).toHaveBeenCalledTimes(2))
      expect(screen.queryByRole('alertdialog')).toBeNull()
    })

    it('otra persona marca la llegada con la ventana abierta y luego la deshace: no vuelve sola con lo que se había marcado', async () => {
      await abrir()
      const suya = red.reserva as Partial<Reservation>
      fireEvent.click(opcion(QUEDAR)!)
      await otraPersona(llego())
      await cerrada()
      await otraPersona(suya)
      expect(boton(new RegExp(`^${texto}`))).toBeTruthy()
      expect(screen.queryByRole('alertdialog')).toBeNull()
    })

    it.each([
      ['cerró la ventana sin aceptar', true],
      ['la dejó abierta', false],
    ])('marcó una respuesta y %s; otra persona la marca sin decidir: la ficha pregunta sin nada marcado', async (_caso, cerrar) => {
      await abrir()
      fireEvent.click(opcion(QUEDAR)!)
      if (cerrar) {
        fireEvent.click(ventana().getByRole('button', { name: 'Cancelar' }))
        await cerrada()
      }
      await otraPersona(pide(['REFUND', 'KEEP'], { status: 'NO_SHOW' }))
      await cerrada()
      expect(screen.getByRole('region', { name: QUE_HACEMOS })).toBeTruthy()
      expect(marcadas()).toEqual([])
      expect(guardar().disabled).toBe(true)
    })

    it('sin permiso de cancelar: la marca, y la ventana dice que su dinero queda sin decidir y quién contesta', async () => {
      red.permisos = ['reservations:read', 'reservations:update']
      await abrir()
      expect(ventana().getByText(QUEDAN_SIN_DECIDIR)).toBeTruthy()
      expect(opciones()).toEqual([])
      expect(aceptar().disabled).toBe(false)
      svc.markNoShow.mockImplementation(queda({ status: 'NO_SHOW' }, false))
      fireEvent.click(aceptar())
      await waitFor(() => expect(avisos()).toEqual([MARCADA]))
      expect(svc.markNoShow.mock.calls).toEqual([comoHoy])
    })

    it('una sola respuesta posible: sale sólo ésa y tampoco viene marcada', async () => {
      await abrir({ noShowOptions: ['KEEP'] })
      expect(opciones()).toEqual([`${QUEDAR}No tiene correo: avísale tú`])
      expect(marcadas()).toEqual([])
      expect(aceptar().disabled).toBe(true)
    })

    it.each([
      ['no hay nada que contestar', decision({ options: [...options], noShowOptions: [] })],
      // «No vino» no sale si no hay nada que decidir; con un SERVIDOR anterior sí, por la pregunta de antes.
      ...(contesta ? [] : [['no hay nada que decidir', { depositDecision: null }] as const]),
      [
        'el SERVIDOR no manda la decisión',
        {
          depositDecision: undefined,
          depositQuestion: contesta && { amount: '300', since: '2027-03-15T06:00:00.000Z', orderWithoutDeposit: null },
        },
      ],
    ] as const)('%s: la ventana y la llamada de siempre', async (_caso, extra) => {
      await abrirFicha(cita(extra))
      await tocarlo()
      expect(opciones()).toEqual([])
      expect(ventana().queryByText(QUEDAN_SIN_DECIDIR)).toBeNull()
      svc.markNoShow.mockImplementation(queda({ status: 'NO_SHOW' }, false))
      fireEvent.click(aceptar())
      await waitFor(() => expect(avisos()).toEqual([MARCADA]))
      expect(svc.markNoShow.mock.calls).toEqual([comoHoy])
    })

    it('ya habían contestado otra cosa: dice qué, cierra y relee; al abrirla otra vez nada viene marcado', async () => {
      await abrir()
      const message = 'Ya se pidió devolver su depósito.'
      svc.markNoShow.mockRejectedValue({ response: { status: 409, data: { code: 'DEPOSIT_ALREADY_ANSWERED', message } } })
      fireEvent.click(opcion(QUEDAR)!)
      fireEvent.click(aceptar())
      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
      expect(toast.mock.calls.map(([aviso]) => aviso.description ?? aviso.title)).toEqual([message])
      await waitFor(() => expect(svc.getReservation).toHaveBeenCalledTimes(2))
      await tocarlo()
      expect(marcadas()).toEqual([])
      expect(aceptar().disabled).toBe(true)
    })

    it('le cambiaron la hora con la ventana abierta: se borra lo marcado y, si la contesta igual, el SERVIDOR no la marca y lo dice', async () => {
      await abrir()
      fireEvent.click(opcion(QUEDAR)!)
      const nueva = { ...(red.reserva as Partial<Reservation>), ...REAGENDADA }
      await otraPersona(nueva)
      await waitFor(() => expect(marcadas()).toEqual([]))
      expect(aceptar().disabled).toBe(true)

      reagendada(svc.markNoShow, nueva)
      const leidas = svc.getReservation.mock.calls.length
      fireEvent.click(opcion(QUEDAR)!)
      fireEvent.click(aceptar())
      await cerrada()
      expect(svc.markNoShow.mock.calls).toEqual([['v1', 'r1', contesta, 'KEEP', HORA]])
      expect(toast.mock.calls.map(([aviso]) => [aviso.description ?? aviso.title, aviso.variant])).toEqual([
        [CAMBIO_DE_HORA, 'destructive'],
      ])
      await waitFor(() => expect(svc.getReservation).toHaveBeenCalledTimes(leidas + 1))

      // Ya la vio: ahora sí viaja la nueva.
      await tocarlo()
      expect(marcadas()).toEqual([])
      await new Promise(listo => setTimeout(listo, RATO_DEL_DOBLE_CLIC_MS))
      fireEvent.click(opcion(QUEDAR)!)
      fireEvent.click(aceptar())
      await waitFor(() => expect(svc.markNoShow.mock.lastCall).toEqual(['v1', 'r1', contesta, 'KEEP', REAGENDADA.startsAt]))
    })

    it('cerrarla y abrirla otra vez: nada marcado', async () => {
      await abrir()
      fireEvent.click(opcion(QUEDAR)!)
      fireEvent.click(ventana().getByRole('button', { name: 'Cancelar' }))
      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
      await tocarlo()
      expect(marcadas()).toEqual([])
      expect(aceptar().disabled).toBe(true)
    })

    it('sin respuesta del SERVIDOR: se cierra, avisa la duda y no se manda otra vez', async () => {
      await abrir()
      svc.markNoShow.mockRejectedValue({ message: 'Network Error' })
      fireEvent.click(opcion(DEVOLVER)!)
      fireEvent.click(aceptar())
      expect(await screen.findByText(reservationsEs.detail.unknownOutcome)).toBeTruthy()
      expect(screen.queryByRole('alertdialog')).toBeNull()
      expect(toast).not.toHaveBeenCalled()
      expect(svc.markNoShow).toHaveBeenCalledTimes(1)
    })
  })

  describe('cancelada o «No se presentó»', () => {
    it.each([
      ['CANCELLED', DEVOLVER, svc.refundDepositRequest, ['v1', 'r1'], { refundStatus: 'PENDING' }, 'Devolución en proceso'],
      ['CANCELLED', QUEDAR, svc.keepDeposit, ['v1', 'r1'], { depositStatus: 'FORFEITED' }, 'Retenido'],
      [
        'CANCELLED',
        SI_VINO_DESCONTADO,
        svc.settleDepositRequest,
        ['v1', 'r1'],
        { depositSettledAt: '2027-03-15T16:00:00.000Z' },
        'Ya se descontó en la caja',
      ],
      ['NO_SHOW', DEVOLVER, svc.markNoShow, ['v1', 'r1', undefined, 'REFUND'], { refundStatus: 'SUCCEEDED' }, 'Devuelto'],
      ['NO_SHOW', QUEDAR, svc.keepDeposit, ['v1', 'r1'], { depositStatus: 'FORFEITED' }, 'Retenido'],
      // Otra persona acababa de contestar que se los queda: el SERVIDOR contesta 200 sin devolver nada.
      ['NO_SHOW', DEVOLVER, svc.markNoShow, ['v1', 'r1', undefined, 'REFUND'], { depositStatus: 'FORFEITED' }, 'Retenido'],
    ] as const)(
      '%s, «%s»: se guarda una vez, dice cómo quedó y la pregunta se va aunque la relectura tarde',
      async (status, texto, llamada, enviado, extra, aviso) => {
        const suyas: DepositDecision['options'] = status === 'CANCELLED' ? ['REFUND', 'KEEP', 'SETTLED'] : ['REFUND', 'KEEP']
        await abrirFicha(pide(suyas, { status }))
        expect(within(panel()!).getByRole('radiogroup', { name: QUE_HACEMOS })).toBeTruthy()
        expect(marcadas()).toEqual([])
        expect(guardar().disabled).toBe(true)
        expect(screen.queryByText(/¿Qué pasó en la caja\?/)).toBeNull()

        llamada.mockImplementation(queda({ status, ...extra }, llamada !== svc.markNoShow))
        fireEvent.click(opcion(texto)!)
        const aceptar = guardar()
        expect(aceptar.disabled).toBe(false)
        fireEvent.click(aceptar)
        fireEvent.click(aceptar)
        await waitFor(() => expect(avisos()).toEqual([aviso]))
        expect(llamada.mock.calls).toEqual([enviado])
        await waitFor(() => expect(panel()).toBeNull())
        expect(opciones()).toEqual([])
      },
    )

    it('lo reclamó mientras se contestaba «Se le devuelven»: no se promete la devolución', async () => {
      await abrirFicha(pide(['REFUND', 'KEEP'], { status: 'CANCELLED' }))
      svc.refundDepositRequest.mockImplementation(queda({ status: 'CANCELLED', depositStatus: 'DISPUTED' }, true))
      fireEvent.click(opcion(DEVOLVER)!)
      fireEvent.click(guardar())
      await waitFor(() => expect(avisos()).toEqual([RECLAMADO]))
    })

    it('no vino, o sí vino y nadie lo marcó: «Sí vino» enseña lo de la caja ahí mismo y «Regresar» vuelve', async () => {
      await abrirFicha(pide(['REFUND', 'KEEP', ...DE_LA_CAJA], { status: 'NO_SHOW' }))
      expect(opciones()).toHaveLength(2)
      expect(botones()).toEqual([GUARDAR, 'Sí vino'])
      fireEvent.click(opcion(QUEDAR)!)

      tocar('Sí vino')
      expect(within(panel()!).getByText(EN_CAJA)).toBeTruthy()
      expect(opciones()).toEqual([])
      expect(botones()).toEqual([
        `${TODAVIA}Se marca su llegada y su cuenta sale con el depósito descontado`,
        `${FALTABA}Se marca su llegada. No se cobra ni se devuelve nada`,
        `${TODO}Se le regresan $300.00 a su tarjeta`,
        'Regresar',
      ])

      tocar('Regresar')
      expect(opciones()).toHaveLength(2)
      expect(botones()).toEqual([GUARDAR, 'Sí vino'])
    })

    it('contestar «Sí vino» manda lo de la caja', async () => {
      await abrirFicha(pide(['REFUND', 'KEEP', ...DE_LA_CAJA], { status: 'NO_SHOW' }))
      svc.settleDepositRequest.mockImplementation(queda({ status: 'CHECKED_IN', depositSettledAt: '2027-03-15T16:00:00.000Z' }))
      tocar('Sí vino')
      tocar(FALTABA)
      fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: FALTABA }))
      await waitFor(() => expect(svc.settleDepositRequest.mock.calls).toEqual([['v1', 'r1']]))
      await waitFor(() => expect(panel()).toBeNull())
    })

    it('su clase se canceló: no hay respuestas de la caja, y «Sí vino» no sale', async () => {
      await abrirFicha(pide(['REFUND', 'KEEP'], { status: 'NO_SHOW' }))
      expect(botones()).toEqual([GUARDAR])
    })

    it('sin permiso de cancelar: se lo pide a un gerente, y puede decir que sí vino', async () => {
      red.permisos = ['reservations:read', 'reservations:update']
      const cerrar = await abrirFicha(pide(['REFUND', 'KEEP', ...DE_LA_CAJA], { status: 'NO_SHOW' }))
      expect(within(panel()!).getByText(QUE_HACEMOS)).toBeTruthy()
      expect(within(panel()!).getByText(PIDE)).toBeTruthy()
      expect(opciones()).toEqual([])
      expect(botones()).toEqual(['Sí vino'])
      cerrar()

      red.permisos = ['reservations:read']
      await abrirFicha(pide(['REFUND', 'KEEP', ...DE_LA_CAJA], { status: 'NO_SHOW' }))
      expect(within(panel()!).getByText(PIDE)).toBeTruthy()
      expect(botones()).toEqual([])
    })

    // `/no-show` y `/deposit-request/settled` piden modificar; `/refund` y `/keep`, cancelar.
    it('sin permiso de modificar: en «No se presentó» se lo pide a un gerente, para no dejar sólo «El negocio se los queda»', async () => {
      red.permisos = ['reservations:read', 'reservations:cancel']
      await abrirFicha(pide(['REFUND', 'KEEP', ...DE_LA_CAJA], { status: 'NO_SHOW' }))
      expect(within(panel()!).getByText(QUE_HACEMOS)).toBeTruthy()
      expect(within(panel()!).getByText(PIDE)).toBeTruthy()
      expect(opciones()).toEqual([])
      expect(botones()).toEqual([])
    })

    it('sin permiso de modificar: en una cancelada decide, menos lo que se contesta como en la caja', async () => {
      red.permisos = ['reservations:read', 'reservations:cancel']
      await abrirFicha(pide(['REFUND', 'KEEP', 'SETTLED'], { status: 'CANCELLED' }))
      expect(opciones()).toEqual([`${DEVOLVER}A su tarjeta. No se puede deshacer`, `${QUEDAR}No tiene correo: avísale tú`])
      expect(botones()).toEqual([GUARDAR])
      expect(screen.queryByText(PIDE)).toBeNull()
    })

    it('«Sí vino», llegó y su cuenta no se abrió: se puede intentar otra vez, y ya no se ofrece devolverle ni quedárselos', async () => {
      const fue = { startsAt: '2026-03-15T14:00:00.000Z', endsAt: '2026-03-15T15:00:00.000Z' }
      await abrirFicha(pide(['REFUND', 'KEEP', ...DE_LA_CAJA], { status: 'NO_SHOW', ...fue }))
      svc.checkIn.mockImplementation(async () => {
        relecturaDetenida()
        return { ...cita({ status: 'CHECKED_IN', ...fue }), orderError: 'No se abrió' }
      })
      tocar('Sí vino')
      tocar(TODAVIA)
      await waitFor(() => expect(toast).toHaveBeenCalledTimes(1))
      await waitFor(() => expect(within(panel()!).getByText(EN_CAJA)).toBeTruthy())
      expect(opciones()).toEqual([])
      expect(botones().map(b => b!.split('Se ')[0])).toEqual([TODAVIA, `${FALTABA}No se cobra ni se devuelve nada`, TODO])

      // `useCandado` descarta el doble clic durante un rato.
      tocar(TODAVIA)
      await new Promise(listo => setTimeout(listo, RATO_DEL_DOBLE_CLIC_MS))
      expect(svc.checkIn).toHaveBeenCalledTimes(1)
      tocar(TODAVIA)
      await waitFor(() => expect(svc.checkIn).toHaveBeenCalledTimes(2))
    })

    it.each(['CANCELLED', 'NO_SHOW'] as const)(
      '%s: contestó que se le devuelva y sigue pagado: dice que no se guardó, relee y sigue preguntando',
      async status => {
        await abrirFicha(pide(['REFUND', 'KEEP'], { status }))
        const llamada = status === 'NO_SHOW' ? svc.markNoShow : svc.refundDepositRequest
        llamada.mockImplementation(queda({ status }, status === 'CANCELLED'))
        fireEvent.click(opcion(DEVOLVER)!)
        fireEvent.click(guardar())
        await waitFor(() => expect(avisos()).toEqual([NO_SE_GUARDO]))
        await waitFor(() => expect(svc.getReservation).toHaveBeenCalledTimes(2))
        expect(opciones()).toHaveLength(2)
        expect(marcadas()).toEqual([])
      },
    )

    it('alguien contestó antes: dice qué contestó, relee y no deja nada marcado', async () => {
      await abrirFicha(pide(['REFUND', 'KEEP'], { status: 'CANCELLED' }))
      const message = 'Ya se pidió devolver su depósito.'
      svc.keepDeposit.mockRejectedValue({ response: { status: 409, data: { code: 'DEPOSIT_ALREADY_ANSWERED', message } } })
      fireEvent.click(opcion(QUEDAR)!)
      fireEvent.click(guardar())
      await waitFor(() => expect(avisos()).toEqual([message]))
      await waitFor(() => expect(svc.getReservation).toHaveBeenCalledTimes(2))
      expect(marcadas()).toEqual([])
      expect(guardar().disabled).toBe(true)
    })

    it('sin respuesta del SERVIDOR: avisa la duda y no se manda otra vez', async () => {
      await abrirFicha(pide(['REFUND', 'KEEP'], { status: 'CANCELLED' }))
      svc.keepDeposit.mockRejectedValue({ message: 'Network Error' })
      fireEvent.click(opcion(QUEDAR)!)
      fireEvent.click(guardar())
      expect(await screen.findByText(reservationsEs.detail.unknownOutcome)).toBeTruthy()
      expect(toast).not.toHaveBeenCalled()
      expect(svc.keepDeposit).toHaveBeenCalledTimes(1)
    })
  })

  it.each([
    [null, 'El depósito pagado en línea se conserva en la reserva.'],
    ['2027-03-01T16:00:00.000Z', 'El anticipo pagado en línea se conserva en la reserva.'],
  ])('«Deshacer llegada» dice qué se conserva, con su palabra (pedido: %s)', async (depositRequestedAt, texto) => {
    await abrirFicha(cita({ status: 'CHECKED_IN', depositDecision: null, depositRequestedAt }))
    fireEvent.click(boton('Deshacer llegada')!)
    expect((await screen.findByRole('alertdialog')).textContent).toContain(texto)
  })
})

it('en inglés también: con anticipo se lee como antes, y con depósito dice «deposit»', () => {
  const en = textos.getFixedT('en', 'reservations')
  const leer = (depositRequestedAt: string | null) => {
    const palabra = palabraDelDeposito(en, { depositRequestedAt })
    return [
      en('detail.depositQuestion.title', { ...palabra, amount: '$300.00' }),
      en('detail.depositQuestion.notCharged.hint', palabra),
      en('detail.depositQuestion.orderWithoutDeposit', { ...palabra, folio: 'A-15' }),
      en('undoCheckIn.depositKept', palabra),
    ]
  }
  expect(leer('2027-03-01T16:00:00.000Z')).toEqual([
    'Unused advance payment: $300.00 · What happened at the register?',
    'Checks them in and their bill opens with the advance payment taken off',
    'Their bill A-15 was opened without taking off the advance payment.',
    'The deposit paid online stays on the reservation.',
  ])
  expect(leer(null)).toEqual([
    'Unused deposit: $300.00 · What happened at the register?',
    'Checks them in and their bill opens with the deposit taken off',
    'Their bill A-15 was opened without taking off the deposit.',
    'The deposit paid online stays on the reservation.',
  ])
})

describe.each([
  ['depósito', null, 'Devolver depósito'],
  ['anticipo', '2027-03-01T16:00:00.000Z', 'Devolver anticipo'],
])('Devolver un %s aparte de cualquier pregunta', (_palabra, depositRequestedAt, DEVOLVERLO) => {
  const suya = (extra: Partial<Reservation> = {}) => cita({ depositRequestedAt, ...extra })
  const DE_LA_CAJA: DepositDecision['options'] = ['CHARGED_REMAINDER', 'CHARGED_ALL']
  const SIN_LEER = 'No pudimos leer la reservación.'
  const abrirla = async () => {
    fireEvent.click(boton(DEVOLVERLO)!)
    return within(await screen.findByRole('alertdialog'))
  }
  const abrirVentana = async () => {
    const ventana = await abrirla()
    await waitFor(() => expect(ventana.getByRole<HTMLButtonElement>('button', { name: DEVOLVERLO }).disabled).toBe(false))
    return ventana
  }

  it.each<[string, Partial<Reservation>, 'sí' | 'sí, y se cancela su cuenta' | 'no']>([
    ['confirmada para otro día', {}, 'sí'],
    ['llegó y su cuenta ya lo trae descontado', { status: 'CHECKED_IN', depositDecision: null }, 'sí, y se cancela su cuenta'],
    ['completada con él descontado', { status: 'COMPLETED', depositDecision: null }, 'sí, y se cancela su cuenta'],
    ['pagó todo y no vino', { status: 'NO_SHOW', depositDecision: null }, 'sí'],
    ['el negocio se lo quedó al cancelar', { status: 'CANCELLED', depositStatus: 'FORFEITED', depositDecision: null }, 'sí'],
    ['el negocio se lo quedó porque no vino', { status: 'NO_SHOW', depositStatus: 'FORFEITED', depositDecision: null }, 'sí'],
    ['su día, con «¿Qué pasó en la caja?» abierta', decision({ options: [...DE_LA_CAJA, 'NO_SHOW'] }), 'sí'],
    // `depositQuestion` no viene en una mesa sin servicio: no es señal de que su cuenta lo descuente.
    ['llegó a una mesa sin servicio', { status: 'CHECKED_IN', depositQuestion: null, ...decision({ options: DE_LA_CAJA }) }, 'sí'],
    [
      'la pregunta ya trae «Se le devuelven»',
      { status: 'NO_SHOW', depositRefundable: false, ...decision({ options: ['REFUND', 'KEEP'] }) },
      'no',
    ],
    ['en devolución', { refundStatus: 'PENDING', depositRefundable: false, depositDecision: null }, 'no'],
    ['ya se descontó', { depositSettledAt: '2027-03-15T16:00:00.000Z', depositRefundable: false, depositDecision: null }, 'no'],
    ['por pagar', { depositStatus: 'PENDING', depositPaidAt: null, depositRefundable: false, depositDecision: null }, 'no'],
    ['en disputa', { depositStatus: 'DISPUTED', depositRefundable: false, depositDecision: null }, 'no'],
  ])('%s', async (_caso, extra, sale) => {
    await abrirFicha(suya(extra))
    if (sale === 'no') return expect(boton(DEVOLVERLO)).toBeNull()
    const ventana = await abrirVentana()
    const cuenta = sale === 'sí' ? '' : ' Su cuenta se cancela.'
    expect(ventana.getByText(`Se le regresan $300.00 a su tarjeta. No se puede deshacer.${cuenta}`)).toBeTruthy()
  })

  it('se relee al abrirla: si otro aparato ya marcó la llegada, dice que su cuenta se cancela antes de que se pueda aceptar', async () => {
    await abrirFicha(suya())
    let contestar: (r: unknown) => void = () => {}
    svc.getReservation.mockReturnValueOnce(new Promise(listo => (contestar = listo)))
    const ventana = await abrirla()
    const cargando = ventana.getByRole<HTMLButtonElement>('button', { name: 'Cargando...' })
    expect(cargando.disabled).toBe(true)
    fireEvent.click(cargando)
    expect(ventana.queryByText(/Su cuenta se cancela/)).toBeNull()

    contestar(suya({ status: 'CHECKED_IN', depositDecision: null }))
    expect(await ventana.findByText(/No se puede deshacer\. Su cuenta se cancela\.$/)).toBeTruthy()
    expect(ventana.getByRole<HTMLButtonElement>('button', { name: DEVOLVERLO }).disabled).toBe(false)
    expect(svc.refundDepositRequest).not.toHaveBeenCalled()
    expect(svc.getReservation).toHaveBeenCalledTimes(2)
  })

  it('si no se pudo releer, lo dice, no se devuelve nada y «Reintentar» la vuelve a leer', async () => {
    await abrirFicha(suya())
    svc.getReservation.mockRejectedValueOnce(new Error('Network Error'))
    const ventana = await abrirla()
    expect(await ventana.findByText(SIN_LEER)).toBeTruthy()
    const aceptar = ventana.getByRole<HTMLButtonElement>('button', { name: DEVOLVERLO })
    expect(aceptar.disabled).toBe(true)
    fireEvent.click(aceptar)
    expect(svc.refundDepositRequest).not.toHaveBeenCalled()

    fireEvent.click(ventana.getByRole('button', { name: 'Reintentar' }))
    await waitFor(() => expect(ventana.getByRole<HTMLButtonElement>('button', { name: DEVOLVERLO }).disabled).toBe(false))
    expect(ventana.queryByText(SIN_LEER)).toBeNull()
  })

  it('sin permiso de cancelar no sale', async () => {
    red.permisos = ['reservations:read', 'reservations:update']
    await abrirFicha(suya())
    expect(boton(DEVOLVERLO)).toBeNull()
  })

  it('con un SERVIDOR que no lo dice, sólo lo que pidió el personal, como antes', async () => {
    await abrirFicha(suya({ depositDecision: undefined, depositRefundable: undefined }))
    expect(!!boton(DEVOLVERLO)).toBe(!!depositRequestedAt)
    if (!depositRequestedAt) return
    await abrirVentana()
    expect(svc.getReservation).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['PENDING', 'Devolución en proceso'],
    ['SUCCEEDED', 'Devuelto'],
    ['FAILED', reservationsEs.detail.prepayment.refundRejected],
  ] as const)('sale una sola vez y dice cómo va (%s), y el botón se va aunque la relectura tarde', async (refundStatus, aviso) => {
    await abrirFicha(suya())
    let contestar: () => void = () => {}
    svc.refundDepositRequest.mockReturnValue(
      new Promise(listo => {
        contestar = () => {
          relecturaDetenida()
          listo({ reservation: suya({ refundStatus, depositRefundable: false, depositDecision: null }) })
        }
      }),
    )
    const ventana = await abrirVentana()
    const aceptar = ventana.getByRole('button', { name: DEVOLVERLO })
    fireEvent.click(aceptar)
    fireEvent.click(aceptar)
    expect(((await ventana.findByRole('button', { name: 'Devolviendo…' })) as HTMLButtonElement).disabled).toBe(true)
    contestar()
    await waitFor(() => expect(avisos()).toEqual([aviso]))
    expect(svc.refundDepositRequest.mock.calls).toEqual([['v1', 'r1']])
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(boton(DEVOLVERLO)).toBeNull()
  })
})

describe('El «Estado» de la tarjeta «Depósito»', () => {
  it('ya se descontó en la caja: lo dice, para que nadie lo devuelva otro día', async () => {
    await abrirFicha(cita({ depositSettledAt: '2027-03-15T16:00:00.000Z', depositRefundable: false, depositDecision: null }))
    expect(screen.getByText('Ya se descontó en la caja')).toBeTruthy()
    expect(screen.queryByText('Pagado')).toBeNull()
  })

  it.each([
    ['en la caja le cobraron todo: lo que importa es su devolución', { refundStatus: 'PENDING' }, 'En proceso: se termina sola'],
    ['el cliente lo reclamó a su banco', { depositStatus: 'DISPUTED' }, 'Reclamado al banco'],
  ] as const)('%s', async (_caso, extra, seLee) => {
    await abrirFicha(cita({ depositSettledAt: '2027-03-15T16:00:00.000Z', depositRefundable: false, depositDecision: null, ...extra }))
    expect(screen.getByText(seLee)).toBeTruthy()
    expect(screen.queryByText('Ya se descontó en la caja')).toBeNull()
  })

  it.each([
    ['reclamado, por venir', { depositStatus: 'DISPUTED' }, `${RECLAMADO} Cóbrale completo cuando llegue.`],
    ['reclamado, ya vino', { depositStatus: 'DISPUTED', status: 'COMPLETED' }, RECLAMADO],
    ['su banco se lo regresó', { depositStatus: 'REFUNDED', status: 'CANCELLED' }, 'El banco le regresó este pago al cliente.'],
  ] as const)('%s: dice qué pasó con ese pago', async (_caso, extra, seLee) => {
    await abrirFicha(cita({ depositRefundable: false, depositDecision: null, ...extra }))
    expect(screen.getByText(seLee)).toBeTruthy()
  })

  it('lo devolvió el negocio: no habla del banco', async () => {
    await abrirFicha(cita({ depositStatus: 'REFUNDED', refundStatus: 'SUCCEEDED', depositRefundable: false, depositDecision: null }))
    expect(screen.queryByText(/banco/)).toBeNull()
  })
})

/** El servicio de verdad: la ruta, el cuerpo y la llave que salen a la red. */
describe('lo que sale a la red', () => {
  const adaptador = api.defaults.adapter
  afterEach(() => {
    api.defaults.adapter = adaptador
  })
  const enviado = async (
    tocar: (s: (typeof import('@/services/reservation.service'))['reservationService']) => Promise<unknown>,
  ): Promise<{ ruta: string; cuerpo: string; llave: unknown; plazo: unknown }> => {
    const { reservationService } = await vi.importActual<typeof import('@/services/reservation.service')>('@/services/reservation.service')
    const salidas: InternalAxiosRequestConfig[] = []
    api.defaults.adapter = async config => {
      salidas.push(config)
      return { data: {}, status: 200, statusText: 'OK', headers: {}, config }
    }
    await tocar(reservationService)
    expect(salidas).toHaveLength(1)
    const [{ method, url, data, headers, timeout }] = salidas
    const ruta = `${method?.toUpperCase()} ${url?.split('/venues/v1')[1]}`
    return { ruta, cuerpo: data ?? '', llave: headers.get('Idempotency-Key') ?? null, plazo: timeout }
  }

  it.each([
    [
      'cancelar diciendo qué se hace',
      s => s.cancelReservation('v1', 'r1', undefined, 'KEEP', HORA),
      'DELETE /reservations/r1',
      { deposit: 'KEEP', expectedStartsAt: HORA },
    ],
    [
      'cancelar con su motivo',
      s => s.cancelReservation('v1', 'r1', 'Se equivocó', 'REFUND'),
      'DELETE /reservations/r1',
      { reason: 'Se equivocó', deposit: 'REFUND' },
    ],
    ['el negocio se los queda', s => s.keepDeposit('v1', 'r1'), 'POST /reservations/r1/deposit-request/keep', null],
    [
      'devolver a quien no vino',
      s => s.markNoShow('v1', 'r1', undefined, 'REFUND'),
      'POST /reservations/r1/no-show',
      { deposit: 'REFUND' },
    ],
    [
      '«No vino» diciendo qué se hace',
      s => s.markNoShow('v1', 'r1', true, 'KEEP', HORA),
      'POST /reservations/r1/no-show',
      { answersDepositQuestion: true, deposit: 'KEEP', expectedStartsAt: HORA },
    ],
  ] as [string, Parameters<typeof enviado>[0], string, unknown][])('%s: con su llave y su plazo', async (_caso, tocar, ruta, cuerpo) => {
    const salio = await enviado(tocar)
    expect(salio).toMatchObject({ ruta, plazo: 15_000 })
    expect(JSON.parse(salio.cuerpo || 'null')).toEqual(cuerpo)
    expect(salio.llave).toBeTruthy()
    expect((await enviado(tocar)).llave).not.toBe(salio.llave)
  })

  it('cancelar sin decir nada del dinero manda lo mismo que hoy', async () => {
    const sinNada = await enviado(s => s.cancelReservation('v1', 'r1'))
    expect(sinNada).toMatchObject({ ruta: 'DELETE /reservations/r1', cuerpo: '', llave: null, plazo: 15_000 })
    const conMotivo = await enviado(s => s.cancelReservation('v1', 'r1', 'Se equivocó'))
    expect(conMotivo).toMatchObject({ cuerpo: '{"reason":"Se equivocó"}', llave: null })
  })
})
