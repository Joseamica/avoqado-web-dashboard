/**
 * hz:0e9fdf20:D1 — «¿Qué pasó en la caja?», vista desde la ficha de la cita (así se prueba también qué mandan sus botones sueltos).
 * Textos reales de `src/locales`; sólo se fingen el servicio, los permisos y los avisos.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { AxiosError, type InternalAxiosRequestConfig } from 'axios'
import i18next from 'i18next'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import api from '@/api'
import { BreadcrumbProvider } from '@/context/BreadcrumbContext'
import commonEs from '@/locales/es/common.json'
import reservationsEs from '@/locales/es/reservations.json'
import type { Reservation } from '@/types/reservation'

const red = vi.hoisted(() => ({
  t: {} as Record<string, unknown>,
  permisos: [] as string[],
  reserva: {} as Record<string, unknown>,
}))
const toast = vi.hoisted(() => vi.fn())
const svc = vi.hoisted(() => ({
  getReservation: vi.fn(),
  confirmReservation: vi.fn(),
  complete: vi.fn(),
  cancelReservation: vi.fn(),
  undoCheckIn: vi.fn(),
  previewUndoNoShow: vi.fn(),
  undoNoShow: vi.fn(),
  reschedule: vi.fn(),
  checkIn: vi.fn(),
  markNoShow: vi.fn(),
  settleDepositRequest: vi.fn(),
  refundDepositRequest: vi.fn(),
}))

vi.mock('../../pedirAnticipo', () => ({ SE_PUEDE_PEDIR_ANTICIPO: true }))
vi.mock('@/services/reservation.service', () => ({ default: svc, reservationService: svc }))
vi.mock('@/services/classSession.service', () => ({ default: {} }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: (p: string) => red.permisos.includes(p) }) }))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/mi-negocio', venue: { type: 'SALON' } }),
}))
// La hora, con el `formatTime` de verdad: en español ya termina en punto («4:00 p.m.»).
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

const PREGUNTA = 'Anticipo sin usar: $300.00 · ¿Qué pasó en la caja?'
const FALTABA = 'Le cobramos sólo lo que faltaba'
const TODAVIA = 'Todavía no le cobramos'
const TODO = 'Le cobramos todo'
const NO_VINO = 'No vino'
const TODAS = [TODAVIA, FALTABA, TODO, NO_VINO]

const CORRECCION = {
  id: 'nc1',
  pending: [],
  resolvedAt: null,
  createdAt: '2027-03-15T16:00:00.000Z',
  source: 'WEB',
  actorName: null,
} as unknown as Reservation['noShowCorrection']
const pregunta = (orderWithoutDeposit: { id: string; orderNumber: string } | null = null) => ({
  depositQuestion: { amount: '300', since: '2027-03-15T06:00:00.000Z', orderWithoutDeposit },
})
const cita = (extra: Partial<Reservation> = {}): Partial<Reservation> => ({
  id: 'r1',
  venueId: 'v1',
  confirmationCode: 'RES-1',
  status: 'CONFIRMED',
  channel: 'DASHBOARD',
  // Ya empezó: horas antes, «Todavía no le cobramos» pide confirmar.
  startsAt: '2026-03-15T14:00:00.000Z',
  endsAt: '2026-03-15T15:00:00.000Z',
  duration: 60,
  guestName: 'Cliente',
  guestPhone: '5550000000',
  customer: null,
  partySize: 1,
  depositRequestedAt: '2027-03-01T16:00:00.000Z',
  depositPaidAt: '2027-03-03T12:00:00.000Z',
  depositAmount: 300,
  depositStatus: 'PAID',
  refundStatus: null,
  tags: [],
  statusLog: [],
  ...pregunta(),
  ...extra,
})

const cache = () => new QueryClient({ defaultOptions: { queries: { retry: false } } })
const abrirFicha = async (reserva: Partial<Reservation>, client = cache()) => {
  red.reserva = reserva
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
const panel = () => screen.queryByRole('region', { name: PREGUNTA })
/** El nombre del botón trae también su renglón: se busca por la respuesta, que va primero. */
const respuesta = (texto: string) => {
  const aqui = panel()
  return aqui && (within(aqui).queryByRole('button', { name: new RegExp(`^${texto}`) }) as HTMLButtonElement | null)
}
const contestar = (texto: string) => fireEvent.click(respuesta(texto)!)
const visibles = () => TODAS.filter(respuesta)
const ventana = async () => within(await screen.findByRole('alertdialog'))
const confirmar = async (boton: string) => fireEvent.click((await ventana()).getByRole('button', { name: boton }))
const avisos = () => toast.mock.calls.map(([aviso]) => aviso.title)
/** El SERVIDOR ya lo guardó: contesta la reserva y la relectura la trae sin la pregunta. */
const queda =
  (extra: Partial<Reservation>, conSobre = false) =>
  async () => {
    red.reserva = cita({ depositQuestion: null, ...extra })
    return conSobre ? { reservation: red.reserva } : red.reserva
  }

