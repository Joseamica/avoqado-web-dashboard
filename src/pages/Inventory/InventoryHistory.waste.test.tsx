import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'
import en from '@/locales/en/inventory.json'
import es from '@/locales/es/inventory.json'
import type { GlobalInventoryMovement } from '@/services/inventory.service'
import { aCentavos, Currency } from '@/utils/currency'
import InventoryHistory from './InventoryHistory'

/**
 * Historial global con mermas de la fase 1 del servidor:
 *  - una merma con folio muestra el costo del LOTE (−$8.00) y su motivo por código;
 *  - con costo desconocido dice «Sin valorar» (antes: «-», y el filtro inventaba costo actual);
 *  - el «sin existencia» del folio sale en su primer renglón;
 *  - una merma VIEJA (sin folio) se ve como siempre.
 */
let idioma: unknown = es
const t = (key: string | string[], opts?: Record<string, unknown>) => {
  if (typeof key !== 'string') return String(key)
  const raw = key.split('.').reduce<any>((o, k) => o?.[k], idioma)
  if (typeof raw !== 'string') return (opts?.defaultValue as string | undefined) ?? key
  return raw.replace(/\{\{(\w+)\}\}/g, (_, k) => String(opts?.[k] ?? ''))
}
const casilla = vi.hoisted(() => ({ ve: true }))
vi.mock('@/hooks/use-ver-costos', () => ({ useVerCostos: () => casilla.ve }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t, i18n: { language: 'es' } }) }))
vi.mock('@/components/ui/select', () => import('@/test/nativeSelectShim'))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', venue: { name: 'Café' } }) }))
vi.mock('@/hooks/use-unit-translation', () => ({ useUnitTranslation: () => ({ formatUnitWithQuantity: () => '' }) }))
vi.mock('@/hooks/useHistoryReviewTour', () => ({ useHistoryReviewTour: () => ({ start: () => {} }) }))
vi.mock('@/components/onboarding/TourDiscoveryBanner', () => ({ TourDiscoveryBanner: () => null }))
vi.mock('@/components/billing/FeatureGate', () => ({
  FeatureGate: ({ feature, children }: { feature: string; children: ReactNode }) => (
    <div data-testid={`candado-${feature}`}>{children}</div>
  ),
}))
const plan = { hasAccess: true }
vi.mock('@/hooks/use-tier-feature-access', () => ({ useTierFeatureAccess: () => plan }))
vi.mock('@/hooks/useDebounce', () => ({ useDebounce: (v: unknown) => v }))
const getGlobalMovements = vi.fn()
vi.mock('@/services/inventory.service', async importOriginal => {
  const mod = await importOriginal<typeof import('@/services/inventory.service')>()
  return { ...mod, inventoryHistoryApi: { getGlobalMovements: (...a: unknown[]) => getGlobalMovements(...a) } }
})

const base = {
  sku: 'SKU',
  category: 'INGREDIENT' as const,
  unit: 'KILOGRAM',
  cost: 100,
  unitCost: null,
  supplier: null,
  reference: null,
  createdBy: null,
  createdAt: '2026-09-21T18:00:00.000Z',
}
const filas = [
  { ...base, id: 'm1', itemName: 'Aguacate', type: 'SPOILAGE', quantity: -3, previousStock: 3, newStock: 0, reason: 'Caducó: caja', totalCost: -8, wasteReportId: 'r1', wasteReasonCode: 'EXPIRED', wasteUnrecorded: 2 },
  { ...base, id: 'm2', itemName: 'Coca', category: 'PRODUCT', type: 'LOSS', quantity: -1, previousStock: 5, newStock: 4, reason: 'Se cayó / derramó', totalCost: null, wasteReportId: 'r2', wasteReasonCode: 'DROPPED', wasteUnrecorded: null },
  { ...base, id: 'm3', itemName: 'Harina', type: 'SPOILAGE', quantity: -3, previousStock: 10, newStock: 7, reason: 'Expired', totalCost: -15, wasteReportId: null, wasteReasonCode: null, wasteUnrecorded: null },
] as unknown as GlobalInventoryMovement[]

function renderPage(data: GlobalInventoryMovement[] = filas) {
  casilla.ve = true
  getGlobalMovements.mockResolvedValue({ data: { data, meta: { total: data.length, page: 1, limit: 50 } } })
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const pagina = () => (
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <InventoryHistory />
      </MemoryRouter>
    </QueryClientProvider>
  )
  const { rerender } = render(pagina())
  return () => rerender(pagina())
}
const fila = async (nombre: string) => within((await screen.findByText(nombre)).closest('tr') as HTMLElement)

