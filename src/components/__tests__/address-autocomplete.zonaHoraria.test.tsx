// hz:65d26dd8:D1: la zona horaria la da el SERVIDOR. La llave del panel va limitada a nuestros sitios y Google se la niega a esa consulta.
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { AddressAutocomplete } from '../address-autocomplete'

const h = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('@/api', () => ({ default: { get: h.get } }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/hooks/use-google-maps', () => ({ useGoogleMaps: () => ({ isLoaded: true }) }))
vi.mock('use-places-autocomplete', () => ({
  default: () => ({
    ready: true,
    value: 'Rev',
    setValue: () => {},
    suggestions: {
      status: 'OK',
      data: [
        {
          place_id: 'p1',
          description: 'Revolución 1, Tijuana',
          structured_formatting: { main_text: 'Revolución 1', secondary_text: 'Tijuana' },
        },
      ],
    },
    clearSuggestions: () => {},
    init: () => {},
  }),
  getGeocode: async () => [{ formatted_address: 'Revolución 1, Tijuana', address_components: [] }],
  getLatLng: () => ({ lat: 32.51, lng: -117.03 }),
}))

const directoAGoogle = vi.fn()
beforeEach(() => {
  h.get.mockReset()
  directoAGoogle.mockReset()
  vi.stubGlobal('fetch', directoAGoogle)
})
afterEach(() => vi.unstubAllGlobals())

async function elegir() {
  const elegida = vi.fn()
  render(<AddressAutocomplete value="" placeholder="dirección" onAddressSelect={elegida} />)
  await userEvent.type(screen.getByPlaceholderText('dirección'), 'R')
  await userEvent.click(await screen.findByText('Revolución 1'))
  await waitFor(() => expect(elegida).toHaveBeenCalled())
  return elegida.mock.lastCall![0]
}

it('la pide al servidor, con las coordenadas, y nunca directo a Google', async () => {
  h.get.mockResolvedValue({ data: { timezone: 'America/Tijuana' } })
  expect((await elegir()).timezone).toBe('America/Tijuana')
  expect(h.get).toHaveBeenCalledWith(
    '/api/v1/dashboard/timezone',
    expect.objectContaining({ params: { latitude: 32.51, longitude: -117.03 }, deFondo: true }),
  )
  expect(directoAGoogle).not.toHaveBeenCalled()
})

it.each([
  ['el servidor no la sabe', () => h.get.mockResolvedValue({ data: { timezone: null } })],
  ['el servidor falla o todavía no trae la ruta', () => h.get.mockRejectedValue(new Error('404'))],
])('si %s, la dirección entra igual y sin zona', async (_caso, preparar) => {
  preparar()
  const lugar = await elegir()
  expect(lugar.address).toBe('Revolución 1, Tijuana')
  expect(lugar.timezone).toBeUndefined()
})
