/** hz:446f6f48:D1 — aprobar los documentos de una sucursal suspendida no la reactiva, y la pantalla lo dice antes y después. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, expect, it, vi } from 'vitest'
import i18n from '@/i18n'
import KYCReview from '../KYCReview'

const m = vi.hoisted(() => ({ toast: vi.fn(), getKYCReview: vi.fn(), approveKYC: vi.fn() }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: m.toast }) }))
vi.mock('@/services/superadmin.service', () => ({ superadminAPI: { getKYCReview: m.getKYCReview, approveKYC: m.approveKYC } }))
vi.mock('@/utils/datetime', async original => ({
  ...(await original<object>()),
  useVenueDateTime: () => ({ formatDate: () => '23 dic' }),
}))

const abrir = async (status: string) => {
  m.getKYCReview.mockResolvedValue({
    venue: { id: 'v1', name: 'Estética Luna', slug: 'luna', entityType: 'PERSONA_FISICA', status, kycStatus: 'IN_REVIEW' },
    owner: { firstName: 'Ana', lastName: 'Ruiz', email: 'ana@example.com', phone: null },
    documents: {},
    bankInfo: {},
  })
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/superadmin/kyc/v1']}>
        <Routes>
          <Route path="/superadmin/kyc/:venueId" element={<KYCReview />} />
          <Route path="*" element={null} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  fireEvent.click(await screen.findByRole('button', { name: 'Aprobar KYC' }))
}
const confirmar = async () => {
  const botones = await screen.findAllByRole('button', { name: 'Aprobar KYC', hidden: true })
  const aprobar = botones[botones.length - 1]
  act(() => {
    aprobar.click()
    aprobar.click() // el doble toque manda una sola aprobación
  })
  await waitFor(() => expect(m.toast).toHaveBeenCalled())
  expect(m.approveKYC).toHaveBeenCalledTimes(1)
  return m.toast.mock.calls[0][0].description as string
}

beforeEach(async () => {
  vi.clearAllMocks()
  await i18n.changeLanguage('es')
})

it('suspendida: avisa que seguirá suspendida y no promete que ya puede cobrar', async () => {
  m.approveKYC.mockResolvedValue({ status: 'ADMIN_SUSPENDED' })
  await abrir('ADMIN_SUSPENDED')
  expect(await screen.findByText(/seguirá suspendida o cerrada/)).toBeInTheDocument()
  expect(await confirmar()).toBe('Los documentos de Estética Luna quedaron aprobados. La sucursal sigue suspendida o cerrada.')
})

it('nueva: el mismo aviso de siempre', async () => {
  m.approveKYC.mockResolvedValue({ status: 'ACTIVE' })
  await abrir('PENDING_ACTIVATION')
  expect(await screen.findByText(/Esto les permitirá aceptar pagos/)).toBeInTheDocument()
  expect(await confirmar()).toBe('Estética Luna ha sido aprobado y ahora puede aceptar pagos.')
})
