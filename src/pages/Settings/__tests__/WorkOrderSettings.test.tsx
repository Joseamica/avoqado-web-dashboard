// Configuración › Encargos. La página, el menú de Configuración, los hooks y el servicio son los de verdad; se fingen la sesión, los permisos
// y la API, con respuestas del contrato. Textos reales de es/.
import { createContext, useContext, type ReactNode } from 'react'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import i18next from 'i18next'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import cfdi from '@/locales/es/cfdi.json'
import common from '@/locales/es/common.json'
import settings from '@/locales/es/settings.json'
import workOrders from '@/locales/es/workOrders.json'
import { useEncargosEnElMenu, workOrderKeys } from '@/hooks/use-work-orders'
import type { AjustesVista, Plantilla, RespuestaDeAjustes } from '@/types/workOrder'
import { simularAnimacionDeSalida } from '@/test/animacionDeSalida'

const URL = '/api/v1/dashboard/venues/v1/work-orders/settings'
const api = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn() }))
const toast = vi.hoisted(() => vi.fn())
const h = vi.hoisted(() => ({ denied: '' as string, factura: false, moduleWL: false, venue: { id: 'v1', name: 'Centro' } }))
vi.mock('@/api', () => ({ default: api }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/hooks/use-access', () => ({
  useAccess: () => ({
    can: (p: string) => p !== h.denied,
    role: 'OWNER',
    isLoading: false,
    isWhiteLabelEnabled: false,
    canFeature: () => true,
  }),
}))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venue: h.venue, venueId: h.venue.id, fullBasePath: '/venues/demo' }),
}))
vi.mock('@/hooks/use-tier-feature-access', () => ({
  useVenueTier: () => ({ hasFeatureAccess: () => true }),
  useTierFeatureAccess: () => ({ hasAccess: h.factura }),
}))
vi.mock('@/hooks/useWhiteLabelConfig', () => ({ useWhiteLabelConfig: () => ({ isWhiteLabelEnabled: h.moduleWL }) }))
vi.mock('@/pages/Settings/Billing/pestanasDeFacturacion', () => ({ usePestanasDeFacturacion: () => ({ pestanas: [] }) }))

import SettingsLayout from '../SettingsLayout'
import WorkOrderSettings from '../WorkOrderSettings'

const privados = (...labels: string[]) => labels.map(label => ({ label, visibleToCustomer: false }))
const presets: Plantilla[] = [
  { key: 'general', itemNoun: 'pieza', stages: ['Por empezar', 'En proceso', 'Terminado'], fields: privados('Medidas', 'Color') },
  {
    key: 'jewelry',
    itemNoun: 'pieza',
    stages: ['Diseño', 'Material', 'En taller', 'Acabado'],
    fields: privados('Talla', 'Metal', 'Piedra'),
  },
  { key: 'bakery', itemNoun: 'pastel', stages: ['Por hornear', 'Horneado', 'Decorado'], fields: privados('Personas', 'Sabor') },
  { key: 'auto', itemNoun: 'vehículo', stages: ['Por revisar', 'En reparación', 'Prueba'], fields: privados('Placas') },
]
/** Como la contesta el SERVIDOR cuando nadie la ha guardado: sin etapas y con versión 0. */
const DE_FABRICA: AjustesVista = {
  configured: false,
  enabled: false,
  hasLive: false,
  version: 0,
  preset: 'general',
  itemNoun: 'pieza',
  depositPercent: 50,
  markupPercent: 30,
  validityDays: 7,
  ivaTratamiento: 'IVA_16',
  terms: null,
  howToPay: null,
  contactPhone: null,
  satProductKey: null,
  satUnitKey: null,
  fields: [
    { key: 'medidas', label: 'Medidas', visibleToCustomer: false },
    { key: 'color', label: 'Color', visibleToCustomer: false },
  ],
  stages: [],
  presets,
}
const GUARDADOS: AjustesVista = {
  ...DE_FABRICA,
  configured: true,
  enabled: true,
  version: 3,
  terms: 'Sin cambios después de aprobar.',
  contactPhone: '+525512345678',
  satProductKey: '54101600',
  satUnitKey: 'H87',
  stages: [
    { id: 'e1', name: 'Por empezar', position: 0, pieces: 0 },
    { id: 'e2', name: 'En taller', position: 1, pieces: 3 },
    { id: 'e3', name: 'Acabado', position: 2, pieces: 1 },
  ],
}
const con = (cambio: Partial<AjustesVista> = {}, base = GUARDADOS): RespuestaDeAjustes => ({ available: true, ...base, ...cambio })

