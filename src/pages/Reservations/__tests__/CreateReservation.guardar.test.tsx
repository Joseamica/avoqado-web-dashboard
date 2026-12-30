/**
 * Crear cita con la red lenta (hz:0ce0cab8:D9 y D11). La pantalla y TanStack son de verdad; sólo se finge la red (`@/api`) y
 * quién mira.
 * - D9: tocar una hora no vuelve a preguntar por los horarios; la hora y la mesa se quedan, y la mesa que se ve es la que se guarda.
 * - D11: dos toques en «Guardar» son una reserva, y el reintento tras perder la respuesta lleva la misma llave.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Envio = { cuerpo: any; llave?: string; responder: (v: unknown) => void; fallar: (e: unknown) => void }
const red = vi.hoisted(() => ({
  venue: {
    id: 'v1',
    name: 'Mi negocio',
    slug: 'mi-negocio',
    type: 'RESTAURANT',
    organizationId: 'o1',
    role: 'OWNER',
    timezone: 'America/Mexico_City',
    currency: 'MXN',
    modules: [],
    features: [],
  },
  productos: [] as unknown[],
  equipo: [] as unknown[],
  clientes: [] as unknown[],
  modo: 'pacing' as 'pacing' | 'per_staff',
  predeterminada: 60,
  ajustes: (): Promise<unknown> => Promise.resolve(),
  quienLoHace: [] as unknown[],
  disponibilidad: (_url: string): Promise<unknown> => Promise.resolve({ slots: [] }),
  envios: [] as Envio[],
  alCrear: (_id: string, _duracion?: number) => {},
  avisos: [] as any[],
  t: (k: string, o?: unknown) =>
    k === 'form.tableCapacity'
      ? `Mesa para ${(o as { capacity: number }).capacity}`
      : typeof o === 'string'
        ? o
        : ((o as { defaultValue?: string } | undefined)?.defaultValue ?? k),
}))

vi.mock('@/api', () => {
  const leer = async (url: string) => {
    if (/reservations\/availability/.test(url)) return { data: await red.disponibilidad(url) }
    if (/venues\/v1\/products/.test(url)) return { data: red.productos }
    if (/venues\/v1\/customers/.test(url)) return { data: { data: red.clientes, meta: { currentPage: 1, totalPages: 1 } } }
    if (/products\/p1\/staff/.test(url)) return { data: { staff: red.quienLoHace } }
    if (/\/team/.test(url)) return { data: { data: red.equipo, meta: { currentPage: 1, totalPages: 1 } } }
    if (/reservations\/settings/.test(url)) {
      await red.ajustes()
      return {
        data: { scheduling: { capacityMode: red.modo, defaultDurationMin: red.predeterminada }, publicBooking: { showStaffPicker: false } },
      }
    }
    return { data: { success: true, data: [], total: 0, meta: { currentPage: 1, totalPages: 1 } } }
  }
  const cliente = {
    get: leer,
    post: (_url: string, cuerpo: unknown, config?: { headers?: Record<string, string> }) =>
      new Promise((responder, fallar) => red.envios.push({ cuerpo, llave: config?.headers?.['Idempotency-Key'], responder, fallar })),
    put: leer,
    patch: leer,
    delete: leer,
    interceptors: { request: { use() {} }, response: { use() {} } },
  }
  return {
    default: cliente,
    publicApi: cliente,
    getConnectionStatus: () => ({ isOnline: true, isServerReachable: true }),
    subscribeToConnection: () => () => {},
  }
})
// «Crear servicio» tiene sus pruebas; aquí sólo importa lo que avisa al terminar.
vi.mock('@/pages/Menu/Services/ServiceFormDialog', () => ({
  ServiceFormDialog: ({ onSuccess }: { onSuccess: (id: string, duracion?: number) => void }) => ((red.alCrear = onSuccess), null),
}))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: (aviso: unknown) => red.avisos.push(aviso) }) }))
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
vi.mock('react-i18next', async original => ({
  ...(await original<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: red.t, i18n: { language: 'es', changeLanguage: () => {} } }),
  Trans: () => null,
}))

import CreateReservation, { BotonGuardarReserva, CreateReservationForm } from '../CreateReservation'

Element.prototype.scrollIntoView = () => {}

const mesa1 = { id: 'm1', number: '1', capacity: 4 }
const hora = (utc: string, fin: string) => ({
  startsAt: `2030-01-15T${utc}:00.000Z`,
  endsAt: `2030-01-15T${fin}:00.000Z`,
  availableTables: [mesa1],
  availableStaff: [],
})
const lasDiez = hora('16:00', '17:00') // 10:00 en México
const lasOnce = hora('17:00', '18:00')

function pintar() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <CreateReservation />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  fireEvent.change(screen.getByPlaceholderText('Nombre del invitado'), { target: { value: 'Ana' } })
  return client
}
const unRato = () => act(() => new Promise(r => setTimeout(r, 20)))
const laHora = (hora: string) => screen.findByRole('button', { name: hora }, { timeout: 4000 })
const guardar = () => screen.getByTestId('guardar-reserva') as HTMLButtonElement
/** Lo que no cuadra se pregunta: sin contestar no se manda nada. */
const guardarAsi = async (aviso: RegExp) => {
  await waitFor(() => expect(guardar().disabled).toBe(false))
  fireEvent.click(guardar())
  expect((await screen.findByRole('alertdialog')).textContent).toMatch(aviso)
  expect(red.envios).toHaveLength(0)
  fireEvent.click(screen.getByRole('button', { name: 'form.saveAnywayConfirm' }))
  await waitFor(() => expect(red.envios).toHaveLength(1))
  return red.envios[0].cuerpo
}

/** La ventana «Crear cita» como la abre el Calendario. */
const ventana = (client: QueryClient, startTime: string) => {
  const submitRef = { current: null as (() => void) | null }
  return (
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <CreateReservationForm defaultDate="2030-01-15" defaultStartTime={startTime} submitRef={submitRef} />
        <BotonGuardarReserva submitRef={submitRef} />
      </MemoryRouter>
    </QueryClientProvider>
  )
}

