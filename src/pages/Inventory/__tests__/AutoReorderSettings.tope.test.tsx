import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, it, vi } from 'vitest'

// D43 (hz:77bc0e80:D43, Codex r3 #5): lo que otra pestaña guardó después ya no se repisa con lo escrito aquí antes.
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))
const { toast, put, post } = vi.hoisted(() => ({ toast: vi.fn(), put: vi.fn(), post: vi.fn() }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true }) }))
vi.mock('@/api', () => ({ default: { put, post } }))
vi.mock('react-router-dom', () => ({ useNavigate: () => vi.fn() }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'ven1', fullBasePath: '/venues/x' }) }))
vi.mock('@/components/billing/FeatureGate', () => ({ FeatureGate: ({ children }: { children: React.ReactNode }) => <>{children}</> }))
vi.mock('@/services/inventory.service', async importOriginal => ({
  ...(await importOriginal<typeof import('@/services/inventory.service')>()),
  getAutoReorderSettings: vi.fn(),
}))

import { getAutoReorderSettings } from '@/services/inventory.service'
import AutoReorderSettings from '../AutoReorderSettings'

const lectura = (dailyCapMxn: number | null) => ({
  config: { enabled: false, dailyCapMxn, minUrgency: 'LOW' as const },
  hasDeliveryAddress: true,
  preview: { totalSuggestions: 0, criticalCount: 0, items: [] },
})

beforeEach(() => {
  vi.clearAllMocks()
  put.mockReset()
  post.mockReset()
})

it.each([false, true])('r14-4: un guardado sin red no se envía al reconectar (salir antes: %s)', async salir => {
  const user = userEvent.setup()
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  vi.mocked(getAutoReorderSettings).mockResolvedValue(lectura(null))
  put.mockResolvedValue({ data: lectura(1000) })
  const { unmount } = render(
    <QueryClientProvider client={client}>
      <AutoReorderSettings />
    </QueryClientProvider>,
  )
  const tope = await screen.findByRole('textbox')
  await user.type(tope, '1000')
  const conexion = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  try {
    act(() => onlineManager.setOnline(false))
    await user.click(screen.getByRole('button', { name: 'autoReorder.save' }))
    if (salir) unmount()
    else {
      await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: 'autoReorder.saveError', variant: 'destructive' }))
      expect(tope).toHaveValue('1000')
      expect(tope).toBeEnabled()
      expect(screen.getByRole('switch')).toBeEnabled()
      expect(screen.getByRole('button', { name: 'autoReorder.urgency.HIGH' })).toBeEnabled()
      await user.type(tope, '5')
      expect(tope).toHaveValue('10005')
    }
    conexion.mockReturnValue(true)
    await act(async () => {
      onlineManager.setOnline(true)
      await client.resumePausedMutations()
    })
    expect(put).not.toHaveBeenCalled()
  } finally {
    unmount()
    onlineManager.setOnline(true)
    await client.resumePausedMutations()
    conexion.mockRestore()
  }
})

it('r13-3: durante Guardar no se puede cambiar el tope de 1000, la urgencia ni el interruptor', async () => {
  const user = userEvent.setup()
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  vi.mocked(getAutoReorderSettings).mockResolvedValueOnce(lectura(null)).mockResolvedValue(lectura(1000))
  let responder!: (value: { data: ReturnType<typeof lectura> }) => void
  put.mockImplementationOnce(() => new Promise(resolve => (responder = resolve)))
  render(
    <QueryClientProvider client={client}>
      <AutoReorderSettings />
    </QueryClientProvider>,
  )
  const tope = await screen.findByRole('textbox')
  await user.type(tope, '1000')
  await user.click(screen.getByRole('button', { name: 'autoReorder.save' }))
  await waitFor(() => expect(responder).toBeDefined())
  expect(put).toHaveBeenCalledWith(
    '/api/v1/dashboard/venues/ven1/inventory/auto-reorder',
    { dailyCapMxn: 1000 },
    {
      repetible: false,
      signal: expect.any(AbortSignal),
    },
  )
  await user.type(tope, '500', { initialSelectionStart: 0, initialSelectionEnd: 4 })
  expect(tope).toHaveValue('1000')
  expect(tope).toBeDisabled()
  expect(screen.getByRole('switch')).toBeDisabled()
  expect(screen.getByRole('button', { name: 'autoReorder.urgency.HIGH' })).toBeDisabled()
  await act(async () => responder({ data: lectura(1000) }))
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
  put.mockImplementation(async (_url, config) => ({ data: { config: { ...lectura(1500).config, ...config } } }))
  render(
    <QueryClientProvider client={client}>
      <AutoReorderSettings />
    </QueryClientProvider>,
  )
  const tope = (await screen.findByRole('textbox')) as HTMLInputElement
  await user.type(tope, '1500')
  await user.click(screen.getByRole('button', { name: 'autoReorder.save' }))
  await waitFor(() => expect(put).toHaveBeenCalledTimes(1))
  await waitFor(() => expect(getAutoReorderSettings).toHaveBeenCalledTimes(2))

  await act(() => client.refetchQueries({ queryKey: ['autoReorderSettings', 'ven1'] }))
  await waitFor(() => expect(tope.value).toBe(''))
  await user.click(screen.getByRole('button', { name: 'autoReorder.urgency.HIGH' }))
  await user.click(screen.getByRole('button', { name: 'autoReorder.save' }))
  await waitFor(() => expect(put).toHaveBeenCalledTimes(2))
  expect(put.mock.calls[1][1]).toEqual({ minUrgency: 'HIGH' })
})