describe('InventoryHistory — mermas con folio', () => {
  it('muestra el costo del lote, el motivo por código y el «sin existencia»', async () => {
    renderPage()
    const r = await fila('Aguacate')
    expect(r.getByText(/−\$8\.00/)).toBeInTheDocument()
    expect(r.getByText(/caducó/)).toBeInTheDocument()
    expect(r.getByText('+2 sin existencia')).toBeInTheDocument()
  })

  it('sin costo conocido dice «Sin valorar», nunca $0', async () => {
    renderPage()
    const r = await fila('Coca')
    expect(r.getByText('Sin valorar')).toBeInTheDocument()
    expect(r.queryByText(/\$0\.00/)).toBeNull()
  })

  it('una merma vieja (sin folio) se ve como siempre: sin costo y sin «Sin valorar»', async () => {
    renderPage()
    const r = await fila('Harina')
    expect(r.queryByText('Sin valorar')).toBeNull()
    expect(r.queryByText(/\$15\.00/)).toBeNull()
  })
})

describe('InventoryHistory — regresos al inventario en inglés', () => {
  it('🔴 lo que entró regalado dice $0.00, no el costo de la ficha; lo que no trae costo sigue en «-» (Codex hz:5b427945:D3 r1 #6)', async () => {
    const entrada = { ...base, category: 'PRODUCT', type: 'PURCHASE', quantity: 2, previousStock: 0, newStock: 2, reason: '' }
    renderPage([
      { ...entrada, id: 'e1', itemName: 'Muestra', cost: 0, unitCost: 0, totalCost: 0 },
      { ...entrada, id: 'e2', itemName: 'Sin costo', cost: 0, unitCost: null, totalCost: 0 },
      { ...entrada, id: 'e3', itemName: 'Pagada', cost: 20, unitCost: 20, totalCost: 40 },
    ] as unknown as GlobalInventoryMovement[])
    expect((await fila('Muestra')).getByText('$0.00')).toBeInTheDocument()
    expect((await fila('Sin costo')).queryByText('$0.00')).not.toBeInTheDocument()
    expect((await fila('Pagada')).getByText('$40.00')).toBeInTheDocument()
    fireEvent.click(screen.getByText('Muestra'))
    expect(within(await screen.findByRole('dialog')).getByText('$0.00')).toBeInTheDocument()
  })

  it('🔴 el detalle de un recuento dice lo mismo que su fila, baje o suba (hz:19f33a0b:D3)', async () => {
    const recuento = { ...filas[2], type: 'COUNT', unitCost: null, cost: 25, wasteReportId: null }
    renderPage([
      { ...recuento, id: 'r1', itemName: 'Taza', quantity: -3, previousStock: 10, newStock: 7, totalCost: -75 },
      { ...recuento, id: 'r2', itemName: 'Plato', quantity: 2, previousStock: 5, newStock: 7, totalCost: 50 },
    ] as unknown as GlobalInventoryMovement[])
    for (const [nombre, dice] of [['Taza', '−$75.00'], ['Plato', '$50.00']]) {
      expect((await fila(nombre)).getByText(dice)).toBeInTheDocument()
      fireEvent.click(screen.getByText(nombre))
      expect(within(await screen.findByRole('dialog')).getByText(dice)).toBeInTheDocument()
      fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    }
  })

  it('🔴 el filtro de costo encuentra lo que se lee: $7.503 dice «$7.50» (Codex hz:5b427945:D3 r2 #3)', async () => {
    const compra = { ...base, category: 'PRODUCT', type: 'PURCHASE', previousStock: 0, reason: '' }
    const otraVez = renderPage([
      { ...compra, id: 'c1', itemName: 'Queso', quantity: 0.3, newStock: 0.3, cost: 25.01, unitCost: 25.01, totalCost: 7.503 },
      { ...compra, id: 'c2', itemName: 'Crema', quantity: 1, newStock: 1, cost: 9, unitCost: 9, totalCost: 9 },
    ] as unknown as GlobalInventoryMovement[])
    expect((await fila('Queso')).getByText('$7.50')).toBeInTheDocument()
    fireEvent.click(screen.getAllByRole('button', { name: /Costo total/ })[0])
    const monto = await screen.findByPlaceholderText('0.00')
    const ventana = within(monto.closest<HTMLElement>('[role=dialog]')!)
    fireEvent.change(ventana.getByRole('combobox'), { target: { value: 'eq' } })
    fireEvent.change(monto, { target: { value: '7.5' } })
    fireEvent.click(screen.getByRole('button', { name: /Aplicar/ }))
    await waitFor(() => expect(screen.queryByText('Crema')).not.toBeInTheDocument())
    expect(screen.getByText('Queso')).toBeInTheDocument()
    // Si le quitan «Ver costos», el filtro que ya no se ve deja de esconder movimientos (hz:e255fb63:D1, Codex panel r1 #4).
    casilla.ve = false
    otraVez()
    expect(await screen.findByText('Crema')).toBeInTheDocument()
    // $5.005 dice «$5.01»: no es de las de $5.00 (Codex código r3 #2).
    expect([5.005, 7.503, -5.005].map(n => [aCentavos(n), Currency(n)])).toEqual([[5.01, '$5.01'], [7.5, '$7.50'], [-5.01, '-$5.01']])
  })

  it('traduce el motivo del servidor, con y sin el producto en medio', async () => {
    idioma = en
    const regreso = (itemName: string, reason: string) =>
      ({ ...base, id: itemName, itemName, type: 'ADJUSTMENT', quantity: 1, previousStock: 0, newStock: 1, reason, totalCost: null }) as unknown as GlobalInventoryMovement
    renderPage([
      regreso('Pan', 'Devolución: regresa al inventario'),
      regreso('Queso', 'Devolución: Torta de jamón regresa al inventario'),
      regreso('Playera', 'Cambio de producto: regresa al inventario'),
      regreso('Jamón', 'Cambio de producto: Torta de jamón regresa al inventario'),
    ])
    for (const [fila_, motivo] of [
      ['Pan', 'Refund: returned to stock'],
      ['Queso', 'Refund: Torta de jamón returned to stock'],
      ['Playera', 'Product exchange: returned to stock'],
      ['Jamón', 'Product exchange: Torta de jamón returned to stock'],
    ]) {
      // La celda dice «<cantidad> <motivo>», por eso se compara por contenido.
      expect((await screen.findByText(fila_)).closest('tr')).toHaveTextContent(motivo)
    }
    idioma = es
  })
})

