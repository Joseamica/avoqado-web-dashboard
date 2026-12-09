import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

import { getRawMaterialPresentations } from '@/services/inventory.service'
import { cn } from '@/lib/utils'

interface Props {
  venueId: string
  rawMaterialId?: string
  /** Etiqueta corta de la unidad base ("kg", "pz") — la opción por defecto. */
  baseUnitLabel: string
  /** Nombre de la presentación elegida; `undefined` = comprar en unidad base. */
  value?: string
  onChange: (presentationName: string | undefined) => void
  disabled?: boolean
}

/**
 * Selector de la unidad EN QUE SE COMPRA un insumo ("compro en caja, el
 * inventario se lleva en piezas").
 *
 * Si el insumo no tiene presentaciones configuradas, se degrada a la etiqueta
 * estática de siempre — así una orden de compra normal se ve y se comporta
 * exactamente igual que antes de que esto existiera.
 */
export function PurchaseUnitSelect({ venueId, rawMaterialId, baseUnitLabel, value, onChange, disabled }: Props) {
  const { t } = useTranslation('purchaseOrders')
  const { data: presentations } = useQuery({
    queryKey: ['raw-material-presentations', venueId, rawMaterialId],
    queryFn: () => getRawMaterialPresentations(venueId, rawMaterialId as string),
    enabled: Boolean(venueId && rawMaterialId),
    staleTime: 5 * 60 * 1000,
  })

  const selectedUnitLabel = value || baseUnitLabel
  if (!presentations || presentations.length === 0) {
    return selectedUnitLabel ? (
      <span className="pointer-events-none absolute inset-y-0 right-2 flex items-center text-xs font-medium text-muted-foreground">
        {selectedUnitLabel}
      </span>
    ) : null
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        type="button"
        disabled={disabled}
        aria-label={t('wizard.purchaseUnit')}
        data-tour="po-item-purchase-unit"
        className={cn(
          'absolute inset-y-1 right-1 max-w-[6.5rem] cursor-pointer truncate rounded-md bg-muted px-1.5 text-xs font-medium',
          'text-foreground outline-none focus:ring-2 focus:ring-ring disabled:cursor-not-allowed disabled:opacity-50',
        )}
      >
        {selectedUnitLabel}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuRadioGroup value={value ?? ''}>
          <DropdownMenuRadioItem value="" onSelect={() => onChange(undefined)}>
            {baseUnitLabel}
          </DropdownMenuRadioItem>
          {value && !presentations.some(p => p.name === value) && <DropdownMenuRadioItem value={value}>{value}</DropdownMenuRadioItem>}
          {presentations.map(p => (
            <DropdownMenuRadioItem key={p.name} value={p.name} onSelect={() => onChange(p.name)}>
              {p.name}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
