/**
 * «Generar pólizas» (hz:7dc9092c:D14): antes no mandaba mes y el servidor generaba siempre el mes en curso de Ciudad de México; un
 * mes anterior reabierto no se podía volver a generar. Ahora el contador elige el mes, y el de fábrica es el actual en la zona de la
 * SUCURSAL (30-nov 23:00 en Tijuana ya es diciembre en CDMX).
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import Journal from '../Journal'

const m = vi.hoisted(() => ({
  post: vi.fn(),
  t: (k: string, o?: string | { defaultValue?: string }) => (typeof o === 'string' ? o : (o?.defaultValue ?? k)),
  timezone: 'America/Tijuana',
}))

vi.mock('@/api', () => {
  const get = () => Promise.resolve({ data: { needsFiscalSetup: false, rfc: 'XAXX010101000', entries: [] } })
  return { default: { get, post: m.post, put: m.post, patch: m.post, delete: m.post } }
})
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/mi-negocio' }) }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: { id: 'v1', timezone: m.timezone } }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true, role: 'OWNER' }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: () => undefined }) }))
vi.mock('@/hooks/use-tier-feature-access', () => ({ useTierFeatureAccess: () => ({ hasAccess: true }) }))
vi.mock('@/components/billing/FeatureGate', () => ({ FeatureGate: ({ children }: { children: ReactNode }) => <>{children}</> }))
vi.mock('@/components/accounting/PeriodLockCard', () => ({ PeriodLockCard: () => null }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: m.t, i18n: { language: 'es' } }) }))

const pantalla = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      <MemoryRouter>
        <Journal />
      </MemoryRouter>
    </QueryClientProvider>,
  )

const generadoCon = () => {
  const [url, , config] = m.post.mock.lastCall as [string, unknown, { params: Record<string, string> }]
  expect(url).toBe('/api/v1/dashboard/venues/v1/accounting/generate-policies')
  return config.params
}

beforeEach(() => {
  // 2026-12-01 07:00 UTC = 30-nov 23:00 en Tijuana = 1-dic 01:00 en Ciudad de México. Sólo la fecha es falsa.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-01T07:00:00Z') })
  m.timezone = 'America/Tijuana'
  m.post.mockReset().mockResolvedValue({
    data: { needsFiscalSetup: false, missingMappings: [], period: null, candidates: 0, posted: 0, alreadyPosted: 0, skipped: 0 },
  })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

it('🔴 sin tocar nada genera el mes actual de la SUCURSAL (noviembre en Tijuana), y lo manda', async () => {
  pantalla()
  const mes = await screen.findByLabelText('journal.generatePeriod')
  expect(mes).toHaveValue('2026-11')
  fireEvent.click(screen.getByRole('button', { name: 'journal.generate' }))
  await waitFor(() => expect(m.post).toHaveBeenCalledTimes(1))
  expect(generadoCon()).toEqual({ period: '2026-11' })
})

it('🔴 el contador elige un mes anterior (reabierto) y se genera ESE mes', async () => {
  pantalla()
  fireEvent.change(await screen.findByLabelText('journal.generatePeriod'), { target: { value: '2026-10' } })
  fireEvent.click(screen.getByRole('button', { name: 'journal.generate' }))
  await waitFor(() => expect(m.post).toHaveBeenCalledTimes(1))
  expect(generadoCon()).toEqual({ period: '2026-10' })
})

it('sin mes elegido (campo borrado) el botón no genera nada', async () => {
  pantalla()
  fireEvent.change(await screen.findByLabelText('journal.generatePeriod'), { target: { value: '' } })
  expect(screen.getByRole('button', { name: 'journal.generate' })).toBeDisabled()
})

it('zona guardada inválida («GMT-6», altas viejas): cae a Ciudad de México sin tronar', async () => {
  m.timezone = 'GMT-6'
  pantalla()
  expect(await screen.findByLabelText('journal.generatePeriod')).toHaveValue('2026-12')
})
