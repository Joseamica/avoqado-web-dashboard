/**
 * Quitar un producto de una categoría (hz:5fad4f26:D11). El DUEÑO abre «Hamburguesas», toca la ✕ de «Hamburguesa BBQ» y guarda:
 * antes le salía «guardada» y la BBQ seguía ahí. Ahora el panel manda la lista EXPLÍCITA de los que quitó (`removedProductIds`) y
 * el servidor los pasa a «Sin categoría», donde se siguen vendiendo. En la ficha de la propia «Sin categoría» la ✕ no aplica.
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

const PRODUCTOS = [
  { id: 'p-bbq', name: 'Hamburguesa BBQ', productGroupId: null, productGroupName: null },
  { id: 'p-clasica', name: 'Hamburguesa clásica', productGroupId: null, productGroupName: null },
  { id: 'p-doble', name: 'Hamburguesa doble', productGroupId: null, productGroupName: null },
  { id: 'p-papas', name: 'Papas', productGroupId: null, productGroupName: null },
]
/** «Hamburguesas» como la da el servidor: con la BBQ y la clásica. */
const categoria = (over: Record<string, unknown> = {}) => ({
  id: 'c1',
  name: 'Hamburguesas',
  active: true,
  menus: [],
  products: [PRODUCTOS[0], PRODUCTOS[1]],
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
const enviado = async (n = 1) => {
  await waitFor(() => expect(svc.updateMenuCategory).toHaveBeenCalledTimes(n), ESPERA)
  return svc.updateMenuCategory.mock.calls[n - 1][2] as Record<string, unknown>
}
const ids = (lista: unknown) => (lista as Array<{ value: string }>).map(x => x.value)
/** El chip completo de un producto: enseña su nombre y, si se puede quitar, la ✕. */
const chip = async (nombre: string) => (await screen.findByText(nombre, undefined, ESPERA)).closest('div')!

beforeEach(() => {
  svc.updateMenuCategory.mockReset()
  svc.updateMenuCategory.mockResolvedValue({})
  svc.getMenus.mockResolvedValue([])
  svc.getProducts.mockResolvedValue(PRODUCTOS)
  svc.getMenuCategory.mockResolvedValue(categoria())
  svc.getMenuCategories.mockResolvedValue([])
})

describe('quitar un producto de la categoría', { timeout: 20_000 }, () => {
  it('🔴 la ✕ de la BBQ manda sólo la BBQ como quitada, y no reenvía los que quedan', async () => {
    pintar()

    const bbq = await chip('Hamburguesa BBQ')
    expect(bbq.querySelector('svg')).not.toBeNull() // con su ✕
    fireEvent.click(bbq)
    await waitFor(() => expect(botonGuardar()).toBeEnabled(), ESPERA)
    fireEvent.click(botonGuardar())

    const cuerpo = await enviado()
    expect(cuerpo.removedProductIds).toEqual(['p-bbq'])
    // Con dos fichas abiertas, la clásica pudo salir por la otra: reenviarla la regresaba sin aviso (auditoría r1).
    expect(cuerpo).not.toHaveProperty('avoqadoProducts')
  })

  it('🔴 el siguiente guardado no repite lo que ya se quitó ni lo que ya se agregó', async () => {
    const user = userEvent.setup()
    pintar()
    fireEvent.click(await chip('Hamburguesa BBQ'))
    await user.click((await chip('Hamburguesa clásica')).closest('button')!)
    await user.click(await screen.findByRole('option', { name: 'Papas' }, ESPERA))
    await user.keyboard('{Escape}')
    svc.getMenuCategory.mockReturnValue(new Promise(() => undefined)) // la ficha todavía no se vuelve a leer
    fireEvent.click(botonGuardar())
    expect(await enviado()).toMatchObject({ removedProductIds: ['p-bbq'], avoqadoProducts: [{ value: 'p-papas' }] })

    fireEvent.click(await chip('Hamburguesa clásica'))
    await waitFor(() => expect(botonGuardar()).toBeEnabled(), ESPERA)
    fireEvent.click(botonGuardar())

    const segundo = await enviado(2)
    expect(segundo.removedProductIds).toEqual(['p-clasica'])
    expect(segundo).not.toHaveProperty('avoqadoProducts')
  })

  it('🔴 debajo del campo dice que los que quites pasan a «Sin categoría»', async () => {
    pintar()
    expect(await screen.findByText('categoryDetail.products.removedGoToUncategorized', undefined, ESPERA)).toBeInTheDocument()
    expect(screen.queryByText('categoryDetail.products.cannotRemoveFromUncategorized')).not.toBeInTheDocument()
  })

  it('🔴 con la categoría pausada avisa que lo que quites se vuelve a vender en línea', async () => {
    svc.getMenuCategory.mockResolvedValue(categoria({ active: false }))
    pintar()
    expect(await screen.findByText('categoryDetail.products.removedFromPaused', undefined, ESPERA)).toBeInTheDocument()
    expect(screen.queryByText('categoryDetail.products.removedGoToUncategorized')).not.toBeInTheDocument()
  })

  it('🔴 una ficha abierta desde antes no manda como quitado lo que otra persona agregó mientras tanto', async () => {
    const qc = pintar()
    fireEvent.click(await chip('Hamburguesa BBQ')) // el dueño quita la BBQ y todavía no guarda

    // Mientras tanto otro gerente agrega la doble a «Hamburguesas»; la ficha se vuelve a leer.
    svc.getMenuCategory.mockResolvedValue(categoria({ products: [PRODUCTOS[0], PRODUCTOS[1], PRODUCTOS[2]] }))
    await act(async () => {
      await qc.invalidateQueries({ queryKey: ['category', 'c1'] })
    })
    fireEvent.click(botonGuardar())

    expect((await enviado()).removedProductIds).toEqual(['p-bbq'])
  })

  it('agregar un producto no manda quitados', async () => {
    const user = userEvent.setup()
    pintar()

    await user.click((await chip('Hamburguesa BBQ')).closest('button')!)
    await user.click(await screen.findByRole('option', { name: 'Papas' }, ESPERA))
    await user.keyboard('{Escape}')
    fireEvent.click(botonGuardar())

    const cuerpo = await enviado()
    expect(ids(cuerpo.avoqadoProducts)).toEqual(['p-papas']) // sólo el que se agregó
    expect(cuerpo).not.toHaveProperty('removedProductIds')
  })

  it('🔴 en la ficha de «Sin categoría» la ✕ está apagada, con su texto, y no se manda nada como quitado', async () => {
    svc.getMenuCategory.mockResolvedValue(categoria({ id: 'c1', name: 'Sin categoría' }))
    pintar()

    const bbq = await chip('Hamburguesa BBQ')
    expect(bbq.querySelector('svg')).toBeNull() // sin ✕
    expect(screen.getByText('categoryDetail.products.cannotRemoveFromUncategorized')).toBeInTheDocument()
    expect(screen.queryByText('categoryDetail.products.removedGoToUncategorized')).not.toBeInTheDocument()

    fireEvent.click(bbq)
    expect(screen.getByText('Hamburguesa BBQ')).toBeInTheDocument() // sigue ahí
    expect(botonGuardar()).toBeDisabled() // no cambió nada
  })

  it('🔴 en esa ficha tampoco se quita desde la lista; uno que no está sí se puede agregar', async () => {
    svc.getMenuCategory.mockResolvedValue(categoria({ name: 'Sin categoría' }))
    const user = userEvent.setup()
    pintar()

    await user.click((await chip('Hamburguesa BBQ')).closest('button')!)
    expect(await screen.findByRole('option', { name: 'Hamburguesa BBQ' }, ESPERA)).toHaveAttribute('aria-disabled', 'true')
    expect(screen.getByRole('option', { name: 'Papas' })).toHaveAttribute('aria-disabled', 'false')
  })

  it('🔴 «Sin categoria», sin acento, es la misma: su ✕ también está apagada', async () => {
    svc.getMenuCategory.mockResolvedValue(categoria({ name: 'SIN CATEGORIA' }))
    pintar()

    expect((await chip('Hamburguesa BBQ')).querySelector('svg')).toBeNull()
    expect(screen.getByText('categoryDetail.products.cannotRemoveFromUncategorized')).toBeInTheDocument()
  })
})
