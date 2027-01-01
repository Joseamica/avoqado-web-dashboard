/**
 * Editar un menú (menuId.tsx), en lo que toca a «Menú del aparato»:
 *   - el aviso del horario sólo sale si lo GUARDADO tenía la tienda en línea (revisión final I1);
 *   - guardar, prender/apagar y borrar refrescan la pestaña «Qué muestra cada aparato» (Codex DASHBOARD r1 #2).
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const svc = vi.hoisted(() => ({
  getMenu: vi.fn(),
  getMenuCategories: vi.fn(),
  updateMenu: vi.fn(),
  deleteMenu: vi.fn(),
}))
vi.mock('@/services/menu.service', () => svc)
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'es' } }),
}))

import MenuId from '../menuId'

const AVISO = 'menus.dondeSeUsa.avisoHorario'
const menu = (extra: Record<string, unknown> = {}) => ({
  id: 'm1',
  name: 'Desayunos',
  active: true,
  type: 'REGULAR',
  appliesToDevices: true,
  appliesToOnline: true,
  availableFrom: '08:00',
  availableUntil: '12:00',
  availableDays: ['MON'],
  categories: [],
  ...extra,
})

function pintar() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const invalidar = vi.spyOn(qc, 'invalidateQueries')
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/menus/m1']}>
        <Routes>
          <Route path="/menus/:menuId" element={<MenuId />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return invalidar
}

const refrescaAparatos = (invalidar: ReturnType<typeof pintar>) => {
  expect(invalidar).toHaveBeenCalledWith({ queryKey: ['device-menus', 'v1'] })
  expect(invalidar).toHaveBeenCalledWith({ queryKey: ['device-menu-options', 'v1'] })
}

beforeEach(() => {
  svc.getMenu.mockResolvedValue(menu())
  svc.getMenuCategories.mockResolvedValue([])
  svc.updateMenu.mockImplementation((_v: string, _id: string, data: Record<string, unknown>) => Promise.resolve(menu(data)))
  svc.deleteMenu.mockResolvedValue(undefined)
})

describe('menuId — Menú del aparato', () => {
  it('un menú que ya era sólo de aparatos no avisa del horario de la tienda en línea', async () => {
    svc.getMenu.mockResolvedValue(menu({ appliesToOnline: false }))
    pintar()
    await screen.findByText('menus.dondeSeUsa.title')
    expect(screen.queryByText(AVISO)).not.toBeInTheDocument()
  })

  it('si la tienda en línea usaba el horario, al apagarla avisa', async () => {
    const user = userEvent.setup()
    pintar()
    await screen.findByText('menus.dondeSeUsa.title')
    expect(screen.queryByText(AVISO)).not.toBeInTheDocument()
    await user.click(screen.getByRole('checkbox', { name: /menus.dondeSeUsa.tiendaEnLinea/ }))
    expect(screen.getByText(AVISO)).toBeInTheDocument()
  })

  it('prender o apagar el menú refresca la pestaña de aparatos', async () => {
    const user = userEvent.setup()
    const invalidar = pintar()
    await screen.findByText('menus.dondeSeUsa.title')
    await user.click(screen.getByRole('switch'))
    await waitFor(() => expect(svc.updateMenu).toHaveBeenCalledWith('v1', 'm1', { active: false }))
    await waitFor(() => refrescaAparatos(invalidar))
  })

  it('guardar el menú refresca la pestaña de aparatos', async () => {
    const user = userEvent.setup()
    const invalidar = pintar()
    await screen.findByText('menus.dondeSeUsa.title')
    await user.click(screen.getByRole('checkbox', { name: /menus.dondeSeUsa.tiendaEnLinea/ }))
    await user.click(screen.getByRole('button', { name: 'menuId.buttons.save' }))
    await waitFor(() => expect(svc.updateMenu).toHaveBeenCalledWith('v1', 'm1', expect.objectContaining({ appliesToOnline: false })))
    await waitFor(() => refrescaAparatos(invalidar))
  })

  it('borrar el menú refresca la pestaña de aparatos', async () => {
    const user = userEvent.setup()
    const invalidar = pintar()
    await screen.findByText('menus.dondeSeUsa.title')
    await user.click(screen.getByRole('button', { name: 'menuId.dialogs.deleteButton' }))
    await user.click(await screen.findByRole('button', { name: 'menuId.dialogs.deleteButton' }))
    await waitFor(() => expect(svc.deleteMenu).toHaveBeenCalledWith('v1', 'm1'))
    await waitFor(() => refrescaAparatos(invalidar))
  })

  it('la confirmación de borrar avisa qué pasa con los aparatos (W1)', async () => {
    const user = userEvent.setup()
    pintar()
    await screen.findByText('menus.dondeSeUsa.title')
    await user.click(screen.getByRole('button', { name: 'menuId.dialogs.deleteButton' }))
    expect(await screen.findByText('menuId.dialogs.deleteMessageAparatos')).toBeInTheDocument()
  })

  it('un menú sólo de tienda en línea no habla de aparatos al borrarlo (W1)', async () => {
    svc.getMenu.mockResolvedValue(menu({ appliesToDevices: false }))
    const user = userEvent.setup()
    pintar()
    await screen.findByText('menus.dondeSeUsa.title')
    await user.click(screen.getByRole('button', { name: 'menuId.dialogs.deleteButton' }))
    expect(await screen.findByText('menuId.dialogs.deleteMessageNombre')).toBeInTheDocument()
    expect(screen.queryByText('menuId.dialogs.deleteMessageAparatos')).not.toBeInTheDocument()
  })
})

// hz:8095744c:D15: antes «Guardar» mandaba el menú completo, y renombrarlo regresaba el horario que otra persona acababa de cambiar.
describe('menuId manda sólo lo que esa persona cambió (hz:8095744c:D15)', () => {
  const CATS = [
    { id: 'c1', name: 'Café' },
    { id: 'c2', name: 'Pan' },
  ]
  const lleno = (extra: Record<string, unknown> = {}) =>
    menu({
      startDate: null,
      endDate: null,
      availableDays: ['TUE', 'MON'],
      categories: CATS.map(category => ({ categoryId: category.id, category })),
      ...extra,
    })
  function Otro() {
    const ir = useNavigate()
    return <button onClick={() => ir('/menus/m2')}>otro menú</button>
  }
  const abrir = async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/menus/m1']}>
          <Otro />
          <Routes>
            <Route path="/menus/:menuId" element={<MenuId />} />
            <Route path="/" element={<p>lista</p>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )
    await screen.findByText('menus.dondeSeUsa.title')
    return qc
  }
  const nombre = () => screen.getByPlaceholderText('menuId.fields.menuNamePlaceholder')
  const boton = () => screen.getByRole('button', { name: 'menuId.buttons.save' })
  const guardar = async (n = 1) => {
    await waitFor(() => expect(boton()).toBeEnabled())
    fireEvent.click(boton())
    await waitFor(() => expect(svc.updateMenu).toHaveBeenCalledTimes(n))
    return svc.updateMenu.mock.calls[n - 1][2]
  }
  const releer = async (qc: QueryClient, extra: Record<string, unknown>) => {
    svc.getMenu.mockResolvedValue(lleno(extra))
    await act(async () => {
      await qc.invalidateQueries({ queryKey: ['menus', 'm1'] })
      await new Promise(r => setTimeout(r, 0))
    })
  }

  beforeEach(() => {
    svc.getMenu.mockResolvedValue(lleno())
    svc.getMenuCategories.mockResolvedValue(CATS)
  })

  it('🔴 cambiar el nombre manda sólo el nombre', async () => {
    await abrir()
    fireEvent.change(nombre(), { target: { value: 'Brunch' } })
    expect(await guardar()).toEqual({ name: 'Brunch' })
  })

  it('🔴 un día manda sólo los días', async () => {
    await abrir()
    fireEvent.click(screen.getByRole('button', { name: 'menuId.days.wed' }))
    expect(await guardar()).toEqual({ availableDays: ['MON', 'TUE', 'WED'] })
  })

  it('🔴 «Todo el día» se puede guardar solo, y manda las dos horas', async () => {
    await abrir()
    fireEvent.click(screen.getByLabelText('menuId.fields.allDay'))
    expect(await guardar()).toEqual({ availableFrom: null, availableUntil: null })
  })

  it('🔴 quitar una categoría manda sólo las categorías, en su orden', async () => {
    await abrir()
    fireEvent.click(screen.getAllByText('Café')[0]) // la X del chip
    expect(await guardar()).toEqual({ categoryIds: ['c2'] })
  })

  it('cambiar el tipo manda también las fechas: van juntas', async () => {
    svc.getMenu.mockResolvedValue(lleno({ type: 'SEASONAL', startDate: '2027-01-10T06:00:00.000Z', endDate: '2027-02-10T06:00:00.000Z' }))
    await abrir()
    fireEvent.click(screen.getByRole('combobox', { name: 'menuId.fields.menuType' }))
    fireEvent.click(await screen.findByRole('option', { name: 'menuId.types.lunch' }))
    expect(await guardar()).toEqual({
      type: 'LUNCH',
      startDate: '2027-01-10T06:00:00.000Z',
      endDate: '2027-02-10T06:00:00.000Z',
    })
  })

  it('🔴 si la ficha se vuelve a leer mientras escribe, conserva lo escrito y no regresa el horario de la otra persona', async () => {
    const qc = await abrir()
    fireEvent.change(nombre(), { target: { value: 'Brunch' } })
    await releer(qc, { availableFrom: '14:00', availableUntil: '18:00' })
    expect(nombre()).toHaveValue('Brunch')
    expect(await guardar()).toEqual({ name: 'Brunch' })
  })

  it('🔴 sin nada escrito, la ficha enseña lo de hoy', async () => {
    const qc = await abrir()
    await releer(qc, { name: 'Almuerzos', availableFrom: '14:00', availableUntil: '18:00' })
    await waitFor(() => expect(nombre()).toHaveValue('Almuerzos'))
    fireEvent.change(nombre(), { target: { value: 'Brunch' } })
    expect(await guardar()).toEqual({ name: 'Brunch' }) // y contra eso compara
  })

  it('🔴 al pasar a otro menú sin guardar, lo escrito no se va con él', async () => {
    await abrir()
    fireEvent.change(nombre(), { target: { value: 'Brunch' } })
    svc.getMenu.mockResolvedValue(lleno({ id: 'm2', name: 'Cenas' }))
    fireEvent.click(screen.getByText('otro menú'))
    await waitFor(() => expect(nombre()).toHaveValue('Cenas'))
  })

  it('«Activo» se guarda aparte: «Guardar» no lo repite', async () => {
    await abrir()
    fireEvent.click(screen.getByRole('switch'))
    await waitFor(() => expect(svc.updateMenu).toHaveBeenCalledTimes(1))
    fireEvent.change(nombre(), { target: { value: 'Brunch' } })
    expect(await guardar(2)).toEqual({ name: 'Brunch' })
  })

  it('🔴 si no se supo si entró y regresa el nombre, sí viaja', async () => {
    await abrir()
    svc.updateMenu.mockRejectedValueOnce(new Error('Network Error'))
    fireEvent.change(nombre(), { target: { value: 'Brunch' } })
    await guardar()
    await waitFor(() => expect(boton()).toHaveTextContent('menuId.buttons.save'))
    fireEvent.change(nombre(), { target: { value: 'Desayunos' } })
    expect(await guardar(2)).toEqual({ name: 'Desayunos' })
  })
})
