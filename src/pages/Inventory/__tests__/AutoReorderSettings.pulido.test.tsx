import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, it, vi } from 'vitest'

// D56 (hz:77bc0e80:D56): los avisos de «Re-orden automático» dicen lo que de verdad pasó.
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string, o?: { count?: number }) => (o?.count === undefined ? k : `${k}:${o.count}`) }),
}))
const { toast, put, post, can } = vi.hoisted(() => ({ toast: vi.fn(), put: vi.fn(), post: vi.fn(), can: vi.fn() }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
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

const encendido = {
  config: { enabled: true, dailyCapMxn: null, minUrgency: 'LOW' as const },
  hasDeliveryAddress: true,
  preview: { totalSuggestions: 0, criticalCount: 0, items: [] },
}

async function abrir() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const invalidar = vi.spyOn(client, 'invalidateQueries')
  render(
    <QueryClientProvider client={client}>
      <AutoReorderSettings />
    </QueryClientProvider>,
  )
  const ejecutar = await screen.findByRole('button', { name: 'autoReorder.runNow' })
  return { ejecutar, invalidar, client, user: userEvent.setup() }
}

beforeEach(() => {
  vi.clearAllMocks()
  put.mockReset()
  post.mockReset()
  can.mockReturnValue(true)
  vi.mocked(getAutoReorderSettings).mockResolvedValue(encendido)
})

it.each([
  ['sin respuesta (venció el plazo)', Object.assign(new Error('canceled'), { isAxiosError: true })],
  ['un 500', Object.assign(new Error('500'), { isAxiosError: true, response: { status: 500, data: { message: 'Internal' } } })],
])('#2: %s no afirma que falló y relee las órdenes', async (_caso, error) => {
  post.mockRejectedValue(error)
  const { ejecutar, invalidar, user } = await abrir()
  await user.click(ejecutar)
  await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: 'autoReorder.runNowUnconfirmed', variant: 'destructive' }))
  expect(invalidar).toHaveBeenCalledWith({ queryKey: ['purchase-orders', 'ven1'] })
})

it('#2: un «ocupado» del SERVIDOR sigue diciendo que hay una corrida en curso', async () => {
  post.mockRejectedValue(
    Object.assign(new Error('409'), { isAxiosError: true, response: { status: 409, data: { code: 'AUTO_REORDER_BUSY' } } }),
  )
  const { ejecutar, user } = await abrir()
  await user.click(ejecutar)
  await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: 'autoReorder.runNowBusy', variant: 'destructive' }))
})

it('#4: con un tope sin guardar no se puede ejecutar y se dice por qué', async () => {
  const { ejecutar, user } = await abrir()
  expect(screen.queryByText('autoReorder.runNowSaveFirst')).toBeNull()
  await user.type(screen.getByRole('textbox'), '500')
  expect(ejecutar).toBeDisabled()
  expect(screen.getByText('autoReorder.runNowSaveFirst')).toBeInTheDocument()
})

it.each([
  [2, 'autoReorder.runNowOverCap:2'],
  [0, undefined],
  [undefined, undefined],
])('#17: con %s artículos fuera del tope, el aviso dice %s', async (skippedCap, description) => {
  post.mockResolvedValue({ data: { result: { ordersCreated: 1, emailsSent: 0, skippedCap } } })
  const { ejecutar, user } = await abrir()
  await user.click(ejecutar)
  await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: 'autoReorder.runNowDone:1', description }))
})

it('#21 y #23d: dos clics seguidos en «Guardar» mandan un solo cambio y el botón dice que está guardando', async () => {
  put.mockImplementation(() => new Promise(() => {}))
  const { user } = await abrir()
  await user.type(screen.getByRole('textbox'), '500')
  const guardar = screen.getByRole('button', { name: 'autoReorder.save' })
  act(() => {
    fireEvent.click(guardar)
    fireEvent.click(guardar)
  })
  await waitFor(() => expect(screen.getByRole('button', { name: 'common:saving' })).toBeDisabled())
  expect(put).toHaveBeenCalledTimes(1)
})