beforeEach(() => {
  vi.resetAllMocks()
  red.permisos = ['reservations:read', 'reservations:update', 'reservations:cancel']
  svc.getReservation.mockImplementation(async () => red.reserva)
})

describe('¿Qué pasó en la caja? — qué se enseña', () => {
  it('sin pregunta (o con un SERVIDOR anterior, que no la manda) no pinta nada', async () => {
    const { depositQuestion: _sinPregunta, ...anterior } = cita()
    await abrirFicha(anterior)
    expect(screen.queryByText(/¿Qué pasó en la caja\?/)).toBeNull()
    expect(screen.queryByRole('button', { name: new RegExp(TODAVIA) })).toBeNull()
  })

  it('las cuatro respuestas, cada una con lo que va a pasar', async () => {
    await abrirFicha(cita())
    expect(within(panel()!).getByText(PREGUNTA)).toBeTruthy()
    expect(TODAS.map(texto => respuesta(texto)?.textContent)).toEqual([
      'Todavía no le cobramosSe marca su llegada y su cuenta sale con el anticipo descontado',
      'Le cobramos sólo lo que faltabaSe marca su llegada. No se cobra ni se devuelve nada',
      'Le cobramos todoSe le regresan $300.00 a su tarjeta',
      'No vinoSe marca «No se presentó»',
    ])
    expect(document.querySelectorAll('[data-tour^="reservation-prepayment-answer-"]')).toHaveLength(4)
  })

  it.each([
    ['CONFIRMED', TODAS],
    ['NO_SHOW', TODAS],
    ['CHECKED_IN', [TODAVIA, FALTABA, TODO]],
    ['COMPLETED', [FALTABA, TODO]],
  ] as const)('cita %s: %j', async (status, esperadas) => {
    await abrirFicha(cita({ status }))
    expect(visibles()).toEqual(esperadas)
  })

  it.each([
    ['CONFIRMED', 'Se marca su llegada. No se cobra ni se devuelve nada'],
    ['NO_SHOW', 'Se marca su llegada. No se cobra ni se devuelve nada'],
    ['CHECKED_IN', 'No se cobra ni se devuelve nada'],
    ['COMPLETED', 'No se cobra ni se devuelve nada'],
  ] as const)('cita %s: «Le cobramos sólo lo que faltaba» sólo promete la llegada si falta marcarla', async (status, renglon) => {
    await abrirFicha(cita({ status }))
    expect(respuesta(FALTABA)!.textContent).toBe(FALTABA + renglon)
    expect(respuesta(TODO)!.textContent).toBe(`${TODO}Se le regresan $300.00 a su tarjeta`)
  })

  it('su cuenta ya se abrió sin el anticipo: lo dice y no ofrece volver a abrirla', async () => {
    await abrirFicha(cita({ status: 'CHECKED_IN', ...pregunta({ id: 'o1', orderNumber: 'A-15' }) }))
    expect(visibles()).toEqual([FALTABA, TODO])
    expect(
      within(panel()!).getByText(
        'Su cuenta A-15 se abrió sin descontar el anticipo. Si todavía no le cobras, toca «Deshacer llegada» y vuelve a marcarla',
      ),
    ).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Deshacer llegada' })).toBeTruthy()
  })

  // Sin esto, «Todavía no le cobramos» se iba sin decir por qué.
  it.each([
    ['por llegar', { status: 'CONFIRMED' }, [FALTABA, TODO, NO_VINO]],
    ['«No se presentó»', { status: 'NO_SHOW' }, [FALTABA, TODO, NO_VINO]],
    ['Completada', { status: 'COMPLETED' }, [FALTABA, TODO]],
    ['llegó corrigiendo un «No se presentó»', { status: 'CHECKED_IN', noShowCorrection: CORRECCION }, [FALTABA, TODO]],
    ['llegó con un pase', { status: 'CHECKED_IN', checkInMethod: 'PASS' }, [FALTABA, TODO]],
  ] as [string, Partial<Reservation>, string[]][])(
    '%s con esa cuenta: lo dice, sin mandar a un botón que no está',
    async (_caso, extra, esperadas) => {
      await abrirFicha(cita({ ...extra, ...pregunta({ id: 'o1', orderNumber: 'A-15' }) }))
      expect(visibles()).toEqual(esperadas)
      expect(within(panel()!).getByText('Su cuenta A-15 se abrió sin descontar el anticipo.')).toBeTruthy()
      expect(screen.queryByText(/Deshacer llegada/)).toBeNull()
    },
  )

  // Sin decirlo, tocaba la más parecida, «sólo lo que faltaba», y el cliente había pagado de más.
  it('sin permiso de cancelar reservas no sale «Le cobramos todo», y dice a quién pedírselo', async () => {
    const PIDE = 'Si ya le cobraron todo, pide a un gerente que conteste.'
    const cerrar = await abrirFicha(cita())
    expect(screen.queryByText(PIDE)).toBeNull()
    cerrar()

    red.permisos = ['reservations:read', 'reservations:update']
    await abrirFicha(cita())
    expect(visibles()).toEqual([TODAVIA, FALTABA, NO_VINO])
    expect(within(panel()!).getByText(PIDE)).toBeTruthy()
  })

  it('sin permiso de modificar reservas: la pregunta se ve, sin botones', async () => {
    red.permisos = ['reservations:read', 'reservations:cancel']
    await abrirFicha(cita())
    expect(within(panel()!).getByText('Pide a un gerente que conteste')).toBeTruthy()
    expect(screen.queryByText(/Si ya le cobraron todo/)).toBeNull()
    expect(within(panel()!).queryAllByRole('button')).toHaveLength(0)
  })
})

