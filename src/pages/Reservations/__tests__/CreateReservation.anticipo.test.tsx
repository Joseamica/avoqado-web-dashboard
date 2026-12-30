/**
 * hz:0e9fdf20:D1 — «Pedir anticipo» al crear la cita: primero se guarda la cita, como siempre, y ya creada se pide una vez.
 * Textos reales de `src/locales`; sólo se fingen los servicios, los permisos y los avisos.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import i18next from 'i18next'
import { MemoryRouter, Route, Routes, useParams } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import commonEs from '@/locales/es/common.json'
import reservationsEs from '@/locales/es/reservations.json'

const red = vi.hoisted(() => ({
  t: {} as Record<string, unknown>,
  permisos: [] as string[],
  ajustes: {} as Record<string, unknown>,
  abierto: true,
  sinServicios: false,
}))
const toast = vi.hoisted(() => vi.fn())
const svc = vi.hoisted(() => ({
  getSettings: vi.fn(),
  getAvailability: vi.fn(),
  getProductStaff: vi.fn(),
  createReservation: vi.fn(),
  requestDeposit: vi.fn(),
}))

vi.mock('@/services/reservation.service', () => ({ default: svc, reservationService: svc }))
vi.mock('../pedirAnticipo', () => ({
  get SE_PUEDE_PEDIR_ANTICIPO() {
    return red.abierto
  },
}))
vi.mock('@/services/menu.service', async original => ({
  ...(await original<typeof import('@/services/menu.service')>()),
  getProducts: async () =>
    red.sinServicios
      ? []
      : [
          { id: 'p1', name: 'Servicio con precio', active: true, type: 'APPOINTMENTS_SERVICE', duration: 60, price: '400.00' },
          { id: 'p2', name: 'Valoración gratis', active: true, type: 'APPOINTMENTS_SERVICE', duration: 60, price: '0.00' },
          { id: 'p3', name: 'Servicio de menos de diez pesos', active: true, type: 'APPOINTMENTS_SERVICE', duration: 60, price: '9.99' },
        ],
}))
vi.mock('@/services/team.service', () => ({ teamService: { getTeamMembers: async () => ({ data: [] }) } }))
vi.mock('@/services/customer.service', () => ({
  customerService: {
    getCustomerGroups: async () => ({ data: [] }),
    getCustomers: async () => ({
      data: [{ id: 'c1', firstName: 'Cliente', lastName: 'De la lista' }],
      meta: { totalCount: 1, pageSize: 30, currentPage: 1, totalPages: 1 },
    }),
  },
}))
vi.mock('@/pages/Menu/Services/ServiceFormDialog', () => ({ ServiceFormDialog: () => null }))
vi.mock('@/pages/Menu/Services/ServiceTypeSelectorDialog', () => ({ ServiceTypeSelectorDialog: () => null }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: (p: string) => red.permisos.includes(p) }) }))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/mi-negocio', venue: { type: 'SALON' } }),
}))
vi.mock('@/utils/datetime', () => ({
  useVenueDateTime: () => ({ formatDateISO: () => '2030-01-15', venueTimezone: 'America/Mexico_City' }),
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

import { BotonGuardarReserva, CreateReservationForm } from '../CreateReservation'
import { claveDeDuda } from '../reagendar'

Element.prototype.scrollIntoView = () => {}

const Ficha = () => <p>Ficha de {useParams().id}</p>
let client: QueryClient

/** Con `onSuccess` es la ventana del calendario; sin él, la página «Crear cita». */
const abrir = async (onSuccess?: () => void) => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const submitRef = { current: null as (() => void) | null }
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/crear']}>
        {/* Se queda montado aunque ya se haya ido a la ficha: así se ve qué manda otro toque. */}
        <CreateReservationForm defaultDate="2030-01-15" defaultStartTime="10:00" submitRef={submitRef} onSuccess={onSuccess} />
        <BotonGuardarReserva submitRef={submitRef} />
        <Routes>
          <Route path="/venues/mi-negocio/reservations/:id" element={<Ficha />} />
          <Route path="*" element={null} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  escribir('Nombre del invitado', 'Cliente')
  escribir('Teléfono de contacto', '5550000000')
}
const escribir = (campo: string, value: string) => fireEvent.change(screen.getByPlaceholderText(campo), { target: { value } })
const elegirServicio = async (nombre = 'Servicio con precio') => {
  fireEvent.click(await screen.findByPlaceholderText('Buscar servicio por nombre...'))
  fireEvent.click(await screen.findByRole('option', { name: new RegExp(nombre) }))
  await screen.findByRole('button', { name: 'Cambiar' })
}
const interruptor = () => screen.queryByRole('switch', { name: 'Pedir anticipo' }) as HTMLButtonElement | null
const importe = () => screen.queryByLabelText('Importe') as HTMLInputElement | null
const prender = async (cuanto: string) => {
  await waitFor(() => expect(interruptor()?.disabled).toBe(false))
  fireEvent.click(interruptor()!)
  fireEvent.change(importe()!, { target: { value: cuanto } })
}
const boton = () => screen.getByTestId('guardar-reserva') as HTMLButtonElement
const guardar = async () => {
  await waitFor(() => expect(boton().disabled).toBe(false))
  await act(async () => void fireEvent.click(boton()))
}
const avisos = () => toast.mock.calls.map(([aviso]) => aviso)

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2030-01-15T12:00:00.000Z') })
  vi.resetAllMocks()
  red.permisos = ['reservations:create', 'reservations:update']
  red.abierto = true
  red.sinServicios = false
  red.ajustes = { scheduling: { capacityMode: 'pacing' }, publicBooking: { showStaffPicker: false }, canChargeOnline: true }
  svc.getSettings.mockImplementation(async () => red.ajustes)
  svc.getAvailability.mockResolvedValue({
    slots: [{ startsAt: '2030-01-15T16:00:00.000Z', endsAt: '2030-01-15T17:00:00.000Z', availableTables: [], availableStaff: [] }],
  })
  svc.createReservation.mockResolvedValue({ id: 'r9' })
  svc.requestDeposit.mockResolvedValue({ reservation: { id: 'r9' }, payUrl: 'https://ejemplo.test/pagar/abc', whatsapp: 'SENT' })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('Crear cita — dar de alta un servicio (hz:0e9fdf20:D25)', () => {
  it.each([[[], false] as const, [['menu:create'], true] as const, [['inventory:update'], false] as const])('🔴 con %j, el buscador lo ofrece: %s', async (extra, sale) => {
    red.permisos.push(...extra)
    await abrir()
    fireEvent.click(await screen.findByPlaceholderText('Buscar servicio por nombre...'))
    await screen.findByRole('option', { name: /Servicio con precio/ })
    expect(screen.queryByText('Crear servicio') !== null).toBe(sale)
  })

  it('🔴 sin servicios y sin permiso para crearlos: dice a quién pedírselo, sin botón', async () => {
    red.sinServicios = true
    await abrir()
    expect(await screen.findByText('No hay servicios creados. Pídele a tu gerente que dé de alta el primero.')).toBeTruthy()
    expect(screen.queryByText('Crear servicio')).toBeNull()
  })
})

