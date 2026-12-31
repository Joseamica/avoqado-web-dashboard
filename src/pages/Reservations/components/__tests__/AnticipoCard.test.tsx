/**
 * hz:0e9fdf20:D1 — la tarjeta «Anticipo», vista desde la ficha de la cita (así se prueba también que la reserva se vuelve a leer).
 * Textos reales de `src/locales`; sólo se fingen el servicio, los permisos y los avisos.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import i18next from 'i18next'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { BreadcrumbProvider } from '@/context/BreadcrumbContext'
import commonEs from '@/locales/es/common.json'
import reservationsEs from '@/locales/es/reservations.json'
import type { Reservation } from '@/types/reservation'

const red = vi.hoisted(() => ({
  t: {} as Record<string, unknown>,
  permisos: [] as string[],
  puesto: 'OWNER',
  reserva: {} as Record<string, unknown>,
  giro: '',
  abierto: true,
}))
const toast = vi.hoisted(() => vi.fn())
const svc = vi.hoisted(() => ({
  getReservation: vi.fn(),
  requestDeposit: vi.fn(),
  sendDepositLink: vi.fn(),
  removeDepositRequest: vi.fn(),
  refundDepositRequest: vi.fn(),
}))

vi.mock('@/services/reservation.service', () => ({ default: svc, reservationService: svc }))
vi.mock('../../pedirAnticipo', () => ({
  get SE_PUEDE_PEDIR_ANTICIPO() {
    return red.abierto
  },
}))
vi.mock('@/services/classSession.service', () => ({ default: {} }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: (p: string) => red.permisos.includes(p), role: red.puesto }) }))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/mi-negocio', venue: { type: red.giro } }),
}))
vi.mock('@/utils/datetime', () => ({
  useVenueDateTime: () => ({
    formatDate: (d: string) => d.slice(0, 10),
    formatTime: (d: string) => d.slice(11, 16),
    venueTimezone: 'America/Mexico_City',
  }),
}))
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

const cita = (extra: Partial<Reservation> = {}): Partial<Reservation> => ({
  id: 'r1',
  venueId: 'v1',
  confirmationCode: 'RES-1',
  status: 'CONFIRMED',
  channel: 'DASHBOARD',
  startsAt: '2027-03-15T14:00:00.000Z',
  endsAt: '2027-03-15T15:00:00.000Z',
  duration: 60,
  guestName: 'Cliente',
  guestPhone: '5550000000',
  customer: null,
  partySize: 1,
  depositAmount: null,
  depositStatus: null,
  tags: [],
  statusLog: [],
  ...extra,
})
const sePuedePedir = { depositRequestable: { ok: true, motivo: null, code: null, min: '10', max: '800' } }
const PEDIDO: Partial<Reservation> = {
  depositRequestedAt: '2027-03-01T16:00:00.000Z',
  depositAmount: 300,
  depositStatus: 'PENDING',
  depositPayUrl: 'https://ejemplo.test/pagar/abc',
  depositRequestable: { ok: false, motivo: 'Ya se pidió un anticipo de $300 para esta cita.', max: null },
}

const abrirFicha = async (reserva: Partial<Reservation>) => {
  red.reserva = reserva
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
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
}
const guia = (nombre: string) => document.querySelector(`[data-tour="reservation-prepayment-${nombre}"]`)
const boton = (nombre: string) => screen.queryByRole('button', { name: nombre }) as HTMLButtonElement | null
const tocar = (nombre: string) => fireEvent.click(screen.getByRole('button', { name: nombre }))
const avisos = () => toast.mock.calls.map(([aviso]) => aviso.title)

beforeEach(() => {
  vi.clearAllMocks()
  red.permisos = ['reservations:read', 'reservations:update', 'reservations:cancel']
  red.giro = 'SALON'
  red.abierto = true
  svc.getReservation.mockImplementation(async () => red.reserva)
})

describe('Anticipo — antes de pedirlo', () => {
  it('mientras no se pueda pedir: la ficha no lo ofrece, y uno ya pedido se ve igual', async () => {
    red.abierto = false
    await abrirFicha(cita(sePuedePedir as Partial<Reservation>))
    expect(screen.queryByText(/anticipo/i)).toBeNull()
    cleanup()
    await abrirFicha(cita(PEDIDO))
    expect(await screen.findByText('Anticipo de $300.00')).toBeTruthy()
    expect(boton('Quitar anticipo')).toBeTruthy()
  })

  it('SERVIDOR anterior, sin los campos nuevos: la ficha no pinta nada de anticipos', async () => {
    await abrirFicha(cita())
    expect(screen.queryByText(/anticipo/i)).toBeNull()
  })

  it.each(['PENDING', 'CONFIRMED'] as const)(
    'cita %s sin cobros en línea: botón apagado, el motivo y la liga para conectarlos',
    async status => {
      const motivo = 'Este negocio todavía no recibe pagos por internet.'
      await abrirFicha(cita({ status, depositRequestable: { ok: false, motivo, code: 'DEPOSIT_ONLINE_CHARGES_REQUIRED', max: null } }))
      expect(boton('Pedir anticipo')?.disabled).toBe(true)
      expect(screen.getByText(motivo)).toBeTruthy()
      expect(screen.getByRole('link', { name: 'Conectar cobros en línea' }).getAttribute('href')).toBe(
        '/venues/mi-negocio/settings/integrations',
      )
    },
  )

  it.each(['CASHIER', 'MANAGER'])('🔴 %s lee el motivo pero no una liga que lo regresa al inicio (hz:0e9fdf20:D25)', async puesto => {
    red.puesto = puesto
    const motivo = 'Este negocio todavía no recibe pagos por internet.'
    await abrirFicha(cita({ depositRequestable: { ok: false, motivo, code: 'DEPOSIT_ONLINE_CHARGES_REQUIRED', max: null } }))
    red.puesto = 'OWNER'
    expect(screen.getByText(motivo)).toBeTruthy()
    expect(screen.queryByRole('link', { name: 'Conectar cobros en línea' })).toBeNull()
  })

  it('otro motivo: se enseña tal cual, sin la liga a los cobros', async () => {
    const motivo = 'Agrega un servicio con precio: esto no tiene que ver con tus cobros en línea.'
    await abrirFicha(cita({ depositRequestable: { ok: false, motivo, code: 'DEPOSIT_NOT_DEDUCTIBLE', max: null } }))
    expect(screen.getByText(motivo)).toBeTruthy()
    expect(screen.queryByRole('link', { name: 'Conectar cobros en línea' })).toBeNull()
  })

  it('cita cancelada: no se ofrece ni en gris', async () => {
    await abrirFicha(cita({ status: 'CANCELLED', depositRequestable: { ok: false, motivo: 'No se puede', max: null } }))
    expect(boton('Pedir anticipo')).toBeNull()
  })

  it('sin permiso de modificar reservas, el botón no sale', async () => {
    red.permisos = ['reservations:read']
    await abrirFicha(cita(sePuedePedir))
    expect(boton('Pedir anticipo')).toBeNull()
  })

  describe('según el giro', () => {
    const motivo = 'Agrega un servicio con precio a la cita para poder descontarle el anticipo.'
    const enGris = { depositRequestable: { ok: false, motivo, code: 'DEPOSIT_NOT_DEDUCTIBLE', min: null, max: null } }
    const servicio = { id: 'p1', name: 'Servicio', price: 800, duration: 60 }

    it('restaurante: una mesa sin servicio no enseña la tarjeta', async () => {
      red.giro = 'RESTAURANT'
      await abrirFicha(cita(enGris))
      expect(screen.queryByText(/anticipo/i)).toBeNull()
    })

    it.each([
      ['un servicio', { product: servicio }],
      ['varios servicios', { services: [servicio] }],
      ['una clase', { classSessionId: 'clase-1' }],
    ] as [string, Partial<Reservation>][])('restaurante: si reservaron %s, sí se puede pedir', async (_que, extra) => {
      red.giro = 'RESTAURANT'
      await abrirFicha(cita({ ...sePuedePedir, ...extra }))
      expect(boton('Pedir anticipo')?.disabled).toBe(false)
    })

    it('antro: una mesa sin servicio tampoco la enseña', async () => {
      red.giro = 'NIGHTCLUB'
      await abrirFicha(cita(enGris))
      expect(screen.queryByText(/anticipo/i)).toBeNull()
    })

    it('restaurante: si ya trae un anticipo, la tarjeta sale aunque no tenga servicio', async () => {
      red.giro = 'RESTAURANT'
      await abrirFicha(cita(PEDIDO))
      expect(screen.getByRole('heading', { name: 'Anticipo de $300.00' })).toBeTruthy()
    })

    it('estética: una cita sin servicio la enseña en gris, con su motivo', async () => {
      await abrirFicha(cita(enGris))
      expect(boton('Pedir anticipo')?.disabled).toBe(true)
      expect(screen.getByText(motivo)).toBeTruthy()
    })
  })

  it('depósito en línea: sale la tarjeta «Depósito» de hoy, no la de anticipo', async () => {
    const motivo = 'Esta cita ya trae el cobro que se definió al reservar.'
    await abrirFicha(
      cita({
        depositRequestedAt: null,
        depositAmount: 300,
        depositStatus: 'PENDING',
        depositRequestable: { ok: false, motivo, max: null },
      }),
    )
    expect(screen.getByRole('heading', { name: 'Depósito' })).toBeTruthy()
    expect(screen.getByText('Esperando pago')).toBeTruthy()
    expect(screen.queryByText(/anticipo/i)).toBeNull()
  })
})

describe('Anticipo — pedirlo', () => {
  const abrirVentana = async (extra: Partial<Reservation> = {}) => {
    await abrirFicha(cita({ ...sePuedePedir, ...extra }))
    tocar('Pedir anticipo')
    const ventana = within(await screen.findByRole('alertdialog'))
    return {
      ventana,
      importe: ventana.getByLabelText('Importe') as HTMLInputElement,
      porWhatsApp: ventana.getByRole('switch', { name: 'Mandar la liga por WhatsApp' }) as HTMLButtonElement,
      pedir: () => fireEvent.click(ventana.getByRole('button', { name: 'Pedir anticipo' })),
    }
  }

  it('abre con el importe vacío, el máximo y WhatsApp prendido', async () => {
    const { ventana, importe, porWhatsApp } = await abrirVentana()
    expect(importe.value).toBe('')
    expect(importe.getAttribute('inputmode')).toBe('decimal')
    expect(ventana.getByText('Máximo $800.00')).toBeTruthy()
    expect(porWhatsApp.getAttribute('aria-checked')).toBe('true')
    expect(guia('whatsapp')).toBe(porWhatsApp)
  })

  it('cita sin teléfono: WhatsApp apagado, y dice qué hacer', async () => {
    const { ventana, importe, porWhatsApp, pedir } = await abrirVentana({ guestPhone: null })
    expect(porWhatsApp.getAttribute('aria-checked')).toBe('false')
    expect(porWhatsApp.disabled).toBe(true)
    expect(ventana.getByText('Sin teléfono: copia la liga y mándasela tú')).toBeTruthy()

    svc.requestDeposit.mockResolvedValue({ reservation: cita(PEDIDO), payUrl: PEDIDO.depositPayUrl, whatsapp: 'NOT_SENT' })
    fireEvent.change(importe, { target: { value: '300' } })
    pedir()
    await waitFor(() => expect(svc.requestDeposit).toHaveBeenCalledWith('v1', 'r1', { amount: 300, sendWhatsApp: false }))
  })

  it.each(['', '9', '800.01', '10.555', '1,500', 'abc'])('«%s»: el error sale junto al campo y no se manda nada', async valor => {
    const { ventana, importe, pedir } = await abrirVentana()
    fireEvent.change(importe, { target: { value: valor } })
    pedir()
    expect(ventana.getByRole('alert').textContent).toBe('Escribe un importe de $10.00 a $800.00, con hasta 2 decimales')
    expect(importe.getAttribute('aria-invalid')).toBe('true')
    expect(svc.requestDeposit).not.toHaveBeenCalled()
  })

  it('el mínimo es el que manda el SERVIDOR', async () => {
    const { ventana, importe, pedir } = await abrirVentana({
      depositRequestable: { ok: true, motivo: null, code: null, min: '20', max: '800' },
    })
    fireEvent.change(importe, { target: { value: '19.99' } })
    pedir()
    expect(ventana.getByRole('alert').textContent).toBe('Escribe un importe de $20.00 a $800.00, con hasta 2 decimales')
    expect(svc.requestDeposit).not.toHaveBeenCalled()

    svc.requestDeposit.mockReturnValue(new Promise(() => {}))
    fireEvent.change(importe, { target: { value: '20' } })
    pedir()
    await waitFor(() => expect(svc.requestDeposit).toHaveBeenCalledTimes(1))
  })

  it.each([
    ['SENT', 'Anticipo pedido y enviado por WhatsApp'],
    ['FAILED', 'Anticipo pedido. No se pudo mandar por WhatsApp: copia la liga y mándasela tú'],
    ['NO_PHONE', 'Anticipo pedido. No se pudo mandar por WhatsApp: copia la liga y mándasela tú'],
    ['NOT_SENT', 'Anticipo pedido. Copia la liga y mándasela al cliente'],
  ])('contesta %s: «%s», cierra la ventana y vuelve a leer la cita', async (whatsapp, aviso) => {
    const { importe, pedir } = await abrirVentana()
    svc.requestDeposit.mockImplementation(async () => {
      red.reserva = cita(PEDIDO)
      return { reservation: red.reserva, payUrl: PEDIDO.depositPayUrl, whatsapp }
    })
    fireEvent.change(importe, { target: { value: '300.50' } })
    pedir()
    await waitFor(() => expect(avisos()).toEqual([aviso]))
    expect(svc.requestDeposit).toHaveBeenCalledWith('v1', 'r1', { amount: 300.5, sendWhatsApp: true })
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    await waitFor(() => expect(svc.getReservation).toHaveBeenCalledTimes(2))
    expect(boton('Pedir anticipo')).toBeNull()
    expect(screen.getByRole('heading', { name: 'Anticipo de $300.00' })).toBeTruthy()
  })

  it('contesta sin decir si se puede pagar y la relectura falla: no se queda con el «no se puede» de antes de pedirlo', async () => {
    const { importe, pedir } = await abrirVentana({ depositPayable: { ok: false, motivo: 'NOT_REQUESTED' } })
    svc.requestDeposit.mockImplementation(async () => {
      svc.getReservation.mockRejectedValue(new Error('sin red'))
      return { reservation: cita(PEDIDO), payUrl: PEDIDO.depositPayUrl, whatsapp: 'SENT' }
    })
    fireEvent.change(importe, { target: { value: '300' } })
    pedir()
    expect(await screen.findByText('Falta que lo pague')).toBeTruthy()
    expect(boton('Mandar por WhatsApp')).toBeTruthy()
  })

  it('doble toque: una sola petición; mientras espera dice «Pidiendo…» y la ventana no se cierra', async () => {
    const { ventana, importe, pedir } = await abrirVentana()
    svc.requestDeposit.mockReturnValue(new Promise(() => {}))
    fireEvent.change(importe, { target: { value: '300' } })
    pedir()
    pedir()
    const esperando = (await ventana.findByRole('button', { name: 'Pidiendo…' })) as HTMLButtonElement
    expect(guia('request-confirm')).toBe(esperando)
    expect(esperando.disabled).toBe(true)
    fireEvent.keyDown(importe, { key: 'Escape' })
    expect(screen.getByRole('alertdialog')).toBeTruthy()
    expect(svc.requestDeposit).toHaveBeenCalledTimes(1)
  })

  it('sin respuesta: no afirma nada, cierra la ventana, avisa la duda y relee', async () => {
    const { importe, pedir } = await abrirVentana()
    svc.requestDeposit.mockRejectedValue(new Error('timeout'))
    fireEvent.change(importe, { target: { value: '300' } })
    pedir()
    expect(await screen.findByText(reservationsEs.detail.unknownOutcome)).toBeTruthy()
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(toast).not.toHaveBeenCalled()
    await waitFor(() => expect(svc.getReservation).toHaveBeenCalledTimes(2))
  })

  it('409: enseña el texto del SERVIDOR, cierra la ventana y relee', async () => {
    const { importe, pedir } = await abrirVentana()
    const message = 'Ya se pidió un anticipo de $300 para esta cita.'
    svc.requestDeposit.mockRejectedValue({ response: { status: 409, data: { code: 'DEPOSIT_ALREADY_REQUESTED', message } } })
    fireEvent.change(importe, { target: { value: '300' } })
    pedir()
    await waitFor(() => expect(avisos()).toEqual([message]))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    await waitFor(() => expect(svc.getReservation).toHaveBeenCalledTimes(2))
  })
})

describe('Anticipo — pedido y sin pagar', () => {
  it('dice cuánto, que falta que lo pague, que no se cancela sola y si ya se mandó', async () => {
    await abrirFicha(cita(PEDIDO))
    expect(screen.getByRole('heading', { name: 'Anticipo de $300.00' })).toBeTruthy()
    expect(screen.getByText('Falta que lo pague')).toBeTruthy()
    expect(screen.getByText('No se cancela sola si no paga')).toBeTruthy()
    expect(screen.getByText('Sin enviar')).toBeTruthy()
    expect(boton('Mandar por WhatsApp')).toBeTruthy()
    expect(guia('copy')).toBe(boton('Copiar liga'))
    expect(guia('remove')).toBe(boton('Quitar anticipo'))
    expect(screen.queryByRole('heading', { name: 'Depósito' })).toBeNull()
  })

  it('ya enviada: cuándo, y «Volver a mandar»', async () => {
    await abrirFicha(cita({ ...PEDIDO, depositLinkSentAt: '2027-03-02T18:30:00.000Z' }))
    expect(screen.getByText('Enviada por WhatsApp el 2027-03-02, 18:30')).toBeTruthy()
    expect(boton('Volver a mandar')).toBeTruthy()
    expect(boton('Mandar por WhatsApp')).toBeNull()
  })

  it('sin permiso de modificar reservas: se ve y se copia, pero no se manda ni se quita', async () => {
    red.permisos = ['reservations:read']
    await abrirFicha(cita(PEDIDO))
    expect(screen.getByText('Falta que lo pague')).toBeTruthy()
    expect(boton('Copiar liga')).toBeTruthy()
    expect(boton('Mandar por WhatsApp')).toBeNull()
    expect(boton('Quitar anticipo')).toBeNull()
  })

  it.each(['CANCELLED', 'NO_SHOW', 'COMPLETED'] as const)('cita %s: nadie espera ese pago y no hay nada que tocar', async status => {
    await abrirFicha(cita({ ...PEDIDO, status, depositPayUrl: null }))
    expect(screen.getByText('Pendiente')).toBeTruthy()
    expect(screen.queryByText('Falta que lo pague')).toBeNull()
    for (const nombre of ['Mandar por WhatsApp', 'Copiar liga', 'Quitar anticipo']) expect(boton(nombre)).toBeNull()
  })

  it.each([
    ['ENDED', 'Ya no se puede pagar: la reserva ya terminó'],
    ['ABOVE_TOTAL', 'No se puede pagar: es más de lo que cobra la reserva. Quítalo y pide otro'],
    ['HAS_BILL', 'No se puede pagar en línea: la reserva ya tiene su cuenta y se cobra ahí'],
    ['ONLINE_CHARGES_OFF', 'No se puede pagar: tus cobros en línea están apagados'],
  ])('ya no se puede pagar (%s): dice por qué y no se manda', async (motivo, texto) => {
    await abrirFicha(cita({ ...PEDIDO, depositPayUrl: null, depositPayable: { ok: false, motivo } }))
    expect(screen.getByText(texto)).toBeTruthy()
    for (const otro of ['Falta que lo pague', 'No se cancela sola si no paga', 'Sin enviar']) expect(screen.queryByText(otro)).toBeNull()
    expect(boton('Mandar por WhatsApp')).toBeNull()
    expect(!!boton('Quitar anticipo')).toBe(motivo !== 'ENDED')
  })

  it('se puede pagar: todo como siempre', async () => {
    await abrirFicha(cita({ ...PEDIDO, depositPayable: { ok: true, motivo: null } }))
    expect(screen.getByText('Falta que lo pague')).toBeTruthy()
    for (const nombre of ['Mandar por WhatsApp', 'Copiar liga', 'Quitar anticipo']) expect(boton(nombre)).toBeTruthy()
  })

  it('llegó sin pagarlo y ya terminó: tampoco se puede quitar', async () => {
    await abrirFicha(
      cita({
        ...PEDIDO,
        status: 'CHECKED_IN',
        depositPayUrl: null,
        endsAt: '2020-03-15T15:00:00.000Z',
        depositPayable: { ok: false, motivo: 'ARRIVED' },
      }),
    )
    expect(screen.getByText('Pendiente')).toBeTruthy()
    expect(boton('Quitar anticipo')).toBeNull()
  })

  it('ya llegó sin pagarlo: sólo se puede quitar', async () => {
    await abrirFicha(cita({ ...PEDIDO, status: 'CHECKED_IN', depositPayUrl: null }))
    expect(boton('Quitar anticipo')).toBeTruthy()
    expect(boton('Mandar por WhatsApp')).toBeNull()
    expect(boton('Copiar liga')).toBeNull()
  })

  it('depósito en línea sin pagar: ni se manda, ni se copia, ni se quita desde aquí', async () => {
    await abrirFicha(cita({ ...PEDIDO, depositRequestedAt: null }))
    expect(screen.getByRole('heading', { name: 'Depósito' })).toBeTruthy()
    for (const nombre of ['Mandar por WhatsApp', 'Copiar liga', 'Quitar anticipo']) expect(boton(nombre)).toBeNull()
  })
})

describe('Anticipo — mandar la liga', () => {
  it('doble toque: un solo mensaje; dice «Mandando…», avisa y relee la hora de «Enviada»', async () => {
    let contestar = (_: unknown) => {}
    svc.sendDepositLink.mockReturnValue(new Promise(resolve => (contestar = resolve)))
    await abrirFicha(cita(PEDIDO))
    const mandar = screen.getByRole('button', { name: 'Mandar por WhatsApp' })
    fireEvent.click(mandar)
    fireEvent.click(mandar)
    await waitFor(() => expect(boton('Mandando…')?.disabled).toBe(true))
    expect(boton('Quitar anticipo')?.disabled).toBe(true)

    red.reserva = cita({ ...PEDIDO, depositLinkSentAt: '2027-03-02T18:30:00.000Z' })
    contestar({ whatsapp: 'SENT' })
    expect(await screen.findByText('Enviada por WhatsApp el 2027-03-02, 18:30')).toBeTruthy()
    // El segundo clic de un doble clic llega justo después de la respuesta: tampoco manda otro.
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Volver a mandar' })))
    expect(svc.sendDepositLink).toHaveBeenCalledTimes(1)
    expect(svc.sendDepositLink).toHaveBeenCalledWith('v1', 'r1')
    expect(avisos()).toEqual(['Liga enviada por WhatsApp'])
  })

  it('relectura lenta: sigue «Mandando…» y otro toque no manda otro mensaje', async () => {
    svc.sendDepositLink.mockResolvedValue({ whatsapp: 'SENT' })
    await abrirFicha(cita(PEDIDO))
    let releer = (_: unknown) => {}
    svc.getReservation.mockImplementation(() => new Promise(resolve => (releer = resolve)))
    tocar('Mandar por WhatsApp')
    await waitFor(() => expect(svc.getReservation).toHaveBeenCalledTimes(2))
    // Ya pasó el candado del doble clic: aquí sólo lo detiene el botón.
    await act(() => new Promise(fin => setTimeout(fin, 700)))
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: /^Mand/ })))
    expect(svc.sendDepositLink).toHaveBeenCalledTimes(1)
    expect(boton('Mandando…')?.disabled).toBe(true)

    releer(cita({ ...PEDIDO, depositLinkSentAt: '2027-03-02T18:30:00.000Z' }))
    expect(await screen.findByText('Enviada por WhatsApp el 2027-03-02, 18:30')).toBeTruthy()
    await waitFor(() => expect(avisos()).toEqual(['Liga enviada por WhatsApp']))
    expect(boton('Volver a mandar')?.disabled).toBe(false)
  })

  it('si la relectura no contesta, a los 10 s avisa que se mandó y suelta el botón', async () => {
    svc.sendDepositLink.mockResolvedValue({ whatsapp: 'SENT' })
    await abrirFicha(cita(PEDIDO))
    svc.getReservation.mockReturnValue(new Promise(() => {}))
    vi.useFakeTimers()
    try {
      tocar('Mandar por WhatsApp')
      await act(() => vi.advanceTimersByTimeAsync(9_000))
      expect(boton('Mandando…')).toBeTruthy()
      await act(() => vi.advanceTimersByTimeAsync(2_000))
      expect(avisos()).toEqual(['Liga enviada por WhatsApp'])
      expect(boton('Mandar por WhatsApp')?.disabled).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it.each(['FAILED', 'NO_PHONE'])('contesta %s: dice que no se pudo, nunca «enviada»', async whatsapp => {
    svc.sendDepositLink.mockResolvedValue({ whatsapp })
    await abrirFicha(cita(PEDIDO))
    tocar('Mandar por WhatsApp')
    await waitFor(() => expect(avisos()).toEqual(['No se pudo mandar por WhatsApp: copia la liga y mándasela tú']))
    expect(toast.mock.calls[0][0].variant).toBe('destructive')
    expect(screen.queryByText(/enviada/i)).toBeNull()
  })

  it('sin respuesta: no dice que se mandó; sale el aviso de duda y se relee', async () => {
    svc.sendDepositLink.mockRejectedValue({ response: { status: 502 } })
    await abrirFicha(cita(PEDIDO))
    tocar('Mandar por WhatsApp')
    expect(await screen.findByText(reservationsEs.detail.unknownOutcome)).toBeTruthy()
    expect(toast).not.toHaveBeenCalled()
    await waitFor(() => expect(svc.getReservation).toHaveBeenCalledTimes(2))
  })

  it('al contestar el siguiente toque, el aviso de duda se va', async () => {
    svc.sendDepositLink.mockRejectedValueOnce(new Error('timeout')).mockResolvedValue({ whatsapp: 'SENT' })
    await abrirFicha(cita(PEDIDO))
    tocar('Mandar por WhatsApp')
    await screen.findByText(reservationsEs.detail.unknownOutcome)
    fireEvent.click(await screen.findByRole('button', { name: 'Mandar por WhatsApp' }))
    await waitFor(() => expect(screen.queryByText(reservationsEs.detail.unknownOutcome)).toBeNull())
    expect(avisos()).toEqual(['Liga enviada por WhatsApp'])
  })
})

describe('Anticipo — copiar la liga', () => {
  const writeText = vi.fn()
  beforeEach(() => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  })

  it('copia la liga de pago y lo dice', async () => {
    writeText.mockResolvedValue(undefined)
    await abrirFicha(cita(PEDIDO))
    tocar('Copiar liga')
    await waitFor(() => expect(avisos()).toEqual(['Liga copiada']))
    expect(writeText).toHaveBeenCalledWith(PEDIDO.depositPayUrl)
  })

  it('si el portapapeles falla, la liga queda escrita para copiarla a mano', async () => {
    writeText.mockRejectedValue(new Error('NotAllowedError'))
    await abrirFicha(cita(PEDIDO))
    tocar('Copiar liga')
    const escrita = (await screen.findByLabelText('No se pudo copiar sola. Cópiala de aquí')) as HTMLInputElement
    expect(escrita.value).toBe(PEDIDO.depositPayUrl)
    expect(toast).not.toHaveBeenCalled()
  })
})

describe('Anticipo — quitarlo', () => {
  const abrirQuitar = async () => {
    await abrirFicha(cita(PEDIDO))
    tocar('Quitar anticipo')
    const ventana = within(await screen.findByRole('alertdialog'))
    expect(ventana.getByText('La liga deja de servir. La reserva no cambia.')).toBeTruthy()
    expect(svc.removeDepositRequest).not.toHaveBeenCalled()
    return { ventana, quitar: () => fireEvent.click(ventana.getByRole('button', { name: 'Quitar anticipo' })) }
  }

  it('pide confirmar, dice «Quitando…» sin cerrarse y al terminar se puede pedir otro', async () => {
    let contestar = (_: unknown) => {}
    svc.removeDepositRequest.mockReturnValue(new Promise(resolve => (contestar = resolve)))
    const { ventana, quitar } = await abrirQuitar()
    quitar()
    const esperando = (await ventana.findByRole('button', { name: 'Quitando…' })) as HTMLButtonElement
    expect(guia('remove-confirm')).toBe(esperando)
    expect(esperando.disabled).toBe(true)
    fireEvent.keyDown(esperando, { key: 'Escape' })
    expect(screen.getByRole('alertdialog')).toBeTruthy()

    red.reserva = cita({ ...sePuedePedir, depositRequestedAt: null, depositPayUrl: null })
    contestar({ reservation: red.reserva })
    await waitFor(() => expect(boton('Pedir anticipo')?.disabled).toBe(false))
    expect(avisos()).toEqual(['Anticipo quitado'])
    expect(svc.removeDepositRequest).toHaveBeenCalledTimes(1)
  })

  it('el cliente lo pagó en ese momento: lo dice, cierra la ventana y la tarjeta pasa a pagado', async () => {
    svc.removeDepositRequest.mockImplementation(async () => {
      red.reserva = cita({ ...PEDIDO, depositStatus: 'PAID', depositPaidAt: '2027-03-03T12:00:00.000Z', depositPayUrl: null })
      throw { response: { status: 409, data: { code: 'DEPOSIT_ALREADY_PAID', message: 'El cliente ya lo pagó.' } } }
    })
    const { quitar } = await abrirQuitar()
    quitar()
    await waitFor(() => expect(avisos()).toEqual(['El cliente ya lo pagó.']))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(await screen.findByText(/^Pagado/)).toBeTruthy()
    expect(boton('Quitar anticipo')).toBeNull()
  })

  it('sin respuesta: cierra la ventana, avisa la duda y no dice que se quitó', async () => {
    svc.removeDepositRequest.mockRejectedValue(new Error('timeout'))
    const { quitar } = await abrirQuitar()
    quitar()
    expect(await screen.findByText(reservationsEs.detail.unknownOutcome)).toBeTruthy()
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(toast).not.toHaveBeenCalled()
  })
})

describe('Anticipo — pagado y devolverlo', () => {
  const PAGADO: Partial<Reservation> = {
    ...PEDIDO,
    depositStatus: 'PAID',
    depositPaidAt: '2027-03-03T12:00:00.000Z',
    depositPayUrl: null,
    refundStatus: null,
  }
  const RECHAZADA = 'El banco rechazó la devolución. Avoqado ya lo está revisando: no le digas que ya la tiene'
  const RECLAMADO = 'El cliente reclamó este pago a su banco y el banco ya retiró el dinero.'
  const DEL_BANCO = 'El banco le regresó este pago al cliente.'
  const COMPLETO = 'Cóbrale completo cuando llegue.'
  const abrirDevolver = async (extra: Partial<Reservation> = {}) => {
    await abrirFicha(cita({ ...PAGADO, ...extra }))
    tocar('Devolver anticipo')
    const ventana = within(await screen.findByRole('alertdialog'))
    return { ventana, devolver: () => fireEvent.click(ventana.getByRole('button', { name: 'Devolver anticipo' })) }
  }

  it('dice cuándo lo pagó y qué va a pasar con ese dinero', async () => {
    await abrirFicha(cita(PAGADO))
    expect(screen.getByRole('heading', { name: 'Anticipo de $300.00' })).toBeTruthy()
    expect(screen.getByText('Pagado el 2027-03-03 · Se descuenta de su cuenta al marcar la llegada')).toBeTruthy()
    expect(boton('Devolver anticipo')).toBeTruthy()
    expect(guia('refund')).toBe(boton('Devolver anticipo'))
    expect(boton('Quitar anticipo')).toBeNull()
  })

  it('ya llegó: no promete descontarlo otra vez', async () => {
    await abrirFicha(cita({ ...PAGADO, status: 'CHECKED_IN' }))
    expect(screen.getByText('Pagado el 2027-03-03')).toBeTruthy()
    expect(screen.queryByText(/Se descuenta/)).toBeNull()
  })

  it.each([
    ['ya se descontó en la caja', { depositSettledAt: '2027-03-15T16:00:00.000Z' }, 'Ya se descontó en la caja'],
    ['se lo quedó el negocio', { depositStatus: 'FORFEITED', status: 'NO_SHOW' }, 'Retenido'],
    ['devolución en proceso', { refundStatus: 'PENDING' }, 'Devolución en proceso'],
    ['devuelto', { depositStatus: 'REFUNDED', refundStatus: 'SUCCEEDED' }, 'Devuelto'],
    ['devolución rechazada', { refundStatus: 'FAILED' }, RECHAZADA],
    ['cobrado completo en la caja y devuelto', { depositSettledAt: '2027-03-15T16:00:00.000Z', refundStatus: 'SUCCEEDED' }, 'Devuelto'],
    ['lo reclamó a su banco', { depositStatus: 'DISPUTED' }, `${RECLAMADO} ${COMPLETO}`],
    [
      'lo reclamó después de descontarlo en la caja',
      { depositStatus: 'DISPUTED', status: 'COMPLETED', depositSettledAt: '2027-03-15T16:00:00.000Z' },
      RECLAMADO,
    ],
    ['su banco se lo regresó', { depositStatus: 'REFUNDED' }, `${DEL_BANCO} ${COMPLETO}`],
    ['su banco se lo regresó y ya no vino', { depositStatus: 'REFUNDED', status: 'NO_SHOW' }, DEL_BANCO],
  ] as [string, Partial<Reservation>, string][])('%s: lo dice y no ofrece devolverlo', async (_caso, extra, texto) => {
    await abrirFicha(cita({ ...PAGADO, ...extra }))
    expect(screen.getByText(texto)).toBeTruthy()
    expect(boton('Devolver anticipo')).toBeNull()
  })

  // El cliente avisa ese día que ya no viene y quiere su dinero: ninguna de las cuatro respuestas es esa.
  it.each(['CONFIRMED', 'CHECKED_IN'] as const)(
    'con «¿Qué pasó en la caja?» abierta (%s) también se puede devolver, sin prometer que se cancela una cuenta que no trae el anticipo',
    async status => {
      const { ventana } = await abrirDevolver({
        status,
        depositQuestion: { amount: '300', since: '2027-03-15T06:00:00.000Z', orderWithoutDeposit: null },
      })
      expect(ventana.getByText('Se le regresan $300.00 a su tarjeta. No se puede deshacer.')).toBeTruthy()
    },
  )

  it('devuelto con la pregunta abierta: se cierra aunque el SERVIDOR no la mencione y falle la relectura', async () => {
    const depositQuestion = { amount: '300', since: '2027-03-15T06:00:00.000Z', orderWithoutDeposit: null }
    const { devolver } = await abrirDevolver({ depositQuestion })
    svc.refundDepositRequest.mockImplementation(async () => {
      svc.getReservation.mockRejectedValue(new Error('sin red'))
      const { depositQuestion: _sinPregunta, ...guardada } = cita({ ...PAGADO, refundStatus: 'PENDING' })
      return { reservation: guardada }
    })
    devolver()
    expect(await screen.findByText('Devolución en proceso')).toBeTruthy()
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(screen.queryByText(/¿Qué pasó en la caja\?/)).toBeNull()
  })

  it('sin permiso de cancelar reservas, el botón no sale', async () => {
    red.permisos = ['reservations:read', 'reservations:update']
    await abrirFicha(cita(PAGADO))
    expect(boton('Devolver anticipo')).toBeNull()
  })

  it('depósito en línea pagado: sigue en su tarjeta, sin «Devolver anticipo»', async () => {
    await abrirFicha(cita({ ...PAGADO, depositRequestedAt: null }))
    expect(screen.getByRole('heading', { name: 'Depósito' })).toBeTruthy()
    expect(screen.getByText('Pagado')).toBeTruthy()
    expect(boton('Devolver anticipo')).toBeNull()
  })

  it('la confirmación dice a dónde va el dinero y que no se puede deshacer', async () => {
    const { ventana } = await abrirDevolver()
    expect(ventana.getByText('Se le regresan $300.00 a su tarjeta. No se puede deshacer.')).toBeTruthy()
    expect(svc.refundDepositRequest).not.toHaveBeenCalled()
  })

  it('ya llegó: la confirmación agrega que su cuenta se cancela', async () => {
    const { ventana } = await abrirDevolver({ status: 'CHECKED_IN' })
    expect(ventana.getByText('Se le regresan $300.00 a su tarjeta. No se puede deshacer. Su cuenta se cancela.')).toBeTruthy()
  })

  it.each([
    ['PENDING', 'Devolución en proceso', undefined],
    ['SUCCEEDED', 'Devuelto', undefined],
    ['FAILED', RECHAZADA, 'destructive'],
  ] as const)(
    'contesta 200 con %s: «%s», y no se ofrece devolverlo otra vez aunque falle la relectura',
    async (refundStatus, texto, variant) => {
      const { devolver } = await abrirDevolver()
      svc.refundDepositRequest.mockImplementation(async () => {
        svc.getReservation.mockRejectedValue(new Error('sin red'))
        return { reservation: cita({ ...PAGADO, refundStatus, depositStatus: refundStatus === 'SUCCEEDED' ? 'REFUNDED' : 'PAID' }) }
      })
      devolver()
      devolver()
      await waitFor(() => expect(avisos()).toEqual([texto]))
      expect(toast.mock.calls[0][0].variant).toBe(variant)
      expect(await screen.findByText(texto)).toBeTruthy()
      if (refundStatus !== 'SUCCEEDED') expect(screen.queryByText('Devuelto')).toBeNull()
      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
      expect(boton('Devolver anticipo')).toBeNull()
      expect(svc.refundDepositRequest).toHaveBeenCalledTimes(1)
      // El botón suelto no contesta «¿Qué pasó en la caja?».
      expect(svc.refundDepositRequest).toHaveBeenCalledWith('v1', 'r1')
    },
  )

  it('mientras espera dice «Devolviendo…» y la ventana no se cierra', async () => {
    svc.refundDepositRequest.mockReturnValue(new Promise(() => {}))
    const { ventana, devolver } = await abrirDevolver()
    devolver()
    const esperando = (await ventana.findByRole('button', { name: 'Devolviendo…' })) as HTMLButtonElement
    expect(guia('refund-confirm')).toBe(esperando)
    expect(esperando.disabled).toBe(true)
    fireEvent.keyDown(esperando, { key: 'Escape' })
    expect(screen.getByRole('alertdialog')).toBeTruthy()
  })

  it('409: enseña el texto del SERVIDOR y relee', async () => {
    const message = 'La cuenta de esta cita ya tiene otro cobro.'
    svc.refundDepositRequest.mockRejectedValue({ response: { status: 409, data: { code: 'DEPOSIT_ORDER_HAS_PAYMENT', message } } })
    const { devolver } = await abrirDevolver()
    devolver()
    await waitFor(() => expect(avisos()).toEqual([message]))
    await waitFor(() => expect(svc.getReservation).toHaveBeenCalledTimes(2))
    expect(screen.queryByText('Devuelto')).toBeNull()
  })

  it('sin respuesta: no afirma nada, avisa la duda y relee', async () => {
    svc.refundDepositRequest.mockRejectedValue(new Error('timeout'))
    const { devolver } = await abrirDevolver()
    devolver()
    expect(await screen.findByText(reservationsEs.detail.unknownOutcome)).toBeTruthy()
    expect(toast).not.toHaveBeenCalled()
    await waitFor(() => expect(svc.getReservation).toHaveBeenCalledTimes(2))
  })
})

/** hz:0e9fdf20:D24: el dinero está en la caja del punto de venta. El panel lo cuenta, y no ofrece devolverlo a una tarjeta que nunca se usó. */
describe('Anticipo — lo dejó en la caja', () => {
  const DEJADO: Partial<Reservation> = {
    ...PEDIDO,
    depositStatus: 'PAID',
    depositPaidAt: '2027-03-01T17:00:00.000Z',
    depositPayUrl: null,
    depositPaidWith: 'CASH',
    depositRefundable: false,
    depositDecision: { amount: '300', options: [], onCancel: null, cancelOptions: [], noShowOptions: [] },
    depositAtRegister: {
      paidWith: 'CASH',
      receivedBy: 'Lupita Gómez',
      receivedAt: '2027-03-01T17:00:00.000Z',
      canPayBack: true,
      returnedBy: null,
      returnedAt: null,
    },
  }

  it('dice cómo lo dejó, quién lo recibió y dónde se devuelve', async () => {
    await abrirFicha(cita(DEJADO))
    expect(await screen.findByText('Lo dejó en efectivo en la caja · Se descuenta de su cuenta al marcar la llegada')).toBeTruthy()
    expect(screen.getByText('Lo recibió Lupita Gómez el 2027-03-01, 17:00')).toBeTruthy()
    expect(screen.getByText('Para devolverlo: en el punto de venta, desde su cita, con «Devolver $300.00».')).toBeTruthy()
    expect(boton('Devolver anticipo')).toBeNull()
    expect(boton('Quitar anticipo')).toBeNull()
  })

  it('ya devuelto: quién lo devolvió, y nada más que hacer', async () => {
    await abrirFicha(
      cita({
        ...DEJADO,
        depositStatus: 'REFUNDED',
        refundStatus: 'SUCCEEDED',
        depositPaidWith: 'TRANSFER',
        depositDecision: null,
        depositAtRegister: {
          ...DEJADO.depositAtRegister!,
          paidWith: 'TRANSFER',
          canPayBack: false,
          returnedBy: 'Beto Ruiz',
          returnedAt: '2027-03-02T18:30:00.000Z',
        },
      }),
    )
    expect(await screen.findByText('Devolución registrada en la caja, por transferencia')).toBeTruthy()
    expect(screen.getByText('Lo devolvió Beto Ruiz el 2027-03-02, 18:30')).toBeTruthy()
    expect(screen.queryByText(/Para devolverlo/)).toBeNull()
  })

  it('en una cancelada pregunta qué se hace, sin ofrecer su tarjeta, y dice dónde se devuelve', async () => {
    await abrirFicha(
      cita({
        ...DEJADO,
        status: 'CANCELLED',
        depositDecision: { ...DEJADO.depositDecision!, options: ['KEEP'] } as Reservation['depositDecision'],
      }),
    )
    const pregunta = await screen.findByRole('region', { name: '¿Qué hacemos con sus $300.00?' })
    expect(within(pregunta).getByText('El negocio se los queda')).toBeTruthy()
    expect(within(pregunta).queryByText('Se le devuelven')).toBeNull()
    expect(
      within(pregunta).getByText('Los dejó en efectivo en la caja. Si hay que devolvérselos, se hace en el punto de venta, desde su cita.'),
    ).toBeTruthy()
  })
})