const mesa2 = { id: 'm2', number: '2', capacity: 5 }
const conMesas = (slot: typeof lasDiez, ...mesas: (typeof mesa1)[]) => ({ ...slot, availableTables: mesas })
const elegirMesa2 = async () => {
  fireEvent.click(screen.getByRole('button', { name: /noTable/ }))
  const buscador = screen.getByPlaceholderText('form.selectTable')
  fireEvent.focus(buscador)
  fireEvent.change(buscador, { target: { value: '5' } })
  fireEvent.click(await screen.findByText('Mesa para 5'))
}

beforeEach(() => {
  // Con el reloj de verdad, «hoy a las 10:00» ya pasó o no según la hora en que corra.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2030-01-15T12:00:00.000Z') })
  red.envios.length = 0
  red.avisos.length = 0
  red.productos = []
  red.equipo = []
  red.clientes = []
  red.modo = 'pacing'
  red.predeterminada = 60
  red.ajustes = async () => {}
  red.disponibilidad = async () => ({ slots: [lasDiez, lasOnce] })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('Crear cita: la hora elegida con la red lenta (D9)', () => {
  const personas = (n: string) => fireEvent.change(screen.getByRole('spinbutton'), { target: { value: n } })
  const guardada = async () => {
    fireEvent.click(guardar())
    await waitFor(() => expect(red.envios).toHaveLength(1))
    return red.envios[0].cuerpo
  }

  it('tocar una hora no vuelve a preguntar: la hora, la mesa y los horarios siguen ahí', async () => {
    const preguntas: string[] = []
    red.disponibilidad = async url => (preguntas.push(url), { slots: [lasDiez, lasOnce] })
    pintar()
    const diez = await laHora('10:00')
    await unRato()
    const antes = preguntas.length
    fireEvent.click(diez)
    await unRato()
    expect(preguntas).toHaveLength(antes)
    expect(screen.getByRole('button', { name: '10:00' }).className).toContain('bg-primary')
    expect(screen.getByRole('button', { name: '11:00' })).toBeTruthy()
    expect((await guardada()).tableId).toBe('m1')
  })

  it('si con más personas esa hora ya no está, la hora se queda, lo dice, y se guarda sin mesa', async () => {
    red.disponibilidad = async url => ({ slots: /partySize=3/.test(url) ? [lasOnce] : [lasDiez, lasOnce] })
    pintar()
    fireEvent.click(await laHora('10:00'))
    expect(screen.queryByText('form.timeNotListed')).toBeNull()
    personas('3')
    await screen.findByText(/form.timeNotListed/)
    expect(red.avisos).toHaveLength(0)
    const cuerpo = await guardarAsi(/timeNotListed.*savedWithoutTable/)
    expect(cuerpo.startsAt).toContain('T16:00')
    expect(cuerpo.tableId).toBeUndefined()
  })

  it('si ahora son más de las que caben, pone una mesa donde sí caben', async () => {
    const grande = { id: 'm9', number: '9', capacity: 8 }
    red.disponibilidad = async url => ({
      slots: /partySize=6/.test(url) ? [{ ...lasDiez, availableTables: [grande] }] : [lasDiez, lasOnce],
    })
    pintar()
    fireEvent.click(await laHora('10:00'))
    personas('6')
    await waitFor(() => expect(screen.queryByRole('button', { name: '11:00' })).toBeNull())
    await laHora('10:00')
    expect((await guardada()).tableId).toBe('m9')
  })

  it('«Guardar» espera a que lleguen los horarios, y entonces manda la mesa que se ve', async () => {
    const grande = { id: 'm9', number: '9', capacity: 8 }
    let llegar = (_: unknown) => {}
    red.disponibilidad = url =>
      /partySize=6/.test(url) ? new Promise(listo => (llegar = listo)) : Promise.resolve({ slots: [lasDiez, lasOnce] })
    pintar()
    fireEvent.click(await laHora('10:00'))
    personas('6')
    await waitFor(() => expect(guardar().disabled).toBe(true))
    expect(guardar().textContent).toBe('form.loadingSlots')
    fireEvent.click(guardar())
    await unRato()
    expect(red.envios).toHaveLength(0)
    await act(async () => llegar({ slots: [{ ...lasDiez, availableTables: [grande] }] }))
    await waitFor(() => expect(guardar().disabled).toBe(false))
    expect((await guardada()).tableId).toBe('m9')
  })

  it('si los horarios no cargan, lo dice y se puede guardar', async () => {
    red.disponibilidad = url =>
      /partySize=6/.test(url) ? Promise.reject(new Error('Network Error')) : Promise.resolve({ slots: [lasDiez, lasOnce] })
    pintar()
    fireEvent.click(await laHora('10:00'))
    personas('6')
    await screen.findByText('form.slotsNotLoaded', undefined, { timeout: 4000 })
    await waitFor(() => expect(guardar().disabled).toBe(false))
    expect((await guardada()).startsAt).toContain('T16:00')
  })

  it('la mesa elegida a mano se queda aunque cambien los horarios', async () => {
    red.disponibilidad = async () => ({ slots: [conMesas(lasDiez, mesa1, mesa2)] })
    pintar()
    fireEvent.click(await laHora('10:00'))
    await elegirMesa2()
    personas('3')
    await unRato()
    await laHora('10:00')
    expect((await guardada()).tableId).toBe('m2')
  })

  it('si la mesa elegida a mano ya no está libre, lo dice y no pone otra por su cuenta', async () => {
    red.disponibilidad = async url => ({
      slots: [/partySize=3/.test(url) ? conMesas(lasDiez, mesa1) : conMesas(lasDiez, mesa1, mesa2)],
    })
    pintar()
    fireEvent.click(await laHora('10:00'))
    await elegirMesa2()
    personas('3')
    await screen.findByText(/form.tableNotFree/)
    expect((await guardarAsi(/tableNotFree/)).tableId).toBeUndefined()
  })

  it('«Sin mesa», elegido a mano, se queda', async () => {
    pintar()
    fireEvent.click(await laHora('10:00'))
    fireEvent.click(screen.getByRole('button', { name: /noTable/ }))
    personas('3')
    await unRato()
    await laHora('10:00')
    fireEvent.click(screen.getByRole('button', { name: '11:00' }))
    expect((await guardada()).tableId).toBeUndefined()
  })

  it('una cita que cruza la medianoche termina al día siguiente', async () => {
    red.disponibilidad = async () => ({ slots: [{ ...lasDiez, startsAt: '2030-01-16T05:30:00.000Z', endsAt: '2030-01-16T06:30:00.000Z' }] })
    pintar()
    fireEvent.click(await laHora('23:30'))
    const { startsAt, endsAt } = await guardada()
    expect(new Date(endsAt).getTime() - new Date(startsAt).getTime()).toBe(60 * 60_000)
  })

  it('al cambiar de hora conserva la mesa elegida a mano si sigue libre', async () => {
    red.disponibilidad = async () => ({ slots: [conMesas(lasDiez, mesa1, mesa2), conMesas(lasOnce, mesa1, mesa2)] })
    pintar()
    fireEvent.click(await laHora('10:00'))
    await elegirMesa2()
    fireEvent.click(screen.getByRole('button', { name: '11:00' }))
    expect((await guardada()).tableId).toBe('m2')
  })

  it('al cambiar cuántas personas son, no enseña los horarios de antes', async () => {
    red.disponibilidad = url => (/partySize=5/.test(url) ? new Promise(() => {}) : Promise.resolve({ slots: [lasDiez, lasOnce] }))
    pintar()
    await laHora('10:00')
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '5' } })
    await waitFor(() => expect(screen.queryByRole('button', { name: '10:00' })).toBeNull())
  })
})

