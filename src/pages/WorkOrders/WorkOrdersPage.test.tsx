// La página: quién la ve, sus pestañas, «Nuevo encargo» y a dónde lleva. La lista y el tablero son los de verdad (tienen sus pruebas); el Cotizador se finge.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import i18next from 'i18next'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import common from '@/locales/es/common.json'
import workOrders from '@/locales/es/workOrders.json'
import type { AjustesVista, FichaVista, RenglonDeLista } from '@/types/workOrder'

const srv = vi.hoisted(() => ({
  getWorkOrderSettings: vi.fn(),
  listWorkOrders: vi.fn(),
  getWorkOrderBoard: vi.fn(),
  getWorkOrderColumn: vi.fn(),
}))
const h = vi.hoisted(() => ({ sin: [] as string[] }))
vi.mock('@/services/workOrder.service', async original => ({ ...(await original<object>()), ...srv }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: (p: string) => !h.sin.includes(p), isLoading: false }) }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: { timezone: 'America/Mexico_City' } }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/demo' }) }))
vi.mock('./cotizador/CotizadorModal', () => ({
  CotizadorModal: (p: { ficha: unknown; open: boolean; onClose: () => void; onGuardada: (f: FichaVista, siguiente?: 'mandar') => void }) =>
    p.open ? (
      <div role="dialog" aria-label={p.ficha === null ? 'Cotizador nuevo' : 'Cotizador de otro'}>
        <button onClick={() => p.onGuardada({ id: 'e9' } as FichaVista)}>Arnés: guardada</button>
        <button onClick={() => p.onGuardada({ id: 'e9' } as FichaVista, 'mandar')}>Arnés: guardada y mandada</button>
        <button onClick={p.onClose}>Arnés: salir</button>
      </div>
    ) : null,
}))

import WorkOrdersPage from './WorkOrdersPage'

const AJUSTES = {
  enabled: true,
  hasLive: true,
  itemNoun: 'pieza',
  stages: [{ id: 's1', name: 'Por empezar', position: 0, pieces: 1 }],
} as AjustesVista
const MESA: RenglonDeLista = {
  id: 'e1',
  folio: 'E-0142',
  status: 'ACCEPTED',
  customerName: 'Cliente',
  title: 'Mesa',
  pieces: 1,
  ready: 0,
  promisedOn: null,
  promisedTime: null,
  total: 1000,
  changePending: false,
  when: null,
  createdAt: '2027-01-07T18:00:00.000Z',
}

function pintar(ruta = '/venues/demo/work-orders') {
  const i18n = i18next.createInstance()
  void i18n.use(initReactI18next).init({
    lng: 'es',
    defaultNS: 'common',
    interpolation: { escapeValue: false },
    resources: { es: { common, workOrders } },
  })
  const router = createMemoryRouter(
    [
      { path: '/venues/demo/work-orders', element: <WorkOrdersPage /> },
      { path: '/venues/demo/work-orders/:id', element: <p>La ficha</p> },
      { path: '/venues/demo/settings/work-orders', element: <p>Los ajustes</p> },
    ],
    { initialEntries: [ruta] },
  )
  render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retryDelay: 1 } } })}>
        <main>
          <RouterProvider router={router} />
        </main>
      </QueryClientProvider>
    </I18nextProvider>,
  )
  return { router, direccion: () => router.state.location.pathname + router.state.location.search + router.state.location.hash }
}
const boton = (name: string) => screen.getByRole('button', { name })
const pestana = (name: string) => screen.getByRole('tab', { name })
const tocarPestana = (name: string) => fireEvent.mouseDown(pestana(name), { button: 0 })

beforeEach(() => {
  h.sin = []
  srv.getWorkOrderSettings.mockResolvedValue({ available: true, ...AJUSTES })
  srv.listWorkOrders.mockImplementation(async (_v, { page, pageSize }) => ({
    items: [MESA],
    total: 1,
    page,
    pageSize,
    counts: { today: 0, tomorrow: 0, overdue: 0 },
  }))
  srv.getWorkOrderBoard.mockResolvedValue({
    columns: [
      { key: 'quoted', name: null, total: 0, cards: [] },
      {
        key: 's1',
        name: 'Por empezar',
        total: 1,
        cards: [{ ...MESA, stageName: null, workOrderId: 'e1', itemId: 'i1' }],
      },
      { key: 'ready', name: null, total: 0, cards: [] },
    ],
  })
})

