import { render, screen } from '@testing-library/react'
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

  it('los dos idiomas traen los mismos textos de error', () => {
    expect(Object.keys(en.errors)).toEqual(Object.keys(es.errors))
  })
})
