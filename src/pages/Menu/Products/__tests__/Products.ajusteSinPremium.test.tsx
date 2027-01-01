/**
 * Tarjeta `hz:nube0000:na1d52b5` (17-nov-2026): un producto puede contar piezas en Gratis/Pro (se da de alta así). Desde D2 (18-nov)
 * su ajuste simple también es de todos los planes; el rechazo de plan sólo sale con un SERVIDOR anterior a D2. Lo decide el SERVIDOR al confirmar, en vivo: un
 * candado en la lista con una respuesta guardada se equivocaba al cambiar de plan o de sesión (Codex r4 #4 y #5). Su rechazo de plan
 * viene en inglés y aquí se dice en español: no se cambió nada.
 * Arnés de `Products.filasPorId.test.tsx`; `t` estable; vitest con mockReset.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { OFERTA_CON_LISTAS as OFERTA_CON_LISTAS_TIPADA, OFERTA_V1_CON_LISTAS, ofertaActual } from '@/hooks/__tests__/planOfferFixtures'

// La fixture se tipa como la unión de la oferta; aquí se lee como la versión del servidor (con sus planes).
const OFERTA_CON_LISTAS = OFERTA_CON_LISTAS_TIPADA as any

const menu = vi.hoisted(() => ({ getProducts: vi.fn(), updateProduct: vi.fn(), deleteProduct: vi.fn() }))
const estables = vi.hoisted(() => {
  const t = (k: string, o?: unknown) =>
    [k, ...(o && typeof o === 'object' ? Object.entries(o).flatMap(([c, v]) => (c === 'defaultValue' ? [] : [String(v)])) : [])].join(':')
  return { setHeader: () => {}, start: () => {}, i18n: { t, i18n: { language: 'es' } } }
})

vi.mock('@/services/menu.service', async importOriginal => ({ ...(await importOriginal<object>()), ...menu }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/mi-tienda' }) }))
// D2: un permiso de `acceso.negados` no lo tiene quien usa la pantalla.
const acceso = vi.hoisted(() => ({ negados: new Set<string>() }))
vi.mock('@/hooks/use-access', () => ({
  useAccess: () => ({ can: (p: string) => !acceso.negados.has(p), canAny: () => true, canAll: () => true }),
}))
const avisos = vi.hoisted(() => ({ toast: vi.fn() }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: avisos.toast }) }))
vi.mock('@/hooks/useDebounce', () => ({ useDebounce: (v: unknown) => v }))
vi.mock('@/hooks/use-menu-socket-events', () => ({ useMenuSocketEvents: () => {} }))
vi.mock('@/hooks/useProductCreationTour', () => ({ useProductCreationTour: () => ({ start: estables.start }) }))
vi.mock('@/hooks/useRecipeCreationTour', () => ({ useRecipeCreationTour: () => ({ start: estables.start }) }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ checkFeatureAccess: () => false }) }))
vi.mock('@/utils/datetime', () => ({ useVenueDateTime: () => ({ formatDate: (s: string) => s, formatTime: () => '9:55' }) }))
vi.mock('../../MenuMakerLayout', () => ({ useMenuMakerHeader: () => ({ setHeader: estables.setHeader }) }))
vi.mock('@/components/onboarding/TourDiscoveryBanner', () => ({ TourDiscoveryBanner: () => null }))
vi.mock('@/pages/Menu/Products/components/AvisoAparatosIva', () => ({ AvisoAparatosIva: () => null }))
vi.mock('@/components/inventory/InventoryDetailsModal', () => ({ InventoryDetailsModal: () => null }))
type PropsDelAjuste = { open: boolean; onConfirm: (a: number, r: string, n?: string) => void; onOpenChange: (o: boolean) => void }
const ajuste = vi.hoisted(() => ({ props: [] as PropsDelAjuste[] }))
vi.mock('@/components/AdjustStockDialog', () => ({
  AdjustStockDialog: (p: PropsDelAjuste) => {
    ajuste.props.push({ open: p.open, onConfirm: p.onConfirm, onOpenChange: p.onOpenChange })
    return null
  },
}))
vi.mock('@/pages/Inventory/components/ProductTypeSelectorModal', () => ({ ProductTypeSelectorModal: () => null }))
vi.mock('@/pages/Menu/Services/ConvertToServiceDialog', () => ({ ConvertToServiceDialog: () => null }))
vi.mock('@/pages/Inventory/components/ProductWizardDialog', () => ({ ProductWizardDialog: () => null }))
vi.mock('../components/ProductGroupDialog', () => ({ ProductGroupDialog: () => null }))
vi.mock('../components/SuggestionsBanner', () => ({ SuggestionsBanner: () => null }))
vi.mock('react-i18next', () => ({ useTranslation: () => estables.i18n }))
// La oferta de planes la manda el SERVIDOR: aquí se simula, con la v1 por default.
vi.mock('@/hooks/usePlanOffer', async () => {
  const f = await import('@/hooks/__tests__/planOfferFixtures')
  return f.moduloDelHookConOferta(() => f.ofertaActual.valor)
})
const ajustar = vi.hoisted(() => ({ adjustStock: vi.fn() }))
vi.mock('@/services/inventory.service', async importOriginal => ({
  ...(await importOriginal<object>()),
  productInventoryApi: { adjustStock: ajustar.adjustStock },
}))

import Products from '../Products'
import { RATO_DEL_DOBLE_CLIC_MS } from '@/lib/llaveDeEnvio'

const conPiezas = (id: string, name: string) => ({
  id,
  name,
  price: 20,
  type: 'REGULAR',
  active: true,
  imageUrl: null,
  trackInventory: true,
  inventoryMethod: 'QUANTITY',
  modifierGroups: [],
  updatedAt: '2026-10-01',
})

function pintar() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/venues/mi-tienda/menumaker/products']}>
        <Products />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

async function abrirAjusteDe(nombre: string) {
  const user = userEvent.setup()
  pintar()
  await screen.findByText(nombre)
  await user.click(within(screen.getByText(nombre).closest('tr')!).getByRole('button', { name: 'modifiers.actions.openMenu' }))
  await user.click(await screen.findByRole('menuitem', { name: /products\.actions\.adjustStock/ }))
  await waitFor(() => expect(ajuste.props.some(p => p.open)).toBe(true))
  return ajuste.props[ajuste.props.length - 1]
}

/** La pregunta no se contesta en su primer medio segundo (el segundo clic de un doble clic). */
const contestar = async (boton: string) => {
  const b = await screen.findByRole('button', { name: boton })
  await new Promise(r => setTimeout(r, RATO_DEL_DOBLE_CLIC_MS + 50))
  fireEvent.click(b)
}
const ultima = () => ajuste.props[ajuste.props.length - 1]

