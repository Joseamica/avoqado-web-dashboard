/**
 * Codex ronda 7, P3: un intento de alta con Google abandonado (se fue a /signup, dio «atrás») vivía 30 min
 * en sessionStorage; el login NORMAL con Google lo arrastraba y el callback mostraba «Ya tenías una
 * cuenta…» a quien sólo quería entrar. Iniciar sesión con Google lo descarta antes de salir a Google.
 */
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, expect, it, vi } from 'vitest'

const loginWithGoogle = vi.fn()
const auth = vi.hoisted(() => ({ isLoading: false, isSigningIn: false }))
vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ login: vi.fn(), loginWithGoogle, ...auth, loginError: null, clearLoginError: vi.fn() }),
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'es' } }) }))

import { UserAuthForm } from '../UserAuthForm'
import { GOOGLE_SIGNUP_INTENT_KEY, guardarIntentoDeAltaGoogle } from '@/lib/googleSignupIntent'

beforeEach(() => {
  Object.assign(auth, { isLoading: false, isSigningIn: false })
  sessionStorage.clear()
  loginWithGoogle.mockReset().mockResolvedValue(undefined)
})

it('🔴 «Iniciar sesión con Google» descarta un intento de alta abandonado antes de ir a Google', async () => {
  guardarIntentoDeAltaGoogle({ legalVersion: 'v1', launchCampaignCode: 'POS22MX' })
  expect(sessionStorage.getItem(GOOGLE_SIGNUP_INTENT_KEY)).not.toBeNull()

  render(
    <MemoryRouter>
      <UserAuthForm />
    </MemoryRouter>,
  )
  const boton = screen.getAllByRole('button').find(b => /google/i.test(b.textContent ?? ''))!
  fireEvent.click(boton)

  await waitFor(() => expect(loginWithGoogle).toHaveBeenCalled())
  expect(sessionStorage.getItem(GOOGLE_SIGNUP_INTENT_KEY)).toBeNull()
})

it('D11: el login ofrece «¿No tienes una cuenta? Regístrate» con liga real a /signup', async () => {
  const [es, en] = await Promise.all([import('@/locales/es/auth.json'), import('@/locales/en/auth.json')])
  expect(es.login.signUp).toBe('Regístrate')
  expect(en.login.signUp).toBe('Sign up')

  render(
    <MemoryRouter>
      <UserAuthForm />
    </MemoryRouter>,
  )
  expect(screen.getByText(/login\.noAccount/)).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'login.signUp' })).toHaveAttribute('href', '/signup')
})

it('D11: «Regístrate» conserva la oferta y las UTMs con que llegó al login', () => {
  render(
    <MemoryRouter initialEntries={['/login?oferta=pos-22&utm_source=meta']}>
      <UserAuthForm />
    </MemoryRouter>,
  )
  expect(screen.getByRole('link', { name: 'login.signUp' })).toHaveAttribute('href', '/signup?oferta=pos-22&utm_source=meta')
})

it('mientras se revisa si ya había sesión se puede escribir, pero nada sale; «Iniciando sesión…» sólo se lee al entrar (hz:18da2479:D2)', () => {
  const pintar = () => (
    <MemoryRouter>
      <UserAuthForm />
    </MemoryRouter>
  )
  const apagados = () => screen.getAllByRole('button').filter(b => (b as HTMLButtonElement).disabled).map(b => b.textContent)
  auth.isLoading = true
  const { rerender, container } = render(pintar())
  expect(container.querySelectorAll('input:disabled')).toHaveLength(0)
  expect(apagados()).toEqual(['login.signInButton', 'login.continueWithGoogle'])
  fireEvent.change(container.querySelector('#email')!, { target: { value: 'a@b.co' } })

  auth.isLoading = false
  rerender(pintar())
  expect(apagados()).toEqual([])
  expect(container.querySelector('#email')).toHaveValue('a@b.co')

  Object.assign(auth, { isLoading: true, isSigningIn: true })
  rerender(pintar())
  expect(screen.getByRole('button', { name: 'login.signingIn' })).toBeDisabled()
  expect(container.querySelector('#email')).toBeDisabled()
})
