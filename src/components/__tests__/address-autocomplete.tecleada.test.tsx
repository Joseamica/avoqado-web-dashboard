// hz:25800c00:D1: lo que la persona teclea en «Dirección» sale siempre de este campo, elija o no una sugerencia de Google.
import { act, render, screen, waitFor } from '@testing-library/react'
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
          data: value
            ? [
                {
                  place_id: 'p1',
                  description: 'Reforma 12, CDMX',
                  structured_formatting: { main_text: 'Reforma 12', secondary_text: 'CDMX' },
                },
              ]
            : [],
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
function Campo({ conTexto = true, espera = true, disabled }: { conTexto?: boolean; espera?: boolean; disabled?: boolean }) {
  const [direccion, setDireccion] = useState('Centro')
  return (
    <>
      <button onClick={() => setDireccion('Centro')}>cancelar</button>
      <AddressAutocomplete
        value={direccion}
        placeholder="dirección"
        disabled={disabled}
        onBuscando={espera ? buscando : undefined}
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
    </>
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
    await waitFor(() => expect(buscando.mock.lastCall).toEqual([false]))
    expect(buscando).toHaveBeenCalledWith(true)
    vi.unstubAllGlobals()
  })

  describe('con Google tardando en contestar la sugerencia elegida', () => {
    const lugar = (direccion: string) => [{ formatted_address: direccion, address_components: [] }]
    async function elegir() {
      let contestar = (_: unknown) => {}
      h.geocode.mockImplementationOnce(() => new Promise(ok => (contestar = ok)))
      vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('sin red')))
      await userEvent.type(campo(), 'x')
      await userEvent.click(await screen.findByText('Reforma 12'))
      expect(buscando.mock.lastCall).toEqual([true])
      return (direccion: string) => act(async () => contestar(lugar(direccion)))
    }

    it('lo que se teclea después no se borra cuando contesta', async () => {
      render(<Campo />)
      const contesta = await elegir()
      await userEvent.type(campo(), ', local 3')
      expect(buscando.mock.lastCall).toEqual([false])
      await contesta('Reforma 12, 06600 CDMX')
      expect(campo().value).toBe('Reforma 12, CDMX, local 3')
      expect(elegida).not.toHaveBeenCalled()
    })

    it('«Cancelar» no la revive cuando contesta', async () => {
      render(<Campo />)
      const contesta = await elegir()
      await userEvent.click(screen.getByText('cancelar'))
      expect(buscando.mock.lastCall).toEqual([false])
      await contesta('Reforma 12, 06600 CDMX')
      expect(campo().value).toBe('Centro')
    })

    it('la respuesta de la primera sugerencia no pisa ni libera la segunda', async () => {
      render(<Campo />)
      const primera = await elegir()
      const segunda = await elegir()
      await primera('Reforma 12, VIEJA')
      expect(elegida).not.toHaveBeenCalled()
      expect(buscando.mock.lastCall).toEqual([true])
      await segunda('Reforma 12, NUEVA')
      await waitFor(() => expect(campo().value).toBe('Reforma 12, NUEVA'))
      expect(buscando.mock.lastCall).toEqual([false])
    })

    it('si nunca contesta, a los 10 segundos deja de esperar', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {})
      render(<Campo />)
      await userEvent.type(campo(), 'x')
      vi.useFakeTimers({ toFake: ['setTimeout'], shouldAdvanceTime: true })
      await userEvent.click(await screen.findByText('Reforma 12'))
      await act(() => vi.advanceTimersByTimeAsync(10_500))
      vi.useRealTimers()
      expect(buscando.mock.lastCall).toEqual([false])
    })
  })

  it('quien no espera a Google («Activa tus cobros», «Duplicar sucursal») se queda como estaba', async () => {
    const { unmount } = render(<Campo espera={false} />)
    await userEvent.type(campo(), 'x')
    await userEvent.click(await screen.findByText('Reforma 12'))
    expect(tecleada).toHaveBeenLastCalledWith('Centrox') // la sugerencia entra completa, cuando Google contesta
    unmount()
    h.cargado = false
    render(<Campo espera={false} />)
    await userEvent.type(campo(), '5')
    expect(elegida).toHaveBeenCalledWith(expect.objectContaining({ address: 'Centro5', city: '' }))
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
