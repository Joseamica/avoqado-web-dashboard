/**
 * Ficha de una categoría — apartado «Reportes» con su «Área» (hz:5fad4f26:D1, founder 1-dic-2026).
 *
 * El área es opcional y sólo para reportes. Se ELIGE de las que ya usa el negocio o se crea ahí mismo; si lo escrito es una que
 * ya existe con otras mayúsculas o acentos, se ofrece la existente y no una nueva (no conviven «Panaderia» y «Panadería»).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

const svc = vi.hoisted(() => ({
  getMenus: vi.fn(),
  getProducts: vi.fn(),
  getMenuCategory: vi.fn(),
  getMenuCategories: vi.fn(),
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
const migas = vi.hoisted(() => ({ setCustomSegment: vi.fn(), clearCustomSegment: vi.fn() }))
vi.mock('@/context/BreadcrumbContext', () => ({ useBreadcrumb: () => migas }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, o?: Record<string, unknown>) => (o?.name !== undefined ? `${k}:${o.name}` : k),
    i18n: { language: 'es-MX' },
  }),
}))

import CategoryId from '../categoryId'

function categoria(over: Record<string, unknown> = {}) {
  return {
    id: 'c1',
    name: 'Bizcochero',
    active: true,
    menus: [],
    products: [],
    availableFrom: null,
    availableUntil: null,
    availableDays: [],
    reportArea: null,
    ...over,
  }
}

function pintar() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/categories/c1']}>
        <Routes>
          <Route path="/categories/:categoryId" element={<CategoryId />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

// Con margen: la ficha completa tarda en pintarse cuando la máquina va cargada, y el área llega después de leer la categoría.
const ESPERA = { timeout: 5000 }
const selector = () => screen.findByRole('combobox', { name: 'categoryDetail.reports.areaLabel' }, ESPERA)
const esperarArea = async (texto: string) => {
  const boton = await selector()
  await waitFor(() => expect(boton).toHaveTextContent(texto), ESPERA)
}
const botonGuardar = () => screen.getByRole('button', { name: 'categoryDetail.buttons.save' })
const buscador = () => screen.findByPlaceholderText('categoryDetail.reports.searchPlaceholder', undefined, ESPERA)

beforeEach(() => {
  toast.mockReset()
  svc.updateMenuCategory.mockReset()
  svc.updateMenuCategory.mockResolvedValue({})
  svc.getMenus.mockResolvedValue([])
  svc.getProducts.mockResolvedValue([])
  svc.getMenuCategory.mockResolvedValue(categoria())
  // Las áreas del negocio salen de sus categorías (también de las subcategorías).
  svc.getMenuCategories.mockResolvedValue([
    { id: 'c1', name: 'Bizcochero', reportArea: null },
    { id: 'c2', name: 'Francesero', reportArea: 'Panadería' },
    { id: 'c3', name: 'Bebidas', reportArea: 'Cafetería', children: [{ id: 'c4', name: 'Tés', reportArea: 'Barra de tés' }] },
  ])
})

describe('área de reportes en la ficha de la categoría', { timeout: 20_000 }, () => {
  it('trae el apartado «Reportes» con «Área» en «Sin área», su ayuda, y «Guardar» apagado', async () => {
    pintar()

    expect(await selector()).toHaveTextContent('categoryDetail.reports.noArea')
    expect(screen.getByText('categoryDetail.reports.title')).toBeInTheDocument()
    expect(screen.getByText('categoryDetail.reports.areaHelp')).toBeInTheDocument()
    expect(botonGuardar()).toBeDisabled()
  })

  it('una categoría que ya tiene área la enseña', async () => {
    svc.getMenuCategory.mockResolvedValue(categoria({ reportArea: 'Panadería' }))
    pintar()

    await esperarArea('Panadería')
  })

  it('ofrece las áreas que ya usa el negocio y elegir una la manda al guardar', async () => {
    const user = userEvent.setup()
    pintar()

    await user.click(await selector())
    expect(await screen.findByRole('option', { name: 'Barra de tés' }, ESPERA)).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'Cafetería' })).toBeInTheDocument()
    await user.click(screen.getByRole('option', { name: 'Panadería' }))

    await esperarArea('Panadería')
    await waitFor(() => expect(botonGuardar()).toBeEnabled(), ESPERA)
    await user.click(botonGuardar())

    await waitFor(() => expect(svc.updateMenuCategory).toHaveBeenCalledTimes(1), ESPERA)
    expect(svc.updateMenuCategory).toHaveBeenCalledWith('v1', 'c1', expect.objectContaining({ reportArea: 'Panadería' }))
  })

  it('«+ Nueva área» crea una que no existe, sin espacios de sobra', async () => {
    const user = userEvent.setup()
    pintar()

    await user.click(await selector())
    await user.type(await buscador(), '  Barra  de jugos ')
    await user.click(await screen.findByRole('option', { name: 'categoryDetail.reports.newArea:Barra de jugos' }, ESPERA))

    await esperarArea('Barra de jugos')
    await user.click(botonGuardar())
    await waitFor(() => expect(svc.updateMenuCategory).toHaveBeenCalledTimes(1), ESPERA)
    expect(svc.updateMenuCategory).toHaveBeenCalledWith('v1', 'c1', expect.objectContaining({ reportArea: 'Barra de jugos' }))
  })

  it('si lo escrito ya existe con otros acentos o mayúsculas, ofrece la existente y NO «+ Nueva área»', async () => {
    const user = userEvent.setup()
    pintar()

    await user.click(await selector())
    await user.type(await buscador(), 'panaderia')

    expect(await screen.findByRole('option', { name: 'Panadería' }, ESPERA)).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: /categoryDetail\.reports\.newArea/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('option', { name: 'Cafetería' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('option', { name: 'Panadería' }))
    await user.click(botonGuardar())
    await waitFor(() => expect(svc.updateMenuCategory).toHaveBeenCalledTimes(1), ESPERA)
    expect(svc.updateMenuCategory).toHaveBeenCalledWith('v1', 'c1', expect.objectContaining({ reportArea: 'Panadería' }))
  })

  it('se puede quitar: «Sin área» manda null', async () => {
    svc.getMenuCategory.mockResolvedValue(categoria({ reportArea: 'Panadería' }))
    const user = userEvent.setup()
    pintar()

    await esperarArea('Panadería')
    await user.click(await selector())
    await user.click(await screen.findByRole('option', { name: 'categoryDetail.reports.noArea' }, ESPERA))

    await esperarArea('categoryDetail.reports.noArea')
    await user.click(botonGuardar())
    await waitFor(() => expect(svc.updateMenuCategory).toHaveBeenCalledTimes(1), ESPERA)
    expect(svc.updateMenuCategory).toHaveBeenCalledWith('v1', 'c1', expect.objectContaining({ reportArea: null }))
  })

  it('un guardado que no tocó el área manda la que ya tenía (no la borra)', async () => {
    svc.getMenuCategory.mockResolvedValue(categoria({ reportArea: 'Panadería' }))
    const user = userEvent.setup()
    pintar()

    const nombre = (await screen.findByLabelText('forms.name', undefined, ESPERA)) as HTMLInputElement
    await user.clear(nombre)
    await user.type(nombre, 'Bizcochera')
    await waitFor(() => expect(botonGuardar()).toBeEnabled(), ESPERA)
    await user.click(botonGuardar())

    await waitFor(() => expect(svc.updateMenuCategory).toHaveBeenCalledTimes(1), ESPERA)
    expect(svc.updateMenuCategory).toHaveBeenCalledWith(
      'v1',
      'c1',
      expect.objectContaining({ name: 'Bizcochera', reportArea: 'Panadería' }),
    )
  })
})