describe('Crear cita: el masaje de un hotel no ocupa una mesa de su restaurante (hz:49549896:D1)', () => {
  const abrir = async (giro: string, type: string) => {
    red.venue.type = giro
    red.productos = [{ id: 'p1', name: 'Masaje', type, active: true, price: 100, duration: 60 }]
    pintar()
    fireEvent.click(await laHora('10:00'))
    await screen.findByText('Mesa para 4') // sin servicio es una reserva de mesa
    const buscador = screen.getByPlaceholderText('Buscar servicio por nombre...')
    fireEvent.focus(buscador)
    fireEvent.change(buscador, { target: { value: 'Masaje' } })
    fireEvent.click(await screen.findByText('Masaje'))
    await laHora('10:00')
    await waitFor(() => expect(guardar().disabled).toBe(false))
  }
  const guardada = async () => {
    fireEvent.click(guardar())
    await waitFor(() => expect(red.envios).toHaveLength(1))
    return red.envios[0].cuerpo
  }
  afterEach(() => {
    red.venue.type = 'RESTAURANT'
  })

  it.each(['APPOINTMENTS_SERVICE', 'CLASS'])('en un hotel (%s) empieza sin mesa, y así se guarda', async type => {
    await abrir('HOTEL_RESTAURANT', type)
    expect(screen.queryByText('Mesa para 4')).toBeNull()
    const cuerpo = await guardada()
    expect(cuerpo).toMatchObject({ productId: 'p1', startsAt: lasDiez.startsAt })
    expect(cuerpo.tableId).toBeUndefined()
  })

  it('RECEPCIÓN se la puede poner a mano', async () => {
    await abrir('HOTEL_RESTAURANT', 'APPOINTMENTS_SERVICE')
    const buscador = screen.getByPlaceholderText('form.selectTable')
    fireEvent.focus(buscador)
    fireEvent.click(await screen.findByText('Mesa para 4'))
    expect((await guardada()).tableId).toBe('m1')
  })

  it.each([
    ['un hotel', 'HOTEL_RESTAURANT', 'EVENT'],
    ['un hotel', 'HOTEL_RESTAURANT', 'SERVICE'],
    ['un restaurante que vende su «Reservación» como cita', 'RESTAURANT', 'APPOINTMENTS_SERVICE'],
    ['una estética, donde es la estación', 'SALON', 'APPOINTMENTS_SERVICE'],
  ])('sigue trayéndola puesta en %s (%s, %s)', async (_, giro, type) => {
    await abrir(giro, type)
    expect((await guardada()).tableId).toBe('m1')
  })
})

