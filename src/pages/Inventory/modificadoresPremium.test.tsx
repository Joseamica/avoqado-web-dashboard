import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'

vi.mock('@/components/billing/FeatureGate', () => ({
  FeatureGate: ({ feature, children }: { feature: string; children: ReactNode }) => (
    <div data-testid={`candado-${feature}`}>{children}</div>
  ),
}))
vi.mock('./components/ModifierInventoryAnalytics', () => ({ ModifierInventoryAnalytics: () => <p>reporte</p> }))

import ModifierAnalytics from './ModifierAnalytics'
import ModifierInventory from './ModifierInventory'

// hz:76b83345:D8: se abría en un negocio Gratis; el resto de Inventario ya pedía este plan.
describe('Inventario › «Modificadores» lleva el candado de plan de Inventario', () => {
  it.each([
    ['modifier-analytics', ModifierAnalytics],
    ['modifiers', ModifierInventory],
  ])('%s', (_ruta, Pagina) => {
    render(<Pagina />)
    expect(screen.getByTestId('candado-INVENTORY_TRACKING')).toHaveTextContent('reporte')
  })
})
