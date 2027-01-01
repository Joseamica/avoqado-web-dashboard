/**
 * D27: «Crear cita» proponía 2 personas para un servicio de una persona (un corte de cabello).
 * El 2 viene de las mesas de restaurante: sólo una reserva de MESA (negocio con mesas y sin servicio elegido) propone 2;
 * una cita de servicio propone 1. Lo que la persona escribe a mano no se pisa.
 * La pantalla y TanStack son de verdad; sólo se finge la red (`@/api`) y quién mira (arnés de parte3C.test.tsx).
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

const red = vi.hoisted(() => {
  const venue = {
    id: 'v1',
    name: 'Mi negocio',
    slug: 'mi-negocio',
    type: 'BEAUTY_SALON',
    organizationId: 'o1',
    role: 'OWNER',
    timezone: 'America/Mexico_City',
    currency: 'MXN',
    modules: [],
    features: [],
  }
  return {
    venue,
    /** Lo que se mandó al guardar. */
    citas: [] as any[],
    rutas: [
      [
        /venues\/v1\/products/,
        [
          { id: 'p1', name: 'Corte de cabello', active: true, type: 'APPOINTMENTS_SERVICE', duration: 30, price: '250.00' },
          { id: 'p2', name: 'Retoque de ceja', active: true, type: 'APPOINTMENTS_SERVICE', duration: 10, price: '80.00' },
        ],
      ],
      [
        /reservations\/availability/,
        { slots: [{ startsAt: '2030-01-15T16:00:00.000Z', endsAt: '2030-01-15T17:00:00.000Z', availableTables: [], availableStaff: [] }] },
      ],
      [
        /\/customers/,
        {
          data: [{ id: 'c1', firstName: 'Lupita', lastName: 'Ramos' }],
          meta: { totalCount: 1, pageSize: 20, currentPage: 1, totalPages: 1 },
        },
      ],
      [/reservations\/settings/, { scheduling: { capacityMode: 'pacing' }, publicBooking: { showStaffPicker: false } }],
    ] as Array<[RegExp, unknown]>,
    t: (k: string, o?: unknown) => (typeof o === 'string' ? o : ((o as { defaultValue?: string } | undefined)?.defaultValue ?? k)),
  }
})

vi.mock('@/api', () => {
  const responder = async (url: string) => {
    const ruta = red.rutas.find(([patron]) => patron.test(url))
    return { data: ruta ? ruta[1] : { success: true, data: [], total: 0, meta: { currentPage: 1, totalPages: 1 }, slots: [] } }
  }
  const cliente = {
    get: responder,
    post: async (url: string, cuerpo: unknown) => {
      if (/reservations$/.test(url)) red.citas.push(cuerpo)
      if (/customers$/.test(url)) return { data: { message: 'ok', customer: { id: 'c9', ...(cuerpo as object) } } }
      return responder(url)
    },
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
  useTranslation: () => ({ t: red.t, i18n: { language: 'es', changeLanguage: () => {} } }),
  Trans: () => null,
}))

import { CreateReservationForm } from '../CreateReservation'

Element.prototype.scrollIntoView = () => {}

function pintar(tipoDeNegocio: string) {
  red.venue.type = tipoDeNegocio
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <CreateReservationForm />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}
const personas = () => screen.getByRole('spinbutton') as HTMLInputElement
const elegirServicio = async () => {
  fireEvent.click(await screen.findByPlaceholderText('Buscar servicio por nombre...'))
  fireEvent.click(await screen.findByRole('option', { name: /Corte de cabello/ }))
  await screen.findByRole('button', { name: 'Cambiar' })
}

afterEach(() => cleanup())

describe('Crear cita: cuántas personas propone (D27)', () => {
  it('una estética propone 1 persona', async () => {
    pintar('BEAUTY_SALON')
    await waitFor(() => expect(personas().value).toBe('1'))
  })

  it('una estética con el corte elegido sigue en 1', async () => {
    pintar('BEAUTY_SALON')
    await elegirServicio()
    expect(personas().value).toBe('1')
  })

  it('un restaurante sin servicio (reserva de mesa) sigue proponiendo 2', async () => {
    pintar('RESTAURANT')
    await waitFor(() => expect(personas().value).toBe('2'))
  })

  it('un restaurante que agenda un servicio (el corte del video) propone 1', async () => {
    pintar('RESTAURANT')
    await elegirServicio()
    await waitFor(() => expect(personas().value).toBe('1'))
  })

  it('si la persona ya escribió cuántas son, elegir el servicio no se lo pisa', async () => {
    pintar('RESTAURANT')
    fireEvent.change(personas(), { target: { value: '4' } })
    await elegirServicio()
    expect(personas().value).toBe('4')
  })
})

