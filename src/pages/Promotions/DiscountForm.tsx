import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { useNavigate, useParams } from 'react-router-dom'

import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { detalleNoCargo } from '@/lib/falloDeCarga'
import { LoadingButton } from '@/components/loading-button'
import { LoadingScreen } from '@/components/spinner'
import { Button } from '@/components/ui/button'
import { Form } from '@/components/ui/form'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useToast } from '@/hooks/use-toast'
import discountService from '@/services/discount.service'
import type { CreateDiscountRequest, DiscountScope, DiscountType } from '@/types/discount'

import { DiscountFormFields } from './components/DiscountFormFields'
import { rechazoJuntoALaCasilla } from './components/motivoNoEntraSolo'
import { useDiscountFormData } from './hooks/useDiscountFormData'
import { vigenciaDelFormulario, vigenciaParaFormulario } from './paraGuardar'
import { useVenueDateTime, zonaValida } from '@/utils/datetime'

export default function DiscountForm() {
  const { t } = useTranslation('promotions')
  const { t: tCommon } = useTranslation()
  const { venueId } = useCurrentVenue()
  const { discountId } = useParams()
  const navigate = useNavigate()
  const { toast } = useToast()
  const queryClient = useQueryClient()
  // D37: «Válido desde/hasta» son días del negocio, en su zona (la ruta …/discounts/create sigue usando este formulario).
  const venueTimezone = zonaValida(useVenueDateTime().venueTimezone)

  const isEditing = !!discountId

  // Fetch existing discount if editing
  const discountQuery = useQuery({
    queryKey: ['discount', venueId, discountId],
    queryFn: () => discountService.getDiscount(venueId, discountId!),
    enabled: isEditing,
  })
  const { data: existingDiscount, isLoading: isLoadingDiscount } = discountQuery

  // Fetch form data options
  const { products, categoryOptions, customerGroupOptions, dayOptions, isLoading: isLoadingOptions } = useDiscountFormData(venueId)

  // Form setup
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

  // Populate form with existing data
  useEffect(() => {
    if (existingDiscount) {
      form.reset({
        name: existingDiscount.name,
        description: existingDiscount.description || '',
        type: existingDiscount.type,
        value: existingDiscount.value,
        scope: existingDiscount.scope,
        targetItemIds: existingDiscount.targetItemIds || [],
        targetCategoryIds: existingDiscount.targetCategoryIds || [],
        customerGroupId: existingDiscount.customerGroupId || '',
        autoApplyInPos: existingDiscount.autoApplyInPos,
        isAutomatic: existingDiscount.isAutomatic,
        priority: existingDiscount.priority,
        minPurchaseAmount: existingDiscount.minPurchaseAmount,
        maxDiscountAmount: existingDiscount.maxDiscountAmount,
        maxTotalUses: existingDiscount.maxTotalUses,
        maxUsesPerCustomer: existingDiscount.maxUsesPerCustomer,
        validFrom: vigenciaParaFormulario(existingDiscount.validFrom, venueTimezone),
        validUntil: vigenciaParaFormulario(existingDiscount.validUntil, venueTimezone),
        daysOfWeek: existingDiscount.daysOfWeek || [],
        timeFrom: existingDiscount.timeFrom || '',
        timeUntil: existingDiscount.timeUntil || '',
        buyQuantity: existingDiscount.buyQuantity,
        getQuantity: existingDiscount.getQuantity,
        getDiscountPercent: existingDiscount.getDiscountPercent || 100,
        buyItemIds: existingDiscount.buyItemIds || [],
        getItemIds: existingDiscount.getItemIds || [],
        requiresApproval: existingDiscount.requiresApproval || false,
        compReason: existingDiscount.compReason || '',
        applyBeforeTax: existingDiscount.applyBeforeTax,
        isStackable: existingDiscount.isStackable,
        stackPriority: existingDiscount.stackPriority,
        active: existingDiscount.active,
      })
    }
  }, [existingDiscount, form, venueTimezone])

  // D38 (21-nov): `isPending` apaga el botón un render tarde y un doble clic mandaba dos peticiones (dos descuentos iguales,
  // o dos ediciones). Candado síncrono; se suelta al terminar.
  const enVuelo = useRef(false)

  // Create/Update mutation
  const mutation = useMutation({
    mutationFn: async (data: CreateDiscountRequest & { active: boolean }) => {
      if (isEditing) {
        const prende = (['autoApplyInPos', 'active'] as const).some(campo => data[campo] && !existingDiscount?.[campo])
        return discountService.updateDiscount(venueId, discountId!, {
          ...data,
          ...vigenciaDelFormulario(data, venueTimezone, existingDiscount),
          ...(prende && { expectedFingerprint: existingDiscount?.fingerprint }),
        })
      }
      return discountService.createDiscount(venueId, { ...data, ...vigenciaDelFormulario(data, venueTimezone) })
    },
    onSuccess: () => {
      toast({
        title: isEditing ? t('discounts.toasts.updateSuccess') : t('discounts.toasts.createSuccess'),
      })
      queryClient.invalidateQueries({ queryKey: ['discounts', venueId] })
      navigate('..')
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

  // Handle form submit
  const onSubmit = (data: CreateDiscountRequest & { active: boolean }) => {
    if (enVuelo.current) return
    // Clean up data based on scope
    const cleanedData = { ...data, cajaSeApagoPor: undefined } // el aviso de `DondeSePoneSolo` es de la pantalla

    // Only keep relevant target fields based on scope
    if (data.scope !== 'ITEM') {
      cleanedData.targetItemIds = undefined
    }
    if (data.scope !== 'CATEGORY') {
      cleanedData.targetCategoryIds = undefined
    }
    if (data.scope !== 'CUSTOMER_GROUP') {
      cleanedData.customerGroupId = undefined
    }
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

    // Convert empty strings to undefined for optional fields
    if (!cleanedData.validFrom) cleanedData.validFrom = undefined
    if (!cleanedData.validUntil) cleanedData.validUntil = undefined
    if (!cleanedData.timeFrom) cleanedData.timeFrom = undefined
    if (!cleanedData.timeUntil) cleanedData.timeUntil = undefined
    if (!cleanedData.description) cleanedData.description = undefined

    // Convert daysOfWeek to numbers
    if (cleanedData.daysOfWeek && cleanedData.daysOfWeek.length > 0) {
      cleanedData.daysOfWeek = cleanedData.daysOfWeek.map((d: any) => (typeof d === 'object' ? parseInt(d.value) : parseInt(d)))
    } else {
      cleanedData.daysOfWeek = undefined
    }

    // Convert MultipleSelector values to arrays of IDs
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

  if (isLoadingDiscount || isLoadingOptions) {
    return <LoadingScreen message="Cargando descuentos" />
  }

  // Editando, sin el descuento el formulario saldría de fábrica y guardar le borraría reglas, productos y vigencia.
  if (isEditing && existingDiscount === undefined) {
    return (
      <div className="p-6">
        {detalleNoCargo(discountQuery) ? <AvisoDeCarga query={discountQuery} hayDatos={false} /> : <p className="text-sm text-muted-foreground">{t('discounts.detail.notFound')}</p>}
      </div>
    )
  }

  return (
    <div className="bg-background text-foreground">
      {/* Header */}
      <div className="sticky z-10 flex flex-row justify-between w-full px-4 py-3 mb-4 bg-background border-b-2 top-14">
        <div className="space-x-4 flex-row-center">
          <button type="button" onClick={() => navigate('..')} className="cursor-pointer bg-transparent">
            <ArrowLeft />
          </button>
          <span className="font-medium">{form.watch('name') || (isEditing ? t('discounts.edit.title') : t('discounts.create.title'))}</span>
        </div>
        <div className="space-x-3 flex-row-center">
          <Button
            variant={form.watch('active') ? 'default' : 'secondary'}
            size="sm"
            onClick={() => form.setValue('active', !form.getValues('active'))}
          >
            {form.watch('active') ? t('discounts.status.active') : t('discounts.status.inactive')}
          </Button>
          <LoadingButton loading={mutation.isPending} onClick={form.handleSubmit(onSubmit)} variant="default">
            {mutation.isPending ? tCommon('saving') : t('discounts.actions.save')}
          </LoadingButton>
        </div>
      </div>

      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="px-4 pb-8 space-y-6 max-w-4xl">
          <AvisoDeCarga query={discountQuery} hayDatos />
          <DiscountFormFields
            form={form}
            products={products}
            categoryOptions={categoryOptions}
            customerGroupOptions={customerGroupOptions}
            dayOptions={dayOptions}
            guardado={existingDiscount}
          />
        </form>
      </Form>
    </div>
  )
}