describe('Crear cita: la hora que se tocó en el Calendario (D9)', () => {
  const desdeElCalendario = async (
    horaTocada: string,
    duracion = 60,
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
  ) => {
    red.productos = [{ id: 'p1', name: 'Corte', type: 'APPOINTMENTS_SERVICE', active: true, price: 100, duration: duracion }]
    const submitRef = { current: null as (() => void) | null }
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <CreateReservationForm defaultDate="2030-01-15" defaultStartTime={horaTocada} submitRef={submitRef} />
          <BotonGuardarReserva submitRef={submitRef} />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    fireEvent.change(screen.getByPlaceholderText('Nombre del invitado'), { target: { value: 'Ana' } })
    await laHora('10:00')
  }
  const elegirServicio = async () => {
    const buscador = screen.getByPlaceholderText('Buscar servicio por nombre...')
    fireEvent.focus(buscador)
    fireEvent.change(buscador, { target: { value: 'Corte' } })
    fireEvent.click(await screen.findByText('Corte'))
  }

  it('se queda al elegir el servicio, con su mesa', async () => {
    await desdeElCalendario('10:00')
    await elegirServicio()
    await laHora('10:00')
    await waitFor(() => expect(screen.getByRole('button', { name: '10:00' }).className).toContain('bg-primary'))
    fireEvent.click(guardar())
    await waitFor(() => expect(red.envios).toHaveLength(1))
    expect(red.envios[0].cuerpo).toMatchObject({ startsAt: lasDiez.startsAt, productId: 'p1', tableId: 'm1' })
    expect(red.avisos).toHaveLength(0)
  })

  it('si con ese servicio no está libre, la hora se queda y lo dice', async () => {
    red.disponibilidad = async url => ({ slots: /productId=p1/.test(url) ? [lasOnce] : [lasDiez, lasOnce] })
    await desdeElCalendario('10:00')
    await elegirServicio()
    await screen.findByText(/form.timeNotListed/)
    await guardarAsi(/timeNotListed/)
    expect(red.envios[0].cuerpo).toMatchObject({ startsAt: lasDiez.startsAt, productId: 'p1' })
  })

  it('un servicio de 30 minutos, con la lista de 60 en memoria, no estorba a la hora', async () => {
    red.disponibilidad = async url => ({ slots: /duration=60/.test(url) && /productId/.test(url) ? [lasOnce] : [lasDiez, lasOnce] })
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    // La segunda cita seguida encuentra la lista de la primera en memoria.
    for (const vuelta of [1, 2]) {
      await desdeElCalendario('10:00', 30, client)
      await elegirServicio()
      await waitFor(() => expect(guardar().disabled).toBe(false))
      await waitFor(() => expect(screen.getByRole('button', { name: '10:00' }).className).toContain('bg-primary'))
      fireEvent.click(guardar())
      await waitFor(() => expect(red.envios).toHaveLength(vuelta))
      expect(red.envios[vuelta - 1].cuerpo).toMatchObject({ startsAt: lasDiez.startsAt, duration: 30, tableId: 'm1' })
      await act(async () => red.envios[vuelta - 1].responder({ data: { id: 'r1' } }))
      cleanup()
    }
  })

  it('la hora fuera de los horarios se queda al elegir el servicio', async () => {
    await desdeElCalendario('22:10')
    await elegirServicio()
    await laHora('10:00')
    await screen.findByText(/form.timeNotListed/)
    await guardarAsi(/timeNotListed/)
    expect(red.envios[0].cuerpo.startsAt).toBe('2030-01-16T04:10:00.000Z')
    expect(red.envios[0].cuerpo.tableId).toBeUndefined()
  })

  it('una hora que ya pasó es quien llegó sin cita: se dice, también que no está libre, pero no se pregunta', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2030-01-15T16:07:00.000Z') })
    try {
      red.disponibilidad = async () => ({ slots: [lasOnce] })
      red.productos = []
      const submitRef = { current: null as (() => void) | null }
      render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter>
            <CreateReservationForm defaultDate="2030-01-15" defaultStartTime="10:00" submitRef={submitRef} />
            <BotonGuardarReserva submitRef={submitRef} />
          </MemoryRouter>
        </QueryClientProvider>,
      )
      fireEvent.change(screen.getByPlaceholderText('Nombre del invitado'), { target: { value: 'Ana' } })
      await screen.findByText(/form.timePastNotListed/)
      await waitFor(() => expect(guardar().disabled).toBe(false))
      fireEvent.click(guardar())
      await waitFor(() => expect(red.envios).toHaveLength(1))
      expect(red.envios[0].cuerpo.startsAt).toBe(lasDiez.startsAt)
    } finally {
      vi.useRealTimers()
    }
  })

  // Con `includePast`, el SERVIDOR sigue mandando la hora que ya empezó con lo que hay libre en ella.
  describe('la hora empieza con la ventana abierta', () => {
    const abrir = async (preparar = () => {}) => {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date('2030-01-15T15:58:00.000Z') })
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
      await desdeElCalendario('10:00', 60, client)
      await waitFor(() => expect(guardar().disabled).toBe(false))
      vi.setSystemTime(new Date('2030-01-15T16:01:00.000Z'))
      preparar()
      await act(async () => void (await client.invalidateQueries({ queryKey: ['reservation-availability', 'v1'] })))
      await waitFor(() => expect(guardar().disabled).toBe(false))
    }
    const personas = async (cuantas: string) => {
      fireEvent.change(screen.getByRole('spinbutton'), { target: { value: cuantas } })
      await waitFor(() => expect(guardar().disabled).toBe(false))
    }
    it('la pide, conserva su mesa y lo dice; las demás que ya pasaron no se ofrecen', async () => {
      const preguntas: string[] = []
      const lasNueve = hora('15:00', '16:00')
      await abrir(() => (red.disponibilidad = async url => (preguntas.push(url), { slots: [lasNueve, lasDiez, lasOnce] })))
      expect(preguntas[0]).toContain('includePast=true')
      expect(screen.getByRole('status').textContent).toBe('form.timePast')
      expect(screen.getByRole('button', { name: '10:00' })).toBeTruthy()
      expect(screen.queryByRole('button', { name: '09:00' })).toBeNull()
      fireEvent.click(guardar())
      await waitFor(() => expect(red.envios).toHaveLength(1))
      expect(red.envios[0].cuerpo).toMatchObject({ startsAt: lasDiez.startsAt, tableId: 'm1' })
    })

    it('si no caben, dice que irá sin mesa; al regresar, la mesa vuelve', async () => {
      await abrir()
      await personas('5')
      await screen.findByText(/timePast.*savedWithoutTable/)
      await personas('2')
      await screen.findByText('form.timePast')
      fireEvent.click(guardar())
      await waitFor(() => expect(red.envios).toHaveLength(1))
      expect(red.envios[0].cuerpo.tableId).toBe('m1')
    })

    it('un rechazo que no es de la mesa la conserva', async () => {
      await abrir()
      fireEvent.click(guardar())
      await waitFor(() => expect(red.envios).toHaveLength(1))
      await act(async () => red.envios[0].fallar({ response: { status: 409, data: { message: 'El profesionista no está disponible' } } }))
      await waitFor(() => expect(guardar().disabled).toBe(false))
      fireEvent.click(guardar())
      await waitFor(() => expect(red.envios).toHaveLength(2))
      expect(red.envios[1].cuerpo.tableId).toBe('m1')
    })

    it('si la mesa se ocupó, tras el rechazo lo dice y el siguiente toque guarda sin ella', async () => {
      await abrir()
      fireEvent.click(guardar())
      await waitFor(() => expect(red.envios).toHaveLength(1))
      expect(red.envios[0].cuerpo.tableId).toBe('m1')
      red.disponibilidad = async () => ({ slots: [{ ...lasDiez, availableTables: [] }, lasOnce] })
      await act(async () => red.envios[0].fallar({ response: { status: 409, data: { message: 'Este horario ya esta reservado' } } }))
      await screen.findByText(/timePast.*savedWithoutTable/)
      await waitFor(() => expect(guardar().disabled).toBe(false))
      fireEvent.click(guardar())
      await waitFor(() => expect(red.envios).toHaveLength(2))
      expect(red.envios[1].cuerpo.tableId).toBeUndefined()
    })
  })

  it('por personal, sin servicio no pide horarios ni dice que fallaron; al elegirlo los trae y guarda', async () => {
    red.modo = 'per_staff'
    red.quienLoHace = [{ staffId: 's1', staffVenueId: 'sv1' }]
    const preguntas: string[] = []
    red.disponibilidad = async url => {
      preguntas.push(url)
      if (!/productIds=p1/.test(url)) throw { response: { status: 400 } }
      return { slots: [{ ...lasDiez, availableTables: [] }] }
    }
    red.productos = [{ id: 'p1', name: 'Corte', type: 'APPOINTMENTS_SERVICE', active: true, price: 100, duration: 60 }]
    const submitRef = { current: null as (() => void) | null }
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter>
          <CreateReservationForm defaultDate="2030-01-15" defaultStartTime="10:00" submitRef={submitRef} />
          <BotonGuardarReserva submitRef={submitRef} />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    fireEvent.change(screen.getByPlaceholderText('Nombre del invitado'), { target: { value: 'Ana' } })
    await screen.findByText('form.pickServiceFirst')
    await unRato()
    expect(preguntas).toHaveLength(0)
    expect(screen.queryByText('form.slotsNotLoaded')).toBeNull()
    await elegirServicio()
    await laHora('10:00')
    await waitFor(() => expect(guardar().disabled).toBe(false))
    fireEvent.click(guardar())
    await waitFor(() => expect(red.envios).toHaveLength(1))
    expect(red.envios[0].cuerpo).toMatchObject({ startsAt: lasDiez.startsAt, productIds: ['p1'], windowSemantics: 'base' })
  })

  it('por personal, quitar el servicio con una mesa escogida dice que irá sin mesa, no que está lleno', async () => {
    red.modo = 'per_staff'
    red.quienLoHace = [{ staffId: 's1', staffVenueId: 'sv1' }]
    red.disponibilidad = async () => ({ slots: [{ ...lasDiez, availableTables: [mesa1, mesa2] }] })
    red.productos = [{ id: 'p1', name: 'Corte', type: 'APPOINTMENTS_SERVICE', active: true, price: 100, duration: 60 }]
    render(ventana(new QueryClient({ defaultOptions: { queries: { retry: false } } }), '10:00'))
    fireEvent.change(screen.getByPlaceholderText('Nombre del invitado'), { target: { value: 'Ana' } })
    await screen.findByText('form.pickServiceFirst')
    await elegirServicio()
    await laHora('10:00')
    await elegirMesa2()
    fireEvent.click(screen.getByRole('button', { name: 'Cambiar' }))
    await guardarAsi(/saveAnywayTitle.*savedWithoutTable/)
    await waitFor(() => expect(red.envios).toHaveLength(1))
    expect(red.envios[0].cuerpo.tableId).toBeUndefined()
    expect(red.envios[0].cuerpo.allowOverCapacity).toBeFalsy()
  })

  it('con la lista vacía en un restaurante, dice que se guardará sin mesa', async () => {
    red.disponibilidad = async url => ({ slots: /productId=p1/.test(url) ? [] : [lasDiez] })
    await desdeElCalendario('10:00')
    await elegirServicio()
    await guardarAsi(/timeNotListed.*savedWithoutTable/)
  })

  it('la persona elegida se queda al elegir el servicio', async () => {
    red.equipo = [{ id: 'sv1', staffId: 's1', firstName: 'Lupita', lastName: '', active: true }]
    red.disponibilidad = async () => ({ slots: [{ ...lasDiez, availableStaff: [{ id: 's1', firstName: 'Lupita', lastName: '' }] }] })
    await desdeElCalendario('10:00')
    const buscador = screen.getByPlaceholderText('Buscar personal…')
    fireEvent.focus(buscador)
    fireEvent.change(buscador, { target: { value: 'Lup' } })
    fireEvent.click(await screen.findByText('Lupita'))
    await elegirServicio()
    await laHora('10:00')
    await waitFor(() => expect(guardar().disabled).toBe(false))
    fireEvent.click(guardar())
    await waitFor(() => expect(red.envios).toHaveLength(1))
    expect(red.envios[0].cuerpo).toMatchObject({ productId: 'p1', assignedStaffId: 's1', startsAt: lasDiez.startsAt })
  })
})

