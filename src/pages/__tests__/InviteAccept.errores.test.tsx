import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { StrictMode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import InviteAccept from '@/pages/InviteAccept'
import es from '@/locales/es/inviteAccept.json'
import en from '@/locales/en/inviteAccept.json'
import { useAuth } from '@/context/AuthContext'
import api from '@/api'

// Una liga vencida decía «ya ha sido utilizada» (hz:f5c19a81:D2). El servidor contesta 410 si venció y 404 si se usó, se canceló o no existe.

vi.mock('@/context/AuthContext', () => ({ useAuth: vi.fn() }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/api', () => ({ __esModule: true, default: { get: vi.fn(), post: vi.fn() } }))
vi.mock('react-i18next', async () => {
  const textos = (await import('@/locales/es/inviteAccept.json')).default as Record<string, any>
  const t = (key: string) => key.split('.').reduce<any>((nodo, parte) => nodo?.[parte], textos) ?? key
  const translation = { t, i18n: { language: 'es' } }
  return { useTranslation: () => translation }
})

const abrirCon = (status: number) => {
  vi.mocked(api.get).mockRejectedValue({ response: { status } })
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/invite/tok-123']}>
        <Routes>
          <Route path="/invite/:token" element={<InviteAccept />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(useAuth).mockReturnValue({ isAuthenticated: false, user: null, loginWithGoogle: vi.fn() } as any)
})

describe('InviteAccept — la liga ya no sirve', () => {
  it('vencida (410): dice que venció y que pida otra, no que ya se usó', async () => {
    abrirCon(410)
    expect(await screen.findByText('Invitación Expirada')).toBeInTheDocument()
    expect(screen.getByText('Esta invitación ya venció. Pide una nueva a quien te invitó.')).toBeInTheDocument()
    expect(screen.queryByText(/utilizada|se usó/)).not.toBeInTheDocument()
  })

  it('usada, cancelada o inexistente (404): dice que ya se usó o no está disponible, no que venció', async () => {
    abrirCon(404)
    expect(await screen.findByText('Invitación Inválida')).toBeInTheDocument()
    expect(screen.getByText(/ya se usó o ya no está disponible/)).toBeInTheDocument()
    expect(screen.queryByText(/venció/)).not.toBeInTheDocument()
  })

  it('liga mal copiada (400 por formato): sigue siendo «Invitación Inválida», no un problema de conexión (Codex r1 #2)', async () => {
    abrirCon(400)
    expect(await screen.findByText('Invitación Inválida')).toBeInTheDocument()
    expect(screen.queryByText('No pudimos abrir tu invitación')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument()
  })

  it('los dos idiomas traen los mismos textos de error', () => {
    expect(Object.keys(en.errors)).toEqual(Object.keys(es.errors))
    expect(Object.keys(en)).toContain('loadFailedTitle')
  })
})

// Sin red o con el servidor en 500, una liga buena decía «Invitación Inválida» y sólo ofrecía ir a iniciar sesión (hz:84cb2a92:D1).
describe('InviteAccept — no se pudo leer la invitación', () => {
  it.each([
    ['sin red (sin respuesta)', {}],
    ['servidor en 500', { response: { status: 500 } }],
  ])('%s: no dice que es inválida y «Reintentar» la vuelve a leer', async (_caso, falla) => {
    vi.mocked(api.get)
      .mockRejectedValueOnce(falla)
      .mockResolvedValueOnce({
        data: {
          id: 'inv-1',
          email: 'ana@ejemplo.com',
          role: 'WAITER',
          roleDisplayName: 'Mesero',
          organizationName: 'Un negocio',
          venueName: 'Sucursal',
          inviterName: 'Dueña',
          expiresAt: '2999-01-01T00:00:00.000Z',
          status: 'PENDING',
          pinRequired: false,
          userAlreadyHasPassword: false,
        },
      })
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={['/invite/tok-123']}>
          <Routes>
            <Route path="/invite/:token" element={<InviteAccept />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )
    expect(await screen.findByText('No pudimos abrir tu invitación')).toBeInTheDocument()
    expect(screen.queryByText('Invitación Inválida')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))

    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2))
    expect(await screen.findByText('Únete al Equipo')).toBeInTheDocument()
    expect(screen.queryByText('No pudimos abrir tu invitación')).not.toBeInTheDocument()
  })

  it('la lectura tiene tope de tiempo: una conexión que nunca contesta no deja «Cargando invitación...» para siempre (Codex r1 #1)', async () => {
    abrirCon(500)
    await screen.findByText('No pudimos abrir tu invitación')
    expect(api.get).toHaveBeenCalledWith('/api/v1/invitations/tok-123', expect.objectContaining({ timeout: expect.any(Number) }))
  })

  it('una respuesta vieja no pisa a la última: vencida no se mezcla con «Reintentar» (Codex r1 #3)', async () => {
    let fallaTarde: (e: unknown) => void = () => {}
    vi.mocked(api.get)
      .mockImplementationOnce(() => new Promise((_ok, falla) => (fallaTarde = falla)))
      .mockRejectedValueOnce({ response: { status: 410 } })
    render(
      <StrictMode>
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter initialEntries={['/invite/tok-123']}>
            <Routes>
              <Route path="/invite/:token" element={<InviteAccept />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      </StrictMode>,
    )
    expect(await screen.findByText('Invitación Expirada')).toBeInTheDocument()
    await act(async () => fallaTarde({ response: { status: 503 } }))
    expect(screen.getByText('Esta invitación ya venció. Pide una nueva a quien te invitó.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument()
  })
})

// hz:99e19f75:D15: quien entra con su contraseña ahora cae aquí; sin salida, no podía volver a lo suyo.
describe('InviteAccept — «Ahora no»', () => {
  const abrir = (isAuthenticated: boolean, userAlreadyHasPassword: boolean) => {
    vi.mocked(useAuth).mockReturnValue({
      isAuthenticated,
      user: isAuthenticated ? { email: 'ana@ejemplo.com' } : null,
      loginWithGoogle: vi.fn(),
    } as any)
    vi.mocked(api.get).mockResolvedValue({
      data: {
        id: 'inv-1',
        email: 'ana@ejemplo.com',
        role: 'WAITER',
        roleDisplayName: 'Mesero',
        organizationName: 'Un negocio',
        venueName: 'Sucursal',
        inviterName: 'Dueña',
        expiresAt: '2999-01-01T00:00:00.000Z',
        status: 'PENDING',
        userAlreadyHasPassword,
      },
    })
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={['/invite/tok-123']}>
          <Routes>
            <Route path="/invite/:token" element={<InviteAccept />} />
            <Route path="/" element={<div>INICIO</div>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )
  }

  it.each([
    ['con contraseña', true],
    ['cuenta sin contraseña (Google)', false],
  ])('con la sesión abierta, %s: «Ahora no» la regresa al inicio sin aceptar nada', async (_caso, conContrasena) => {
    abrir(true, conContrasena)
    fireEvent.click(await screen.findByRole('button', { name: 'Ahora no' }))
    expect(await screen.findByText('INICIO')).toBeInTheDocument()
    expect(api.post).not.toHaveBeenCalled()
  })

  it('sin sesión no sale: no hay inicio al que volver; sale «¿Olvidaste tu contraseña?»', async () => {
    abrir(false, true)
    expect(await screen.findByRole('link', { name: '¿Olvidaste tu contraseña?' })).toHaveAttribute('href', '/auth/forgot-password')
    expect(screen.queryByRole('button', { name: 'Ahora no' })).not.toBeInTheDocument()
  })

  it('«Inicia sesión aquí» regresa a la invitación que abrió, no a otra', async () => {
    abrir(false, false)
    expect(await screen.findByRole('link', { name: 'Inicia sesión aquí' })).toHaveAttribute('href', '/login?returnTo=%2Finvite%2Ftok-123')
  })
})
