import { TriangleAlert } from 'lucide-react'

import { Skeleton } from '@/components/ui/skeleton'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { Cambio } from '@/lib/cambioDeCifra'
import { cn } from '@/lib/utils'

export function TrendBadge({
  value,
  tooltipLabel,
  ndLabel,
  nuevoLabel,
  sinCambioLabel,
  neutral = false,
  sinDato = false,
  esperando = false,
  flecha,
}: {
  /** hz:117e7d39:D8: de `cambioDeCifra`: `'nuevo'` si antes era 0, `null` si llegó sin ese dato. */
  value: Cambio
  tooltipLabel: string
  ndLabel: string
  nuevoLabel: string
  /** Lo mismo que antes: «Sin cambios», igual que las tarjetas de «Gráficas (Home)» (Codex r3 #5 de D8). */
  sinCambioLabel: string
  /** Más descuentos o más devoluciones no es «bueno» ni «malo»: sin verde ni rojo. */
  neutral?: boolean
  /** Sin el dato de hoy, o sin el periodo anterior leído (cargando, caído o reintentando), no hay insignia. */
  sinDato?: boolean
  /** Se vuelven a pedir los números: pulso gris en lugar de la flecha (founder «A», hz:117e7d39:D8). */
  esperando?: boolean
  /** El panel de varios negocios: «▲ 5.9 %» en vez de «+5.9%», y sólo lo que baja lleva color. Son las palabras del lector de pantalla. */
  flecha?: { sube: string; baja: string }
}) {
  if (esperando) return <Skeleton data-testid="flecha-esperando" className="h-6 w-14 shrink-0 rounded-full" />
  if (sinDato) return null
  if (value === null) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="inline-flex shrink-0 cursor-help items-center gap-1 rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground">
            <TriangleAlert className="h-3 w-3" />
            {ndLabel}
          </span>
        </TooltipTrigger>
        <TooltipContent side="top" className="max-w-[220px] text-center">
          {tooltipLabel}
        </TooltipContent>
      </Tooltip>
    )
  }

  const sube = value === 'nuevo' || value > 0
  if (flecha && typeof value === 'number' && value !== 0) {
    const cifra = `${Math.abs(value).toLocaleString('es-MX', { maximumFractionDigits: 10 })} %`
    return (
      <span
        className={cn(
          'inline-flex shrink-0 items-center whitespace-nowrap rounded-full bg-muted px-2.5 py-1 text-xs font-medium tabular-nums',
          neutral ? 'text-muted-foreground' : !sube && 'bg-destructive/10 text-destructive',
        )}
      >
        <span aria-hidden>{`${sube ? '▲' : '▼'} ${cifra}`}</span>
        <span className="sr-only">{`${sube ? flecha.sube : flecha.baja} ${cifra}`}</span>
      </span>
    )
  }

  const colorClass =
    neutral || value === 0 ? 'text-muted-foreground' : !sube ? 'text-destructive' : !flecha && 'text-emerald-600 dark:text-emerald-400'

  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-muted px-2.5 py-1 text-xs font-medium">
      <span className={cn(colorClass)}>
        {value === 'nuevo' ? nuevoLabel : value === 0 ? sinCambioLabel : value > 0 ? `+${value}%` : `${value}%`}
      </span>
    </span>
  )
}
