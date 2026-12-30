import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, expect, it, vi } from 'vitest'

import { BadReviewSettingsDialog } from '../BadReviewSettingsCard'

const m = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(), toast: vi.fn(), type: 'RESTAURANT' }))
vi.mock('@/api', () => ({ default: m }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'v1', venue: { type: m.type }, fullBasePath: '/venues/mi-negocio' }),
}))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: m.toast }) }))
vi.mock('@/hooks/use-role-config', () => ({ useRoleConfig: () => ({ getDisplayName: (r: string) => r }) }))
vi.mock('@/components/billing/FeatureGate', () => ({
  FeatureGate: ({ feature, children }: { feature: string; children: ReactNode }) => <div data-testid={feature}>{children}</div>,
}))

const abrir = async (ajustes: object) => {
  m.get.mockResolvedValue({
    data: { notifyBadReviews: true, badReviewThreshold: 3, badReviewAlertRoles: ['OWNER'], reviewExtraQuestions: [], ...ajustes },
  })
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <BadReviewSettingsDialog open onOpenChange={() => undefined} />
      </QueryClientProvider>
    </MemoryRouter>,
  )
  return (await screen.findByLabelText('settings.question.label')) as HTMLInputElement
}
const guardar = () => fireEvent.click(screen.getByText('common.save'))

beforeEach(() => {
  vi.clearAllMocks()
  m.put.mockResolvedValue({ data: {} })
})

it('la pregunta va dentro del candado Pro y se guarda', async () => {
  const campo = await abrir({ reviewQuestion: '¿Qué tal?' })
  expect(screen.getByTestId('GOOGLE_REVIEW_REDIRECT')).toContainElement(campo)
  expect(campo.value).toBe('¿Qué tal?')
  expect(campo.maxLength).toBe(60)
  fireEvent.change(campo, { target: { value: '¿Qué tal tu corte?' } })
  guardar()
  await waitFor(() => expect(m.put).toHaveBeenCalled())
  expect(m.put.mock.calls[0][1]).toMatchObject({ reviewQuestion: '¿Qué tal tu corte?' })
})

// Un negocio que bajó a Gratis conserva su texto; mandarlo otra vez lo rechazaría el SERVIDOR y no podría cambiar sus alertas.
it('cambiar sólo las alertas no manda la pregunta', async () => {
  await abrir({ reviewQuestion: '¿Qué tal?' })
  fireEvent.click(screen.getByRole('switch'))
  guardar()
  await waitFor(() => expect(m.put).toHaveBeenCalled())
  expect(m.put.mock.calls[0][1]).not.toHaveProperty('reviewQuestion')
})

it('avisa si falta la liga de Google, y sólo entonces', async () => {
  await abrir({ googleReviewLink: null })
  expect(screen.getByRole('link', { name: 'settings.question.addGoogle' })).toHaveAttribute(
    'href',
    '/venues/mi-negocio/settings/integrations/google',
  )
})

it('con la liga puesta no avisa', async () => {
  await abrir({ googleReviewLink: 'ChIJ12345abc' })
  expect(screen.queryByRole('link', { name: 'settings.question.addGoogle' })).not.toBeInTheDocument()
})

const otra = (n: number) => screen.getByLabelText(`settings.question.extraLabel ${n}`) as HTMLInputElement

it('agrega hasta 2: una sugerida para su giro con un toque, y otra escrita; sólo viajan si cambiaron', async () => {
  m.type = 'SALON'
  await abrir({ reviewQuestion: '¿Qué tal?' })
  fireEvent.click(screen.getByRole('button', { name: 'settings.question.suggestions.result' }))
  expect(otra(1).value).toBe('settings.question.suggestions.result')
  expect(screen.queryByRole('button', { name: 'settings.question.suggestions.result' })).not.toBeInTheDocument()
  fireEvent.click(screen.getByText('settings.question.addExtra'))
  expect(screen.queryByText('settings.question.addExtra')).not.toBeInTheDocument()
  fireEvent.change(otra(2), { target: { value: '¿El precio?' } })
  expect(otra(2).maxLength).toBe(60)
  guardar()
  await waitFor(() => expect(m.put).toHaveBeenCalled())
  expect(m.put.mock.calls[0][1].reviewExtraQuestions).toEqual(['settings.question.suggestions.result', '¿El precio?'])
  expect(m.put.mock.calls[0][1]).not.toHaveProperty('reviewQuestion')
})

