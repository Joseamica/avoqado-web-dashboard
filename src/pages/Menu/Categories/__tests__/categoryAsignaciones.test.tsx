/**
 * La ficha de una categoría sólo manda sus MENÚS y sus PRODUCTOS si el dueño los cambió (hz:5fad4f26:D1, auditoría r2).
 *
 * Antes los reenviaba en cada guardado. Con una ficha abierta desde antes, guardar sólo el nombre o el área regresaba la
 * categoría a un menú del que otro gerente la había quitado, o le devolvía un producto que ya había movido; y si arrastraba una
 * asignación vieja a un menú de otra sucursal, el servidor rechazaba el guardado entero.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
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
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/mi-tienda' }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: () => undefined }) }))
vi.mock('@/hooks/use-tier-feature-access', () => ({
  useTierFeatureAccess: () => ({ hasAccess: true, isResolved: true, requiredTier: 'PRO', isLoading: false }),
}))
vi.mock('@/components/alert-dialog', () => ({ default: () => null }))
vi.mock('@/components/SatKeyPicker', () => ({ SatKeyPicker: () => null }))
vi.mock('@/components/PrintStationField', () => ({ PrintStationField: () => null }))
vi.mock('@/components/venue-tier-badge', () => ({ VenueTierBadge: () => null }))
const migas = vi.hoisted(() => ({ setCustomSegment: () => undefined, clearCustomSegment: () => undefined }))
vi.mock('@/context/BreadcrumbContext', () => ({ useBreadcrumb: () => migas }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'es-MX' } }) }))

import CategoryId from '../categoryId'

const MENUS = [
  { id: 'm-comida', name: 'Comida' },
  { id: 'm-cena', name: 'Cena' },
  { id: 'm-desayuno', name: 'Desayuno' },
]
const PRODUCTOS = [
  { id: 'p-concha', name: 'Concha', productGroupId: null, productGroupName: null },
  { id: 'p-dona', name: 'Dona', productGroupId: null, productGroupName: null },
]
/** La categoría como la da el servidor: en «Comida» y «Cena», con la concha. */
const categoria = (over: Record<string, unknown> = {}) => ({
  id: 'c1',
  name: 'Bizcochero',
  active: true,
  menus: [{ menu: MENUS[0] }, { menu: MENUS[1] }],
  products: [PRODUCTOS[0]],
  availableFrom: null,
  availableUntil: null,
  availableDays: [],
  reportArea: null,
  ...over,
})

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
  return qc
}

const ESPERA = { timeout: 5000 }
const botonGuardar = () => screen.getByRole('button', { name: 'categoryDetail.buttons.save' })
const campoNombre = () => screen.findByLabelText('forms.name', undefined, ESPERA) as Promise<HTMLInputElement>
/** El cuerpo del guardado número `n` (el tercer argumento de `updateMenuCategory`). */
const enviado = async (n = 1) => {
  await waitFor(() => expect(svc.updateMenuCategory).toHaveBeenCalledTimes(n), ESPERA)
  return svc.updateMenuCategory.mock.calls[n - 1][2] as Record<string, unknown>
}
const ids = (lista: unknown) => (lista as Array<{ value: string }>).map(x => x.value)
async function cambiarElNombre(nombre: string) {
  fireEvent.change(await campoNombre(), { target: { value: nombre } })
  await waitFor(() => expect(botonGuardar()).toBeEnabled(), ESPERA)
}
async function elegirArea(area: string) {
  const user = userEvent.setup()
  await user.click(await screen.findByRole('combobox', { name: 'categoryDetail.reports.areaLabel' }, ESPERA))
  await user.click(await screen.findByRole('option', { name: area }, ESPERA))
  await waitFor(() => expect(botonGuardar()).toBeEnabled(), ESPERA)
}

beforeEach(() => {
  svc.updateMenuCategory.mockReset()
  svc.updateMenuCategory.mockResolvedValue({})
  svc.getMenus.mockResolvedValue(MENUS)
  svc.getProducts.mockResolvedValue(PRODUCTOS)
  svc.getMenuCategory.mockResolvedValue(categoria())
  svc.getMenuCategories.mockResolvedValue([{ id: 'c2', name: 'Francesero', reportArea: 'Panadería' }])
})

