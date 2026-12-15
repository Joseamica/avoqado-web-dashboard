import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Plus, X } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'
import { getRawMaterialPresentations } from '@/services/inventory.service'
import { cantidadQueLlego, cartonSugerido, conLaNota, cuentaDeLaBascula, leerCarton, type Pesada } from '../recepcionDelPanel'

interface Props {
  venueId: string
  rawMaterialId: string
  /** Unidad base del insumo: en ella se guarda el «Empaque vacío» de sus presentaciones. */
  unidadDelInsumo?: string | null
  /** Unidad del renglón (KILOGRAM…): la báscula, el cartón y lo que entra van en ella. */
  unidadDelRenglon: string
  /** Etiqueta de la unidad del PESO (kilos…); en un renglón en cajas, la de la báscula, no «Caja». */
  etiquetaDeUnidad: (cantidad: number) => string
  /** Lo que falta por recibir, en la unidad del renglón (en cajas, cajas). */
  pendiente: number
  /**
   * Renglón EN CAJAS («las cajas cuentan, los kilos pagan»): su presentación y los kilos estimados por caja. Las cajas llenan
   * «¿Cuántos llegaron?»; el peso pesado es lo que entra al inventario.
   */
  cajas?: { nombre: string; factor: number }
  onUsar: (resultado: { pesada: Pesada; neto: number; kilos: number }) => void
  /** Cerrar la báscula sin pasar el peso. */
  onCerrar: () => void
}

const numero = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 3 })

/**
 * «Pesar en báscula» (CEDIS fase 1, hz:8c61d087:D1). El ALMACENISTA teclea lo que marcó la báscula (una o varias pesadas), lo que
 * pesa TODO el cartón y lo que dice la nota del proveedor; entra lo menor entre la nota y la báscula menos el cartón. Lo que se ve es lo
 * que se guarda: en cajas, el cartón total sale ya calculado (cajas × empaque vacío) y se puede corregir; en kilos se escribe.
 */