it('enseña cómo se ve, avisa que más preguntas llenan la pantalla, y se pueden quitar', async () => {
  await abrir({ reviewExtraQuestions: ['¿La comida?', '¿El servicio?'] })
  const vista = screen.getByTestId('vista-previa')
  expect(vista).toHaveTextContent('¿La comida?')
  expect(screen.getByText('settings.question.moreIsLess')).toBeInTheDocument()
  fireEvent.click(screen.getAllByRole('button', { name: 'settings.question.removeExtra' })[0])
  expect(vista).not.toHaveTextContent('¿La comida?')
  fireEvent.click(screen.getAllByRole('button', { name: 'settings.question.removeExtra' })[0])
  expect(screen.queryByText('settings.question.moreIsLess')).not.toBeInTheDocument()
  guardar()
  await waitFor(() => expect(m.put).toHaveBeenCalled())
  expect(m.put.mock.calls[0][1].reviewExtraQuestions).toEqual([])
})

it.each([
  ['RESTAURANT', true],
  ['SALON', false],
])('%s: habla de mesas sólo si es de comida', async (type, mesas) => {
  m.type = type
  await abrir({})
  expect(!!screen.queryByText(/settings.question.where.tables/)).toBe(mesas)
})

it('no guarda dos veces la misma pregunta', async () => {
  const campo = await abrir({ reviewQuestion: '¿Qué tal?', reviewExtraQuestions: ['¿La atención?', '¿El precio?'] })
  fireEvent.change(campo, { target: { value: '¿La Atención? ' } })
  expect(screen.getByTestId('vista-previa').textContent?.match(/atención/gi)).toHaveLength(1)
  guardar()
  await waitFor(() => expect(m.put).toHaveBeenCalled())
  expect(m.put.mock.calls[0][1].reviewExtraQuestions).toEqual(['¿El precio?'])
})

it('la de fábrica cuenta como principal, y dos iguales salen una vez', async () => {
  await abrir({ reviewExtraQuestions: ['Settings.question.placeholder', '¿El precio?'] })
  expect(screen.getByTestId('vista-previa').textContent?.match(/placeholder/gi)).toHaveLength(1)
  fireEvent.change(otra(1), { target: { value: '¿el  precio? ' } })
  expect(screen.getByTestId('vista-previa').textContent?.match(/precio/gi)).toHaveLength(1)
  fireEvent.change(otra(1), { target: { value: 'settings.question.placeholder' } })
  guardar()
  await waitFor(() => expect(m.put).toHaveBeenCalled())
  expect(m.put.mock.calls[0][1].reviewExtraQuestions).toEqual(['¿El precio?'])
})

it('si el SERVIDOR contesta sin las preguntas, no dice que las guardó', async () => {
  await abrir({ reviewExtraQuestions: ['¿El precio?'] })
  fireEvent.change(otra(1), { target: { value: '¿La comida?' } })
  guardar()
  await waitFor(() => expect(m.toast).toHaveBeenCalled())
  expect(m.toast.mock.calls[0][0].title).toBe('settings.badReviews.toasts.updateError')
})

// Un SERVIDOR anterior descarta el campo y contesta 200: el panel diría «guardado» sin guardarlas.
it('si el SERVIDOR todavía no las conoce, no las ofrece', async () => {
  await abrir({ reviewExtraQuestions: undefined })
  expect(screen.queryByText('settings.question.addExtra')).not.toBeInTheDocument()
})

