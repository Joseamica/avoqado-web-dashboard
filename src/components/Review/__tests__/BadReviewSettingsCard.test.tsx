import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, expect, it, vi } from 'vitest'

import { BadReviewSettingsDialog } from '../BadReviewSettingsCard'

const m = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn() }))
vi.mock('@/api', () => ({ default: m }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/mi-negocio' }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/hooks/use-role-config', () => ({ useRoleConfig: () => ({ getDisplayName: (r: string) => r }) }))
vi.mock('@/components/billing/FeatureGate', () => ({
  FeatureGate: ({ feature, children }: { feature: string; children: ReactNode }) => <div data-testid={feature}>{children}</div>,
}))

const abrir = async (ajustes: object) => {
  m.get.mockResolvedValue({ data: { notifyBadReviews: true, badReviewThreshold: 3, badReviewAlertRoles: ['OWNER'], ...ajustes } })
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
