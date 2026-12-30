import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, it, vi } from 'vitest'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'es' } }) }))
vi.mock('@/components/ui/select', () => import('@/test/nativeSelectShim'))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venue: { slug: 'demo', timezone: 'America/Mexico_City' } }) }))
vi.mock('@/hooks/use-image-uploader', () => ({
  useImageUploader: () => ({ resetImage: () => {}, initializeWithExistingUrl: () => {}, setImageForCrop: () => {} }),
}))
const { guardar, toast } = vi.hoisted(() => ({ guardar: vi.fn(), toast: vi.fn() }))
vi.mock('@/services/promotion.service', () => ({ default: { createPromotion: vi.fn(), updatePromotion: guardar } }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('../../hooks/useDiscountFormData', () => ({
  useDiscountFormData: () => ({ products: [{ id: 'a', name: 'Agua' }], dayOptions: [] }),
}))

import type { Promotion } from '@/types/promotion'
import { BundleEditor } from '../BundleEditor'

const editar = (status: Promotion['status']) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <BundleEditor
        open
        onClose={() => {}}
        venueId="ven1"
        onSaved={() => {}}
        editPromotion={
          {
            id: 'p1',
            name: 'Martes de 2x1',
            status,
            updatedAt: '2026-12-30T10:00:00.000Z',
            pricingMode: 'PER_UNIT',
            daysOfWeek: [],
            groups: [{ name: 'Bebida', options: [{ productId: 'a', quantity: 1, chargedQuantity: 1, priceDelta: 0 }] }],
          } as unknown as Promotion
        }
      />
    </QueryClientProvider>,
  )

beforeEach(() => vi.clearAllMocks())

it('un borrador se guarda como borrador', () => {
  editar('DRAFT')
  expect(screen.getByRole('button', { name: 'bundles.form.save' })).toBeInTheDocument()
  expect(screen.getByText('bundles.form.subtitle')).toBeInTheDocument()
})

// hz:15ec4b14:D17
it('🔴 una publicada dice que el cambio sale a la caja, y si no se puede guardar dice todos los motivos', async () => {
  const user = userEvent.setup()
  guardar.mockRejectedValue({ response: { data: { errors: ['No regala nada.', 'El producto «Agua» está desactivado.'] } } })
  editar('PUBLISHED')
  expect(screen.queryByText('bundles.form.subtitle')).not.toBeInTheDocument()
  expect(screen.getByText('bundles.form.subtitlePublished')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'bundles.form.savePublished' }))
  await waitFor(() =>
    expect(toast).toHaveBeenCalledWith({
      title: 'bundles.form.saveFailed',
      description: 'No regala nada. El producto «Agua» está desactivado.',
      variant: 'destructive',
    }),
  )
})

it('🔴 un doble clic guarda una sola vez, y después se puede volver a guardar', async () => {
  guardar.mockResolvedValue({})
  editar('DRAFT')
  const boton = screen.getByRole('button', { name: 'bundles.form.save' })
  await act(async () => {
    boton.click()
    boton.click()
  })
  expect(guardar).toHaveBeenCalledTimes(1)
  expect(guardar.mock.calls[0][2]).toMatchObject({ seenUpdatedAt: '2026-12-30T10:00:00.000Z' }) // no se guarda encima de lo que otra persona cambió
  await waitFor(() => expect(boton).toBeEnabled())
  await act(async () => boton.click())
  expect(guardar).toHaveBeenCalledTimes(2)
})
