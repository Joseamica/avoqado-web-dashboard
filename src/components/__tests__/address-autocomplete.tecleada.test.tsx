// hz:25800c00:D1: lo que la persona teclea en «Dirección» sale siempre de este campo, y una sugerencia entra completa (con su ciudad y su
// CP) o no entra.
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AddressAutocomplete, type PlaceDetails } from '../address-autocomplete'

const h = vi.hoisted(() => ({ cargado: true, geocode: vi.fn(), toast: vi.fn() }))

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: h.toast }) }))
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
const tecleada = vi.fn<(t: string, esOtra?: boolean) => void>()
const buscando = vi.fn<(b: boolean) => void>()
/** `espera`: como «Información Básica». Sin ella, como «Activa tus cobros». */
function Campo({ conTexto = true, espera = true, disabled }: { conTexto?: boolean; espera?: boolean; disabled?: boolean }) {
  const [direccion, setDireccion] = useState('Centro')
  const alTeclear = (t: string, esOtra?: boolean) => {
    tecleada(t, esOtra)
    setDireccion(t)
  }
  return (
    <>
      <button onClick={() => setDireccion('Centro')}>cancelar</button>
      <output>{direccion}</output>
      <AddressAutocomplete
        value={direccion}
        placeholder="dirección"
        disabled={disabled}
        onBuscando={espera ? buscando : undefined}
        onAddressSelect={p => {
          elegida(p)
          setDireccion(p.address)
        }}
        onTextChange={conTexto ? alTeclear : undefined}
      />
    </>
  )
}
const campo = () => screen.getByPlaceholderText('dirección') as HTMLInputElement
/** Lo que guardaría la pantalla. */
const seGuardaria = () => screen.getByRole('status').textContent
const estaBuscando = () => buscando.mock.lastCall?.[0] ?? false

const componente = (tipo: string, nombre: string) => ({ types: [tipo], long_name: nombre, short_name: nombre })
const lugar = (direccion: string) => [
  { formatted_address: direccion, address_components: [componente('locality', 'Guadalajara'), componente('postal_code', '44100')] },
]
/** Teclea, elige la sugerencia y devuelve con qué contestar (o fallar) por Google. */
async function elegir() {
  let contestar = (_: unknown) => {}
  let fallar = (_: unknown) => {}
  h.geocode.mockImplementationOnce(() => new Promise((ok, no) => ([contestar, fallar] = [ok, no])))
  await userEvent.type(campo(), 'x')
  await userEvent.click(await screen.findByText('Reforma 12'))
  return {
    contesta: (direccion: string) => act(async () => contestar(lugar(direccion))),
    falla: () => act(async () => fallar(new Error('ZERO_RESULTS'))),
  }
}

beforeEach(() => {
  h.cargado = true
  h.geocode.mockReset()
  for (const f of [elegida, tecleada, buscando, h.toast]) f.mockReset()
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('sin red'))) // la zona horaria es opcional
  vi.stubEnv('VITE_GOOGLE_MAPS_API_KEY', 'de-prueba')
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('AddressAutocomplete con «Información Básica» (hz:25800c00:D1)', () => {
  it('teclear sin elegir sugerencia saca el texto y no inventa ciudad ni coordenadas', async () => {
    render(<Campo />)
    await userEvent.type(campo(), ', local 3')
    expect(seGuardaria()).toBe('Centro, local 3')
    expect(campo().value).toBe('Centro, local 3')
    expect(elegida).not.toHaveBeenCalled()
  })

  it('una sugerencia entra junta: hasta que Google contesta se espera, y llega con su ciudad y su CP', async () => {
    render(<Campo />)
    const google = await elegir()
    expect(estaBuscando()).toBe(true)
    expect(campo().value).toBe('Reforma 12, CDMX')
    expect(seGuardaria()).toBe('Centrox')
    await google.contesta('Reforma 12, 44100 Guadalajara')
    await waitFor(() => expect(estaBuscando()).toBe(false))
    expect(elegida).toHaveBeenCalledWith(
      expect.objectContaining({ address: 'Reforma 12, 44100 Guadalajara', city: 'Guadalajara', zipCode: '44100' }),
    )
    expect(campo().value).toBe('Reforma 12, 44100 Guadalajara')
  })

  it('si Google falla, el campo vuelve a lo que se va a guardar y lo dice: nunca la calle nueva con el CP de antes', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    render(<Campo />)
    const google = await elegir()
    await google.falla()
    expect(estaBuscando()).toBe(false)
    expect([campo().value, seGuardaria()]).toEqual(['Centrox', 'Centrox'])
    expect(campo()).not.toHaveAttribute('readonly')
    expect(h.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'addDialog.fields.addressLookupFailed' }))
    expect(elegida).not.toHaveBeenCalled()
  })

  it('mientras Google contesta el campo espera: nada de lo tecleado queda con la ciudad y el CP de antes; después se puede agregar', async () => {
    render(<Campo />)
    const google = await elegir()
    expect(campo()).toHaveAttribute('readonly')
    await userEvent.type(campo(), ', local 3')
    expect([campo().value, seGuardaria()]).toEqual(['Reforma 12, CDMX', 'Centrox'])
    await google.contesta('Reforma 12, 44100 Guadalajara')
    await waitFor(() => expect(campo()).not.toHaveAttribute('readonly'))
    await userEvent.type(campo(), ', local 3')
    expect(seGuardaria()).toBe('Reforma 12, 44100 Guadalajara, local 3')
    expect(elegida).toHaveBeenCalledTimes(1)
  })

  it('«Cancelar» no la revive cuando contesta', async () => {
    render(<Campo />)
    const google = await elegir()
    await userEvent.click(screen.getByText('cancelar'))
    expect(estaBuscando()).toBe(false)
    await google.contesta('Reforma 12, 44100 Guadalajara')
    expect([campo().value, seGuardaria()]).toEqual(['Centro', 'Centro'])
  })

  it('la respuesta de una sugerencia cancelada no pisa ni libera la siguiente', async () => {
    render(<Campo />)
    const primera = await elegir()
    await userEvent.click(screen.getByText('cancelar'))
    const segunda = await elegir()
    await primera.contesta('Reforma 12, VIEJA')
    expect(elegida).not.toHaveBeenCalled()
    expect(estaBuscando()).toBe(true)
    expect(campo()).toHaveAttribute('readonly')
    await segunda.contesta('Reforma 12, NUEVA')
    await waitFor(() => expect(campo().value).toBe('Reforma 12, NUEVA'))
    expect(estaBuscando()).toBe(false)
  })

  describe('con un solo plazo de 10 segundos', () => {
    const conPlazo = () => {
      const plazo = new AbortController()
      const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(plazo.signal)
      return { vence: () => act(async () => plazo.abort(new Error('se acabó'))), timeout }
    }

    it('si Google nunca contesta la dirección, deja de esperar', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {})
      const { vence, timeout } = conPlazo()
      render(<Campo />)
      await elegir()
      await vence()
      expect(timeout.mock.calls).toEqual([[10_000]])
      expect(estaBuscando()).toBe(false)
      expect(h.toast).toHaveBeenCalledTimes(1)
    })

    it('si la que no contesta es la zona horaria, entra la dirección sin ella', async () => {
      const { vence, timeout } = conPlazo()
      vi.stubGlobal(
        'fetch',
        vi.fn(
          (_url: string, { signal }: { signal: AbortSignal }) =>
            new Promise((_, no) => signal.addEventListener('abort', () => no(signal.reason))),
        ),
      )
      render(<Campo />)
      const google = await elegir()
      await google.contesta('Reforma 12, 44100 Guadalajara')
      expect(estaBuscando()).toBe(true)
      await vence()
      await waitFor(() => expect(estaBuscando()).toBe(false))
      expect(timeout).toHaveBeenCalledTimes(1)
      expect(elegida.mock.calls.map(([p]) => [p.city, p.timezone])).toEqual([['Guadalajara', undefined]])
      expect(h.toast).not.toHaveBeenCalled()
    })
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
    expect(seGuardaria()).toBe('Centro 5')
    expect(elegida).not.toHaveBeenCalled()
  })
})

