import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, expect, it, vi } from 'vitest'
import { ServiceCoursesContent } from '../ServiceCourses'
import {
  canManageOrganizationCourses,
  courseValidation,
  getServiceCourses,
  saveKitchenRelease,
  saveServiceCourses,
  type ServiceCoursesRead,
} from '@/services/serviceCourses.service'
import type { User } from '@/types'

// Planes libres (Codex D1 código r1 #1 y r2 #1): el texto nombra el plan que trae la función; aquí, el de hoy.
// Codex D1 código r3 #3: la pantalla de la organización lee la oferta pública («Público» aquí); la de la sucursal, su plan («Pro»).
vi.mock('@/hooks/usePlanQueTrae', () => ({
  usePlanQueTrae: (o?: { deOtraSucursal?: boolean }) => () =>
    o?.deOtraSucursal ? { plan: 'Público', planes: 'Público' } : { plan: 'Pro', planes: 'Pro y Premium' },
}))
vi.mock('@/services/serviceCourses.service', async original => ({
  ...(await original<typeof import('@/services/serviceCourses.service')>()),
  getServiceCourses: vi.fn(),
  saveServiceCourses: vi.fn(),
  saveKitchenRelease: vi.fn(),
}))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, options?: { index?: number }) => (options?.index ? `${key} ${options.index}` : key) }),
}))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/components/billing/FeatureGate', () => ({ FeatureGate: () => <p>Pro required</p> }))
const catalog: ServiceCoursesRead = {
  schemaVersion: 1,
  venueId: 'v1',
  venueName: 'Roma',
  organizationId: 'o1',
  organizationName: 'La Mesa',
  source: 'ORGANIZATION',
  revision: 'o:2:v:0',
  hasOwnConfiguration: false,
  enabled: true,
  courses: [
    { id: 'immediate', label: 'Inmediato', kind: 'IMMEDIATE' },
    { id: 'mains', label: 'Principales', kind: 'STANDARD' },
  ],
  limits: { maxCourses: 32, maxLabelLength: 60 },
}
const get = vi.mocked(getServiceCourses)
const save = vi.mocked(saveServiceCourses)
function renderPage(canManage = true, data = catalog) {
  get.mockResolvedValue(data)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <ServiceCoursesContent
          scope={{ kind: 'venue', id: data.venueId! }}
          canManage={canManage}
          organizationHref="/organizations/o1/settings/service-courses"
        />
      </QueryClientProvider>
    </MemoryRouter>,
  )
}
beforeEach(() => {
  vi.clearAllMocks()
  save.mockResolvedValue({ ...catalog, source: 'VENUE', hasOwnConfiguration: true, revision: 'v:1' })
})

