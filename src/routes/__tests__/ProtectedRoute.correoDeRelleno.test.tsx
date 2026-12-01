// Quien se dio de alta sólo con PIN tiene un correo interno de relleno. Al impersonarlo, la ruta protegida lo manda a
// «Verifica tu correo»: la dirección NO debe llevar ese correo (se ve en la barra y queda en el historial).
import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { ProtectedRoute } from '@/routes/ProtectedRoute'
import { EmailVerifiedRoute } from '@/routes/EmailVerifiedRoute'

const RELLENO = 'tpv-un-negocio-1764500000000-ab12cd@internal.avoqado.io'
const m = vi.hoisted(() => ({ email: '' }))

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    user: { email: m.email, emailVerified: false, role: 'WAITER', venues: [] },
    isAuthenticated: true,
    isLoading: false,
    logout: () => undefined,
  }),
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))

function Destino() {
  const location = useLocation()
  return <output data-testid="destino">{location.pathname + location.search}</output>
}

function montar(guardia: JSX.Element) {
  render(
    <MemoryRouter initialEntries={['/protegida']}>
      <Routes>
        <Route path="/auth/verify-email" element={<Destino />} />
        <Route element={guardia}>
          <Route path="/protegida" element={<div>adentro</div>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  )
}

describe('Verifica tu correo: el correo de relleno no va en la dirección', () => {
  beforeEach(() => {
    m.email = RELLENO
  })

  it('ProtectedRoute (impersonar a alguien sólo con PIN) manda a /auth/verify-email sin el correo', () => {
    montar(<ProtectedRoute />)
    expect(screen.getByTestId('destino').textContent).toBe('/auth/verify-email')
  })

  it('EmailVerifiedRoute tampoco lo pone en la dirección', () => {
    montar(<EmailVerifiedRoute />)
    expect(screen.getByTestId('destino').textContent).toBe('/auth/verify-email')
  })

  it('un correo real sí viaja en la dirección, como siempre', () => {
    m.email = 'ana@ejemplo.com'
    montar(<ProtectedRoute />)
    expect(screen.getByTestId('destino').textContent).toBe('/auth/verify-email?email=ana%40ejemplo.com')
  })
})