describe('InventoryHistory — corrección de costo (hz:bda06625:D1)', () => {
  const correccion = {
    ...base,
    id: 'm9',
    itemName: 'Harina',
    type: 'ADJUSTMENT',
    quantity: 0,
    previousStock: 10,
    newStock: 10,
    reason: 'Corrección de costo: lo que había valía $2,500.00 y ahora vale $25.00',
    cost: 0, // sin precio por unidad: el SERVIDOR no manda el de hoy
    totalCost: -2475,
    staffName: 'Ana Ruiz',
  } as unknown as GlobalInventoryMovement

  it('el renglón dice la diferencia en pesos y no «0» delante del motivo', async () => {
    renderPage([correccion])
    const r = await fila('Harina')
    expect(r.getByText(/−\$2,475\.00/)).toBeInTheDocument()
    expect(r.getByText('Corrección de costo: lo que había valía $2,500.00 y ahora vale $25.00')).toBeInTheDocument()
  })

  it('de $25 a $0 también se ven los pesos (Codex código r1 #5)', async () => {
    renderPage([{ ...correccion, reason: 'Corrección de costo: lo que había valía $25.00 y ahora vale $0.00', totalCost: -25 }])
    expect((await fila('Harina')).getByText('−$25.00')).toBeInTheDocument()
  })

  it('su detalle dice los pesos y quién lo hizo', async () => {
    renderPage([correccion])
    fireEvent.click(await screen.findByText('Harina'))
    const detalle = within(await screen.findByRole('dialog'))
    expect(detalle.getByText(/−\$2,475\.00/)).toBeInTheDocument()
    expect(detalle.getByText('Ana Ruiz')).toBeInTheDocument()
  })

  // hz:77bc0e80:D41: aquí no cambia lo que hay en existencia, sino lo que costó lo vendido.
  it.each([
    [-1, '$6.00, no $5.00', 'Sube $1.00'],
    [3, '$12.00, no $15.00', 'Baja $3.00'],
  ])('lo que salió sin existencia: su detalle dice cuánto cambia el costo de ventas (%s)', async (totalCost, costo, dice) => {
    const reason = `Corrección de costo: lo que salió sin existencia costó ${costo}`
    renderPage([{ ...correccion, type: 'USAGE', previousStock: -1, newStock: -1, reason, totalCost } as unknown as GlobalInventoryMovement])
    fireEvent.click(await screen.findByText('Harina'))
    const detalle = within(await screen.findByRole('dialog'))
    expect(detalle.getByText('Costo de ventas')).toBeInTheDocument()
    expect(detalle.getByText(dice)).toBeInTheDocument()
    expect(detalle.getByText(reason)).toBeInTheDocument()
    expect(detalle.queryByText('Cambio en lo que vale')).not.toBeInTheDocument()
  })
})

// hz:798f5155:D1: sin Premium decía «No tienes permiso para ver esta información.», aunque la abriera el dueño.
describe('InventoryHistory — candado de plan de Inventario', () => {
  it('la página va detrás del cartel', async () => {
    renderPage()
    await screen.findByText('Aguacate')
    expect(screen.getByTestId('candado-INVENTORY_TRACKING')).toHaveTextContent('Aguacate')
  })

  it('sin plan no pide el historial', async () => {
    getGlobalMovements.mockClear()
    plan.hasAccess = false
    renderPage()
    await new Promise(r => setTimeout(r, 0))
    expect(getGlobalMovements).not.toHaveBeenCalled()
    plan.hasAccess = true
  })

  it('si el rechazo llegó antes que el plan, detrás del cartel no queda «No tienes permiso»', async () => {
    getGlobalMovements.mockRejectedValue({ isAxiosError: true, response: { status: 403 } })
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const pagina = () => (
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <InventoryHistory />
        </MemoryRouter>
      </QueryClientProvider>
    )
    const { rerender } = render(pagina())
    await screen.findByRole('alert')
    plan.hasAccess = false
    rerender(pagina())
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    plan.hasAccess = true
  })
})
