/**
 * hz:a3cf9914:D31 (Codex r1 #3 y #4): «Identidad de marca» guarda con la ruta de la sucursal: pide «Editar datos de la sucursal» y manda
 * sólo lo que cambió (antes mandaba los cuatro campos siempre, con `null` en los vacíos).
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { EditBrandIdentityModal } from '../EditBrandIdentityModal'

const m = vi.hoisted(() => ({
  permisos: ['venues:edit-info'] as string[],
  get: vi.fn(),
  put: vi.fn(async (_url: string, _body?: unknown) => ({ data: {} })),
  venue: { venueId: 'v1', venueSlug: 'mi-sucursal', venue: { name: 'Mi sucursal' } },
}))
vi.mock('@/api', () => ({ default: { get: m.get, put: m.put } }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => m.venue }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: (p: string) => m.permisos.includes(p) }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: () => undefined }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'es' } }) }))
vi.mock('@/firebase', () => ({ storage: {}, buildStoragePath: (p: string) => p }))
vi.mock('firebase/storage', () => ({ getDownloadURL: async () => '', ref: () => ({}), uploadBytesResumable: () => ({}) }))

const pintar = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <EditBrandIdentityModal open onClose={() => undefined} />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  m.put.mockClear()
  m.get.mockResolvedValue({
    data: { id: 'v1', name: 'Mi sucursal', logo: 'https://x/logo.png', logoFull: null, heroImageUrl: null, primaryColor: '#111111' },
  })
})

describe('EditBrandIdentityModal · permiso y lo que manda (D31)', () => {
  it('con la casilla y sin cambios: «Completar» no reenvía nada (ni borra el logo con un null)', async () => {
    m.permisos = ['venues:edit-info']
    pintar()
    await userEvent.click(await screen.findByText('onlineBooking.brandIdentity.next'))
    await userEvent.click(screen.getByText('onlineBooking.brandIdentity.complete'))
    await waitFor(() => expect(m.put).toHaveBeenCalled())
    expect(m.put.mock.calls[0][1]).toEqual({})
  })

  it('🔴 sin «Editar datos de la sucursal»: «Completar» apagado y dice por qué', async () => {
    m.permisos = []
    pintar()
    await userEvent.click(await screen.findByText('onlineBooking.brandIdentity.next'))
    expect(screen.getByText('onlineBooking.brandIdentity.complete').closest('button')).toBeDisabled()
    expect(screen.getByText('onlineBooking.brandIdentity.needPermission')).toBeInTheDocument()
  })
})