afterEach(() => vi.useRealTimers())

describe('Encargos · la página', () => {
  it.each([
    ['escondida', { available: false }],
    ['una respuesta vacía', {}],
    ['una respuesta rara', '<html></html>'],
  ])('%s: «Esta página no está disponible», sin nombrarla ni pedir la lista', async (_caso, data) => {
    srv.getWorkOrderSettings.mockResolvedValue(data)
    pintar()
    expect(await screen.findByRole('heading', { name: 'Esta página no está disponible' })).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/encargo/i)
    expect(srv.listWorkOrders).not.toHaveBeenCalled()
    expect(srv.getWorkOrderBoard).not.toHaveBeenCalled()
  })

  it('mientras no se sabe si se ofrece, no dice que no está ni pide la lista', async () => {
    srv.getWorkOrderSettings.mockReturnValue(new Promise(() => undefined))
    pintar()
    expect(await screen.findByRole('status', { name: 'Cargando…' })).toBeInTheDocument()
    expect(screen.queryByText('Esta página no está disponible')).not.toBeInTheDocument()
    expect(srv.listWorkOrders).not.toHaveBeenCalled()
  })

  it('con el SERVIDOR colgado desde antes de abrirla: a los 30 s dice que no se pudo y deja reintentar', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    // A pasos: React no pinta hasta que cada uno termina.
    const pasan = async (ms: number) => {
      for (let i = 0; i < ms; i += 250) await act(() => vi.advanceTimersByTimeAsync(250))
    }
    srv.getWorkOrderSettings.mockImplementation(
      (_v: string, opciones?: { timeout?: number }) =>
        new Promise((_, no) => {
          const vencio = Object.assign(new Error('timeout'), { code: 'ECONNABORTED' })
          if (opciones?.timeout) setTimeout(() => no(vencio), opciones.timeout)
        }),
    )
    pintar()
    await pasan(29_000)
    expect(screen.getByRole('status', { name: 'Cargando…' })).toBeInTheDocument()
    await pasan(1_500)
    expect(screen.getByRole('heading', { name: 'Esta página no está disponible' })).toBeInTheDocument()
    srv.getWorkOrderSettings.mockResolvedValue({ available: true, ...AJUSTES })
    fireEvent.click(boton('Reintentar'))
    await pasan(500)
    expect(screen.getByRole('link', { name: 'E-0142' })).toBeInTheDocument()
  })

  it('abre en la lista; la pestaña vive en la dirección y conserva la búsqueda y los filtros', async () => {
    const { direccion } = pintar('/venues/demo/work-orders?view=today&q=mesa')
    expect(await screen.findByRole('heading', { level: 1, name: 'Encargos' })).toBeInTheDocument()
    expect(pestana('Lista')).toHaveAttribute('aria-selected', 'true')
    await screen.findByRole('link', { name: 'E-0142' })
    expect(srv.getWorkOrderBoard).not.toHaveBeenCalled()
    tocarPestana('Tablero')
    expect(await screen.findByRole('region', { name: 'Por empezar' })).toBeInTheDocument()
    expect(direccion()).toBe('/venues/demo/work-orders?view=today&q=mesa#tablero')
    tocarPestana('Lista')
    expect(await screen.findByRole('textbox')).toHaveValue('mesa')
    expect(direccion()).toBe('/venues/demo/work-orders?view=today&q=mesa#lista')
  })

  it('con #tablero abre el tablero; con otra cosa, la lista', async () => {
    pintar('/venues/demo/work-orders#tablero')
    expect(await screen.findByRole('region', { name: 'Por empezar' })).toBeInTheDocument()
    expect(srv.listWorkOrders).not.toHaveBeenCalled()
  })

  it('una pestaña que no existe abre la lista', async () => {
    pintar('/venues/demo/work-orders#constructor')
    expect(await screen.findByRole('link', { name: 'E-0142' })).toBeInTheDocument()
    expect(pestana('Lista')).toHaveAttribute('aria-selected', 'true')
  })

  it('al volver de una ficha queda en el mismo lugar', async () => {
    const { router, direccion } = pintar('/venues/demo/work-orders?view=today&q=mesa#lista')
    const enlace = await screen.findByRole('link', { name: 'E-0142' })
    screen.getByRole('main').scrollTop = 700
    fireEvent.click(enlace)
    expect(await screen.findByText('La ficha')).toBeInTheDocument()
    screen.getByRole('main').scrollTop = 0
    await act(() => router.navigate(-1))
    expect(direccion()).toBe('/venues/demo/work-orders?view=today&q=mesa#lista')
    expect(screen.getByRole('link', { name: 'E-0142' })).toBeInTheDocument() // sin volver a «Cargando…»
    expect(screen.getByRole('textbox')).toHaveValue('mesa')
    expect(screen.getByRole('main').scrollTop).toBe(700)
  })
})