const enElMenu = () => screen.getByTestId('en-el-menu').textContent
function Menu() {
  return <p data-testid="en-el-menu">{String(useEncargosEnElMenu('v1').enElMenu)}</p>
}
const LaPantalla = createContext<ReactNode>(null)
const Aqui = () => useContext(LaPantalla)
let cliente: QueryClient
/** Las direcciones del panel: ésta, y a donde uno se va. */
let router: ReturnType<typeof createMemoryRouter>
/** Devuelve cómo cambiar la pantalla de golpe: el menú se queda y lo demás cambia, como al pasar a otra sucursal. */
function pintar(ui = <WorkOrderSettings />) {
  const i18n = i18next.createInstance()
  void i18n.use(initReactI18next).init({
    lng: 'es',
    defaultNS: 'common',
    interpolation: { escapeValue: false },
    resources: { es: { cfdi, common, settings, workOrders } },
  })
  cliente = new QueryClient({ defaultOptions: { queries: { retryDelay: 1 } } })
  router = createMemoryRouter([
    { path: '/', element: <Aqui /> },
    { path: '/ventas', element: <p>Ventas</p> },
  ])
  const panel = (pantalla: ReactNode) => (
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={cliente}>
        <LaPantalla.Provider value={pantalla}>
          <RouterProvider router={router} />
        </LaPantalla.Provider>
        <Menu />
      </QueryClientProvider>
    </I18nextProvider>
  )
  const { rerender } = render(panel(ui))
  return (otra: ReactNode) => rerender(panel(otra))
}
async function abrir(respuesta: unknown = con()) {
  api.get.mockResolvedValue({ data: respuesta })
  const ir = pintar()
  await screen.findByLabelText('Etapa 1')
  return ir
}
const escribir = (etiqueta: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(etiqueta), { target: { value } })
const boton = (name: string | RegExp) => screen.getByRole('button', { name })
const guardar = () => fireEvent.click(boton(/^Guard/))
const etapas = () => screen.getAllByLabelText(/^Etapa \d+$/).map(i => (i as HTMLInputElement).value)
const datos = () => screen.queryAllByLabelText(/^Dato \d+$/).map(i => (i as HTMLInputElement).value)
/** La página es larga: lo que explica por qué no se puede guardar va en la barra fija, junto al botón. */
const barra = () => within(document.querySelector<HTMLElement>('[data-tour="work-orders-settings-bar"]')!)
const loMandado = () => api.put.mock.lastCall![1]

beforeEach(() => {
  h.denied = ''
  h.factura = false
  h.moduleWL = false
  h.venue = { id: 'v1', name: 'Centro' }
  api.put.mockImplementation((_url: string, body: { enabled: boolean; expectedVersion: number }) =>
    Promise.resolve({ data: con({ enabled: body.enabled, version: body.expectedVersion + 1 }) }),
  )
})

describe('Configuración · la entrada «Encargos»', () => {
  const entrada = () => document.querySelector('[data-tour="settings-nav-work-orders"]')
  async function hub(respuesta: () => Promise<unknown>) {
    api.get.mockImplementation(respuesta)
    pintar(<SettingsLayout />)
    if (h.denied !== 'work-orders:read') {
      await waitFor(() => expect(cliente.getQueryState(workOrderKeys.settings('v1'))?.status).toMatch(/success|error/))
    }
  }

  it.each([
    ['escondida', () => Promise.resolve({ data: { available: false } })],
    ['una respuesta vacía', () => Promise.resolve({ data: {} })],
    ['el SERVIDOR caído', () => Promise.reject({ response: { status: 500 } })],
  ])('%s: no sale, y lo demás sigue igual', async (_caso, respuesta) => {
    await hub(respuesta)
    expect(entrada()).toBeNull()
    expect(document.querySelector('[data-tour="settings-nav-notifications"]')).not.toBeNull()
  })

  it('se ofrece: sale aunque esté apagada', async () => {
    await hub(() => Promise.resolve({ data: con({}, DE_FABRICA) }))
    await waitFor(() => expect(entrada()).toHaveTextContent('Encargos'))
  })

  it.each(['work-orders:configure', 'work-orders:read'])('sin %s no sale', async permiso => {
    h.denied = permiso
    await hub(() => Promise.resolve({ data: con() }))
    expect(entrada()).toBeNull()
  })

  it('en marca blanca no sale, igual que en el menú', async () => {
    h.moduleWL = true
    await hub(() => Promise.resolve({ data: con() }))
    expect(entrada()).toBeNull()
  })
})

