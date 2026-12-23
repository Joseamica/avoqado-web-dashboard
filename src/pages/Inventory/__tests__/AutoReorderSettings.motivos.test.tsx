import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, it, vi } from 'vitest'
import en from '@/locales/en/inventory.json'
import es from '@/locales/es/inventory.json'

// hz:78a44aa6:D3: «Esto se re-ordenaría hoy» seguía enseñando como pedido lo que la corrida salta (lo ya pedido).
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string, o?: { count?: number }) => (o?.count ? `${k}:${o.count}` : k) }),
}))
const { post } = vi.hoisted(() => ({ post: vi.fn() }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true }) }))
vi.mock('@/api', () => ({ default: { post } }))
vi.mock('react-router-dom', () => ({ useNavigate: () => vi.fn() }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'ven1', fullBasePath: '/venues/x' }) }))
vi.mock('@/components/billing/FeatureGate', () => ({ FeatureGate: ({ children }: { children: React.ReactNode }) => <>{children}</> }))
vi.mock('@/services/inventory.service', async importOriginal => ({
  ...(await importOriginal<typeof import('@/services/inventory.service')>()),
  getAutoReorderSettings: vi.fn(),
}))

import { getAutoReorderSettings, type AutoReorderPreviewItem } from '@/services/inventory.service'
import AutoReorderSettings from '../AutoReorderSettings'

const renglon = (name: string, skippedReason: AutoReorderPreviewItem['skippedReason']): AutoReorderPreviewItem => ({
  name,
  currentStock: 1,
  reorderPoint: 10,
  urgency: 'HIGH',
  suggestedQuantity: 9,
  estimatedCost: null,
  supplier: skippedReason ? null : 'Proveedor',
  skippedReason,
})
const lectura = (enabled: boolean, items: AutoReorderPreviewItem[], total = items.length) => ({
  config: { enabled, dailyCapMxn: null, minUrgency: 'LOW' as const },
  hasDeliveryAddress: true,
  preview: { totalSuggestions: total, criticalCount: 0, items },
})
const pintar = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AutoReorderSettings />
    </QueryClientProvider>,
  )

beforeEach(() => vi.clearAllMocks())

it('cada renglón que no se pide dice por qué, y «Ejecutar ahora» vuelve a leer la lista', async () => {
  vi.mocked(getAutoReorderSettings)
    .mockResolvedValueOnce(lectura(true, [renglon('Tomate', null)]))
    .mockResolvedValue(lectura(true, [renglon('Tomate', 'OPEN_ORDER'), renglon('Queso', 'DAILY_CAP')]))
  post.mockResolvedValue({ data: { result: { ordersCreated: 1, emailsSent: 0 } } })
  pintar()
  await userEvent.click(await screen.findByRole('button', { name: 'autoReorder.runNow' }))
  await waitFor(() => expect(screen.getByText('autoReorder.skipped.OPEN_ORDER')).toBeInTheDocument())
  expect(screen.getByText('autoReorder.skipped.DAILY_CAP')).toBeInTheDocument()
  expect(screen.queryByText('autoReorder.previewDisabled')).not.toBeInTheDocument()
})

it('mientras la corrida no contesta, «Ejecutar ahora» dice que está trabajando (hz:19aedcbb:D2)', async () => {
  vi.mocked(getAutoReorderSettings).mockResolvedValue(lectura(true, [renglon('Tomate', null)]))
  post.mockReturnValue(new Promise(() => undefined))
  pintar()
  await userEvent.click(await screen.findByRole('button', { name: 'autoReorder.runNow' }))
  const boton = await screen.findByRole('button', { name: 'autoReorder.running' })
  expect(boton).toBeDisabled()
  expect(boton.querySelector('.animate-spin')).not.toBeNull()
})

it('apagado lo dice, y avisa cuántos artículos no caben en la lista', async () => {
  vi.mocked(getAutoReorderSettings).mockResolvedValue(lectura(false, [renglon('Tomate', null)], 4))
  pintar()
  expect(await screen.findByText('autoReorder.previewDisabled')).toBeInTheDocument()
  expect(screen.getByText('autoReorder.previewMore:3')).toBeInTheDocument()
})

it('cada motivo del SERVIDOR tiene texto en español e inglés', () => {
  // BELOW_MINIMUM usa su propio texto, con proveedor y cuánto falta.
  const motivos = ['NO_SUPPLIER', 'NO_QUANTITY', 'UNUSABLE_PRICE', 'OPEN_ORDER', 'REJECTED_ORDER', 'LOW_URGENCY', 'DAILY_CAP']
  for (const idioma of [es, en]) {
    expect(Object.keys((idioma.autoReorder as { skipped?: object }).skipped ?? {}).sort()).toEqual([...motivos].sort())
  }
})