describe('Encargos · crear', () => {
  it('«Nuevo encargo» abre el Cotizador vacío; salir lo cierra', async () => {
    pintar()
    fireEvent.click(await screen.findByRole('button', { name: 'Nuevo encargo' }))
    expect(screen.getByRole('dialog', { name: 'Cotizador nuevo' })).toBeInTheDocument()
    fireEvent.click(boton('Arnés: salir'))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('al guardarlo abre su ficha', async () => {
    const { router } = pintar()
    fireEvent.click(await screen.findByRole('button', { name: 'Nuevo encargo' }))
    fireEvent.click(boton('Arnés: guardada'))
    await waitFor(() => expect(router.state.location.pathname).toBe('/venues/demo/work-orders/e9'))
    expect(router.state.location.state).toBeNull()
  })

  it('si lo guardó y lo mandó, la ficha se entera de que falta pasarle la liga', async () => {
    const { router } = pintar()
    fireEvent.click(await screen.findByRole('button', { name: 'Nuevo encargo' }))
    fireEvent.click(boton('Arnés: guardada y mandada'))
    await waitFor(() => expect(router.state.location.pathname).toBe('/venues/demo/work-orders/e9'))
    expect(router.state.location.state).toEqual({ mandar: true })
  })

  it('sin `work-orders:manage` no se crea', async () => {
    h.sin = ['work-orders:manage']
    pintar()
    expect(await screen.findByRole('link', { name: 'E-0142' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Nuevo encargo' })).not.toBeInTheDocument()
  })

  it('apagada en la sucursal: lo que ya existe se ve, no se crea y dice dónde se prende', async () => {
    srv.getWorkOrderSettings.mockResolvedValue({ available: true, ...AJUSTES, enabled: false })
    const { router } = pintar()
    expect(await screen.findByRole('link', { name: 'E-0142' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Nuevo encargo' })).not.toBeInTheDocument()
    const aviso = within(screen.getByRole('note'))
    expect(aviso.getByText(/préndelos en Configuración › Encargos/)).toBeInTheDocument()
    fireEvent.click(aviso.getByRole('link', { name: 'Ir a Configuración' }))
    expect(router.state.location.pathname).toBe('/venues/demo/settings/work-orders')
  })

  it('apagada y alguien que ya se lo llevó todavía debe: se ve en «Por cobrar» y se llega a su ficha; crear, no', async () => {
    srv.getWorkOrderSettings.mockResolvedValue({ available: true, ...AJUSTES, enabled: false, hasLive: true })
    srv.listWorkOrders.mockImplementation(async (_v, { view, page, pageSize }) => ({
      items: view === 'owed' ? [{ ...MESA, status: 'DELIVERED', ready: 1, remaining: 500, dueOn: null }] : [],
      total: view === 'owed' ? 1 : 0,
      page,
      pageSize,
      counts: { today: 0, tomorrow: 0, overdue: 0, owed: 1 },
      owedTotal: 500,
    }))
    const { router } = pintar()
    fireEvent.click(await screen.findByRole('button', { name: 'Por cobrar 1' }))
    expect(await screen.findByText('Te deben $500.00')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Nuevo encargo' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('link', { name: 'E-0142' }))
    expect(router.state.location.pathname).toBe('/venues/demo/work-orders/e1')
  })

  it('apagada, sin permiso de configurar: lo dice sin una liga que no le abriría', async () => {
    h.sin = ['work-orders:configure']
    srv.getWorkOrderSettings.mockResolvedValue({ available: true, ...AJUSTES, enabled: false })
    pintar()
    expect(await screen.findByText(/préndelos en Configuración › Encargos/)).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Ir a Configuración' })).not.toBeInTheDocument()
  })

  it('prendida no sale ese aviso', async () => {
    pintar()
    expect(await screen.findByRole('link', { name: 'E-0142' })).toBeInTheDocument()
    expect(screen.queryByRole('note')).not.toBeInTheDocument()
  })
})
