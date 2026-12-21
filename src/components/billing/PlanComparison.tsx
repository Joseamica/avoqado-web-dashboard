/**
 * «Ver todo lo que incluye cada plan»: la lista completa, por categoría, debajo de las tarjetas.
 * Cerrada por default para que la elección de plan siga siendo simple; las palomitas salen del
 * catálogo (ver `config/plan-comparison.ts`), nunca de texto escrito a mano.
 */
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, ChevronDown, Minus } from 'lucide-react'

import { cn } from '@/lib/utils'
import type { TierId } from '@/config/plan-catalog'
import {
  TIERS_COMPARADOS,
  comparacionConNombres,
  nombreDeFila,
  valorDeCelda,
  valorEnElPlan,
  type FilaDeComparacion,
  type PlanDeComparacion,
  type ValorDeCelda,
} from '@/config/plan-comparison'
import { listasDelEditor, useNombresDelPlan, usePlanDeFuncion, usePlanOffer } from '@/hooks/usePlanOffer'

interface PlanComparisonProps {
  /** Plan elegido en este momento: su columna se resalta. */
  selectedTier?: TierId
  defaultOpen?: boolean
  /** El alta nunca enseña Gratis: sin su columna, y «común a todos» se calcula sólo entre Pro y Premium. */
  ocultarGratis?: boolean
  /** Siempre desplegada y sin el botón de ocultar (el diálogo del alta: ocultarla dejaba el diálogo vacío). */
  siempreAbierta?: boolean
  /** Planes libres D2-6: los planes del alta, en su orden; una columna por plan con SUS funciones. Sin ellos, Gratis/Pro/Premium. */
  planes?: PlanDeComparacion[]
}

type Columna = { key: string; nombre: string; valor: (fila: FilaDeComparacion) => ValorDeCelda; usuarios?: number | null }

// Clases literales (no armadas con el número): Tailwind sólo genera las que ve escritas completas.
const REJILLA: Record<number, string> = {
  1: 'grid grid-cols-[minmax(0,1fr)_repeat(1,minmax(3.25rem,5.5rem))] sm:grid-cols-[minmax(0,1fr)_repeat(1,7rem)]',
  2: 'grid grid-cols-[minmax(0,1fr)_repeat(2,minmax(3.25rem,5.5rem))] sm:grid-cols-[minmax(0,1fr)_repeat(2,7rem)]',
  3: 'grid grid-cols-[minmax(0,1fr)_repeat(3,minmax(3.25rem,5.5rem))] sm:grid-cols-[minmax(0,1fr)_repeat(3,7rem)]',
  4: 'grid grid-cols-[minmax(0,1fr)_repeat(4,minmax(3.25rem,5.5rem))] sm:grid-cols-[minmax(0,1fr)_repeat(4,7rem)]',
  5: 'grid grid-cols-[minmax(0,1fr)_repeat(5,minmax(3rem,5rem))] sm:grid-cols-[minmax(0,1fr)_repeat(5,6.5rem)]',
  6: 'grid grid-cols-[minmax(0,1fr)_repeat(6,minmax(2.75rem,4.5rem))] sm:grid-cols-[minmax(0,1fr)_repeat(6,6rem)]',
}

