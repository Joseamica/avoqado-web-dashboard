import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Plus, RefreshCw } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { useNavigate, useParams } from 'react-router-dom'

import { LoadingButton } from '@/components/loading-button'
import { LoadingScreen } from '@/components/spinner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useToast } from '@/hooks/use-toast'
import couponService from '@/services/coupon.service'
import { limiteParaGuardar, soloLoQueCambio, vigenciaDelFormulario, vigenciaParaFormulario } from './paraGuardar'
import { useVenueDateTime, zonaValida } from '@/utils/datetime'
import discountService from '@/services/discount.service'
import type { CreateCouponRequest, Discount } from '@/types/discount'

import { CreateDiscountDialog } from './components/CreateDiscountDialog'

// Generate random code
function generateRandomCode(length: number = 8): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789' // Excluding similar chars: I, O, 0, 1
  let result = ''
  for (let i = 0; i < length; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length))
  }
  return result
}

export default function CouponForm() {
  const { t } = useTranslation('promotions')
  const { t: tCommon } = useTranslation()
  const { venueId } = useCurrentVenue()
  const { couponId } = useParams()
  const navigate = useNavigate()
  const { toast } = useToast()
  const queryClient = useQueryClient()
  // D37: «Válido desde/hasta» son días del negocio, en su zona.
  const venueTimezone = zonaValida(useVenueDateTime().venueTimezone)

  const isEditing = !!couponId

  // Fetch existing coupon if editing
  const { data: existingCoupon, isLoading: isLoadingCoupon } = useQuery({
    queryKey: ['coupon', venueId, couponId],
    queryFn: () => couponService.getCoupon(venueId, couponId!),
    enabled: isEditing,
  })

  // Fetch discounts for selector
  const { data: discountsData, isLoading: isLoadingDiscounts } = useQuery({
    queryKey: ['discounts', venueId, 'all'],
    queryFn: () => discountService.getDiscounts(venueId, { pageSize: 100, active: true }),
    enabled: !!venueId,
  })

  // La lista trae sólo descuentos activos y tarda en refrescarse: se le agrega el elegido que no trae (el que se acaba de crear
  // aquí o el del cupón que se edita). Radix avisa un valor vacío, que nadie puede elegir, cuando el elegido no está entre sus
  // opciones: por eso `onValueChange` lo ignora.
  const [recienCreado, setRecienCreado] = useState<Discount | null>(null)
  const [listaAbierta, setListaAbierta] = useState(false)
  const [creandoDescuento, setCreandoDescuento] = useState(false)
  const deLaLista = discountsData?.data || []
  const elegido = recienCreado ?? existingCoupon?.discount
  const discounts = elegido && !deLaLista.some(d => d.id === elegido.id) ? [elegido, ...deLaLista] : deLaLista

  // Form setup
  const form = useForm<CreateCouponRequest & { active: boolean }>({
    defaultValues: {
      discountId: '',
      code: generateRandomCode(),
      maxUses: undefined,
      maxUsesPerCustomer: undefined,
      minPurchaseAmount: undefined,
      validFrom: '',
      validUntil: '',
      active: true,
    },
  })

  // Populate form with existing data
  useEffect(() => {
    if (existingCoupon) {
      form.reset({
        discountId: existingCoupon.discountId,
        code: existingCoupon.code,
        maxUses: existingCoupon.maxUses,
        maxUsesPerCustomer: existingCoupon.maxUsesPerCustomer,
        minPurchaseAmount: existingCoupon.minPurchaseAmount,
        validFrom: vigenciaParaFormulario(existingCoupon.validFrom, venueTimezone),
        validUntil: vigenciaParaFormulario(existingCoupon.validUntil, venueTimezone),
        active: existingCoupon.active,
      })
    }
  }, [existingCoupon, form, venueTimezone])

  // D38 (21-nov): `isPending` apaga el botón un render tarde y un doble clic mandaba dos peticiones (el segundo POST de un
  // cupón chocaba con el código único y salía un error aunque el cupón sí se creó). Candado síncrono; se suelta al terminar.
  const enVuelo = useRef(false)

  // Create/Update mutation
  const mutation = useMutation({
    mutationFn: async (data: CreateCouponRequest & { active: boolean }) => {
      if (isEditing) {
        // For update, exclude discountId as it can't be changed
        const { discountId, ...updateData } = data
        // D14: vaciar un límite al editar lo vuelve ilimitado (null). Sólo se manda lo que cambió frente a lo abierto, para no
        // pisar lo que otra persona guardó en medio (Codex D14 v2 r1 #1).
        // D37: las fechas, aparte: va sólo la que la persona cambió, ya en el día del negocio (`vigenciaDelFormulario`).
        return couponService.updateCoupon(venueId, couponId!, {
          ...soloLoQueCambio(
            {
              ...updateData,
              maxUses: limiteParaGuardar(updateData.maxUses, true),
              maxUsesPerCustomer: limiteParaGuardar(updateData.maxUsesPerCustomer, true),
            },
            existingCoupon,
          ),
          ...vigenciaDelFormulario(updateData, venueTimezone, existingCoupon),
        })
      }
      return couponService.createCoupon(venueId, { ...data, ...vigenciaDelFormulario(data, venueTimezone) })
    },
    onSuccess: () => {
      toast({
        title: isEditing ? t('coupons.toasts.updateSuccess') : t('coupons.toasts.createSuccess'),
      })
      queryClient.invalidateQueries({ queryKey: ['coupons', venueId] })
      navigate('..')
    },
    onError: (error: any) => {
      toast({
        title: tCommon('common.error'),
        description: error.response?.data?.message || t('coupons.toasts.error'),
        variant: 'destructive',
      })
    },
    onSettled: () => {
      enVuelo.current = false
    },
  })

  // Handle form submit
  const onSubmit = (data: CreateCouponRequest & { active: boolean }) => {
    if (enVuelo.current) return
    // Clean up empty values
    const cleanedData = { ...data }
    if (!cleanedData.validFrom) cleanedData.validFrom = undefined
    if (!cleanedData.validUntil) cleanedData.validUntil = undefined

    enVuelo.current = true
    mutation.mutate(cleanedData)
  }

  // Handle auto-generate code
  const handleGenerateCode = () => {
    form.setValue('code', generateRandomCode())
  }

  if (isLoadingCoupon || isLoadingDiscounts) {
    return <LoadingScreen message="Cargando cúpones" />
  }

  return (
    <div className="bg-background text-foreground">
      {/* Header */}
      <div className="sticky z-10 flex flex-row justify-between w-full px-4 py-3 mb-4 bg-background border-b-2 top-14">
        <div className="space-x-4 flex-row-center">
          <button type="button" onClick={() => navigate('..')} className="cursor-pointer bg-transparent">
            <ArrowLeft />
          </button>
          <span className="font-medium">{form.watch('code') || (isEditing ? t('coupons.edit.title') : t('coupons.create.title'))}</span>
        </div>
        <div className="space-x-3 flex-row-center">
          <Button
            variant={form.watch('active') ? 'default' : 'secondary'}
            size="sm"
            onClick={() => form.setValue('active', !form.getValues('active'))}
          >
            {form.watch('active') ? t('coupons.status.active') : t('coupons.status.inactive')}
          </Button>
          <LoadingButton loading={mutation.isPending} onClick={form.handleSubmit(onSubmit)} variant="default">
            {mutation.isPending ? tCommon('saving') : t('coupons.actions.save')}
          </LoadingButton>
        </div>
      </div>

      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="px-4 pb-8 space-y-6 max-w-2xl">
          <Card>
            <CardHeader>
              <CardTitle>{isEditing ? t('coupons.edit.title') : t('coupons.create.title')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {/* Parent Discount */}
              <FormField
                control={form.control}
                name="discountId"
                rules={{ required: { value: true, message: t('coupons.form.validation.discountRequired') } }}
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('coupons.form.fields.discount')}</FormLabel>
                    <Select
                      open={listaAbierta}
                      onOpenChange={setListaAbierta}
                      onValueChange={id => id && field.onChange(id)}
                      value={field.value}
                      disabled={isEditing}
                    >
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue placeholder={t('coupons.form.placeholders.discount')} />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {discounts.length === 0 ? (
                          <SelectItem value="no-discounts" disabled>
                            {t('coupons.form.noDiscounts')}
                          </SelectItem>
                        ) : (
                          discounts.map(discount => (
                            <SelectItem key={discount.id} value={discount.id}>
                              <div>
                                <div>{discount.name}</div>
                                <div data-select-detail className="text-xs text-muted-foreground">
                                  {discount.type === 'PERCENTAGE' && `${discount.value}%`}
                                  {discount.type === 'FIXED_AMOUNT' && `$${discount.value}`}
                                  {discount.type === 'COMP' && '100%'}
                                </div>
                              </div>
                            </SelectItem>
                          ))
                        )}
                        <SelectSeparator />
                        <div className="p-1">
                          <Button
                            type="button"
                            variant="ghost"
                            className="w-full justify-start font-normal"
                            onClick={() => {
                              setListaAbierta(false)
                              setCreandoDescuento(true)
                            }}
                          >
                            <Plus className="mr-2 h-4 w-4" />
                            {t('discounts.create.title')}
                          </Button>
                        </div>
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {/* Coupon Code */}
              <FormField
                control={form.control}
                name="code"
                rules={{
                  required: { value: true, message: t('coupons.form.validation.codeRequired') },
                  minLength: { value: 3, message: t('coupons.form.validation.codeMin') },
                  maxLength: { value: 30, message: t('coupons.form.validation.codeMax') },
                  pattern: {
                    value: /^[A-Za-z0-9_-]+$/,
                    message: t('coupons.form.validation.codeFormat'),
                  },
                }}
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('coupons.form.fields.code')}</FormLabel>
                    <div className="flex gap-2">
                      <FormControl>
                        <Input
                          placeholder={t('coupons.form.placeholders.code')}
                          {...field}
                          onChange={e => field.onChange(e.target.value.toUpperCase())}
                          className="font-mono"
                        />
                      </FormControl>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        onClick={handleGenerateCode}
                        title={t('coupons.form.hints.autoGenerate')}
                      >
                        <RefreshCw className="h-4 w-4" />
                      </Button>
                    </div>
                    <FormDescription>{t('coupons.form.hints.codeUnique')}</FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {/* Usage Limits */}
              <div className="grid grid-cols-2 gap-4">
                <FormField
                  control={form.control}
                  name="maxUses"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('coupons.form.fields.maxUses')}</FormLabel>
                      <FormControl>
                        <Input
                          type="number"
                          min={0}
                          placeholder={t('coupons.form.placeholders.maxUses')}
                          {...field}
                          value={field.value ?? ''}
                          onChange={e => field.onChange(e.target.value ? parseInt(e.target.value) : undefined)}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="maxUsesPerCustomer"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('coupons.form.fields.maxUsesPerCustomer')}</FormLabel>
                      <FormControl>
                        <Input
                          type="number"
                          min={0}
                          placeholder={t('coupons.form.placeholders.maxUsesPerCustomer')}
                          {...field}
                          value={field.value ?? ''}
                          onChange={e => field.onChange(e.target.value ? parseInt(e.target.value) : undefined)}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              {/* Minimum Purchase */}
              <FormField
                control={form.control}
                name="minPurchaseAmount"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('coupons.form.fields.minPurchaseAmount')}</FormLabel>
                    <FormControl>
                      <Input
                        type="number"
                        min={0}
                        step="0.01"
                        placeholder={t('coupons.form.placeholders.minPurchaseAmount')}
                        {...field}
                        value={field.value ?? ''}
                        onChange={e => field.onChange(e.target.value ? parseFloat(e.target.value) : undefined)}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {/* Validity Period */}
              <div className="grid grid-cols-2 gap-4">
                <FormField
                  control={form.control}
                  name="validFrom"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('coupons.form.fields.validFrom')}</FormLabel>
                      <FormControl>
                        <Input type="date" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="validUntil"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('coupons.form.fields.validUntil')}</FormLabel>
                      <FormControl>
                        <Input type="date" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
            </CardContent>
          </Card>
        </form>
      </Form>

      <CreateDiscountDialog
        venueId={venueId}
        open={creandoDescuento}
        onOpenChange={setCreandoDescuento}
        onSuccess={discount => {
          setRecienCreado(discount)
          form.setValue('discountId', discount.id, { shouldValidate: true })
        }}
      />
    </div>
  )
}
