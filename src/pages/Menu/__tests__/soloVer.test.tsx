/**
 * hz:e8fc64b1:D12 · Quien sólo puede ver el menú tocaba interruptores, editaba fichas y «Guardar», y el SERVIDOR lo rechazaba.
 * Ahora lo ve apagado y se le dice. Sin saber su puesto no se apaga nada: decide el SERVIDOR.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'

const acceso = vi.hoisted(() => ({ role: 'WAITER' as string | null, permisos: [] as string[] }))
const svc = vi.hoisted(() => ({
  getProducts: vi.fn(),
  getProduct: vi.fn(),
  updateProduct: vi.fn(),
  deleteProduct: vi.fn(),
  getMenuCategories: vi.fn(),
  createMenuCategory: vi.fn(),
  getMenuCategory: vi.fn(),
  updateMenuCategory: vi.fn(),
  deleteMenuCategory: vi.fn(),
  getMenus: vi.fn(),
  getMenu: vi.fn(),
  updateMenu: vi.fn(),
  deleteMenu: vi.fn(),
  getModifierGroups: vi.fn(),
  getModifierGroup: vi.fn(),
  updateModifierGroup: vi.fn(),
  deleteModifierGroup: vi.fn(),
  archiveModifier: vi.fn(),
  assignModifierGroupToProduct: vi.fn(),
  removeModifierGroupFromProduct: vi.fn(),
  updateModifier: vi.fn(),
  createModifier: vi.fn(),
}))
const paquetes = vi.hoisted(() => ({ getCreditPacks: vi.fn(), updateCreditPack: vi.fn() }))
const cabecera = vi.hoisted(() => ({ setHeader: vi.fn() }))
const fijo = vi.hoisted(() => ({
  t: (k: string) => k,
  toast: () => {},
  migas: { setCustomSegment: () => {}, clearCustomSegment: () => {} },
  venue: { venueId: 'v1', venue: { id: 'v1' }, fullBasePath: '/venues/negocio' },
}))

vi.mock('@/api', () => ({ default: { get: vi.fn(async () => ({ data: { data: [] } })) } }))
vi.mock('@/firebase', () => ({ storage: {} }))
vi.mock('@/services/menu.service', () => svc)
vi.mock('@/services/creditPack.service', () => ({ default: paquetes }))
vi.mock('@/hooks/use-access', () => ({
  useAccess: () => ({
    role: acceso.role,
    can: (p: string) => acceso.permisos.includes(p),
    canAny: (ps: string[]) => ps.some(p => acceso.permisos.includes(p)),
    canAll: (ps: string[]) => ps.every(p => acceso.permisos.includes(p)),
  }),
}))
vi.mock('@/hooks/use-tier-feature-access', () => ({
  useTierFeatureAccess: () => ({ hasAccess: true, isResolved: true }),
  useVenueTier: () => ({}),
}))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => fijo.venue }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: fijo.toast }), toast: fijo.toast }))
vi.mock('@/hooks/use-menu-socket-events', () => ({ useMenuSocketEvents: () => {} }))
vi.mock('@/hooks/useCategoryCreationTour', () => ({ useCategoryCreationTour: () => ({ start: fijo.toast }) }))
vi.mock('@/hooks/use-print-stations', () => ({ usePrintStations: () => ({ data: [{ id: 'e1', name: 'Barra', active: true }] }) }))
vi.mock('@/utils/datetime', () => ({ useVenueDateTime: () => ({ formatDate: (d: string) => d, formatDateTime: (d: string) => d }) }))
vi.mock('@/context/BreadcrumbContext', () => ({ useBreadcrumb: () => fijo.migas }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: { timezone: 'America/Mexico_City' } }) }))
vi.mock('@/components/billing/FeatureGate', () => ({ FeatureGate: ({ children }: { children: ReactNode }) => <>{children}</> }))
vi.mock('@/components/venue-tier-badge', () => ({ VenueTierBadge: () => null }))
vi.mock('../MenuMakerLayout', () => ({ useMenuMakerHeader: () => cabecera }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: fijo.t, i18n: { language: 'es' } }),
  Trans: () => null,
  initReactI18next: { type: '3rdParty', init: () => {} },
}))

import Services from '../Services/Services'
import Categories from '../Categories/Categories'
import CategoryId from '../Categories/categoryId'
import Menus from '../Menus/Menus'
import MenuId from '../Menus/menuId'
import ModifierGroups from '../Modifiers/ModifierGroups'
import CreditPacks from '@/pages/CreditPacks/CreditPacks'

const YOGA = {
  id: 'p1',
  name: 'Yoga',
  type: 'CLASS',
  price: '200.00',
  description: '',
  categoryId: 'c1',
  active: true,
  imageUrl: null,
  maxParticipants: 1,
  layoutConfig: { iconType: 'mat', rows: 1, cols: 1, spots: [{ id: 's0', row: 0, col: 0, label: '1', enabled: true }] },
}
const CATEGORIA = {
  id: 'c1',
  name: 'Clases',
  active: true,
  menus: [{ menu: { id: 'm1', name: 'Todo el día' } }],
  products: [{ id: 'p1', name: 'Yoga' }],
  availableDays: ['MON'],
  availableFrom: '08:00',
  availableUntil: '12:00',
  defaultSatProductKey: '90101500',
}
const MENU = {
  id: 'm1',
  name: 'Temporada',
  active: true,
  type: 'SEASONAL',
  startDate: '2026-12-01T12:00:00.000Z',
  endDate: '2027-01-31T12:00:00.000Z',
  appliesToDevices: true,
  appliesToOnline: true,
  availableFrom: '08:00',
  availableUntil: '12:00',
  availableDays: ['MON'],
  categories: [{ categoryId: 'c1', category: { id: 'c1', name: 'Clases' } }],
}
const GRUPO = {
  id: 'g1',
  name: 'Tapete',
  description: '',
  required: false,
  allowMultiple: true,
  minSelections: 0,
  maxSelections: 2,
  modifiers: [{ id: 'x1', groupId: 'g1', name: 'Tapete propio', price: 10, active: true, sku: 'TAP-1' }],
}
const PAQUETE = { id: 'k1', name: '8 clases', price: 1000, currency: 'MXN', active: true, items: [], clasesSinPaquetes: [] }

beforeEach(() => {
  acceso.role = 'WAITER'
  acceso.permisos = ['menu:read', 'creditPacks:read']
  svc.getProducts.mockResolvedValue([{ ...YOGA, modifierGroups: [{ groupId: 'g1' }] }])
  svc.getProduct.mockResolvedValue(YOGA)
  svc.getMenuCategories.mockResolvedValue([CATEGORIA])
  svc.getMenuCategory.mockResolvedValue(CATEGORIA)
  svc.getMenus.mockResolvedValue([MENU])
  svc.getMenu.mockResolvedValue(MENU)
  svc.getModifierGroups.mockResolvedValue([GRUPO])
  svc.getModifierGroup.mockResolvedValue(GRUPO)
  svc.updateProduct.mockResolvedValue({})
  svc.updateMenuCategory.mockResolvedValue({})
  svc.updateMenu.mockResolvedValue({ name: 'x' })
  paquetes.getCreditPacks.mockResolvedValue([PAQUETE])
  paquetes.updateCreditPack.mockResolvedValue({})
})

const pintar = (ui: ReactNode, ruta = '/', patron = '*') =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      <TooltipProvider>
        <MemoryRouter initialEntries={[ruta]}>
          <Routes>
            <Route path={patron} element={ui} />
          </Routes>
        </MemoryRouter>
      </TooltipProvider>
    </QueryClientProvider>,
  )
const AVISO = 'soloVer'
const fila = async (nombre: string) => (await screen.findByText(nombre)).closest('tr') as HTMLElement
/** Todo lo que se puede tocar en la ficha está apagado, también las ✕ de lo elegido (son un `div`: el `fieldset` no las apaga). */
const todoApagado = (raiz: ParentNode) => {
  const campos = raiz.querySelectorAll('input:not([aria-hidden]), textarea, select, button')
  expect(campos.length).toBeGreaterThan(3)
  campos.forEach(campo => expect(campo).toBeDisabled())
  expect(raiz.querySelectorAll('[role="combobox"] svg.lucide-x, [role="button"]')).toHaveLength(0)
}
const encabezado = () => render(<MemoryRouter>{cabecera.setHeader.mock.lastCall?.[0].actions}</MemoryRouter>)

