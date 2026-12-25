/**
 * hz:0e9fdf20:D1 — la tarjeta «Anticipo», vista desde la ficha de la cita (así se prueba también que la reserva se vuelve a leer).
 * Textos reales de `src/locales`; sólo se fingen el servicio, los permisos y los avisos.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import i18next from 'i18next'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { BreadcrumbProvider } from '@/context/BreadcrumbContext'
import commonEs from '@/locales/es/common.json'
import reservationsEs from '@/locales/es/reservations.json'
import type { Reservation } from '@/types/reservation'

const red = vi.hoisted(() => ({ t: {} as Record<string, unknown>, permisos: [] as string[], reserva: {} as Record<string, unknown> }))
const toast = vi.hoisted(() => vi.fn())
const svc = vi.hoisted(() => ({
  getReservation: vi.fn(),
  requestDeposit: vi.fn(),
}))

vi.mock('@/services/reservation.service', () => ({ default: svc, reservationService: svc }))
vi.mock('@/services/classSession.service', () => ({ default: {} }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: (p: string) => red.permisos.includes(p) }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/mi-negocio' }) }))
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
const sePuedePedir = { depositRequestable: { ok: true, motivo: null, max: '800' } }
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
const boton = (nombre: string) => screen.queryByRole('button', { name: nombre }) as HTMLButtonElement | null
const tocar = (nombre: string) => fireEvent.click(screen.getByRole('button', { name: nombre }))
const avisos = () => toast.mock.calls.map(([aviso]) => aviso.title)

beforeEach(() => {
  vi.clearAllMocks()
  red.permisos = ['reservations:read', 'reservations:update', 'reservations:cancel']
  svc.getReservation.mockImplementation(async () => red.reserva)
})

describe('Anticipo — antes de pedirlo', () => {
  it('SERVIDOR anterior, sin los campos nuevos: la ficha no pinta nada de anticipos', async () => {
    await abrirFicha(cita())
    expect(screen.queryByText(/anticipo/i)).toBeNull()
  })

  it.each(['PENDING', 'CONFIRMED'] as const)(
    'cita %s sin cobros en línea: botón apagado, el motivo y la liga para conectarlos',
    async status => {
      const motivo = 'Para pedir anticipos conecta tus cobros en línea.'
      await abrirFicha(cita({ status, depositRequestable: { ok: false, motivo, max: null } }))
      expect(boton('Pedir anticipo')?.disabled).toBe(true)
      expect(screen.getByText(motivo)).toBeTruthy()
      expect(screen.getByRole('link', { name: 'Conectar cobros en línea' }).getAttribute('href')).toBe(
        '/venues/mi-negocio/settings/integrations',
      )
    },
  )

  it('otro motivo: se enseña tal cual, sin la liga a los cobros', async () => {
    const motivo = 'Agrega un servicio con precio a la cita para poder descontarle el anticipo.'
    await abrirFicha(cita({ depositRequestable: { ok: false, motivo, max: null } }))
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

  it('doble toque: una sola petición; mientras espera dice «Pidiendo…» y la ventana no se cierra', async () => {
    const { ventana, importe, pedir } = await abrirVentana()
    svc.requestDeposit.mockReturnValue(new Promise(() => {}))
    fireEvent.change(importe, { target: { value: '300' } })
    pedir()
    pedir()
    const esperando = (await ventana.findByRole('button', { name: 'Pidiendo…' })) as HTMLButtonElement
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
