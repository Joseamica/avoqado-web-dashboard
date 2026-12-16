/**
 * «Por categoría» salía vacío: el panel se monta con la página, antes de que lleguen los productos,
 * y se quedaba con la lista de ese momento (hz:eb913fed:D1).
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { PolicyDrawer } from '@/pages/Inventory/components/profitability/PolicyDrawer'
import type { DerivedRow } from '@/pages/Inventory/types/profitability'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))

const fila = (category: string) => ({ category, marginPct: 0.2 }) as DerivedRow
const panel = (rows: DerivedRow[]) => <PolicyDrawer open onOpenChange={() => {}} rows={rows} />

afterEach(cleanup)

describe('PolicyDrawer · Por categoría', () => {
  it('enseña las categorías que llegan después de montar y conserva lo tecleado al recargar', () => {
    const { rerender } = render(panel([]))
    rerender(panel([fila('Bebidas')]))
    expect(screen.getByText('Bebidas')).toBeTruthy()

    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '70' } })
    rerender(panel([fila('Bebidas'), fila('Postres')]))
    expect(screen.getByText('Postres')).toBeTruthy()
    expect(screen.getAllByRole('spinbutton').map(i => (i as HTMLInputElement).value)).toContain('70')
  })
})
