import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { BarChart3, Check, ChevronsUpDown, Plus } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Command, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Label } from '@/components/ui/label'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { VenueTierBadge } from '@/components/venue-tier-badge'
import { useTierFeatureAccess } from '@/hooks/use-tier-feature-access'
import { cn } from '@/lib/utils'
import { getMenuCategories } from '@/services/menu.service'
import { AREA_MAX, areaEquivalente, areasDeLasCategorias, filtrarAreas, limpiarArea } from '../areaDeReportes'

interface AreaDeReportesFieldProps {
  /** Igual que `useCurrentVenue().venueId`: `null` hasta que se resuelve. */
  venueId: string | null
  /**
   * Las áreas que ya tiene el negocio según el SERVIDOR (vienen en la ficha de la categoría): las mismas que reconoce al guardar,
   * también las que sólo viven en una categoría eliminada y siguen saliendo en el reporte. Se suman a las de la lista.
   */
  areasDelNegocio?: readonly string[]
  /** El área de la categoría. `null` o sin valor = sin área. */
  value: string | null | undefined
  onChange: (area: string | null) => void
}

/**
 * Apartado «Reportes» de la ficha de una categoría (hz:5fad4f26:D1): su «Área», opcional y sólo para reportes.
 *
 * El área se ELIGE de las que ya usa el negocio (salen de sus categorías: no hay catálogo que administrar) o se crea ahí mismo
 * escribiendo su nombre. Si lo escrito es una que ya existe con otras mayúsculas, acentos o espacios, se ofrece la existente y
 * no una nueva: así no conviven «Panaderia» y «Panadería». Trae su propia tarjeta, como `PrintStationField`.
 *
 * El área se puede preparar en cualquier plan, pero los totales por área salen en «Ventas por categoría», que pide el plan de
 * reportes avanzados: sin él, debajo del campo se dice dónde se ve y qué plan hace falta (el mismo candado del resto del panel).
 */
export function AreaDeReportesField({ venueId, areasDelNegocio, value, onChange }: AreaDeReportesFieldProps) {
  const { t } = useTranslation('menu')
  const [abierto, setAbierto] = useState(false)
  const [busqueda, setBusqueda] = useState('')

  // La misma lista (y la misma llave de caché) de la pantalla «Categorías»: de ahí salen las áreas del negocio.
  const {
    data: categorias,
    isLoading: cargando,
    isError: fallo,
  } = useQuery({
    queryKey: ['categories', venueId],
    queryFn: () => getMenuCategories(venueId!),
    enabled: !!venueId,
  })
  // «Ventas por categoría» pide el plan de reportes avanzados (el SERVIDOR lo exige): aquí sólo se avisa.
  const reportes = useTierFeatureAccess('ADVANCED_REPORTS')
  const sinPlanDeReportes = reportes.isResolved && !reportes.hasAccess

  const actual = limpiarArea(value)
  const areas = useMemo(() => areasDeLasCategorias(categorias, actual, ...(areasDelNegocio ?? [])), [categorias, actual, areasDelNegocio])
  const visibles = useMemo(() => filtrarAreas(areas, busqueda), [areas, busqueda])
  const nueva = limpiarArea(busqueda)
  // «+ Nueva área» sólo cuando lo escrito NO es una que ya existe (comparada sin mayúsculas, sin acentos y sin espacios de sobra).
  const puedeCrear = nueva !== null && nueva.length <= AREA_MAX && areaEquivalente(nueva, areas) === null
  const muyLarga = nueva !== null && nueva.length > AREA_MAX

  const elegir = (area: string | null) => {
    onChange(area)
    setBusqueda('')
    setAbierto(false)
  }

  return (
    <section data-tour="category-report-area" className="bg-card rounded-2xl border border-input p-6 space-y-4">
      <div className="flex items-center gap-2">
        <div className="p-2 rounded-lg bg-primary/10">
          <BarChart3 className="h-4 w-4 text-primary" />
        </div>
        <p className="text-sm font-semibold">{t('categoryDetail.reports.title')}</p>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="category-report-area" className="text-sm font-medium">
          {t('categoryDetail.reports.areaLabel')}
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
              id="category-report-area"
              type="button"
              variant="outline"
              role="combobox"
              aria-expanded={abierto}
              className={cn('w-full max-w-96 justify-between font-normal cursor-pointer', !actual && 'text-muted-foreground')}
            >
              <span className="truncate">{actual ?? t('categoryDetail.reports.noArea')}</span>
              <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-50" />
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-[--radix-popover-trigger-width] min-w-64 p-0" align="start">
            {/* El filtro es nuestro (sin acentos): el de cmdk no junta «panaderia» con «Panadería». */}
            <Command shouldFilter={false}>
              <CommandInput
                placeholder={t('categoryDetail.reports.searchPlaceholder')}
                value={busqueda}
                onValueChange={setBusqueda}
                maxLength={AREA_MAX + 20}
              />
              <CommandList>
                {nueva === null && (
                  <CommandGroup>
                    <CommandItem value="__sin-area__" onSelect={() => elegir(null)} className="cursor-pointer">
                      <Check className={cn('mr-2 h-4 w-4', actual === null ? 'opacity-100' : 'opacity-0')} />
                      {t('categoryDetail.reports.noArea')}
                    </CommandItem>
                  </CommandGroup>
                )}
                {visibles.length > 0 && (
                  <CommandGroup heading={t('categoryDetail.reports.existingHeading')}>
                    {visibles.map(area => (
                      <CommandItem key={area} value={area} onSelect={() => elegir(area)} className="cursor-pointer">
                        <Check className={cn('mr-2 h-4 w-4', actual === area ? 'opacity-100' : 'opacity-0')} />
                        {area}
                      </CommandItem>
                    ))}
                  </CommandGroup>
                )}
                {puedeCrear && (
                  <CommandGroup>
                    <CommandItem value={`__nueva__${nueva}`} onSelect={() => elegir(nueva)} className="cursor-pointer">
                      <Plus className="mr-2 h-4 w-4" />
                      {t('categoryDetail.reports.newArea', { name: nueva })}
                    </CommandItem>
                  </CommandGroup>
                )}
                {/* Mientras carga o si falló la lista NO se dice «crea la primera»: puede que sí haya áreas. */}
                {cargando && <p className="px-3 py-2 text-xs text-muted-foreground">{t('categoryDetail.reports.loading')}</p>}
                {fallo && <p className="px-3 py-2 text-xs text-destructive">{t('categoryDetail.reports.loadError')}</p>}
                {!cargando && !fallo && areas.length === 0 && nueva === null && (
                  <p className="px-3 py-2 text-xs text-muted-foreground">{t('categoryDetail.reports.empty')}</p>
                )}
                {muyLarga && <p className="px-3 py-2 text-xs text-destructive">{t('categoryDetail.reports.tooLong', { max: AREA_MAX })}</p>}
              </CommandList>
            </Command>
          </PopoverContent>
        </Popover>
        <p className="text-xs text-muted-foreground">{t('categoryDetail.reports.areaHelp')}</p>
        {sinPlanDeReportes && (
          <p data-tour="category-report-area-plan" className="flex items-center gap-2 rounded-xl border border-input bg-muted p-3 text-xs">
            <VenueTierBadge tier={reportes.requiredTier} nombre={reportes.requiredPlan?.nombre} />
            <span>{t('categoryDetail.reports.planHint')}</span>
          </p>
        )}
      </div>
    </section>
  )
}
