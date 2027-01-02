/**
 * hz:0ce0cab8:D7 — Reservaciones enseñaba la columna «Mesa» (siempre «—») a una estética. Fuera de comida, la mesa sale sólo si
 * hay un dato, con la palabra del giro; en un negocio de comida todo sigue igual.
 * Textos reales de `src/locales`; sólo se finge la red (`@/api`) y quién mira (arnés de CreateReservation.personas.test.tsx).
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import i18next from 'i18next'
import { DateTime } from 'luxon'
import type { ReactElement, ReactNode } from 'react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { Toaster } from '@/components/ui/toaster'
import { BreadcrumbProvider } from '@/context/BreadcrumbContext'
import commonEn from '@/locales/en/common.json'
import reservationsEn from '@/locales/en/reservations.json'
import commonEs from '@/locales/es/common.json'
import reservationsEs from '@/locales/es/reservations.json'

const red = vi.hoisted(() => ({
  venue: {
    id: 'v1',
    name: 'Mi negocio',
    slug: 'mi-negocio',
    type: 'SALON',
    organizationId: 'o1',
    role: 'OWNER',
    timezone: 'America/Mexico_City',
    currency: 'MXN',
    modules: [],
    features: [],
  },
  idioma: 'es',
  t: {} as Record<string, unknown>,
  reservas: [] as Array<Record<string, unknown>>,
  pedidos: [] as string[],
  mesasLibres: [] as Array<{ id: string; number: string; capacity: number }>,
}))

vi.mock('@/api', () => {
  const responder = async (url: string) => {
    red.pedidos.push(url)
    // Se perdió la respuesta: no se sabe si la cita se movió.
    if (/reservations\/r1\/reschedule$/.test(url)) throw new Error('Network Error')
    if (/reservations\/calendar/.test(url)) {
      const porMesa = /groupBy=table/.test(url)
      const grouped: Record<string, unknown[]> = {}
      for (const r of red.reservas) (grouped[(porMesa && (r.tableId as string)) || 'unassigned'] ??= []).push(r)
      return { data: { reservations: red.reservas, ...(/groupBy=/.test(url) ? { grouped } : {}) } }
    }
    if (/reservations\/availability/.test(url)) {
      const dia = DateTime.now().setZone('America/Mexico_City').toISODate()
      const slot = {
        startsAt: DateTime.fromISO(`${dia}T10:00`, { zone: 'America/Mexico_City' }).toUTC().toISO(),
        endsAt: DateTime.fromISO(`${dia}T11:00`, { zone: 'America/Mexico_City' }).toUTC().toISO(),
        availableTables: red.mesasLibres,
        availableStaff: [],
      }
      return { data: { date: dia, slots: [slot] } }
    }
    if (/reservations\/settings/.test(url)) {
      return { data: { scheduling: { capacityMode: 'pacing' }, publicBooking: { showStaffPicker: false } } }
    }
    if (/reservations\/stats/.test(url)) return { data: { total: 1, byStatus: {}, byChannel: {}, noShowRate: 0 } }
    if (/reservations\/r1/.test(url)) return { data: red.reservas[0] }
    if (/reservations(\?|$)/.test(url)) {
      return { data: { data: red.reservas, meta: { total: red.reservas.length, page: 1, pageSize: 20, totalPages: 1 } } }
    }
    if (/products|class-sessions|busy/.test(url)) return { data: [] }
    return { data: { success: true, data: [], total: 0, meta: { currentPage: 1, totalPages: 1 } } }
  }
  const cliente = {
    get: responder,
    post: responder,
    put: responder,
    patch: responder,
    delete: responder,
    interceptors: { request: { use() {} }, response: { use() {} } },
  }
  return {
    default: cliente,
    publicApi: cliente,
    getConnectionStatus: () => ({ isOnline: true, isServerReachable: true }),
    subscribeToConnection: () => () => {},
  }
})
vi.mock('@/context/AuthContext', () => ({
  AuthProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
  useAuth: () => ({
    user: { id: 'u1', role: 'OWNER', venues: [red.venue] },
    staffInfo: { id: 'u1', role: 'OWNER' },
    isAuthenticated: true,
    isLoading: false,
    activeVenue: red.venue,
    allVenues: [red.venue],
    checkFeatureAccess: () => true,
    checkModuleAccess: () => true,
    getVenueBySlug: () => red.venue,
  }),
}))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({
    venueId: 'v1',
    venueSlug: 'mi-negocio',
    venue: red.venue,
    fullBasePath: '/venues/mi-negocio',
    isLoading: false,
  }),
}))
vi.mock('@/hooks/use-access', async original => ({
  ...(await original<typeof import('@/hooks/use-access')>()),
  useAccess: () => ({
    role: 'OWNER',
    can: () => true,
    canAny: () => true,
    canAll: () => true,
    getDataScope: () => 'venue',
    isLoading: false,
  }),
}))
vi.mock('@/hooks/use-tier-feature-access', async original => ({
  ...(await original<typeof import('@/hooks/use-tier-feature-access')>()),
  useTierFeatureAccess: () => ({ hasAccess: true, isLoading: false, requiredTier: null }),
  useVenueTier: () => ({ hasFeatureAccess: () => true, isLoading: false }),
}))
vi.mock('react-i18next', async original => ({
  ...(await original<typeof import('react-i18next')>()),
  useTranslation: (ns?: string) => ({
    t: red.t[`${red.idioma}:${ns ?? 'common'}`] ?? ((k: string) => k),
    i18n: { language: red.idioma, changeLanguage: () => {} },
  }),
  Trans: () => null,
}))

const textos = i18next.createInstance()
void textos.init({
  lng: 'es',
  fallbackLng: 'es',
  initAsync: false,
  interpolation: { escapeValue: false },
  resources: {
    es: { common: commonEs, reservations: reservationsEs },
    en: { common: commonEn, reservations: reservationsEn },
  },
})
for (const lng of ['es', 'en']) for (const ns of ['common', 'reservations']) red.t[`${lng}:${ns}`] = textos.getFixedT(lng, ns)

import { CreateReservationForm } from '../CreateReservation'
import ReservationCalendar from '../ReservationCalendar'
import ReservationDetail from '../ReservationDetail'
import Reservations from '../Reservations'

const hoyALas = (hora: string) =>
  DateTime.fromISO(`${DateTime.now().setZone('America/Mexico_City').toISODate()}T${hora}`, { zone: 'America/Mexico_City' })
    .toUTC()
    .toISO()

function reserva(mesa?: string): Record<string, unknown> {
  return {
    id: 'r1',
    venueId: 'v1',
    confirmationCode: 'RES-1',
    status: 'CONFIRMED',
    channel: 'DASHBOARD',
    startsAt: hoyALas('10:00'),
    endsAt: hoyALas('11:00'),
    duration: 60,
    guestName: 'Ana',
    partySize: 2,
    tableId: mesa ? 't1' : null,
    table: mesa ? { id: 't1', number: mesa, capacity: 4 } : null,
    customer: null,
    product: null,
    classSessionId: null,
    assignedStaff: null,
    tags: [],
    statusLog: [],
    createdAt: hoyALas('08:00'),
    updatedAt: hoyALas('08:00'),
  }
}

function pintar(pantalla: ReactElement, ruta = '/') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[ruta]}>
        <BreadcrumbProvider>
          <Routes>
            <Route path="/reservations/:reservationId" element={pantalla} />
            <Route path="*" element={pantalla} />
          </Routes>
        </BreadcrumbProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

const columnas = async () => {
  await screen.findByText('RES-1')
  return screen.getAllByRole('columnheader').map(c => c.textContent)
}
const abrirMenu = (boton: HTMLElement) => fireEvent.keyDown(boton, { key: 'Enter' })
const opcionesDeAgrupar = async () => {
  abrirMenu(await screen.findByRole('button', { name: /Agrupar por/ }))
  return within(await screen.findByRole('menu'))
    .getAllByRole('menuitem')
    .map(o => o.textContent)
}

beforeEach(() => {
  // Las reservas son «hoy a las 10:00»: con el reloj de verdad, a mediodía ya pasaron.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2030-01-15T12:00:00.000Z') })
  red.venue.type = 'SALON'
  red.idioma = 'es'
  red.reservas = [reserva()]
  red.mesasLibres = []
  red.pedidos = []
  vi.mocked(localStorage.getItem).mockImplementation(() => null)
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('Resumen: la columna de la mesa', () => {
  it('restaurante: «Mesa» sale aunque ninguna reserva tenga', async () => {
    red.venue.type = 'RESTAURANT'
    pintar(<Reservations />)
    expect(await columnas()).toContain('Mesa')
  })

  it('🔴 estética sin mesas: no sale ninguna columna de mesa', async () => {
    pintar(<Reservations />)
    const cols = await columnas()
    expect(cols).toContain('Personas')
    expect(cols).not.toContain('Mesa')
    expect(cols).not.toContain('Estación')
  })

  it('🔴 estética con una reserva que sí trae mesa: sale, como «Estación»', async () => {
    red.reservas = [reserva('3')]
    pintar(<Reservations />)
    const cols = await columnas()
    expect(cols).toContain('Estación')
    expect(cols).not.toContain('Mesa')
    expect(screen.getByText('3')).toBeInTheDocument()
  })

  it.each([
    ['RETAIL_STORE', 'Mesa'],
    ['NIGHTCLUB', 'Mesa'],
    ['HOTEL', 'Habitación'],
    ['CINEMA', 'Sala'],
  ])('%s con mesa: «%s» (nunca «Caja»)', async (tipo, palabra) => {
    red.venue.type = tipo
    red.reservas = [reserva('3')]
    pintar(<Reservations />)
    const cols = await columnas()
    expect(cols).toContain(palabra)
    expect(cols).not.toContain('Caja')
  })

  it('🔴 en inglés, la estética con dato dice «Station»', async () => {
    red.idioma = 'en'
    red.reservas = [reserva('3')]
    pintar(<Reservations />)
    expect(await columnas()).toContain('Station')
  })
})

describe('Detalle: el renglón de la mesa', () => {
  it('restaurante: «Mesa» y «Mesa 3 (4 personas)»', async () => {
    red.venue.type = 'RESTAURANT'
    red.reservas = [reserva('3')]
    pintar(<ReservationDetail />, '/reservations/r1')
    expect(await screen.findByText('Mesa 3 (4 personas)')).toBeInTheDocument()
    expect(screen.getByText('Mesa')).toBeInTheDocument()
  })

  it('🔴 estética con mesa: «Estación» y «Estación 3 (4 personas)»', async () => {
    red.reservas = [reserva('3')]
    pintar(<ReservationDetail />, '/reservations/r1')
    expect(await screen.findByText('Estación 3 (4 personas)')).toBeInTheDocument()
    expect(screen.getByText('Estación')).toBeInTheDocument()
  })

  it('el nombre que escribió el negocio se respeta', async () => {
    red.reservas = [reserva('Mesa de manicure')]
    pintar(<ReservationDetail />, '/reservations/r1')
    expect(await screen.findByText('Mesa de manicure (4 personas)')).toBeInTheDocument()
  })
})

// hz:2d85d6fc:D18: «Dashboard» es el nombre del panel, no de quién la agendó; y en un restaurante nadie hace «cita».
describe('El canal: por dónde llegó la reserva', () => {
  it.each([
    ['SALON', 'DASHBOARD', 'El personal'],
    ['RESTAURANT', 'DASHBOARD', 'El personal'],
    ['SALON', 'WALK_IN', 'Sin cita'],
    ['RESTAURANT', 'WALK_IN', 'Sin reserva'],
    ['NIGHTCLUB', 'WALK_IN', 'Sin reserva'],
  ])('%s · %s: «%s» en la lista y en la ficha', async (tipo, channel, texto) => {
    red.venue.type = tipo
    red.reservas = [{ ...reserva(), channel }]
    pintar(<Reservations />)
    expect(await screen.findByText(texto)).toBeInTheDocument()
    cleanup()
    pintar(<ReservationDetail />, '/reservations/r1')
    expect(await screen.findByText(texto)).toBeInTheDocument()
  })
})

describe('Alta: el campo de la mesa', () => {
  const elegirHora = async () => fireEvent.click(await screen.findByRole('button', { name: '10:00' }))

  it('restaurante con mesas: «Mesa», con la primera ya puesta y «Sin mesa»', async () => {
    red.venue.type = 'RESTAURANT'
    red.mesasLibres = [{ id: 't1', number: '3', capacity: 4 }]
    pintar(<CreateReservationForm />)
    await elegirHora()
    expect(await screen.findByText('Mesa')).toBeInTheDocument()
    expect(screen.getByText('Mesa 3 (4 personas)')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Sin mesa' }))
    expect(await screen.findByPlaceholderText('Seleccionar mesa')).toBeInTheDocument()
  })

  it('estética sin mesas: sin campo', async () => {
    pintar(<CreateReservationForm />)
    await elegirHora()
    expect(screen.getByText('Personal asignado')).toBeInTheDocument()
    expect(screen.queryByText('Mesa')).toBeNull()
    expect(screen.queryByText('Estación')).toBeNull()
  })

  // La hora elegida ya guardaba la primera mesa libre sin enseñarla: la estética reservaba una mesa sin saberlo.
  it('🔴 estética con mesas: se ve la que se va a guardar, como «Estación»', async () => {
    red.mesasLibres = [{ id: 't1', number: '3', capacity: 4 }]
    pintar(<CreateReservationForm />)
    await elegirHora()
    expect(await screen.findByText('Estación 3 (4 personas)')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Sin estación' }))
    expect(await screen.findByPlaceholderText('Seleccionar estación')).toBeInTheDocument()
  })
})

// hz:dfe25992:D35: en un restaurante se reserva una mesa, no se hace una cita.
describe('«Crear»: la palabra de lo que se aparta', () => {
  const menu = async () => {
    abrirMenu(await screen.findByRole('button', { name: /^(Crear|Create)$/ }))
    return within(await screen.findByRole('menu'))
      .getAllByRole('menuitem')
      .map(o => o.textContent)
  }

  it.each([
    ['RESTAURANT', 'es', 'Reserva', 'Crear reserva'],
    ['NIGHTCLUB', 'es', 'Reserva', 'Crear reserva'],
    ['SALON', 'es', 'Cita', 'Crear cita'],
    ['RESTAURANT', 'en', 'Reservation', 'New Reservation'],
    ['SALON', 'en', 'Appointment', 'New Reservation'],
  ])('🔴 %s en «%s»: el menú dice «%s» y la ventana «%s»', async (tipo, idioma, opcion, titulo) => {
    red.venue.type = tipo
    red.idioma = idioma
    pintar(<Reservations />)
    expect((await menu())[0]).toBe(opcion)
    fireEvent.click(screen.getByRole('menuitem', { name: opcion }))
    expect(await screen.findAllByText(titulo)).not.toHaveLength(0)
    cleanup()
    pintar(<ReservationCalendar />)
    await screen.findByText('Ana')
    expect((await menu())[0]).toBe(opcion)
  })
})

describe('Calendario: «Agrupar por»', () => {
  it('restaurante: Sin agrupar, Personal y Mesa', async () => {
    red.venue.type = 'RESTAURANT'
    pintar(<ReservationCalendar />)
    expect(await opcionesDeAgrupar()).toEqual(['Sin agrupar', 'Personal', 'Mesa'])
  })

  it('🔴 estética sin mesas: sin la opción', async () => {
    pintar(<ReservationCalendar />)
    await screen.findByText('Ana')
    expect(await opcionesDeAgrupar()).toEqual(['Sin agrupar', 'Personal'])
  })

  it('🔴 estética con una reserva con mesa: la opción es «Estación» y agrupa', async () => {
    red.reservas = [reserva('3')]
    pintar(<ReservationCalendar />)
    await screen.findByText('Ana')
    expect(await opcionesDeAgrupar()).toEqual(['Sin agrupar', 'Personal', 'Estación'])
    fireEvent.click(screen.getByRole('menuitem', { name: 'Estación' }))
    expect(await screen.findByText('Estación 3')).toBeInTheDocument()
  })

  // La elección se guarda en el navegador y es la misma para todos los negocios: puede venir de un restaurante.
  it('🔴 estética sin mesas con «Mesa» guardada de otro negocio: calendario sin agrupar', async () => {
    vi.mocked(localStorage.getItem).mockImplementation(k => (k === 'avoqado:calendar-group-by' ? 'table' : null))
    pintar(<ReservationCalendar />)
    await screen.findByText('Ana')
    await waitFor(() => expect(screen.queryByText('Sin asignar')).toBeNull())
    expect(screen.getByRole('button', { name: /Agrupar por/ })).toHaveTextContent(/^Agrupar por$/)
  })
})

// hz:0e9fdf20:D1: «Reagendar» lleva plazo. Aquí por su arnés: el calendario de verdad con la red fingida.
describe('Calendario: mover una cita y perder la respuesta', () => {
  it('🔴 dice que no se supo si quedó, no «Ocurrió un error», y vuelve a leer', async () => {
    pintar(
      <>
        <ReservationCalendar />
        <Toaster />
      </>,
    )
    const cita = (await screen.findByText('Ana')).closest('[data-reservation]')!
    document.elementsFromPoint = () => [cita.closest('[data-day-key]')!]
    fireEvent.mouseDown(cita, { button: 0, clientY: 0 })
    fireEvent.mouseMove(document, { clientY: 300 })
    fireEvent.mouseUp(document, { clientY: 300 })
    const ventana = within(await screen.findByRole('alertdialog'))
    const leidas = red.pedidos.length
    fireEvent.click(ventana.getByRole('button', { name: reservationsEs.calendar.moveCita.confirm }))

    expect(await screen.findByText(reservationsEs.detail.unknownOutcome)).toBeInTheDocument()
    expect(screen.queryByText(reservationsEs.toasts.error)).toBeNull()
    await waitFor(() => expect(red.pedidos.slice(leidas).some(url => /reservations\/calendar/.test(url))).toBe(true))
  })
})

describe('Ajustes: «slot» se dice «horario»', () => {
  it('🔴 los textos', () => {
    expect(reservationsEs.settings.scheduling.slotInterval).toBe('Intervalo entre horarios')
    expect(reservationsEs.settings.pacing.maxPerSlot).toBe('Máximo por horario')
    expect(JSON.stringify(Object.values(reservationsEs.settings.scheduling))).not.toMatch(/slot/i)
    expect(reservationsEs.settings.scheduling.slotIntervalHelpNoTables).not.toMatch(/mesa/i)
  })
})
