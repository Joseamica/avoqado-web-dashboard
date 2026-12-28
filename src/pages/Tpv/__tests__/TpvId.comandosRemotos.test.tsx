/**
 * «Comandos Remotos» DENTRO de la ficha, con el panel de verdad y los textos en español (hz:4c6cc82a:D7).
 *
 * Las demás pruebas de la ficha cambian el panel por una imitación. Aquí se lee lo que la persona ve: si la terminal conecta y por qué está
 * apagado un botón son dos cosas distintas, y una terminal inactiva o sin activar puede estar conectada.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import i18n from '@/i18n'
import TpvId from '../TpvId'

const { apiGet, sesion } = vi.hoisted(() => ({ apiGet: vi.fn(), sesion: { role: 'OWNER' } }))

vi.mock('@/api', () => ({ default: { get: apiGet, post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() } }))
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

async function abrirPanel(role: string, aparato: object, haceMinutos: number) {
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
              canManagePaymentConfiguration: false,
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
      : { data: { data: [] } },
  )
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      {/* Sin la hoja de estilos, jsdom dejaría pasar el cursor por un botón apagado; en el navegador no pasa (`ui/button.tsx`). */}
      <style>{'.disabled\\:pointer-events-none:disabled { pointer-events: none }'}</style>
      <MemoryRouter initialEntries={['/venues/test-venue/devices/device-1']}>
        <Routes>
          <Route path="/venues/:slug/devices/:tpvId" element={<TpvId />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  await userEvent.click(await screen.findByRole('button', { name: 'Comandos Remotos' }))
  return within((await screen.findByRole('button', { name: 'Forzar Actualización' })).closest<HTMLElement>('[data-state=active]')!)
}

/** El globo que sale al poner el cursor encima, como en el navegador: lo que está apagado deja pasar el cursor a lo que tiene atrás. */
async function globoDe(control: HTMLElement) {
  let blanco = control
  while (getComputedStyle(blanco).pointerEvents === 'none') blanco = blanco.parentElement!
  await userEvent.hover(blanco)
  const texto = (await screen.findByRole('tooltip', undefined, { timeout: 2_000 })).textContent
  await userEvent.unhover(blanco)
  await userEvent.keyboard('{Escape}')
  return texto
}

const boton = (name: string | RegExp) => screen.getByRole('button', { name })

describe('«Comandos Remotos» separa «no conecta» de «está inactiva» (hz:4c6cc82a:D7)', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('es')
  })

  it.each(['OWNER', 'SUPERADMIN'])(
    '🔴 %s · inactiva y conectada: nada dice que no conecta, y cada control apagado dice por qué',
    async role => {
      const panel = await abrirPanel(role, INACTIVA, 0)

      expect(panel.getByText('Inactiva')).toBeInTheDocument()
      expect(panel.queryByText('Sin conexión')).not.toBeInTheDocument()
      expect(panel.queryByText(APAGADA)).not.toBeInTheDocument()

      const apagados = [...panel.getAllByRole('switch'), boton('Forzar Actualización'), boton('Solicitar Actualización')]
      expect(apagados).toHaveLength(4)
      for (const control of apagados) {
        expect(control).toBeDisabled()
        expect(await globoDe(control)).toBe(ESCRIBE)
      }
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
    expect(await globoDe(boton('Forzar Actualización'))).toBe('Falta activar')
  })

  it('DUEÑO · por activar y conectada: «Falta activar», y no se le ofrece lo de SUPERADMIN', async () => {
    const panel = await abrirPanel('OWNER', POR_ACTIVAR, 0)
    expect(panel.getByText('Falta activar')).toBeInTheDocument()
    expect(panel.queryByText('Sin conexión')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Activar Remotamente|Instalar Versión/ })).not.toBeInTheDocument()
  })

  it('SUPERADMIN · por activar y sin conexión: «Activar Remotamente» apagado y dice que la enciendan', async () => {
    const panel = await abrirPanel('SUPERADMIN', POR_ACTIVAR, 60)
    expect(boton(/Activar Remotamente/)).toBeDisabled()
    expect(boton(/Activar Remotamente/)).toHaveTextContent(ENCIENDELA)
    expect(boton(/Instalar Versión/)).toHaveTextContent(APAGADA)
    expect(panel.getByText('Sin conexión')).toBeInTheDocument()
  })

  it.each([
    ['activa', ACTIVA, 'Sin conexión', 'Necesita estar en línea'],
    ['inactiva', INACTIVA, 'Inactiva', ESCRIBE],
  ])(
    '🔴 SUPERADMIN · %s y de verdad sin conexión: «Instalar Versión» sí dice que está offline',
    async (_caso, aparato, etiqueta, razon) => {
      const panel = await abrirPanel('SUPERADMIN', aparato, 60)
      expect(boton(/Instalar Versión/)).toHaveTextContent(APAGADA)
      expect(panel.getByText(etiqueta)).toBeInTheDocument()
      expect(await globoDe(boton('Forzar Actualización'))).toBe(razon)
    },
  )

  it('DUEÑO · activa y conectada: todo encendido y cada botón explica qué hace', async () => {
    const panel = await abrirPanel('OWNER', ACTIVA, 0)
    panel.getAllByRole('switch').forEach(control => expect(control).toBeEnabled())
    expect(boton('Forzar Actualización')).toBeEnabled()
    expect(await globoDe(boton('Forzar Actualización'))).toBe(i18n.t('tpv:commands.descriptions.FORCE_UPDATE'))
  })
})
