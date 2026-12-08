/**
 * Ficha de una categoría — apartado «Reportes» con su «Área» (hz:5fad4f26:D1, founder 1-dic-2026).
 *
 * El área es opcional y sólo para reportes. Se ELIGE de las que ya usa el negocio o se crea ahí mismo; si lo escrito es una que
 * ya existe con otras mayúsculas o acentos, se ofrece la existente y no una nueva (no conviven «Panaderia» y «Panadería»).
 *
 * La ficha sólo MANDA el área si el dueño la cambió (una ficha abierta desde antes no le borra a otro gerente la que puso), toma
 * la que quedó guardada de la respuesta del guardado, y avisa a «Ventas por categoría» que se vuelva a pedir.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useNavigate, type NavigateFunction } from 'react-router-dom'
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
// CFDI apagado (como en las demás pruebas de la ficha); el plan de reportes avanzados lo decide cada prueba.
const plan = vi.hoisted(() => ({ reportes: true, resuelto: true }))
vi.mock('@/hooks/use-tier-feature-access', () => ({
  useTierFeatureAccess: (feature: string) =>
    feature === 'ADVANCED_REPORTS'
      ? { hasAccess: plan.reportes, isResolved: plan.resuelto, requiredTier: 'PRO', isLoading: false }
      : { hasAccess: false, isResolved: true, requiredTier: 'PRO', isLoading: false },
}))
// La insignia de plan de siempre (lee la oferta por red): aquí sólo importa que salga, y con qué plan.
vi.mock('@/components/venue-tier-badge', () => ({
  VenueTierBadge: ({ tier }: { tier: string }) => <span data-testid="insignia-de-plan">{tier}</span>,
}))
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
  return { invalidar, qc }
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
  plan.reportes = true
  plan.resuelto = true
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

  it('🔴 ofrece también un área que sólo vive en una categoría eliminada (la manda el servidor con la ficha) y no «+ Nueva área» (auditoría r3)', async () => {
    // «Repostería» ya no está en ninguna categoría visible (la lista no la trae), pero sigue saliendo en el reporte.
    svc.getMenuCategory.mockResolvedValue(categoria({ reportAreas: ['Cafetería', 'Panadería', 'Repostería'] }))
    const user = userEvent.setup()
    pintar()

    await user.click(await selector())
    await user.type(await buscador(), 'reposteria')

    expect(await screen.findByRole('option', { name: 'Repostería' }, ESPERA)).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: /categoryDetail\.reports\.newArea/ })).not.toBeInTheDocument()

    await user.click(screen.getByRole('option', { name: 'Repostería' }))
    await user.click(botonGuardar())
    await waitFor(() => expect(svc.updateMenuCategory).toHaveBeenCalledTimes(1), ESPERA)
    expect(svc.updateMenuCategory).toHaveBeenCalledWith('v1', 'c1', expect.objectContaining({ reportArea: 'Repostería' }))
  })

  describe('cuando la ficha se vuelve a leer con la pantalla abierta', () => {
    /** Otra lectura de la ficha, ya pintada (como al volver a la pestaña). */
    const releer = async (qc: QueryClient, over: Record<string, unknown>) => {
      svc.getMenuCategory.mockResolvedValue(categoria(over))
      await act(async () => {
        await qc.invalidateQueries({ queryKey: ['category', 'c1'] })
        await new Promise(resolve => setTimeout(resolve, 0))
      })
    }

    it('🔴 un área elegida y aún sin guardar se conserva, aunque otro gerente haya creado un área mientras tanto (auditoría r4)', async () => {
      const user = userEvent.setup()
      const { qc } = pintar()

      await user.click(await selector())
      await user.click(await screen.findByRole('option', { name: 'Panadería' }, ESPERA))
      await esperarArea('Panadería')

      // Otro gerente crea «Bebidas» en otra categoría: esta ficha llega igual, pero con una lista de áreas distinta.
      await releer(qc, { reportAreas: ['Bebidas', 'Cafetería', 'Panadería'] })

      // El campo no regresa a «Sin área»…
      await esperarArea('Panadería')
      // …el selector ya ofrece la nueva…
      await user.click(await selector())
      expect(await screen.findByRole('option', { name: 'Bebidas' }, ESPERA)).toBeInTheDocument()
      await user.keyboard('{Escape}')
      // …y guardar manda lo que el dueño eligió.
      await user.click(botonGuardar())
      await waitFor(() => expect(svc.updateMenuCategory).toHaveBeenCalledTimes(1), ESPERA)
      expect(svc.updateMenuCategory).toHaveBeenCalledWith('v1', 'c1', expect.objectContaining({ reportArea: 'Panadería' }))
    })

    it('🔴 también si ya tenía un área guardada y eligió quitarla', async () => {
      svc.getMenuCategory.mockResolvedValue(categoria({ reportArea: 'Panadería' }))
      const user = userEvent.setup()
      const { qc } = pintar()
      await esperarArea('Panadería')

      await user.click(await selector())
      await user.click(await screen.findByRole('option', { name: 'categoryDetail.reports.noArea' }, ESPERA))
      await esperarArea('categoryDetail.reports.noArea')

      await releer(qc, { reportArea: 'Panadería', reportAreas: ['Bebidas', 'Panadería'] })

      await esperarArea('categoryDetail.reports.noArea')
      await user.click(botonGuardar())
      await waitFor(() => expect(svc.updateMenuCategory).toHaveBeenCalledTimes(1), ESPERA)
      expect(svc.updateMenuCategory).toHaveBeenCalledWith('v1', 'c1', expect.objectContaining({ reportArea: null }))
    })

    it('si el dueño no la tocó, enseña la que tiene hoy el servidor', async () => {
      const { qc } = pintar()
      await esperarArea('categoryDetail.reports.noArea')

      // Otro gerente le puso área a ESTA categoría.
      await releer(qc, { reportArea: 'Cafetería' })

      await esperarArea('Cafetería')
    })

    it('si el servidor ya dice lo mismo que eligió, deja de ser un cambio pendiente: no se manda', async () => {
      const user = userEvent.setup()
      const { qc } = pintar()
      await user.click(await selector())
      await user.click(await screen.findByRole('option', { name: 'Panadería' }, ESPERA))

      // Otro gerente le puso esa misma área a esta categoría; después se la cambió a «Cafetería».
      await releer(qc, { reportArea: 'Panadería' })
      await releer(qc, { reportArea: 'Cafetería' })

      // La ficha volvió a seguir al servidor.
      await esperarArea('Cafetería')
    })
  })

  it('🔴 el área elegida y sin guardar NO se pasa a otra categoría al navegar sin guardar (Atrás, otra ficha) (auditoría r5)', async () => {
    svc.getMenuCategory.mockImplementation(async (_v: string, id: string) =>
      id === 'c2' ? categoria({ id: 'c2', name: 'Francesero', reportArea: 'Cafetería' }) : categoria(),
    )
    const nav: { ir?: NavigateFunction } = {}
    function Navegador() {
      nav.ir = useNavigate()
      return null
    }
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/categories/c1']}>
          <Navegador />
          <Routes>
            <Route path="/categories/:categoryId" element={<CategoryId />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )
    const user = userEvent.setup()
    await user.click(await selector())
    await user.click(await screen.findByRole('option', { name: 'Panadería' }, ESPERA))
    await esperarArea('Panadería')

    // Se va a otra categoría sin guardar: esa ficha enseña SU área y no hay nada pendiente.
    await act(async () => nav.ir!('/categories/c2'))
    await esperarArea('Cafetería')
    expect(botonGuardar()).toBeDisabled()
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

  it('🔴 un guardado que no tocó el área NO la manda: no le borra a otro gerente la que puso mientras la ficha estaba abierta', async () => {
    // La ficha se abrió cuando la categoría no tenía área (otro gerente se la puso después).
    const user = userEvent.setup()
    pintar()

    const nombre = (await screen.findByLabelText('forms.name', undefined, ESPERA)) as HTMLInputElement
    await user.clear(nombre)
    await user.type(nombre, 'Bizcochera')
    await waitFor(() => expect(botonGuardar()).toBeEnabled(), ESPERA)
    await user.click(botonGuardar())

    await waitFor(() => expect(svc.updateMenuCategory).toHaveBeenCalledTimes(1), ESPERA)
    const enviado = svc.updateMenuCategory.mock.calls[0][2]
    expect(enviado).toMatchObject({ name: 'Bizcochera' })
    expect(enviado).not.toHaveProperty('reportArea')
  })

  it('tampoco la manda si ya tenía área y no se tocó, ni si se eligió y se regresó a la que tenía', async () => {
    svc.getMenuCategory.mockResolvedValue(categoria({ reportArea: 'Panadería' }))
    const user = userEvent.setup()
    pintar()

    await esperarArea('Panadería')
    await user.click(await selector())
    await user.click(await screen.findByRole('option', { name: 'Cafetería' }, ESPERA))
    await esperarArea('Cafetería')
    await user.click(await selector())
    await user.click(await screen.findByRole('option', { name: 'Panadería' }, ESPERA))
    await esperarArea('Panadería')
    await user.click(botonGuardar())

    await waitFor(() => expect(svc.updateMenuCategory).toHaveBeenCalledTimes(1), ESPERA)
    expect(svc.updateMenuCategory.mock.calls[0][2]).not.toHaveProperty('reportArea')
  })

  it('🔴 tras guardar enseña el área de la RESPUESTA (la que el servidor reusó) y ya no la vuelve a mandar', async () => {
    // Sin la lista de áreas (falló), el dueño crea «panaderia»; el servidor contesta con la que ya existía, «Panadería».
    svc.getMenuCategories.mockRejectedValue(new Error('sin red'))
    svc.updateMenuCategory.mockResolvedValue({ id: 'c1', name: 'Bizcochero', reportArea: 'Panadería' })
    const user = userEvent.setup()
    pintar()

    await user.click(await selector())
    await user.type(await buscador(), 'panaderia')
    await user.click(await screen.findByRole('option', { name: 'categoryDetail.reports.newArea:panaderia' }, ESPERA))
    await esperarArea('panaderia')
    await user.click(botonGuardar())

    await waitFor(() => expect(svc.updateMenuCategory).toHaveBeenCalledTimes(1), ESPERA)
    expect(svc.updateMenuCategory.mock.calls[0][2]).toMatchObject({ reportArea: 'panaderia' })
    await esperarArea('Panadería')

    // Otro guardado (del nombre) ya no manda el área: la del servidor es la que tiene.
    const nombre = (await screen.findByLabelText('forms.name', undefined, ESPERA)) as HTMLInputElement
    await user.clear(nombre)
    await user.type(nombre, 'Bizcochera')
    await user.click(botonGuardar())
    await waitFor(() => expect(svc.updateMenuCategory).toHaveBeenCalledTimes(2), ESPERA)
    expect(svc.updateMenuCategory.mock.calls[1][2]).not.toHaveProperty('reportArea')
  })

  it('al guardar se vuelve a pedir «Ventas por categoría» (agrupa por área y guarda su respuesta 5 minutos)', async () => {
    const user = userEvent.setup()
    const { invalidar } = pintar()

    await user.click(await selector())
    await user.click(await screen.findByRole('option', { name: 'Panadería' }, ESPERA))
    await user.click(botonGuardar())

    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'categoryDetail.toasts.saved' })), ESPERA)
    expect(invalidar).toHaveBeenCalledWith({ queryKey: ['salesByCategory'] })
  })

  it('mientras carga la lista dice «Cargando…» y no «crea la primera área»', async () => {
    svc.getMenuCategories.mockReturnValue(new Promise(() => {}))
    const user = userEvent.setup()
    pintar()

    await user.click(await selector())
    expect(await screen.findByText('categoryDetail.reports.loading', undefined, ESPERA)).toBeInTheDocument()
    expect(screen.queryByText('categoryDetail.reports.empty')).not.toBeInTheDocument()
  })

  it('si la lista falla lo dice, y no «crea la primera área» (puede que sí haya áreas)', async () => {
    svc.getMenuCategories.mockRejectedValue(new Error('sin red'))
    const user = userEvent.setup()
    pintar()

    await user.click(await selector())
    expect(await screen.findByText('categoryDetail.reports.loadError', undefined, ESPERA)).toBeInTheDocument()
    expect(screen.queryByText('categoryDetail.reports.empty')).not.toBeInTheDocument()
  })

  it('sin ninguna área en el negocio (lista cargada) sí invita a crear la primera', async () => {
    svc.getMenuCategories.mockResolvedValue([{ id: 'c1', name: 'Bizcochero', reportArea: null }])
    const user = userEvent.setup()
    pintar()

    await user.click(await selector())
    expect(await screen.findByText('categoryDetail.reports.empty', undefined, ESPERA)).toBeInTheDocument()
  })

  it('con el plan de reportes avanzados no sale ningún aviso de plan', async () => {
    pintar()

    await selector()
    expect(screen.queryByText('categoryDetail.reports.planHint')).not.toBeInTheDocument()
    expect(screen.queryByTestId('insignia-de-plan')).not.toBeInTheDocument()
  })

  it('🔴 sin el plan de reportes avanzados dice dónde se ve y qué plan pide, con la insignia de plan; el campo sigue sirviendo', async () => {
    plan.reportes = false
    const user = userEvent.setup()
    pintar()

    expect(await screen.findByText('categoryDetail.reports.planHint', undefined, ESPERA)).toBeInTheDocument()
    expect(screen.getByTestId('insignia-de-plan')).toHaveTextContent('PRO')
    await user.click(await selector())
    await user.click(await screen.findByRole('option', { name: 'Panadería' }, ESPERA))
    await esperarArea('Panadería')
  })

  it('mientras no se sabe el plan (cargando o sin respuesta) no se avisa de más', async () => {
    plan.reportes = false
    plan.resuelto = false
    pintar()

    await selector()
    expect(screen.queryByText('categoryDetail.reports.planHint')).not.toBeInTheDocument()
  })
})
