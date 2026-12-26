import { Button } from '@/components/ui/button'
import { Currency } from '@/utils/currency'
import { X } from 'lucide-react'
import { useTranslation } from 'react-i18next'

export interface SummaryField<TData> {
  label: string
  /** Extract the numeric value from each row */
  getValue: (row: TData) => number
  /** Format the aggregated value. Defaults to Currency() */
  format?: (value: number) => string
}

interface SelectionSummaryBarProps<TData> {
  selectedRows: TData[]
  fields: SummaryField<TData>[]
  onClear: () => void
}

/** Con algo marcado, Historial de ventas y Transacciones no se releen solas. Se dice AQUÍ y no en una franja sobre la tabla: esa franja recorría
 *  los renglones con el botón del ratón todavía abajo, y se marcaba también el de junto (hz:15ec4b14:D2 y D3). */
export function SelectionSummaryBar<TData>({ selectedRows, fields, onClear }: SelectionSummaryBarProps<TData>) {
  const { t } = useTranslation('common')

  if (selectedRows.length === 0) return null

  return (
    <div className="fixed bottom-6 inset-x-2 mx-auto w-fit z-50 animate-in slide-in-from-bottom-4 fade-in duration-200">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-border bg-background/95 backdrop-blur-sm shadow-lg px-5 py-3">
        <div>
          <p className="text-sm font-medium text-foreground whitespace-nowrap">
            {selectedRows.length} {t(selectedRows.length === 1 ? 'selection.selected_one' : 'selection.selected_other')}
          </p>
          <p className="text-xs text-muted-foreground">{t('selection.paused')}</p>
        </div>

        {/* Divider */}
        <div className="hidden sm:block h-5 w-px bg-border" />

        {/* Summary fields */}
        {fields.map(field => {
          const total = selectedRows.reduce((sum, row) => sum + (field.getValue(row) || 0), 0)
          const formatted = field.format ? field.format(total) : Currency(total)
          return (
            <div key={field.label} className="flex items-center gap-1.5">
              <span className="text-xs text-muted-foreground whitespace-nowrap">{field.label}:</span>
              <span className="text-sm font-semibold text-foreground whitespace-nowrap">{formatted}</span>
            </div>
          )
        })}

        {/* Clear button */}
        <Button
          variant="ghost"
          size="sm"
          onClick={onClear}
          aria-label={t('selection.clear')}
          className="h-7 w-7 p-0 ml-1 text-muted-foreground hover:text-foreground"
        >
          <X className="h-4 w-4" />
        </Button>
      </div>
    </div>
  )
}
