import { useTranslation } from 'react-i18next'
import { Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { AvisosDeCampo } from '@/pages/Settings/components/workOrders/borrador'
import type { AjustesVista, TasaDeEncargo } from '@/types/workOrder'
import { Currency } from '@/utils/currency'
import { leerImporte, leerNumero } from '@/utils/leerNumero'
import {
  conDato,
  conPrecioFijo,
  cuentasDe,
  datosDe,
  MAX,
  renglonNuevo,
  type FotoEscrita,
  type PiezaEscrita,
  type RenglonEscrito,
} from './borrador'
import { totalDe } from './calculo'
import { CampoDeTexto } from './CampoDeTexto'
import { CostosForm } from './CostosForm'
import { FotosDePieza } from './FotosDePieza'

/** Una pieza del encargo: qué es, sus datos, lo que cuesta, lo que se cobra y sus fotos. */
export function PiezaForm({
  pieza,
  n,
  nombre,
  ajustes,
  tasa,
  veCostos,
  costosPorVer,
  avisos,
  ocupado,
  onChange,
  onQuitar,
  onQuitarFoto,
  onReintentar,
}: {
  pieza: PiezaEscrita
  /** Su lugar, desde 0: `piece-<n>` en `revisar`. */
  n: number
  /** «Pieza 1», con la palabra del negocio. */
  nombre: string
  ajustes: AjustesVista
  tasa: TasaDeEncargo
  veCostos: boolean
  /** Ya los puede ver, pero la ficha que se abrió no los trae. */
  costosPorVer: boolean
  avisos: AvisosDeCampo
  /** Ahora no se puede guardar: «Reintentar» se apaga con lo mismo que los botones. */
  ocupado: boolean
  onChange: (cambio: (pieza: PiezaEscrita) => PiezaEscrita) => void
  /** Sin él, es la única. */
  onQuitar?: () => void
  onQuitarFoto: (foto: FotoEscrita) => void
  onReintentar: () => void
}) {
  const { t } = useTranslation('workOrders')
  const de = `piece-${n}`
  const { lines } = pieza
  const { calculado, llena, precios, ganancia } = cuentasDe(pieza, tasa, veCostos)
  const poner = (cambio: Partial<PiezaEscrita>) => onChange(p => ({ ...p, ...cambio }))
  const renglon = (j: number, cambio: Partial<RenglonEscrito>) => poner({ lines: lines.map((l, k) => (k === j ? { ...l, ...cambio } : l)) })
  const lleno = lines.length >= MAX.renglones

  return (
    <section aria-label={nombre} className="flex flex-col gap-6 rounded-2xl border border-input bg-card p-4 md:p-6">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-base font-semibold">{nombre}</h3>
        {onQuitar && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="cursor-pointer"
            onClick={onQuitar}
            aria-label={t('quote.remove', { name: nombre })}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        )}
      </div>

      <CampoDeTexto
        campo={`${de}-title`}
        etiqueta={t('quote.piece.name')}
        valor={pieza.title}
        onChange={title => poner({ title })}
        avisos={avisos}
      />

      <div className="grid gap-4 empty:hidden sm:grid-cols-2">
        {datosDe(pieza, ajustes).map(dato => (
          <CampoDeTexto
            key={dato.key}
            campo={`${de}-field-${dato.key}`}
            etiqueta={dato.label}
            junto={dato.visibleToCustomer && <span className="text-xs leading-none text-muted-foreground">{t('quote.piece.visible')}</span>}
            valor={dato.value}
            onChange={value => onChange(p => conDato(p, { ...dato, value }))}
            avisos={avisos}
            ayuda={
              dato.deHoy && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-muted-foreground">
                  <span>
                    {t(`quote.piece.${dato.deHoy.visibleToCustomer ? 'fieldChangedVisible' : 'fieldChangedPrivate'}`, {
                      label: dato.deHoy.label,
                    })}
                  </span>
                  <Button type="button" variant="outline" size="sm" onClick={() => onChange(p => conDato(p, { ...dato, ...dato.deHoy }))}>
                    {t('quote.piece.fieldUpdate')}
                  </Button>
                </div>
              )
            }
          />
        ))}
        {avisos.texto(`${de}-fields`)}
      </div>

      {costosPorVer && <p className="text-sm text-muted-foreground">{t('quote.costs.reopen')}</p>}
      {veCostos && (
        <CostosForm
          pieza={pieza}
          de={de}
          ganancia={ajustes.markupPercent ?? 0}
          onChange={cambio =>
            onChange(p => {
              const nueva = { ...p, ...cambio, costosTocados: true }
              // Si con el que se quitó se va también el cálculo, el precio que se veía se queda escrito.
              const sinCalculo = nueva.costs.length < p.costs.length && !cuentasDe(nueva, tasa, veCostos).calculado
              return sinCalculo ? { ...nueva, lines: conPrecioFijo(p, tasa).lines } : nueva
            })
          }
          avisos={avisos}
        />
      )}

      <div className="flex flex-col gap-4">
        <div>
          <h4 className="text-sm font-semibold">{t('quote.lines.title')}</h4>
          <p className="text-sm text-muted-foreground">
            {t(tasa === 'IVA_16' || tasa === 'IVA_8' ? 'quote.lines.hint' : 'quote.lines.hintNoTax')}
          </p>
        </div>
        {lines.map((linea, j) => {
          const suNombre = t('quote.lines.name', { n: j + 1 })
          const [quantity, unitPrice] = [leerNumero(linea.quantity), leerImporte(precios[j])]
          const porUnidad = !!quantity && quantity !== 1
          return (
            <div
              key={linea.id}
              role="group"
              aria-label={suNombre}
              className="grid grid-cols-2 items-start gap-3 sm:grid-cols-[minmax(0,3fr)_minmax(0,1fr)_minmax(0,1.5fr)] sm:has-[>button]:grid-cols-[minmax(0,3fr)_minmax(0,1fr)_minmax(0,1.5fr)_auto]"
            >
              <CampoDeTexto
                campo={`${de}-line-${j}-concept`}
                etiqueta={t('quote.lines.concept')}
                valor={linea.concept}
                onChange={concept => renglon(j, { concept })}
                avisos={avisos}
                className="col-span-2 sm:col-span-1"
              />
              <CampoDeTexto
                campo={`${de}-line-${j}-quantity`}
                etiqueta={t('quote.lines.quantity')}
                valor={linea.quantity}
                onChange={quantity => renglon(j, { quantity })}
                avisos={avisos}
                decimal
              />
              <CampoDeTexto
                campo={`${de}-line-${j}-unitPrice`}
                etiqueta={t(porUnidad ? 'quote.lines.unitPrice' : 'quote.lines.price')}
                valor={precios[j]}
                onChange={unitPrice => renglon(j, { unitPrice })}
                avisos={avisos}
                decimal
                ayuda={
                  porUnidad &&
                  unitPrice !== null && (
                    <p className="text-sm text-muted-foreground">
                      {t('quote.lines.amount', {
                        quantity: quantity.toLocaleString('es-MX', { maximumFractionDigits: 4 }),
                        price: Currency(unitPrice),
                        amount: Currency(totalDe([{ quantity, unitPrice }])),
                      })}
                    </p>
                  )
                }
              />
              {lines.length > 1 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="col-span-2 cursor-pointer justify-self-end sm:col-span-1 sm:mt-7"
                  onClick={() => poner({ lines: lines.filter(l => l !== linea) })}
                  aria-label={t('quote.remove', { name: linea.concept.trim() || suNombre })}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              )}
            </div>
          )
        })}
        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="button"
            variant="outline"
            disabled={lleno}
            // Con dos renglones el cálculo ya no llena ninguno: el precio que se veía se queda escrito.
            onClick={() => poner({ lines: [...lines.map((l, j) => ({ ...l, unitPrice: precios[j] })), renglonNuevo('')] })}
            data-tour={`work-order-quote-${de}-line-add`}
          >
            <Plus className="mr-1 h-4 w-4" />
            {t('quote.lines.add')}
          </Button>
          {lleno && <p className="text-sm text-muted-foreground">{t('quote.lines.full', { max: MAX.renglones })}</p>}
        </div>
        {(calculado || ganancia) && (
          <div className="flex flex-col gap-1 text-sm">
            {calculado && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <p className="font-medium">{t('quote.calculated.price', { price: Currency(calculado) })}</p>
                {llena && lines[0].unitPrice !== null ? (
                  <Button type="button" variant="outline" size="sm" onClick={() => renglon(0, { unitPrice: null })}>
                    {t('quote.calculated.use')}
                  </Button>
                ) : (
                  <p className="text-muted-foreground">{t(llena ? 'quote.calculated.filled' : 'quote.calculated.reference')}</p>
                )}
              </div>
            )}
            {ganancia &&
              (ganancia.pesos < 0 ? (
                <p className="text-destructive">{t('quote.costs.loss', { amount: Currency(-ganancia.pesos) })}</p>
              ) : (
                <p>
                  {t(ganancia.porcentaje === null ? 'quote.costs.profitOnly' : 'quote.costs.profit', {
                    amount: Currency(ganancia.pesos),
                    percent: ganancia.porcentaje,
                  })}
                </p>
              ))}
          </div>
        )}
      </div>

      <FotosDePieza
        fotos={pieza.photos}
        onChange={cambio => onChange(p => ({ ...p, photos: cambio(p.photos) }))}
        onQuitarSubida={onQuitarFoto}
        onReintentar={onReintentar}
        ocupado={ocupado}
        de={de}
      />
    </section>
  )
}