it('#21: dos clics seguidos en «Ejecutar ahora» mandan una sola corrida', async () => {
  post.mockImplementation(() => new Promise(() => {}))
  const { ejecutar } = await abrir()
  act(() => {
    fireEvent.click(ejecutar)
    fireEvent.click(ejecutar)
  })
  await waitFor(() => expect(ejecutar).toBeDisabled())
  expect(post).toHaveBeenCalledTimes(1)
})

it('#15: sin permiso de editar el inventario se ve la configuración, sin botones que el SERVIDOR rechaza', async () => {
  can.mockReturnValue(false)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <AutoReorderSettings />
    </QueryClientProvider>,
  )
  expect(await screen.findByRole('textbox')).toBeDisabled()
  expect(screen.getByRole('switch')).toBeDisabled()
  expect(screen.queryByRole('button', { name: 'autoReorder.save' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'autoReorder.runNow' })).toBeNull()
  expect(can).toHaveBeenCalledWith('inventory:update')
})

it.each([
  ['sí quedó', 500, '500'],
  ['no quedó', null, ''],
])('#2: si se pierde la respuesta de «Guardar» y %s, no afirma que falló: relee y se ve lo guardado', async (_caso, guardado, visto) => {
  put.mockRejectedValue(Object.assign(new Error('canceled'), { isAxiosError: true }))
  const { user } = await abrir()
  vi.mocked(getAutoReorderSettings).mockResolvedValue({ ...encendido, config: { ...encendido.config, dailyCapMxn: guardado } })
  await user.type(screen.getByRole('textbox'), '500')
  await user.click(screen.getByRole('button', { name: 'autoReorder.save' }))
  await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: 'autoReorder.saveUnconfirmed', variant: 'destructive' }))
  await waitFor(() => expect(screen.getByRole('textbox')).toHaveValue(visto))
  await waitFor(() => expect(screen.getByRole('button', { name: 'autoReorder.save' })).toBeDisabled())
  expect(screen.getByRole('button', { name: 'autoReorder.runNow' })).toBeEnabled()
})

it('#2: una relectura mientras «Guardar» esperaba no deja el cambio mandado listo para pisar el de otra persona', async () => {
  let vencer!: () => void
  put.mockImplementation(
    () => new Promise((_ok, reject) => (vencer = () => reject(Object.assign(new Error('canceled'), { isAxiosError: true })))),
  )
  const { user, client } = await abrir()
  const urgenciaEs = (minUrgency: 'HIGH' | 'CRITICAL') =>
    vi.mocked(getAutoReorderSettings).mockResolvedValue({ ...encendido, config: { ...encendido.config, minUrgency } as never })
  await user.click(screen.getByRole('button', { name: 'autoReorder.urgency.HIGH' }))
  await user.click(screen.getByRole('button', { name: 'autoReorder.save' }))
  urgenciaEs('HIGH')
  await act(() => client.invalidateQueries({ queryKey: ['autoReorderSettings', 'ven1'] }))
  // Otra persona guarda «Crítica» y sólo entonces vence la espera.
  urgenciaEs('CRITICAL')
  await act(async () => vencer())
  await waitFor(() => expect(screen.getByRole('button', { name: 'autoReorder.urgency.CRITICAL' })).toBeEnabled())
  expect(screen.getByRole('button', { name: 'autoReorder.save' })).toBeDisabled()
})

