/**
 * D1 · «Vender en» en la ficha del producto: sólo la casilla habilita «Guardar», y entonces guardar NO toca el producto.
 * Arnés copiado de `productId.iva.test.tsx`, más los canales de delivery y el permiso.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

// Radix Select usa pointer capture, que jsdom no trae. Funciones planas, NO vi.fn() (mockReset: true las vaciaría).
Element.prototype.hasPointerCapture = () => false
Element.prototype.setPointerCapture = () => {}
Element.prototype.releasePointerCapture = () => {}

const svc = vi.hoisted(() => ({
  getProduct: vi.fn(),
  updateProduct: vi.fn(),
  getMenuCategories: vi.fn(),
  getModifierGroups: vi.fn(),
  deleteProduct: vi.fn(),
  getIvaPorProducto: vi.fn(),
  IVA_QUERY_KEY: (venueId: string) => ['iva-por-producto', venueId] as const,
}))
vi.mock('@/services/menu.service', () => svc)
const delivery = vi.hoisted(() => ({ getChannels: vi.fn(), ponerProductoEnCanales: vi.fn() }))
vi.mock('@/services/delivery.service', () => delivery)
const puesto = vi.hoisted(() => ({ role: undefined as string | undefined }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ role: puesto.role, can: (p: string) => p === 'delivery-channels:manage' }) }))
vi.mock('@/hooks/use-tier-feature-access', async importOriginal => ({
  ...(await importOriginal<typeof import('@/hooks/use-tier-feature-access')>()),
  useTierFeatureAccess: (f: string) => ({
    hasAccess: f === 'DELIVERY_CHANNELS',
    isLoading: false,
    isResolved: true,
    requiredTier: 'PREMIUM',
  }),
}))
vi.mock('@/services/inventory.service', () => ({ recipesApi: { get: vi.fn() } }))
vi.mock('@/api', () => ({ default: { patch: vi.fn(), get: vi.fn() } }))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'v1', venueSlug: 'mi-tienda', venue: { id: 'v1', organizationId: 'o1' } }),
}))
const toastMock = vi.hoisted(() => vi.fn())
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: toastMock }) }))
const migas = vi.hoisted(() => ({ setCustomSegment: () => undefined, clearCustomSegment: () => undefined }))
vi.mock('@/context/BreadcrumbContext', () => ({ useBreadcrumb: () => migas }))
vi.mock('@/hooks/use-image-uploader', () => ({
  useImageUploader: () => ({
    uploading: false,
    imageUrl: null,
    imageForCrop: null,
    crop: { x: 0, y: 0 },
    zoom: 1,
    onCropComplete: () => undefined,
    handleFileUpload: () => undefined,
    handleCropConfirm: () => undefined,
    handleFileRemove: () => undefined,
    setImageForCrop: () => undefined,
    setCrop: () => undefined,
    setZoom: () => undefined,
  }),
}))
vi.mock('@/pages/Inventory/components/ProductWizardDialog', () => ({ ProductWizardDialog: () => null }))
vi.mock('@/features/master-catalog/use-master-catalog-error', () => ({ useMasterCatalogError: () => () => false }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'es-MX' } }),
}))

import ProductId from '../productId'

const producto = {
  id: 'p1',
  venueId: 'v1',
  name: 'Café en grano',
  sku: 'CAFE-001',
  gtin: '',
  description: '',
  price: 250,
  type: 'REGULAR',
  imageUrl: null,
  categoryId: 'c1',
  category: { id: 'c1', name: 'Café' },
  modifierGroups: [],
  trackInventory: false,
  inventoryMethod: null,
  ivaTratamiento: 'IVA_16',
}
const rappi = {
  id: 'l1',
  venueId: 'v1',
  provider: 'RAPPI',
  status: 'ACTIVE',
  orderAcceptanceMode: 'AUTO',
  autoSyncMenu: true,
  lastMenuSyncAt: null,
  externalLocationId: 'ext',
  config: { productoIds: ['otro'] },
}

function renderFicha() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/menumaker/products/p1']}>
        <Routes>
          <Route path="/menumaker/products/:productId" element={<ProductId />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return { qc }
}
const guardarBtn = () => screen.getByRole('button', { name: /save|guardar/i })

beforeEach(() => {
  puesto.role = undefined
  svc.getProduct.mockResolvedValue(producto)
  svc.getMenuCategories.mockResolvedValue([{ id: 'c1', name: 'Café' }])
  svc.getModifierGroups.mockResolvedValue([])
  svc.getIvaPorProducto.mockResolvedValue({ encendido: true, bloqueos: [], avisos: [], facturasSinSello: [] })
  svc.updateProduct.mockResolvedValue(producto)
  delivery.getChannels.mockResolvedValue([rappi])
  delivery.ponerProductoEnCanales.mockResolvedValue([{ linkId: 'l1', dentro: true }])
})

describe('ficha del producto: casilla «Vender en» (D1)', () => {
  it('con la ficha sin cambios, marcar sólo Rappi habilita «Guardar», y guardar pone el producto en Rappi sin tocar el producto', async () => {
    renderFicha()
    const casilla = await screen.findByRole('checkbox', { name: 'Rappi' })
    expect(casilla).not.toBeChecked()
    expect(guardarBtn()).toBeDisabled()
    await userEvent.click(casilla)
    expect(guardarBtn()).toBeEnabled()
    await userEvent.click(guardarBtn())
    await waitFor(() => expect(delivery.ponerProductoEnCanales).toHaveBeenCalledExactlyOnceWith('v1', 'p1', { l1: true }))
    expect(svc.updateProduct).not.toHaveBeenCalled()
  })

  it('a quien sólo maneja el reparto le quedan su casilla y «Guardar», aunque el producto sea sólo para ver (hz:e8fc64b1:D6)', async () => {
    puesto.role = 'WAITER'
    renderFicha()
    const casilla = await screen.findByRole('checkbox', { name: 'Rappi' })
    expect(screen.getByText('products.soloVer')).toBeInTheDocument()
    expect(screen.getByDisplayValue(producto.name)).toBeDisabled()
    await userEvent.click(casilla)
    await userEvent.click(guardarBtn())
    await waitFor(() => expect(delivery.ponerProductoEnCanales).toHaveBeenCalledExactlyOnceWith('v1', 'p1', { l1: true }))
    expect(svc.updateProduct).not.toHaveBeenCalled()
  })

  it('tras guardar sólo la casilla, ésta sigue al canal: si después lo quitan desde Delivery, sale desmarcada', async () => {
    delivery.getChannels
      .mockResolvedValueOnce([rappi]) // al abrir
      .mockResolvedValueOnce([{ ...rappi, config: { productoIds: ['otro', 'p1'] } }]) // la lectura tras guardar
      .mockResolvedValue([rappi]) // alguien lo quitó desde la pantalla del canal
    const { qc } = renderFicha()
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Rappi' }))
    await userEvent.click(guardarBtn())
    await waitFor(() => expect(delivery.ponerProductoEnCanales).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(guardarBtn()).toBeDisabled())
    expect(screen.getByRole('checkbox', { name: 'Rappi' })).toBeChecked()
    await act(() => qc.invalidateQueries({ queryKey: ['deliveryChannels', 'v1'] }))
    await waitFor(() => expect(screen.getByRole('checkbox', { name: 'Rappi' })).not.toBeChecked())
    expect(guardarBtn()).toBeDisabled()
  })

  it('guardar sólo la casilla y fallar avisa «No se pudo agregar a Rappi» (con el motivo), sin decir que el producto se guardó', async () => {
    delivery.ponerProductoEnCanales.mockRejectedValue({ response: { data: { message: 'motivo del servidor' } } })
    renderFicha()
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Rappi' }))
    await userEvent.click(guardarBtn())
    await waitFor(() =>
      expect(toastMock).toHaveBeenCalledWith({
        title: 'venderEn.noSePudoAgregar',
        description: 'motivo del servidor',
        variant: 'destructive',
      }),
    )
    expect(toastMock).not.toHaveBeenCalledWith(expect.objectContaining({ title: 'venderEn.falloAgregar' }))
    expect(toastMock).not.toHaveBeenCalledWith(expect.objectContaining({ title: 'products.detail.toasts.saved' }))
  })

  // 🔴 Codex impl r1 #3: mientras el producto se guarda, otra persona lo agrega a Uber y la lectura nueva llega antes de `aplicar`.
  it('si a media guardada alguien lo agrega a Uber, sólo se manda Rappi (lo único que tocó esta persona)', async () => {
    const uber = { ...rappi, id: 'l2', provider: 'UBER_EATS' }
    delivery.getChannels
      .mockResolvedValueOnce([rappi, uber])
      .mockResolvedValue([rappi, { ...uber, config: { productoIds: ['otro', 'p1'] } }])
    let soltar!: (v: unknown) => void
    svc.updateProduct.mockReturnValue(new Promise(r => (soltar = r)))
    const { qc } = renderFicha()
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Rappi' }))
    const precio = await screen.findByDisplayValue('250')
    await userEvent.clear(precio)
    await userEvent.type(precio, '260')
    await userEvent.click(guardarBtn())
    await waitFor(() => expect(svc.updateProduct).toHaveBeenCalledTimes(1))

    await act(() => qc.invalidateQueries({ queryKey: ['deliveryChannels', 'v1'] }))
    await waitFor(() => expect(screen.getByRole('checkbox', { name: 'Uber Eats' })).toBeChecked())
    await act(async () => soltar(producto))

    await waitFor(() => expect(delivery.ponerProductoEnCanales).toHaveBeenCalledExactlyOnceWith('v1', 'p1', { l1: true }))
  })

  it('si cambió algo más, primero se guarda el producto y luego se pone en Rappi', async () => {
    renderFicha()
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Rappi' }))
    const precio = await screen.findByDisplayValue('250')
    await userEvent.clear(precio)
    await userEvent.type(precio, '260')
    await userEvent.click(guardarBtn())
    await waitFor(() => expect(delivery.ponerProductoEnCanales).toHaveBeenCalledExactlyOnceWith('v1', 'p1', { l1: true }))
    expect(svc.updateProduct).toHaveBeenCalledTimes(1)
    expect(svc.updateProduct.mock.calls[0][2]).not.toHaveProperty('venderEn')
    expect(svc.updateProduct.mock.invocationCallOrder[0]).toBeLessThan(delivery.ponerProductoEnCanales.mock.invocationCallOrder[0])
  })
})