describe('¿Qué pasó en la caja? — contestar', () => {
  it('«Todavía no le cobramos» marca la llegada contestando la pregunta, avisa y relee', async () => {
    await abrirFicha(cita())
    svc.checkIn.mockImplementation(queda({ status: 'CHECKED_IN' }))
    contestar(TODAVIA)
    await waitFor(() => expect(avisos()).toEqual(['Llegada registrada']))
    expect(svc.checkIn.mock.calls).toEqual([['v1', 'r1', true]])
    await waitFor(() => expect(svc.getReservation).toHaveBeenCalledTimes(2))
    expect(panel()).toBeNull()
  })

  it('«Le cobramos sólo lo que faltaba» se guarda sin preguntar otra vez', async () => {
    await abrirFicha(cita())
    svc.settleDepositRequest.mockImplementation(queda({ status: 'CHECKED_IN', depositSettledAt: '2027-03-15T16:00:00.000Z' }, true))
    contestar(FALTABA)
    await waitFor(() => expect(avisos()).toEqual(['Ya se descontó en la caja']))
    expect(svc.settleDepositRequest.mock.calls).toEqual([['v1', 'r1']])
    await waitFor(() => expect(svc.getReservation).toHaveBeenCalledTimes(2))
    expect(panel()).toBeNull()
  })

  it('«Le cobramos todo» confirma antes, y devuelve contestando la pregunta', async () => {
    await abrirFicha(cita())
    svc.refundDepositRequest.mockImplementation(queda({ status: 'CHECKED_IN', refundStatus: 'PENDING' }, true))
    contestar(TODO)
    expect((await ventana()).getByText('Sólo si ya pagó completo. Se le regresan $300.00 a su tarjeta.')).toBeTruthy()
    expect(svc.refundDepositRequest).not.toHaveBeenCalled()
    await confirmar(TODO)
    await waitFor(() => expect(avisos()).toEqual(['Devolución en proceso']))
    expect(svc.refundDepositRequest.mock.calls).toEqual([['v1', 'r1', true]])
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(panel()).toBeNull()
  })

  it('«No vino» confirma antes, y marca «No se presentó» contestando la pregunta', async () => {
    await abrirFicha(cita())
    svc.markNoShow.mockImplementation(queda({ status: 'NO_SHOW', depositStatus: 'FORFEITED' }))
    contestar(NO_VINO)
    expect((await ventana()).getByText('¿Confirmas que el cliente no se presentó?')).toBeTruthy()
    expect(svc.markNoShow).not.toHaveBeenCalled()
    await confirmar(NO_VINO)
    await waitFor(() => expect(avisos()).toEqual(['Marcada como «No se presentó»']))
    expect(svc.markNoShow.mock.calls).toEqual([['v1', 'r1', true]])
    expect(panel()).toBeNull()
  })

  it('cancelar la confirmación no manda nada', async () => {
    await abrirFicha(cita())
    contestar(TODO)
    await confirmar('Cancelar')
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(svc.refundDepositRequest).not.toHaveBeenCalled()
  })

  it.each([
    ['CONFIRMED', 'Marcar llegada', svc.checkIn],
    ['CONFIRMED', 'No se presentó', svc.markNoShow],
  ] as const)('cita %s: el botón suelto «%s» NO contesta la pregunta', async (status, boton, llamada) => {
    llamada.mockReturnValue(new Promise(() => {}))
    await abrirFicha(cita({ status }))
    fireEvent.click(screen.getByRole('button', { name: boton }))
    if (boton === 'No se presentó') await confirmar(boton)
    await waitFor(() => expect(llamada.mock.calls).toEqual([['v1', 'r1']]))
  })

  it.each([
    [FALTABA, svc.settleDepositRequest, 'Se marca su llegada. No se cobra ni se devuelve nada.'],
    [TODO, svc.refundDepositRequest, 'Sólo si ya pagó completo. Se le regresan $300.00 a su tarjeta.'],
  ] as const)('desde «No se presentó», «%s» confirma: esa llegada ya no se puede deshacer', async (texto, llamada, queHace) => {
    await abrirFicha(cita({ status: 'NO_SHOW' }))
    contestar(texto)
    expect((await ventana()).getByText(`${queHace} Su llegada ya no se podrá deshacer.`)).toBeTruthy()
    expect(llamada).not.toHaveBeenCalled()
    llamada.mockReturnValue(new Promise(() => {}))
    await confirmar(texto)
    await waitFor(() => expect(llamada).toHaveBeenCalledTimes(1))
  })

  it.each([
    [FALTABA, svc.settleDepositRequest, 'No se cobra ni se devuelve nada.'],
    [TODO, svc.refundDepositRequest, 'Sólo si ya pagó completo. Se le regresan $300.00 a su tarjeta.'],
  ] as const)('en una cita Completada, «%s» confirma: esa respuesta ya no se puede cambiar', async (texto, llamada, queHace) => {
    await abrirFicha(cita({ status: 'COMPLETED' }))
    contestar(texto)
    expect((await ventana()).getByText(`${queHace} Esta respuesta ya no se podrá cambiar.`)).toBeTruthy()
    expect(llamada).not.toHaveBeenCalled()
    llamada.mockReturnValue(new Promise(() => {}))
    await confirmar(texto)
    await waitFor(() => expect(llamada).toHaveBeenCalledTimes(1))
  })
})

