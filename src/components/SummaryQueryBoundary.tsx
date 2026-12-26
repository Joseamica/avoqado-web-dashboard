import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'

interface SummaryQueryBoundaryProps {
  children: ReactNode
  isLoading?: boolean
  isError?: boolean
  message: string
  retryLabel: string
  onRetry?: () => void
  /** Ya se está pidiendo otra vez: el botón se apaga. */
  isRetrying?: boolean
  /** Otro botón junto a «Reintentar», para cuando pedir lo mismo no lo arregla. */
  otraSalida?: ReactNode
}

/** Evita presentar $0 como dato real cuando la consulta agregada no respondió. */
export function SummaryQueryBoundary({
  children,
  isLoading = false,
  isError = false,
  message,
  retryLabel,
  onRetry,
  isRetrying = false,
  otraSalida,
}: SummaryQueryBoundaryProps) {
  if (isLoading) {
    return (
      <div aria-label="Cargando resumen" className="mb-4 space-y-3">
        <Skeleton className="h-9 w-full rounded-lg" />
        <div className="grid grid-cols-3 gap-3">
          <Skeleton className="h-24 rounded-lg" />
          <Skeleton className="h-24 rounded-lg" />
          <Skeleton className="h-24 rounded-lg" />
        </div>
      </div>
    )
  }

  if (isError) {
    return (
      <div role="alert" className="mb-4 flex items-center justify-end gap-3 rounded-lg border border-destructive/30 bg-destructive/10 p-4">
        <p className="mr-auto text-sm text-destructive">{message}</p>
        {onRetry && (
          <Button type="button" variant="outline" size="sm" disabled={isRetrying} onClick={onRetry}>
            {retryLabel}
          </Button>
        )}
        {otraSalida}
      </div>
    )
  }

  return <>{children}</>
}
