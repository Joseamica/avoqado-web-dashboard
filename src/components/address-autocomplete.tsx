import { useState, useEffect, useRef } from 'react'
import { MapPin } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { Command, CommandEmpty, CommandGroup, CommandItem, CommandList } from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useGoogleMaps } from '@/hooks/use-google-maps'
import { useToast } from '@/hooks/use-toast'
import usePlacesAutocomplete, { getGeocode, getLatLng } from 'use-places-autocomplete'
import { useTranslation } from 'react-i18next'

export interface PlaceDetails {
  address: string
  city: string
  state: string
  country: string
  zipCode: string
  latitude: number
  longitude: number
  /** IANA timezone ID auto-detected from coordinates (e.g. "America/Mexico_City") */
  timezone?: string
}

interface AddressAutocompleteProps {
  /** id del input, para asociarle un `<Label htmlFor>`. */
  id?: string
  value?: string
  onAddressSelect: (place: PlaceDetails) => void
  /**
   * 🔴 Lo que el usuario TECLEA, tecla a tecla, sin haber elegido ninguna sugerencia.
   *
   * Sin esto el texto escrito a mano no sale nunca de este componente: `onAddressSelect` sólo
   * dispara al elegir una sugerencia de Google. Una dirección que Google no encuentra —o
   * simplemente escribir y darle a Guardar sin tocar la lista— dejaba el formulario creyendo que
   * el campo estaba vacío, y el usuario leía «escribe la dirección completa» con la dirección
   * completa delante. Opcional: quien no lo pase se comporta exactamente como antes.
   *
   * `esOtra` (hz:25800c00:D2): lo escrito ya no empieza con la dirección elegida, así que su ciudad, CP y coordenadas tampoco son los suyos.
   * Agregarle «, local 3» a la elegida no es otra. Le sirve a quien no enseña esos datos; quien los enseña lo puede ignorar.
   */
  onTextChange?: (texto: string, esOtra: boolean) => void
  /**
   * hz:25800c00:D1: `true` desde que se elige una sugerencia hasta que Google contesta su ciudad, CP y coordenadas (o se rinde a los 10 s, o
   * la persona cambia de idea). Quien lo pasa NO guarda mientras sea `true`: guardaría una dirección con la ciudad y el CP de otra. También
   * recibe por `onTextChange` lo tecleado cuando Google Maps no carga. Quien no lo pasa se queda exactamente como estaba.
   */
  onBuscando?: (buscando: boolean) => void
  placeholder?: string
  countries?: string[]
  disabled?: boolean
  /** Extra classes forwarded to the inner Input (e.g. "h-12 text-base rounded-lg") */
  className?: string
}

function extractAddressComponent(components: google.maps.GeocoderAddressComponent[], type: string, useShortName = false): string {
  const component = components.find(c => c.types.includes(type))
  return (useShortName ? component?.short_name : component?.long_name) ?? ''
}

