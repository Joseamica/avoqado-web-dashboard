/**
 * hz:0e9fdf20:D4 — qué se hace con lo que el cliente ya pagó en línea, visto desde la ficha de la cita, con los textos reales de
 * `src/locales`. Con un SERVIDOR que no manda `depositDecision`, la prueba son los archivos de D1, que no se editan.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { InternalAxiosRequestConfig } from 'axios'
import i18next from 'i18next'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import api from '@/api'
import { BreadcrumbProvider } from '@/context/BreadcrumbContext'
import commonEs from '@/locales/es/common.json'
import reservationsEs from '@/locales/es/reservations.json'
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
  resources: { es: { common: commonEs, reservations: reservationsEs } },
})
for (const ns of ['common', 'reservations']) red.t[ns] = textos.getFixedT('es', ns)

import ReservationDetail from '../../ReservationDetail'

const QUE_HACEMOS = '¿Qué hacemos con sus $300.00?'
const DEVOLVER = 'Se le devuelven'
const QUEDAR = 'El negocio se los queda'
const SI_VINO_DESCONTADO = 'Sí vino: ya se los descontamos'
const CONFIRMAR = 'Confirmar Cancelación'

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
  startsAt: '2027-03-15T14:00:00.000Z',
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
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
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
const opcion = (texto: string) => screen.queryByRole('radio', { name: new RegExp(`^${texto}`) })
const opciones = () => screen.queryAllByRole('radio').map(r => (r.closest('label') ?? r).textContent)
const marcadas = () => screen.queryAllByRole('radio', { checked: true })
/** Ya no vuelve a contestar: lo que se ve sale de lo que dejó la acción, no de releer. */
const relecturaDetenida = () => svc.getReservation.mockReturnValue(new Promise(() => {}))

beforeEach(() => {
  vi.resetAllMocks()
  red.permisos = ['reservations:read', 'reservations:update', 'reservations:cancel']
  svc.getReservation.mockImplementation(async () => red.reserva)
})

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
    await waitFor(() => expect(svc.cancelReservation.mock.calls).toEqual([['v1', 'r1', undefined, 'REFUND']]))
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
    expect(svc.cancelReservation.mock.calls).toEqual([['v1', 'r1', undefined, 'KEEP']])
    expect(screen.getAllByRole('radio').every(r => (r as HTMLButtonElement).disabled)).toBe(true)
  })

  it('ya había empezado: también se puede decir que sí vino, y el motivo viaja junto', async () => {
    await abrirFicha(cita(pregunta(['REFUND', 'KEEP', 'SETTLED'])))
    svc.cancelReservation.mockImplementation(cancelada({ depositSettledAt: '2027-03-15T16:00:00.000Z' }))
    const ventana = await abrirCancelar()
    expect(opciones()[2]).toBe(`${SI_VINO_DESCONTADO}No se devuelve nada ni se le escribe. No se puede cambiar`)
    fireEvent.click(opcion(SI_VINO_DESCONTADO)!)
    fireEvent.change(ventana.getByRole('textbox'), { target: { value: 'Se equivocó de día' } })
    fireEvent.click(confirmar())
    await waitFor(() => expect(svc.cancelReservation.mock.calls).toEqual([['v1', 'r1', 'Se equivocó de día', 'SETTLED']]))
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
    expect(ventana.queryByText(/devuelven/)).toBeNull()
    expect(opciones()).toEqual([])
    expect(svc.getReservation).toHaveBeenCalledTimes(1)
    fireEvent.click(confirmar())
    await waitFor(() => expect(svc.cancelReservation.mock.calls).toEqual([['v1', 'r1', undefined]]))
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
      s => s.cancelReservation('v1', 'r1', undefined, 'KEEP'),
      'DELETE /reservations/r1',
      { deposit: 'KEEP' },
    ],
    [
      'cancelar con su motivo',
      s => s.cancelReservation('v1', 'r1', 'Se equivocó', 'REFUND'),
      'DELETE /reservations/r1',
      { reason: 'Se equivocó', deposit: 'REFUND' },
    ],
  ] as [string, Parameters<typeof enviado>[0], string, unknown][])('%s: con su llave y su plazo', async (_caso, tocar, ruta, cuerpo) => {
    const salio = await enviado(tocar)
    expect(salio).toMatchObject({ ruta, plazo: 15_000 })
    expect(JSON.parse(salio.cuerpo)).toEqual(cuerpo)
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