it('#2: tras perder la respuesta no se puede guardar ni ejecutar hasta leer lo que quedó guardado', async () => {
  put.mockRejectedValue(Object.assign(new Error('canceled'), { isAxiosError: true }))
  const { user } = await abrir()
  let llegar!: () => void
  vi.mocked(getAutoReorderSettings).mockImplementation(
    () => new Promise(ok => (llegar = () => ok({ ...encendido, config: { ...encendido.config, dailyCapMxn: 500 } }))),
  )
  await user.type(screen.getByRole('textbox'), '500')
  await user.click(screen.getByRole('button', { name: 'autoReorder.save' }))
  await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: 'autoReorder.saveUnconfirmed', variant: 'destructive' }))
  // Mientras no llega la lectura no hay nada que pueda actuar con un tope que ya no es el guardado.
  expect(screen.queryByRole('button', { name: 'autoReorder.runNow' })).toBeNull()
  expect(screen.queryByRole('textbox')).toBeNull()
  await act(async () => llegar())
  expect(await screen.findByRole('textbox')).toHaveValue('500')
  expect(screen.getByRole('button', { name: 'autoReorder.runNow' })).toBeEnabled()
})

it('#2: el cambio que sí quedó se olvida: no pisa después el de otra persona', async () => {
  put.mockRejectedValueOnce(Object.assign(new Error('canceled'), { isAxiosError: true }))
  const { user, client } = await abrir()
  const guardadoEs = (dailyCapMxn: number) =>
    vi.mocked(getAutoReorderSettings).mockResolvedValue({ ...encendido, config: { ...encendido.config, dailyCapMxn } })
  const guardar = () => screen.getByRole('button', { name: 'autoReorder.save' })
  guardadoEs(500)
  await user.type(screen.getByRole('textbox'), '500')
  await user.click(guardar())
  await waitFor(() => expect(screen.getByRole('textbox')).toHaveValue('500'))
  await waitFor(() => expect(guardar()).toBeDisabled())
  // Otra persona lo baja y la pantalla vuelve a leer.
  guardadoEs(250)
  await act(() => client.invalidateQueries({ queryKey: ['autoReorderSettings', 'ven1'] }))
  await waitFor(() => expect(screen.getByRole('textbox')).toHaveValue('250'))
  expect(guardar()).toBeDisabled()
  put.mockResolvedValue({ data: { config: { enabled: true, dailyCapMxn: 250, minUrgency: 'HIGH' } } })
  await user.click(screen.getByRole('button', { name: 'autoReorder.urgency.HIGH' }))
  await user.click(guardar())
  await waitFor(() => expect(put).toHaveBeenCalledTimes(2))
  expect(put.mock.calls[1][1]).toEqual({ minUrgency: 'HIGH' })
})

it('#2: lo tecleado y nunca mandado se queda aunque otra persona guarde lo mismo: «Guardar» manda lo que se ve', async () => {
  put.mockResolvedValue({ data: { config: { enabled: true, dailyCapMxn: 500, minUrgency: 'HIGH' } } })
  const { user, client } = await abrir()
  await user.type(screen.getByRole('textbox'), '500')
  await user.click(screen.getByRole('button', { name: 'autoReorder.urgency.HIGH' }))
  // Otra persona guarda ese mismo tope y la pantalla vuelve a leer. Si después lo sube, esta pestaña sigue enseñando $500.
  vi.mocked(getAutoReorderSettings).mockResolvedValue({ ...encendido, config: { ...encendido.config, dailyCapMxn: 500 } })
  await act(() => client.invalidateQueries({ queryKey: ['autoReorderSettings', 'ven1'] }))
  await user.click(screen.getByRole('button', { name: 'autoReorder.save' }))
  await waitFor(() => expect(put).toHaveBeenCalled())
  expect(put.mock.calls[0][1]).toEqual({ dailyCapMxn: 500, minUrgency: 'HIGH' })
})

it('#4: un tope descomunal no se guarda como «Sin tope»', async () => {
  await abrir()
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '9'.repeat(400) } })
  expect(screen.getByRole('button', { name: 'autoReorder.save' })).toBeDisabled()
})

it('#4: un tope de $0 no se puede guardar y se dice por qué', async () => {
  const { user } = await abrir()
  await user.type(screen.getByRole('textbox'), '0')
  expect(screen.getByText('autoReorder.dailyCapPositive')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'autoReorder.save' })).toBeDisabled()
})
