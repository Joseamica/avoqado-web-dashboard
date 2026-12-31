/**
 * hz:8095744c:D15 · La ficha de una categoría manda sólo lo que esa persona cambió. Antes mandaba siempre el nombre, los días, el
 * horario, la estación y las claves del SAT: guardar el nombre regresaba el horario que otra persona acababa de cambiar.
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
// Los campos que no son cajas de texto, como cajas de texto: aquí se prueba qué viaja, no cómo se eligen.
vi.mock('@/components/SatKeyPicker', () => ({
  SatKeyPicker: (p: { type: string; value: string | null; onChange: (v: string | null) => void }) => (
    <input aria-label={`sat-${p.type}`} value={p.value ?? ''} onChange={e => p.onChange(e.target.value || null)} />
  ),
}))
vi.mock('@/components/PrintStationField', () => ({
  PrintStationField: (p: { value: string | null; onChange: (v: string | null) => void }) => (
    <input aria-label="estacion" value={p.value ?? ''} onChange={e => p.onChange(e.target.value || null)} />
  ),
}))
vi.mock('@/components/time-picker', () => ({
  default: (p: { value?: string; placeholder?: string; onChange?: (v: string) => void }) => (
    <input aria-label={p.placeholder} value={p.value ?? ''} onChange={e => p.onChange?.(e.target.value)} />
  ),
}))
vi.mock('@/components/venue-tier-badge', () => ({ VenueTierBadge: () => null }))
const migas = vi.hoisted(() => ({ setCustomSegment: () => undefined, clearCustomSegment: () => undefined }))
vi.mock('@/context/BreadcrumbContext', () => ({ useBreadcrumb: () => migas }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'es-MX' } }) }))

import CategoryId from '../categoryId'

const MENUS = [
  { id: 'm-comida', name: 'Comida' },
  { id: 'm-cena', name: 'Cena' },
]
const categoria = (over: Record<string, unknown> = {}) => ({
  id: 'c1',
  name: 'Bebidas',
  active: true,
  menus: [{ menu: MENUS[0] }, { menu: MENUS[1] }],
  products: [],
  availableFrom: '09:00',
  availableUntil: '12:00',
  availableDays: ['TUE', 'MON'],
  defaultSatProductKey: '50202306',
  defaultSatUnitKey: 'H87',
  printStationId: 'barra',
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
const NOMBRE = 'forms.name'
const DESDE = 'categoryDetail.placeholders.selectStartTime'
const HASTA = 'categoryDetail.placeholders.selectEndTime'
const campo = (cual: string) => screen.findByLabelText(cual, undefined, ESPERA) as Promise<HTMLInputElement>
const poner = async (cual: string, valor: string) => fireEvent.change(await campo(cual), { target: { value: valor } })
const boton = () => screen.getByRole('button', { name: 'categoryDetail.buttons.save' })
const guardar = async (n = 1) => {
  await waitFor(() => expect(boton()).toBeEnabled(), ESPERA)
  fireEvent.click(boton())
  await waitFor(() => expect(svc.updateMenuCategory).toHaveBeenCalledTimes(n), ESPERA)
  return svc.updateMenuCategory.mock.calls[n - 1][2]
}
/** Otra persona guardó y la ficha se vuelve a leer sola (volver a la pestaña). */
const releer = async (qc: QueryClient, over: Record<string, unknown>) => {
  svc.getMenuCategory.mockResolvedValue(categoria(over))
  await act(async () => {
    await qc.invalidateQueries({ queryKey: ['category', 'c1'] })
    await new Promise(r => setTimeout(r, 0))
  })
}

beforeEach(() => {
  svc.updateMenuCategory.mockReset()
  svc.updateMenuCategory.mockResolvedValue({})
  svc.getMenus.mockResolvedValue(MENUS)
  svc.getProducts.mockResolvedValue([])
  svc.getMenuCategory.mockResolvedValue(categoria())
  svc.getMenuCategories.mockResolvedValue([])
})

