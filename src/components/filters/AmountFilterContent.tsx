import { useTranslation } from 'react-i18next'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useState } from 'react'
import { FilterPopoverFooter, FilterPopoverHeader } from './FilterPill'

type AmountOperator = 'gt' | 'lt' | 'eq' | 'between'

export interface AmountFilter {
  operator: AmountOperator
  value: number | null
  value2?: number | null // For "between" operator
}

interface AmountFilterContentProps {
  title?: string
  value?: AmountFilter | null // Alias for currentFilter
  currentFilter?: AmountFilter | null
  onApply: (filter: AmountFilter | null) => void
  onClose?: () => void
  currency?: string
  labels?: {
    greaterThan?: string
    lessThan?: string
    equalTo?: string
    between?: string
    and?: string
    apply?: string
    clear?: string
  }
}

/**
 * Amount/currency filter content for numeric range filters.
 * Stripe-style "es mayor que", "es menor que", "está entre".
 */
export function AmountFilterContent({
  title,
  value: valueProp,
  currentFilter,
  onApply,
  onClose,
  currency = '$',
  labels: customLabels,
}: AmountFilterContentProps) {
  const { t } = useTranslation('common')
  const labels = {
    greaterThan: t('filters.greaterThan', { defaultValue: 'es mayor que' }),
    lessThan: t('filters.lessThan', { defaultValue: 'es menor que' }),
    equalTo: t('filters.equalTo', { defaultValue: 'es igual a' }),
    between: t('filters.between', { defaultValue: 'está entre' }),
    and: t('filters.and', { defaultValue: 'y' }),
    apply: t('apply', { defaultValue: 'Aplicar' }),
    clear: t('clear', { defaultValue: 'Limpiar' }),
    ...customLabels,
  }
  const filter = valueProp || currentFilter

  const [operator, setOperator] = useState<AmountOperator>(filter?.operator || 'gt')
  const [value, setValue] = useState<string>(filter?.value?.toString() || '')
  const [value2, setValue2] = useState<string>(filter?.value2?.toString() || '')

  const handleApply = () => {
    const numValue = value ? parseFloat(value) : null
    const numValue2 = value2 ? parseFloat(value2) : null

    if (numValue === null) {
      onApply(null)
    } else {
      onApply({
        operator,
        value: numValue,
        value2: operator === 'between' ? numValue2 : undefined,
      })
    }
    onClose?.()
  }

  const handleClear = () => {
    setOperator('gt')
    setValue('')
    setValue2('')
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      handleApply()
    }
  }

  return (
    <div className="flex flex-col">
      <FilterPopoverHeader title={title} />

      <div className="p-3 space-y-3">
        {/* Operator selector */}
        <Select value={operator} onValueChange={(v: AmountOperator) => setOperator(v)}>
          <SelectTrigger className="h-9">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="gt">{labels.greaterThan}</SelectItem>
            <SelectItem value="lt">{labels.lessThan}</SelectItem>
            <SelectItem value="eq">{labels.equalTo}</SelectItem>
            <SelectItem value="between">{labels.between}</SelectItem>
          </SelectContent>
        </Select>

        {/* Value input(s) */}
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground text-sm">{currency}</span>
            <Input
              type="number"
              placeholder="0.00"
              value={value}
              onChange={e => setValue(e.target.value)}
              onKeyDown={handleKeyDown}
              className="pl-7 h-9"
              min={0}
              step="0.01"
            />
          </div>

          {operator === 'between' && (
            <>
              <span className="text-sm text-muted-foreground">{labels.and}</span>
              <div className="relative flex-1">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground text-sm">{currency}</span>
                <Input
                  type="number"
                  placeholder="0.00"
                  value={value2}
                  onChange={e => setValue2(e.target.value)}
                  onKeyDown={handleKeyDown}
                  className="pl-7 h-9"
                  min={0}
                  step="0.01"
                />
              </div>
            </>
          )}
        </div>
      </div>

      <FilterPopoverFooter
        onApply={handleApply}
        onClear={handleClear}
        applyLabel={labels.apply}
        clearLabel={labels.clear}
        showClear={!!value}
      />
    </div>
  )
}
