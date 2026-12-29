import { readFileSync } from 'node:fs'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * hz:5c5a6715:D9: alguien cambia la zona horaria de la sucursal y OTRA pestaña ya estaba abierta. Al releer la sesión, esa pestaña ofrece
 * recargar. La sesión (`AuthProvider`) es la de verdad; sólo se finge el SERVIDOR.
 */
const h = vi.hoisted(() => ({
  zona: 'America/Mexico_City' as string | null,
  norte: 'America/Mexico_City',
  nombre: 'Centro',
  rol: 'OWNER',
  persona: 'u1',
}))
vi.mock('@/services/auth.service', async () => ({
  ...(await vi.importActual<object>('@/services/auth.service')),
  getAuthStatus: async () => {
    const venues = [
      { id: 'v1', slug: 'centro', name: h.nombre, role: h.rol, status: 'ACTIVE', timezone: h.zona },
      { id: 'v2', slug: 'norte', name: 'Norte', role: h.rol, status: 'ACTIVE', timezone: h.norte },
    ]
    const global = h.rol === 'SUPERADMIN'
    return {
      authenticated: true,
      user: { id: h.persona, email: 'a@b.c', emailVerified: true, role: h.rol, onboardingCompleted: true, venues: global ? [] : venues },
      allVenues: global ? venues : [],
    }
  },
}))
vi.mock('@/lib/posthog', () => ({ track: vi.fn(), identifyUser: vi.fn(), resetUser: vi.fn() }))
vi.mock('@/services/liveDemo.service', () => ({ isLiveDemoEnvironment: () => false }))
const t = vi.hoisted(() => (k: string) => k)
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t }) }))

import { AuthProvider, useAuth } from '@/context/AuthContext'
import { toast } from '@/hooks/use-toast'
import { AvisoDeZonaHoraria } from './AvisoDeZonaHoraria'
import { Toaster } from './ui/toaster'

const recargar = vi.fn()
const ubicacionReal = window.location
beforeEach(() => {
  Element.prototype.hasPointerCapture ??= () => false // jsdom no lo trae y el aviso de Radix lo llama
  recargar.mockReset()
  Object.assign(h, { zona: 'America/Mexico_City', norte: 'America/Mexico_City', nombre: 'Centro', rol: 'OWNER', persona: 'u1' })
  Object.defineProperty(window, 'location', { configurable: true, value: { ...ubicacionReal, reload: recargar } })
})
afterEach(() => Object.defineProperty(window, 'location', { configurable: true, value: ubicacionReal }))

const Zona = () => {
  const { activeVenue } = useAuth()
  return (
    <>
      <p>{`sucursal abierta: ${activeVenue?.slug ?? '—'} · ${activeVenue?.timezone}`}</p>
      <Link to="/venues/norte/home">ir a Norte</Link>
    </>
  )
}
const abrir = async () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/venues/centro/home']}>
        <Routes>
          <Route
            path="/venues/:slug/*"
            element={
              <AuthProvider>
                <AvisoDeZonaHoraria />
                <Zona />
                <Toaster />
              </AuthProvider>
            }
          />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  await screen.findByText(/^sucursal abierta: centro/)
  /** Lo que hace el panel al volver a la pestaña o al guardar: releer la sesión. */
  return () =>
    act(async () => {
      await qc.refetchQueries({ queryKey: ['status'] })
      await new Promise(r => setTimeout(r, 10)) // React Query avisa en el siguiente turno: sin esto se miraría antes de pintar
    })
}
const aviso = () => screen.queryByText('timezoneChanged.title')

