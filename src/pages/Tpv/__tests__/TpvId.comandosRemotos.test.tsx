/**
 * «Comandos Remotos» DENTRO de la ficha, con el panel de verdad y los textos en español (hz:4c6cc82a:D7).
 *
 * Las demás pruebas de la ficha cambian el panel por una imitación. Aquí se lee lo que la persona ve: si la terminal conecta y por qué está
 * apagado un botón son dos cosas distintas, y una terminal inactiva o sin activar puede estar conectada.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AxiosError, type AxiosResponse } from 'axios'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import i18n from '@/i18n'
import TpvId from '../TpvId'

const { apiGet, apiPost, avisos, sesion, mudanza } = vi.hoisted(() => ({
  mudanza: { leer: undefined as (() => Promise<object>) | undefined },
  apiGet: vi.fn(),
  apiPost: vi.fn(),
  avisos: [] as { title?: string; description?: string; variant?: string }[],
  sesion: { role: 'OWNER' },
}))

vi.mock('@/api', () => ({ default: { get: apiGet, post: apiPost, put: vi.fn(), patch: vi.fn(), delete: vi.fn() } }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { role: sesion.role } }) }))
vi.mock('@/context/BreadcrumbContext', () => ({
  useBreadcrumb: () => ({ setCustomSegment: () => undefined, clearCustomSegment: () => undefined }),
}))
vi.mock('@/context/SocketContext', () => ({
  useSocket: () => ({ socket: null, joinVenueRoom: () => undefined, leaveVenueRoom: () => undefined }),
}))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true, canAny: () => true, canAll: () => true }) }))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({
    venueId: 'venue-1',
    venueSlug: 'test-venue',
    venue: { timezone: 'America/Mexico_City' },
    fullBasePath: '/venues/test-venue',
  }),
}))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: (aviso: object) => avisos.push(aviso) }) }))
vi.mock('../components/CommandHistoryTable', () => ({ CommandHistoryTable: () => <div /> }))
vi.mock('../components/DisplayModeRequestControl', () => ({
  DisplayModeRequestControl: () => <div />,
  getDisplayModeRefetchInterval: () => false,
}))
vi.mock('../components/MessagesTab', () => ({ MessagesTab: () => <div /> }))
vi.mock('@/pages/Settings/components/TpvSettingsForm', () => ({ TpvSettingsForm: () => <div /> }))
vi.mock('../customer-display/CustomerDisplaySection', () => ({ CustomerDisplaySection: () => <div /> }))

const INACTIVA = { status: 'INACTIVE', activatedAt: '2026-12-01T00:00:00.000Z' }
const POR_ACTIVAR = { status: 'PENDING_ACTIVATION', activatedAt: null }
const ACTIVA = { status: 'ACTIVE', activatedAt: '2026-12-01T00:00:00.000Z' }

const APAGADA = 'Terminal offline — se ejecutará al reconectarse'
const ENCIENDELA = 'La terminal debe estar encendida y conectada'
const ESCRIBE = 'Está inactiva: escribe a soporte de Avoqado'

const abrirPanel = async (...args: Parameters<typeof abrirPanelConCliente>) => (await abrirPanelConCliente(...args)).panel

async function abrirPanelConCliente(role: string, aparato: object, haceMinutos: number, fichaDeSuperadmin?: object, deAntes?: object) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  if (deAntes) client.setQueryData(['superadmin-terminal', 'device-1'], deAntes)
  sesion.role = role
  apiGet.mockImplementation(async (ruta: string) =>
    ruta.includes('/tpv/')
      ? {
          data: {
            id: 'device-1',
            name: 'Caja 1',
            serialNumber: 'AVQD-1',
            type: 'TPV_ANDROID',
            brand: 'PAX',
            venueId: 'venue-1',
            isLocked: false,
            lastHeartbeat: new Date(Date.now() - haceMinutos * 60_000).toISOString(),
            capabilities: {
              requiresActivation: true,
              canManagePaymentConfiguration: !!fichaDeSuperadmin,
              canAcceptTerminalPaymentRequests: true,
              customerDisplay: {
                presence: 'UNSUPPORTED',
                invertibility: 'UNSUPPORTED',
                canRequestInversion: false,
                observedAt: null,
                stale: false,
              },
              supportedRemoteCommands: [
                'LOCK',
                'UNLOCK',
                'MAINTENANCE_MODE',
                'EXIT_MAINTENANCE',
                'RESTART',
                'FORCE_UPDATE',
                'REQUEST_UPDATE',
                'INSTALL_VERSION',
                'REMOTE_ACTIVATE',
              ],
            },
            ...aparato,
          },
        }
      : { data: { data: (ruta.includes('/superadmin/terminals/') && (await (mudanza.leer?.() ?? fichaDeSuperadmin))) || [] } },
  )
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/venues/test-venue/devices/device-1']}>
        <Routes>
          <Route path="/venues/:slug/devices/:tpvId" element={<TpvId />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  await userEvent.click(await screen.findByRole('button', { name: 'Comandos Remotos' }))
  const panel = within((await screen.findByRole('button', { name: 'Forzar Actualización' })).closest<HTMLElement>('[data-state=active]')!)
  return { panel, client }
}

const fallo = (status: number, data: object) =>
  new AxiosError(`Request failed with status code ${status}`, undefined, undefined, undefined, { status, data } as AxiosResponse)

const boton = (name: string | RegExp) => screen.getByRole('button', { name })

describe('«Comandos Remotos» separa «no conecta» de «está inactiva» (hz:4c6cc82a:D7)', () => {
  beforeEach(async () => {
    avisos.length = 0
    mudanza.leer = undefined
    await i18n.changeLanguage('es')
  })

  it.each(['OWNER', 'SUPERADMIN'])(
    '🔴 %s · inactiva y conectada: nada dice que no conecta, y un renglón a la vista dice qué hacer',
    async role => {
      const panel = await abrirPanel(role, INACTIVA, 0)

      expect(panel.getByText('Inactiva')).toBeInTheDocument()
      expect(panel.queryByText('Sin conexión')).not.toBeInTheDocument()
      expect(panel.queryByText(APAGADA)).not.toBeInTheDocument()
      expect(panel.getByText(ESCRIBE)).toBeVisible()

      const apagados = [...panel.getAllByRole('switch'), boton('Forzar Actualización'), boton('Solicitar Actualización')]
      expect(apagados).toHaveLength(4)
      apagados.forEach(control => expect(control).toBeDisabled())
    },
  )

  it('🔴 SUPERADMIN · inactiva y conectada: «Instalar Versión» se ofrece como en cualquier terminal conectada', async () => {
    await abrirPanel('SUPERADMIN', INACTIVA, 0)
    expect(boton(/Instalar Versión/)).toBeEnabled()
    expect(boton(/Instalar Versión/)).not.toHaveTextContent(APAGADA)
  })

  it('🔴 SUPERADMIN · por activar y conectada: «Activar Remotamente» se puede tocar', async () => {
    const panel = await abrirPanel('SUPERADMIN', POR_ACTIVAR, 0)
    expect(boton(/Activar Remotamente/)).toBeEnabled()
    expect(panel.queryByText(ENCIENDELA)).not.toBeInTheDocument()
    expect(panel.queryByText(APAGADA)).not.toBeInTheDocument()
    expect(panel.getByText('Falta activar')).toBeInTheDocument()
    expect(boton('Forzar Actualización')).toBeDisabled()
  })

  it('DUEÑO · por activar y conectada: «Falta activar», y no se le ofrece lo de SUPERADMIN', async () => {
    const panel = await abrirPanel('OWNER', POR_ACTIVAR, 0)
    expect(panel.getByText('Falta activar')).toBeInTheDocument()
    expect(panel.queryByText('Sin conexión')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Activar Remotamente|Instalar Versión/ })).not.toBeInTheDocument()
  })

  it('SUPERADMIN · por activar y sin número de serie: el botón queda apagado y dice qué le falta', async () => {
    await abrirPanel('SUPERADMIN', { ...POR_ACTIVAR, serialNumber: null }, 60)
    expect(boton(/Activar Remotamente/)).toBeDisabled()
    expect(boton(/Activar Remotamente/)).toHaveTextContent('Le falta su número de serie')
  })

  it.each([
    ['sigue en la de origen: apagado, y dice por qué', 'venue-1', 'venue-2', true],
    ['ya está en la de destino: se puede', 'venue-2', 'venue-1', false],
  ])('🔴 SUPERADMIN · por activar mientras cambia de sucursal, %s (hz:4c6cc82a:D13)', async (_caso, fromVenueId, toVenueId, apagado) => {
    await abrirPanel('SUPERADMIN', POR_ACTIVAR, 60, {
      id: 'device-1',
      venueId: 'venue-1',
      assignedMerchantIds: [],
      migration: { inProgress: true, commandId: 'c1', fromVenueId, toVenueId },
    })
    await waitFor(() => expect((boton(/Activar Remotamente/) as HTMLButtonElement).disabled).toBe(apagado))
    if (apagado) expect(boton(/Activar Remotamente/)).toHaveTextContent('cuando termine de migrarse')
  })

  describe('🔴 SUPERADMIN · la mudanza se lee aparte, después de la ficha (hz:4c6cc82a:D13)', () => {
    const ficha = (inProgress: boolean) => ({
      id: 'device-1',
      venueId: 'venue-1',
      assignedMerchantIds: [],
      migration: { inProgress, commandId: 'c1', fromVenueId: 'venue-1', toVenueId: 'venue-2' },
    })

    it('mientras no llega, el botón espera; al llegar sin mudanza, se puede tocar', async () => {
      let llega!: (ficha: object) => void
      mudanza.leer = () => new Promise(resolve => (llega = resolve))
      await abrirPanel('SUPERADMIN', POR_ACTIVAR, 60, ficha(false))
      expect(boton(/Activar Remotamente/)).toBeDisabled()
      expect(boton(/Activar Remotamente/)).toHaveTextContent('Comprobando si se puede activar a distancia')
      llega(ficha(false))
      await waitFor(() => expect(boton(/Activar Remotamente/)).toBeEnabled())
    })

    it('con lo que se leyó en una visita anterior también espera: la mudanza pudo empezar después', async () => {
      let llega!: (ficha: object) => void
      mudanza.leer = () => new Promise(resolve => (llega = resolve))
      await abrirPanelConCliente('SUPERADMIN', POR_ACTIVAR, 60, ficha(true), ficha(false))
      expect(boton(/Activar Remotamente/)).toBeDisabled()
      expect(boton(/Activar Remotamente/)).toHaveTextContent('Comprobando si se puede activar a distancia')
      llega(ficha(true))
      await waitFor(() => expect(boton(/Activar Remotamente/)).toHaveTextContent('cuando termine de migrarse'))
      expect(boton(/Activar Remotamente/)).toBeDisabled()
    })

    it('si no se pudo leer, se puede tocar: el SERVIDOR decide y dice por qué', async () => {
      mudanza.leer = () => Promise.reject(fallo(500, {}))
      await abrirPanel('SUPERADMIN', POR_ACTIVAR, 60, ficha(false))
      await waitFor(() => expect(boton(/Activar Remotamente/)).toBeEnabled())
    })

    it('si empieza a mudarse con la pregunta abierta, «Activar Ahora» se apaga y dice por qué', async () => {
      const { client } = await abrirPanelConCliente('SUPERADMIN', POR_ACTIVAR, 60, ficha(false))
      await waitFor(() => expect(boton(/Activar Remotamente/)).toBeEnabled())
      await userEvent.click(boton(/Activar Remotamente/))
      expect(boton('Activar Ahora')).toBeEnabled()
      mudanza.leer = async () => ficha(true)
      await act(() => client.invalidateQueries({ queryKey: ['superadmin-terminal', 'device-1'] }))
      await waitFor(() => expect(boton('Activar Ahora')).toBeDisabled())
      expect(screen.getByRole('alertdialog')).toHaveTextContent('cuando termine de migrarse')
    })
  })

  // Una que nunca se ha activado no late: pedir que conecte dejaba el botón apagado justo en las que lo necesitan (hz:4c6cc82a:D13).
  it.each([
    ['nunca se ha encendido', { ...POR_ACTIVAR, lastHeartbeat: null }],
    ['registrada a mano', { status: 'INACTIVE', activatedAt: null }],
  ])('🔴 SUPERADMIN · por activar y sin conexión (%s): «Activar Remotamente» se puede tocar', async (_caso, aparato) => {
    const panel = await abrirPanel('SUPERADMIN', aparato, 60)
    expect(boton(/Activar Remotamente/)).toBeEnabled()
    expect(boton(/Activar Remotamente/)).not.toHaveTextContent(ENCIENDELA)
    expect(boton('Forzar Actualización')).toBeDisabled()
    expect(boton(/Instalar Versión/)).toHaveTextContent(APAGADA)
    expect(panel.getByText('Sin conexión')).toBeInTheDocument()
  })

  describe('🔴 «Activar Remotamente» dice lo que de verdad pasó (hz:4c6cc82a:D13)', () => {
    const activar = async () => {
      await abrirPanel('SUPERADMIN', POR_ACTIVAR, 60)
      apiGet.mockClear()
      await userEvent.click(boton(/Activar Remotamente/))
      expect(screen.getByRole('alertdialog')).not.toHaveTextContent(ENCIENDELA)
      await userEvent.click(boton('Activar Ahora'))
      await waitFor(() => expect(avisos).toHaveLength(1))
    }
    const releida = () => apiGet.mock.calls.some(([ruta]) => ruta.includes('/tpv/device-1'))

    it('contestó: su mensaje, tal cual', async () => {
      apiPost.mockResolvedValue({ data: { data: { message: 'Terminal activada. En cuanto se encienda con internet, pide el PIN.' } } })
      await activar()
      expect(avisos[0]).toMatchObject({ description: 'Terminal activada. En cuanto se encienda con internet, pide el PIN.' })
      expect(releida()).toBe(true)
    })

    it.each([
      ['sin respuesta', new AxiosError('Network Error')],
      ['con un 500', fallo(500, { message: 'Internal Server Error' })],
    ])('%s: no se sabe si quedó, y la ficha se vuelve a leer', async (_caso, error) => {
      apiPost.mockRejectedValue(error)
      await activar()
      expect(avisos[0].title).toBe('No sabemos si quedó activada')
      expect(avisos[0].description).toMatch(/a menos que alguien la haya retirado.*no se activa dos veces/)
      expect(releida()).toBe(true)
    })

    it('la rechazó: su motivo, y la ficha se vuelve a leer', async () => {
      apiPost.mockRejectedValue(fallo(400, { message: 'Esta terminal ya está activada.' }))
      await activar()
      expect(avisos[0]).toMatchObject({ description: 'Esta terminal ya está activada.', variant: 'destructive' })
      expect(releida()).toBe(true)
    })
  })

  it.each([
    ['activa', ACTIVA, 'Sin conexión', 0],
    ['inactiva', INACTIVA, 'Inactiva', 1],
  ])(
    '🔴 SUPERADMIN · %s y de verdad sin conexión: «Instalar Versión» sí dice que está offline',
    async (_caso, aparato, etiqueta, renglones) => {
      const panel = await abrirPanel('SUPERADMIN', aparato, 60)
      expect(boton(/Instalar Versión/)).toHaveTextContent(APAGADA)
      expect(panel.getByText(etiqueta)).toBeInTheDocument()
      expect(panel.queryAllByText(ESCRIBE)).toHaveLength(renglones)
    },
  )

  it('DUEÑO · activa y conectada: todo encendido y sin el renglón', async () => {
    const panel = await abrirPanel('OWNER', ACTIVA, 0)
    panel.getAllByRole('switch').forEach(control => expect(control).toBeEnabled())
    expect(boton('Forzar Actualización')).toBeEnabled()
    expect(panel.queryByText(ESCRIBE)).not.toBeInTheDocument()
  })
})