it('r15-2: el acuse viejo no cambia el tope de otra apertura ni lo reenvía', async () => {
  const user = userEvent.setup()
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  let capGuardado = 100
  vi.mocked(getAutoReorderSettings).mockImplementation(async () => lectura(capGuardado))
  let entregarAcuseViejo!: () => void
  put.mockImplementationOnce((_url, config) => {
    capGuardado = config.dailyCapMxn
    return new Promise(resolve => {
      entregarAcuseViejo = () => resolve({ data: lectura(1000) })
    })
  })
  put.mockImplementation(async (_url, config) => {
    if (config.dailyCapMxn !== undefined) capGuardado = config.dailyCapMxn
    return { data: { config: { ...lectura(capGuardado).config, ...config } } }
  })
  const abrir = () =>
    render(
      <QueryClientProvider client={client}>
        <AutoReorderSettings />
      </QueryClientProvider>,
    )
  const guardar = () => screen.getByRole('button', { name: 'autoReorder.save' })
  const primera = abrir()
  await user.clear(await screen.findByRole('textbox'))
  await user.type(screen.getByRole('textbox'), '1000')
  await user.click(guardar())
  await waitFor(() => expect(put).toHaveBeenCalledTimes(1))
  primera.unmount()

  abrir()
  const tope = await screen.findByRole('textbox')
  await waitFor(() => expect(tope).toHaveValue('1000'))
  await user.clear(tope)
  await user.type(tope, '500')
  await user.click(guardar())
  await waitFor(() => expect(put).toHaveBeenCalledTimes(2))
  await waitFor(() => expect(tope).toBeEnabled())

  let terminarLectura!: () => void
  vi.mocked(getAutoReorderSettings).mockImplementationOnce(
    () =>
      new Promise(resolve => {
        terminarLectura = () => resolve(lectura(500))
      }),
  )
  await act(async () => entregarAcuseViejo())
  await waitFor(() => expect(terminarLectura).toBeDefined())
  expect(client.getQueryData(['autoReorderSettings', 'ven1'])).toMatchObject({ config: { dailyCapMxn: 500 } })
  expect(tope).toHaveValue('500')
  await user.click(screen.getByRole('button', { name: 'autoReorder.urgency.HIGH' }))
  await user.click(guardar())
  expect(put.mock.calls[2][1]).toEqual({ minUrgency: 'HIGH' })
  await act(async () => terminarLectura())
})

