// hz:daf375be:D1: el dueño pega estos códigos en su sitio; si la página no dice `charset=utf-8`, deben verse y abrir igual.
import { render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'

import { StorefrontShareCard } from '@/pages/OnlineOrdering/components/StorefrontShareCard'
import OnlineBookingPage from '../OnlineBookingPage'

vi.mock('react-i18next', async o => ({ ...(await o<object>()), useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'es' } }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venue: { id: 'v1', name: 'Café Ñandú' }, venueSlug: 'café-ñandú', fullBasePath: '/venues/x' }) }))
vi.mock('@tanstack/react-query', async o => ({ ...(await o<object>()), useQuery: () => ({ data: [] }) }))
vi.mock('react-router-dom', async o => ({ ...(await o<object>()), Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a> }))
vi.mock('@/components/PageTitleWithInfo', () => ({ PageTitleWithInfo: () => null }))
vi.mock('../components/EditBrandIdentityModal', () => ({ EditBrandIdentityModal: () => null }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true, isLoading: false }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('qrcode.react', () => ({ QRCodeCanvas: () => null }))

/** Lo que entiende el navegador en un sitio guardado en utf-8 que no lo dice: lee cada acento como dos letras. */
const enUnSitioSinCharset = (codigo: string) => {
  const mal = new TextDecoder('windows-1252').decode(new TextEncoder().encode(codigo))
  return new DOMParser().parseFromString(mal, 'text/html').body
}
const codigos = () => [...document.querySelectorAll('pre')].map(p => p.textContent ?? '')

it('reservas: el botón, el recuadro y el código HTML se leen bien, y el recuadro lleva el nombre codificado', () => {
  render(<OnlineBookingPage />)
  const con = (parte: string) => enUnSitioSinCharset(codigos().find(c => c.includes(parte))!)

  const boton = con('Reserva tu visita')
  expect(boton.querySelector('h3')!.textContent).toBe('Agenda en línea en menos de 1 minuto')
  expect(boton.querySelector('a')!.textContent!.trim()).toBe('Reservar ahora →')
  expect(new URL(boton.querySelector('a')!.getAttribute('href')!).pathname).toBe('/caf%C3%A9-%C3%B1and%C3%BA')
  expect(con('<!-- Avoqado Booking Widget -->').querySelector('avoqado-booking')!.getAttribute('venue')).toBe('café-ñandú')
  // En la parte `?venue=` el navegador codifica con el charset del sitio: ahí no basta con que se lea bien.
  expect(con('<iframe').querySelector('iframe')!.getAttribute('src')).toContain('?venue=caf%C3%A9-%C3%B1and%C3%BA&locale=es')
})

it('tienda: el código para pegar se lee bien; la liga para compartir sigue legible', () => {
  render(<StorefrontShareCard slug="café-ñandú" />)
  expect(enUnSitioSinCharset(screen.getByTestId('widget-snippet').textContent!).querySelector('avoqado-order')!.getAttribute('venue')).toBe('café-ñandú')
  expect(screen.getByDisplayValue(/pedidos/)).toHaveValue('https://pedidos.avoqado.io/café-ñandú')
})