describe('Crear cita: «Guardar» con la red lenta (D11)', () => {
  const listaParaGuardar = async () => {
    pintar()
    fireEvent.click(await laHora('10:00'))
    await unRato()
  }

  it('dos toques seguidos mandan una sola reserva', async () => {
    await listaParaGuardar()
    fireEvent.click(guardar())
    fireEvent.click(guardar())
    await unRato()
    expect(red.envios).toHaveLength(1)
  })

  it('mientras guarda, el botón se apaga y lo dice; si falla, se prende otra vez', async () => {
    await listaParaGuardar()
    fireEvent.click(guardar())
    await waitFor(() => expect(guardar().disabled).toBe(true))
    expect(guardar().textContent).toContain('actions.saving')
    await act(async () => red.envios[0].fallar({ response: { status: 409, data: { message: 'La mesa ya está ocupada' } } }))
    await waitFor(() => expect(guardar().disabled).toBe(false))
    expect(red.avisos[red.avisos.length - 1].description).toBe('La mesa ya está ocupada')
  })

  it('si se pierde la respuesta, lo dice y el siguiente toque lleva la misma llave', async () => {
    await listaParaGuardar()
    fireEvent.click(guardar())
    await waitFor(() => expect(red.envios).toHaveLength(1))
    await act(async () => red.envios[0].fallar({ message: 'Network Error' }))
    expect(red.avisos[red.avisos.length - 1].title).toBe('form.saveUnknownTitle')
    await waitFor(() => expect(guardar().disabled).toBe(false))
    fireEvent.click(guardar())
    await waitFor(() => expect(red.envios).toHaveLength(2))
    expect(red.envios[0].llave).toMatch(/^[A-Za-z0-9_-]{8,64}$/)
    expect(red.envios[1].llave).toBe(red.envios[0].llave)
  })

  it('si otra persona ganó la mesa en ese momento, la lista se refresca y el siguiente toque lleva otra libre', async () => {
    const mesa2 = { id: 'm2', number: '2', capacity: 4 }
    await listaParaGuardar()
    fireEvent.click(guardar())
    await waitFor(() => expect(red.envios).toHaveLength(1))
    expect(red.envios[0].cuerpo.tableId).toBe('m1')
    red.disponibilidad = async () => ({ slots: [{ ...lasDiez, availableTables: [mesa2] }] })
    await act(async () =>
      red.envios[0].fallar({ response: { status: 409, data: { message: 'Este horario ya está reservado para esta mesa' } } }),
    )
    await waitFor(() => expect(screen.queryByRole('button', { name: '11:00' })).toBeNull())
    await waitFor(() => expect(guardar().disabled).toBe(false))
    fireEvent.click(guardar())
    await waitFor(() => expect(red.envios).toHaveLength(2))
    expect(red.envios[1].cuerpo.tableId).toBe('m2')
  })

  it('el reintento manda lo mismo aunque la primera sí haya entrado y su mesa ya salga ocupada', async () => {
    const mesa2 = { id: 'm2', number: '2', capacity: 6 }
    const client = pintar()
    fireEvent.click(await laHora('10:00'))
    await unRato()
    fireEvent.click(guardar())
    await waitFor(() => expect(red.envios).toHaveLength(1))
    await act(async () => red.envios[0].fallar({ message: 'Network Error' }))
    red.disponibilidad = async () => ({ slots: [{ ...lasDiez, availableTables: [mesa2] }] })
    await act(async () => void (await client.invalidateQueries({ queryKey: ['reservation-availability', 'v1'] })))
    await waitFor(() => expect(screen.queryByRole('button', { name: '11:00' })).toBeNull())
    await waitFor(() => expect(guardar().disabled).toBe(false))
    // La mesa que se ve es la que se mandó, no la que la lista pondría ahora, y no dice que no está libre.
    expect(screen.getByText('Mesa para 4')).toBeTruthy()
    expect(screen.queryByRole('status')).toBeNull()
    fireEvent.click(guardar())
    await waitFor(() => expect(red.envios).toHaveLength(2))
    expect(red.envios[1].cuerpo).toEqual(red.envios[0].cuerpo)
  })

  it('si se guardó sin horarios y sin red, al volver la lista enseña que va sin mesa hasta que se cambie algo', async () => {
    red.disponibilidad = () => Promise.reject(new Error('Network Error'))
    const submitRef = { current: null as (() => void) | null }
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <CreateReservationForm defaultDate="2030-01-15" defaultStartTime="10:00" submitRef={submitRef} />
          <BotonGuardarReserva submitRef={submitRef} />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    const nombre = screen.getByPlaceholderText('Nombre del invitado')
    fireEvent.change(nombre, { target: { value: 'Ana' } })
    await screen.findByText('form.slotsNotLoaded', undefined, { timeout: 4000 })
    fireEvent.click(guardar())
    await waitFor(() => expect(red.envios).toHaveLength(1))
    await act(async () => red.envios[0].fallar({ message: 'Network Error' }))
    red.disponibilidad = async () => ({ slots: [lasDiez, lasOnce] })
    await act(async () => void (await client.invalidateQueries({ queryKey: ['reservation-availability', 'v1'] })))
    await laHora('10:00')
    expect(screen.queryByText('Mesa para 4')).toBeNull()
    fireEvent.change(nombre, { target: { value: 'Ana López' } })
    expect(await screen.findByText('Mesa para 4')).toBeTruthy()
  })

  it('si cambió algo tras perder la respuesta, avisa que la primera pudo entrar', async () => {
    await listaParaGuardar()
    fireEvent.click(guardar())
    await waitFor(() => expect(red.envios).toHaveLength(1))
    await act(async () =>
      red.envios[0].fallar({
        response: { status: 409, data: { error: 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_BODY', message: 'La llave de idempotencia…' } },
      }),
    )
    expect(red.avisos[red.avisos.length - 1].title).toBe('form.saveAlreadySentTitle')
  })
})

/** hz:0adff0ce:D8: por personal, el SERVIDOR sólo acepta la duración del servicio; otra puesta a mano se rechazaba siempre. */
describe('Crear cita: por personal, «Duración» es la del servicio (D8)', () => {
  const duracion = () => screen.getByRole('combobox', { name: 'Duración' }) as HTMLButtonElement
  const cambiarA = async (minutos: string) => {
    fireEvent.keyDown(duracion(), { key: 'Enter' })
    fireEvent.click(await screen.findByRole('option', { name: minutos }))
    await waitFor(() => expect(duracion().textContent).toBe(minutos))
  }
  const elegir = async (nombre: string) => {
    const buscador = screen.getByPlaceholderText('Buscar servicio por nombre...')
    fireEvent.focus(buscador)
    fireEvent.change(buscador, { target: { value: nombre } })
    fireEvent.click(await screen.findByText(nombre))
    await laHora('10:00')
  }
  const abrir = async (modo: 'pacing' | 'per_staff', servicio: Record<string, unknown>) => {
    red.modo = modo
    red.quienLoHace = [{ staffId: 's1', staffVenueId: 'sv1' }]
    red.productos = [{ id: 'p1', name: 'Corte', type: 'APPOINTMENTS_SERVICE', active: true, price: 100, ...servicio }]
    render(ventana(new QueryClient({ defaultOptions: { queries: { retry: false } } }), '10:00'))
    fireEvent.change(screen.getByPlaceholderText('Nombre del invitado'), { target: { value: 'Ana' } })
    await waitFor(() => expect(guardar().disabled).toBe(false))
  }
  const mandada = async (vez = 1) => {
    await waitFor(() => expect(guardar().disabled).toBe(false))
    fireEvent.click(guardar())
    await waitFor(() => expect(red.envios).toHaveLength(vez))
    const { startsAt, endsAt, duration } = red.envios[vez - 1].cuerpo
    expect(new Date(endsAt).getTime() - new Date(startsAt).getTime()).toBe(duration * 60_000)
    return duration
  }

  it('enseña la del servicio, no deja cambiarla, dice por qué y guarda, aunque antes se hubiera puesto otra', async () => {
    await abrir('per_staff', { duration: 50 })
    await cambiarA('90 min')
    await elegir('Corte')
    await waitFor(() => expect(duracion().textContent).toBe('50 min'))
    expect(duracion().disabled).toBe(true)
    expect(screen.getByText('form.durationFromService')).toBeTruthy()
    expect(await mandada()).toBe(50)
  })

  it('un servicio sin duración propia lleva la predeterminada de los Ajustes, no la que se había puesto', async () => {
    red.predeterminada = 45
    await abrir('per_staff', { duration: null, durationMinutes: null })
    await cambiarA('90 min')
    await elegir('Corte')
    await waitFor(() => expect(duracion().textContent).toBe('45 min'))
    expect(duracion().disabled).toBe(true)
    expect(screen.getByText('form.durationFromSettings')).toBeTruthy()
    expect(await mandada()).toBe(45)
  })

  it('si otra persona cambió la predeterminada, tras el rechazo enseña la nueva y el siguiente toque la lleva', async () => {
    red.predeterminada = 45
    await abrir('per_staff', { duration: null })
    await elegir('Corte')
    expect(await mandada()).toBe(45)
    red.predeterminada = 30
    await act(async () => red.envios[0].fallar({ response: { status: 409, data: { code: 'APPOINTMENT_WINDOW_CHANGED', message: 'x' } } }))
    await waitFor(() => expect(duracion().textContent).toBe('30 min'))
    expect(await mandada(2)).toBe(30)
  })

  it('al quitar el servicio se puede cambiar otra vez', async () => {
    await abrir('per_staff', { duration: 30 })
    await elegir('Corte')
    await waitFor(() => expect(duracion().disabled).toBe(true))
    fireEvent.click(screen.getByRole('button', { name: 'Cambiar' }))
    await waitFor(() => expect(duracion().disabled).toBe(false))
    expect(screen.queryByText('form.durationFromService')).toBeNull()
    await cambiarA('120 min')
  })

  it('por cupo se sigue pudiendo cambiar con el servicio elegido, y se guarda la que se puso', async () => {
    await abrir('pacing', { duration: 30 })
    await elegir('Corte')
    await waitFor(() => expect(duracion().textContent).toBe('30 min'))
    await cambiarA('90 min')
    expect(screen.queryByText('form.durationFromService')).toBeNull()
    expect(await mandada()).toBe(90)
  })

  it('por personal, una clase no fija la duración', async () => {
    await abrir('per_staff', { type: 'CLASS', duration: 30 })
    const buscador = screen.getByPlaceholderText('Buscar servicio por nombre...')
    fireEvent.focus(buscador)
    fireEvent.change(buscador, { target: { value: 'Corte' } })
    fireEvent.click(await screen.findByText('Corte'))
    await waitFor(() => expect(duracion().textContent).toBe('30 min'))
    await cambiarA('90 min')
  })
})

/** hz:0adff0ce:D11: por cupo arrancaba en 60 aunque los Ajustes dijeran 2 h, y encima se podía agendar a otro cliente. */
describe('Crear cita: por cupo, «Duración» es la del servicio o la de los Ajustes (D11)', () => {
  const duracion = () => screen.getByRole('combobox', { name: 'Duración' }) as HTMLButtonElement
  const dice = (minutos: string) => waitFor(() => expect(duracion().textContent).toBe(minutos))
  const cambiarA = async (minutos: string) => {
    fireEvent.keyDown(duracion(), { key: 'Enter' })
    fireEvent.click(await screen.findByRole('option', { name: minutos }))
    await dice(minutos)
  }
  const elegir = async (nombre: string) => {
    const buscador = screen.getByPlaceholderText('Buscar servicio por nombre...')
    fireEvent.focus(buscador)
    fireEvent.change(buscador, { target: { value: nombre } })
    fireEvent.click(await screen.findByText(nombre))
  }
  const quitar = () => fireEvent.click(screen.getByRole('button', { name: 'Cambiar' }))
  const servicio = (id: string, name: string, duration: number | null, otros = {}) => ({
    ...{ id, name, duration, type: 'APPOINTMENTS_SERVICE', active: true, price: 100 },
    ...otros,
  })
  const sePuedeGuardar = () => waitFor(() => expect(guardar().disabled).toBe(false), { timeout: 4000 })
  const abrir = async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(ventana(client, '10:00'))
    fireEvent.change(screen.getByPlaceholderText('Nombre del invitado'), { target: { value: 'Ana' } })
    await screen.findByPlaceholderText('Buscar servicio por nombre...')
    await sePuedeGuardar()
    return client
  }
  const mandada = async (vez = 1) => {
    await sePuedeGuardar()
    fireEvent.click(guardar())
    await waitFor(() => expect(red.envios).toHaveLength(vez))
    const { startsAt, endsAt, duration } = red.envios[vez - 1].cuerpo
    expect(new Date(endsAt).getTime() - new Date(startsAt).getTime()).toBe(duration * 60_000)
    return duration
  }
  const pedirOtraVez = (client: QueryClient, ...queryKey: string[]) => act(() => client.invalidateQueries({ queryKey }))
  beforeEach(() => {
    red.predeterminada = 120
    red.productos = [servicio('p1', 'Corte', 90), servicio('p2', 'Tinte', null), servicio('p3', 'Barba', 30)]
  })

  it('sin servicio arranca con la de los Ajustes, pide sus horarios y la guarda', async () => {
    const preguntas: string[] = []
    red.disponibilidad = async url => (preguntas.push(url), { slots: [lasDiez, lasOnce] })
    await abrir()
    await dice('120 min')
    expect(screen.getByText('10:00 — 12:00')).toBeTruthy()
    expect(preguntas.every(url => /duration=120/.test(url))).toBe(true)
    expect(await mandada()).toBe(120)
  })

  it('un servicio sin duración lleva la de los Ajustes, aunque antes se eligiera uno de 90', async () => {
    await abrir()
    await elegir('Corte')
    await dice('90 min')
    quitar()
    await dice('120 min')
    await elegir('Tinte')
    await dice('120 min')
    expect(await mandada()).toBe(120)
  })

  it('un servicio que sólo trae `durationMinutes` lleva ésa, como el SERVIDOR', async () => {
    red.productos = [servicio('p1', 'Corte', null, { durationMinutes: 45 })]
    await abrir()
    await elegir('Corte')
    await dice('45 min')
    expect(await mandada()).toBe(45)
  })

  it('la puesta a mano se queda al volver a pedir servicios y Ajustes y al cambiar otra cosa; otro servicio manda la suya', async () => {
    const client = await abrir()
    await elegir('Corte')
    await cambiarA('45 min')
    red.productos = [servicio('p1', 'Corte', 90, { price: 150 }), servicio('p2', 'Tinte', null), servicio('p3', 'Barba', 30)]
    await pedirOtraVez(client, 'products')
    await screen.findAllByText('$150.00')
    red.predeterminada = 180
    await pedirOtraVez(client, 'reservation-settings')
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '3' } })
    await sePuedeGuardar()
    expect(duracion().textContent).toBe('45 min')
    quitar()
    await elegir('Tinte') // no tiene duración propia: no hay con qué cambiar la que puso la persona
    expect(duracion().textContent).toBe('45 min')
    quitar()
    await elegir('Barba')
    await dice('30 min')
    quitar()
    await dice('180 min') // la puesta a mano no revive
  })

  it('crear ahí mismo un servicio sin duración no borra la puesta a mano; uno que la trae, sí', async () => {
    await abrir()
    await cambiarA('45 min')
    act(() => red.alCrear('p2'))
    await screen.findByRole('button', { name: 'Cambiar' })
    await dice('45 min')
    act(() => red.alCrear('p1', 90))
    await dice('90 min')
    expect(await mandada()).toBe(90)
  })

  it('un servicio de menos de 15 min: se cambia, se regresa a la suya y se guarda', async () => {
    red.productos = [servicio('p1', 'Corte', 10)]
    await abrir()
    await elegir('Corte')
    await cambiarA('30 min')
    await cambiarA('10 min')
    expect(await mandada()).toBe(10)
  })

  it('una predeterminada que no es de las de siempre se puede volver a elegir después de cambiarla', async () => {
    red.predeterminada = 240
    await abrir()
    await dice('240 min')
    await cambiarA('180 min')
    await cambiarA('240 min')
    expect(await mandada()).toBe(240)
  })

  it('si los Ajustes tardan no se puede guardar, y no pisan la que ya se puso a mano, ni siquiera la de 60', async () => {
    let llegar = () => {}
    red.ajustes = () => new Promise<void>(listo => (llegar = listo))
    render(ventana(new QueryClient({ defaultOptions: { queries: { retry: false } } }), '10:00'))
    fireEvent.change(screen.getByPlaceholderText('Nombre del invitado'), { target: { value: 'Ana' } })
    expect(guardar().disabled).toBe(true)
    await cambiarA('90 min')
    await cambiarA('60 min')
    await act(async () => llegar())
    await sePuedeGuardar()
    expect(await mandada()).toBe(60)
  })

  it('si los Ajustes no cargan se guarda con 60, la que se ve', async () => {
    red.ajustes = () => Promise.reject(new Error('Network Error'))
    await abrir()
    await dice('60 min')
    expect(await mandada()).toBe(60)
  })

  it('tras perder la respuesta, otros Ajustes no cambian lo que se ve ni lo que se reenvía; al cambiar algo, sí', async () => {
    const client = await abrir()
    expect(await mandada()).toBe(120)
    await act(async () => red.envios[0].fallar({ message: 'Network Error' }))
    red.predeterminada = 45
    await pedirOtraVez(client, 'reservation-settings')
    await sePuedeGuardar()
    expect(duracion().textContent).toBe('120 min')
    expect(await mandada(2)).toBe(120)
    expect(red.envios[1]).toMatchObject({ cuerpo: red.envios[0].cuerpo, llave: red.envios[0].llave })
    await act(async () => red.envios[1].fallar({ message: 'Network Error' }))
    await cambiarA('60 min')
    expect(await mandada(3)).toBe(60)
  })

  it('una clase sin duración sigue en 60: los Ajustes son de los servicios', async () => {
    red.productos = [servicio('p1', 'Yoga', null, { type: 'CLASS' })]
    await abrir()
    await elegir('Yoga')
    await dice('60 min')
  })

  it('por personal, sin servicio sigue en 60', async () => {
    red.modo = 'per_staff'
    await abrir()
    await dice('60 min')
  })
})

