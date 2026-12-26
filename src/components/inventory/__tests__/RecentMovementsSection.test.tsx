/** hz:a71fa74a:D6: «Movimientos recientes» dice quién lo hizo con su nombre, nunca con su código interno. */
import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import type { InventoryMovement } from '@/services/inventory.service'

vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ staffInfo: { id: 'yo' } }) }))
vi.mock('@/utils/datetime', () => ({ useVenueDateTime: () => ({ venueTimezone: 'America/Mexico_City' }) }))
vi.mock('react-i18next', () => {
  const traduce = { t: (k: string) => k, i18n: { language: 'es' } }
  return { useTranslation: () => traduce }
})

import { RecentMovementsSection } from '../RecentMovementsSection'

const CODIGO = 'cmtwfparr001mc996caq1v2c1'
const mov = (id: string, over: Partial<InventoryMovement>): InventoryMovement => ({
  id, type: 'ADJUSTMENT', quantity: 1, previousStock: 1, newStock: 2, reason: null, reference: null, unitCost: null, supplier: null,
  createdBy: null, createdAt: '2026-12-01T18:00:00.000Z', ...over,
})

it.each([
  ['suyo', { createdBy: 'yo', staffName: 'Rosa Pérez' }, 'you'],
  ['de otra persona', { createdBy: CODIGO, staffName: 'Ana Ruiz' }, 'Ana Ruiz'],
  ['de alguien que ya no está en el negocio', { createdBy: CODIGO, staffName: null }, 'otherPerson'],
  ['de un SERVIDOR de antes, sin el nombre', { createdBy: CODIGO }, 'otherPerson'],
  ['de nadie', { createdBy: null }, 'system'],
])('movimiento %s', (_caso, over, esperado) => {
  render(<RecentMovementsSection movements={[mov('m1', over)]} isLoading={false} hasRecentMovements />)
  fireEvent.click(screen.getByRole('button'))
  expect(screen.getByText(esperado)).toBeInTheDocument()
  expect(screen.queryByText(CODIGO)).toBeNull()
})

it('🔴 enseña el gramo que se movió: 7 → 7.001 no es «+0.00» (hz:5b427945:D4, Codex código r4 #4)', () => {
  render(<RecentMovementsSection movements={[mov('m1', { quantity: 0.001, previousStock: 7, newStock: 7.001 })]} isLoading={false} hasRecentMovements />)
  fireEvent.click(screen.getByRole('button'))
  expect(screen.getByText(/^\+0\.001/)).toBeInTheDocument()
  expect(screen.getByText('7.001')).toBeInTheDocument()
})
