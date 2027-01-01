/**
 * hz:ddfcd1d0:D1 (La Galeterie, 30-nov): la ficha de una categoría no traía dónde escribir su nombre («Bizcochero» no se podía
 * corregir a «Bizcochera»), aunque el servidor ya lo acepta en el PATCH. Ahora «Nombre» es el primer campo de la ficha.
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
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, o?: Record<string, unknown>) => (o?.count !== undefined ? `${k}:${o.count}` : k),
    i18n: { language: 'es-MX' },
  }),
}))

import CategoryId from '../categoryId'

function categoria(name: string) {
  return { id: 'c1', name, active: true, menus: [], products: [], availableFrom: null, availableUntil: null, availableDays: [] }
}

function pintar() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const invalidar = vi.spyOn(qc, 'invalidateQueries')
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/categories/c1']}>
        <Routes>
          <Route path="/categories/:categoryId" element={<CategoryId />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return { invalidar }
}

const campoNombre = () => screen.findByLabelText('forms.name') as Promise<HTMLInputElement>
const botonGuardar = () => screen.getByRole('button', { name: 'categoryDetail.buttons.save' })

beforeEach(() => {
  toast.mockReset()
  svc.updateMenuCategory.mockReset()
  svc.updateMenuCategory.mockResolvedValue({})
  svc.getMenus.mockResolvedValue([])
  svc.getProducts.mockResolvedValue([])
  svc.getMenuCategory.mockResolvedValue(categoria('Bizcochero'))
})

describe('cambiar el nombre de una categoría', () => {
  it('la ficha trae el campo «Nombre» con el nombre actual, y «Guardar» apagado mientras nada cambie', async () => {
    pintar()

    expect((await campoNombre()).value).toBe('Bizcochero')
    expect(botonGuardar()).toBeDisabled()
  })

  it('escribir otro nombre y guardar lo manda al servidor, sin espacios de sobra', async () => {
    pintar()

    fireEvent.change(await campoNombre(), { target: { value: '  Bizcochera ' } })
    await waitFor(() => expect(botonGuardar()).toBeEnabled())
    fireEvent.click(botonGuardar())

    await waitFor(() => expect(svc.updateMenuCategory).toHaveBeenCalledTimes(1))
    expect(svc.updateMenuCategory).toHaveBeenCalledWith('v1', 'c1', expect.objectContaining({ name: 'Bizcochera' }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'categoryDetail.toasts.saved' })))
  })

  it('al guardar se refrescan las listas que enseñan el nombre de la categoría', async () => {
    const { invalidar } = pintar()

    fireEvent.change(await campoNombre(), { target: { value: 'Bizcochera' } })
    await waitFor(() => expect(botonGuardar()).toBeEnabled())
    fireEvent.click(botonGuardar())

    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'categoryDetail.toasts.saved' })))
    for (const llave of ['categories', 'menu-categories', 'menuCategories']) {
      expect(invalidar).toHaveBeenCalledWith({ queryKey: [llave, 'v1'] })
    }
  })

  it('sin nombre no se guarda y dice por qué', async () => {
    pintar()

    fireEvent.change(await campoNombre(), { target: { value: '   ' } })
    await waitFor(() => expect(botonGuardar()).toBeEnabled())
    fireEvent.click(botonGuardar())

    expect(await screen.findByText('forms.validation.nameRequired')).toBeInTheDocument()
    expect(svc.updateMenuCategory).not.toHaveBeenCalled()
  })

  it('un nombre nuevo sigue las reglas del alta: de 3 a 30 letras', async () => {
    pintar()

    fireEvent.change(await campoNombre(), { target: { value: 'Bi' } })
    await waitFor(() => expect(botonGuardar()).toBeEnabled())
    fireEvent.click(botonGuardar())
    expect(await screen.findByText('forms.validation.nameMinLength')).toBeInTheDocument()

    fireEvent.change(await campoNombre(), { target: { value: 'B'.repeat(31) } })
    fireEvent.click(botonGuardar())
    expect(await screen.findByText('forms.validation.nameMaxLength')).toBeInTheDocument()
    expect(svc.updateMenuCategory).not.toHaveBeenCalled()
  })

  it('un nombre viejo que no cumple esas reglas no impide guardar la ficha (categorías importadas)', async () => {
    svc.getMenuCategory.mockResolvedValue(categoria('Té'))
    pintar()

    // Queda igual que el guardado (los espacios se recortan), pero el formulario ya tiene un cambio y deja guardar.
    fireEvent.change(await campoNombre(), { target: { value: 'Té ' } })
    await waitFor(() => expect(botonGuardar()).toBeEnabled())
    fireEvent.click(botonGuardar())

    await waitFor(() => expect(svc.updateMenuCategory).toHaveBeenCalledTimes(1))
    expect(svc.updateMenuCategory).toHaveBeenCalledWith('v1', 'c1', {}) // el nombre no cambió: no viaja (hz:8095744c:D15)
  })
})
