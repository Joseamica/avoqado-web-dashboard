import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import InviteAccept from '@/pages/InviteAccept'
import { useAuth } from '@/context/AuthContext'
import api from '@/api'

// El PIN de la invitación sólo acepta números: lo que no es dígito ni entra al campo.

vi.mock('@/context/AuthContext', () => ({ useAuth: vi.fn() }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/api', () => ({ __esModule: true, default: { get: vi.fn(), post: vi.fn() } }))
vi.mock('@/services/auth.service', () => ({
  authService: { getAuthStatus: vi.fn().mockResolvedValue({ authenticated: false, user: null }) },
}))
vi.mock('react-i18next', () => {
  const t = (key: string) => key
  const translation = { t, i18n: { language: 'es' } }
  return { useTranslation: () => translation }
})

const mockedApi = vi.mocked(api) as unknown as { get: ReturnType<typeof vi.fn>; post: ReturnType<typeof vi.fn> }

const INVITATION = {
  id: 'inv-1',
  email: 'invited@test.com',
  role: 'WAITER',
  roleDisplayName: null,
  organizationName: 'Org de prueba',
  venueName: 'Sucursal',
  inviterName: 'Ana López',
  expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
  status: 'PENDING',
  firstName: null,
  lastName: null,
  userAlreadyHasPassword: false,
  existsInDifferentOrg: false,
  requirePin: true,
}

beforeEach(() => {
  vi.clearAllMocks()
  sessionStorage.clear()
  mockedApi.get.mockResolvedValue({ data: INVITATION })
  vi.mocked(useAuth).mockReturnValue({ isAuthenticated: false, user: null, loginWithGoogle: vi.fn() } as any)
})

describe('InviteAccept — campo PIN', () => {
  it('teclear ab12 deja 12', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/invite/tok-123']}>
          <Routes>
            <Route path="/invite/:token" element={<InviteAccept />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )
    const campo = (await screen.findByLabelText(/labels.pinRequired/i)) as HTMLInputElement

    await userEvent.type(campo, 'ab12')

    expect(campo.value).toBe('12')
  })

  it('pegar «12-34» manda pin 1234 al aceptar', async () => {
    mockedApi.post.mockResolvedValue({ data: {} })
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/invite/tok-123']}>
          <Routes>
            <Route path="/invite/:token" element={<InviteAccept />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )
    const campo = (await screen.findByLabelText(/labels.pinRequired/i)) as HTMLInputElement
    await userEvent.type(document.querySelector('#firstName') as HTMLElement, 'Ana')
    await userEvent.type(document.querySelector('#lastName') as HTMLElement, 'López')
    await userEvent.type(document.querySelector('#password') as HTMLElement, 'Contrasena-Larga-123')
    await userEvent.type(document.querySelector('#confirmPassword') as HTMLElement, 'Contrasena-Larga-123')
    await userEvent.click(campo)
    await userEvent.paste('12-34')
    expect(campo.value).toBe('1234')
    const enviar = document.querySelector('button[type="submit"]') as HTMLButtonElement
    await waitFor(() => expect(enviar).toBeEnabled())
    await userEvent.click(enviar)
    await waitFor(() => expect(mockedApi.post).toHaveBeenCalled())
    expect(mockedApi.post.mock.calls[0][1]).toMatchObject({ pin: '1234' })
  })

  it('cuenta con contraseña: un PIN de 8 dice por qué en cuanto se escribe, no sólo al enviar', async () => {
    mockedApi.get.mockResolvedValue({ data: { ...INVITATION, userAlreadyHasPassword: true } })
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/invite/tok-123']}>
          <Routes>
            <Route path="/invite/:token" element={<InviteAccept />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )
    const campo = (await waitFor(() => {
      const el = document.querySelector('#verify-pin')
      if (!el) throw new Error('sin campo')
      return el
    })) as HTMLInputElement
    await userEvent.type(campo, '12345678')
    expect(screen.getByText('validation.pinOcho')).toBeInTheDocument()
    expect(document.querySelector('button[type="submit"]')).toBeDisabled()
  })

  it('cuenta con contraseña: tras «PIN no disponible», cambiar a uno de 8 quita el aviso viejo y dice por qué no sirve', async () => {
    mockedApi.get.mockResolvedValue({ data: { ...INVITATION, userAlreadyHasPassword: true } })
    mockedApi.post.mockRejectedValueOnce({
      response: { status: 409, data: { message: 'PIN no disponible. Por favor, elige otro diferente.' } },
    })
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/invite/tok-123']}>
          <Routes>
            <Route path="/invite/:token" element={<InviteAccept />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )
    const campo = (await waitFor(() => {
      const el = document.querySelector('#verify-pin')
      if (!el) throw new Error('sin campo')
      return el
    })) as HTMLInputElement
    await userEvent.type(document.querySelector('#verify-password') as HTMLElement, 'Contrasena-Larga-123')
    await userEvent.type(campo, '4821')
    await userEvent.click(document.querySelector('button[type="submit"]') as HTMLButtonElement)
    expect(await screen.findByText('PIN no disponible. Por favor, elige otro diferente.')).toBeInTheDocument()

    await userEvent.clear(campo)
    await userEvent.type(campo, '12345678')
    expect(screen.queryByText('PIN no disponible. Por favor, elige otro diferente.')).not.toBeInTheDocument()
    expect(screen.getByText('validation.pinOcho')).toBeInTheDocument()
    expect(document.querySelector('button[type="submit"]')).toBeDisabled()
  })

  it('cuenta nueva: pegar «1234-567890» deja los 10 dígitos (el guion no cuenta para el tope)', async () => {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={['/invite/tok-123']}>
          <Routes>
            <Route path="/invite/:token" element={<InviteAccept />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )
    const campo = (await screen.findByLabelText(/labels.pinRequired/i)) as HTMLInputElement
    await userEvent.click(campo)
    await userEvent.paste('1234-567890')
    expect(campo.value).toBe('1234567890')
  })

  it('cuenta con contraseña: pegar «1234-567890» deja 10 dígitos; «12-34-56-78» dice por qué el de 8 no sirve; 11 dice el formato', async () => {
    mockedApi.get.mockResolvedValue({ data: { ...INVITATION, userAlreadyHasPassword: true } })
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={['/invite/tok-123']}>
          <Routes>
            <Route path="/invite/:token" element={<InviteAccept />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )
    const campo = (await waitFor(() => {
      const el = document.querySelector('#verify-pin')
      if (!el) throw new Error('sin campo')
      return el
    })) as HTMLInputElement
    await userEvent.click(campo)
    await userEvent.paste('1234-567890')
    expect(campo.value).toBe('1234567890')

    await userEvent.clear(campo)
    await userEvent.paste('12-34-56-78')
    expect(campo.value).toBe('12345678')
    expect(screen.getByText('validation.pinOcho')).toBeInTheDocument()

    await userEvent.clear(campo)
    await userEvent.paste('12345678901')
    expect(campo.value).toBe('12345678901')
    expect(screen.getByText('validation.pinFormat')).toBeInTheDocument()
    expect(document.querySelector('button[type="submit"]')).toBeDisabled()
  })
})