describe('Crear cita — cuándo se ofrece pedir anticipo', () => {
  it('sin servicio, o con uno sin de dónde descontarlo, no sale; con precio sale apagado', async () => {
    await abrir()
    await waitFor(() => expect(boton().disabled).toBe(false))
    expect(interruptor()).toBeNull()
    for (const sinDeDonde of ['Valoración gratis', 'Servicio de menos de diez pesos']) {
      await elegirServicio(sinDeDonde)
      expect(interruptor()).toBeNull()
      fireEvent.click(screen.getByRole('button', { name: 'Cambiar' }))
    }
    await elegirServicio()
    expect(interruptor()!.getAttribute('aria-checked')).toBe('false')
    expect(interruptor()!.getAttribute('data-tour')).toBe('reservation-create-prepayment')
    expect(importe()).toBeNull()
  })

  it('sin cobros en línea: en gris, y dice qué hacer', async () => {
    red.ajustes.canChargeOnline = false
    await abrir()
    await elegirServicio()
    expect(await screen.findByText('Para pedir anticipos conecta tus cobros en línea')).toBeTruthy()
    expect(interruptor()!.disabled).toBe(true)
  })

  it('un SERVIDOR que no dice si se puede cobrar en línea: el formulario queda como hoy', async () => {
    delete red.ajustes.canChargeOnline
    await abrir()
    await elegirServicio()
    await waitFor(() => expect(boton().disabled).toBe(false))
    expect(screen.queryByText(/anticipo/i)).toBeNull()
  })

  it('mientras no se pueda pedir: el formulario queda como antes', async () => {
    red.abierto = false
    await abrir()
    await elegirServicio()
    await guardar()
    await waitFor(() => expect(svc.createReservation).toHaveBeenCalledTimes(1))
    expect(screen.queryByText(/anticipo/i)).toBeNull()
    expect(svc.requestDeposit).not.toHaveBeenCalled()
  })

  it('sin permiso de modificar reservas no sale: el SERVIDOR lo negaría', async () => {
    red.permisos = ['reservations:create']
    await abrir()
    await elegirServicio()
    await waitFor(() => expect(boton().disabled).toBe(false))
    expect(interruptor()).toBeNull()
  })

  it.each([
    ['quitar el servicio y volver a ponerlo', undefined],
    ['pasar por uno sin precio', 'Valoración gratis'],
  ])('%s apaga el interruptor', async (_que, otro) => {
    await abrir()
    await elegirServicio()
    await prender('300')
    fireEvent.click(screen.getByRole('button', { name: 'Cambiar' }))
    if (otro) {
      await elegirServicio(otro)
      fireEvent.click(screen.getByRole('button', { name: 'Cambiar' }))
    }
    await elegirServicio()
    expect(interruptor()!.getAttribute('aria-checked')).toBe('false')
    await guardar()
    await waitFor(() => expect(svc.createReservation).toHaveBeenCalledTimes(1))
    expect(svc.requestDeposit).not.toHaveBeenCalled()
  })
})

