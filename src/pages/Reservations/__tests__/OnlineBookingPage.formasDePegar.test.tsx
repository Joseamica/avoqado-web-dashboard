// hz:dfe25992:D25: el panel sólo da formas de pegar la reserva que existen. «Modo» (Botón, Popup) no hacía nada en widget.js, y ni el
// plugin de WordPress ni el paquete npm están publicados.
import { render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venue: { id: 'v1', name: 'Estudio', type: 'SPA' }, venueSlug: 'estudio', fullBasePath: '/venues/estudio' }),
}))
vi.mock('@/services/menu.service', () => ({ getProducts: vi.fn().mockResolvedValue([]) }))
vi.mock('../components/EditBrandIdentityModal', () => ({ EditBrandIdentityModal: () => null }))
import es from '@/locales/es/reservations.json'
import en from '@/locales/en/reservations.json'
import OnlineBookingPage from '../OnlineBookingPage'

describe('formas de pegar la reserva', () => {
  it('da el código HTML, el iframe y el botón, y nada que no exista', () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <OnlineBookingPage />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    const codigos = [...document.querySelectorAll('pre')].map(p => p.textContent ?? '')
    expect(codigos).toHaveLength(3)
    expect(codigos[0]).toMatch(/<avoqado-booking\n {2}venue="estudio"\n {2}locale="es"\n {2}theme="auto"\n><\/avoqado-booking>$/)
    expect(codigos[1]).toContain('<iframe')
    expect(codigos[2]).toContain('href="https://book.avoqado.io/estudio"')
    expect(screen.getAllByRole('combobox')).toHaveLength(2) // idioma y tema
  })

  it.each([['es', es], ['en', en]])('los textos (%s) ya no prometen modos, plugin ni npm', (_, textos) => {
    const claves = Object.keys(textos.onlineBooking)
    expect(claves.filter(c => /^(modes|wordpress|npm)/.test(c))).toEqual([])
    expect(textos.onlineBooking.fields).not.toHaveProperty('mode')
  })
})