describe('Servicios', () => {
  it('🔴 sólo ver: interruptor apagado, sin «…» y la ventana lo dice, sin «Guardar» ni nada que cambiar', async () => {
    pintar(<Services />)
    const renglon = await fila('Yoga')
    expect(within(renglon).getByRole('switch')).toBeDisabled()
    expect(within(renglon).queryByRole('button', { name: 'actions' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByText('Yoga'))
    await screen.findByDisplayValue('Yoga')
    expect(screen.getByText(AVISO)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'save' })).not.toBeInTheDocument()
    todoApagado(document.querySelector('form')!)
    // El recuadro para subir la foto no es un botón y el `fieldset` no lo apaga: sin foto, no sale.
    expect(screen.getByText('products.create.dropImage')).not.toBeVisible()
    await userEvent.click(screen.getByRole('button', { name: /close/ }))
    await waitFor(() => expect(screen.queryByDisplayValue('Yoga')).not.toBeInTheDocument())
  })

  it('con permiso sigue igual', async () => {
    acceso.permisos.push('menu:update', 'menu:delete')
    pintar(<Services />)
    const renglon = await fila('Yoga')
    expect(within(renglon).getByRole('switch')).toBeEnabled()
    expect(within(renglon).getByRole('button', { name: 'actions' })).toBeInTheDocument()
    await userEvent.click(screen.getByText('Yoga'))
    await screen.findByDisplayValue('Yoga')
    expect(screen.queryByText(AVISO)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'save' })).toBeEnabled()
  })
})

