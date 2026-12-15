// hz:25800c00:D1: lo que la persona teclea en «Dirección» sale siempre de este campo, elija o no una sugerencia de Google.
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AddressAutocomplete, type PlaceDetails } from '../address-autocomplete'

const h = vi.hoisted(() => ({ cargado: true, geocode: vi.fn() }))

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))
vi.mock('@/hooks/use-google-maps', () => ({ useGoogleMaps: () => ({ isLoaded: h.cargado }) }))
vi.mock('use-places-autocomplete', async () => {
  const React = await import('react')
  return {
    default: function usePlacesDePrueba() {
      const [value, setVal] = React.useState('')
      return {
        ready: true,
        value,
        setValue: (v: string) => setVal(v),
        suggestions: {
          status: value ? 'OK' : '',
          data: value ? [{ place_id: 'p1', description: 'Reforma 12, CDMX', structured_formatting: { main_text: 'Reforma 12', secondary_text: 'CDMX' } }] : [],
        },
        clearSuggestions: () => {},
        init: () => {},
      }
    },
    getGeocode: h.geocode,
    getLatLng: () => ({ lat: 19.4, lng: -99.1 }),
  }
})

const elegida = vi.fn<(p: PlaceDetails) => void>()
const tecleada = vi.fn<(t: string) => void>()
const buscando = vi.fn<(b: boolean) => void>()
function Campo({ conTexto = true, disabled }: { conTexto?: boolean; disabled?: boolean }) {
  const [direccion, setDireccion] = useState('Centro')
  return (
    <AddressAutocomplete
      value={direccion}
      placeholder="dirección"
      disabled={disabled}
      onBuscando={buscando}
      onAddressSelect={p => {
        elegida(p)
        setDireccion(p.address)
      }}
      onTextChange={
        conTexto
          ? t => {
              tecleada(t)
              setDireccion(t)
            }
          : undefined
      }
    />
  )
}
const campo = () => screen.getByPlaceholderText('dirección') as HTMLInputElement

beforeEach(() => {
  h.cargado = true
  h.geocode.mockReset().mockReturnValue(new Promise(() => {}))
  elegida.mockReset()
  tecleada.mockReset()
  buscando.mockReset()
})

describe('AddressAutocomplete: lo tecleado (hz:25800c00:D1)', () => {
  it('teclear sin elegir sugerencia saca el texto y no inventa ciudad ni coordenadas', async () => {
    render(<Campo />)
    await userEvent.type(campo(), ', local 3')
    expect(tecleada).toHaveBeenLastCalledWith('Centro, local 3')
    expect(campo().value).toBe('Centro, local 3')
    expect(elegida).not.toHaveBeenCalled()
  })

  it('al elegir una sugerencia, su texto sale enseguida: guardar antes de que Google conteste no manda lo que iba a medias', async () => {
    render(<Campo />)
    await userEvent.clear(campo())
    await userEvent.type(campo(), 'Ref')
    await userEvent.click(await screen.findByText('Reforma 12'))
    expect(tecleada).toHaveBeenLastCalledWith('Reforma 12, CDMX')
    await waitFor(() => expect(campo().value).toBe('Reforma 12, CDMX'))
  })

  it.each([
    ['contesta', () => Promise.resolve([{ formatted_address: 'Reforma 12, 06600 CDMX', address_components: [] }])],
    ['falla', () => Promise.reject(new Error('ZERO_RESULTS'))],
  ])('avisa que está buscando y que terminó, también si Google %s', async (_caso, respuesta) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('sin red')))
    h.geocode.mockImplementation(respuesta)
    render(<Campo />)
    await userEvent.type(campo(), 'x')
    await userEvent.click(await screen.findByText('Reforma 12'))
    await waitFor(() => expect(buscando.mock.calls).toEqual([[true], [false]]))
    vi.unstubAllGlobals()
  })

  it('apagado, la lista de sugerencias se cierra', async () => {
    const { rerender } = render(<Campo />)
    await userEvent.type(campo(), 'x')
    expect(await screen.findByText('Reforma 12')).toBeInTheDocument()
    rerender(<Campo disabled />)
    await waitFor(() => expect(screen.queryByText('Reforma 12')).toBeNull())
  })

  it('si Google Maps no carga, teclear sólo cambia el texto: no vacía la ciudad ni pone coordenadas en 0', async () => {
    h.cargado = false
    render(<Campo />)
    await userEvent.type(campo(), ' 5')
    expect(tecleada).toHaveBeenLastCalledWith('Centro 5')
    expect(elegida).not.toHaveBeenCalled()
  })

  it('sin Google Maps, quien no pide el texto se queda como estaba', async () => {
    h.cargado = false
    render(<Campo conTexto={false} />)
    await userEvent.type(campo(), '5')
    expect(elegida).toHaveBeenCalledWith(expect.objectContaining({ address: 'Centro5', city: '' }))
  })
})