const rechazo = (status: number, data: object) => Object.assign(new Error('rechazo'), { response: { status, data } })

afterEach(() => {
  ofertaActual.valor = OFERTA_V1_CON_LISTAS
})

beforeEach(() => {
  ofertaActual.valor = OFERTA_V1_CON_LISTAS
  acceso.negados.clear()
  ajustar.adjustStock.mockResolvedValue({ data: { message: 'ok', data: { currentStock: 12 } } })
  avisos.toast.mockReset()
  ajuste.props = []
  menu.getProducts.mockResolvedValue([conPiezas('a', 'Libreta')])
})

describe('Products — «Ajustar existencias» sin Premium (na1d52b5)', { timeout: 20_000 }, () => {
  // NEW FEATURE TESTS
  it('el SERVIDOR rechaza el ajuste por plan: el aviso lo dice en español (no el inglés del SERVIDOR) y que no cambió nada', async () => {
    ajustar.adjustStock.mockRejectedValue(
      rechazo(403, {
        error: 'Feature not available',
        message: 'This venue does not have access to the INVENTORY_TRACKING feature.',
        featureCode: 'INVENTORY_TRACKING',
        subscriptionRequired: true,
      }),
    )
    const dialogo = await abrirAjusteDe('Libreta')
    dialogo.onConfirm(5, 'RECOUNT')
    await waitFor(() => expect(avisos.toast).toHaveBeenCalled())
    expect(avisos.toast).toHaveBeenLastCalledWith(
      expect.objectContaining({
        title: 'products.toasts.adjustStockPremiumTitle:plan.tiers.premium.name', // la v1: «Premium», como hoy
        description: 'products.toasts.adjustStockPremium',
        variant: 'destructive',
      }),
    )
  })

  it('D7 · el aviso dice el plan que da el inventario en la versión vigente (renombrado) y, si ya ningún plan lo da, no recomienda uno', async () => {
    const rechazoDePlan = rechazo(403, { error: 'x', message: 'This venue does not have access.', featureCode: 'INVENTORY_TRACKING', subscriptionRequired: true })
    ajustar.adjustStock.mockRejectedValue(rechazoDePlan)
    const nombres = { ...OFERTA_CON_LISTAS.featureNames, INVENTORY_TRACKING: { es: 'Inventario', en: 'Inventory', fr: 'Inventory' } }
    ofertaActual.valor = {
      ...OFERTA_CON_LISTAS,
      featureNames: nombres,
      PRO: { ...OFERTA_CON_LISTAS.PRO, features: [...OFERTA_CON_LISTAS.PRO.features, 'INVENTORY_TRACKING'] },
    } as never
    let dialogo = await abrirAjusteDe('Libreta')
    dialogo.onConfirm(5, 'RECOUNT')
    await waitFor(() => expect(avisos.toast).toHaveBeenCalled())
    expect(avisos.toast).toHaveBeenLastCalledWith(expect.objectContaining({ title: 'products.toasts.adjustStockPremiumTitle:Plus' }))
    cleanup()
    avisos.toast.mockReset()
    ajuste.props = []
    ofertaActual.valor = {
      ...OFERTA_CON_LISTAS,
      featureNames: nombres,
      PREMIUM: { ...OFERTA_CON_LISTAS.PREMIUM, features: OFERTA_CON_LISTAS.PREMIUM.features.filter(c => c !== 'INVENTORY_TRACKING') },
    } as never
    dialogo = await abrirAjusteDe('Libreta')
    dialogo.onConfirm(5, 'RECOUNT')
    await waitFor(() => expect(avisos.toast).toHaveBeenCalled())
    expect(avisos.toast).toHaveBeenLastCalledWith(expect.objectContaining({ title: 'billing:featureGate.notInPlans' }))
  })

  it('prueba vencida o suscripción suspendida: se muestra el motivo del SERVIDOR (cómo recuperarlo), no «es Premium» (Codex r9 #5)', async () => {
    ajustar.adjustStock.mockRejectedValue(
      rechazo(403, {
        error: 'Feature trial expired',
        message: 'Your trial for Inventario has expired. Please add a payment method to continue using this feature.',
        featureCode: 'INVENTORY_TRACKING',
        trialExpired: true,
      }),
    )
    const dialogo = await abrirAjusteDe('Libreta')
    dialogo.onConfirm(5, 'RECOUNT')
    await waitFor(() => expect(avisos.toast).toHaveBeenCalled())
    expect(avisos.toast).toHaveBeenLastCalledWith(
      expect.objectContaining({ title: 'error', description: expect.stringContaining('trial') }),
    )
  })

  // REGRESSION TESTS
  it('la opción se ve y abre el ajuste como siempre: no hay candado con una respuesta guardada (Codex r4 #4)', async () => {
    const dialogo = await abrirAjusteDe('Libreta')
    expect(dialogo.open).toBe(true)
  })

  it('otro rechazo (p. ej. sin permiso) sigue mostrando el mensaje del SERVIDOR', async () => {
    ajustar.adjustStock.mockRejectedValue(rechazo(403, { message: 'No tienes permiso para ajustar existencias' }))
    const dialogo = await abrirAjusteDe('Libreta')
    dialogo.onConfirm(5, 'RECOUNT')
    await waitFor(() => expect(avisos.toast).toHaveBeenCalled())
    expect(avisos.toast).toHaveBeenLastCalledWith(
      expect.objectContaining({ title: 'error', description: 'No tienes permiso para ajustar existencias', variant: 'destructive' }),
    )
  })

  it('un ajuste que sí pasa se manda con su cantidad y avisa que se guardó', async () => {
    const dialogo = await abrirAjusteDe('Libreta')
    dialogo.onConfirm(5, 'RECOUNT', 'conteo')
    // D2: con su llave de un solo envío (4º argumento).
    await waitFor(() => expect(ajustar.adjustStock).toHaveBeenCalledWith('v1', 'a', expect.objectContaining({ quantity: 5 }), expect.any(String)))
    await waitFor(() => expect(avisos.toast).toHaveBeenLastCalledWith({ title: 'inventory:rawMaterials.messages.stockAdjusted' }))
  })

  // D2 (18-nov-2026) y hz:5b427945:D2: sin respuesta no se sabe si el SERVIDOR ya sumó las piezas. «Reintentar» repite el mismo envío.
  it.each([
    ['sin respuesta (red)', new Error('Network Error')],
    ['un 5xx', rechazo(502, { message: 'Bad Gateway' })],
  ])('%s: lo dice, relee la lista y «Reintentar» lleva la misma llave', async (_c, error) => {
    ajustar.adjustStock.mockRejectedValueOnce(error)
    const dialogo = await abrirAjusteDe('Libreta')
    const lecturas = menu.getProducts.mock.calls.length
    dialogo.onConfirm(5, 'RECOUNT')
    await contestar('adjustOnce.retry')
    await waitFor(() => expect(ultima().open).toBe(false))
    const [primero, segundo] = ajustar.adjustStock.mock.calls
    expect(primero).toEqual(['v1', 'a', { type: 'ADJUSTMENT', quantity: 5, reason: 'RECOUNT', lastSeenMovementId: null }, expect.stringMatching(/^[0-9a-f-]{36}$/)])
    expect(segundo).toEqual(primero)
    await waitFor(() => expect(menu.getProducts.mock.calls.length).toBeGreaterThan(lecturas))
  })

  it('ya había uno igual y era el mismo: cierra sin decir «guardado» y relee la lista', async () => {
    const details = { lastMovementId: 'm1', itemName: 'Libreta', quantity: 5, count: 1, createdAt: '2026-12-26T15:55:00Z', createdByName: 'Ana Ruiz' }
    ajustar.adjustStock.mockRejectedValue(rechazo(409, { message: 'x', code: 'STOCK_ADJUST_LOOKS_REPEATED', details }))
    const dialogo = await abrirAjusteDe('Libreta')
    const lecturas = menu.getProducts.mock.calls.length
    dialogo.onConfirm(5, 'RECOUNT')
    await contestar('adjustOnce.no')
    await waitFor(() => expect(ultima().open).toBe(false))
    expect(avisos.toast.mock.calls.map(c => c[0].title)).toEqual(['adjustOnce.notAddedTitle'])
    await waitFor(() => expect(menu.getProducts.mock.calls.length).toBeGreaterThan(lecturas))
  })

  // hz:5b427945:D4: con el motivo «Recuento», lo que importa es el total que quedó en «Nuevo stock».
  it('🔴 motivo «Recuento» con la existencia ya cambiada: pregunta y deja lo contado; con otro motivo la cantidad va tal cual', async () => {
    menu.getProducts.mockResolvedValue([{ ...conPiezas('a', 'Libreta'), inventory: { currentStock: '10' } }])
    ajustar.adjustStock.mockReset()
    ajustar.adjustStock
      .mockRejectedValueOnce(rechazo(409, { message: 'x', code: 'STOCK_CHANGED_SINCE_SEEN', details: { itemName: 'Libreta', currentStock: 7 } }))
      .mockResolvedValue({ data: { message: 'ok', data: { currentStock: 7 } } })
    const dialogo = await abrirAjusteDe('Libreta')
    dialogo.onConfirm(-3, 'recount')
    await contestar('adjustOnce.keepCounted:7')
    await waitFor(() => expect(ultima().open).toBe(false))
    expect(ajustar.adjustStock.mock.calls.map(c => [c[2].type, c[2].quantity, c[2].expectedStock])).toEqual([
      ['ADJUSTMENT', -3, 10],
      ['ADJUSTMENT', 0, 7],
    ])
    await new Promise(r => setTimeout(r, RATO_DEL_DOBLE_CLIC_MS + 50)) // el candado del doble clic
    const otra = await abrirAjusteDe('Libreta')
    otra.onConfirm(5, 'receiving')
    await waitFor(() => expect(ajustar.adjustStock).toHaveBeenCalledTimes(3))
    expect(ajustar.adjustStock.mock.calls[2][2]).toEqual({ type: 'ADJUSTMENT', quantity: 5, reason: 'receiving', lastSeenMovementId: null })
  })

  it('mientras se guarda la ventana no se cierra: lo que conteste es de ESE ajuste', async () => {
    ajustar.adjustStock.mockReturnValue(new Promise(() => {}))
    const dialogo = await abrirAjusteDe('Libreta')
    act(() => dialogo.onConfirm(5, 'RECOUNT'))
    await waitFor(() => expect(ajustar.adjustStock).toHaveBeenCalled())
    act(() => ultima().onOpenChange(false))
    expect(ultima().open).toBe(true)
  })

  it('otra ventana lleva otra llave', async () => {
    const dialogo = await abrirAjusteDe('Libreta')
    dialogo.onConfirm(5, 'RECOUNT')
    await waitFor(() => expect(ultima().open).toBe(false))
    await new Promise(r => setTimeout(r, RATO_DEL_DOBLE_CLIC_MS + 50)) // el candado del doble clic
    const otra = await abrirAjusteDe('Libreta')
    otra.onConfirm(7, 'RECOUNT')
    await waitFor(() => expect(ajustar.adjustStock).toHaveBeenCalledTimes(2))
    const [primera, segunda] = ajustar.adjustStock.mock.calls.map(c => c[3])
    expect(segunda).not.toBe(primera)
  })

  // Codex r2 #4: el botón se queda con el permiso de siempre (`menu:update`); `inventory:adjust` lo filtra la marca blanca en el
  // DASHBOARD y no en el SERVIDOR, y cambiarlo escondía el botón a quien sí podía guardar.
  it('sin `menu:update` la opción no aparece (como antes)', async () => {
    acceso.negados.add('menu:update')
    const user = userEvent.setup()
    pintar()
    await screen.findByText('Libreta')
    await user.click(within(screen.getByText('Libreta').closest('tr')!).getByRole('button', { name: 'modifiers.actions.openMenu' }))
    await screen.findByRole('menu')
    expect(screen.queryByRole('menuitem', { name: /products\.actions\.adjustStock/ })).toBeNull()
  })
})

describe('Products — quien sólo puede ver (hz:e8fc64b1:D6)', () => {
  const fila = async () => within((await screen.findByText('Libreta')).closest('tr')!)

  it('🔴 «Disponible» sale apagado y no hay menú de acciones vacío', async () => {
    acceso.negados.add('menu:update').add('menu:delete')
    pintar()
    expect((await fila()).getByRole('switch')).toBeDisabled()
    expect((await fila()).queryByRole('button', { name: 'modifiers.actions.openMenu' })).not.toBeInTheDocument()
  })

  it('con permiso responde, y el menú también sale a quien sólo puede borrar', async () => {
    acceso.negados.add('menu:update')
    pintar()
    expect((await fila()).getByRole('button', { name: 'modifiers.actions.openMenu' })).toBeEnabled()
    cleanup()
    acceso.negados.clear()
    pintar()
    expect((await fila()).getByRole('switch')).toBeEnabled()
  })
})
