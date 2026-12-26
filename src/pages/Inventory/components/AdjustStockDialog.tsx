import { useEffect, useMemo, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useToast } from '@/hooks/use-toast'
import { useUnitTranslation } from '@/hooks/use-unit-translation'
import { rawMaterialsApi, type RawMaterial, type AdjustStockDto } from '@/services/inventory.service'
import { Loader2, AlertCircle, AlertTriangle, Info } from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { MOVEMENT_TYPE_OPTIONS } from '@/lib/inventory-constants'
import { invalidateStockOverviewQueries } from '@/lib/queryKeys/inventory'
import { previewAfterWaste, type SelectableWasteReasonCode } from '@/lib/inventoryWaste'
import { quedoPendiente, useEnvioUnico } from '@/pages/Commissions/envioUnico'
import { avisoEnDuda } from '../ajusteEnDuda'
import { WasteReasonSelect } from './WasteReasonSelect'
import { useWasteSubmission } from './useWasteSubmission'

interface AdjustStockDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  rawMaterial: RawMaterial | null
}

type AdjustFormValues = AdjustStockDto & { wasteReason: SelectableWasteReasonCode | '' }

const EMPTY_FORM: AdjustFormValues = { type: 'ADJUSTMENT', quantity: undefined, reason: '', reference: '', wasteReason: '' }

/**
 * ¿Hay algo que registrar como merma? Una merma de 0 (o vacía, que llega como NaN) no es merma: el
 * servidor sólo manda al libro de merma una cantidad NEGATIVA, así que 0 caería al ajuste viejo sin
 * folio y la pantalla diría «Merma registrada» sin haber registrado nada. Sólo aplica a SPOILAGE.
 */
const hasWasteQuantity = (quantity: number | undefined) => Math.abs(quantity || 0) > 0

