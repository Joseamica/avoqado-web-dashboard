import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'

import { LoadingButton } from '@/components/loading-button'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Form } from '@/components/ui/form'
import { NoCerrarMientras } from '@/components/ui/no-cerrar-mientras'
import { useToast } from '@/hooks/use-toast'
import discountService from '@/services/discount.service'
import type { CreateDiscountRequest, Discount } from '@/types/discount'
import { DiscountType, DiscountScope } from '@/types'

import { DiscountFormFields } from './DiscountFormFields'
import { rechazoJuntoALaCasilla } from './motivoNoEntraSolo'
import { useDiscountFormData } from '../hooks/useDiscountFormData'
import { vigenciaDelFormulario } from '../paraGuardar'
import { useVenueDateTime, zonaValida } from '@/utils/datetime'

/** El descuento nace para el cupón que se está creando, y con cupón no puede ponerse solo en la caja. */
const PARA_UN_CUPON = { hasActiveCoupon: true }

interface CreateDiscountDialogProps {
  venueId: string
  open: boolean
  onOpenChange: (open: boolean) => void
  onSuccess: (discount: Discount) => void
}

/**
 * Va FUERA de cualquier `<form>` y de cualquier lista desplegable. En React los eventos de una ventana suben a quien la contiene:
 * dentro del formulario del cupón, crear el descuento guardaba también el cupón; dentro de la lista, ésta tomaba lo tecleado
 * como búsqueda y se llevaba la ventana al cerrarse.
 */
export function CreateDiscountDialog({ venueId, open, onOpenChange, onSuccess }: CreateDiscountDialogProps) {
  const { t } = useTranslation('promotions')
  const { t: tCommon } = useTranslation()
  const { toast } = useToast()
  // D37: «Válido desde/hasta» son días del negocio, en su zona.
  const venueTimezone = zonaValida(useVenueDateTime().venueTimezone)
  const queryClient = useQueryClient()

  const { products, categoryOptions, customerGroupOptions, dayOptions, isLoading: _isLoading } = useDiscountFormData(venueId)

  const form = useForm<CreateDiscountRequest & { active: boolean }>({
    defaultValues: {
      name: '',
      description: '',
      type: 'PERCENTAGE' as DiscountType,
      value: 0,
      scope: 'ORDER' as DiscountScope,
      targetItemIds: [],
      targetCategoryIds: [],
      customerGroupId: '',
      autoApplyInPos: false,
      isAutomatic: false,
      priority: 0,
      minPurchaseAmount: undefined,
      maxDiscountAmount: undefined,
      maxTotalUses: undefined,
      maxUsesPerCustomer: undefined,
      validFrom: '',
      validUntil: '',
      daysOfWeek: [],
      timeFrom: '',
      timeUntil: '',
      buyQuantity: undefined,
      getQuantity: undefined,
      getDiscountPercent: 100,
      buyItemIds: [],
      getItemIds: [],
      requiresApproval: false,
      compReason: '',
      applyBeforeTax: true,
      isStackable: false,
      stackPriority: 0,
      active: true,
    },
  })

  // Reset form when dialog opens
  useEffect(() => {
    if (open) {
      form.reset()
    }
  }, [open, form])

  // D38 (21-nov): `isPending` apaga el botón un render tarde y un doble clic mandaba dos peticiones (dos descuentos iguales).
  // Candado síncrono; se suelta al terminar.
  const enVuelo = useRef(false)
  const mutation = useMutation({
    mutationFn: (data: CreateDiscountRequest & { active: boolean }) => discountService.createDiscount(venueId, data),
    onSuccess: data => {
      toast({
        title: t('discounts.toasts.createSuccess'),
      })
      queryClient.invalidateQueries({ queryKey: ['discounts', venueId] })
      onSuccess(data)
      onOpenChange(false)
    },
    onError: (error: any) => {
      toast({
        title: tCommon('common.error'),
        description: error.response?.data?.message || t('discounts.toasts.error'),
        variant: 'destructive',
      })
      rechazoJuntoALaCasilla(form, error)
    },
    onSettled: () => {
      enVuelo.current = false
    },
  })

  const onSubmit = (data: CreateDiscountRequest & { active: boolean }) => {
    if (enVuelo.current) return
    // Clean up data based on scope (same logic as DiscountForm)
    const cleanedData = { ...data }

    if (data.scope !== 'ITEM') cleanedData.targetItemIds = undefined
    if (data.scope !== 'CATEGORY') cleanedData.targetCategoryIds = undefined
    if (data.scope !== 'CUSTOMER_GROUP') cleanedData.customerGroupId = undefined
    if (data.scope !== 'QUANTITY') {
      cleanedData.buyQuantity = undefined
      cleanedData.getQuantity = undefined
      cleanedData.getDiscountPercent = undefined
      cleanedData.buyItemIds = undefined
      cleanedData.getItemIds = undefined
    }

    // Encargo 1afe04: «Requiere aprobación» vale para cortesía, % y monto fijo; el motivo de cortesía, sólo para cortesía.
    if (data.type !== 'COMP') cleanedData.compReason = undefined
    if (!['COMP', 'PERCENTAGE', 'FIXED_AMOUNT'].includes(data.type)) cleanedData.requiresApproval = undefined

    Object.assign(cleanedData, vigenciaDelFormulario(cleanedData, venueTimezone))
    if (!cleanedData.timeFrom) cleanedData.timeFrom = undefined
    if (!cleanedData.timeUntil) cleanedData.timeUntil = undefined
    if (!cleanedData.description) cleanedData.description = undefined

    if (cleanedData.daysOfWeek && cleanedData.daysOfWeek.length > 0) {
      cleanedData.daysOfWeek = cleanedData.daysOfWeek.map((d: any) => (typeof d === 'object' ? parseInt(d.value) : parseInt(d)))
    } else {
      cleanedData.daysOfWeek = undefined
    }

    if (cleanedData.targetItemIds && Array.isArray(cleanedData.targetItemIds)) {
      cleanedData.targetItemIds = cleanedData.targetItemIds.map((item: any) => (typeof item === 'object' ? item.value : item))
    }
    if (cleanedData.targetCategoryIds && Array.isArray(cleanedData.targetCategoryIds)) {
      cleanedData.targetCategoryIds = cleanedData.targetCategoryIds.map((item: any) => (typeof item === 'object' ? item.value : item))
    }
    if (cleanedData.buyItemIds && Array.isArray(cleanedData.buyItemIds)) {
      cleanedData.buyItemIds = cleanedData.buyItemIds.map((item: any) => (typeof item === 'object' ? item.value : item))
    }
    if (cleanedData.getItemIds && Array.isArray(cleanedData.getItemIds)) {
      cleanedData.getItemIds = cleanedData.getItemIds.map((item: any) => (typeof item === 'object' ? item.value : item))
    }

    enVuelo.current = true
    mutation.mutate(cleanedData)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
        <NoCerrarMientras guarda={mutation.isPending} />
        <DialogHeader>
          <DialogTitle>{t('discounts.create.title')}</DialogTitle>
          <DialogDescription>{t('discounts.create.subtitle')}</DialogDescription>
        </DialogHeader>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6 py-4">
            <DiscountFormFields
              form={form}
              products={products}
              categoryOptions={categoryOptions}
              customerGroupOptions={customerGroupOptions}
              dayOptions={dayOptions}
              guardado={PARA_UN_CUPON}
            />

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={mutation.isPending}>
                {tCommon('cancel')}
              </Button>
              <LoadingButton loading={mutation.isPending} type="submit">
                {t('discounts.actions.create')}
              </LoadingButton>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}
