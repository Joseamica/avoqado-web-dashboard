import { readFileSync } from 'node:fs'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * hz:5c5a6715:D9: alguien cambia la zona horaria de la sucursal y OTRA pestaña ya estaba abierta. Al releer la sesión, esa pestaña ofrece
 * recargar. La sesión (`AuthProvider`) es la de verdad; sólo se finge el SERVIDOR.
 */
const h = vi.hoisted(() => ({ zona: 'America/Mexico_City' as string | null, nombre: 'Centro', rol: 'OWNER', persona: 'u1' }))
vi.mock('@/services/auth.service', async () => ({
  ...(await vi.importActual<object>('@/services/auth.service')),
  getAuthStatus: async () => {
    const venues = [
      { id: 'v1', slug: 'centro', name: h.nombre, role: h.rol, status: 'ACTIVE', timezone: h.zona },
      { id: 'v2', slug: 'norte', name: 'Norte', role: h.rol, status: 'ACTIVE', timezone: 'America/Tijuana' },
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
import { useAvisoDeZona } from '@/hooks/useAvisoDeZona'
import { AvisoDeZonaHoraria } from './AvisoDeZonaHoraria'
import { Toaster } from './ui/toaster'

const recargar = vi.fn()
const ubicacionReal = window.location
beforeEach(() => {
  Element.prototype.hasPointerCapture ??= () => false // jsdom no lo trae y el aviso de Radix lo llama
  recargar.mockReset()
  Object.assign(h, { zona: 'America/Mexico_City', nombre: 'Centro', rol: 'OWNER', persona: 'u1' })
  Object.defineProperty(window, 'location', { configurable: true, value: { ...ubicacionReal, reload: recargar } })
})
afterEach(() => Object.defineProperty(window, 'location', { configurable: true, value: ubicacionReal }))

const Zona = () => {
  const { activeVenue } = useAuth()
  return <p>{`sucursal abierta: ${activeVenue?.slug ?? '—'} · ${activeVenue?.timezone}`}</p>
}
/** Una pantalla que guarda la zona: «Información de la sucursal» o la configuración de PlayTelecom. */
const Guarda = () => {
  const avisarDeZona = useAvisoDeZona()
  return ['America/Tijuana', 'America/Mexico_City'].map(z => <button key={z} onClick={() => avisarDeZona(z)}>{`guardar ${z}`}</button>)
}
const guardar = (zona: string) => userEvent.click(screen.getByRole('button', { name: `guardar ${zona}` }))
const cerrar = async () => {
  await userEvent.click(document.querySelector('[toast-close]')!)
  await waitFor(() => expect(aviso()).toBeNull())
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
                <Guarda />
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

  it('si la persona lo cierra, la siguiente relectura no se lo vuelve a poner', async () => {
    const releer = await abrir()
    h.zona = 'America/Tijuana'
    await releer()
    await cerrar()
    h.nombre = 'Centro Histórico'
    await releer()
    expect(aviso()).toBeNull()

    // … pero si la zona vuelve a cambiar, sí (Codex r1 #5).
    h.zona = 'America/Cancun'
    await releer()
    expect(aviso()).not.toBeNull()
  })

  it('si una persona lo cerró y entra otra en la misma pestaña, a la otra también le sale', async () => {
    const releer = await abrir()
    h.zona = 'America/Tijuana'
    await releer()
    await cerrar()
    h.persona = 'u2'
    await releer()
    expect(aviso()).not.toBeNull()
  })

  describe('a quien la guarda, directo', () => {
    it('una lectura de la sesión que ya venía con la zona de antes no lo quita (Codex r2 #1)', async () => {
      const releer = await abrir()
      await guardar('America/Tijuana')
      expect(aviso()).not.toBeNull()
      h.nombre = 'Centro Histórico' // la sesión se releyó, todavía con la zona de antes
      await releer()
      expect(aviso()).not.toBeNull()
    })

    it('al releer la sesión con la zona nueva sigue habiendo uno solo', async () => {
      const releer = await abrir()
      await guardar('America/Tijuana')
      h.zona = 'America/Tijuana'
      await releer()
      await waitFor(() => expect(screen.getAllByText('timezoneChanged.title')).toHaveLength(1))
    })

    it('si lo cerró y la vuelve a guardar, le sale otra vez aunque sea la misma zona (Codex r3 #3)', async () => {
      const releer = await abrir()
      await guardar('America/Tijuana')
      h.zona = 'America/Tijuana'
      await releer()
      await cerrar()
      await guardar('America/Tijuana')
      expect(aviso()).not.toBeNull()
    })

    it('si regresa a la de antes, se quita', async () => {
      await abrir()
      await guardar('America/Tijuana')
      await guardar('America/Mexico_City')
      await waitFor(() => expect(aviso()).toBeNull())
    })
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
