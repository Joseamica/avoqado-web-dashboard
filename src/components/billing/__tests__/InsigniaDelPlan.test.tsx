import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

const trae = vi.hoisted(() => ({ porCodigo: {} as Record<string, { plan: string; planes: string } | null> }))
vi.mock('@/hooks/usePlanQueTrae', () => ({ usePlanQueTrae: () => (code: string) => trae.porCodigo[code] ?? null }))

import { InsigniaDelPlan } from '../InsigniaDelPlan'

describe('InsigniaDelPlan (Codex D1 código r2 #1: las insignias que decían «PRO» fijo)', () => {
  it('dice el plan que de verdad trae la función (con planes libres, p. ej. Básico)', () => {
    trae.porCodigo = { KITCHEN_DISPLAY: { plan: 'Básico', planes: 'Básico, Pro y Premium' } }
    render(<InsigniaDelPlan code="KITCHEN_DISPLAY" />)
    expect(screen.getByText('Básico')).toBeInTheDocument()
  })

  it('si ya ningún plan la trae, no sale (no anuncia un plan que no la tiene)', () => {
    trae.porCodigo = {}
    const { container } = render(<InsigniaDelPlan code="KITCHEN_DISPLAY" />)
    expect(container).toBeEmptyDOMElement()
  })
})
