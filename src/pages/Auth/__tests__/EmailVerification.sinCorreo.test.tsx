// Quien se dio de alta sólo con PIN tiene un correo interno de relleno. Si llega a «Verifica tu correo» (p. ej. al impersonarlo),
// la pantalla no lo enseña ni finge que le mandó un código: dice que esa cuenta no tiene correo.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'

const RELLENO = 'tpv-un-negocio-1764500000000-ab12cd@internal.avoqado.io'

vi.mock('@/services/auth.service', () => ({
  getAuthStatus: async () => ({ authenticated: true, user: { email: RELLENO, emailVerified: false } }),
}))
vi.mock('@/api', () => ({ __esModule: true, default: { get: vi.fn(), post: vi.fn() } }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/components/theme-toggle', () => ({ ThemeToggle: () => null }))
vi.mock('@/components/language-switcher', () => ({ default: () => null }))
// Llaves de texto que la pantalla pidió en algún render (para ver si hubo un parpadeo de otra tarjeta).
const pedidas = vi.hoisted(() => [] as string[])
vi.mock('react-i18next', async () => {
  const es = (await import('@/locales/es/auth.json')).default as Record<string, unknown>
  const t = (key: string) => {
    pedidas.push(key)
    const v = key
      .replace(/^auth:/, '')
      .split('.')
      .reduce<any>((o, k) => o?.[k], es)
    return typeof v === 'string' ? v : key
  }
  return { useTranslation: () => ({ t, i18n: { language: 'es' } }) }
})

import EmailVerification from '../EmailVerification'

describe('Verifica tu correo: cuenta sin correo (sólo PIN)', () => {
  it('no enseña el correo de relleno ni ofrece código; dice que la cuenta no tiene correo', async () => {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[`/auth/verify-email?email=${encodeURIComponent(RELLENO)}`]}>
          <Routes>
            <Route path="/auth/verify-email" element={<EmailVerification />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )
    expect(await screen.findByText('Esta cuenta no tiene correo')).toBeInTheDocument()
    expect(document.body.textContent).not.toContain('@internal.avoqado.io')
    expect(document.body.textContent).not.toContain('Hemos enviado un código')
    expect(screen.queryByText('Reenviar código de verificación')).not.toBeInTheDocument()
    // La salida sigue ahí: sin ella, quien llegó aquí se queda atorado.
    expect(screen.getByRole('button', { name: 'Volver al inicio de sesión' })).toBeInTheDocument()
  })

  it('sin correo en la dirección (así llega al impersonar) toma el de la sesión y nunca pinta «Correo No Encontrado»', async () => {
    pedidas.length = 0
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={['/auth/verify-email']}>
          <Routes>
            <Route path="/auth/verify-email" element={<EmailVerification />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )
    expect(await screen.findByText('Esta cuenta no tiene correo')).toBeInTheDocument()
    expect(document.body.textContent).not.toContain('@internal.avoqado.io')
    expect(screen.getByRole('button', { name: 'Volver al inicio de sesión' })).toBeInTheDocument()
    // Ni un instante la tarjeta de «no hay correo» con «Ir a Registro»: la sesión sí trae uno (de relleno).
    expect(pedidas).not.toContain('verification.noEmailTitle')
    expect(pedidas).not.toContain('verification.goToSignup')
  })
})
