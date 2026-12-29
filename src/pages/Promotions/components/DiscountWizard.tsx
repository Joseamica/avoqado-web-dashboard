import { useState, useEffect, useRef } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { useMutation, useQueryClient } from '@tanstack/react-query'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Form } from '@/components/ui/form'
import { Progress } from '@/components/ui/progress'
import { useToast } from '@/hooks/use-toast'
import discountService from '@/services/discount.service'
import type { CreateDiscountRequest, Discount, DiscountScope, DiscountType, UpdateDiscountRequest } from '@/types/discount'

import { ChevronLeft, ChevronRight, Check, Loader2 } from 'lucide-react'

import { useDiscountFormData } from '../hooks/useDiscountFormData'
import {
  categoriasParaGuardar,
  descuentoQueCambio,
  limiteParaGuardar,
  vigenciaDelDescuento,
  vigenciaDelFormulario,
  vigenciaParaFormulario,
} from '../paraGuardar'
import { useVenueDateTime, zonaValida } from '@/utils/datetime'
import { rechazoJuntoALaCasilla } from './motivoNoEntraSolo'
import { WizardStep1BasicInfo } from './wizard-steps/WizardStep1BasicInfo'
import { WizardStep2Scope } from './wizard-steps/WizardStep2Scope'
import { WizardStep3Rules } from './wizard-steps/WizardStep3Rules'
import { WizardStep4Advanced } from './wizard-steps/WizardStep4Advanced'

interface DiscountWizardProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  venueId: string
  editDiscount?: Discount // NEW: Pass existing discount for edit mode
  onSuccess?: (discountId: string) => void
}

type WizardStep = 1 | 2 | 3 | 4
const TOTAL_STEPS = 4

/** A quién, cuánto, cuándo y cuál gana (las fechas van aparte). El alcance, con sus datos: «Grupo» sin su grupo rebaja cualquier cuenta. */
const REGLA = [
  'type',
  'value',
  'scope',
  'targetItemIds',
  'targetCategoryIds',
  'customerGroupId',
  'buyQuantity',
  'getQuantity',
  'getDiscountPercent',
  'buyItemIds',
  'getItemIds',
  'daysOfWeek',
  'timeFrom',
  'timeUntil',
  'priority',
] as const

// Step 1: Basic Info
interface Step1FormData {
  name: string
  description: string
  type: DiscountType
  value: number | null // null = lo vació; sólo una cortesía sigue así
}

// Step 2: Scope & Targets
interface Step2FormData {
  scope: DiscountScope
  targetItemIds: any[]
  targetCategoryIds: any[]
  customerGroupId: string
  buyQuantity?: number
  getQuantity?: number
  getDiscountPercent?: number
  buyItemIds: any[]
  getItemIds: any[]
}

// Step 3: Rules & Time
interface Step3FormData {
  // null = la persona vació el campo (con undefined, react-hook-form vuelve a enseñar el valor guardado).
  minPurchaseAmount?: number | null
  maxDiscountAmount?: number | null
  maxTotalUses?: number | null
  maxUsesPerCustomer?: number | null
  validFrom: string
  validUntil: string
  daysOfWeek: any[]
  timeFrom: string
  timeUntil: string
}

// Step 4: Advanced
interface Step4FormData {
  autoApplyInPos?: boolean
  isAutomatic: boolean
  priority: number
  isStackable: boolean
  applyBeforeTax: boolean
  requiresApproval: boolean
  compReason: string
  active: boolean
}

