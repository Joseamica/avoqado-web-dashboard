import type { CSSProperties } from 'react'
import { cn } from '@/lib/utils'
import { Skeleton } from '@/components/ui/skeleton'

export interface SummaryCardItem {
  label: string
  value: string | number
  format?: 'currency' | 'number' | 'percent'
}

interface SummaryCardsProps {
  cards: SummaryCardItem[]
  isLoading?: boolean
  className?: string
}

function formatValue(value: string | number, format?: SummaryCardItem['format']): string {
  if (typeof value === 'string') return value
  switch (format) {
    case 'currency':
      return new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(value)
    case 'percent':
      return `${value.toFixed(1)}%`
    case 'number':
    default:
      return new Intl.NumberFormat('es-MX').format(value)
  }
}

export function SummaryCards({ cards, isLoading, className }: SummaryCardsProps) {
  return (
    // `@container`: en una caja angosta (celular) van en renglones, con la cifra a la derecha, para que quepa cualquier monto.
    <div className={cn('@container', className)}>
      <div
        className="grid gap-3 @2xl:grid-cols-[repeat(var(--tarjetas),minmax(0,1fr))]"
        style={{ '--tarjetas': cards.length } as CSSProperties}
      >
        {cards.map((card) => (
          <div
            key={card.label}
            className="flex flex-row-reverse items-center justify-between gap-3 rounded-lg border border-input bg-card px-4 py-3 @2xl:block @2xl:p-4"
          >
            {isLoading ? (
              <>
                <Skeleton className="h-7 w-20 mb-1" />
                <Skeleton className="h-4 w-16" />
              </>
            ) : (
              <>
                <p className="text-2xl font-bold text-foreground tracking-tight">
                  {formatValue(card.value, card.format)}
                </p>
                <p className="text-xs text-muted-foreground mt-0.5">{card.label}</p>
              </>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}
