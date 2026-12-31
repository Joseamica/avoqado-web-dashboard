import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { SettlementWeekStrip } from './SettlementWeekStrip'
import { currentWeekStart, weekDays } from './weekMath'

vi.mock('react-i18next', async importOriginal => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'es' } }),
}))
vi.mock('@/services/availableBalance.service', () => ({ getSettlementWeek: () => new Promise(() => {}) }))

const dia = (k: string) => {
  const [y, m, d] = k.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString('es', { day: 'numeric', month: 'short' })
}

// hz:a84b003c:D1: se carga cada vez que se abre, y mientras tanto decía «28 dic – 28 dic».
it('mientras carga, el encabezado dice de lunes a domingo', () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SettlementWeekStrip venueId="v1" venueTimezone="America/Mexico_City" />
    </QueryClientProvider>,
  )
  const semana = weekDays(currentWeekStart('America/Mexico_City'))
  expect(screen.getByText(`${dia(semana[0])} – ${dia(semana[6])}`)).toBeTruthy()
})