describe('la zona horaria cambió con la pestaña abierta', () => {
  it.each(['OWNER', 'MANAGER', 'SUPERADMIN'])('%s: ofrece recargar, no recarga sola ni cambia la zona a media captura', async rol => {
    Object.assign(h, { rol })
    const releer = await abrir()
    expect(aviso()).toBeNull()

    h.zona = 'America/Tijuana'
    await releer()

    expect(aviso()).not.toBeNull()
    // Los formularios de cupones y descuentos se vuelven a llenar si cambia la zona: se borraría lo escrito.
    expect(screen.getByText('sucursal abierta: centro · America/Mexico_City')).toBeInTheDocument()
    expect(recargar).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'timezoneChanged.reload' }))
    expect(recargar).toHaveBeenCalledTimes(1)
  })

  it('si la regresan a la de antes, el aviso se quita solo', async () => {
    const releer = await abrir()
    h.zona = 'America/Tijuana'
    await releer()
    expect(aviso()).not.toBeNull()
    h.zona = 'America/Mexico_City'
    await releer()
    await waitFor(() => expect(aviso()).toBeNull())
  })

  it('si la persona lo cierra se quita, y vuelve en la siguiente lectura si la zona sigue siendo otra, aunque la sesión llegue igual', async () => {
    const releer = await abrir()
    h.zona = 'America/Tijuana'
    await releer()
    await userEvent.click(document.querySelector('[toast-close]')!)
    await waitFor(() => expect(aviso()).toBeNull())
    // Alguien la regresó y la volvió a cambiar entre dos lecturas: la sesión llega idéntica y aun así hay que avisar (Codex r5).
    await releer()
    expect(aviso()).not.toBeNull()
  })

  it('mientras sigue abierto, releer la sesión no lo quita y lo vuelve a poner', async () => {
    const releer = await abrir()
    h.zona = 'America/Tijuana'
    await releer()
    const puesto = aviso()
    h.nombre = 'Centro Histórico'
    await releer()
    h.zona = 'America/Cancun'
    await releer()
    expect(aviso()).toBe(puesto)
    expect(screen.getAllByText('timezoneChanged.title')).toHaveLength(1)
  })

  it('si una persona lo cerró y entra otra en la misma pestaña, a la otra también le sale', async () => {
    const releer = await abrir()
    h.zona = 'America/Tijuana'
    await releer()
    await userEvent.click(document.querySelector('[toast-close]')!)
    await waitFor(() => expect(aviso()).toBeNull())
    h.persona = 'u2'
    await releer()
    expect(aviso()).not.toBeNull()
  })

  it('al irse a otra sucursal se quita, y si a ésa también le cambian la zona, sale', async () => {
    const releer = await abrir()
    h.zona = 'America/Tijuana'
    await releer()
    await userEvent.click(screen.getByText('ir a Norte'))
    await screen.findByText(/^sucursal abierta: norte/)
    await waitFor(() => expect(aviso()).toBeNull())
    h.norte = 'America/Tijuana'
    await releer()
    expect(aviso()).not.toBeNull()
  })

  // Codex r4 #1, #3 y #4: compartían uno solo y éste se llevaba el de quien guardó.
  it('no toca el aviso de la pantalla que guardó la zona', async () => {
    const releer = await abrir()
    act(() => void toast({ title: 'Guardaste otra zona horaria', duration: Infinity }))
    h.zona = 'America/Tijuana'
    await releer()
    h.zona = 'America/Mexico_City'
    await releer()
    await waitFor(() => expect(aviso()).toBeNull())
    expect(screen.getByText('Guardaste otra zona horaria')).toBeInTheDocument()
    await userEvent.click(screen.getByText('ir a Norte'))
    await screen.findByText(/^sucursal abierta: norte/)
    expect(screen.getByText('Guardaste otra zona horaria')).toBeInTheDocument()
  })

  it('está puesto en el marco del panel', () => {
    expect(readFileSync('src/dashboard.tsx', 'utf8')).toMatch(/^\s*<AvisoDeZonaHoraria \/>$/m)
  })

  it('si cambió otro dato, no dice nada', async () => {
    const releer = await abrir()
    h.nombre = 'Centro Histórico'
    await releer()
    expect(aviso()).toBeNull()
  })

  it('de «sin zona» a Ciudad de México no hay cambio: sin zona el panel ya usa ésa', async () => {
    h.zona = null
    const releer = await abrir()
    h.zona = 'America/Mexico_City'
    await releer()
    expect(aviso()).toBeNull()
  })
})
