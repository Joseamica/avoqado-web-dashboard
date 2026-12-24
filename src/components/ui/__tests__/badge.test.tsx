import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Badge } from '@/components/ui/badge'
import { StatusBadge } from '@/components/ui/status-badge'

// hz:2d212ea6:D2 — con el mouse encima, la etiqueta de estado se pintaba del color primario (casi negro) y su texto no se leía.
describe('Badge: el fondo no cambia al pasar el mouse', () => {
  it.each(['success', 'warning', 'error', 'info', 'neutral'] as const)('StatusBadge «%s» conserva su color', variant => {
    render(<StatusBadge variant={variant}>Confirmada</StatusBadge>)
    expect(screen.getByText('Confirmada').className).not.toMatch(/hover:bg-/)
  })

  it('una etiqueta sin variante y con color propio también', () => {
    render(<Badge className="bg-green-100 text-green-800">Activa</Badge>)
    expect(screen.getByText('Activa').className).not.toMatch(/hover:bg-/)
  })
})
