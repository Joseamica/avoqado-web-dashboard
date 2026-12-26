/**
 * hz:0adff0ce:D2 · «Opcional (cliente elige)» nunca dejó elegir a nadie: la página de reservas lo trataba como «paga en el local».
 * Ya no se ofrece; un servicio que lo tenga guardado lo enseña como lo que es, sin cambiarlo solo.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const red = vi.hoisted(() => ({ politica: 'inherit', t: (k: string, o?: { defaultValue?: string }) => o?.defaultValue ?? k }))
vi.mock('@/api', () => {
  const get = async (url: string) => ({
    data: /products\/svc1/.test(url)
      ? {
          id: 'svc1',
          name: 'Corte',
          type: 'APPOINTMENTS_SERVICE',
          price: 200,
          categoryId: 'cat1',
          active: true,
          upfrontPolicy: red.politica,
        }
      : [],
  })
  return { default: { get, put: get, post: get, patch: get, delete: get } }
})
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'v1', venue: { id: 'v1', name: 'Negocio' }, fullBasePath: '/venues/negocio' }),
}))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true, canAny: () => true, canAll: () => true }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: () => {} }) }))
vi.mock('@/hooks/use-image-uploader', () => ({
  useImageUploader: () => ({ crop: { x: 0, y: 0 }, zoom: 1, setImageUrl: () => {}, resetImage: () => {}, initializeWithExistingUrl: () => {} }),
}))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: red.t, i18n: { language: 'es' } }),
  Trans: () => null,
  initReactI18next: { type: '3rdParty', init: () => {} },
}))

import { ServiceFormDialog } from '../ServiceFormDialog'

const abrir = async (politica: string) => {
  red.politica = politica
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <ServiceFormDialog open onOpenChange={() => {}} mode="edit" productId="svc1" />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  await screen.findByDisplayValue('Corte')
  return screen.getByLabelText('Política de pago anticipado') as HTMLSelectElement
}

describe('Servicio › «Política de pago anticipado»', () => {
  beforeEach(() => vi.clearAllMocks())

  it('ofrece sólo lo que la página de reservas sí hace', async () => {
    const lista = await abrir('inherit')
    expect([...lista.options].map(o => o.value)).toEqual(['inherit', 'required', 'at_venue'])
  })

  it('el que ya decía «Opcional» lo sigue enseñando, sin cambiarlo solo', async () => {
    const lista = await abrir('optional')
    expect(lista.value).toBe('optional')
    expect(lista.selectedOptions[0].textContent).toBe('Opcional (ya no está disponible)')
  })
})