it('sigue guardando hasta releer lo guardado: la lectura repone los campos (hz:3558a552:D2)', async () => {
  const campo = await abrir({ reviewQuestion: '¿Qué tal?' })
  fireEvent.change(campo, { target: { value: 'A' } })
  let soltar: (v: unknown) => void = () => undefined
  m.get.mockReturnValue(new Promise(r => (soltar = r)))
  guardar()
  await waitFor(() => expect(m.toast).toHaveBeenCalled())
  expect(campo.closest('[inert]')).not.toBeNull()
  soltar({
    data: { notifyBadReviews: true, badReviewThreshold: 3, badReviewAlertRoles: ['OWNER'], reviewExtraQuestions: [], reviewQuestion: 'A' },
  })
  await waitFor(() => expect(campo.closest('[inert]')).toBeNull())
  expect(campo.value).toBe('A')
})

it.each(['enviar', 'releer'])(
  'si se salió de la sección a medio %s y se vuelve, sigue quieta hasta tener la lectura (hz:3558a552:D2)',
  async medio => {
    const cliente = new QueryClient()
    const lectura = (reviewQuestion: string) => ({
      data: { notifyBadReviews: true, badReviewThreshold: 3, badReviewAlertRoles: ['OWNER'], reviewExtraQuestions: [], reviewQuestion },
    })
    m.get.mockResolvedValue(lectura('¿Qué tal?'))
    const seccion = () =>
      render(
        <MemoryRouter>
          <QueryClientProvider client={cliente}>
            <BadReviewSettingsDialog open onOpenChange={() => undefined} />
          </QueryClientProvider>
        </MemoryRouter>,
      )
    const { unmount } = seccion()
    fireEvent.change(await screen.findByLabelText('settings.question.label'), { target: { value: 'A' } })
    let entregar: (v: unknown) => void = () => undefined
    let soltar: (v: unknown) => void = () => undefined
    if (medio === 'enviar') m.put.mockReturnValue(new Promise(r => (entregar = r)))
    else m.get.mockReturnValue(new Promise(r => (soltar = r)))
    guardar()
    await waitFor(() => (medio === 'enviar' ? expect(m.put) : expect(m.toast)).toHaveBeenCalled())
    unmount()
    seccion()
    const campo = (await screen.findByLabelText('settings.question.label')) as HTMLInputElement
    await waitFor(() => expect(campo.closest('[inert]')).not.toBeNull())
    await new Promise(r => setTimeout(r, 50))
    expect(campo.closest('[inert]')).not.toBeNull()
    m.get.mockResolvedValue(lectura('A'))
    entregar({ data: {} })
    soltar(lectura('A'))
    await waitFor(() => expect(campo.closest('[inert]')).toBeNull())
    expect(campo.value).toBe('A')
  },
)

it('una lectura que falló y se reintenta no deja quieta la ventana: nadie guardó nada (hz:3558a552:D2)', async () => {
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  cliente.setQueryData(['venue-settings', 'v1'], { notifyBadReviews: true, badReviewThreshold: 3, badReviewAlertRoles: ['OWNER'] })
  m.get.mockRejectedValueOnce(new Error('sin red')).mockReturnValue(new Promise(() => undefined))
  render(
    <MemoryRouter>
      <QueryClientProvider client={cliente}>
        <BadReviewSettingsDialog open onOpenChange={() => undefined} />
      </QueryClientProvider>
    </MemoryRouter>,
  )
  const campo = await screen.findByLabelText('settings.question.label')
  await waitFor(() => expect(cliente.getQueryState(['venue-settings', 'v1'])?.status).toBe('error'))
  void cliente.refetchQueries({ queryKey: ['venue-settings', 'v1'] })
  await waitFor(() => expect(m.get).toHaveBeenCalledTimes(2))
  await new Promise(r => setTimeout(r, 50))
  expect(campo.closest('[inert]')).toBeNull()
})