export function DiscountWizard({ open, onOpenChange, venueId, editDiscount, onSuccess }: DiscountWizardProps) {
  const { t } = useTranslation('promotions')
  const { t: tCommon } = useTranslation()
  const { toast } = useToast()
  const queryClient = useQueryClient()
  // D37: «Válido desde/hasta» son días del negocio, en su zona.
  const venueTimezone = zonaValida(useVenueDateTime().venueTimezone)

  // Determine if we're in edit mode
  const isEditMode = !!editDiscount

  const [currentStep, setCurrentStep] = useState<WizardStep>(1)

  // Store wizard data in state (only submit on final step)
  const [step1Data, setStep1Data] = useState<Step1FormData | null>(null)
  const [step2Data, setStep2Data] = useState<Step2FormData | null>(null)
  const [step3Data, setStep3Data] = useState<Step3FormData | null>(null)

  const { products, categoryOptions, customerGroupOptions, dayOptions } = useDiscountFormData(venueId)

  // Step 1 Form
  const step1Form = useForm<Step1FormData>({
    defaultValues: {
      name: '',
      description: '',
      type: 'PERCENTAGE' as DiscountType,
      value: undefined,
    },
  })

  // Step 2 Form
  const step2Form = useForm<Step2FormData>({
    defaultValues: {
      scope: 'ORDER' as DiscountScope,
      targetItemIds: [],
      targetCategoryIds: [],
      customerGroupId: '',
      buyQuantity: 1,
      getQuantity: 1,
      getDiscountPercent: 100,
      buyItemIds: [],
      getItemIds: [],
    },
  })

  // Step 3 Form
  const step3Form = useForm<Step3FormData>({
    defaultValues: {
      minPurchaseAmount: undefined,
      maxDiscountAmount: undefined,
      maxTotalUses: undefined,
      maxUsesPerCustomer: undefined,
      validFrom: '',
      validUntil: '',
      daysOfWeek: [],
      timeFrom: '',
      timeUntil: '',
    },
  })

  // Step 4 Form
  const step4Form = useForm<Step4FormData>({
    defaultValues: {
      autoApplyInPos: false,
      isAutomatic: false,
      priority: 0,
      isStackable: false,
      applyBeforeTax: true,
      requiresApproval: false,
      compReason: '',
      active: true,
    },
  })

  // Reset wizard when dialog opens or populate with edit data
  useEffect(() => {
    if (open) {
      setCurrentStep(1)
      setStep1Data(null)
      setStep2Data(null)
      setStep3Data(null)

      if (editDiscount) {
        // Populate forms with existing discount data for edit mode
        step1Form.reset({
          name: editDiscount.name,
          description: editDiscount.description || '',
          type: editDiscount.type,
          value: editDiscount.value,
        })

        step2Form.reset({
          scope: editDiscount.scope,
          targetItemIds: editDiscount.targetItemIds || [],
          targetCategoryIds: editDiscount.targetCategoryIds || [],
          customerGroupId: editDiscount.customerGroupId || '',
          buyQuantity: editDiscount.buyQuantity || 1,
          getQuantity: editDiscount.getQuantity || 1,
          getDiscountPercent: editDiscount.getDiscountPercent || 100,
          buyItemIds: editDiscount.buyItemIds || [],
          getItemIds: editDiscount.getItemIds || [],
        })

        step3Form.reset({
          minPurchaseAmount: editDiscount.minPurchaseAmount,
          maxDiscountAmount: editDiscount.maxDiscountAmount,
          maxTotalUses: editDiscount.maxTotalUses,
          maxUsesPerCustomer: editDiscount.maxUsesPerCustomer,
          // D37: la caja de fecha recibe el día del negocio (antes recibía el instante completo y salía vacía).
          validFrom: vigenciaParaFormulario(editDiscount.validFrom, venueTimezone),
          validUntil: vigenciaParaFormulario(editDiscount.validUntil, venueTimezone),
          daysOfWeek: editDiscount.daysOfWeek?.map(d => d.toString()) || [],
          timeFrom: editDiscount.timeFrom || '',
          timeUntil: editDiscount.timeUntil || '',
        })

        step4Form.reset({
          autoApplyInPos: editDiscount.autoApplyInPos,
          isAutomatic: editDiscount.isAutomatic,
          priority: editDiscount.priority,
          isStackable: editDiscount.isStackable,
          applyBeforeTax: editDiscount.applyBeforeTax,
          requiresApproval: editDiscount.requiresApproval || false,
          compReason: editDiscount.compReason || '',
          active: editDiscount.active,
        })
      } else {
        // Reset to defaults for create mode
        step1Form.reset()
        step2Form.reset()
        step3Form.reset()
        step4Form.reset()
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- form refs are stable from useForm
  }, [open, editDiscount, venueTimezone])

  // D38 (21-nov): `isPending` apaga el botón un render tarde y un doble clic en el último paso mandaba dos peticiones (dos
  // descuentos iguales). Candado síncrono para crear y editar; se suelta al terminar.
  const enVuelo = useRef(false)
  const soltar = () => {
    enVuelo.current = false
  }

  // Create discount mutation
  const createDiscountMutation = useMutation({
    mutationFn: (data: CreateDiscountRequest & { active: boolean }) => discountService.createDiscount(venueId, data),
    onSuccess: data => {
      toast({
        title: t('discounts.toasts.createSuccess'),
      })
      queryClient.invalidateQueries({ queryKey: ['discounts', venueId] })
      onSuccess?.(data.id)
      onOpenChange(false)
    },
    onError: (error: any) => {
      toast({
        title: tCommon('common.error'),
        description: error.response?.data?.message || t('discounts.toasts.error'),
        variant: 'destructive',
      })
      rechazoJuntoALaCasilla(step4Form, error)
    },
    onSettled: soltar,
  })

  // Update discount mutation (for edit mode)
  const updateDiscountMutation = useMutation({
    mutationFn: (data: UpdateDiscountRequest) =>
      discountService.updateDiscount(venueId, editDiscount!.id, data),
    onSuccess: data => {
      toast({
        title: t('discounts.toasts.updateSuccess'),
      })
      queryClient.invalidateQueries({ queryKey: ['discounts', venueId] })
      queryClient.invalidateQueries({ queryKey: ['discount', venueId, editDiscount!.id] })
      onSuccess?.(data.id)
      onOpenChange(false)
    },
    onError: (error: any) => {
      toast({
        title: tCommon('common.error'),
        description: error.response?.data?.message || t('discounts.toasts.error'),
        variant: 'destructive',
      })
      rechazoJuntoALaCasilla(step4Form, error)
    },
    onSettled: soltar,
  })

  // Calculate progress
  const progressPercentage = (currentStep / TOTAL_STEPS) * 100

  const pasoRef = useRef<HTMLDivElement>(null)

  /** Una fecha, hora o número a medio escribir llega vacío, y vacío lo quita: el navegador señala el campo y pide completarlo. */
  const hayAlgoAMedias = () => {
    const aMedias = Array.from(pasoRef.current?.querySelectorAll('input') ?? []).find(campo => campo.validity.badInput)
    aMedias?.reportValidity()
    return !!aMedias
  }

  // Handle next step
  const handleNext = async () => {
    if (hayAlgoAMedias()) return

    let isValid = false

    if (currentStep === 1) {
      isValid = await step1Form.trigger()
      if (isValid) {
        setStep1Data(step1Form.getValues())
        setCurrentStep(2)
      }
    } else if (currentStep === 2) {
      isValid = await step2Form.trigger()
      if (isValid) {
        setStep2Data(step2Form.getValues())
        setCurrentStep(3)
      }
    } else if (currentStep === 3) {
      isValid = await step3Form.trigger()
      if (isValid) {
        setStep3Data(step3Form.getValues())
        setCurrentStep(4)
      }
    } else if (currentStep === 4) {
      isValid = await step4Form.trigger()
      if (isValid) {
        handleComplete()
      }
    }
  }

  // Handle back
  const handleBack = () => {
    if (currentStep > 1 && !hayAlgoAMedias()) {
      setCurrentStep(prev => (prev - 1) as WizardStep)
    }
  }

  // Handle complete - collect all data and submit
  const handleComplete = () => {
    if (enVuelo.current) return
    if (!step1Data || !step2Data || !step3Data) {
      toast({
        title: tCommon('common.error'),
        description: t('discounts.toasts.error'),
        variant: 'destructive',
      })
      return
    }

    const step4Values = step4Form.getValues()

    // Build complete data
    const completeData: CreateDiscountRequest & { active: boolean } = {
      // Step 1
      name: step1Data.name,
      description: step1Data.description || undefined,
      type: step1Data.type,
      value: (step1Data.value ?? undefined) as number, // vacío (cortesía) no viaja: el SERVIDOR le pone 100 y rechaza null
      // Step 2
      scope: step2Data.scope,
      targetItemIds: step2Data.scope === 'ITEM' ? cleanMultiSelect(step2Data.targetItemIds) : undefined,
      // D14 v2: la regla de «Categorías» la decide el SERVIDOR (un viejo ya vacío se conserva; uno nuevo responde su mensaje).
      targetCategoryIds: categoriasParaGuardar(step2Data.scope, step2Data.targetCategoryIds),
      customerGroupId: step2Data.scope === 'CUSTOMER_GROUP' ? step2Data.customerGroupId : undefined,
      buyQuantity: step2Data.scope === 'QUANTITY' ? step2Data.buyQuantity : undefined,
      getQuantity: step2Data.scope === 'QUANTITY' ? step2Data.getQuantity : undefined,
      getDiscountPercent: step2Data.scope === 'QUANTITY' ? step2Data.getDiscountPercent : undefined,
      buyItemIds: step2Data.scope === 'QUANTITY' ? cleanMultiSelect(step2Data.buyItemIds) : undefined,
      getItemIds: step2Data.scope === 'QUANTITY' ? cleanMultiSelect(step2Data.getItemIds) : undefined,
      // Step 3
      minPurchaseAmount: step3Data.minPurchaseAmount || undefined,
      // D14 v2: el número tal cual (antes `0 || undefined` volvía «ilimitado» un 0 sin decirlo); vacío al editar = null
      // (sin límite; antes se omitía y el límite viejo se quedaba). Si 0 vale lo decide el SERVIDOR frente a lo guardado.
      maxDiscountAmount: step3Data.maxDiscountAmount ?? undefined,
      maxTotalUses: step3Data.maxTotalUses ?? undefined,
      maxUsesPerCustomer: step3Data.maxUsesPerCustomer ?? undefined,
      ...vigenciaDelFormulario(step3Data, venueTimezone),
      daysOfWeek: cleanDaysOfWeek(step3Data.daysOfWeek),
      timeFrom: step3Data.timeFrom || undefined,
      timeUntil: step3Data.timeUntil || undefined,
      // Step 4
      autoApplyInPos: step4Values.autoApplyInPos,
      isAutomatic: step4Values.isAutomatic,
      priority: step4Values.priority,
      isStackable: step4Values.isStackable,
      applyBeforeTax: step4Values.applyBeforeTax,
      // Encargo 1afe04: también en % y monto fijo (en el POS pide «Aplicar descuentos en TPV» o el PIN de un encargado).
      requiresApproval: ['COMP', 'PERCENTAGE', 'FIXED_AMOUNT'].includes(step1Data.type) ? step4Values.requiresApproval : undefined,
      compReason: step1Data.type === 'COMP' ? step4Values.compReason : undefined,
      active: step4Values.active,
    }

    // Use update or create mutation based on mode
    if (editDiscount) {
      // Sólo lo que cambió frente a lo abierto (alcance, categorías, límites y lo demás): un campo sin tocar no pisa lo que otra
      // persona guardó en medio (Codex D14 v2 r1 #1 y r3).
      // D37: las fechas, aparte: va sólo la que la persona cambió, ya en el día del negocio (`vigenciaDelDescuento`).
      const fechas = vigenciaDelDescuento(step3Data, venueTimezone, editDiscount)
      const alEditar = {
        ...completeData,
        // Quitarle el alcance «Grupo de clientes» le quita también el grupo: si no, seguiría limitado a él sin que se vea.
        ...(editDiscount.scope === 'CUSTOMER_GROUP' && step2Data.scope !== 'CUSTOMER_GROUP' && { customerGroupId: null }),
        // Vaciar un campo lo quita: null, y los días []. Omitirlo dejaba el horario viejo con un «actualizado» (hz:3d4be3d8:D3).
        description: step1Data.description || null,
        // Sin productos elegidos es «todos»; en un 2×1, «cualquiera».
        ...(step2Data.scope === 'ITEM' && { targetItemIds: cleanMultiSelect(step2Data.targetItemIds) ?? [] }),
        ...(step2Data.scope === 'QUANTITY' && {
          buyItemIds: cleanMultiSelect(step2Data.buyItemIds) ?? [],
          getItemIds: cleanMultiSelect(step2Data.getItemIds) ?? [],
        }),
        daysOfWeek: cleanDaysOfWeek(step3Data.daysOfWeek) ?? [],
        timeFrom: step3Data.timeFrom || null,
        timeUntil: step3Data.timeUntil || null,
        // El 0 va tal cual; en el máximo, el paso 3 sólo deja pasar el que ya estaba guardado (`maximoDeMasDeCero`).
        minPurchaseAmount: limiteParaGuardar(step3Data.minPurchaseAmount, true),
        maxDiscountAmount: limiteParaGuardar(step3Data.maxDiscountAmount, true),
        maxTotalUses: limiteParaGuardar(step3Data.maxTotalUses, true),
        maxUsesPerCustomer: limiteParaGuardar(step3Data.maxUsesPerCustomer, true),
      }
      const cambio: UpdateDiscountRequest = { ...descuentoQueCambio(alEditar, editDiscount), ...fechas }
      // La excepción: quien prende «Caja» o «Activo», diga lo que diga el otro, manda la regla completa que ve. Con sólo su interruptor, si
      // otra persona acababa de vaciar los productos y prender el otro, la caja empezaba a rebajar todo el catálogo (hz:3d4be3d8:D3, CS-4,
      // CS2-3 y CA3-3).
      if (cambio.autoApplyInPos || cambio.active) {
        for (const campo of REGLA) Object.assign(cambio, { [campo]: alEditar[campo] })
        // La fecha sin tocar va como está guardada: convertirla otra vez movería un día las de antes de D37.
        if (fechas.validFrom === undefined) cambio.validFrom = editDiscount.validFrom ?? null
        if (fechas.validUntil === undefined) cambio.validUntil = editDiscount.validUntil ?? null
      }
      // Lo que va undefined no viaja: sin nada que mandar no se anuncia un cambio.
      if (Object.values(cambio).every(valor => valor === undefined)) {
        toast({ title: t('discounts.toasts.noChanges') })
        onOpenChange(false)
        return
      }
      enVuelo.current = true
      updateDiscountMutation.mutate(cambio)
    } else {
      enVuelo.current = true
      createDiscountMutation.mutate(completeData)
    }
  }

  // Helper to clean multi-select values
  const cleanMultiSelect = (values: any[]): string[] | undefined => {
    if (!values || values.length === 0) return undefined
    return values.map((item: any) => (typeof item === 'object' ? item.value : item))
  }

  // Helper to clean days of week
  const cleanDaysOfWeek = (values: any[]): number[] | undefined => {
    if (!values || values.length === 0) return undefined
    return values.map((d: any) => (typeof d === 'object' ? parseInt(d.value) : parseInt(d)))
  }

  const isLoading = createDiscountMutation.isPending || updateDiscountMutation.isPending

  // Get step title
  const getStepTitle = () => {
    switch (currentStep) {
      case 1:
        return t('discounts.wizard.step1.title')
      case 2:
        return t('discounts.wizard.step2.title')
      case 3:
        return t('discounts.wizard.step3.title')
      case 4:
        return t('discounts.wizard.step4.title')
      default:
        return ''
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {isEditMode ? t('discounts.wizard.editTitle') : t('discounts.wizard.title')}
          </DialogTitle>
          <DialogDescription>
            {isEditMode ? t('discounts.wizard.editSubtitle') : t('discounts.wizard.subtitle')}
          </DialogDescription>
        </DialogHeader>

        {/* Progress Bar */}
        <div className="space-y-2">
          <div className="flex justify-between text-sm text-muted-foreground">
            <span>{getStepTitle()}</span>
            <span>{t('discounts.wizard.progress', { current: currentStep, total: TOTAL_STEPS })}</span>
          </div>
          <Progress value={progressPercentage} className="h-2" />
        </div>

        {/* Step Content */}
        <div ref={pasoRef} className="py-4">
          {currentStep === 1 && (
            <Form {...step1Form}>
              <WizardStep1BasicInfo form={step1Form} />
            </Form>
          )}

          {currentStep === 2 && (
            <Form {...step2Form}>
              <WizardStep2Scope
                form={step2Form}
                products={products}
                categoryOptions={categoryOptions}
                customerGroupOptions={customerGroupOptions}
              />
            </Form>
          )}

          {currentStep === 3 && (
            <Form {...step3Form}>
              <WizardStep3Rules
                form={step3Form}
                dayOptions={dayOptions}
              />
            </Form>
          )}

          {currentStep === 4 && (
            <Form {...step4Form}>
              <WizardStep4Advanced
                form={step4Form}
                discountType={step1Data?.type || 'PERCENTAGE'}
                otrosPasos={{ ...step1Data, ...step2Data, ...step3Data }}
                guardado={editDiscount}
              />
            </Form>
          )}
        </div>

        {/* Navigation */}
        <DialogFooter className="flex justify-between sm:justify-between">
          <Button
            type="button"
            variant="outline"
            onClick={handleBack}
            disabled={currentStep === 1 || isLoading}
          >
            <ChevronLeft className="mr-2 h-4 w-4" />
            {tCommon('back')}
          </Button>
          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={isLoading}
            >
              {tCommon('cancel')}
            </Button>
            <Button onClick={handleNext} disabled={isLoading}>
              {isLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {currentStep < TOTAL_STEPS ? (
                <>
                  {tCommon('next')}
                  <ChevronRight className="ml-2 h-4 w-4" />
                </>
              ) : (
                <>
                  {isEditMode ? tCommon('save') : t('discounts.wizard.create')}
                  <Check className="ml-2 h-4 w-4" />
                </>
              )}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
