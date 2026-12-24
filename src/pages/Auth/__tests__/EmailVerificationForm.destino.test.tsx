import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const getAuthStatus = vi.fn()
vi.mock('@/api', () => ({ default: { post: vi.fn(async () => ({ data: { success: true } })) } }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))
vi.mock('@/components/ui/input-otp', () => ({
  InputOTP: ({ onComplete }: { onComplete: (v: string) => void }) => <button onClick={() => onComplete('123456')}>poner código</button>,
  InputOTPGroup: () => null,
  InputOTPSlot: () => null,
}))

import { EmailVerificationForm } from '../components/EmailVerificationForm'

const Pantalla = ({ wizardVersion }: { wizardVersion?: number }) => {
  useQuery({ queryKey: ['status'], queryFn: () => getAuthStatus(), retry: false })
  return <EmailVerificationForm email="duena@avoqado.test" wizardVersion={wizardVersion} />
}

const verificar = async (sesion: object, wizardVersion?: number) => {
  getAuthStatus.mockResolvedValue(sesion)
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={['/auth/verify-email']}>
        <Routes>
          <Route path="/auth/verify-email" element={<Pantalla wizardVersion={wizardVersion} />} />
          <Route path="/setup" element={<div>ALTA NUEVA</div>} />
          <Route path="/onboarding" element={<div>ALTA VIEJA</div>} />
          <Route path="/login" element={<div>LOGIN</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  fireEvent.click(screen.getByText('poner código'))
}

describe('a dónde va quien acaba de poner el código de su correo', () => {
  beforeEach(() => getAuthStatus.mockReset())

  it('inició sesión en otro navegador (sin el recado del registro): el SERVIDOR dice que su alta es la nueva', async () => {
    await verificar({ authenticated: true, user: { wizardVersion: 2 } })
    expect(await screen.findByText('ALTA NUEVA')).toBeInTheDocument()
  })

  it('viene del registro y el SERVIDOR no lo dice: vale el recado', async () => {
    await verificar({ authenticated: true, user: { wizardVersion: null } }, 2)
    expect(await screen.findByText('ALTA NUEVA')).toBeInTheDocument()
  })

  it('una cuenta del alta vieja sigue en la suya', async () => {
    await verificar({ authenticated: true, user: { wizardVersion: 1 } })
    expect(await screen.findByText('ALTA VIEJA')).toBeInTheDocument()
  })

  it('sin sesión: a iniciar sesión', async () => {
    await verificar({ authenticated: false })
    expect(await screen.findByText('LOGIN')).toBeInTheDocument()
  })
})
