import { useTranslation } from 'react-i18next'
import { Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { AvisosDeCampo } from '@/pages/Settings/components/workOrders/borrador'
import { costoNuevo, MAX, type CostoEscrito, type PiezaEscrita } from './borrador'
import { CampoDeTexto } from './CampoDeTexto'

/** Lo que le cuesta al negocio y cuánto le gana. Sólo para quien puede ver costos; el cliente nunca lo ve. */
export function CostosForm({
  pieza,
  de,
  ganancia,
  onChange,
  avisos,
}: {
  pieza: PiezaEscrita
  /** `piece-<n>`: de quién son estos campos en `revisar`. */
  de: string
  /** La de los ajustes: con ella empieza el primer costo. */
  ganancia: number
  onChange: (cambio: Partial<PiezaEscrita>) => void
  avisos: AvisosDeCampo
}) {
  const { t } = useTranslation('workOrders')
  const { costs } = pieza
  const cambiar = (j: number, cambio: Partial<CostoEscrito>) =>
    onChange({ costs: costs.map((c, k) => (k === j ? { ...c, ...cambio } : c)) })
  const lleno = costs.length >= MAX.costos
  const campo = (j: number, llave: 'concept' | 'quantity' | 'unit' | 'unitCost' | 'extraPercent', etiqueta: string, className?: string) => (
    <CampoDeTexto
      campo={`${de}-cost-${j}-${llave}`}
      etiqueta={t(`quote.costs.${etiqueta}`)}
      valor={costs[j][llave]}
      onChange={valor => cambiar(j, { [llave]: valor })}
      avisos={avisos}
      decimal={llave !== 'concept' && llave !== 'unit'}
      className={className}
    />
  )

  return (
    <div className="flex flex-col gap-4 rounded-xl bg-muted/50 p-3 md:p-4">
      <div>
        <h4 className="text-sm font-semibold">{t('quote.costs.title')}</h4>
        <p className="text-sm text-muted-foreground">
          {t('quote.costs.hint')} {costs.length > 0 && t('quote.costs.extraHint')}
        </p>
      </div>
      {costs.map((costo, j) => {
        const nombre = t('quote.costs.name', { n: j + 1 })
        return (
          <div
            key={costo.id}
            role="group"
            aria-label={nombre}
            className="grid grid-cols-2 items-start gap-3 border-b border-input pb-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(8.5rem,1fr)_minmax(0,1fr)_auto]"
          >
            {campo(j, 'concept', 'concept', 'col-span-2 lg:col-span-1')}
            {campo(j, 'quantity', 'quantity')}
            {campo(j, 'unit', 'unit')}
            {campo(j, 'unitCost', 'unitCost')}
            {campo(j, 'extraPercent', 'extra')}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="col-span-2 cursor-pointer justify-self-end lg:col-span-1 lg:mt-7"
              onClick={() => onChange({ costs: costs.filter(c => c !== costo) })}
              aria-label={t('quote.remove', { name: costo.concept.trim() || nombre })}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        )
      })}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          variant="outline"
          disabled={lleno}
          onClick={() =>
            onChange({
              costs: [...costs, costoNuevo(t('quote.costs.unitDefault'))],
              markupPercent: pieza.markupPercent || String(ganancia),
            })
          }
          data-tour={`work-order-quote-${de}-cost-add`}
        >
          <Plus className="mr-1 h-4 w-4" />
          {t('quote.costs.add')}
        </Button>
        {lleno && <p className="text-sm text-muted-foreground">{t('quote.costs.full', { max: MAX.costos })}</p>}
      </div>
      {costs.length > 0 && (
        <CampoDeTexto
          campo={`${de}-markupPercent`}
          etiqueta={t('quote.costs.markup')}
          valor={pieza.markupPercent}
          onChange={markupPercent => onChange({ markupPercent })}
          avisos={avisos}
          decimal
          className="max-w-48"
        />
      )}
    </div>
  )
}