export function AdjustStockDialog({ open, onOpenChange, rawMaterial }: AdjustStockDialogProps) {
  const { t } = useTranslation('inventory')
  const { t: tCommon } = useTranslation('common')
  const { venueId } = useCurrentVenue()
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const { formatUnitWithQuantity } = useUnitTranslation()

  const target = useMemo(
    () => (rawMaterial ? { kind: 'ingredient' as const, id: rawMaterial.id, unit: rawMaterial.unit } : null),
    [rawMaterial],
  )
  // «Desperdicio» (SPOILAGE) es MERMA: folio estable y sin bloqueo por existencia (D4).
  const waste = useWasteSubmission({
    venueId,
    target,
    type: 'SPOILAGE',
    send: payload => rawMaterialsApi.adjustStock(venueId, rawMaterial!.id, payload),
    onSuccess: () => onOpenChange(false),
  })
  const { restart } = waste

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    watch,
    formState: { errors },
  } = useForm<AdjustFormValues>({ defaultValues: EMPTY_FORM })

  const adjustmentType = watch('type')
  const quantity = watch('quantity')
  const wasteReason = watch('wasteReason')
  const isWaste = adjustmentType === 'SPOILAGE'

  useEffect(() => {
    aperturaDelAjuste.current = open ? crypto.randomUUID() : ''
    setEnDuda(false)
    if (open) {
      reset(EMPTY_FORM)
      restart()
    }
  }, [open, reset, restart])

  // Todo lo que NO es merma lleva una llave por ajuste, como el de productos (hz:5b427945:D1): es de ESTA ventana abierta y de lo que
  // se guarda. Si la respuesta se pierde, volver a guardar lo mismo no entra dos veces; otra ventana es otro ajuste. El ingrediente
  // viaja con el envío: uno que quedó en pausa sin red no cae en el que se abrió después.
  const { enviar: enviarAjuste, enviando } = useEnvioUnico({ laDudaManda: true })
  const aperturaDelAjuste = useRef('')
  const [enDuda, setEnDuda] = useState(false)
  const releerExistencias = (id: string) => {
    if (venueId) invalidateStockOverviewQueries(queryClient, venueId, { kind: 'ingredient', id })
  }
  const adjustStockMutation = useMutation({
    mutationFn: ({ data, id, huella }: { data: AdjustStockDto; id: string; huella: string; apertura: string }) =>
      enviarAjuste(huella, paso =>
        paso('ajuste', async clave => {
          const respuesta = await rawMaterialsApi.adjustStock(venueId, id, data, clave)
          // Un 200 que no trae el ingrediente no es del SERVIDOR (la página de una red de invitados): sin confirmar, queda en duda.
          if (respuesta.data?.data?.id !== id) throw new Error('Respuesta sin el ingrediente ajustado')
          return respuesta
        }),
      ),
    onSuccess: (resultado, { id, apertura }) => {
      // Un segundo envío mientras el primero sigue en vuelo no hace nada (`useEnvioUnico`): no es un «guardado».
      if (resultado === undefined) return
      releerExistencias(id)
      toast({
        title: t('rawMaterials.messages.stockAdjusted'),
        variant: 'default',
      })
      if (aperturaDelAjuste.current !== apertura) return // ya se abrió otra: lo que se está capturando ahí no se toca
      onOpenChange(false)
      reset(EMPTY_FORM)
    },
    onError: (error: any, { id, huella, apertura }) => {
      // Un intento sin respuesta (o con 5xx) pudo entrar: se dice así, y que repetir lo mismo no lo suma dos veces.
      if (quedoPendiente(huella)) {
        const cerrada = aperturaDelAjuste.current !== apertura
        if (!cerrada) setEnDuda(true)
        releerExistencias(id)
        toast(avisoEnDuda(error, t, cerrada))
        return
      }
      toast({
        title: 'Error',
        description: error.response?.data?.message || 'Failed to adjust stock',
        variant: 'destructive',
      })
    },
  })

  const onSubmit = (values: AdjustFormValues) => {
    if (values.type === 'SPOILAGE') {
      if (!values.wasteReason || !hasWasteQuantity(values.quantity)) return
      waste.submit({
        quantity: values.quantity,
        reasonCode: values.wasteReason,
        note: values.reason ?? '',
        reference: values.reference ?? '',
      })
      return
    }
    const { wasteReason: _wasteReason, ...data } = values
    const { id } = rawMaterial!
    const apertura = aperturaDelAjuste.current
    adjustStockMutation.mutate({ data, id, apertura, huella: `ajuste:${apertura}:${venueId}:${id}:${JSON.stringify(data)}` })
  }

  if (!rawMaterial) return null

  const unit = rawMaterial.unit
  const currentStock = Number(rawMaterial.currentStock)
  const wastePreview = previewAfterWaste(currentStock, Math.abs(quantity || 0))
  const newStock = isWaste ? wastePreview.newStock : currentStock + (quantity || 0)
  // Un AJUSTE bajo cero sigue bloqueado (el servidor lo rechaza); la MERMA no (D4).
  const isNegativeStock = !isWaste && newStock < 0
  // Un «Uso» es costo de ventas: si sumara existencia, lo borraría. El SERVIDOR también lo rechaza (hz:77bc0e80:D41).
  const usageAddsStock = adjustmentType === 'USAGE' && quantity > 0
  // `enviando` y no `adjustStockMutation.isPending`: un segundo clic que no mandó nada la deja en «terminó» con el primero en camino.
  const isPending = enviando || waste.isPending
  const available = Math.max(0, currentStock)
  // Merma sin cantidad: el botón no se habilita. Si la persona ESCRIBIÓ 0, se le dice por qué.
  const wasteWithoutQuantity = isWaste && !hasWasteQuantity(quantity)
  const wasteQuantityIsZero = isWaste && quantity === 0

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('rawMaterials.adjustStock')}</DialogTitle>
          <DialogDescription>
            {rawMaterial.name} ({rawMaterial.sku})
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          {/* Mientras se guarda o no se sabe si entró, no se cambia nada: con otra cantidad sería otro ajuste, encima del primero. */}
          <fieldset disabled={enviando || enDuda} className="min-w-0 space-y-4">
            <div className="p-4 rounded-lg bg-muted border border-border">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-muted-foreground">{t('rawMaterials.fields.currentStock')}</p>
                  <p className="text-2xl font-bold text-foreground">
                    {currentStock.toFixed(2)} {formatUnitWithQuantity(currentStock, unit)}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-sm text-muted-foreground">{t('rawMaterials.movements.newStock')}</p>
                  <p className={`text-2xl font-bold ${isNegativeStock ? 'text-destructive' : 'text-foreground'}`}>
                    {newStock.toFixed(2)} {formatUnitWithQuantity(newStock, unit)}
                  </p>
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="adjustmentType">{t('rawMaterials.movements.type')} *</Label>
              {/* Con su `disabled`: Radix abre su menú con `pointerdown`, que un <fieldset disabled> no detiene. */}
              <Select
                name="adjustmentType"
                value={adjustmentType}
                disabled={enviando || enDuda}
                onValueChange={value => setValue('type', value as AdjustStockDto['type'])}
              >
                <SelectTrigger id="adjustmentType" data-tour="ingredient-adjust-type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {MOVEMENT_TYPE_OPTIONS.map(type => (
                    <SelectItem key={type.value} value={type.value}>
                      {t(`rawMaterials.movements.types.${type.value}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {isWaste && (
              <div className="space-y-2">
                <Label htmlFor="ingredientWasteReason">{t('waste.reason')} *</Label>
                <WasteReasonSelect
                  id="ingredientWasteReason"
                  value={wasteReason}
                  onChange={code => setValue('wasteReason', code, { shouldValidate: true })}
                />
              </div>
            )}

            <div className="space-y-2">
              <Label htmlFor="quantity">{isWaste ? t('waste.quantityWasted') : t('rawMaterials.movements.quantity')} *</Label>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  onClick={() => setValue('quantity', Number(((quantity || 0) - 1).toFixed(2)))}
                >
                  -
                </Button>
                <Input
                  id="quantity"
                  type="number"
                  step="0.01"
                  placeholder="0"
                  data-tour="ingredient-adjust-quantity"
                  {...register('quantity', { required: true, valueAsNumber: true })}
                  className="flex-1 text-center"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  onClick={() => setValue('quantity', Number(((quantity || 0) + 1).toFixed(2)))}
                >
                  +
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                {isWaste ? tCommon('subtract') : quantity > 0 ? tCommon('add') : quantity < 0 ? tCommon('subtract') : ''}{' '}
                {Math.abs(quantity || 0).toFixed(2)} {formatUnitWithQuantity(Math.abs(quantity || 0), unit)}
              </p>
              {errors.quantity && <p className="text-xs text-destructive">{t('validation.required')}</p>}
              {wasteQuantityIsZero && <p className="text-xs text-destructive">{t('waste.quantityMinimum')}</p>}
              {usageAddsStock && <p className="text-xs text-destructive">{t('validation.usageAddsStock')}</p>}
            </div>

            {isNegativeStock && (
              <Alert variant="destructive">
                <AlertCircle className="h-4 w-4" />
                <AlertDescription>{t('validation.negativeStockWarning')}</AlertDescription>
              </Alert>
            )}

            {isWaste && wastePreview.unrecorded > 0 && (
              <Alert>
                <Info className="h-4 w-4" />
                <AlertDescription>
                  {t('waste.unrecordedWarning', {
                    available: `${available} ${formatUnitWithQuantity(available, unit)}`,
                    unrecorded: `${wastePreview.unrecorded} ${formatUnitWithQuantity(wastePreview.unrecorded, unit)}`,
                  })}
                </AlertDescription>
              </Alert>
            )}

            {/* Con CUALQUIER tipo elegido: al reabrir, el formulario vuelve a «Ajuste», y la persona tiene
              que saber que la merma anterior pudo haber entrado antes de capturar otra cosa. */}
            {waste.ambiguous && (
              <Alert>
                <AlertTriangle className="h-4 w-4" />
                <AlertDescription>{t('waste.ambiguousHint')}</AlertDescription>
              </Alert>
            )}

            <div className="space-y-2">
              <Label htmlFor="reason">{isWaste ? t('waste.notes') : t('rawMaterials.movements.reason')}</Label>
              <Textarea
                id="reason"
                rows={2}
                {...register('reason')}
                placeholder={isWaste ? t('waste.notesPlaceholder') : t('rawMaterials.movements.reason')}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="reference">{t('rawMaterials.movements.reference')}</Label>
              <Input id="reference" {...register('reference')} placeholder={t('rawMaterials.movements.reference')} />
            </div>
          </fieldset>

          {enDuda && <p className="text-xs text-destructive">{t('rawMaterials.messages.stockAdjustEnDuda')}</p>}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={isPending}>
              {t('cancel')}
            </Button>
            <Button
              type="submit"
              disabled={isPending || isNegativeStock || usageAddsStock || (isWaste && !wasteReason) || wasteWithoutQuantity}
            >
              {isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t('save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