/** hz:0e9fdf20:D9: la cuenta que se abre al llegar cobra el precio por cada persona; el recuadro decía el de una sola. */
describe('Crear cita: el total es el precio por las personas (D9)', () => {
  const renglon = (nombre: string) => screen.getByText(nombre).parentElement!.textContent
  const poner = (value: string) => fireEvent.change(personas(), { target: { value } })

  it('sin servicio es $0.00 aunque sean varias', async () => {
    pintar('RESTAURANT')
    await waitFor(() => expect(personas().value).toBe('2'))
    expect(renglon('Total')).toBe('Total$0.00')
  })

  it('para una persona no cambia nada; para dos cobra las dos y dice de dónde sale', async () => {
    pintar('BEAUTY_SALON')
    await elegirServicio()
    expect(renglon('Subtotal')).toBe('Subtotal$250.00')
    expect(renglon('Total')).toBe('Total$250.00')
    expect(screen.queryByText(/×/)).toBeNull()
    poner('2')
    expect(renglon('Subtotal')).toBe('Subtotal$500.00')
    expect(renglon('Total')).toBe('Total$500.00')
    expect(screen.getByText('$250.00 × 2')).toBeTruthy()
  })

  it('con «Personas» a medio escribir enseña el de una, nunca $NaN ni $0.00', async () => {
    pintar('BEAUTY_SALON')
    await elegirServicio()
    poner('')
    expect(renglon('Total')).toBe('Total$250.00')
    expect(screen.queryByText(/×/)).toBeNull()
  })
})

/** hz:0adff0ce:D7: un dato que no pasa detenía «Guardar» sin decir cuál. */
describe('Crear cita: «Guardar» dice qué falta corregir (D7)', () => {
  const submitRef = { current: null as (() => void) | null }
  const abrir = () => {
    red.citas.length = 0
    red.venue.type = 'BEAUTY_SALON'
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>
        <MemoryRouter>
          <CreateReservationForm defaultDate="2030-01-15" defaultStartTime="10:00" submitRef={submitRef} onSuccess={() => {}} />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    return screen.findByRole('button', { name: '10:00' })
  }
  const escribir = (campo: string, value: string) => fireEvent.change(screen.getByPlaceholderText(campo), { target: { value } })
  const guardar = () => act(async () => submitRef.current?.())

  it('con un correo mal escrito lo dice bajo el campo, y al corregirlo guarda', async () => {
    await abrir()
    escribir('Nombre del invitado', 'Ana')
    escribir('correo@ejemplo.com', 'ana@gmail')
    await guardar()
    expect(await screen.findByText('form.validation.emailInvalid')).toBeTruthy()
    expect(red.citas).toHaveLength(0)
    escribir('correo@ejemplo.com', 'ana@gmail.com')
    await waitFor(() => expect(screen.queryByText('form.validation.emailInvalid')).toBeNull())
    await guardar()
    await waitFor(() => expect(red.citas).toHaveLength(1))
    expect(red.citas[0]).toMatchObject({ guestName: 'Ana', guestEmail: 'ana@gmail.com' })
  })

  it('si faltan el nombre y el correo está mal, dice las dos cosas', async () => {
    await abrir()
    escribir('correo@ejemplo.com', 'ana@gmail')
    await guardar()
    expect(await screen.findByText('form.validation.guestNameRequired')).toBeTruthy()
    expect(screen.getByText('form.validation.emailInvalid')).toBeTruthy()
  })

  it('🔴 la clienta que se da de alta desde aquí queda elegida (hz:2d85d6fc:D15)', async () => {
    await abrir()
    fireEvent.click(screen.getByPlaceholderText('Buscar cliente por nombre, teléfono o email...'))
    fireEvent.click(await screen.findByText('+ Crear cliente'))
    const ventana = within(await screen.findByRole('dialog'))
    fireEvent.change(ventana.getByLabelText('form.fields.firstName *'), { target: { value: 'Rosa' } })
    fireEvent.change(ventana.getByLabelText('form.fields.lastName *'), { target: { value: 'Lirio' } })
    fireEvent.change(ventana.getByLabelText('form.fields.phone'), { target: { value: '5544102263' } })
    await waitFor(() => expect(ventana.getByRole('button', { name: 'form.buttons.create' })).toBeEnabled())
    fireEvent.click(ventana.getByRole('button', { name: 'form.buttons.create' }))

    await screen.findAllByText('Rosa Lirio')
    expect(screen.queryByRole('dialog')).toBeNull()
    await guardar()
    await waitFor(() => expect(red.citas).toHaveLength(1))
    expect(red.citas[0].customerId).toBe('c9')
  })

  it('con un cliente de la lista ya no cuenta el correo que se había escrito', async () => {
    await abrir()
    escribir('correo@ejemplo.com', 'ana@gmail')
    fireEvent.click(screen.getByPlaceholderText('Buscar cliente por nombre, teléfono o email...'))
    fireEvent.click(await screen.findByRole('option', { name: /Lupita/ }))
    await guardar()
    await waitFor(() => expect(red.citas).toHaveLength(1))
    expect(red.citas[0].customerId).toBe('c1')
    expect(red.citas[0].guestEmail).toBeUndefined()
  })

  it('sin número de personas lo dice', async () => {
    await abrir()
    escribir('Nombre del invitado', 'Ana')
    fireEvent.change(personas(), { target: { value: '' } })
    await guardar()
    expect(await screen.findByText('form.validation.partySizeMin')).toBeTruthy()
    expect(red.citas).toHaveLength(0)
  })

  it('un servicio de 10 minutos se puede agendar, y su duración se lee', async () => {
    await abrir()
    escribir('Nombre del invitado', 'Ana')
    fireEvent.click(await screen.findByPlaceholderText('Buscar servicio por nombre...'))
    fireEvent.click(await screen.findByRole('option', { name: /Retoque de ceja/ }))
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Duración' }).textContent).toBe('10 min'))
    await guardar()
    await waitFor(() => expect(red.citas).toHaveLength(1))
    expect(red.citas[0]).toMatchObject({ productId: 'p2', duration: 10 })
  })
})