describe('AddressAutocomplete con las demás pantallas: igual que antes', () => {
  it('la respuesta de Google entra aunque se siga tecleando, y sin plazo', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout')
    render(<Campo espera={false} />)
    const google = await elegir()
    expect(seGuardaria()).toBe('Centrox')
    await userEvent.type(campo(), ', local 3')
    await google.contesta('Reforma 12, 44100 Guadalajara')
    await waitFor(() => expect(seGuardaria()).toBe('Reforma 12, 44100 Guadalajara'))
    expect(timeout).not.toHaveBeenCalled()
  })

  it('si Google falla, no avisa ni toca el campo', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    render(<Campo espera={false} />)
    const google = await elegir()
    await google.falla()
    expect(campo().value).toBe('Reforma 12, CDMX')
    expect(h.toast).not.toHaveBeenCalled()
  })

  it.each([true, false])('sin Google Maps, lo tecleado entra como lugar sin ciudad (con texto: %s)', async conTexto => {
    h.cargado = false
    render(<Campo espera={false} conTexto={conTexto} />)
    await userEvent.type(campo(), '5')
    expect(elegida).toHaveBeenCalledWith(expect.objectContaining({ address: 'Centro5', city: '' }))
  })
})

describe('AddressAutocomplete: lo que sale de él (hz:25800c00:D2)', () => {
  it('si Google Maps termina de cargar a media escritura, no se pierde el cursor ni lo que sigue', async () => {
    h.cargado = false
    const { rerender } = render(<Campo />)
    await userEvent.type(campo(), ', lo')
    const antes = campo()
    h.cargado = true
    rerender(<Campo />)
    expect(campo()).toBe(antes)
    await userEvent.keyboard('cal 3')
    expect(seGuardaria()).toBe('Centro, local 3')
  })

  it('si el campo se quita a media búsqueda, la respuesta ya no entra y quien lo usa deja de esperar', async () => {
    const { unmount } = render(<Campo />)
    const google = await elegir()
    unmount()
    expect(estaBuscando()).toBe(false)
    await google.contesta('Reforma 12, 44100 Guadalajara')
    expect(elegida).not.toHaveBeenCalled()
  })

  it('dice si lo escrito ya es otra dirección: agregarle algo a la elegida no, cambiarla sí', async () => {
    render(<Campo />)
    const google = await elegir()
    await google.contesta('Reforma 12, 44100 Guadalajara')
    await userEvent.type(campo(), ', local 3')
    expect(tecleada).toHaveBeenLastCalledWith('Reforma 12, 44100 Guadalajara, local 3', false)
    await userEvent.clear(campo())
    await userEvent.type(campo(), 'Calle 5')
    expect(tecleada).toHaveBeenLastCalledWith('Calle 5', true)
  })
})