export function PlanComparison({
  selectedTier,
  defaultOpen = false,
  ocultarGratis = false,
  siempreAbierta = false,
  planes,
}: PlanComparisonProps) {
  const { t, i18n } = useTranslation('billing')
  const tierName = useNombresDelPlan()
  // Las palomitas y las filas salen de las listas del SERVIDOR; sin ellas, del mapa de hoy.
  const tierDe = usePlanDeFuncion()
  const tabla = comparacionConNombres(listasDelEditor(usePlanOffer())?.nombres)
  const nombre = (fila: Parameters<typeof nombreDeFila>[0]) => nombreDeFila(fila, t, i18n?.resolvedLanguage ?? i18n?.language)
  const [desplegada, setDesplegada] = useState(defaultOpen)
  const abierta = siempreAbierta || desplegada
  const panelId = useId()
  const tiers = ocultarGratis ? TIERS_COMPARADOS.filter(tier => tier !== 'FREE') : TIERS_COMPARADOS
  // Codex D2 plan r2 #7: con `planes` (aunque venga vacía) mandan ellos; el SERVIDOR vende hasta 20, así que no se cortan.
  const cols: Columna[] = planes
    ? planes.map(p => ({ key: p.id, nombre: p.nombre, valor: f => valorEnElPlan(f, p), usuarios: p.usuarios }))
    : tiers.map(tier => ({ key: tier, nombre: tierName(tier), valor: f => valorDeCelda(f, tier, tierDe) }))
  // Hasta 6, las clases de siempre; más, la rejilla en línea con su ancho mínimo y la tabla se desplaza a lo ancho.
  const columnas = REJILLA[cols.length] ?? 'grid'
  const rejillaAncha =
    cols.length > 6
      ? { gridTemplateColumns: `minmax(12rem,1fr) repeat(${cols.length}, 5.5rem)`, minWidth: `${12 + cols.length * 5.5}rem` }
      : undefined
  const esComun = (f: FilaDeComparacion) => cols.every(c => c.valor(f) === true)
  const nadieLaTrae = (f: FilaDeComparacion) => cols.every(c => c.valor(f) === false)

  // Lo que todos los planes tienen igual no ayuda a elegir: va en una sola línea arriba y la tabla
  // sólo enseña lo que CAMBIA de un plan a otro (la lista completa era demasiado larga).
  const comunes = tabla.flatMap(c => c.rows.filter(esComun))
  const categorias = tabla.map(c => ({ ...c, rows: c.rows.filter(f => !esComun(f) && !nadieLaTrae(f)) })).filter(c => c.rows.length > 0)

  const celda = (valor: ValorDeCelda, usuarios?: number | null) =>
    valor === true ? (
      <Check className="h-4 w-4 text-foreground" aria-label={t('plan.compare.included', { defaultValue: 'Incluido' })} />
    ) : valor === false ? (
      <Minus className="h-4 w-4 text-muted-foreground/50" aria-label={t('plan.compare.notIncluded', { defaultValue: 'No incluido' })} />
    ) : (
      <span className="text-xs font-medium">{t(`plan.compare.values.${valor}`, { count: usuarios ?? undefined })}</span>
    )

  if (cols.length === 0) return null

  return (
    <section className="mx-auto w-full max-w-[880px]">
      {!siempreAbierta && (
        <button
          type="button"
          aria-expanded={abierta}
          aria-controls={panelId}
          data-tour="plan-compare-toggle"
          onClick={() => setDesplegada(v => !v)}
          className="mx-auto flex cursor-pointer items-center gap-2 rounded-full px-4 py-2 text-sm font-medium text-muted-foreground transition-colors duration-150 hover:bg-muted/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {abierta
            ? t('plan.compare.hide', { defaultValue: 'Ocultar la comparación' })
            : t('plan.compare.show', { defaultValue: 'Ver todo lo que incluye cada plan' })}
          <ChevronDown className={cn('h-4 w-4 transition-transform duration-200 ease-out', abierta && 'rotate-180')} aria-hidden="true" />
        </button>
      )}

      {abierta && comunes.length > 0 && (
        <p className="mt-4 text-center text-sm text-muted-foreground">
          {t('plan.compare.allPlansInclude', {
            defaultValue: 'Todos los planes incluyen: {{list}}.',
            list: comunes.map(nombre).join(', '),
          })}
        </p>
      )}

      {abierta && (
        <div
          id={panelId}
          role="table"
          aria-label={t('plan.compare.title', { defaultValue: 'Comparación de planes' })}
          className="mt-4 overflow-x-auto rounded-2xl border border-input"
        >
          <div role="row" style={rejillaAncha} className={cn(columnas, 'border-b border-input bg-background')}>
            <div role="columnheader" className="px-4 py-3" />
            {cols.map(col => (
              <div
                key={col.key}
                role="columnheader"
                className={cn(
                  'flex items-center justify-center px-2 py-3 text-center text-sm font-semibold transition-colors duration-150',
                  selectedTier === col.key && 'bg-muted/60',
                )}
              >
                {col.nombre}
              </div>
            ))}
          </div>

          {categorias.map(categoria => (
            <div key={categoria.key} role="rowgroup">
              <div
                role="row"
                style={rejillaAncha && { minWidth: rejillaAncha.minWidth }}
                className="border-b border-input bg-muted/30 px-4 py-2"
              >
                <span role="rowheader" className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {t(`plan.compare.categories.${categoria.key}`)}
                </span>
              </div>
              {categoria.rows.map(fila => (
                <div key={fila.key} role="row" style={rejillaAncha} className={cn(columnas, 'border-b border-input/60 last:border-b-0')}>
                  <div role="rowheader" className="px-4 py-2 text-sm">
                    {nombre(fila)}
                  </div>
                  {cols.map(col => (
                    <div
                      key={col.key}
                      role="cell"
                      data-testid={`compare-${fila.key}-${col.key}`}
                      className={cn('flex items-center justify-center px-2 py-2', selectedTier === col.key && 'bg-muted/60')}
                    >
                      {celda(col.valor(fila), col.usuarios)}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