// A las 10, «Todavía no le cobramos» es cierto para una cita de las 4: un toque le marcaba la llegada y le abría la cuenta.
describe('¿Qué pasó en la caja? — «Todavía no le cobramos» horas antes de su cita', () => {
  const A_LAS_4 = '2027-03-15T22:00:00.000Z'
  const faltan = (minutos: number) => vi.setSystemTime(Date.parse(A_LAS_4) - minutos * 60_000)
  const abrir = async (extra: Partial<Reservation> = {}, client = cache()) => {
    await abrirFicha(cita({ startsAt: A_LAS_4, endsAt: '2027-03-15T23:00:00.000Z', ...extra }), client)
    svc.checkIn.mockImplementation(queda({ status: 'CHECKED_IN' }))
  }
  const AVISO = 'Se marca su llegada ahora y se abre su cuenta. Su cita es a las 4:00 p.m.'
  afterEach(() => void vi.useRealTimers())

  it('a más de 60 minutos confirma con la hora de su cita', async () => {
    faltan(61)
    await abrir()
    contestar(TODAVIA)
    expect((await ventana()).getByText(AVISO)).toBeTruthy()
    expect(svc.checkIn).not.toHaveBeenCalled()
    await confirmar(TODAVIA)
    await waitFor(() => expect(avisos()).toEqual(['Llegada registrada']))
    expect(svc.checkIn.mock.calls).toEqual([['v1', 'r1', true]])
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  })

  it.each([
    ['a 60 minutos', 60, {}],
    ['si ya llegó y sólo falta abrir su cuenta', 240, { status: 'CHECKED_IN' }],
  ] as [string, number, Partial<Reservation>][])('%s, un solo toque', async (_caso, minutos, extra) => {
    faltan(minutos)
    await abrir(extra)
    contestar(TODAVIA)
    await waitFor(() => expect(svc.checkIn).toHaveBeenCalledTimes(1))
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  // Con lo decidido al pintar, el primer toque pedía una ventana que ya no se montaba: no pasaba nada.
  it('abierta a 61 minutos y tocada 2 después: contesta al primer toque', async () => {
    faltan(61)
    await abrir()
    faltan(59)
    contestar(TODAVIA)
    await waitFor(() => expect(svc.checkIn).toHaveBeenCalledTimes(1))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    await waitFor(() => expect(avisos()).toEqual(['Llegada registrada']))
  })

  it('con la ventana abierta pasa el tiempo y la ficha se repinta: sigue ahí, y al aceptar manda una sola vez', async () => {
    const client = cache()
    faltan(61)
    await abrir({}, client)
    contestar(TODAVIA)
    await ventana()
    faltan(59)
    red.reserva = { ...red.reserva, internalNotes: 'Llega con su mamá' }
    void client.invalidateQueries()
    await screen.findByText('Llega con su mamá')
    expect((await ventana()).getByText(AVISO)).toBeTruthy()

    const aceptar = (await ventana()).getByRole('button', { name: TODAVIA })
    fireEvent.click(aceptar)
    fireEvent.click(aceptar)
    await waitFor(() => expect(avisos()).toEqual(['Llegada registrada']))
    expect(svc.checkIn).toHaveBeenCalledTimes(1)
  })
})

describe('¿Qué pasó en la caja? — cuando algo no sale', () => {
  // La cita empezó con la ficha abierta: el SERVIDOR pedía contestar algo que no estaba en pantalla.
  it.each([
    ['Cancelar', 'Confirmar Cancelación', svc.cancelReservation],
    ['No se presentó', 'No se presentó', svc.markNoShow],
  ] as const)(
    '«%s» y falta contestar: enseña el texto del SERVIDOR, cierra la ventana y aparece la pregunta',
    async (boton, seguro, llamada) => {
      const message = 'Cliente trae $300.00 de anticipo y su cita ya empezó. Primero di qué pasó en la caja'
      await abrirFicha(cita({ depositQuestion: null }))
      llamada.mockImplementation(async () => {
        red.reserva = cita()
        throw { response: { status: 409, data: { code: 'DEPOSIT_NEEDS_ANSWER', message } } }
      })
      fireEvent.click(screen.getByRole('button', { name: boton }))
      await confirmar(seguro)
      await waitFor(() => expect(toast.mock.calls).toEqual([[expect.objectContaining({ description: message, variant: 'destructive' })]]))
      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
      await waitFor(() => expect(visibles()).toEqual(TODAS))
    },
  )

  it('otra persona ya contestó: enseña lo que contestó y vuelve a leer', async () => {
    const message = 'Ya contestaron que no vino.'
    await abrirFicha(cita())
    svc.checkIn.mockImplementation(async () => {
      red.reserva = cita({ status: 'NO_SHOW', depositStatus: 'FORFEITED', depositQuestion: null })
      throw { response: { status: 409, data: { code: 'DEPOSIT_ALREADY_ANSWERED', message } } }
    })
    contestar(TODAVIA)
    await waitFor(() => expect(avisos()).toEqual([message]))
    await waitFor(() => expect(panel()).toBeNull())
    expect(svc.getReservation).toHaveBeenCalledTimes(2)
  })

  it('llegó, pero su cuenta no se abrió: lo dice en llano y deja volver a tocarla', async () => {
    await abrirFicha(cita())
    svc.checkIn.mockImplementation(async () => {
      red.reserva = cita({ status: 'CHECKED_IN' })
      return { ...red.reserva, depositQuestion: undefined, orderId: null, orderError: 'ORDER_CREATION_FAILED' }
    })
    contestar(TODAVIA)
    await waitFor(() =>
      expect(avisos()).toEqual(['Su llegada quedó marcada, pero no se abrió su cuenta. Vuelve a tocar «Todavía no le cobramos»']),
    )
    expect(toast.mock.calls[0][0].variant).toBe('destructive')
    await waitFor(() => expect(visibles()).toEqual([TODAVIA, FALTABA, TODO]))
    expect(respuesta(TODAVIA)!.disabled).toBe(false)
  })

  it('el banco rechazó la devolución: el mismo aviso rojo de «Devolver anticipo», aunque falle la relectura', async () => {
    const RECHAZADA = 'El banco rechazó la devolución. Avoqado ya lo está revisando: no le digas que ya la tiene'
    await abrirFicha(cita())
    svc.refundDepositRequest.mockImplementation(async () => {
      svc.getReservation.mockRejectedValue(new Error('sin red'))
      const { depositQuestion: _sinPregunta, ...guardada } = cita({ status: 'CHECKED_IN', refundStatus: 'FAILED' })
      return { reservation: guardada }
    })
    contestar(TODO)
    await confirmar(TODO)
    await waitFor(() => expect(toast.mock.calls).toEqual([[{ title: RECHAZADA, variant: 'destructive' }]]))
    expect(await screen.findByText(RECHAZADA)).toBeTruthy()
    expect(panel()).toBeNull()
    expect(screen.queryByRole('button', { name: 'Devolver anticipo' })).toBeNull()
  })

  it('sin respuesta: no afirma nada ni lo repite; avisa la duda y relee', async () => {
    await abrirFicha(cita())
    svc.settleDepositRequest.mockRejectedValue(new Error('timeout'))
    contestar(FALTABA)
    expect(await screen.findByText(reservationsEs.detail.unknownOutcome)).toBeTruthy()
    expect(toast).not.toHaveBeenCalled()
    expect(svc.settleDepositRequest).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(svc.getReservation).toHaveBeenCalledTimes(2))
  })

  it('doble toque: una sola llamada; mientras espera dice «Registrando…» y las otras tres se apagan', async () => {
    svc.checkIn.mockReturnValue(new Promise(() => {}))
    await abrirFicha(cita())
    const boton = respuesta(TODAVIA)!
    fireEvent.click(boton)
    fireEvent.click(boton)
    await waitFor(() => expect(boton.textContent).toMatch(/^Registrando…/))
    expect(
      within(panel()!)
        .getAllByRole('button')
        .map(b => (b as HTMLButtonElement).disabled),
    ).toEqual([true, true, true, true])
    for (const otra of [FALTABA, TODO, NO_VINO]) contestar(otra)
    expect(svc.checkIn).toHaveBeenCalledTimes(1)
    expect(svc.settleDepositRequest).not.toHaveBeenCalled()
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  it('doble toque al confirmar: una sola devolución, y la ventana no se cierra mientras espera', async () => {
    svc.refundDepositRequest.mockReturnValue(new Promise(() => {}))
    await abrirFicha(cita())
    contestar(TODO)
    const boton = (await ventana()).getByRole('button', { name: TODO })
    fireEvent.click(boton)
    fireEvent.click(boton)
    const esperando = (await (await ventana()).findByRole('button', { name: 'Devolviendo…' })) as HTMLButtonElement
    expect(esperando.dataset.tour).toBe('reservation-prepayment-answer-all-confirm')
    expect(esperando.disabled).toBe(true)
    fireEvent.keyDown(esperando, { key: 'Escape' })
    expect(screen.getByRole('alertdialog')).toBeTruthy()
    expect(svc.refundDepositRequest).toHaveBeenCalledTimes(1)
  })
})

// Si «Marcar llegada» entra antes que la respuesta, se abre una cuenta por lo que ya le cobraron.
describe('¿Qué pasó en la caja? — mientras se contesta, el encabezado espera', () => {
  const delEncabezado = (nombres: readonly string[]) => nombres.map(name => screen.getByRole('button', { name }) as HTMLButtonElement)

  it.each([
    ['PENDING', ['Confirmar', 'Reagendar', 'Cancelar']],
    ['CONFIRMED', ['Marcar llegada', 'Reagendar', 'No se presentó', 'Cancelar']],
    ['NO_SHOW', ['Sí llegó']],
    ['CHECKED_IN', ['Completar', 'Deshacer llegada']],
  ] as const)('cita %s: %j se apagan y, al contestar el SERVIDOR, vuelven', async (status, nombres) => {
    let contestaElServidor = (_error: unknown) => {}
    svc.settleDepositRequest.mockReturnValue(new Promise((_, rechaza) => (contestaElServidor = rechaza)))
    await abrirFicha(cita({ status }))
    expect(delEncabezado(nombres).map(b => b.disabled)).toEqual(nombres.map(() => false))

    contestar(FALTABA)
    if (status === 'NO_SHOW') await confirmar(FALTABA)
    await waitFor(() => expect(svc.settleDepositRequest).toHaveBeenCalledTimes(1))
    // La ventana abierta tapa el encabezado: se busca aunque esté oculto.
    const apagados = () => nombres.map(name => screen.getByRole('button', { name, hidden: true }) as HTMLButtonElement).map(b => b.disabled)
    await waitFor(() => expect(apagados()).toEqual(nombres.map(() => true)))

    contestaElServidor({ response: { status: 409, data: { message: 'Vuelve a intentar' } } })
    await waitFor(() => expect(delEncabezado(nombres).map(b => b.disabled)).toEqual(nombres.map(() => false)))
  })

  it('«Marcar llegada» tocado mientras tanto no sale', async () => {
    svc.settleDepositRequest.mockReturnValue(new Promise(() => {}))
    await abrirFicha(cita())
    contestar(FALTABA)
    const llegada = screen.getByRole('button', { name: 'Marcar llegada' }) as HTMLButtonElement
    await waitFor(() => expect(llegada.disabled).toBe(true))
    fireEvent.click(llegada)
    expect(svc.checkIn).not.toHaveBeenCalled()
  })
})

describe('al revés: con algo del encabezado en camino, el anticipo espera', () => {
  // Con su ventana abierta lo de atrás queda oculto: se busca por su `data-tour`.
  const guia = (nombre: string) => document.querySelector<HTMLButtonElement>(`[data-tour="reservation-prepayment-${nombre}"]`)
  const SIN_PAGAR = {
    depositQuestion: null,
    depositPaidAt: null,
    depositStatus: 'PENDING',
    depositPayable: { ok: true },
    depositPayUrl: 'https://pay.example/r1',
    depositLinkSentAt: null,
  } as unknown as Partial<Reservation>
  const SIN_PEDIR = {
    ...SIN_PAGAR,
    depositRequestedAt: null,
    depositAmount: null,
    depositStatus: null,
    depositPayUrl: null,
    depositRequestable: { ok: true, min: '10', max: '800' },
  } as unknown as Partial<Reservation>

  it.each([
    ['PENDING', 'Confirmar', null, svc.confirmReservation],
    ['CONFIRMED', 'Marcar llegada', null, svc.checkIn],
    ['CHECKED_IN', 'Completar', null, svc.complete],
    ['CONFIRMED', 'No se presentó', 'No se presentó', svc.markNoShow],
    ['CONFIRMED', 'Cancelar', 'Confirmar Cancelación', svc.cancelReservation],
    ['CHECKED_IN', 'Deshacer llegada', 'Deshacer llegada', svc.undoCheckIn],
    ['NO_SHOW', 'Sí llegó', null, svc.previewUndoNoShow],
  ] as const)(
    'cita %s, «%s» en camino: «Le cobramos sólo lo que faltaba» se apaga y, al contestar, vuelve',
    async (status, boton, seguro, llamada) => {
      let contestaElServidor = (_error: unknown) => {}
      llamada.mockReturnValue(new Promise((_, rechaza) => (contestaElServidor = rechaza)))
      await abrirFicha(cita({ status }))
      expect(guia('answer-remainder')!.disabled).toBe(false)

      fireEvent.click(screen.getByRole('button', { name: boton }))
      if (seguro) await confirmar(seguro)
      await waitFor(() => expect(guia('answer-remainder')!.disabled).toBe(true))
      expect(guia('answer-remainder')!.textContent).toMatch(new RegExp(`^${FALTABA}`))
      fireEvent.click(guia('answer-remainder')!)
      expect(svc.settleDepositRequest).not.toHaveBeenCalled()

      contestaElServidor({ response: { status: 409, data: { message: 'Vuelve a intentar' } } })
      await waitFor(() => expect(guia('answer-remainder')!.disabled).toBe(false))
    },
  )

  it.each([
    ['pedido y sin pagar', SIN_PAGAR, { send: 'Mandar por WhatsApp', remove: 'Quitar anticipo' }],
    ['sin pedir', SIN_PEDIR, { request: 'Pedir anticipo' }],
    ['pagado, antes de su cita', { depositQuestion: null }, { refund: 'Devolver anticipo' }],
  ] as [string, Partial<Reservation>, Record<string, string>][])(
    'la tarjeta «Anticipo» (%s) también espera, sin decir que ella está haciendo algo',
    async (_caso, extra, botones) => {
      svc.checkIn.mockReturnValue(new Promise(() => {}))
      await abrirFicha(cita(extra))
      const estan = () => Object.keys(botones).map(b => [guia(b)?.textContent, guia(b)?.disabled])
      expect(estan()).toEqual(Object.values(botones).map(texto => [texto, false]))
      fireEvent.click(screen.getByRole('button', { name: 'Marcar llegada' }))
      await waitFor(() => expect(estan()).toEqual(Object.values(botones).map(texto => [texto, true])))
    },
  )
})

// Con el SERVIDOR mudo, «Marcar llegada» se quedaba en camino para siempre y con ella los botones del anticipo, también al volver a entrar.
describe('sin respuesta del SERVIDOR: se dice, se vuelve a leer y el anticipo se suelta', () => {
  const DUDA = /^No supimos si el cambio quedó/
  const suelta = () => respuesta(FALTABA)?.disabled === false
  const adaptador = api.defaults.adapter
  /** El servicio de verdad, con la red que se le pida. */
  const conRed = async (red: (config: InternalAxiosRequestConfig) => Promise<never>) => {
    const { reservationService } = await vi.importActual<typeof import('@/services/reservation.service')>('@/services/reservation.service')
    for (const m of ['confirmReservation', 'checkIn', 'complete', 'markNoShow', 'undoNoShow', 'reschedule'] as const)
      svc[m].mockImplementation(reservationService[m] as (...args: unknown[]) => unknown)
    api.defaults.adapter = red
    return reservationService
  }
  /** Nunca contesta: sólo termina si la petición lleva plazo. */
  const mudo = (config: InternalAxiosRequestConfig) =>
    new Promise<never>((_, vence) => {
      if (config.timeout) setTimeout(() => vence(new AxiosError('timeout exceeded', AxiosError.ECONNABORTED, config)), config.timeout)
    })
  const tocar = async (boton: string, seguro?: string) => {
    fireEvent.click(screen.getByRole('button', { name: boton }))
    if (boton === 'Reagendar') {
      for (const [i, hora] of ['2027-03-16T10:00', '2027-03-16T11:00'].entries())
        fireEvent.change(document.querySelectorAll('input[type="datetime-local"]')[i], { target: { value: hora } })
      fireEvent.click(screen.getByRole('button', { name: seguro }))
    } else if (seguro) await confirmar(seguro)
  }

  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    svc.previewUndoNoShow.mockResolvedValue({ plan: { creditToReconsume: 0, clearFee: false, restoreDeposit: false, pending: [] } })
  })
  afterEach(() => {
    vi.useRealTimers()
    api.defaults.adapter = adaptador
  })

  it.each([
    ['PENDING', 'Confirmar', undefined, svc.confirmReservation],
    ['CONFIRMED', 'Marcar llegada', undefined, svc.checkIn],
    ['CHECKED_IN', 'Completar', undefined, svc.complete],
    ['CONFIRMED', 'No se presentó', 'No se presentó', svc.markNoShow],
    ['CONFIRMED', 'Reagendar', 'Confirmar Reagenda', svc.reschedule],
    ['NO_SHOW', 'Sí llegó', 'Sí, llegó', svc.undoNoShow],
  ] as const)('cita %s, «%s» nunca contesta: vence a los 15 s', async (status, boton, seguro, llamada) => {
    await conRed(mudo)
    await abrirFicha(cita({ status }))
    await tocar(boton, seguro)
    await waitFor(() => expect(llamada).toHaveBeenCalledTimes(1))
    const lecturas = svc.getReservation.mock.calls.length

    await vi.advanceTimersByTimeAsync(13_000)
    expect(screen.queryByText(DUDA)).toBeNull()
    await vi.advanceTimersByTimeAsync(2_000)

    expect(await screen.findByText(DUDA)).toBeTruthy()
    expect(svc.getReservation.mock.calls.length).toBeGreaterThan(lecturas)
    await waitFor(() => expect(suelta()).toBe(true))
    expect(avisos()).toEqual([])
  })

  it('la vista previa de «Sí llegó» nunca contesta: no escribe nada, así que es un error, y suelta la pregunta', async () => {
    svc.previewUndoNoShow.mockImplementation((await conRed(mudo)).previewUndoNoShow)
    await abrirFicha(cita({ status: 'NO_SHOW' }))
    await tocar('Sí llegó')
    await waitFor(() => expect(suelta()).toBe(false))
    await vi.advanceTimersByTimeAsync(15_000)
    await waitFor(() => expect(suelta()).toBe(true))
    expect(avisos()).toEqual(['Error'])
    expect(screen.queryByText(DUDA)).toBeNull()
  })

  it('salir y volver con «Marcar llegada» en camino: al vencer, la ficha nueva lo dice y suelta la pregunta', async () => {
    await conRed(mudo)
    const client = cache()
    const salir = await abrirFicha(cita(), client)
    await tocar('Marcar llegada')
    await waitFor(() => expect(suelta()).toBe(false))
    salir()
    await abrirFicha(cita(), client)
    expect(suelta()).toBe(false)

    await vi.advanceTimersByTimeAsync(15_000)
    expect(await screen.findByText(DUDA)).toBeTruthy()
    await waitFor(() => expect(suelta()).toBe(true))
    expect(avisos()).toEqual([])
  })

  it('«Marcar llegada» quedó y se perdió la respuesta: avisa sin decir «error», enseña que llegó y el siguiente toque quita el aviso', async () => {
    await conRed(async config => {
      red.reserva = cita({ status: 'CHECKED_IN' })
      throw new AxiosError('Network Error', AxiosError.ERR_NETWORK, config)
    })
    await abrirFicha(cita())
    await tocar('Marcar llegada')

    expect(await screen.findByText(DUDA)).toBeTruthy()
    const completar = await screen.findByRole('button', { name: 'Completar' })
    expect(svc.checkIn).toHaveBeenCalledTimes(1)
    expect(suelta()).toBe(true)
    expect(avisos()).toEqual([])

    svc.complete.mockImplementation(queda({ status: 'COMPLETED' }))
    fireEvent.click(completar)
    await waitFor(() => expect(avisos()).toHaveLength(1))
    expect(screen.queryByText(DUDA)).toBeNull()
  })
})

describe('«Marcar llegada» suelto', () => {
  it('llegó, pero su cuenta no se abrió: aviso rojo que lo dice, no «Llegada registrada»', async () => {
    await abrirFicha(cita({ depositQuestion: null }))
    svc.checkIn.mockImplementation(async () => {
      red.reserva = cita({ status: 'CHECKED_IN', depositQuestion: null })
      return { ...red.reserva, orderId: null, orderError: 'ORDER_CREATION_FAILED' }
    })
    fireEvent.click(screen.getByRole('button', { name: 'Marcar llegada' }))
    await waitFor(() =>
      expect(toast.mock.calls).toEqual([
        [
          {
            title: 'Su llegada quedó registrada, pero no se abrió su cuenta',
            description: 'Para abrirla, toca «Deshacer llegada» y vuelve a marcarla',
            variant: 'destructive',
          },
        ],
      ]),
    )
    expect(await screen.findByRole('button', { name: 'Deshacer llegada' })).toBeTruthy()
  })
})

describe('«Sí llegó» con un anticipo pagado', () => {
  it('se corrigió, pero su cuenta no se abrió: aviso rojo que dice dónde abrirla, sin perder los pendientes', async () => {
    svc.previewUndoNoShow.mockResolvedValue({ plan: { creditToReconsume: 0, clearFee: false, restoreDeposit: false, pending: [] } })
    svc.undoNoShow.mockResolvedValue({
      outcome: 'UNDONE',
      correction: { id: 'nc1', pending: ['FEE_CAPTURED'], resolvedAt: null },
      orderError: 'ORDER_CREATION_FAILED',
    })
    await abrirFicha(cita({ status: 'NO_SHOW', depositStatus: 'FORFEITED', depositQuestion: null }))
    fireEvent.click(screen.getByRole('button', { name: 'Sí llegó' }))
    await confirmar('Sí, llegó')
    await waitFor(() =>
      expect(toast.mock.calls).toEqual([
        [
          {
            title: 'Llegada corregida, pero no se abrió su cuenta. Ábrela desde la ficha de su cita.',
            description: reservationsEs.undoNoShow.pending.FEE_CAPTURED,
            variant: 'destructive',
          },
        ],
      ]),
    )
  })
})
