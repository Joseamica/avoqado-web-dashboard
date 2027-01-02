import { useEffect, useId, type ReactNode } from 'react'
import { useWatch, type UseFormReturn } from 'react-hook-form'
import { useTranslation } from 'react-i18next'

import { FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'
import type { Discount } from '@/types/discount'

import { CajasQueYaLoHacen } from './CajasQueYaLoHacen'
import { motivoNoEntraSolo, type MotivoNoEntraSolo } from './motivoNoEntraSolo'

export interface DondeSePoneSoloProps {
  form: UseFormReturn<any>
  /** Lo elegido en los otros pasos del asistente (cada paso es su propio formulario). */
  otrosPasos?: object
  /** Lo que el SERVIDOR sabe del descuento y no se edita aquí: su cupón, sus clientes, su grupo, su cantidad mínima. */
  guardado?: Partial<Discount>
}

/** Uno apagado puede seguir marcado: entra solo cuando lo prendan. */
const impideLaCaja = (motivo: MotivoNoEntraSolo | null) => motivo !== null && motivo !== 'APAGADO'

/** hz:3d4be3d8:D3: el dueño elige si el descuento se pone solo en la caja, en la tienda en línea, en las dos o en ninguna. */
export function DondeSePoneSolo({ form, otrosPasos, guardado }: DondeSePoneSoloProps) {
  const { t } = useTranslation('promotions')
  const id = useId()
  const valores: Record<string, any> = { ...useWatch({ control: form.control }), ...otrosPasos }

  // A uno de alcance «Grupo de clientes», cambiarle el alcance le quita el grupo (sin cambiarlo, el motivo ya es ALCANCE). En los demás
  // el grupo guardado se queda.
  const customerGroupId = guardado?.scope === 'CUSTOMER_GROUP' ? null : guardado?.customerGroupId
  const motivo = motivoNoEntraSolo({ ...guardado, ...valores, customerGroupId })
  // El SERVIDOR no guarda «Caja» prendida en uno que no puede. Si lo guardado ya la trae y esta lista dice que no, la vieja es la lista (una
  // pestaña abierta desde antes) y ya no decide: lo que de verdad no se pueda lo rechaza él, junto a la casilla (hz:2eb4740a:D14). El cupón y
  // los clientes sí cambian por fuera del descuento.
  const listaVieja =
    guardado?.autoApplyInPos === true &&
    !guardado.hasActiveCoupon &&
    !guardado.hasAssignedCustomers &&
    impideLaCaja(motivoNoEntraSolo(guardado))
  const impide = impideLaCaja(motivo) && !listaVieja
  const enTodos = valores.scope === 'ITEM' && !valores.targetItemIds?.length

  // Si una edición ya no lo permite, se apaga de verdad: al deshacerla no se vuelve a marcar sola, y queda dicho por qué hasta que toquen
  // la casilla («0.5» pasa por «0» y la apagaba sin que se viera). Va entre los valores del formulario, para que siga ahí al volver de otro
  // paso, y no entre sus errores, que cada intento de guardar borra. Es de la pantalla: quien guarda no lo manda.
  const sobra = impide && valores.autoApplyInPos === true
  useEffect(() => {
    if (!sobra) return
    form.setValue('autoApplyInPos', false, { shouldDirty: true })
    form.setValue('cajaSeApagoPor', motivo)
    form.clearErrors('autoApplyInPos')
  }, [sobra, motivo, form])

  const casilla = (name: 'autoApplyInPos' | 'isAutomatic', explicacion: ReactNode, apagada = false, debajo?: ReactNode) => (
    <FormField
      control={form.control}
      name={name}
      render={({ field }) => (
        <FormItem className="flex items-start justify-between gap-4 space-y-0 rounded-lg border border-input p-4">
          <div className="min-w-0 space-y-1">
            <FormLabel>{t(`discounts.form.fields.${name}`)}</FormLabel>
            <FormDescription aria-live="polite" className={cn(apagada && 'text-foreground')}>
              {explicacion}
            </FormDescription>
            <FormMessage />
            {debajo}
          </div>
          <FormControl>
            <Switch
              checked={field.value && !apagada}
              disabled={apagada}
              onCheckedChange={valor => {
                form.clearErrors(name) // el rechazo del SERVIDOR era por lo que había
                if (name === 'autoApplyInPos') form.setValue('cajaSeApagoPor', undefined)
                field.onChange(valor)
              }}
            />
          </FormControl>
        </FormItem>
      )}
    />
  )

  return (
    <div
      role="group"
      aria-labelledby={`${id}-titulo`}
      aria-describedby={`${id}-ayuda`}
      className="space-y-3"
      data-tour="discount-auto-apply"
    >
      <div className="space-y-1">
        <p id={`${id}-titulo`} className="text-sm font-medium">
          {t('discounts.form.autoApply.title')}
        </p>
        <p id={`${id}-ayuda`} className="text-sm text-muted-foreground">
          {t('discounts.form.autoApply.help')}
        </p>
      </div>
      {/* Sin el campo, el SERVIDOR todavía no lo conoce: ofrecerlo sería prometer algo que no guarda. */}
      {valores.autoApplyInPos !== undefined &&
        casilla(
          'autoApplyInPos',
          impide ? (
            t(`discounts.form.autoApply.reasons.${motivo}`)
          ) : (
            <>
              {t('discounts.form.hints.autoApplyInPos')}
              {enTodos && ` ${t('discounts.form.autoApply.allProducts')}`}{' '}
              {valores.cajaSeApagoPor && (
                <span className="block pt-1 font-medium text-foreground">
                  {t('discounts.form.autoApply.turnedOff', { reason: t(`discounts.form.autoApply.reasons.${valores.cajaSeApagoPor}`) })}
                </span>
              )}
            </>
          ),
          impide,
          // La región ya está antes de que llegue la respuesta: así el lector de pantalla la anuncia.
          <div aria-live="polite">{valores.autoApplyInPos === true && !impideLaCaja(motivo) && <CajasQueYaLoHacen />}</div>,
        )}
      {casilla('isAutomatic', t('discounts.form.hints.automatic'))}
    </div>
  )
}