describe('Crear cita con un cliente de contacto oculto (hz:e255fb63:D1)', () => {
  it('🔴 en la lista dice que está oculto y si se repite el nombre; se agenda con su ficha y no pide teléfono', async () => {
    red.clientes = [
      {
        id: 'c1',
        firstName: 'Rosa',
        lastName: 'Lirio',
        phone: null,
        email: null,
        contactoOculto: { telefono: true, correo: false },
        nombreRepetido: true,
      },
    ]
    pintar()
    fireEvent.click(await laHora('10:00'))
    const buscador = screen
      .getAllByRole('combobox')
      .find(
        c => c.tagName === 'INPUT' && !(c as HTMLInputElement).disabled && /cliente|customer/i.test((c as HTMLInputElement).placeholder),
      )!
    fireEvent.focus(buscador)
    const opcion = (await screen.findByText('contactoOculto.nombreRepetido')).closest<HTMLElement>('[role="option"]')!
    expect(opcion).toHaveTextContent('Rosa Lirio - contactoOculto.telefono')
    fireEvent.click(opcion)
    await waitFor(() => expect(guardar().disabled).toBe(false))
    fireEvent.click(guardar())
    await waitFor(() => expect(red.envios).toHaveLength(1))
    expect(red.envios[0].cuerpo).toMatchObject({ customerId: 'c1' })
    expect(red.envios[0].cuerpo.guestPhone).toBeUndefined()
  })
})
