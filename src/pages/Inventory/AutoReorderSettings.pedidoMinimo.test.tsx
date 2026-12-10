// @vitest-environment jsdom
// D46 (hz:77bc0e80:D46): el reorden no prepara el pedido de un proveedor que queda bajo su «pedido mínimo». La pantalla lo dice en
// «Esto se re-ordenaría hoy» y al tocar «Ejecutar ahora», para que el gerente no crea que el insumo ya se pidió.
import type { ReactElement } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

import AutoReorderSettings from './AutoReorderSettings'

const m = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  toast: vi.fn(),
  // La llave y sus datos, para comprobar qué se le dice al gerente sin depender del archivo de textos.
  t: (k: string, o?: Record<string, unknown>) => (o ? `${k} ${JSON.stringify(o)}` : k),
  venue: { venueId: 'v1', fullBasePath: '/venues/mi-negocio' },
}))
vi.mock('@/api', () => ({ default: { get: m.get, post: m.post, put: vi.fn() } }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => m.venue }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: m.toast }) }))
vi.mock('react-router-dom', () => ({ useNavigate: () => vi.fn() }))
vi.mock('@/components/billing/FeatureGate', () => ({ FeatureGate: ({ children }: { children: ReactElement }) => children }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: m.t, i18n: { language: 'es' } }) }))

const renglon = (name: string, extra: Record<string, unknown>) => ({
  name,
  currentStock: 0,
  reorderPoint: 10,
  urgency: 'HIGH',
  suggestedQuantity: 30,
  estimatedCost: null,
  supplier: null,
  ...extra,
})

function pinta(items: unknown[]) {
  m.get.mockResolvedValue({
    data: {
      config: { enabled: true, dailyCapMxn: null, minUrgency: 'LOW' },
      hasDeliveryAddress: true,
      preview: { totalSuggestions: items.length, criticalCount: 0, items },
    },
  })
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AutoReorderSettings />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('Re-orden automático · pedido mínimo del proveedor', () => {
  it('🔴 el renglón de un proveedor que queda corto dice de quién es el mínimo y cuánto falta', async () => {
    pinta([
      renglon('Harina', { belowSupplierMinimum: { supplier: 'Molinos del Sur', minimumOrder: 500, orderTotal: 116, missing: 384 } }),
      renglon('Azúcar', { supplier: 'Dulces SA', estimatedCost: 300 }),
    ])

    const aviso = await screen.findByText(/autoReorder\.belowSupplierMinimum/)
    expect(aviso.textContent).toContain('"supplier":"Molinos del Sur"')
    expect(aviso.textContent).toContain('$384.00')
    expect(aviso.closest('li')?.textContent).toContain('Harina')
    // El que sí se pediría sigue igual, sin aviso.
    expect(screen.getAllByText(/autoReorder\.belowSupplierMinimum/)).toHaveLength(1)
    expect(screen.getByText(/Dulces SA/)).toBeTruthy()
  })

  it('con un servidor que todavía no manda el campo, la lista se ve como antes', async () => {
    pinta([renglon('Azúcar', { supplier: 'Dulces SA', estimatedCost: 300 })])

    expect(await screen.findByText(/Dulces SA/)).toBeTruthy()
    expect(screen.queryByText(/autoReorder\.belowSupplierMinimum/)).toBeNull()
  })

  it('🔴 «Ejecutar ahora» avisa cuántos insumos no se pidieron por el pedido mínimo', async () => {
    m.post.mockResolvedValue({ data: { result: { ordersCreated: 1, emailsSent: 0, skippedBajoElMinimo: 2 } } })
    pinta([])

    fireEvent.click(await screen.findByText('autoReorder.runNow'))

    await waitFor(() => expect(m.toast).toHaveBeenCalled())
    expect(m.toast.mock.calls[0][0]).toEqual({
      title: 'autoReorder.runNowDone {"count":1}',
      description: 'autoReorder.runNowBelowMinimum {"count":2}',
    })
  })

  it('🔴 «Ejecutar ahora» avisa también lo que dejó fuera el tope del día (Codex r3 #2)', async () => {
    m.post.mockResolvedValue({ data: { result: { ordersCreated: 0, emailsSent: 0, skippedBajoElMinimo: 1, skippedCap: 2 } } })
    pinta([])

    fireEvent.click(await screen.findByText('autoReorder.runNow'))

    await waitFor(() => expect(m.toast).toHaveBeenCalled())
    expect(m.toast.mock.calls[0][0]).toEqual({
      title: 'autoReorder.runNowDone {"count":0}',
      description: 'autoReorder.runNowBelowMinimum {"count":1} autoReorder.runNowOverCap {"count":2}',
    })
  })

  it('si nada quedó fuera por el mínimo (o el servidor no lo dice), el aviso es el de siempre', async () => {
    m.post.mockResolvedValue({ data: { result: { ordersCreated: 2, emailsSent: 0 } } })
    pinta([])

    fireEvent.click(await screen.findByText('autoReorder.runNow'))

    await waitFor(() => expect(m.toast).toHaveBeenCalled())
    expect(m.toast.mock.calls[0][0]).toEqual({ title: 'autoReorder.runNowDone {"count":2}', description: undefined })
  })
})