it('r16-1: conserva el tope confirmado al perder la red antes de la lectura y guardar sólo la urgencia', async () => {
  const user = userEvent.setup()
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  let terminarLectura!: () => void
  const lecturaPendiente = new Promise<ReturnType<typeof lectura>>(resolve => (terminarLectura = () => resolve(lectura(500))))
  vi.mocked(getAutoReorderSettings)
    .mockResolvedValueOnce(lectura(1000))
    .mockImplementation(() => lecturaPendiente)
  let responder!: () => void
  put.mockImplementationOnce(() => new Promise(resolve => (responder = () => resolve({ data: { config: lectura(500).config } }))))
  put.mockImplementation(async (_url, config) => ({ data: { config: { ...lectura(500).config, ...config } } }))
  const { unmount } = render(
    <QueryClientProvider client={client}>
      <AutoReorderSettings />
    </QueryClientProvider>,
  )
  const tope = await screen.findByRole('textbox')
  const guardar = () => screen.getByRole('button', { name: 'autoReorder.save' })
  await user.clear(tope)
  await user.type(tope, '500')
  await user.click(guardar())
  await waitFor(() => expect(responder).toBeDefined())
  try {
    act(() => onlineManager.setOnline(false))
    await act(async () => responder())
    await waitFor(() => expect(tope).toBeEnabled())
    act(() => onlineManager.setOnline(true))
    await user.click(screen.getByRole('button', { name: 'autoReorder.urgency.HIGH' }))
    await user.click(guardar())
    await waitFor(() => expect(put).toHaveBeenCalledTimes(2))
    expect(put.mock.calls[1][1]).toEqual({ minUrgency: 'HIGH' })
    expect(tope).toHaveValue('500')
  } finally {
    await act(async () => terminarLectura())
    unmount()
    onlineManager.setOnline(true)
  }
})

it.each(['lectura vieja', 'antes del acuse', 'acuse perdido'])(
  'r17-1: guardar sólo la urgencia con %s nunca reenvía el tope visible',
  async caso => {
    const user = userEvent.setup()
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const abrir = () =>
      render(
        <QueryClientProvider client={client}>
          <AutoReorderSettings />
        </QueryClientProvider>,
      )
    const guardar = () => screen.getByRole('button', { name: 'autoReorder.save' })
    const key = ['autoReorderSettings', 'ven1']
    let terminar!: () => void
    vi.mocked(getAutoReorderSettings).mockResolvedValue(lectura(1000))
    put.mockImplementationOnce(
      () =>
        new Promise((resolve, reject) => {
          terminar = () => (caso === 'acuse perdido' ? reject(new Error('Sin acuse')) : resolve({ data: lectura(500) }))
        }),
    )
    put.mockResolvedValue({ data: { ...lectura(500), config: { ...lectura(500).config, minUrgency: 'HIGH' } } })
    const primera = abrir()
    const tope = await screen.findByRole('textbox')
    await user.clear(tope)
    await user.type(tope, '500')
    await user.click(guardar())
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1))
    primera.unmount()
    if (caso !== 'antes del acuse') await act(async () => terminar())

    abrir()
    if (caso === 'lectura vieja') act(() => client.setQueryData(key, lectura(1000)))
    await waitFor(() => expect(screen.getByRole('textbox')).toHaveValue('1000'))
    await user.click(screen.getByRole('button', { name: 'autoReorder.urgency.HIGH' }))
    await user.click(guardar())
    await waitFor(() => expect(put).toHaveBeenCalledTimes(2))
    if (caso === 'antes del acuse') await act(async () => terminar())
    expect(put.mock.calls[1][1]).toEqual({ minUrgency: 'HIGH' })
  },
)

it('Guardar sin tocar un ajuste no envía un PUT', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  vi.mocked(getAutoReorderSettings).mockResolvedValue(lectura(1000))
  render(
    <QueryClientProvider client={client}>
      <AutoReorderSettings />
    </QueryClientProvider>,
  )
  await userEvent.setup().click(await screen.findByRole('button', { name: 'autoReorder.save' }))
  expect(put).not.toHaveBeenCalled()
})

it('r15 ajeno: Ejecutar ahora sin red da error y jamás manda el pedido al reconectar', async () => {
  const user = userEvent.setup()
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const settings = lectura(null)
  vi.mocked(getAutoReorderSettings).mockResolvedValue({ ...settings, config: { ...settings.config, enabled: true } })
  post.mockResolvedValue({ data: { result: { ordersCreated: 1, emailsSent: 1 } } })
  const { unmount } = render(
    <QueryClientProvider client={client}>
      <AutoReorderSettings />
    </QueryClientProvider>,
  )
  const ejecutar = await screen.findByRole('button', { name: 'autoReorder.runNow' })
  const conexion = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  try {
    act(() => onlineManager.setOnline(false))
    await user.click(ejecutar)
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: 'autoReorder.runNowError', variant: 'destructive' }))
  } finally {
    unmount()
    conexion.mockRestore()
    await act(async () => {
      onlineManager.setOnline(true)
      await client.resumePausedMutations()
    })
    expect(post).not.toHaveBeenCalled()
  }
})
