import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'

import type { Order } from '@/types'

vi.mock('react-i18next', async original => ({
  ...(await original<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'es' } }),
}))
import { ActivitySection } from '../ActivitySection'

const producto = (productName: string, minuto: string) => ({ productName, quantity: 1, createdAt: `2026-12-01T18:${minuto}:00.000Z` })
const venta = (...items: unknown[]) => ({ createdAt: '2026-12-01T18:00:00.000Z', items }) as unknown as Order

it('🔴 la ficha se relee sola: anular lo que se tenía desplegado no despliega el movimiento siguiente (hz:06682717:D1, Codex r2 · 2)', () => {
  const cafe = producto('Café', '01')
  const leche = producto('Leche', '02')
  const { rerender } = render(<ActivitySection order={venta(cafe, leche)} venueTimezone="America/Mexico_City" />)
  fireEvent.click(screen.getAllByRole('button')[0])
  expect(screen.getByText('• Café × 1')).toBeInTheDocument()

  rerender(<ActivitySection order={venta(cafe, leche, producto('Pan', '03'))} venueTimezone="America/Mexico_City" />)
  expect(screen.getByText('• Café × 1')).toBeInTheDocument()

  rerender(<ActivitySection order={venta(leche)} venueTimezone="America/Mexico_City" />)
  expect(screen.queryByText('• Leche × 1')).toBeNull()
})

it('🔴 anular uno de los productos de un mismo minuto no cierra lo que se tenía desplegado (Codex r3 · 3)', () => {
  const cafe = { ...producto('Café', '01'), createdAt: '2026-12-01T18:01:05.000Z' }
  const leche = { ...producto('Leche', '01'), createdAt: '2026-12-01T18:01:40.000Z' }
  const { rerender } = render(<ActivitySection order={venta(cafe, leche)} venueTimezone="America/Mexico_City" />)
  fireEvent.click(screen.getAllByRole('button')[0])
  rerender(<ActivitySection order={venta(leche)} venueTimezone="America/Mexico_City" />)
  expect(screen.getByText('• Leche × 1')).toBeInTheDocument()
})