describe('Categorías', () => {
  const ficha = () => pintar(<CategoryId />, '/categories/c1', '/categories/:categoryId')

  it('🔴 sólo ver: el interruptor de la lista está apagado', async () => {
    pintar(<Categories />)
    expect(within(await fila('Clases')).getByRole('switch')).toBeDisabled()
  })

  it('🔴 sólo ver: la ficha lo dice, sin «Guardar» ni «Eliminar», y nada se puede cambiar', async () => {
    const { container } = ficha()
    expect(await screen.findByText(AVISO)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'forms.labels.active' })).toBeDisabled()
    expect(screen.queryByText('categoryDetail.buttons.save')).not.toBeInTheDocument()
    expect(screen.queryByText('categoryDetail.buttons.delete')).not.toBeInTheDocument()
    todoApagado(container.querySelector('form')!)
  })

  it('con permiso para cambiar y no para borrar: guarda, pero no ofrece «Eliminar»', async () => {
    acceso.permisos.push('menu:update')
    ficha()
    expect(await screen.findByText('categoryDetail.buttons.save')).toBeInTheDocument()
    expect(screen.queryByText(AVISO)).not.toBeInTheDocument()
    expect(screen.queryByText('categoryDetail.buttons.delete')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'forms.labels.active' })).toBeEnabled()
  })
})

describe('Menús', () => {
  const ficha = () => pintar(<MenuId />, '/menus/m1', '/menus/:menuId')

  it('🔴 «Nuevo menú» pide permiso para crear', async () => {
    pintar(<Menus />)
    await fila('Temporada')
    const { unmount } = encabezado()
    expect(screen.queryByText('menus.newMenu')).not.toBeInTheDocument()
    unmount()
    acceso.permisos = ['menu:create']
    encabezado()
    expect(screen.getByText('menus.newMenu')).toBeInTheDocument()
  })

  it('🔴 sólo ver: la ficha lo dice, sin «Guardar» ni «Eliminar», y nada se puede cambiar', async () => {
    const { container } = ficha()
    expect(await screen.findByText(AVISO)).toBeInTheDocument()
    expect(screen.queryByText('menuId.buttons.save')).not.toBeInTheDocument()
    expect(screen.queryByText('menuId.dialogs.deleteButton')).not.toBeInTheDocument()
    todoApagado(container.querySelector('form')!)
  })

  it('con permiso sigue igual', async () => {
    acceso.permisos.push('menu:update', 'menu:delete')
    ficha()
    expect(await screen.findByText('menuId.buttons.save')).toBeInTheDocument()
    expect(screen.getByText('menuId.dialogs.deleteButton')).toBeInTheDocument()
    expect(screen.queryByText(AVISO)).not.toBeInTheDocument()
    expect(screen.getAllByRole('switch')[0]).toBeEnabled()
  })
})

