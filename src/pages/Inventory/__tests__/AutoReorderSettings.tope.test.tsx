import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, it, vi } from 'vitest'

// D43 (hz:77bc0e80:D43, Codex r3 #5): lo que otra pestaña guardó después ya no se repisa con lo escrito aquí antes.
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('react-router-dom', () => ({ useNavigate: () => vi.fn() }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'ven1', fullBasePath: '/venues/x' }) }))
vi.mock('@/components/billing/FeatureGate', () => ({ FeatureGate: ({ children }: { children: React.ReactNode }) => <>{children}</> }))
vi.mock('@/services/inventory.service', () => ({
  getAutoReorderSettings: vi.fn(),
  updateAutoReorderSettings: vi.fn(),
  runAutoReorderNow: vi.fn(),
}))

import { getAutoReorderSettings, updateAutoReorderSettings } from '@/services/inventory.service'
import AutoReorderSettings from '../AutoReorderSettings'

const lectura = (dailyCapMxn: number | null) => ({
  config: { enabled: false, dailyCapMxn, minUrgency: 'LOW' as const },
  hasDeliveryAddress: true,
  preview: { totalSuggestions: 0, criticalCount: 0, items: [] },
})

beforeEach(() => vi.clearAllMocks())

it('r13-3: durante Guardar no se puede cambiar el tope de 1000, la urgencia ni el interruptor', async () => {
  const user = userEvent.setup()
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  vi.mocked(getAutoReorderSettings).mockResolvedValueOnce(lectura(null)).mockResolvedValue(lectura(1000))
  let responder!: (value: { config: ReturnType<typeof lectura>['config'] }) => void
  vi.mocked(updateAutoReorderSettings).mockImplementationOnce(() => new Promise(resolve => (responder = resolve)))
  render(
    <QueryClientProvider client={client}>
      <AutoReorderSettings />
    </QueryClientProvider>,
  )
  const tope = await screen.findByRole('textbox')
  await user.type(tope, '1000')
  await user.click(screen.getByRole('button', { name: 'autoReorder.save' }))
  await waitFor(() => expect(responder).toBeDefined())
  await user.type(tope, '500', { initialSelectionStart: 0, initialSelectionEnd: 4 })
  expect(tope).toHaveValue('1000')
  expect(tope).toBeDisabled()
  expect(screen.getByRole('switch')).toBeDisabled()
  expect(screen.getByRole('button', { name: 'autoReorder.urgency.HIGH' })).toBeDisabled()
  await act(async () => responder({ config: lectura(1000).config }))
  await waitFor(() => expect(tope).toBeEnabled())
  expect(tope).toHaveValue('1000')
})

it('🔴 un tope que otra pestaña quitó después de guardar aquí se ve vacío y no se vuelve a mandar al tocar otro ajuste', async () => {
  const user = userEvent.setup()
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  vi.mocked(getAutoReorderSettings)
    .mockResolvedValueOnce(lectura(null) as never) // al abrir
    .mockResolvedValueOnce(lectura(1500) as never) // la recarga tras guardar aquí
    .mockResolvedValue(lectura(null) as never) // después, otra pestaña lo quitó
  vi.mocked(updateAutoReorderSettings).mockImplementation(async (_v, config) => ({ config }))
  render(
    <QueryClientProvider client={client}>
      <AutoReorderSettings />
    </QueryClientProvider>,
  )
  const tope = (await screen.findByRole('textbox')) as HTMLInputElement
  await user.type(tope, '1500')
  await user.click(screen.getByRole('button', { name: 'autoReorder.save' }))
  await waitFor(() => expect(updateAutoReorderSettings).toHaveBeenCalledTimes(1))
  await waitFor(() => expect(getAutoReorderSettings).toHaveBeenCalledTimes(2))

  await act(() => client.refetchQueries({ queryKey: ['autoReorderSettings', 'ven1'] }))
  await waitFor(() => expect(tope.value).toBe(''))
  await user.click(screen.getByRole('button', { name: 'autoReorder.urgency.HIGH' }))
  await user.click(screen.getByRole('button', { name: 'autoReorder.save' }))
  await waitFor(() => expect(updateAutoReorderSettings).toHaveBeenCalledTimes(2))
  expect(vi.mocked(updateAutoReorderSettings).mock.calls[1][1]).toMatchObject({ dailyCapMxn: null, minUrgency: 'HIGH' })
})
