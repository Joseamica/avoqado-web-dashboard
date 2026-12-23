import { render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ReviewStats } from '../ReviewStats'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

const reviews = [5, 5, 4, 1].map((overallRating, i) => ({
  id: String(i),
  overallRating,
  source: 'AVOQADO',
  createdAt: '2026-01-01T00:00:00Z',
}))

describe('ReviewStats · Distribución (hz:6297cec3:D2)', () => {
  it('cada barra tiene su porcentaje y toda su cadena de contenedores tiene altura definida', () => {
    const { container } = render(<ReviewStats reviews={reviews} />)
    const bars = Array.from(container.querySelectorAll<HTMLElement>('[style*="height"]'))
    expect(bars.map(bar => bar.style.height)).toEqual(['25%', '0%', '0%', '25%', '50%'])

    // jsdom no calcula alturas: un `height: X%` sólo pinta si cada contenedor, hasta el de altura fija, la define.
    for (const bar of bars) {
      const track = bar.parentElement!
      const column = track.parentElement!
      expect(column.parentElement!.className).toMatch(/(^| )h-\d+( |$)/)
      expect(column).toHaveClass('h-full', 'flex-col')
      expect(track).toHaveClass('flex-1', 'min-h-0')
    }
  })
})