export function PesarEnBascula({
  venueId,
  rawMaterialId,
  unidadDelInsumo,
  unidadDelRenglon,
  etiquetaDeUnidad,
  pendiente,
  cajas,
  onUsar,
  onCerrar,
}: Props) {
  const { t } = useTranslation('purchaseOrders')
  const [cajasTexto, setCajasTexto] = useState('')
  /** Lo que escribió quien pesa; `null` = sin tocar, se ve el sugerido. */
  const [cartonEscrito, setCartonEscrito] = useState<string | null>(null)
  const [pesadas, setPesadas] = useState<string[]>([''])
  const [nota, setNota] = useState('')

  const presentaciones = useQuery({
    queryKey: ['raw-material-presentations', venueId, rawMaterialId],
    queryFn: () => getRawMaterialPresentations(venueId, rawMaterialId),
    enabled: cajas !== undefined,
    refetchOnMount: 'always',
  })
  // Se sugiere sólo con lo leído al abrir la báscula, no con lo que el navegador tenía de antes (Codex r10 #4), y sólo si la presentación
  // sigue siendo la de la orden: mismo nombre y mismo contenido (Codex r11 N2). Si no, el cartón se escribe.
  const empaque =
    cajas && presentaciones.isSuccess && presentaciones.isFetchedAfterMount && unidadDelInsumo === unidadDelRenglon
      ? presentaciones.data.find(p => p.tareWeight != null && p.name === cajas.nombre && Number(p.factorToBase) === cajas.factor)
      : undefined
  const sugerido = empaque ? cartonSugerido(cajasTexto, empaque.tareWeight!) : null
  const buscandoCarton = cartonEscrito === null && presentaciones.isFetching && !presentaciones.isFetchedAfterMount
  const carton = cartonEscrito ?? sugerido ?? ''

  const cuantasCajas = /^\d+$/.test(cajasTexto.trim()) ? Number(cajasTexto.trim()) : 0
  const cuenta = cuentaDeLaBascula(pesadas, cajasTexto, carton)
  const conNota = cuenta && cuenta.neto > 0 ? conLaNota(cuenta.neto, nota) : null
  const entra = conNota?.entra ?? 0
  const contraNota = cuenta && conNota?.nota != null ? (Math.round(cuenta.neto * 1000) - Math.round(conNota.nota * 1000)) / 1000 : null
  // La orden nunca recibe de más (como Square): en cajas se comparan las cajas; en kilos, lo que entra.
  const diferencia = (Math.round(entra * 1000) - Math.round(pendiente * 1000)) / 1000
  const deMas = cajas ? cuantasCajas > pendiente : diferencia > 0
  // En cajas la nota es obligatoria: limita los kilos que entran (Codex r6 #1; el SERVIDOR también la exige).
  const usable = cuenta !== null && conNota !== null && !deMas && (!cajas || (cuantasCajas > 0 && conNota.nota != null))

  return (
    <div className="space-y-3 rounded-lg border border-input p-3" data-tour="po-receive-weigh">
      <p className="text-sm font-medium">{t('actions.weigh.title')}</p>
      {cajas && (
        <div className="space-y-1">
          <Label htmlFor="pesar-cajas" className="text-xs text-muted-foreground">
            {t('actions.weigh.boxes', { name: cajas.nombre })}
          </Label>
          <Input
            id="pesar-cajas"
            inputMode="numeric"
            autoComplete="off"
            value={cajasTexto}
            onChange={e => {
              setCajasTexto(e.target.value)
              // Con otras cajas, el cartón que se había corregido ya no es el de estas: se calcula (o se pide) otra vez.
              setCartonEscrito(null)
            }}
          />
          {cuantasCajas < 1 && (cajasTexto + pesadas.join('')).trim() !== '' && (
            <p className="text-xs text-destructive">{t('actions.weigh.boxesNeeded', { name: cajas.nombre })}</p>
          )}
          {deMas && (
            <p className="text-xs text-destructive">{t('actions.weigh.boxesMore', { name: cajas.nombre, pending: numero(pendiente) })}</p>
          )}
        </div>
      )}
      <div className="space-y-2">
        {pesadas.map((valor, i) => (
          <div key={i} className="space-y-1">
            <Label htmlFor={`pesar-bascula-${i}`} className="text-xs text-muted-foreground">
              {t('actions.weigh.scale', { n: i + 1, unit: etiquetaDeUnidad(2) })}
            </Label>
            <div className="flex items-center gap-2">
              <Input
                id={`pesar-bascula-${i}`}
                inputMode="decimal"
                autoComplete="off"
                value={valor}
                onChange={e => setPesadas(prev => prev.map((v, j) => (j === i ? e.target.value : v)))}
              />
              {pesadas.length > 1 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="cursor-pointer"
                  aria-label={t('actions.weigh.removeWeighing', { n: i + 1 })}
                  onClick={() => setPesadas(prev => prev.filter((_, j) => j !== i))}
                >
                  <X className="h-4 w-4" />
                </Button>
              )}
            </div>
            {valor.trim() === ''
              ? pesadas.length > 1 && <p className="text-xs text-destructive">{t('actions.weigh.scaleBlank')}</p>
              : cantidadQueLlego(valor) === null && <p className="text-xs text-destructive">{t('actions.weigh.scaleInvalid')}</p>}
          </div>
        ))}
        <Button type="button" variant="ghost" size="sm" className="cursor-pointer" onClick={() => setPesadas(prev => [...prev, ''])}>
          <Plus className="mr-1 h-4 w-4" />
          {t('actions.weigh.addWeighing')}
        </Button>
      </div>
      <div className="space-y-1">
        <Label htmlFor="pesar-carton" className="text-xs text-muted-foreground">
          {t('actions.weigh.carton', { unit: etiquetaDeUnidad(2) })}
        </Label>
        <Input
          id="pesar-carton"
          inputMode="decimal"
          autoComplete="off"
          value={carton}
          onChange={e => setCartonEscrito(e.target.value)}
          data-tour="po-receive-weigh-carton"
        />
        {buscandoCarton ? (
          <p className="text-xs text-muted-foreground">{t('actions.weigh.cartonLoading', { name: cajas?.nombre })}</p>
        ) : cartonEscrito === null && sugerido !== null ? (
          <p className="text-xs text-muted-foreground">
            {t('actions.weigh.cartonFrom', {
              cajas: cuantasCajas,
              vacio: Number(empaque!.tareWeight),
              unit: etiquetaDeUnidad(2),
              name: cajas!.nombre,
            })}
          </p>
        ) : (
          leerCarton(carton) === null && (
            <p className={cn('text-xs', carton.trim() === '' ? 'text-muted-foreground' : 'text-destructive')}>
              {t('actions.weigh.cartonNeeded')}
            </p>
          )
        )}
      </div>
      <div className="space-y-1">
        <Label htmlFor="pesar-nota" className="text-xs text-muted-foreground">
          {t('actions.weigh.note', { unit: etiquetaDeUnidad(2) })}
        </Label>
        <Input
          id="pesar-nota"
          inputMode="decimal"
          autoComplete="off"
          value={nota}
          onChange={e => setNota(e.target.value)}
          data-tour="po-receive-weigh-note"
        />
        <p className="text-xs text-muted-foreground">{t(cajas ? 'actions.weigh.noteHintBoxes' : 'actions.weigh.noteHint')}</p>
      </div>
      {cuenta && (
        <div className="space-y-1 rounded-md bg-muted/50 p-2 text-sm">
          <p>
            {t('actions.weigh.result', {
              bruto: numero(cuenta.pesada.bruto),
              vacio: numero(cuenta.pesada.empaqueVacio),
              neto: numero(cuenta.neto),
              unit: etiquetaDeUnidad(cuenta.neto),
            })}
          </p>
          {cuenta.neto <= 0 && <p className="text-xs text-destructive">{t('actions.weigh.cartonHeavier')}</p>}
          {cuenta.neto > 0 && conNota === null && <p className="text-xs text-destructive">{t('actions.weigh.noteInvalid')}</p>}
          {contraNota !== null && (
            <p className="text-xs text-muted-foreground">
              {contraNota === 0
                ? t('actions.weigh.noteExact')
                : t(contraNota > 0 ? 'actions.weigh.noteMore' : 'actions.weigh.noteLess', {
                    diff: numero(Math.abs(contraNota)),
                    unit: etiquetaDeUnidad(Math.abs(contraNota)),
                  })}
            </p>
          )}
          {!cajas && conNota !== null && (
            <p className={deMas ? 'text-xs text-destructive' : 'text-xs text-muted-foreground'}>
              {diferencia === 0
                ? t('actions.weigh.exact')
                : t(deMas ? 'actions.weigh.more' : 'actions.weigh.less', {
                    diff: numero(Math.abs(diferencia)),
                    pending: numero(pendiente),
                    unit: etiquetaDeUnidad(pendiente),
                  })}
            </p>
          )}
          {/* «Entran…» sólo cuando de verdad se puede usar (Codex r11 N5). Sólo kilos: el dinero lo dice la nota en papel (Codex r7). */}
          {usable && (
            <p className="text-xs font-medium" data-tour="po-receive-weigh-enters">
              {cajas
                ? t('actions.weigh.boxesEnter', {
                    kilos: numero(entra),
                    estimado: numero(Math.round(cuantasCajas * cajas.factor * 1000) / 1000),
                    unit: etiquetaDeUnidad(entra),
                  })
                : t('actions.weigh.enters', { entra: numero(entra), unit: etiquetaDeUnidad(entra) })}
            </p>
          )}
        </div>
      )}
      <Button
        type="button"
        variant="secondary"
        className="w-full"
        disabled={!usable}
        data-tour="po-receive-weigh-use"
        onClick={() =>
          cuenta &&
          conNota &&
          onUsar({
            pesada: { ...cuenta.pesada, ...(conNota.nota != null ? { nota: conNota.nota } : {}) },
            // En cajas, «¿Cuántos llegaron?» se llena con las cajas; los kilos viajan en la pesada.
            neto: cajas ? cuantasCajas : entra,
            kilos: entra,
          })
        }
      >
        {usable
          ? cajas
            ? t('actions.weigh.useBoxes', { cajas: cuantasCajas, name: cajas.nombre, kilos: numero(entra), unit: etiquetaDeUnidad(entra) })
            : t('actions.weigh.use', { neto: numero(entra), unit: etiquetaDeUnidad(entra) })
          : t('actions.weigh.useEmpty')}
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="w-full cursor-pointer"
        onClick={onCerrar}
        data-tour="po-receive-weigh-close"
      >
        {t('actions.weigh.close')}
      </Button>
    </div>
  )
}