describe('la ficha de categoría manda sólo lo que esa persona cambió (hz:8095744c:D15)', { timeout: 20_000 }, () => {
  it('🔴 cambiar el nombre manda sólo el nombre', async () => {
    pintar()
    await poner(NOMBRE, 'Bebidas frías')
    expect(await guardar()).toEqual({ name: 'Bebidas frías' })
  })

  it.each([
    ['la estación', 'estacion', 'cocina', { printStationId: 'cocina' }],
    ['quitar la estación', 'estacion', '', { printStationId: null }],
    ['la clave de producto', 'sat-product', '50202300', { defaultSatProductKey: '50202300' }],
    ['la clave de unidad', 'sat-unit', 'E48', { defaultSatUnitKey: 'E48' }],
  ])('🔴 cambiar %s manda sólo eso', async (_, cual, valor, cuerpo) => {
    pintar()
    await poner(cual, valor)
    expect(await guardar()).toEqual(cuerpo)
  })

  it('🔴 el horario viaja completo aunque sólo cambie una hora: con la otra de otra persona quedaría al revés', async () => {
    pintar()
    await poner(HASTA, '13:00')
    expect(await guardar()).toEqual({ availableFrom: '09:00', availableUntil: '13:00' })
  })

  it('quitar el horario manda las dos horas vacías', async () => {
    pintar()
    await poner(DESDE, '')
    await poner(HASTA, '')
    expect(await guardar()).toEqual({ availableFrom: null, availableUntil: null })
  })

  it('🔴 quitar un día manda sólo los días', async () => {
    pintar()
    fireEvent.click(await screen.findByText('forms.daysOfWeek.tuesday', { selector: 'div,span' }, ESPERA)) // la X del chip
    expect(await guardar()).toEqual({ availableDays: ['MON'] })
  })

  it('cambiar algo y dejarlo como estaba no lleva ningún dato', async () => {
    pintar()
    await poner(NOMBRE, 'Otra')
    await poner(NOMBRE, 'Bebidas')
    expect(await guardar()).toEqual({})
  })

  it('🔴 si la ficha se vuelve a leer, enseña el horario de hoy, conserva lo escrito y no regresa nada', async () => {
    const qc = pintar()
    await poner(NOMBRE, 'Bebidas frías')
    await poner('estacion', 'cocina')
    await releer(qc, { availableFrom: '14:00', availableUntil: '18:00', defaultSatUnitKey: 'E48' })

    expect(await campo(DESDE)).toHaveValue('14:00')
    expect(await campo('sat-unit')).toHaveValue('E48')
    expect(await campo(NOMBRE)).toHaveValue('Bebidas frías')
    expect(await campo('estacion')).toHaveValue('cocina')
    expect(await guardar()).toEqual({ name: 'Bebidas frías', printStationId: 'cocina' })
  })

  it('🔴 si otra persona ya hizo el mismo cambio, deja de ser suyo: lo que esa persona cambie después no se regresa', async () => {
    const qc = pintar()
    await poner('estacion', 'cocina')
    await releer(qc, { printStationId: 'cocina' })
    await releer(qc, { printStationId: 'caja' })
    expect(await campo('estacion')).toHaveValue('caja')
    await poner(NOMBRE, 'Bebidas frías')
    expect(await guardar()).toEqual({ name: 'Bebidas frías' })
  })

  it('después de guardar, el siguiente guardado no repite lo anterior', async () => {
    pintar()
    await poner(NOMBRE, 'Bebidas frías')
    svc.getMenuCategory.mockResolvedValue(categoria({ name: 'Bebidas frías' }))
    await guardar(1)
    await waitFor(() => expect(svc.getMenuCategory).toHaveBeenCalledTimes(2), ESPERA)
    await poner('estacion', 'cocina')
    expect(await guardar(2)).toEqual({ printStationId: 'cocina' })
  })

  it('🔴 si no se supo si entró y lo regresa a como estaba, sí viaja', async () => {
    pintar()
    svc.updateMenuCategory.mockRejectedValueOnce(new Error('Network Error'))
    await poner(NOMBRE, 'Bebidas frías')
    await guardar(1)
    await waitFor(() => expect(svc.getMenuCategory).toHaveBeenCalledTimes(2), ESPERA)
    await poner(NOMBRE, 'Bebidas')
    expect(await guardar(2)).toEqual({ name: 'Bebidas' })
  })

  it('🔴 si la relectura dice que el horario sí entró, deja de ser suyo: no regresa el que otra persona ponga después', async () => {
    const qc = pintar()
    svc.updateMenuCategory.mockRejectedValueOnce(new Error('Network Error'))
    await poner(HASTA, '13:00') // viajan las dos horas, aunque sólo cambió una
    svc.getMenuCategory.mockResolvedValue(categoria({ availableUntil: '13:00' }))
    await guardar(1)
    await releer(qc, { availableUntil: '13:00' })
    await releer(qc, { availableFrom: '14:00', availableUntil: '18:00' })
    expect(await campo(DESDE)).toHaveValue('14:00')
    await poner(NOMBRE, 'Bebidas frías')
    expect(await guardar(2)).toEqual({ name: 'Bebidas frías' })
  })

  it('🔴 lo mismo con un menú que quitó y vuelve a poner', async () => {
    pintar()
    svc.updateMenuCategory.mockRejectedValueOnce(new Error('Network Error'))
    fireEvent.click(await screen.findByText('Cena', undefined, ESPERA))
    await guardar(1)
    await waitFor(() => expect(svc.getMenuCategory).toHaveBeenCalledTimes(2), ESPERA)
    await userEvent.click(screen.getByText('Comida').closest('button')!)
    await userEvent.click(await screen.findByRole('option', { name: 'Cena' }, ESPERA))
    await userEvent.keyboard('{Escape}')
    const cuerpo = await guardar(2)
    expect(cuerpo.avoqadoMenus.map((m: { value: string }) => m.value).sort()).toEqual(['m-cena', 'm-comida'])
  })
})