describe('Crear cita — guardar', () => {
  it('apagado: se manda lo de siempre y no se pide nada', async () => {
    await abrir()
    await elegirServicio()
    await guardar()
    expect(await screen.findByText('Ficha de r9')).toBeTruthy()
    expect(svc.createReservation.mock.calls).toEqual([
      [
        'v1',
        {
          startsAt: '2030-01-15T16:00:00.000Z',
          endsAt: '2030-01-15T17:00:00.000Z',
          duration: 60,
          partySize: 1,
          channel: 'DASHBOARD',
          productId: 'p1',
          guestName: 'Cliente',
          guestPhone: '5550000000',
        },
        expect.any(String),
      ],
    ])
    expect(svc.requestDeposit).not.toHaveBeenCalled()
    expect(avisos()).toEqual([{ title: 'Reservación creada exitosamente' }])
  })

  it('prendido: primero la cita, igual que siempre, y después el anticipo, una vez; «Guardando…» hasta que terminan las dos', async () => {
    await abrir()
    await elegirServicio()
    await prender('300')
    expect(screen.getByText('Máximo $400.00')).toBeTruthy()
    let creada = (_: unknown) => {}
    let pedido = (_: unknown) => {}
    svc.createReservation.mockReturnValue(new Promise(r => (creada = r)))
    svc.requestDeposit.mockReturnValue(new Promise(r => (pedido = r)))
    await guardar()
    fireEvent.click(boton())
    expect(boton().textContent).toBe('Guardando…')
    expect(svc.requestDeposit).not.toHaveBeenCalled()

    await act(async () => creada({ id: 'r9' }))
    expect(svc.createReservation).toHaveBeenCalledTimes(1)
    expect(JSON.stringify(svc.createReservation.mock.calls[0][1])).not.toMatch(/300|deposit|anticipo/i)
    expect(svc.requestDeposit.mock.calls).toEqual([['v1', 'r9', { amount: 300, sendWhatsApp: true }]])
    expect(boton().textContent).toBe('Guardando…')
    expect(toast).not.toHaveBeenCalled()

    await act(async () => pedido({ reservation: { id: 'r9' }, payUrl: 'https://ejemplo.test/pagar/abc', whatsapp: 'SENT' }))
    expect(await screen.findByText('Ficha de r9')).toBeTruthy()
    expect(avisos()).toEqual([{ title: 'Reservación creada exitosamente', description: 'Anticipo pedido y enviado por WhatsApp' }])
  })

  it('el máximo es el precio por las personas', async () => {
    await abrir()
    await elegirServicio()
    await prender('700')
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '2' } })
    expect(screen.getByText('Máximo $800.00')).toBeTruthy()
    await guardar()
    await waitFor(() => expect(svc.requestDeposit).toHaveBeenCalledWith('v1', 'r9', { amount: 700, sendWhatsApp: true }))
  })

  it.each(['', '9.99', '400.01', '10.555', 'abc'])('«%s»: el error sale junto al campo y no se crea la cita', async valor => {
    await abrir()
    await elegirServicio()
    await prender(valor)
    await guardar()
    expect(screen.getByText('Escribe un importe de $10.00 a $400.00, con hasta 2 decimales').getAttribute('role')).toBe('alert')
    expect(importe()!.getAttribute('aria-invalid')).toBe('true')
    expect(document.activeElement).toBe(importe())
    expect(svc.createReservation).not.toHaveBeenCalled()
  })

  it('sin teléfono: WhatsApp apagado, y dice qué hacer', async () => {
    await abrir()
    escribir('Teléfono de contacto', '')
    await elegirServicio()
    await prender('300')
    const whatsApp = screen.getByRole('switch', { name: 'Mandar la liga por WhatsApp' }) as HTMLButtonElement
    expect(whatsApp.disabled).toBe(true)
    expect(screen.getByText('Sin teléfono: copia la liga y mándasela tú')).toBeTruthy()
    await guardar()
    await waitFor(() => expect(svc.requestDeposit).toHaveBeenCalledWith('v1', 'r9', { amount: 300, sendWhatsApp: false }))
  })

  it('cita sin confirmar si se guardó: el reintento la repite igual y pide el anticipo que se ve ahora, una vez', async () => {
    await abrir()
    await elegirServicio()
    await prender('300')
    svc.createReservation.mockRejectedValueOnce(new Error('timeout'))
    await guardar()
    await waitFor(() => expect(avisos()[0].title).toBe('No sabemos si la reserva se guardó'))
    expect(svc.requestDeposit).not.toHaveBeenCalled()

    fireEvent.change(importe()!, { target: { value: '200' } })
    await guardar()
    await waitFor(() => expect(svc.requestDeposit.mock.calls).toEqual([['v1', 'r9', { amount: 200, sendWhatsApp: true }]]))
    expect(svc.createReservation.mock.calls[1]).toEqual(svc.createReservation.mock.calls[0])
  })
})