export function AddressAutocomplete({
  id,
  value: externalValue,
  onAddressSelect,
  onTextChange,
  onBuscando,
  placeholder,
  countries = ['mx'],
  disabled,
  className,
}: AddressAutocompleteProps) {
  const { t } = useTranslation('venues')
  const { toast } = useToast()
  const { isLoaded } = useGoogleMaps()
  const [open, setOpen] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  const {
    ready,
    value,
    suggestions: { status, data },
    setValue,
    clearSuggestions,
    init,
  } = usePlacesAutocomplete({
    requestOptions: {
      componentRestrictions: { country: countries },
    },
    debounce: 300,
    initOnMount: false,
  })

  // Initialize when Google Maps is loaded
  useEffect(() => {
    if (isLoaded) {
      init()
    }
  }, [isLoaded, init])

  // Con `onBuscando`: la sugerencia elegida que Google todavía no contesta. Mientras, el campo no se edita (medio segundo, 10 s a lo más):
  // lo escrito en ese rato quedaba con la ciudad y el CP de antes, o lo pisaba la respuesta. «Cancelar» la deja sin efecto.
  const enBusca = useRef<object | null>(null)
  const [esperando, setEsperando] = useState(false)
  const dejarDeBuscar = () => {
    if (!enBusca.current) return
    enBusca.current = null
    setEsperando(false)
    onBuscando?.(false)
  }
  // Quitar el campo a media búsqueda (cerrar el diálogo, cambiar de pestaña) la cancela: su respuesta tardía pisaba la dirección siguiente.
  const alQuitarse = useRef(dejarDeBuscar)
  alQuitarse.current = dejarDeBuscar
  useEffect(() => () => alQuitarse.current(), [])
  const valorDeAfuera = useRef(externalValue)
  valorDeAfuera.current = externalValue
  const elegida = useRef(externalValue ?? '')
  const avisarTexto = (texto: string) => onTextChange?.(texto, !texto.startsWith(elegida.current))

  // Sync external value
  useEffect(() => {
    if (externalValue !== undefined) {
      if (externalValue !== value) dejarDeBuscar()
      setValue(externalValue, false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalValue])

  const handleSelect = async (placeDescription: string) => {
    setValue(placeDescription, false)
    clearSuggestions()
    setOpen(false)
    const esta = {}
    const plazo = onBuscando ? AbortSignal.timeout(10_000) : undefined // uno solo para la dirección y su zona horaria
    if (onBuscando) {
      enBusca.current = esta
      setEsperando(true)
      onBuscando(true)
    }

    try {
      const geocode = getGeocode({ address: placeDescription })
      const results = await (plazo
        ? Promise.race([geocode, new Promise<never>((_, rendirse) => plazo.addEventListener('abort', () => rendirse(plazo.reason)))])
        : geocode)
      const { lat, lng } = getLatLng(results[0])
      const components = results[0].address_components

      const place: PlaceDetails = {
        address: results[0].formatted_address,
        city:
          extractAddressComponent(components, 'locality') ||
          extractAddressComponent(components, 'sublocality_level_1') ||
          extractAddressComponent(components, 'administrative_area_level_2'),
        state: extractAddressComponent(components, 'administrative_area_level_1'),
        country: extractAddressComponent(components, 'country', true),
        zipCode: extractAddressComponent(components, 'postal_code'),
        latitude: lat,
        longitude: lng,
      }

      // Auto-detect timezone from coordinates via Google Timezone API
      try {
        const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY
        if (apiKey && lat && lng) {
          const timestamp = Math.floor(Date.now() / 1000)
          const tzRes = await fetch(
            `https://maps.googleapis.com/maps/api/timezone/json?location=${lat},${lng}&timestamp=${timestamp}&key=${apiKey}`,
            { signal: plazo },
          )
          const tzData = await tzRes.json()
          if (tzData.status === 'OK' && tzData.timeZoneId) {
            place.timezone = tzData.timeZoneId
          }
        }
      } catch {
        // Silently fail — timezone can be selected manually
      }

      if (onBuscando && enBusca.current !== esta) return
      elegida.current = place.address
      onAddressSelect(place)
      dejarDeBuscar()
    } catch (error) {
      console.error('Error getting geocode:', error)
      if (!onBuscando || enBusca.current !== esta) return
      // El campo vuelve a lo que de verdad se va a guardar, y se dice por qué.
      setValue(valorDeAfuera.current ?? '', false)
      toast({ title: t('addDialog.fields.addressLookupFailed'), variant: 'destructive' })
      dejarDeBuscar()
    }
  }

  const handleInputChange = (inputValue: string) => {
    setValue(inputValue)
    avisarTexto(inputValue)
    if (inputValue.length > 0) {
      setOpen(true)
    } else {
      setOpen(false)
    }
  }

  // Sin Google Maps (o mientras carga) es el MISMO campo, sin sugerencias: cambiarlo por otro al terminar de cargar quitaba el cursor a media
  // escritura y lo que seguía se perdía (hz:25800c00:D2).
  const conGoogle = isLoaded && ready
  const escribirSinGoogle = (texto: string) => {
    // hz:25800c00:D1: lo de abajo vacía ciudad, estado, país y CP, y pone coordenadas 0,0.
    if (onBuscando && onTextChange) return avisarTexto(texto)
    onAddressSelect({ address: texto, city: '', state: '', country: '', zipCode: '', latitude: 0, longitude: 0 })
  }

  const hasSuggestions = conGoogle && status === 'OK' && data.length > 0

  return (
    // `disabled` también cierra la lista: vive fuera del formulario y aceptaba un clic con el campo apagado.
    <Popover open={open && hasSuggestions && !disabled && !esperando} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <div className="relative">
          <MapPin className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            id={id}
            ref={inputRef}
            value={conGoogle ? value : (externalValue ?? '')}
            onChange={e => (conGoogle ? handleInputChange : escribirSinGoogle)(e.target.value)}
            onFocus={() => {
              if (value.length > 0 && hasSuggestions) setOpen(true)
            }}
            placeholder={placeholder ?? t('addDialog.fields.addressPlaceholder')}
            disabled={disabled}
            readOnly={esperando}
            aria-busy={esperando}
            className={cn('pl-9', className)}
          />
        </div>
      </PopoverTrigger>
      <PopoverContent className="w-[var(--radix-popover-trigger-width)] p-0 z-[60]" align="start" onOpenAutoFocus={e => e.preventDefault()}>
        <Command shouldFilter={false}>
          <CommandList>
            {status === 'OK' && data.length > 0 ? (
              <CommandGroup>
                {data.map(({ place_id, description, structured_formatting }) => (
                  <CommandItem key={place_id} value={description} onSelect={() => handleSelect(description)} className="cursor-pointer">
                    <MapPin className="mr-2 h-4 w-4 shrink-0 text-muted-foreground" />
                    <div className="flex flex-col">
                      <span className="text-sm">{structured_formatting.main_text}</span>
                      <span className="text-xs text-muted-foreground">{structured_formatting.secondary_text}</span>
                    </div>
                  </CommandItem>
                ))}
              </CommandGroup>
            ) : (
              <CommandEmpty>{t('addDialog.fields.addressNoResults')}</CommandEmpty>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
