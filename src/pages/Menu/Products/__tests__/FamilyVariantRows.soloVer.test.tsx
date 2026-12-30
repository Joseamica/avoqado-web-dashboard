import { render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))
vi.mock('@/components/inventory/InventoryBadge', () => ({ InventoryBadge: () => null }))

import { FamilyVariantRows } from '../components/FamilyVariantRows'

const familia = { groupId: 'g1', variantes: [{ id: 'v1', name: 'Playera · M', price: 100, active: true, optionValues: [] }] } as any

it('🔴 sin permiso para cambiar el menú, el interruptor de cada variante sale apagado (hz:e8fc64b1:D6)', () => {
  const { rerender } = render(<FamilyVariantRows familia={familia} onVerExistencias={() => {}} onOpen={() => {}} />)
  expect(screen.getByRole('switch')).toBeDisabled()
  rerender(<FamilyVariantRows familia={familia} onToggleActive={() => {}} onVerExistencias={() => {}} onOpen={() => {}} />)
  expect(screen.getByRole('switch')).toBeEnabled()
})
