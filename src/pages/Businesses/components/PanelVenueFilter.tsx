import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronDown } from 'lucide-react'
import { CheckboxFilterContent } from '@/components/filters/CheckboxFilterContent'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import type { PanelDeNegocios } from '@/services/businessPanel.service'

/** «Sucursales: Todas». Sin ninguna elegida no hay nada que enseñar: no se puede aplicar. */
export function PanelVenueFilter({
  opciones,
  elegidas,
  onElegir,
}: {
  opciones: PanelDeNegocios['venueOptions']
  elegidas?: string[]
  onElegir: (venueIds: string[] | undefined) => void
}) {
  const { t } = useTranslation('businesses')
  const [abierto, setAbierto] = useState(false)
  const variosNegocios = new Set(opciones.map(o => o.organizationName)).size > 1
  const marcadas = opciones.filter(o => !elegidas || elegidas.includes(o.venueId))
  const cuales = marcadas.length === opciones.length ? t('venues.all') : marcadas.length === 1 ? marcadas[0].name : String(marcadas.length)
  return (
    <Popover open={abierto} onOpenChange={setAbierto}>
      <PopoverTrigger asChild>
        <Button variant="outline" className="h-10 max-w-full gap-2 rounded-full border-input px-4 font-normal md:h-9">
          <span className="text-muted-foreground">{t('venues.label')}</span> <span className="truncate font-semibold">{cuales}</span>
          <ChevronDown aria-hidden className="h-3.5 w-3.5 opacity-60" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-72 p-0 max-md:[&_button:not([role=checkbox])]:h-10 max-md:[&_label]:min-h-10 max-md:[&_input]:h-10"
      >
        <CheckboxFilterContent
          title={t('venues.title')}
          options={opciones.map(o => ({
            value: o.venueId,
            label: [o.name, variosNegocios && o.organizationName, o.closed && t('table.closed')].filter(Boolean).join(' · '),
          }))}
          selectedValues={marcadas.map(o => o.venueId)}
          onApply={valores => onElegir(valores.length === opciones.length ? undefined : valores)}
          onClose={() => setAbierto(false)}
          searchable={opciones.length > 8}
          searchPlaceholder={t('venues.search')}
          alMenosUna={t('venues.atLeastOne')}
        />
      </PopoverContent>
    </Popover>
  )
}
