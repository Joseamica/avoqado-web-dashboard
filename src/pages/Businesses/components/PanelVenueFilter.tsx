import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronDown } from 'lucide-react'
import { CheckboxFilterContent } from '@/components/filters/CheckboxFilterContent'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import type { PanelDeNegocios } from '@/services/businessPanel.service'
import { negocioDe } from '../panelData'

/** «Sucursales: Todas». Sin ninguna elegida no hay nada que enseñar: no se puede aplicar. */
export function PanelVenueFilter({
  panel,
  nombres,
  elegidas,
  esperando,
  alDia,
  cargando,
  onAbrir,
  onElegir,
}: {
  panel: PanelDeNegocios
  /** También los de las que en estas fechas no vienen. */
  nombres: Map<string, string>
  elegidas?: string[]
  /** `panel` sólo trae las elegidas y las demás vienen en camino. */
  esperando: boolean
  /** `panel` es de las fechas que se ven. Si no, puede faltarle una: marcar todas las que trae no es «Todas». */
  alDia: boolean
  /** La lista de las fechas que se ven viene en camino. */
  cargando: boolean
  onAbrir: () => void
  onElegir: (venueIds: string[] | undefined) => void
}) {
  const { t } = useTranslation('businesses')
  const [abierto, setAbierto] = useState(false)
  const opciones = panel.venues.map(v => ({
    value: v.venueId,
    label: [v.name, negocioDe(panel, v.organizationId)].filter(Boolean).join(' · '),
  }))
  // Lo que se aplica es lo que se ve marcado.
  const marcadas = opciones.map(o => o.value).filter(id => !elegidas || elegidas.includes(id))
  const cuales = !elegidas
    ? t('venues.all')
    : elegidas.length === 1
      ? (panel.venues.find(v => v.venueId === elegidas[0])?.name ?? nombres.get(elegidas[0]))
      : String(elegidas.length)
  return (
    <Popover
      open={abierto}
      onOpenChange={abre => {
        setAbierto(abre)
        if (abre) onAbrir()
      }}
    >
      <PopoverTrigger asChild>
        <Button variant="outline" disabled={esperando} className="h-10 max-w-full gap-2 rounded-full border-input px-4 font-normal md:h-9">
          <span className="text-muted-foreground">{t('venues.label')}</span> <span className="truncate font-semibold">{cuales}</span>
          <ChevronDown aria-hidden className="h-3.5 w-3.5 opacity-60" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-72 p-0 max-md:[&_button:not([role=checkbox])]:h-10 max-md:[&_label]:min-h-10 max-md:[&_input]:h-10"
      >
        {cargando ? (
          <p role="status" className="p-4 text-center text-sm text-muted-foreground">
            {t('retrying')}
          </p>
        ) : (
          <CheckboxFilterContent
            title={t('venues.title')}
            options={opciones}
            selectedValues={marcadas}
            onApply={valores => onElegir(alDia && valores.length === opciones.length ? undefined : valores)}
            onClose={() => setAbierto(false)}
            searchable={opciones.length > 8}
            searchPlaceholder={t('venues.search')}
            alMenosUna={t('venues.atLeastOne')}
          />
        )}
      </PopoverContent>
    </Popover>
  )
}
