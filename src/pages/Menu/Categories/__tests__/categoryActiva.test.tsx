/**
 * hz:10fba840:D1: si el SERVIDOR rechazaba el cambio, el botón «Activa/Pausada» se quedaba al revés de lo guardado y el aviso decía
 * «Request failed with status code 403».
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

const svc = vi.hoisted(() => ({
  getMenus: vi.fn(),
  getProducts: vi.fn(),
  getMenuCategory: vi.fn(),
  updateMenuCategory: vi.fn(),
  deleteMenuCategory: vi.fn(),
}))
vi.mock('@/services/menu.service', () => svc)
const toast = vi.hoisted(() => vi.fn())
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/mi-tienda' }) }))
vi.mock('@/hooks/use-tier-feature-access', () => ({ useTierFeatureAccess: () => ({ hasAccess: false, isResolved: true }) }))
vi.mock('@/components/alert-dialog', () => ({ default: () => null }))
vi.mock('@/components/SatKeyPicker', () => ({ SatKeyPicker: () => null }))
vi.mock('@/components/PrintStationField', () => ({ PrintStationField: () => null }))
vi.mock('@/components/venue-tier-badge', () => ({ VenueTierBadge: () => null }))
const migas = vi.hoisted(() => ({ setCustomSegment: vi.fn(), clearCustomSegment: vi.fn() }))
vi.mock('@/context/BreadcrumbContext', () => ({ useBreadcrumb: () => migas }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'es-MX' } }) }))

import CategoryId from '../categoryId'

const ACTIVA = 'forms.labels.active'
const PAUSADA = 'forms.labels.inactive'

function pintar(active: boolean) {
  svc.getMenuCategory.mockResolvedValue({ id: 'c1', name: 'Bebidas', active, menus: [], products: [], availableDays: [] })
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      <MemoryRouter initialEntries={['/categories/c1']}>
        <Routes>
          <Route path="/categories/:categoryId" element={<CategoryId />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  toast.mockReset()
  svc.updateMenuCategory.mockReset()
  svc.getMenus.mockResolvedValue([])
  svc.getProducts.mockResolvedValue([])
})

describe('activar o pausar una categoría', () => {
  it.each([
    [true, ACTIVA],
    [false, PAUSADA],
  ])('si el SERVIDOR lo rechaza (activa=%s), el botón regresa a como estaba y el aviso dice el motivo', async (active, comoEstaba) => {
    svc.updateMenuCategory.mockRejectedValue({
      message: 'Request failed with status code 403',
      response: { status: 403, data: { message: 'El motivo del servidor' } },
    })
    pintar(active)
    fireEvent.click(await screen.findByRole('button', { name: comoEstaba }))

    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith({
        title: 'categoryDetail.toasts.statusError',
        description: 'El motivo del servidor',
        variant: 'destructive',
      }),
    )
    expect(svc.updateMenuCategory).toHaveBeenCalledWith('v1', 'c1', { active: !active })
    expect(await screen.findByRole('button', { name: comoEstaba })).toBeEnabled()
  })

  it('sin respuesta del SERVIDOR regresa igual y pone su propio texto, no el de axios', async () => {
    svc.updateMenuCategory.mockRejectedValue(new Error('Network Error'))
    pintar(true)
    fireEvent.click(await screen.findByRole('button', { name: ACTIVA }))

    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'categoryDetail.toasts.statusErrorDesc' })),
    )
    expect(await screen.findByRole('button', { name: ACTIVA })).toBeEnabled()
  })

  it('si lo acepta, se queda en el nuevo estado', async () => {
    svc.updateMenuCategory.mockResolvedValue({})
    pintar(true)
    // El SERVIDOR ya la devuelve pausada cuando la ficha se vuelve a leer.
    svc.getMenuCategory.mockResolvedValue({ id: 'c1', name: 'Bebidas', active: false, menus: [], products: [], availableDays: [] })
    fireEvent.click(await screen.findByRole('button', { name: ACTIVA }))

    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'categoryDetail.toasts.paused' })))
    expect(await screen.findByRole('button', { name: PAUSADA })).toBeEnabled()
  })
})
