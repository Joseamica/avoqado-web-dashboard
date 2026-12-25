/**
 * hz:0e9fdf20:D10 — la lista de espera sólo ofrece lo que el SERVIDOR deja: agregar pide reservations:create y quitar,
 * reservations:cancel. Antes los dos salían siempre y al usarlos daba error.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const access = vi.hoisted(() => ({ allowed: [] as string[] }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: (p: string) => access.allowed.includes(p) }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'es' } }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/components/billing/FeatureGate', () => ({ FeatureGate: ({ children }: { children: ReactNode }) => <>{children}</> }))
vi.mock('@/utils/datetime', () => ({
  useVenueDateTime: () => ({ formatTime: () => '10:00', formatDate: () => '15 ene', venueTimezone: 'America/Mexico_City' }),
}))
vi.mock('@/services/reservation.service', () => ({
  default: {
    getWaitlist: async () => [
      {
        id: 'w1',
        position: 1,
        guestName: 'Ana',
        partySize: 1,
        status: 'WAITING',
        desiredStartAt: '2030-01-15T16:00:00Z',
        createdAt: '2030-01-14T16:00:00Z',
      },
    ],
  },
}))

import Waitlist from '../Waitlist'

const pintar = async () => {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Waitlist />
    </QueryClientProvider>,
  )
  await screen.findByText('Ana')
  return {
    agregar: screen.queryByRole('button', { name: 'waitlist.actions.add' }) !== null,
    quitar: screen.queryByRole('button', { name: 'waitlist.actions.remove' }) !== null,
  }
}

describe('la lista de espera respeta el permiso (hz:0e9fdf20:D10)', () => {
  beforeEach(() => {
    access.allowed = ['reservations:read']
  })

  it.each([
    ['sólo mira', [], { agregar: false, quitar: false }],
    ['agrega, sin cancelar', ['reservations:create', 'reservations:update'], { agregar: true, quitar: false }],
    ['cancela, sin crear', ['reservations:cancel'], { agregar: false, quitar: true }],
  ])('quien %s', async (_quien, permisos, sale) => {
    access.allowed.push(...permisos)
    expect(await pintar()).toEqual(sale)
  })
})