it('renders route context and inheritance without a second branch selector', async () => {
  renderPage()
  expect(await screen.findByText('La Mesa · Roma')).toBeInTheDocument()
  expect(screen.getByText('source.ORGANIZATION')).toBeInTheDocument()
  expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'goOrganization' })).toHaveAttribute('href', '/organizations/o1/settings/service-courses')
})
it('saves the entire override with the revision read; renamed immediate retains identity', async () => {
  renderPage()
  await userEvent.click(await screen.findByRole('button', { name: 'customize' }))
  const first = screen.getByRole('textbox', { name: 'courseName 1' })
  await userEvent.clear(first)
  await userEvent.type(first, 'Al momento')
  await userEvent.click(screen.getByRole('button', { name: 'save' }))
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith({ kind: 'venue', id: 'v1' }, 'o:2:v:0', [
      { ...catalog.courses[0], label: 'Al momento' },
      catalog.courses[1],
    ]),
  )
})
it('retains the draft after 409 and performs no automatic retry', async () => {
  save.mockRejectedValue({ response: { status: 409 } })
  renderPage()
  await userEvent.click(await screen.findByRole('button', { name: 'customize' }))
  await userEvent.type(screen.getByRole('textbox', { name: 'courseName 2' }), ' nueva')
  await userEvent.click(screen.getByRole('button', { name: 'save' }))
  expect(await screen.findByText('conflict')).toBeInTheDocument()
  expect(screen.getByRole('textbox', { name: 'courseName 2' })).toHaveValue('Principales nueva')
  expect(save).toHaveBeenCalledTimes(1)
  expect(screen.getByRole('button', { name: 'save' })).toBeDisabled()
})
// Codex código r4 #2: «No pudimos guardar los tiempos… inténtalo de nuevo» de algo que quizá sí se guardó.
it('si el panel todavía averigua si se guardó, dice eso y conserva el borrador', async () => {
  save.mockRejectedValueOnce({
    response: { status: 503, data: { code: 'GUARDADO_POR_CONFIRMAR', message: 'No pudimos confirmar si se guardó.' } },
  })
  renderPage()
  await userEvent.click(await screen.findByRole('button', { name: 'customize' }))
  await userEvent.type(screen.getByRole('textbox', { name: 'courseName 2' }), ' nueva')
  await userEvent.click(screen.getByRole('button', { name: 'save' }))
  expect(await screen.findByText('No pudimos confirmar si se guardó.')).toBeInTheDocument()
  expect(screen.queryByText('saveError')).not.toBeInTheDocument()
  expect(screen.getByRole('textbox', { name: 'courseName 2' })).toHaveValue('Principales nueva')
})
it('requires confirmation to restore inheritance and sends null with own revision', async () => {
  renderPage(true, { ...catalog, hasOwnConfiguration: true, source: 'VENUE', revision: 'v:4' })
  await userEvent.click(await screen.findByRole('button', { name: 'restore' }))
  expect(save).not.toHaveBeenCalled()
  await userEvent.click(screen.getByRole('button', { name: 'restoreConfirm' }))
  await waitFor(() => expect(save).toHaveBeenCalledWith({ kind: 'venue', id: 'v1' }, 'v:4', null))
})
it('read-only permission keeps the catalog visible and hides write controls', async () => {
  renderPage(false)
  expect(await screen.findByText('Principales')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'customize' })).not.toBeInTheDocument()
  expect(screen.getByText('readOnly')).toBeInTheDocument()
})
it('Free has a visible Pro explanation and no edit controls', async () => {
  renderPage(true, { ...catalog, enabled: false })
  expect(await screen.findByText('Pro required')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'customize' })).not.toBeInTheDocument()
})
it('normalizes names while rejecting duplicates, empty labels and moving immediate', () => {
  expect(
    courseValidation(
      [
        { ...catalog.courses[0], label: ' Café ' },
        { ...catalog.courses[1], label: 'café' },
      ],
      catalog.limits,
    ),
  ).toBe('validation.duplicate')
  expect(courseValidation([{ ...catalog.courses[0], label: ' ' }], catalog.limits)).toBe('validation.name')
  expect(courseValidation([...catalog.courses].reverse(), catalog.limits)).toBe('validation.immediate')
})
it('🔴 Codex D1 código r3 #3: la pantalla de toda la organización nombra el plan de la oferta pública, no el de la sucursal abierta', async () => {
  get.mockResolvedValue({ ...catalog, venueId: null, venueName: null, enabled: false })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <ServiceCoursesContent scope={{ kind: 'organization', id: 'o1' }} canManage />
      </QueryClientProvider>
    </MemoryRouter>,
  )
  expect(await screen.findByText('Público')).toBeInTheDocument()
  expect(screen.queryByText('Pro')).not.toBeInTheDocument()
})
it('organization ownership is tenant-specific and never granted by venue OWNER alone', () => {
  const user = { role: 'OWNER', organizationMemberships: [{ organizationId: 'o1', role: 'OWNER' }] } as unknown as User
  expect(canManageOrganizationCourses(user, 'o1')).toBe(true)
  expect(canManageOrganizationCourses(user, 'o2')).toBe(false)
  expect(canManageOrganizationCourses({ role: 'OWNER' } as User, 'o1')).toBe(false)
})

// D17 (founder, 20-nov-2026; Flautas): «La cocina puede liberar tiempos desde su pantalla».
it('D17: el interruptor de la cocina se ve apagado de fábrica y al prenderlo guarda la sucursal', async () => {
  const kitchen = vi.mocked(saveKitchenRelease)
  kitchen.mockResolvedValue({ ...catalog, kitchenCanRelease: true })
  renderPage(true, { ...catalog, kitchenCanRelease: false })
  const toggle = await screen.findByRole('switch', { name: 'kitchenReleaseLabel' })
  expect(toggle).toHaveAttribute('aria-checked', 'false')
  expect(screen.getByText('kitchenReleaseBody')).toBeInTheDocument()
  await userEvent.click(toggle)
  await waitFor(() => expect(kitchen).toHaveBeenCalledWith('v1', true))
  await waitFor(() => expect(screen.getByRole('switch', { name: 'kitchenReleaseLabel' })).toHaveAttribute('aria-checked', 'true'))
})

it('D17: sin permiso, sin Pro o con un servidor viejo el interruptor se ve pero no se puede mover', async () => {
  renderPage(false, { ...catalog, kitchenCanRelease: true })
  expect(await screen.findByRole('switch', { name: 'kitchenReleaseLabel' })).toBeDisabled()
})

it('D17: con un servidor que todavía no lo conoce lo dice en vez de esconderlo', async () => {
  renderPage(true, { ...catalog })
  expect(await screen.findByRole('switch', { name: 'kitchenReleaseLabel' })).toBeDisabled()
  expect(screen.getByText('kitchenReleaseNeedsServer')).toBeInTheDocument()
})
