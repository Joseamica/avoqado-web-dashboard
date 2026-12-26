import { useTranslation } from 'react-i18next'
import { EstadoDeOpciones, type FuenteDeOpciones } from './EstadoDeOpciones'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { cn, includesNormalized } from '@/lib/utils'
import { Search } from 'lucide-react'
import { useState, useMemo } from 'react'
import { FilterPopoverHeader, FilterPopoverFooter } from './FilterPill'

interface CheckboxOption {
  value: string
  label: string
}

interface CheckboxFilterContentProps {
  title: string
  options: CheckboxOption[]
  selectedValues: string[]
  onApply: (values: string[]) => void
  onClose?: () => void
  searchable?: boolean
  searchPlaceholder?: string
  applyLabel?: string
  clearLabel?: string
  /** Lo que se dice si no hay opciones, o si la búsqueda dentro del filtro no encuentra nada. */
  emptyLabel?: string
  /** La lectura de donde salen las opciones, si no es la de la lista. */
  fuente?: FuenteDeOpciones
  /** Donde «ninguna» no es una respuesta: sin nada marcado no se puede aplicar y se dice esto. */
  alMenosUna?: string
}

/**
 * Checkbox list filter content for multi-select filters.
 * Used inside FilterPill popover for Status, Type, etc.
 */
export function CheckboxFilterContent({
  title,
  options,
  selectedValues,
  onApply,
  onClose,
  searchable = false,
  searchPlaceholder,
  applyLabel,
  clearLabel,
  emptyLabel,
  fuente,
  alMenosUna,
}: CheckboxFilterContentProps) {
  const { t } = useTranslation('common')
  const [localSelected, setLocalSelected] = useState<string[]>(selectedValues)
  const [searchTerm, setSearchTerm] = useState('')

  const filteredOptions = useMemo(() => {
    if (!searchTerm) return options
    return options.filter(opt => includesNormalized(opt.label, searchTerm))
  }, [options, searchTerm])

  const handleToggle = (value: string) => {
    setLocalSelected(prev => (prev.includes(value) ? prev.filter(v => v !== value) : [...prev, value]))
  }

  const handleApply = () => {
    onApply(localSelected)
    onClose?.()
  }

  const handleClear = () => {
    setLocalSelected([])
  }

  const faltaElegir = !!alMenosUna && localSelected.length === 0

  return (
    <div className="flex flex-col">
      <FilterPopoverHeader title={title} />

      {searchable && (
        <div className="border-b p-2">
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder={searchPlaceholder ?? t('search', { defaultValue: 'Buscar...' })}
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              className="h-8 pl-8 text-sm"
            />
          </div>
        </div>
      )}

      <div className="max-h-[280px] overflow-y-auto p-2">
        <EstadoDeOpciones fuente={fuente} hayOpciones={options.length > 0} emptyLabel={emptyLabel} />
        {options.length === 0 ? null : filteredOptions.length === 0 ? (
          <p className="py-4 text-center text-sm text-muted-foreground">{emptyLabel ?? t('filters.noResults', { defaultValue: 'Sin resultados' })}</p>
        ) : (
          <div className="space-y-1">
            {/* Seleccionar todos master toggle — matches Shopify/Carbon pattern */}
            {filteredOptions.length > 1 && (
              <>
                <label
                  className={cn(
                    'flex cursor-pointer items-center gap-3 rounded-md px-2 py-1.5 text-sm transition-colors font-medium',
                    'hover:bg-muted/50',
                  )}
                >
                  <Checkbox
                    checked={
                      filteredOptions.every(opt => localSelected.includes(opt.value))
                        ? true
                        : filteredOptions.some(opt => localSelected.includes(opt.value))
                          ? 'indeterminate'
                          : false
                    }
                    onCheckedChange={checked => {
                      if (checked) {
                        // Select all visible (respects search filter)
                        const visibleValues = filteredOptions.map(opt => opt.value)
                        setLocalSelected(prev => Array.from(new Set([...prev, ...visibleValues])))
                      } else {
                        // Clear only visible options
                        const visibleValues = new Set(filteredOptions.map(opt => opt.value))
                        setLocalSelected(prev => prev.filter(v => !visibleValues.has(v)))
                      }
                    }}
                    className="h-4 w-4"
                  />
                  <span className="flex-1">{searchTerm ? t('filters.selectVisible', { defaultValue: 'Seleccionar visibles' }) : t('filters.selectAll', { defaultValue: 'Seleccionar todos' })}</span>
                  <span className="text-xs text-muted-foreground">({filteredOptions.length})</span>
                </label>
                <div className="my-1 h-px bg-border" />
              </>
            )}

            {filteredOptions.map(option => (
              <label
                key={option.value}
                className={cn(
                  'flex cursor-pointer items-center gap-3 rounded-md px-2 py-1.5 text-sm transition-colors',
                  'hover:bg-muted/50',
                  localSelected.includes(option.value) && 'bg-muted/30',
                )}
              >
                <Checkbox
                  checked={localSelected.includes(option.value)}
                  onCheckedChange={() => handleToggle(option.value)}
                  className="h-4 w-4"
                />
                <span className="flex-1">{option.label}</span>
              </label>
            ))}
          </div>
        )}
      </div>

      {faltaElegir && <p className="px-3 pb-2 text-sm text-muted-foreground">{alMenosUna}</p>}
      <FilterPopoverFooter
        onApply={handleApply}
        applyDisabled={faltaElegir}
        onClear={handleClear}
        applyLabel={applyLabel}
        clearLabel={clearLabel}
        showClear={localSelected.length > 0}
      />
    </div>
  )
}
