/**
 * hz:0e9fdf20:D4 — lo que el cliente ya pagó en línea, al quitarlo de su clase o al cancelar la clase entera, con los textos reales de
 * `src/locales`. Que con un SERVIDOR sin D4 nada cambia lo prueba también `EditClassSessionDialog.test.tsx`, que no se edita.
 */
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { InternalAxiosRequestConfig } from 'axios'
import i18next from 'i18next'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import api from '@/api'
import commonEs from '@/locales/es/common.json'
import reservationsEs from '@/locales/es/reservations.json'
import type { ClassSession } from '@/services/classSession.service'
import type { DepositDecision, Reservation } from '@/types/reservation'

const red = vi.hoisted(() => ({ t: {} as Record<string, unknown> }))
const toast = vi.hoisted(() => vi.fn())
const clases = vi.hoisted(() => ({ getClassSession: vi.fn(), removeAttendee: vi.fn(), cancelClassSession: vi.fn() }))
const citas = vi.hoisted(() => ({ getReservation: vi.fn() }))

vi.mock('@/services/classSession.service', () => ({ default: clases }))
vi.mock('@/services/reservation.service', () => ({ default: citas }))
vi.mock('@/services/team.service', () => ({ teamService: { getTeamMembers: async () => ({ data: [] }) } }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/mi-negocio' }) }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: { timezone: 'America/Mexico_City' } }) }))
vi.mock('../PagoDeClaseCard', () => ({ PagoDeClaseCard: () => null }))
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

import { EditClassSessionDialog } from '../EditClassSessionDialog'

const AVISA = 'Se cancela su reservación y no se puede deshacer. Le avisamos por correo y WhatsApp, según los datos que tengamos.'
const SIN_PROMETER = 'Se cancela su reservación y no se puede deshacer.'
const SE_DEVUELVEN = 'Se le devuelven $300.00 a su tarjeta.'
const NO_SE_SUPO = 'No pudimos revisar si pagó en línea.'

const conDinero = (count: number, total: string, noShowCount = 0) => ({ cancelRefunds: { count, total, noShowCount } })
const clase = (extra: Partial<ClassSession> = {}) => ({
  id: 's1',
  startsAt: '2027-03-15T14:00:00.000Z',
  endsAt: '2027-03-15T15:00:00.000Z',
  capacity: 12,
  enrolled: 2,
  status: 'SCHEDULED',
  assignedStaffId: null,
  assignedStaff: null,
  internalNotes: '',
  product: { name: 'Yoga', duration: 60 },
  reservations: ['Ana', 'Beto'].map((guestName, i) => ({ id: `r${i}`, guestName, partySize: 1, status: 'CONFIRMED' })),
  ...extra,
})
const cita = (decision: Partial<DepositDecision> | null): Partial<Reservation> => ({
  id: 'r0',
  customer: null,
  depositDecision: decision && { amount: '300', options: [], onCancel: 'REFUND', cancelOptions: [], noShowOptions: [], ...decision },
})
const SE_PREGUNTA: Partial<DepositDecision> = { onCancel: 'ASK', cancelOptions: ['REFUND', 'KEEP'] }

/** Los cambios salen aunque no haya red, como en `src/lib/queryClient.ts`. */
const abrirClase = async (cliente = new QueryClient({ defaultOptions: { mutations: { networkMode: 'always' } } })) => {
  render(
    <QueryClientProvider client={cliente}>
      <EditClassSessionDialog open onOpenChange={() => {}} sessionId="s1" />
    </QueryClientProvider>,
    { wrapper: MemoryRouter },
  )
  await screen.findByText('Ana')
  return cliente
}
const ventana = async () => within(await screen.findByRole('alertdialog'))
const boton = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement
const cerrada = () => waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
const marcadas = () => screen.queryAllByRole('radio', { checked: true })

beforeEach(() => {
  vi.resetAllMocks()
})
afterEach(() => onlineManager.setOnline(true))

describe('Quitar de la clase a quien ya pagó en línea', () => {
  const tocarX = async (cual = 0) => {
    fireEvent.click(screen.getAllByRole('button', { name: 'Quitar de la clase' })[cual])
    return ventana()
  }
  const quitar = () => boton('Sí, quitar')

  beforeEach(() => {
    clases.getClassSession.mockResolvedValue(clase(conDinero(1, '300')))
  })

  it('el SERVIDOR no trae D4: la ventana y la llamada de siempre, sin leer su ficha', async () => {
    clases.getClassSession.mockResolvedValue(clase())
    await abrirClase()
    expect((await tocarX()).getByText(AVISA)).toBeTruthy()
    fireEvent.click(quitar())
    await cerrada()
    expect(clases.removeAttendee.mock.calls).toEqual([['v1', 's1', 'r0']])
    expect(citas.getReservation).not.toHaveBeenCalled()
  })

  describe('nadie de la clase había pagado en línea', () => {
    beforeEach(() => {
      clases.getClassSession.mockResolvedValue(clase(conDinero(0, '0')))
    })

    it('y pagó con la clase abierta: su ficha lo dice, y viaja', async () => {
      citas.getReservation.mockResolvedValue(cita({}))
      await abrirClase()
      expect(await (await tocarX()).findByText(SE_DEVUELVEN)).toBeTruthy()
      fireEvent.click(quitar())
      await cerrada()
      expect(clases.removeAttendee.mock.calls).toEqual([['v1', 's1', 'r0', 'REFUND']])
    })

    it('pagó, ya se preguntó por su dinero y la relectura falla: no se quita sin contestar', async () => {
      citas.getReservation.mockResolvedValueOnce(cita(SE_PREGUNTA))
      const cliente = await abrirClase()
      const v = await tocarX()
      fireEvent.click(await v.findByRole('radio', { name: /El negocio se los queda/ }))
      citas.getReservation.mockRejectedValueOnce(new Error('Network Error'))
      void cliente.invalidateQueries({ queryKey: ['reservation', 'v1', 'r0'] })
      expect(await v.findByText(NO_SE_SUPO)).toBeTruthy()
      expect(quitar().disabled).toBe(true)

      citas.getReservation.mockResolvedValue(cita(SE_PREGUNTA))
      fireEvent.click(boton('Reintentar'))
      await waitFor(() => expect(quitar().disabled).toBe(false))
      fireEvent.click(quitar())
      await waitFor(() => expect(clases.removeAttendee.mock.calls).toEqual([['v1', 's1', 'r0', 'KEEP']]))
    })

    it.each([
      ['su ficha lo confirma', () => citas.getReservation.mockResolvedValue(cita(null)), false],
      ['su ficha tarda', () => citas.getReservation.mockReturnValue(new Promise(() => {})), false],
      ['su ficha no se pudo leer', () => citas.getReservation.mockRejectedValue(new Error('Network Error')), true],
      ['no hay internet', () => onlineManager.setOnline(false), true],
    ])('%s: se puede quitar, con la ventana y la llamada de siempre', async (_caso, pasa, avisa) => {
      await abrirClase()
      pasa()
      const v = await tocarX()
      if (avisa) await v.findByText(NO_SE_SUPO)
      expect(v.getByText(AVISA)).toBeTruthy()
      expect(quitar().disabled).toBe(false)
      fireEvent.click(quitar())
      await waitFor(() => expect(clases.removeAttendee.mock.calls).toEqual([['v1', 's1', 'r0']]))
    })
  })

  it('mientras se lee su ficha no se puede quitar, ni con lo que ya se había leído antes', async () => {
    const cliente = await abrirClase()
    cliente.setQueryData(['reservation', 'v1', 'r0'], cita({}))
    citas.getReservation.mockReturnValue(new Promise(() => {}))
    const v = await tocarX()
    expect(boton('Cargando...').disabled).toBe(true)
    expect(v.getByText(SIN_PROMETER)).toBeTruthy()
    expect(v.queryByText(SE_DEVUELVEN)).toBeNull()
    expect(citas.getReservation.mock.calls).toEqual([['v1', 'r0']])
  })

  it('se le devuelve: lo dice sin preguntar, y viaja lo que dijo la ventana', async () => {
    citas.getReservation.mockResolvedValue(cita({}))
    const cliente = await abrirClase()
    const v = await tocarX()
    expect(await v.findByText(SE_DEVUELVEN)).toBeTruthy()
    expect(v.getByText(AVISA)).toBeTruthy()
    expect(v.queryAllByRole('radio')).toEqual([])
    fireEvent.click(quitar())
    await cerrada()
    expect(clases.removeAttendee.mock.calls).toEqual([['v1', 's1', 'r0', 'REFUND']])
    // Su ficha no puede salir con lo de cuando seguía en la clase.
    expect(cliente.getQueryData(['reservation', 'v1', 'r0'])).toBeUndefined()
  })

  it('si hay que preguntar: no se puede sin contestar, no promete WhatsApp y manda lo elegido una sola vez', async () => {
    citas.getReservation.mockResolvedValue(cita(SE_PREGUNTA))
    clases.removeAttendee.mockReturnValue(new Promise(() => {}))
    await abrirClase()
    const v = await tocarX()
    expect(await v.findByRole('radiogroup', { name: '¿Qué hacemos con sus $300.00?' })).toBeTruthy()
    expect(v.getByText(SIN_PROMETER)).toBeTruthy()
    expect(marcadas()).toEqual([])
    expect(quitar().disabled).toBe(true)
    fireEvent.click(quitar())
    expect(clases.removeAttendee).not.toHaveBeenCalled()

    fireEvent.click(v.getByText('El negocio se los queda'))
    const aceptar = quitar()
    fireEvent.click(aceptar)
    fireEvent.click(aceptar)
    await screen.findByRole('button', { name: 'Quitando…' })
    expect(clases.removeAttendee.mock.calls).toEqual([['v1', 's1', 'r0', 'KEEP']])
    expect(screen.getAllByRole('radio').every(r => (r as HTMLButtonElement).disabled)).toBe(true)
  })

  it.each([
    ['a la siguiente persona', 1],
    ['a la siguiente vez, aunque sea la misma', 0],
  ])('lo elegido no pasa %s', async (_caso, cual) => {
    citas.getReservation.mockResolvedValue(cita(SE_PREGUNTA))
    await abrirClase()
    fireEvent.click(await (await tocarX(0)).findByText('El negocio se los queda'))
    expect(marcadas()).toHaveLength(1)
    fireEvent.click(boton('Cancelar'))
    await cerrada()
    const v = await tocarX(cual)
    await v.findByRole('radiogroup')
    expect(citas.getReservation.mock.calls).toEqual([
      ['v1', 'r0'],
      ['v1', `r${cual}`],
    ])
    expect(marcadas()).toEqual([])
    expect(quitar().disabled).toBe(true)
  })

  it('esa persona no pagó en línea: la llamada de siempre', async () => {
    citas.getReservation.mockResolvedValue(cita(null))
    await abrirClase()
    const v = await tocarX()
    expect(await v.findByText(AVISA)).toBeTruthy()
    fireEvent.click(quitar())
    await cerrada()
    expect(clases.removeAttendee.mock.calls).toEqual([['v1', 's1', 'r0']])
  })

  it('si su ficha no se pudo leer, lo dice, no quita a nadie y «Reintentar» la vuelve a leer', async () => {
    citas.getReservation.mockRejectedValueOnce(new Error('Network Error'))
    const cliente = await abrirClase()
    cliente.setQueryData(['reservation', 'v1', 'r0'], cita(null))
    const v = await tocarX()
    expect(await v.findByText(NO_SE_SUPO)).toBeTruthy()
    expect(quitar().disabled).toBe(true)
    fireEvent.click(quitar())
    expect(clases.removeAttendee).not.toHaveBeenCalled()
    expect(citas.getReservation).toHaveBeenCalledTimes(1)

    citas.getReservation.mockResolvedValue(cita({}))
    fireEvent.click(boton('Reintentar'))
    expect(await v.findByText(SE_DEVUELVEN)).toBeTruthy()
    expect(v.queryByText(NO_SE_SUPO)).toBeNull()
    expect(quitar().disabled).toBe(false)
  })
})

describe('Cancelar la clase entera', () => {
  const HOY =
    '¿Cancelar esta clase?Se cancelan las reservas «Confirmada» y «Pendiente». Las de «Llegó» y «No se presentó» se quedan como están: ' +
    'esta cancelación no les devuelve la clase de su paquete. Esta acción no se puede deshacer.CancelarSí, cancelar'
  const NO_VINO = 'Incluye a quien no se presentó, si su pago sigue sin decidir.'
  const abrirCancelar = async () => {
    fireEvent.click(boton('Cancelar clase'))
    return ventana()
  }

  it('dice cuánto se devuelve y que también a quien no se presentó', async () => {
    clases.getClassSession.mockResolvedValue(clase(conDinero(3, '900', 1)))
    await abrirClase()
    const v = await abrirCancelar()
    expect(v.getByText('Se devuelven $900.00 en total de 3 reservas pagadas en línea.')).toBeTruthy()
    expect(v.getByText(NO_VINO)).toBeTruthy()
  })

  it('si nadie faltó, sólo cuánto se devuelve', async () => {
    clases.getClassSession.mockResolvedValue(clase(conDinero(1, '300')))
    await abrirClase()
    const v = await abrirCancelar()
    expect(v.getByText('Se devuelven $300.00 de una reserva pagada en línea.')).toBeTruthy()
    expect(v.queryByText(NO_VINO)).toBeNull()
  })

  it.each([
    ['no hay nada que devolver', conDinero(0, '0'), { depositRefunds: { count: 0, total: '0' } }],
    ['el SERVIDOR no trae D4', {}, {}],
  ])('%s: la ventana y el aviso de siempre, letra por letra', async (_caso, extra, contesta) => {
    clases.getClassSession.mockResolvedValue(clase(extra))
    clases.cancelClassSession.mockResolvedValue(contesta)
    await abrirClase()
    await abrirCancelar()
    expect(screen.getByRole('alertdialog').textContent).toBe(HOY)
    fireEvent.click(boton('Sí, cancelar'))
    await waitFor(() => expect(toast.mock.calls).toEqual([[{ title: 'Clase cancelada' }]]))
  })

  it('al abrirla se relee la clase: alguien pudo pagar mientras tanto', async () => {
    clases.getClassSession.mockResolvedValueOnce(clase(conDinero(0, '0')))
    clases.getClassSession.mockResolvedValue(clase(conDinero(2, '600')))
    await abrirClase()
    const v = await abrirCancelar()
    expect(await v.findByText('Se devuelven $600.00 en total de 2 reservas pagadas en línea.')).toBeTruthy()
  })

  it.each([
    [{ count: 1, total: '300' }, 'Devolución en proceso: $300.00 de una reserva pagada en línea.'],
    [{ count: 2, total: '600' }, 'Devolución en proceso: $600.00 en total de 2 reservas pagadas en línea.'],
    [{ count: 0, total: '0' }, 'En esta cancelación no se pidió ninguna devolución: revisa cómo quedó cada reserva.'],
  ])('el aviso final dice lo que contestó el SERVIDOR, no lo que decía la ventana: %o', async (depositRefunds, description) => {
    clases.getClassSession.mockResolvedValue(clase(conDinero(3, '900', 1)))
    clases.cancelClassSession.mockImplementation(async () => {
      // Con la clase ya cancelada, releerla no trae nada que devolver: cuenta lo que se leyó al tocar.
      clases.getClassSession.mockResolvedValue(clase({ ...conDinero(0, '0'), status: 'CANCELLED' }))
      fireEvent(window, new Event('visibilitychange'))
      await new Promise(listo => setTimeout(listo, 50))
      return { depositRefunds }
    })
    await abrirClase()
    await abrirCancelar()
    fireEvent.click(boton('Sí, cancelar'))
    await waitFor(() => expect(toast.mock.calls).toEqual([[{ title: 'Clase cancelada', description }]]))
  })

  it('la ventana anunció dinero y un SERVIDOR anterior no contesta cuánto: sólo que se canceló', async () => {
    clases.getClassSession.mockResolvedValue(clase(conDinero(3, '900')))
    clases.cancelClassSession.mockResolvedValue({})
    await abrirClase()
    await abrirCancelar()
    fireEvent.click(boton('Sí, cancelar'))
    await waitFor(() => expect(toast.mock.calls).toEqual([[{ title: 'Clase cancelada' }]]))
  })
})

describe('lo que sale a la red al quitar a alguien', () => {
  const adaptador = api.defaults.adapter
  afterEach(() => {
    api.defaults.adapter = adaptador
  })

  it.each([
    ['con lo que se decidió', ['KEEP'], JSON.stringify({ deposit: 'KEEP' })],
    ['sin nada que decidir, como siempre', [], undefined],
  ] as const)('%s', async (_caso, deposit, data) => {
    const { default: real } = await vi.importActual<typeof import('@/services/classSession.service')>('@/services/classSession.service')
    const salidas: InternalAxiosRequestConfig[] = []
    api.defaults.adapter = async config => {
      salidas.push(config)
      return { data: '', status: 204, statusText: '', headers: {}, config }
    }
    await real.removeAttendee('v1', 's1', 'r0', ...deposit)
    // Sin llave: el SERVIDOR no la mira aquí, y repetirlo no quita ni devuelve dos veces.
    expect(salidas.map(s => [s.method, s.url, s.data, s.timeout, s.headers.has('Idempotency-Key')])).toEqual([
      ['delete', '/api/v1/dashboard/venues/v1/class-sessions/s1/attendees/r0', data, 15_000, false],
    ])
  })
})