describe('menús y productos de la categoría: sólo viajan si el dueño los cambió', { timeout: 20_000 }, () => {
  it('🔴 guardar sólo el ÁREA no manda los menús ni los productos', async () => {
    pintar()

    await elegirArea('Panadería')
    fireEvent.click(botonGuardar())

    const cuerpo = await enviado()
    expect(cuerpo).toMatchObject({ reportArea: 'Panadería' })
    expect(cuerpo).not.toHaveProperty('avoqadoMenus')
    expect(cuerpo).not.toHaveProperty('avoqadoProducts')
  })

  it('🔴 guardar sólo el NOMBRE tampoco', async () => {
    pintar()

    await cambiarElNombre('Bizcochera')
    fireEvent.click(botonGuardar())

    const cuerpo = await enviado()
    expect(cuerpo).toMatchObject({ name: 'Bizcochera' })
    expect(cuerpo).not.toHaveProperty('avoqadoMenus')
    expect(cuerpo).not.toHaveProperty('avoqadoProducts')
  })

  it('quitar un menú manda los menús como quedaron, y no los productos', async () => {
    pintar()

    fireEvent.click(await screen.findByText('Cena', undefined, ESPERA)) // la X del chip
    await waitFor(() => expect(botonGuardar()).toBeEnabled(), ESPERA)
    fireEvent.click(botonGuardar())

    const cuerpo = await enviado()
    expect(ids(cuerpo.avoqadoMenus)).toEqual(['m-comida'])
    expect(cuerpo).not.toHaveProperty('avoqadoProducts')
  })

  it('agregar un producto manda los productos como quedaron, y no los menús', async () => {
    const user = userEvent.setup()
    pintar()

    await user.click((await screen.findByText('Concha', undefined, ESPERA)).closest('button')!)
    await user.click(await screen.findByRole('option', { name: 'Dona' }, ESPERA))
    await user.keyboard('{Escape}')
    fireEvent.click(botonGuardar())

    const cuerpo = await enviado()
    expect(ids(cuerpo.avoqadoProducts)).toEqual(['p-concha', 'p-dona'])
    expect(cuerpo).not.toHaveProperty('avoqadoMenus')
  })

  it('quitar un menú y volver a ponerlo deja todo como estaba: no viaja', async () => {
    const user = userEvent.setup()
    pintar()

    fireEvent.click(await screen.findByText('Cena', undefined, ESPERA))
    await user.click(screen.getByText('Comida').closest('button')!)
    await user.click(await screen.findByRole('option', { name: 'Cena' }, ESPERA))
    await user.keyboard('{Escape}')
    fireEvent.click(botonGuardar())

    expect(await enviado()).not.toHaveProperty('avoqadoMenus')
  })

  it('después de guardar los menús, el siguiente guardado (del nombre) ya no los vuelve a mandar', async () => {
    pintar()

    fireEvent.click(await screen.findByText('Cena', undefined, ESPERA))
    await waitFor(() => expect(botonGuardar()).toBeEnabled(), ESPERA)
    fireEvent.click(botonGuardar())
    expect(ids((await enviado(1)).avoqadoMenus)).toEqual(['m-comida'])

    await cambiarElNombre('Bizcochera')
    fireEvent.click(botonGuardar())
    expect(await enviado(2)).not.toHaveProperty('avoqadoMenus')
  })

  it('🔴 si otro gerente la quitó de un menú y la ficha se vuelve a leer, enseña lo de hoy y guardar el área no lo revierte', async () => {
    const qc = pintar()
    expect(await screen.findByText('Cena', undefined, ESPERA)).toBeInTheDocument()

    // Mientras la ficha está abierta, otro gerente la quita de «Cena» y le mueve la concha a otra categoría.
    svc.getMenuCategory.mockResolvedValue(categoria({ menus: [{ menu: MENUS[0] }], products: [] }))
    await act(async () => {
      await qc.invalidateQueries({ queryKey: ['category', 'c1'] })
    })
    await waitFor(() => expect(screen.queryByText('Cena')).not.toBeInTheDocument(), ESPERA)
    expect(screen.queryByText('Concha')).not.toBeInTheDocument()

    await elegirArea('Panadería')
    fireEvent.click(botonGuardar())

    const cuerpo = await enviado()
    expect(cuerpo).not.toHaveProperty('avoqadoMenus')
    expect(cuerpo).not.toHaveProperty('avoqadoProducts')
  })

  it('si el dueño YA cambió sus menús, una nueva lectura no le pisa lo que eligió', async () => {
    const qc = pintar()
    fireEvent.click(await screen.findByText('Cena', undefined, ESPERA)) // el dueño la quita de «Cena»

    svc.getMenuCategory.mockResolvedValue(categoria({ name: 'Bizcochero', description: 'otro cambio' }))
    await act(async () => {
      await qc.invalidateQueries({ queryKey: ['category', 'c1'] })
    })

    expect(screen.queryByText('Cena')).not.toBeInTheDocument()
    fireEvent.click(botonGuardar())
    expect(ids((await enviado()).avoqadoMenus)).toEqual(['m-comida'])
  })

  it('🔴 si otro gerente hizo el MISMO cambio de menú, deja de ser un cambio pendiente: lo que cambie después no se revierte (auditoría r3)', async () => {
    const qc = pintar()
    // Cada lectura se pinta antes de la siguiente (en la vida real llegan con segundos de diferencia).
    const releer = async (over: Record<string, unknown>) => {
      svc.getMenuCategory.mockResolvedValue(categoria(over))
      await act(async () => {
        await qc.invalidateQueries({ queryKey: ['category', 'c1'] })
        await new Promise(resolve => setTimeout(resolve, 0))
      })
    }
    fireEvent.click(await screen.findByText('Cena', undefined, ESPERA)) // el dueño la quita de «Cena» y no guarda

    // Otro gerente la quita de «Cena» también: el servidor ya dice lo mismo que eligió el dueño.
    await releer({ menus: [{ menu: MENUS[0] }] })
    // Después ese gerente la agrega a «Desayuno». La ficha del dueño se vuelve a leer y lo enseña.
    await releer({ menus: [{ menu: MENUS[0] }, { menu: MENUS[2] }] })
    expect(await screen.findByText('Desayuno', undefined, ESPERA)).toBeInTheDocument()

    // El dueño cambia sólo el área y guarda: no reenvía su selección vieja (sin «Desayuno»), que la sacaría de ese menú.
    await elegirArea('Panadería')
    fireEvent.click(botonGuardar())

    const cuerpo = await enviado()
    expect(cuerpo).toMatchObject({ reportArea: 'Panadería' })
    expect(cuerpo).not.toHaveProperty('avoqadoMenus')
  })
})
