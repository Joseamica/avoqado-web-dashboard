import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Check, ChevronsUpDown, Plus } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Command, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Label } from '@/components/ui/label'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import { getProductBrands } from '@/services/menu.service'
import { filtrarMarcas, limpiarMarca, MARCA_MAX, marcaEquivalente, marcasKey, marcasParaElegir } from '../marcaDelProducto'

interface MarcaDelProductoFieldProps {
  /** Igual que `useCurrentVenue().venueId`: `null` hasta que se resuelve. */
  venueId: string | null | undefined
  /** La marca del producto. `null`, vacía o sin valor = sin marca. */
  value: string | null | undefined
  onChange: (marca: string | null) => void
  disabled?: boolean
  /** Clases del botón (para igualar el alto de los demás campos del formulario). */
  triggerClassName?: string
}

/**
 * Campo «Marca» de la ficha del producto (hz:5fad4f26:D18): opcional y sólo para reportes («Ventas por artículo → Mostrar por:
 * Marca»). Igual que el «Área» de la ficha de categoría (`AreaDeReportesField`): la marca se ELIGE de las que ya usa el negocio o se
 * crea ahí mismo escribiendo su nombre, y si lo escrito es una que ya existe con otras mayúsculas, acentos o espacios, se ofrece la
 * existente y no una nueva («sabritas» → «Sabritas»).
 */
export function MarcaDelProductoField({ venueId, value, onChange, disabled, triggerClassName }: MarcaDelProductoFieldProps) {
  const { t } = useTranslation('menu')
  const [abierto, setAbierto] = useState(false)
  const [busqueda, setBusqueda] = useState('')

  const {
    data: delNegocio,
    isLoading: cargando,
    isError: fallo,
  } = useQuery({
    queryKey: marcasKey(venueId),
    queryFn: () => getProductBrands(venueId!),
    enabled: !!venueId,
    staleTime: 60_000,
  })
  const productosPorMarca = useMemo(() => new Map((delNegocio ?? []).map(m => [m.name, m.products])), [delNegocio])

  const actual = limpiarMarca(value)
  const marcas = useMemo(
    () =>
      marcasParaElegir(
        delNegocio?.map(m => m.name),
        actual,
      ),
    [delNegocio, actual],
  )
  const visibles = useMemo(() => filtrarMarcas(marcas, busqueda), [marcas, busqueda])
  const nueva = limpiarMarca(busqueda)
  // «+ Nueva marca» sólo cuando lo escrito NO es una que ya existe (comparada sin mayúsculas, sin acentos y sin espacios de sobra).
  const puedeCrear = nueva !== null && nueva.length <= MARCA_MAX && marcaEquivalente(nueva, marcas) === null
  const muyLarga = nueva !== null && nueva.length > MARCA_MAX

  const elegir = (marca: string | null) => {
    onChange(marca)
    setBusqueda('')
    setAbierto(false)
  }

  return (
    // Una columna, como los demás campos del formulario: la etiqueta ARRIBA del selector (en línea quedaba a su izquierda).
    <div data-tour="product-brand" className="grid gap-2">
      <Label htmlFor="product-brand" className="text-sm font-medium">
        {t('products.brand.label')}
      </Label>
      <Popover
        open={abierto}
        onOpenChange={open => {
          setAbierto(open)
          if (!open) setBusqueda('')
        }}
      >
        <PopoverTrigger asChild>
          <Button
            id="product-brand"
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={abierto}
            disabled={disabled}
            className={cn(
              'w-full max-w-96 justify-between font-normal cursor-pointer',
              !actual && 'text-muted-foreground',
              triggerClassName,
            )}
          >
            <span className="truncate">{actual ?? t('products.brand.none')}</span>
            <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-50" />
          </Button>
        </PopoverTrigger>
        {/* Del mismo ancho que el selector. En Tailwind 4 `w-[--var]` no genera nada: va con `var(...)`. */}
        <PopoverContent className="w-[var(--radix-popover-trigger-width)] p-0" align="start">
          {/* El filtro es nuestro (sin acentos): el de cmdk no junta «penafiel» con «Peñafiel». */}
          <Command shouldFilter={false}>
            <CommandInput
              placeholder={t('products.brand.searchPlaceholder')}
              value={busqueda}
              onValueChange={setBusqueda}
              maxLength={MARCA_MAX + 20}
            />
            <CommandList>
              {nueva === null && (
                <CommandGroup>
                  <CommandItem value="__sin-marca__" onSelect={() => elegir(null)} className="cursor-pointer">
                    <Check className={cn('mr-2 h-4 w-4', actual === null ? 'opacity-100' : 'opacity-0')} />
                    {t('products.brand.none')}
                  </CommandItem>
                </CommandGroup>
              )}
              {visibles.length > 0 && (
                <CommandGroup heading={t('products.brand.existingHeading')}>
                  {visibles.map(marca => {
                    const productos = productosPorMarca.get(marca)
                    return (
                      <CommandItem key={marca} value={marca} onSelect={() => elegir(marca)} className="cursor-pointer">
                        <Check className={cn('mr-2 h-4 w-4', actual === marca ? 'opacity-100' : 'opacity-0')} />
                        <span className="flex-1 truncate">{marca}</span>
                        {productos ? (
                          <span className="ml-2 text-xs text-muted-foreground">{t('products.brand.products', { count: productos })}</span>
                        ) : null}
                      </CommandItem>
                    )
                  })}
                </CommandGroup>
              )}
              {puedeCrear && (
                <CommandGroup>
                  <CommandItem value={`__nueva__${nueva}`} onSelect={() => elegir(nueva)} className="cursor-pointer">
                    <Plus className="mr-2 h-4 w-4" />
                    {t('products.brand.newBrand', { name: nueva })}
                  </CommandItem>
                </CommandGroup>
              )}
              {/* Mientras carga o si falló la lista NO se dice «crea la primera»: puede que sí haya marcas. */}
              {cargando && <p className="px-3 py-2 text-xs text-muted-foreground">{t('products.brand.loading')}</p>}
              {fallo && <p className="px-3 py-2 text-xs text-destructive">{t('products.brand.loadError')}</p>}
              {!cargando && !fallo && marcas.length === 0 && nueva === null && (
                <p className="px-3 py-2 text-xs text-muted-foreground">{t('products.brand.empty')}</p>
              )}
              {muyLarga && <p className="px-3 py-2 text-xs text-destructive">{t('products.brand.tooLong', { max: MARCA_MAX })}</p>}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      <p className="text-xs text-muted-foreground">{t('products.brand.help')}</p>
    </div>
  )
}
