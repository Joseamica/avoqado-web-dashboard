import { cn } from '@/lib/utils'
import type { LayoutConfig } from '@/pages/Menu/Services/ClassLayoutEditor'

/** Al tocar un lugar libre: lo marca o lo suelta. Con una persona cambia de uno a otro; con varias, hasta completar. */
export function alTocarLugar(marcados: string[], id: string, personas: number): string[] {
  if (marcados.includes(id)) return marcados.filter(x => x !== id)
  if (personas === 1) return [id]
  return marcados.length < personas ? [...marcados, id] : marcados
}

/** El mapa de una clase para elegir lugar: en gris los ocupados, marcados los elegidos. */
export function MapaParaElegir({
  layout,
  ocupados,
  marcados,
  onTocar,
}: {
  layout: LayoutConfig
  ocupados: Set<string>
  marcados: string[]
  onTocar: (id: string) => void
}) {
  return (
    <div className="mx-auto grid max-w-xs gap-1" style={{ gridTemplateColumns: `repeat(${layout.cols}, minmax(0, 1fr))` }}>
      {Array.from({ length: layout.rows }).map((_, row) =>
        Array.from({ length: layout.cols }).map((_, col) => {
          const spot = layout.spots.find(x => x.row === row && x.col === col)
          if (!spot || !spot.enabled) return <div key={`${row}-${col}`} aria-hidden className="aspect-square" />
          const marcado = marcados.includes(spot.id)
          return (
            <button
              key={spot.id}
              type="button"
              aria-pressed={marcado}
              aria-label={spot.label}
              disabled={ocupados.has(spot.id)}
              onClick={() => onTocar(spot.id)}
              className={cn(
                'flex aspect-square cursor-pointer items-center justify-center rounded-md border border-input bg-background text-[10px] font-medium tabular-nums disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground',
                marcado && 'border-primary bg-primary text-primary-foreground',
              )}
            >
              {spot.label}
            </button>
          )
        }),
      )}
    </div>
  )
}
