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
  modo: 'pacing' as 'pacing' | 'per_staff',
  predeterminada: 60,
  quienLoHace: [] as unknown[],
  disponibilidad: (_url: string): Promise<unknown> => Promise.resolve({ slots: [] }),
  envios: [] as Envio[],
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
    if (/products\/p1\/staff/.test(url)) return { data: { staff: red.quienLoHace } }
    if (/\/team/.test(url)) return { data: { data: red.equipo, meta: { currentPage: 1, totalPages: 1 } } }
    if (/reservations\/settings/.test(url))
      return {
        data: { scheduling: { capacityMode: red.modo, defaultDurationMin: red.predeterminada }, publicBooking: { showStaffPicker: false } },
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
  red.envios.length = 0
  red.avisos.length = 0
  red.productos = []
  red.equipo = []
  red.modo = 'pacing'
  red.predeterminada = 60
  red.disponibilidad = async () => ({ slots: [lasDiez, lasOnce] })
})
afterEach(() => cleanup())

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

  it('una hora que ya pasó es quien llegó sin cita: se dice, pero no se pregunta', async () => {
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
      await screen.findByText(/form.timePast/)
      await waitFor(() => expect(guardar().disabled).toBe(false))
      fireEvent.click(guardar())
      await waitFor(() => expect(red.envios).toHaveLength(1))
      expect(red.envios[0].cuerpo.startsAt).toBe(lasDiez.startsAt)
    } finally {
      vi.useRealTimers()
    }
  })

  it('si la hora llega con la ventana abierta, la hora y su mesa se quedan', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2030-01-15T15:58:00.000Z') })
    try {
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
      await desdeElCalendario('10:00', 60, client)
      await waitFor(() => expect(guardar().disabled).toBe(false))
      vi.setSystemTime(new Date('2030-01-15T16:01:00.000Z'))
      red.disponibilidad = async () => ({ slots: [{ ...lasOnce, availableTables: [] }] })
      await act(async () => void (await client.invalidateQueries({ queryKey: ['reservation-availability', 'v1'] })))
      await waitFor(() => expect(guardar().disabled).toBe(false))
      expect(screen.getByRole('status').textContent).toBe('form.timePast')
      fireEvent.click(guardar())
      await waitFor(() => expect(red.envios).toHaveLength(1))
      expect(red.envios[0].cuerpo).toMatchObject({ startsAt: lasDiez.startsAt, tableId: 'm1' })
    } finally {
      vi.useRealTimers()
    }
  })

  it('la hora que llega conserva su mesa aunque entre medio se haya buscado otra cosa', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2030-01-15T15:58:00.000Z') })
    try {
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
      await desdeElCalendario('10:00', 60, client)
      const personas = screen.getByRole('spinbutton')
      const antes = (personas as HTMLInputElement).value
      // Otra búsqueda llega al final, y luego se regresa a la primera con la hora ya empezada.
      fireEvent.change(personas, { target: { value: '4' } })
      await waitFor(() => expect(guardar().disabled).toBe(false))
      vi.setSystemTime(new Date('2030-01-15T16:01:00.000Z'))
      red.disponibilidad = async () => ({ slots: [lasOnce] })
      fireEvent.change(personas, { target: { value: antes } })
      await act(async () => void (await client.invalidateQueries({ queryKey: ['reservation-availability', 'v1'] })))
      await waitFor(() => expect(guardar().disabled).toBe(false))
      expect(screen.getByRole('status').textContent).toBe('form.timePast')
      fireEvent.click(guardar())
      await waitFor(() => expect(red.envios).toHaveLength(1))
      expect(red.envios[0].cuerpo.tableId).toBe('m1')
    } finally {
      vi.useRealTimers()
    }
  })

  it('la hora que ya empezó conserva su mesa al cambiar cuántos vienen; si no caben, lo dice', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2030-01-15T15:58:00.000Z') })
    try {
      await desdeElCalendario('10:00')
      await waitFor(() => expect(guardar().disabled).toBe(false))
      vi.setSystemTime(new Date('2030-01-15T16:01:00.000Z'))
      red.disponibilidad = async () => ({ slots: [lasOnce] })
      const personas = screen.getByRole('spinbutton')
      fireEvent.change(personas, { target: { value: '3' } })
      await waitFor(() => expect(guardar().disabled).toBe(false))
      expect(screen.getByText('Mesa para 4')).toBeTruthy()
      fireEvent.change(personas, { target: { value: '5' } })
      await screen.findByText(/timePast.*savedWithoutTable/)
      fireEvent.change(personas, { target: { value: '4' } })
      await waitFor(() => expect(guardar().disabled).toBe(false))
      fireEvent.click(guardar())
      await waitFor(() => expect(red.envios).toHaveLength(1))
      expect(red.envios[0].cuerpo.tableId).toBe('m1')
    } finally {
      vi.useRealTimers()
    }
  })

  it('una hora que ya pasó no hereda la mesa de otra ventana: se dice, y se guarda sin ella', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2030-01-15T15:58:00.000Z') })
    try {
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
      await desdeElCalendario('10:00', 60, client)
      cleanup()
      vi.setSystemTime(new Date('2030-01-15T16:02:00.000Z'))
      red.disponibilidad = async () => ({ slots: [lasOnce] })
      render(ventana(client, '10:00'))
      fireEvent.change(screen.getByPlaceholderText('Nombre del invitado'), { target: { value: 'Luis' } })
      await screen.findByText(/timePast/)
      await waitFor(() => expect(guardar().disabled).toBe(false))
      fireEvent.click(guardar())
      await waitFor(() => expect(red.envios).toHaveLength(1))
      expect(red.envios[0].cuerpo.tableId).toBeUndefined()
    } finally {
      vi.useRealTimers()
    }
  })

  it('si la mesa de la hora que ya empezó se ocupó, tras el rechazo se suelta y el siguiente toque guarda', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2030-01-15T15:58:00.000Z') })
    try {
      await desdeElCalendario('10:00')
      await waitFor(() => expect(guardar().disabled).toBe(false))
      vi.setSystemTime(new Date('2030-01-15T16:01:00.000Z'))
      red.disponibilidad = async () => ({ slots: [lasOnce] })
      fireEvent.click(guardar())
      await waitFor(() => expect(red.envios).toHaveLength(1))
      expect(red.envios[0].cuerpo.tableId).toBe('m1')
      await act(async () => red.envios[0].fallar({ response: { status: 409, data: { message: 'Este horario ya esta reservado' } } }))
      await screen.findByText(/timePast.*savedWithoutTable/)
      await waitFor(() => expect(guardar().disabled).toBe(false))
      fireEvent.click(guardar())
      await waitFor(() => expect(red.envios).toHaveLength(2))
      expect(red.envios[1].cuerpo.tableId).toBeUndefined()
    } finally {
      vi.useRealTimers()
    }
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