describe('Configuración › Encargos', () => {
  it('se lee como cualquier pantalla: lo que el menú leyó de fondo no le quita el reintento ni «Servidor no disponible»', async () => {
    api.get.mockRejectedValueOnce(new Error('Network Error'))
    const ir = pintar(<p>Ventas</p>)
    await waitFor(() => expect(cliente.getQueryState(workOrderKeys.settings('v1'))?.status).toBe('error'))
    expect(api.get.mock.calls).toEqual([[URL, { deFondo: true, timeout: 30_000 }]])
    api.get.mockResolvedValue({ data: con() })
    ir(<WorkOrderSettings />)
    await screen.findByLabelText('Etapa 1')
    expect(api.get.mock.calls.slice(1)).toEqual([[URL, { timeout: 30_000 }]])
  })

  it('nunca configurada: explica qué es, trae las etapas de la plantilla y prenderla manda todo y la pone en el menú', async () => {
    await abrir(con({}, DE_FABRICA))
    expect(screen.getByText(workOrders.settings.description)).toBeInTheDocument()
    expect(etapas()).toEqual(['Por empezar', 'En proceso', 'Terminado'])
    expect(boton('Guardar')).toBeDisabled()
    expect(enElMenu()).toBe('false')

    fireEvent.click(screen.getByRole('switch', { name: 'Usar Encargos en esta sucursal' }))
    guardar()
    await waitFor(() => expect(enElMenu()).toBe('true'))
    expect(api.put).toHaveBeenCalledWith(URL, {
      enabled: true,
      preset: 'general',
      itemNoun: 'pieza',
      depositPercent: 50,
      markupPercent: 30,
      validityDays: 7,
      ivaTratamiento: 'IVA_16',
      terms: null,
      howToPay: null,
      contactPhone: null,
      satProductKey: null,
      satUnitKey: null,
      fields: [
        { key: 'medidas', label: 'Medidas', visibleToCustomer: false },
        { key: 'color', label: 'Color', visibleToCustomer: false },
      ],
      stages: [{ name: 'Por empezar' }, { name: 'En proceso' }, { name: 'Terminado' }],
      expectedVersion: 0,
    })
    expect(toast).toHaveBeenCalledWith({ title: workOrders.settings.saved })
    await waitFor(() => expect(boton('Guardar')).toBeDisabled())
  })

  it('su pie lleva la marca que manda los avisos arriba: abajo tapaban «Guardar»', async () => {
    await abrir()
    expect(boton('Guardar').closest('[data-pie-pegado]')).toHaveClass('sticky', 'bottom-0')
  })

  it('conserva lo que no se tocó (también las claves del SAT que este negocio no ve) y manda cada etapa con su id, en orden', async () => {
    await abrir()
    escribir('Anticipo (%)', '33.5')
    escribir('Etapa 2', 'Taller')
    fireEvent.click(boton('Subir «Taller»'))
    fireEvent.click(boton('Agregar etapa'))
    escribir('Etapa 4', '  Entrega  ')
    fireEvent.click(boton('Agregar dato'))
    escribir('Dato 3', 'Grabado')
    fireEvent.click(screen.getByRole('switch', { name: 'Tu cliente ve «Grabado»' }))
    guardar()
    await waitFor(() => expect(api.put).toHaveBeenCalled())
    expect(loMandado()).toMatchObject({
      depositPercent: 33.5,
      contactPhone: '+525512345678',
      satProductKey: '54101600',
      satUnitKey: 'H87',
      expectedVersion: 3,
      stages: [{ id: 'e2', name: 'Taller' }, { id: 'e1', name: 'Por empezar' }, { id: 'e3', name: 'Acabado' }, { name: 'Entrega' }],
    })
    expect(loMandado().fields[2]).toEqual({ label: 'Grabado', visibleToCustomer: true })
  })

  it('dos toques seguidos en «Guardar» mandan una sola petición, y mientras tanto no se edita', async () => {
    let contestar: (r: unknown) => void
    api.put.mockImplementation(() => new Promise(r => (contestar = r)))
    await abrir()
    escribir('Anticipo (%)', '40')
    act(() => {
      boton('Guardar').click()
      boton('Guardar').click()
    })
    await waitFor(() => expect(boton('Guardando…')).toBeDisabled())
    expect(screen.getByLabelText('Etapa 1')).toBeDisabled()
    act(() => contestar({ data: con({ depositPercent: 40, version: 4 }) }))
    await waitFor(() => expect(boton('Guardar')).toBeDisabled())
    expect(api.put).toHaveBeenCalledTimes(1)
    expect(screen.queryByText(workOrders.settings.conflict)).not.toBeInTheDocument()
  })

  describe('alguien más los cambió', () => {
    const AVISO = 'Alguien más cambió estos ajustes. Recarga para ver lo último.'
    const choque = {
      response: {
        status: 409,
        data: { code: 'WORK_ORDER_SETTINGS_CHANGED', message: 'Alguien más cambió esta configuración. Recarga la página.' },
      },
    }

    it('409: deja lo escrito, lo dice con el texto del panel y «Recargar» trae lo último', async () => {
      await abrir()
      api.put.mockRejectedValue(choque)
      api.get.mockResolvedValue({ data: con({ version: 4, depositPercent: 25 }) })
      escribir('Condiciones', 'Lo que escribí')
      guardar()
      expect(await screen.findByText(AVISO)).toBeInTheDocument()
      expect(barra().getByText(AVISO)).toBeInTheDocument()
      expect(screen.getByLabelText('Condiciones')).toHaveValue('Lo que escribí')
      expect(screen.getByLabelText('Anticipo (%)')).toHaveValue('50')
      expect(boton('Guardar')).toBeDisabled()
      expect(toast).not.toHaveBeenCalled()

      fireEvent.click(boton('Recargar'))
      await waitFor(() => expect(screen.getByLabelText('Anticipo (%)')).toHaveValue('25'))
      expect(screen.getByLabelText('Condiciones')).toHaveValue('Sin cambios después de aprobar.')
      expect(screen.queryByText(AVISO)).not.toBeInTheDocument()
    })

    it('una relectura no pisa lo escrito ni deja guardar encima de lo ajeno; sin nada escrito, sí se pone al día', async () => {
      await abrir()
      act(() => void cliente.setQueryData(workOrderKeys.settings('v1'), con({ version: 4, depositPercent: 25 })))
      await waitFor(() => expect(screen.getByLabelText('Anticipo (%)')).toHaveValue('25'))
      escribir('Condiciones', 'Lo que escribí')
      act(() => void cliente.setQueryData(workOrderKeys.settings('v1'), con({ version: 5, depositPercent: 60 })))
      expect(await screen.findByText(AVISO)).toBeInTheDocument()
      expect(screen.getByLabelText('Condiciones')).toHaveValue('Lo que escribí')
      expect(boton('Guardar')).toBeDisabled()
    })
  })

  it('una lectura de antes que llega tarde ni regresa lo guardado ni manda su versión', async () => {
    await abrir()
    act(() => void cliente.setQueryData(workOrderKeys.settings('v1'), con({ version: 2, depositPercent: 10, enabled: false })))
    await waitFor(() => expect(enElMenu()).toBe('false')) // ya llegó a la pantalla
    expect(screen.getByLabelText('Anticipo (%)')).toHaveValue('50')
    escribir('Anticipo (%)', '40')
    guardar()
    await waitFor(() => expect(loMandado()).toMatchObject({ expectedVersion: 3, depositPercent: 40 }))
  })

  it('un rechazo se dice junto al botón, con su motivo, y deja lo escrito; sin respuesta no dice que falló', async () => {
    await abrir()
    escribir('Condiciones', 'Lo que escribí')
    api.put.mockRejectedValueOnce({ response: { status: 400, data: { message: 'Uno de los datos ya no existe. Recarga la página.' } } })
    guardar()
    expect(await barra().findByRole('alert')).toHaveTextContent('No se guardóUno de los datos ya no existe. Recarga la página.')

    api.put.mockRejectedValueOnce(new Error('Network Error'))
    guardar()
    expect(barra().queryByRole('alert')).not.toBeInTheDocument() // el de antes se quita mientras se intenta otra vez
    expect(await barra().findByRole('alert')).toHaveTextContent('No sabemos si se guardó')
    expect(screen.getByLabelText('Condiciones')).toHaveValue('Lo que escribí')
    expect(toast).not.toHaveBeenCalled() // uno flotante taparía «Guardar»

    guardar()
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: 'Ajustes guardados' }))
    expect(barra().queryByRole('alert')).not.toBeInTheDocument()
  })

  it('sin respuesta, y al releer resulta que alguien más los cambió: queda sólo ese aviso', async () => {
    await abrir()
    escribir('Condiciones', 'Lo que escribí')
    api.put.mockRejectedValue(new Error('Network Error'))
    api.get.mockResolvedValue({ data: con({ version: 4, depositPercent: 25 }) })
    guardar()
    await barra().findByText(workOrders.settings.conflict)
    expect(barra().getAllByRole('alert')).toHaveLength(1)
  })

  describe('se va de la pantalla mientras se guarda', () => {
    async function guardarYSalir(a: 'otra pantalla' | 'otra sucursal') {
      let contestar: (r: unknown) => void
      let rechazar: (e: unknown) => void
      api.put.mockImplementation(
        () =>
          new Promise((bien, mal) => {
            contestar = bien
            rechazar = mal
          }),
      )
      const ir = await abrir()
      escribir('Anticipo (%)', '30')
      guardar()
      await waitFor(() => expect(boton('Guardando…')).toBeDisabled())
      if (a === 'otra sucursal') h.venue = { id: 'v2', name: 'Norte' }
      ir(a === 'otra sucursal' ? <WorkOrderSettings /> : <p>Ventas</p>)
      if (a === 'otra sucursal') await screen.findByLabelText('Etapa 1')
      return { contestar: contestar!, rechazar: rechazar! }
    }

    it.each([
      [
        'alguien más los cambió (409)',
        { response: { status: 409, data: { code: 'WORK_ORDER_SETTINGS_CHANGED', message: 'Alguien más cambió esta configuración.' } } },
        'No se guardaron los ajustes de Encargos de «Centro»',
        'Alguien más los cambió mientras tanto. Ábrelos otra vez para ver lo último y repetir tu cambio.',
      ],
      [
        'el SERVIDOR los rechazó (400)',
        { response: { status: 400, data: { message: 'El anticipo va de 0 a 100.' } } },
        'No se guardaron los ajustes de Encargos de «Centro»',
        'El anticipo va de 0 a 100.',
      ],
      [
        'el SERVIDOR falló sin decir por qué (500)',
        { response: { status: 500 } },
        'No se guardaron los ajustes de Encargos de «Centro»',
        'Ábrelos y revisa cómo quedaron antes de repetir tu cambio.',
      ],
      [
        'no hubo respuesta',
        new Error('Network Error'),
        'No sabemos si se guardaron los ajustes de Encargos de «Centro»',
        'Ábrelos y revisa cómo quedaron antes de repetir tu cambio.',
      ],
    ])('%s: se lo dice donde esté, con la sucursal', async (_caso, error, title, description) => {
      const { rechazar } = await guardarYSalir('otra pantalla')
      act(() => rechazar(error))
      await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive', title, description })))
      expect(toast).toHaveBeenCalledTimes(1)
    })

    it('sí se guardaron: también se lo dice', async () => {
      const { contestar } = await guardarYSalir('otra pantalla')
      act(() => contestar({ data: con({ version: 4, depositPercent: 30 }) }))
      await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: 'Se guardaron los ajustes de Encargos de «Centro»' }))
    })

    it('cambió de sucursal: habla de la de antes y no toca la que está viendo', async () => {
      const { rechazar } = await guardarYSalir('otra sucursal')
      act(() => rechazar({ response: { status: 400, data: { message: 'El anticipo va de 0 a 100.' } } }))
      await waitFor(() =>
        expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'No se guardaron los ajustes de Encargos de «Centro»' })),
      )
      expect(barra().queryByRole('alert')).not.toBeInTheDocument()
      expect(screen.getByLabelText('Anticipo (%)')).toHaveValue('50')
    })
  })

  describe('se va con algo sin guardar', () => {
    const salir = () => act(() => router.navigate('/ventas'))
    const recargarSePregunta = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }))

    it('pregunta: quedarse conserva lo escrito, y salir sí sale', async () => {
      await abrir()
      escribir('Condiciones', 'Lo que escribí')
      await salir()
      const pregunta = within(await screen.findByRole('alertdialog', { name: '¿Salir sin guardar?' }))
      expect(screen.queryByText('Ventas')).toBeNull()
      fireEvent.click(pregunta.getByRole('button', { name: 'Seguir aquí' }))
      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
      expect(screen.getByLabelText('Condiciones')).toHaveValue('Lo que escribí')

      await salir()
      fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Salir sin guardar' }))
      expect(await screen.findByText('Ventas')).toBeInTheDocument()
    })

    it('Escape también se queda, y se puede volver a pedir la salida', async () => {
      await abrir()
      escribir('Condiciones', 'Lo que escribí')
      await salir()
      fireEvent.keyDown(await screen.findByRole('alertdialog'), { key: 'Escape' })
      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
      await salir()
      expect(await screen.findByRole('alertdialog')).toBeInTheDocument()
    })

    it('al recargar pregunta el navegador; sin nada escrito, o ya guardado, no pregunta nadie', async () => {
      await abrir()
      expect(recargarSePregunta()).toBe(false)
      escribir('Anticipo (%)', '40')
      expect(recargarSePregunta()).toBe(true)
      api.put.mockResolvedValue({ data: con({ version: 4, depositPercent: 40 }) })
      guardar()
      await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: 'Ajustes guardados' }))
      expect(recargarSePregunta()).toBe(false)
      await salir()
      expect(screen.getByText('Ventas')).toBeInTheDocument()
    })

    it('mientras se guarda no se le detiene: con el SERVIDOR mudo no podría irse, y en qué quedó se le dice donde esté', async () => {
      await abrir()
      escribir('Anticipo (%)', '40')
      api.put.mockReturnValue(new Promise(() => {}))
      guardar()
      await waitFor(() => expect(boton('Guardando…')).toBeDisabled())
      await salir()
      expect(screen.getByText('Ventas')).toBeInTheDocument()
      expect(screen.queryByRole('alertdialog')).toBeNull()
    })
  })

  it('se perdió la respuesta pero sí se guardó: al releer queda guardado, sin culpar a alguien más', async () => {
    await abrir()
    fireEvent.click(boton('Agregar etapa'))
    escribir('Etapa 4', ' Entrega ')
    api.put.mockRejectedValue(new Error('Network Error'))
    api.get.mockResolvedValue({
      data: con({ version: 4, stages: [...GUARDADOS.stages, { id: 'e4', name: 'Entrega', position: 3, pieces: 0 }] }),
    })
    guardar()
    await waitFor(() => expect(screen.getByLabelText('Etapa 4')).toHaveValue('Entrega'))
    expect(screen.queryByText(workOrders.settings.conflict)).not.toBeInTheDocument()
    expect(screen.queryByText(workOrders.settings.unsaved)).not.toBeInTheDocument()
    expect(boton('Guardar')).toBeDisabled()
  })

  it('una lectura caída no deja guardar: avisa, conserva lo escrito y «Reintentar» lo destraba', async () => {
    await abrir()
    escribir('Anticipo (%)', '40')
    expect(boton('Guardar')).toBeEnabled()
    api.get.mockRejectedValue({ response: { status: 500 } })
    await act(() => cliente.refetchQueries({ queryKey: workOrderKeys.settings('v1') }))
    expect(await screen.findByText(workOrders.settings.staleRead)).toBeInTheDocument()
    expect(barra().getByText(workOrders.settings.staleRead)).toBeInTheDocument()
    expect(boton('Guardar')).toBeDisabled()
    api.get.mockResolvedValue({ data: con() })
    fireEvent.click(boton('Reintentar'))
    await waitFor(() => expect(boton('Guardar')).toBeEnabled())
    expect(screen.getByLabelText('Anticipo (%)')).toHaveValue('40')
  })

  describe('quitar una etapa', () => {
    it('con piezas avisa cuántas y se puede uno arrepentir', async () => {
      await abrir()
      fireEvent.click(boton('Quitar «En taller»'))
      const ventana = await screen.findByRole('alertdialog')
      expect(ventana).toHaveTextContent('Hay 3 piezas en esta etapa. Seguirán ahí hasta que las muevas.')
      fireEvent.click(within(ventana).getByRole('button', { name: 'Cancelar' }))
      expect(etapas()).toEqual(['Por empezar', 'En taller', 'Acabado'])
      fireEvent.click(boton('Quitar «En taller»'))
      fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Quitar' }))
      expect(etapas()).toEqual(['Por empezar', 'Acabado'])
    })

    it.each(['Cancelar', 'Quitar'])('con «%s» la ventana dice lo mismo mientras se desvanece', async nombre => {
      simularAnimacionDeSalida()
      await abrir()
      fireEvent.click(boton('Quitar «En taller»'))
      const ventana = await screen.findByRole('alertdialog')
      const decia = ventana.textContent
      fireEvent.click(within(ventana).getByRole('button', { name: nombre }))
      expect(ventana).toHaveAttribute('data-state', 'closed')
      expect(ventana).toHaveTextContent(decia!)
    })

    it('con una sola pieza lo dice en singular; sin piezas no pregunta', async () => {
      await abrir()
      fireEvent.click(boton('Quitar «Por empezar»'))
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
      expect(etapas()).toEqual(['En taller', 'Acabado'])
      fireEvent.click(boton('Quitar «Acabado»'))
      expect(await screen.findByRole('alertdialog')).toHaveTextContent('Hay 1 pieza en esta etapa. Seguirá ahí hasta que la muevas.')
    })
  })

  describe('plantilla', () => {
    const elegir = (nombre: string) => fireEvent.click(screen.getByRole('radio', { name: nombre }))

    it('sin nada propio la cambia de una vez', async () => {
      await abrir(con({}, DE_FABRICA))
      elegir('Pastelería')
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
      expect(etapas()).toEqual(['Por hornear', 'Horneado', 'Decorado'])
      expect(datos()).toEqual(['Personas', 'Sabor'])
      expect(screen.getByLabelText('¿Cómo le llamas a cada pieza?')).toHaveValue('pastel')
    })

    it('con algo ya escrito pregunta; «Cancelar» no toca nada y «Cambiar» dice cuántas piezas se quedan', async () => {
      await abrir()
      elegir('Pastelería')
      let ventana = await screen.findByRole('alertdialog')
      expect(ventana).toHaveTextContent('¿Cambiar etapas y datos por los de «Pastelería»?')
      expect(ventana).toHaveTextContent('Hay 4 piezas en las etapas que se quitan. Seguirán ahí hasta que las muevas.')
      fireEvent.click(within(ventana).getByRole('button', { name: 'Cancelar' }))
      expect(etapas()).toEqual(['Por empezar', 'En taller', 'Acabado'])
      expect(screen.getByRole('radio', { name: 'General' })).toBeChecked()

      elegir('Pastelería')
      ventana = await screen.findByRole('alertdialog')
      fireEvent.click(within(ventana).getByRole('button', { name: 'Cambiar' }))
      expect(etapas()).toEqual(['Por hornear', 'Horneado', 'Decorado'])
      expect(api.put).not.toHaveBeenCalled()
    })

    it.each(['Cancelar', 'Cambiar'])('con «%s» la ventana dice lo mismo mientras se desvanece', async nombre => {
      simularAnimacionDeSalida()
      await abrir()
      elegir('Pastelería')
      const ventana = await screen.findByRole('alertdialog')
      const decia = ventana.textContent
      fireEvent.click(within(ventana).getByRole('button', { name: nombre }))
      expect(ventana).toHaveAttribute('data-state', 'closed')
      expect(ventana).toHaveTextContent(decia!)
    })

    it('nunca configurada pero con una etapa escrita, también pregunta', async () => {
      await abrir(con({}, DE_FABRICA))
      escribir('Etapa 1', 'La mía')
      elegir('Joyería')
      expect(await screen.findByRole('alertdialog')).toBeInTheDocument()
      expect(etapas()[0]).toBe('La mía')
    })

    it('una etapa y un dato que ya existen con ese nombre siguen siendo los mismos', async () => {
      await abrir(con({ fields: [{ key: 'metal', label: 'Metal', visibleToCustomer: true }] }))
      elegir('Joyería')
      const ventana = await screen.findByRole('alertdialog')
      expect(ventana).not.toHaveTextContent('Hay 4 piezas')
      fireEvent.click(within(ventana).getByRole('button', { name: 'Cambiar' }))
      guardar()
      await waitFor(() => expect(api.put).toHaveBeenCalled())
      expect(loMandado().stages).toEqual([
        { name: 'Diseño' },
        { name: 'Material' },
        { id: 'e2', name: 'En taller' },
        { id: 'e3', name: 'Acabado' },
      ])
      expect(loMandado().fields).toEqual([
        { label: 'Talla', visibleToCustomer: false },
        { key: 'metal', label: 'Metal', visibleToCustomer: true },
        { label: 'Piedra', visibleToCustomer: false },
      ])
    })
  })

  it('quien no ve costos no ve «Ganancia» ni la manda', async () => {
    await abrir(con({ markupPercent: null }))
    expect(screen.queryByText(/ganancia/i)).not.toBeInTheDocument()
    escribir('Anticipo (%)', '40')
    guardar()
    await waitFor(() => expect(api.put).toHaveBeenCalled())
    expect(loMandado()).not.toHaveProperty('markupPercent')
  })

  it('quien sí los ve la puede cambiar', async () => {
    await abrir()
    escribir('Ganancia (%)', '1000')
    guardar()
    await waitFor(() => expect(loMandado().markupPercent).toBe(1000))
  })

  it.each([
    ['¿Cómo le llamas a cada pieza?', 'x'.repeat(41), 'Usa hasta 40 caracteres. Llevas 41.'],
    ['Etapa 1', 'x'.repeat(61), 'Usa hasta 60 caracteres. Llevas 61.'],
    ['Etapa 1', 'én TALLER', 'Hay dos etapas con el mismo nombre.'],
    ['Dato 1', 'x'.repeat(61), 'Usa hasta 60 caracteres. Llevas 61.'],
    ['Anticipo (%)', '100.01', 'Escribe un número de 0 a 100, con hasta 2 decimales.'],
    ['Anticipo (%)', '12.345', 'Escribe un número de 0 a 100, con hasta 2 decimales.'],
    ['Anticipo (%)', '-5', 'Escribe un número de 0 a 100, con hasta 2 decimales.'],
    ['Ganancia (%)', '1000.5', 'Escribe un número de 0 a 1000, con hasta 2 decimales.'],
    ['Ganancia (%)', '1,000', 'Escribe un número de 0 a 1000, con hasta 2 decimales.'],
    ['Vigencia (días)', '366', 'Escribe un número entero de 1 a 365.'],
    ['Vigencia (días)', '0', 'Escribe un número entero de 1 a 365.'],
    ['Vigencia (días)', '2.5', 'Escribe un número entero de 1 a 365.'],
    ['Condiciones', 'x'.repeat(3001), 'Usa hasta 3,000 caracteres. Llevas 3,001.'],
    ['Cómo pagar', 'x'.repeat(2001), 'Usa hasta 2,000 caracteres. Llevas 2,001.'],
    ['Teléfono de WhatsApp', '55123', 'Escribe un teléfono de 10 dígitos.'],
  ])('«%s» con algo que no cabe lo dice junto al campo y no se manda', async (etiqueta, valor, texto) => {
    await abrir()
    escribir(etiqueta, valor)
    expect(screen.getAllByRole('alert')[0]).toHaveTextContent(texto)
    expect(screen.getByLabelText(etiqueta)).toBeInvalid()
    expect(screen.getByLabelText(etiqueta)).toHaveAccessibleDescription(texto)
    guardar()
    expect(screen.getByLabelText(etiqueta)).toHaveFocus()
    expect(api.put).not.toHaveBeenCalled()
  })

  it('lo que falta se dice al guardar, no mientras se borra', async () => {
    await abrir()
    for (const [etiqueta, texto] of [
      ['¿Cómo le llamas a cada pieza?', 'Escribe cómo le llamas a cada pieza.'],
      ['Etapa 1', 'Escribe el nombre de la etapa.'],
      ['Dato 1', 'Escribe el nombre del dato.'],
      ['Anticipo (%)', 'Escribe un número de 0 a 100, con hasta 2 decimales.'],
    ] as const) {
      const antes = (screen.getByLabelText(etiqueta) as HTMLInputElement).value
      escribir(etiqueta, '')
      if (etiqueta.startsWith('¿')) expect(screen.queryByRole('alert')).not.toBeInTheDocument()
      guardar()
      expect(screen.getByRole('alert')).toHaveTextContent(texto)
      escribir(etiqueta, antes)
    }
    expect(api.put).not.toHaveBeenCalled()
  })

  it('las dos claves del SAT van juntas: con una sola lo dice al guardar, junto a la que falta; sin ninguna sí guarda', async () => {
    h.factura = true
    await abrir()
    const [PRODUCTO, UNIDAD] = ['Clave de producto SAT', 'Clave de unidad SAT']
    const quitar = (etiqueta: string) =>
      fireEvent.click(within(screen.getByLabelText(etiqueta)).getByRole('button', { name: 'Quitar selección' }))
    const elegir = async (etiqueta: string, clave: string) => {
      api.get.mockResolvedValue({ data: { results: [{ key: clave, description: 'La de siempre' }] } })
      fireEvent.click(screen.getByLabelText(etiqueta))
      fireEvent.click(await screen.findByRole('option', { name: new RegExp(clave) }))
    }

    quitar(UNIDAD)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    guardar()
    const JUNTAS = 'Pon la clave de producto y la clave de unidad del SAT, o deja las dos vacías.'
    expect(screen.getByRole('alert')).toHaveTextContent(JUNTAS)
    expect(screen.getByLabelText(UNIDAD)).toBeInvalid()
    expect(screen.getByLabelText(UNIDAD)).toHaveAccessibleDescription(JUNTAS)
    expect(screen.getByLabelText(UNIDAD)).toHaveFocus()
    expect(screen.getByLabelText(PRODUCTO)).toBeValid()

    // Ahora la que falta es la otra.
    await elegir(UNIDAD, 'E48')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    quitar(PRODUCTO)
    expect(screen.getByLabelText(PRODUCTO)).toHaveAccessibleDescription(JUNTAS)
    expect(screen.getByLabelText(UNIDAD)).toBeValid()
    guardar()
    expect(api.put).not.toHaveBeenCalled()

    quitar(UNIDAD)
    guardar()
    await waitFor(() => expect(loMandado()).toMatchObject({ satProductKey: null, satUnitKey: null }))
  })

  it('prendida pide al menos una etapa; apagada y sin encargos vivos se guarda sin ninguna', async () => {
    await abrir(con({ stages: [GUARDADOS.stages[0]] }))
    fireEvent.click(boton('Quitar «Por empezar»'))
    guardar()
    expect(screen.getByRole('alert')).toHaveTextContent('Deja al menos una etapa.')
    expect(api.put).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('switch', { name: 'Usar Encargos en esta sucursal' }))
    guardar()
    await waitFor(() => expect(loMandado()).toMatchObject({ enabled: false, stages: [] }))
  })

  it('hasta 10 etapas y 12 datos: al llegar, ya no deja agregar y dice por qué', async () => {
    const muchos = (n: number) => Array.from({ length: n }, (_, i) => i)
    await abrir(
      con({
        stages: muchos(9).map(i => ({ id: `s${i}`, name: `Paso ${i}`, position: i, pieces: 0 })),
        fields: muchos(11).map(i => ({ key: `k${i}`, label: `Cosa ${i}`, visibleToCustomer: false })),
      }),
    )
    fireEvent.click(boton('Agregar etapa'))
    fireEvent.click(boton('Agregar dato'))
    expect(boton('Agregar etapa')).toBeDisabled()
    expect(boton('Agregar dato')).toBeDisabled()
    expect(screen.getByText('Puedes tener hasta 10 etapas.')).toBeInTheDocument()
    expect(screen.getByText('Puedes pedir hasta 12 datos.')).toBeInTheDocument()
  })

  it('apagarla con encargos vivos dice que el menú los sigue mostrando', async () => {
    await abrir(con({ hasLive: true }))
    fireEvent.click(screen.getByRole('switch', { name: 'Usar Encargos en esta sucursal' }))
    expect(screen.getByText(workOrders.settings.enabled.offWithLive)).toBeInTheDocument()
  })
})