describe('Modificadores', () => {
  it('🔴 sólo ver: sin «…»; el grupo y su opción se abren para ver, sin nada que cambiar', async () => {
    pintar(<ModifierGroups />)
    const renglon = await fila('Tapete')
    expect(within(renglon).queryByRole('button', { name: 'modifiers.actions.openMenu' })).not.toBeInTheDocument()
    await userEvent.click(within(renglon).getByText('Tapete'))
    const nombre = await screen.findByDisplayValue('Tapete')
    expect(screen.getByText(AVISO)).toBeInTheDocument()
    expect(nombre).toBeDisabled()
    screen.getAllByRole('switch').forEach(s => expect(s).toBeDisabled())
    expect(document.querySelector('[data-tour="modifier-editor-products"] input')).toBeDisabled()
    expect(screen.getByTitle('remove')).toHaveClass('hidden') // la ✕ del producto elegido

    // Con el teclado tampoco se quita el último producto.
    const chip = document.querySelector('[data-tour="modifier-editor-products"] [data-disabled]') as HTMLElement
    fireEvent.keyDown(chip, { key: 'Backspace' })
    expect(within(document.querySelector('[data-tour="modifier-editor-products"]') as HTMLElement).getByText('Yoga')).toBeInTheDocument()

    await userEvent.click(within(document.querySelector('[data-tour="modifier-editor-list"]') as HTMLElement).getByText('Tapete propio'))
    expect(await screen.findByDisplayValue('TAP-1')).toBeDisabled()
    expect(screen.getByText(AVISO)).toBeInTheDocument()
    expect(screen.queryByText('modifiers.editModifier.buttons.save')).not.toBeInTheDocument()
    screen.getAllByRole('switch').forEach(s => expect(s).toBeDisabled())
    await userEvent.click(screen.getByRole('button', { name: 'common:back' })) // el de volver sí responde
    expect(await screen.findByDisplayValue('Tapete')).toBeInTheDocument()
  })

  it('🔴 quien puede crear y no cambiar: al agregar una opción no le dice que sólo puede ver', async () => {
    acceso.permisos.push('menu:create')
    pintar(<ModifierGroups />)
    await userEvent.click(within(await fila('Tapete')).getByText('Tapete'))
    expect(await screen.findByText(AVISO)).toBeInTheDocument()
    await userEvent.click(
      within(document.querySelector('[data-tour="modifier-editor-list"]') as HTMLElement)
        .getAllByRole('button')
        .find(b => b.tagName === 'BUTTON')!,
    )
    await waitFor(() => expect(screen.queryByText(AVISO)).not.toBeInTheDocument())
  })

  it('con permiso sigue igual', async () => {
    acceso.permisos.push('menu:update')
    pintar(<ModifierGroups />)
    const renglon = await fila('Tapete')
    expect(within(renglon).getByRole('button', { name: 'modifiers.actions.openMenu' })).toBeInTheDocument()
    await userEvent.click(within(renglon).getByText('Tapete'))
    expect(await screen.findByDisplayValue('Tapete')).toBeEnabled()
    expect(screen.queryByText(AVISO)).not.toBeInTheDocument()
  })
})

describe('Paquetes de créditos (piden su propio permiso, no el del menú)', () => {
  it('🔴 sin `creditPacks:update`: interruptor apagado y sin «…», aunque pueda cambiar el menú', async () => {
    acceso.permisos.push('menu:update', 'menu:delete')
    pintar(<CreditPacks />)
    const renglon = await fila('8 clases')
    expect(within(renglon).getByRole('switch')).toBeDisabled()
    expect(within(renglon).queryByRole('button')).not.toBeInTheDocument()
    expect(screen.getByText('menu:soloVer')).toBeInTheDocument()
  })

  it('🔴 en «Compras» no dice «sólo puedes ver»: ahí se canjea con otro permiso', async () => {
    acceso.permisos.push('creditPacks:redeem')
    pintar(<CreditPacks />)
    await fila('8 clases')
    await userEvent.click(screen.getByRole('button', { name: 'tabs.purchases' }))
    expect(screen.queryByText('menu:soloVer')).not.toBeInTheDocument()
  })

  it('con permiso sigue igual', async () => {
    acceso.permisos.push('creditPacks:update')
    pintar(<CreditPacks />)
    const renglon = await fila('8 clases')
    expect(within(renglon).getByRole('switch')).toBeEnabled()
    expect(within(renglon).getByRole('button')).toBeInTheDocument()
  })
})

describe('mientras no se sabe su puesto (no ha llegado o falló) no se apaga: decide el SERVIDOR', () => {
  beforeEach(() => {
    acceso.role = null
    acceso.permisos = []
  })
  it.each([
    ['Servicios', <Services key="s" />, 'Yoga'],
    ['Categorías', <Categories key="c" />, 'Clases'],
    ['Paquetes', <CreditPacks key="p" />, '8 clases'],
  ])('%s', async (_n, ui, nombre) => {
    pintar(ui)
    expect(within(await fila(nombre)).getByRole('switch')).toBeEnabled()
  })
  it('ficha de la categoría', async () => {
    pintar(<CategoryId />, '/categories/c1', '/categories/:categoryId')
    expect(await screen.findByText('categoryDetail.buttons.save')).toBeInTheDocument()
    expect(screen.getByText('categoryDetail.buttons.delete')).toBeInTheDocument()
    expect(screen.queryByText(AVISO)).not.toBeInTheDocument()
  })
})
