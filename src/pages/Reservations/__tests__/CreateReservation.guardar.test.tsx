/**
 * Crear cita con la red lenta (hz:0ce0cab8:D9 y D11). La pantalla y TanStack son de verdad; sólo se finge la red (`@/api`) y
 * quién mira.
 * - D9: al tocar una hora se vuelve a pedir la disponibilidad con esa mesa; mientras llega, la hora y la mesa se quedan.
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
  disponibilidad: (_url: string): Promise<unknown> => Promise.resolve({ slots: [] }),
  envios: [] as Envio[],
  avisos: [] as any[],
  t: (k: string, o?: unknown) => (typeof o === 'string' ? o : ((o as { defaultValue?: string } | undefined)?.defaultValue ?? k)),
}))

vi.mock('@/api', () => {
  const leer = async (url: string) => {
    if (/reservations\/availability/.test(url)) return { data: await red.disponibilidad(url) }
    if (/venues\/v1\/products/.test(url)) return { data: [] }
    if (/reservations\/settings/.test(url))
      return { data: { scheduling: { capacityMode: 'pacing' }, publicBooking: { showStaffPicker: false } } }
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

import CreateReservation from '../CreateReservation'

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
}
const unRato = () => act(() => new Promise(r => setTimeout(r, 20)))
const guardar = () => screen.getByTestId('guardar-reserva') as HTMLButtonElement

beforeEach(() => {
  red.envios.length = 0
  red.avisos.length = 0
  red.disponibilidad = async () => ({ slots: [lasDiez, lasOnce] })
})
afterEach(() => cleanup())

describe('Crear cita: la hora elegida con la red lenta (D9)', () => {
  /** La disponibilidad de la mesa elegida se queda esperando hasta que la prueba la suelta. */
  const conMesaLenta = () => {
    let soltar!: (v: unknown) => void
    const pendiente = new Promise(r => (soltar = r))
    red.disponibilidad = url => (/tableId=m1/.test(url) ? pendiente : Promise.resolve({ slots: [lasDiez, lasOnce] }))
    return soltar
  }

  it('mientras llega la respuesta, la hora, la mesa y los horarios siguen ahí', async () => {
    const soltar = conMesaLenta()
    pintar()
    fireEvent.click(await screen.findByRole('button', { name: '10:00' }))
    await unRato()
    expect(screen.getByRole('button', { name: '10:00' }).className).toContain('bg-primary')
    expect(screen.getByRole('button', { name: '11:00' })).toBeTruthy()
    soltar({ slots: [lasDiez] })
    await unRato()
    fireEvent.click(guardar())
    await waitFor(() => expect(red.envios).toHaveLength(1))
    expect(red.envios[0].cuerpo.tableId).toBe('m1')
  })

  it('si la respuesta dice que esa hora ya se ocupó, sí se quita', async () => {
    const soltar = conMesaLenta()
    pintar()
    fireEvent.click(await screen.findByRole('button', { name: '10:00' }))
    await unRato()
    soltar({ slots: [lasOnce] })
    await waitFor(() => expect(screen.queryByRole('button', { name: '10:00' })).toBeNull())
    fireEvent.click(guardar())
    await waitFor(() => expect(red.envios).toHaveLength(1))
    expect(red.envios[0].cuerpo.tableId).toBeUndefined()
  })

  it('al cambiar cuántas personas son, no enseña los horarios de antes', async () => {
    red.disponibilidad = url => (/partySize=5/.test(url) ? new Promise(() => {}) : Promise.resolve({ slots: [lasDiez, lasOnce] }))
    pintar()
    await screen.findByRole('button', { name: '10:00' })
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '5' } })
    await waitFor(() => expect(screen.queryByRole('button', { name: '10:00' })).toBeNull())
  })
})

describe('Crear cita: «Guardar» con la red lenta (D11)', () => {
  const listaParaGuardar = async () => {
    pintar()
    fireEvent.click(await screen.findByRole('button', { name: '10:00' }))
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
    expect(red.avisos.at(-1).description).toBe('La mesa ya está ocupada')
  })

  it('si se pierde la respuesta, lo dice y el siguiente toque lleva la misma llave', async () => {
    await listaParaGuardar()
    fireEvent.click(guardar())
    await waitFor(() => expect(red.envios).toHaveLength(1))
    await act(async () => red.envios[0].fallar({ message: 'Network Error' }))
    expect(red.avisos.at(-1).title).toBe('form.saveUnknownTitle')
    await waitFor(() => expect(guardar().disabled).toBe(false))
    fireEvent.click(guardar())
    await waitFor(() => expect(red.envios).toHaveLength(2))
    expect(red.envios[0].llave).toMatch(/^[A-Za-z0-9_-]{8,64}$/)
    expect(red.envios[1].llave).toBe(red.envios[0].llave)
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
    expect(red.avisos.at(-1).title).toBe('form.saveAlreadySentTitle')
  })
})