describe('Crear cita — la cita quedó, pero el anticipo no', () => {
  const NO_SE_PIDIO = 'La cita quedó guardada, pero no se pidió el anticipo: '
  const casos = [
    ['400', { response: { status: 400, data: { message: 'La cita ya terminó.' } } }, `${NO_SE_PIDIO}La cita ya terminó.`],
    ['409', { response: { status: 409, data: { message: 'Ya se pidió.' } } }, `${NO_SE_PIDIO}Ya se pidió.`],
    // Sin respuesta no se sabe si quedó: ni se afirma ni se repite.
    ['sin respuesta', new Error('timeout'), 'La cita quedó guardada, pero no supimos si se pidió el anticipo. Revísalo en su ficha'],
  ] as [string, unknown, string][]

  it.each(casos)('%s: lo dice, abre su ficha y otro toque no crea otra cita', async (_que, error, title) => {
    await abrir()
    await elegirServicio()
    await prender('300')
    svc.requestDeposit.mockRejectedValue(error)
    await guardar()
    expect(await screen.findByText('Ficha de r9')).toBeTruthy()
    expect(avisos()).toEqual([{ title, variant: 'destructive' }])
    expect(client.getQueryData(claveDeDuda('v1', 'r9'))).toBe(_que === 'sin respuesta' ? true : undefined)
    await guardar()
    expect(svc.createReservation).toHaveBeenCalledTimes(1)
    expect(svc.requestDeposit).toHaveBeenCalledTimes(1)
  })

  it.each(casos)('desde la ventana del calendario, %s: se cierra y se abre su ficha', async (_que, error, title) => {
    const cerrar = vi.fn()
    await abrir(cerrar)
    await elegirServicio()
    await prender('300')
    svc.requestDeposit.mockRejectedValue(error)
    await guardar()
    expect(await screen.findByText('Ficha de r9')).toBeTruthy()
    expect(cerrar).toHaveBeenCalledTimes(1)
    expect(avisos()).toEqual([{ title, variant: 'destructive' }])
    expect(svc.createReservation).toHaveBeenCalledTimes(1)
  })

  it('desde la ventana del calendario, enviado: se cierra y se queda en el calendario', async () => {
    const cerrar = vi.fn()
    await abrir(cerrar)
    await elegirServicio()
    await prender('300')
    await guardar()
    await waitFor(() => expect(cerrar).toHaveBeenCalledTimes(1))
    expect(avisos()).toEqual([{ title: 'Reservación creada exitosamente', description: 'Anticipo pedido y enviado por WhatsApp' }])
    expect(screen.queryByText('Ficha de r9')).toBeNull()
  })

  it('desde la ventana del calendario, pedido sin mandar: abre su ficha, que es donde está la liga por copiar', async () => {
    const cerrar = vi.fn()
    await abrir(cerrar)
    await elegirServicio()
    await prender('300')
    svc.requestDeposit.mockResolvedValue({ reservation: { id: 'r9' }, payUrl: 'https://ejemplo.test/pagar/abc', whatsapp: 'NO_PHONE' })
    await guardar()
    expect(await screen.findByText('Ficha de r9')).toBeTruthy()
    expect(cerrar).toHaveBeenCalledTimes(1)
    expect(avisos()).toEqual([
      {
        title: 'Reservación creada exitosamente',
        description: 'Anticipo pedido. No se pudo mandar por WhatsApp: copia la liga y mándasela tú',
      },
    ])
  })
})
