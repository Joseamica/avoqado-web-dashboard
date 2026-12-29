import { useEffect, useMemo, useCallback, useRef, useState } from 'react'
import { useForm, Controller } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { hashKey, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Calendar, Users, Loader2, ImagePlus } from 'lucide-react'
import Cropper from 'react-easy-crop'

import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { FullScreenModal } from '@/components/ui/full-screen-modal'
import { SearchCombobox, type SearchComboboxItem } from '@/components/search-combobox'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Badge } from '@/components/ui/badge'
import { Textarea } from '@/components/ui/textarea'
import { NoCerrarMientras } from '@/components/ui/no-cerrar-mientras'
import { useToast } from '@/hooks/use-toast'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useImageUploader } from '@/hooks/use-image-uploader'
import { createMenuCategory, getMenuCategories, getProduct, updateProduct } from '@/services/menu.service'
import { productWizardApi, type ProductType } from '@/services/inventory.service'
import { Currency } from '@/utils/currency'
import { ClassLayoutEditor, type LayoutConfig } from './ClassLayoutEditor'
import { includesNormalized } from '@/lib/utils'
import { esRespuestaDudosa } from '@/lib/respuestaDudosa'
import { PaquetesQueDejanDeVenderse } from '@/pages/CreditPacks/PaquetesQueDejanDeVenderse'

interface ServiceFormData {
  name: string
  description: string
  price: number | string
  categoryId: string
  duration: number | string
  bufferAfterMin: number | string
  maxParticipants: number | string
  active: boolean
  imageUrl: string | null
  layoutConfig: LayoutConfig | null
  allowCreditRedemption: boolean
  requireCreditForBooking: boolean
  upfrontPolicy: 'inherit' | 'required' | 'at_venue' | 'optional'
}

interface ServiceFormDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Al crear, también la duración que se le puso, si se le puso una. */
  onSuccess?: (productId: string, duracion?: number) => void
  mode: 'create' | 'edit'
  productId?: string
  serviceType?: ProductType | null
}

type Cuerpo = Record<string, unknown>

const numero = (escrito: string | number | null) => (escrito === '' || escrito === null ? null : Number(escrito))

/** Lo que se manda al editar. Se compara en esta forma: «350» y «350.00» viajan igual, y un campo vacío no es un 0. */
function cuerpoDe(data: ServiceFormData, foto: string | null, tipo?: string): Cuerpo {
  return {
    name: data.name,
    description: data.description.replace(/\r\n/g, '\n') || null, // la caja de texto los cambia sola al salir de ella
    price: numero(data.price),
    categoryId: data.categoryId,
    active: data.active,
    imageUrl: foto || null,
    ...(tipo === 'APPOINTMENTS_SERVICE' && {
      duration: numero(data.duration),
      bufferAfterMin: numero(data.bufferAfterMin),
    }),
    ...(tipo === 'CLASS' && {
      maxParticipants: Number(data.maxParticipants) || null, // 0 lugares = sin cupo; el SERVIDOR no acepta 0
      layoutConfig: data.layoutConfig,
    }),
    allowCreditRedemption: data.allowCreditRedemption,
    requireCreditForBooking: data.requireCreditForBooking,
    upfrontPolicy: data.upfrontPolicy,
  }
}

/**
 * hz:e8fc64b1:D1 · Lo que esta persona cambió frente a lo que la ventana le enseñó (`base`), más lo que un «Guardar» sin respuesta dejó en
 * duda: regresarlo a como estaba también es un cambio, porque quizá sí entró. Lo demás no viaja: pisaba lo que otra persona acababa de guardar.
 */
function loSuyo(base: Cuerpo, enPantalla: Cuerpo, enDuda: Set<string>, cupoDelMapa: boolean): Cuerpo {
  // `hashKey` no distingue el orden de las llaves: la base regresa los lugares en otro orden que el editor.
  const suyo = (campo: string) => enDuda.has(campo) || hashKey([base[campo]]) !== hashKey([enPantalla[campo]])
  // El cupo que puso el mapa va con sus lugares, aunque sea el mismo número.
  return Object.fromEntries(Object.entries(enPantalla).filter(([campo]) => suyo(campo) || (campo === 'maxParticipants' && cupoDelMapa)))
}

export function ServiceFormDialog({ open, onOpenChange, onSuccess, mode, productId, serviceType }: ServiceFormDialogProps) {
  const { t } = useTranslation('menu')
  const { t: tCommon } = useTranslation('common')
  const { venueId } = useCurrentVenue()
  const queryClient = useQueryClient()
  const { toast } = useToast()

  // Determine effective service type (from prop or from loaded product)
  const productQuery = useQuery({
    queryKey: ['product', venueId, productId],
    queryFn: () => getProduct(venueId!, productId!),
    enabled: !!venueId && !!productId && mode === 'edit' && open,
  })
  const { data: existingProduct, isLoading: isLoadingProduct } = productQuery
  // Editando, sin el servicio no hay formulario: guardar lo reemplazaría entero, con su acomodo de lugares.
  const lecturaPendiente = mode === 'edit' && existingProduct === undefined

  const effectiveType = mode === 'edit' ? (existingProduct?.type as ProductType | undefined) : serviceType

  const isAppointment = effectiveType === 'APPOINTMENTS_SERVICE'
  const isClass = effectiveType === 'CLASS'

  // Categories query
  const { data: categories = [] } = useQuery({
    queryKey: ['menu-categories', venueId],
    queryFn: () => getMenuCategories(venueId!),
    enabled: !!venueId && open,
  })

  const categoryItems = useMemo<SearchComboboxItem[]>(() => categories.map(c => ({ id: c.id, label: c.name })), [categories])
  const [categorySearch, setCategorySearch] = useState('')
  const filteredCategoryItems = useMemo(
    () => (categorySearch.trim() ? categoryItems.filter(c => includesNormalized(c.label ?? '', categorySearch)) : categoryItems),
    [categoryItems, categorySearch],
  )

  // Inline category creation
  const eleccion = useRef(0) // sube al elegir o crear otra categoría y al cerrar: la que se estaba creando ya no se pone
  const createCategoryMutation = useMutation({
    mutationFn: (name: string) => createMenuCategory(venueId!, { name }),
    onMutate: () => ++eleccion.current,
    onSuccess: (newCat, _nombre, pedidaEn) => {
      queryClient.invalidateQueries({ queryKey: ['menu-categories', venueId] })
      if (pedidaEn === eleccion.current) {
        setValue('categoryId', newCat.id, { shouldValidate: true })
        setCategorySearch('')
      }
      toast({ title: t('services.form.categoryCreated', { defaultValue: 'Categoria creada' }) })
    },
    onError: () => {
      toast({ title: tCommon('error'), variant: 'destructive' })
    },
  })

  // Guardar antes de que conteste diría «guardado» sin la categoría nueva.
  const esperaCategoria = createCategoryMutation.isPending && createCategoryMutation.context === eleccion.current

  // Image uploader
  const {
    uploading,
    imageUrl: uploadedImageUrl,
    imageForCrop,
    crop,
    zoom,
    onCropComplete,
    handleFileUpload,
    handleCropConfirm,
    handleFileRemove,
    setImageForCrop,
    setCrop,
    setZoom,
    setImageUrl: setUploaderImageUrl,
    initializeWithExistingUrl,
    resetImage,
  } = useImageUploader(`venues/${venueId}/services`, 'service')

  // Al cerrar se suelta la foto que siga subiendo, y al abrir la que se eligió ya cerrado: caían en el siguiente servicio
  // (hz:01fda15a:D5). Va antes de los efectos que ponen la foto guardada.
  useEffect(() => {
    resetImage()
  }, [open, resetImage])

  // Form
  const form = useForm<ServiceFormData>({
    defaultValues: {
      name: '',
      description: '',
      price: '',
      categoryId: '',
      duration: '',
      bufferAfterMin: '',
      maxParticipants: '',
      active: true,
      imageUrl: null,
      layoutConfig: null,
      allowCreditRedemption: true,
      requireCreditForBooking: false,
      upfrontPolicy: 'inherit',
    },
  })

  const {
    register,
    control,
    handleSubmit,
    reset,
    watch,
    setValue,
    getValues,
    formState: { errors, isSubmitting },
  } = form

  const enseñado = useRef<ServiceFormData | null>(null) // cada dato como esta ventana lo puso en pantalla
  const cupoDelMapa = useRef(false) // el cupo lo puso el mapa de lugares, no esta persona
  const enDuda = useRef(new Set<string>())

  // Editando: la primera lectura llena la ventana. Las siguientes (al volver a la pestaña, al reconectar) sólo ponen al día lo que esta
  // persona no ha tocado: antes borraban lo que llevaba escrito.
  useEffect(() => {
    if (!open) {
      enseñado.current = null
      cupoDelMapa.current = false
      enDuda.current.clear()
      eleccion.current++
      setCategorySearch('')
      return
    }
    if (mode !== 'edit' || !existingProduct) return
    const leido: ServiceFormData = {
      name: existingProduct.name,
      description: existingProduct.description || '',
      price: existingProduct.price,
      categoryId: existingProduct.categoryId,
      duration: existingProduct.duration ?? '',
      bufferAfterMin: (existingProduct as any).bufferAfterMin ?? '',
      maxParticipants: existingProduct.maxParticipants ?? '',
      active: existingProduct.active,
      imageUrl: existingProduct.imageUrl,
      layoutConfig: (existingProduct as any).layoutConfig ?? null,
      allowCreditRedemption: (existingProduct as any).allowCreditRedemption ?? true,
      requireCreditForBooking: (existingProduct as any).requireCreditForBooking ?? false,
      upfrontPolicy: (existingProduct as any).upfrontPolicy ?? 'inherit',
    }
    if (!enseñado.current) {
      reset(leido)
      initializeWithExistingUrl(leido.imageUrl)
      enseñado.current = leido
      return
    }
    const antes = enseñado.current
    const escrito = getValues()
    const suyo = loSuyo(
      cuerpoDe(antes, antes.imageUrl, existingProduct.type),
      cuerpoDe(escrito, uploadedImageUrl, existingProduct.type),
      enDuda.current,
      cupoDelMapa.current,
    )
    const texto = (v: unknown) => String(v ?? '')
    // Lo que no se pone en pantalla tampoco entra a `enseñado`: si no, el precio de otra persona contaría como cambio de ésta.
    const alDia = (Object.keys(leido) as (keyof ServiceFormData)[]).filter(
      // El texto también cuenta: «350.0» vale lo mismo que 350, pero iba a ser 350.05.
      campo => !(campo in suyo) && texto(escrito[campo]) === texto(antes[campo]),
    )
    enseñado.current = { ...antes, ...Object.fromEntries(alDia.map(campo => [campo, leido[campo]])) }
    for (const campo of alDia) {
      if (campo === 'imageUrl') initializeWithExistingUrl(leido.imageUrl)
      else setValue(campo, leido[campo])
    }
    // Sin `uploadedImageUrl`: corre por lo leído, no porque esta persona cambie la foto.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, existingProduct, open, reset, getValues, setValue, initializeWithExistingUrl])

  // Reset form when dialog opens in create mode
  useEffect(() => {
    if (mode === 'create' && open) {
      reset({
        name: '',
        description: '',
        price: '',
        categoryId: '',
        duration: isAppointment ? 60 : '',
        // Sin tiempo de limpieza por default: el buffer sólo existe si el
        // negocio lo pide explícitamente.
        bufferAfterMin: '',
        maxParticipants: isClass ? 15 : '',
        active: true,
        imageUrl: null,
        layoutConfig: null,
        allowCreditRedemption: true,
        requireCreditForBooking: false,
        upfrontPolicy: 'inherit',
      })
      setUploaderImageUrl(null)
    }
  }, [mode, open, reset, isAppointment, isClass, setUploaderImageUrl])

  // Create mutation
  const createMutation = useMutation({
    mutationFn: async (data: ServiceFormData) => {
      const payload = {
        product: {
          name: data.name,
          description: data.description || undefined,
          price: Number(data.price),
          categoryId: data.categoryId,
          type: effectiveType,
          active: data.active,
          imageUrl: uploadedImageUrl || undefined,
          duration: isAppointment && data.duration ? Number(data.duration) : undefined,
          bufferAfterMin: isAppointment && data.bufferAfterMin ? Number(data.bufferAfterMin) : undefined,
          maxParticipants: isClass && data.maxParticipants ? Number(data.maxParticipants) : undefined,
          layoutConfig: isClass ? data.layoutConfig : undefined,
          allowCreditRedemption: data.allowCreditRedemption,
          requireCreditForBooking: data.requireCreditForBooking,
          upfrontPolicy: data.upfrontPolicy === 'inherit' ? undefined : data.upfrontPolicy,
        },
        inventory: { useInventory: false },
      }
      return productWizardApi.createProductWithInventory(venueId!, payload)
    },
    onSuccess: (response, data) => {
      const resData = (response as any)?.data?.data ?? (response as any)?.data
      const productId = resData?.productId ?? resData?.id
      queryClient.invalidateQueries({ queryKey: ['products', venueId] })
      toast({
        title: t('services.toasts.created'),
        description: t('services.toasts.createdDesc'),
      })
      onOpenChange(false)
      // «Crear cita» deja elegido lo recién creado pero sólo pinta activos: uno apagado quedaría puesto sin verse.
      if (data.active) onSuccess?.(productId, isAppointment && data.duration ? Number(data.duration) : undefined)
    },
    onError: () => {
      toast({
        title: tCommon('error'),
        description: t('services.toasts.errorDesc'),
        variant: 'destructive',
      })
    },
  })

  // Edit mutation
  const editMutation = useMutation({
    // Sin cambios no hay nada que mandar: se cierra como siempre.
    mutationFn: async (cambios: Cuerpo) => {
      if (Object.keys(cambios).length) await updateProduct(venueId!, productId!, cambios)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['products', venueId] })
      queryClient.invalidateQueries({ queryKey: ['product', venueId, productId] })
      // hz:3a184f5b:D5: «No se vende» al día. reset descarta también una lectura que arrancó antes de guardar, aunque sea la
      // primera y todavía no traiga datos (Codex r6 #3, r7 #1, r8 #1).
      queryClient.resetQueries({ queryKey: ['credit-packs', venueId] })
      toast({ title: t('services.toasts.saved') })
      onOpenChange(false)
      onSuccess?.(productId!)
    },
    onError: (error, cambios) => {
      if (esRespuestaDudosa(error)) Object.keys(cambios).forEach(campo => enDuda.current.add(campo))
      toast({
        title: tCommon('error'),
        description: t('services.toasts.errorDesc'),
        variant: 'destructive',
      })
    },
  })

  const onSubmit = handleSubmit(data => {
    if (mode === 'create') {
      createMutation.mutate(data)
    } else {
      const antes = enseñado.current!
      editMutation.mutate(
        loSuyo(
          cuerpoDe(antes, antes.imageUrl, effectiveType!),
          cuerpoDe(data, uploadedImageUrl, effectiveType!),
          enDuda.current,
          cupoDelMapa.current,
        ),
      )
    }
  })

  const isSaving = createMutation.isPending || editMutation.isPending || isSubmitting
  const isLoading = mode === 'edit' && isLoadingProduct

  // File drop handler
  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault()
      const file = e.dataTransfer.files[0]
      if (file && file.type.startsWith('image/')) {
        handleFileUpload(file)
      }
    },
    [handleFileUpload],
  )

  // Watched values for preview
  const watchedName = watch('name')
  const watchedPrice = watch('price')
  const watchedDuration = watch('duration')
  const watchedMaxParticipants = watch('maxParticipants')

  const title = mode === 'create' ? t('services.form.createTitle') : t('services.form.editTitle')

  if (!open) return null

  return (
    <FullScreenModal
      open={open}
      onClose={() => onOpenChange(false)}
      title={title}
      actions={
        <Button onClick={onSubmit} disabled={isSaving || lecturaPendiente || uploading || !!imageForCrop || esperaCategoria}>
          {isSaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          {isSaving ? t('services.form.saving') : mode === 'edit' ? tCommon('save') : tCommon('create')}
        </Button>
      }
    >
      <NoCerrarMientras guarda={isSaving} />
      {isLoading ? (
        <div className="flex items-center justify-center h-64">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : lecturaPendiente ? (
        <div className="max-w-5xl mx-auto p-6">
          <AvisoDeCarga query={productQuery} hayDatos={false} deUnRegistro />
        </div>
      ) : (
        <form onSubmit={onSubmit} className="max-w-5xl mx-auto p-6">
          <AvisoDeCarga query={productQuery} hayDatos deUnRegistro />
          <div className="grid grid-cols-12 gap-6">
            {/* ─── Main Column (col-span-8) ─── */}
            <div className="col-span-12 lg:col-span-8 space-y-6">
              {/* Type Badge (read-only) */}
              {effectiveType && (
                <Badge variant="secondary" className="gap-1.5 text-sm py-1 px-3">
                  {isAppointment ? <Calendar className="h-3.5 w-3.5" /> : <Users className="h-3.5 w-3.5" />}
                  {isAppointment ? t('services.types.service') : t('services.types.class')}
                </Badge>
              )}

              {/* Basic Information */}
              <div className="space-y-4">
                <h3 className="text-sm font-medium text-muted-foreground">{t('services.form.basicInfo')}</h3>

                {/* Name */}
                <div className="space-y-1.5">
                  <Label htmlFor="name">{t('services.form.nameLabel')} *</Label>
                  <Input
                    id="name"
                    placeholder={isClass ? t('services.form.nameClassPlaceholder') : t('services.form.namePlaceholder')}
                    {...register('name', {
                      required: t('forms.validation.nameRequired'),
                      minLength: { value: 2, message: t('forms.validation.nameMinLength') },
                    })}
                  />
                  {errors.name && <p className="text-xs text-destructive">{errors.name.message}</p>}
                </div>

                {/* Price */}
                <div className="space-y-1.5">
                  <Label htmlFor="price">{t('services.form.priceLabel')} *</Label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground text-sm">$</span>
                    <Input
                      id="price"
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder={t('services.form.pricePlaceholder')}
                      className="pl-7"
                      {...register('price', {
                        required: t('products.create.priceRequired'),
                        // hz:99e19f75:D2: $0 vale. Una clase o un servicio con cita puede ser gratis.
                        validate: v => Number(v) >= 0 || t('services.form.priceNegative'),
                      })}
                    />
                  </div>
                  {errors.price && <p className="text-xs text-destructive">{errors.price.message}</p>}
                  <p className="text-xs text-muted-foreground">{t('services.form.priceHelp')}</p>
                </div>

                {/* Description */}
                <div className="space-y-1.5">
                  <Label htmlFor="description">{t('services.form.descriptionLabel')}</Label>
                  <Textarea
                    id="description"
                    placeholder={isClass ? t('services.form.descriptionClassPlaceholder') : t('services.form.descriptionPlaceholder')}
                    rows={3}
                    {...register('description')}
                  />
                </div>
              </div>

              {/* Service Configuration */}
              <div className="space-y-4">
                <h3 className="text-sm font-medium text-muted-foreground">{t('services.form.serviceConfig')}</h3>

                {isAppointment && (
                  <div className="space-y-1.5">
                    <Label htmlFor="duration">{t('services.form.durationLabel')}</Label>
                    <Input
                      id="duration"
                      type="number"
                      min="5"
                      max="1440"
                      placeholder={t('services.form.durationPlaceholder')}
                      {...register('duration', {
                        // Opcional a propósito: hay locales que no fijan tiempos por
                        // servicio. Sin duración, la agenda usa el predeterminado del
                        // local — el texto de abajo lo dice para que no sea sorpresa.
                        setValueAs: raw => (raw === '' || raw === null ? null : Number(raw)),
                        min: { value: 5, message: t('services.form.durationMin') },
                        max: { value: 1440, message: t('services.form.durationMax') },
                        validate: v => v === null || Number.isInteger(Number(v)) || t('services.form.durationInteger'),
                      })}
                    />
                    {errors.duration && <p className="text-xs text-destructive">{errors.duration.message as string}</p>}
                    <p className="text-xs text-muted-foreground">{t('services.form.durationOptionalHelp')}</p>
                  </div>
                )}

                {isAppointment && (
                  <div className="space-y-1.5">
                    <Label htmlFor="bufferAfterMin">{t('services.form.bufferAfterLabel')}</Label>
                    <Input
                      id="bufferAfterMin"
                      type="number"
                      min="0"
                      max="240"
                      data-tour="service-buffer-after"
                      placeholder={t('services.form.bufferAfterPlaceholder')}
                      {...register('bufferAfterMin', {
                        setValueAs: raw => (raw === '' || raw === null ? null : Number(raw)),
                        min: { value: 0, message: t('services.form.bufferAfterMin') },
                        max: { value: 240, message: t('services.form.bufferAfterMax') },
                        validate: v => v === null || Number.isInteger(Number(v)) || t('services.form.bufferAfterInteger'),
                      })}
                    />
                    {errors.bufferAfterMin && <p className="text-xs text-destructive">{errors.bufferAfterMin.message as string}</p>}
                    <p className="text-xs text-muted-foreground">{t('services.form.bufferAfterHelp')}</p>
                  </div>
                )}

                {isClass && (
                  <>
                    <div className="space-y-1.5">
                      <Label htmlFor="maxParticipants">{t('services.form.maxParticipantsLabel')}</Label>
                      <Input
                        id="maxParticipants"
                        type="number"
                        min="1"
                        placeholder={t('services.form.maxParticipantsPlaceholder')}
                        {...register('maxParticipants', {
                          validate: v => !v || Number(v) > 0 || t('products.create.pricePositive'),
                          onChange: () => (cupoDelMapa.current = false),
                        })}
                      />
                      <p className="text-xs text-muted-foreground">{t('services.form.maxParticipantsHelp')}</p>
                    </div>

                    <Controller
                      name="layoutConfig"
                      control={control}
                      render={({ field }) => (
                        <ClassLayoutEditor
                          value={field.value}
                          onChange={layout => {
                            const lugares = layout?.spots.filter(s => s.enabled).length
                            const cambiaron = lugares !== field.value?.spots.filter(s => s.enabled).length
                            field.onChange(layout)
                            const comoEstaba = !!enseñado.current && hashKey([layout]) === hashKey([enseñado.current.layoutConfig])
                            if (layout && !comoEstaba) {
                              if (!cambiaron) return // otro icono: el cupo no se mueve
                              setValue('maxParticipants', lugares!, { shouldDirty: true })
                              cupoDelMapa.current = true
                            } else if (enseñado.current && cupoDelMapa.current) {
                              // Sin lugares, o con los mismos de antes, el cupo que puso el mapa no es de nadie: vuelve el que se enseñó.
                              setValue('maxParticipants', enseñado.current.maxParticipants)
                              cupoDelMapa.current = false
                            }
                          }}
                        />
                      )}
                    />
                  </>
                )}
              </div>

              {/* Image Upload */}
              <div className="space-y-4">
                <h3 className="text-sm font-medium text-muted-foreground">{t('services.form.serviceImage')}</h3>

                {imageForCrop ? (
                  <div className="space-y-4">
                    <div className="relative w-full h-64 bg-muted rounded-xl overflow-hidden">
                      <Cropper
                        image={imageForCrop}
                        crop={crop}
                        zoom={zoom}
                        maxZoom={2}
                        aspect={1}
                        onCropChange={setCrop}
                        onZoomChange={setZoom}
                        onCropComplete={onCropComplete}
                      />
                    </div>
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => {
                          handleCropConfirm()
                          setValue('imageUrl', uploadedImageUrl, { shouldDirty: true })
                        }}
                        disabled={uploading}
                      >
                        {uploading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                        {t('products.create.confirm')}
                      </Button>
                      <Button type="button" variant="outline" size="sm" onClick={() => setImageForCrop(null)} disabled={uploading}>
                        {tCommon('cancel')}
                      </Button>
                    </div>
                  </div>
                ) : uploadedImageUrl ? (
                  <div className="space-y-2">
                    <div className="relative w-40 h-40 rounded-xl overflow-hidden bg-muted">
                      <img src={uploadedImageUrl} alt="" className="object-cover w-full h-full" />
                    </div>
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          const input = document.createElement('input')
                          input.type = 'file'
                          input.accept = 'image/*'
                          input.onchange = e => {
                            const file = (e.target as HTMLInputElement).files?.[0]
                            if (file) handleFileUpload(file)
                          }
                          input.click()
                        }}
                      >
                        {t('products.create.replace')}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          handleFileRemove()
                          setValue('imageUrl', null, { shouldDirty: true })
                        }}
                        className="text-destructive hover:text-destructive"
                      >
                        {t('products.create.delete')}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div
                    className="flex flex-col items-center justify-center w-full h-40 border-2 border-dashed border-muted-foreground/30 rounded-xl cursor-pointer hover:border-muted-foreground/50 transition-colors"
                    onClick={() => {
                      const input = document.createElement('input')
                      input.type = 'file'
                      input.accept = 'image/*'
                      input.onchange = e => {
                        const file = (e.target as HTMLInputElement).files?.[0]
                        if (file) handleFileUpload(file)
                      }
                      input.click()
                    }}
                    onDrop={handleDrop}
                    onDragOver={e => e.preventDefault()}
                  >
                    <ImagePlus className="h-8 w-8 text-muted-foreground mb-2" />
                    <p className="text-sm text-muted-foreground">{t('products.create.dropImage')}</p>
                    <p className="text-xs text-primary mt-1">{t('products.create.browseFile')}</p>
                  </div>
                )}
              </div>

              {/* Credit Packs Configuration */}
              <div className="space-y-4">
                <h3 className="text-sm font-medium text-muted-foreground">
                  {t('services.form.creditConfig', { defaultValue: 'Paquetes de créditos' })}
                </h3>

                <Controller
                  name="allowCreditRedemption"
                  control={control}
                  render={({ field }) => (
                    <div className="flex items-center justify-between rounded-lg border border-border p-4">
                      <div className="space-y-0.5">
                        <p className="text-sm font-medium">{t('products.detail.allowCreditRedemption')}</p>
                        <p className="text-xs text-muted-foreground">{t('products.detail.allowCreditRedemptionDesc')}</p>
                        <PaquetesQueDejanDeVenderse venueId={venueId} productId={productId} acepta={field.value} />
                      </div>
                      <Switch checked={field.value} onCheckedChange={field.onChange} />
                    </div>
                  )}
                />

                <Controller
                  name="requireCreditForBooking"
                  control={control}
                  render={({ field }) => (
                    <div className="flex items-center justify-between rounded-lg border border-border p-4">
                      <div className="space-y-0.5">
                        <p className="text-sm font-medium">{t('products.detail.requireCreditForBooking')}</p>
                        <p className="text-xs text-muted-foreground">{t('products.detail.requireCreditForBookingDesc')}</p>
                      </div>
                      <Switch checked={field.value} onCheckedChange={field.onChange} />
                    </div>
                  )}
                />

                {/* Upfront payment policy — overrides venue default */}
                <div className="space-y-1.5">
                  <Label htmlFor="upfrontPolicy">
                    {t('services.form.upfrontPolicyLabel', { defaultValue: 'Política de pago anticipado' })}
                  </Label>
                  <Controller
                    name="upfrontPolicy"
                    control={control}
                    render={({ field }) => (
                      <select
                        id="upfrontPolicy"
                        value={field.value}
                        onChange={e => field.onChange(e.target.value as ServiceFormData['upfrontPolicy'])}
                        className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                      >
                        <option value="inherit">
                          {t('services.form.upfrontPolicy.inherit', { defaultValue: 'Usar el de la sucursal' })}
                        </option>
                        <option value="required">
                          {t('services.form.upfrontPolicy.required', { defaultValue: 'Pago obligatorio al reservar' })}
                        </option>
                        <option value="at_venue">
                          {t('services.form.upfrontPolicy.at_venue', { defaultValue: 'Pago en la sucursal' })}
                        </option>
                        {/* La página de reservas nunca dejó elegir: sólo se enseña a quien ya lo tenía (hz:0adff0ce:D2). */}
                        {field.value === 'optional' && (
                          <option value="optional">
                            {t('services.form.upfrontPolicy.optional', { defaultValue: 'Opcional (ya no está disponible)' })}
                          </option>
                        )}
                      </select>
                    )}
                  />
                  <p className="text-xs text-muted-foreground">
                    {t('services.form.upfrontPolicyHelp', {
                      defaultValue:
                        '«Usar el de la sucursal» toma lo que la sucursal tiene por default (las clases piden pago, las citas pagan en la sucursal).',
                    })}
                  </p>
                </div>
              </div>
            </div>

            {/* ─── Sidebar (col-span-4) ─── */}
            <div className="col-span-12 lg:col-span-4 space-y-6">
              {/* Category */}
              <div className="space-y-1.5">
                <Label>{t('services.form.categoryLabel')} *</Label>
                <Controller
                  name="categoryId"
                  control={control}
                  rules={{ required: t('products.create.categoryRequired') }}
                  render={({ field }) => {
                    const selectedLabel = categoryItems.find(c => c.id === field.value)?.label || ''
                    const trimmedSearch = categorySearch.trim().toLowerCase()
                    const exactMatch = trimmedSearch && categoryItems.some(c => c.label.toLowerCase() === trimmedSearch)
                    return (
                      <SearchCombobox
                        items={filteredCategoryItems}
                        value={categorySearch || selectedLabel}
                        onChange={val => {
                          setCategorySearch(val)
                          if (!val) field.onChange('')
                        }}
                        onSelect={item => {
                          eleccion.current++
                          field.onChange(item.id)
                          setCategorySearch('')
                        }}
                        onCreateNew={
                          trimmedSearch && !exactMatch
                            ? term => {
                                if (term.trim()) createCategoryMutation.mutate(term.trim())
                              }
                            : undefined
                        }
                        createNewLabel={term => `${term} (${t('services.form.createCategory', { defaultValue: 'Crear categoría' })})`}
                        placeholder={t('products.create.categoryPlaceholder')}
                      />
                    )
                  }}
                />
                {errors.categoryId && <p className="text-xs text-destructive">{errors.categoryId.message}</p>}
                <p className="text-xs text-muted-foreground">{t('services.form.categoryHelp')}</p>
              </div>

              {/* Active Switch */}
              <div className="space-y-1.5">
                <Label>{t('services.form.activeLabel')}</Label>
                <Controller
                  name="active"
                  control={control}
                  render={({ field }) => (
                    <div className="flex items-center justify-between rounded-lg border border-border p-4">
                      <div className="space-y-0.5">
                        <p className="text-sm font-medium">{field.value ? t('services.filters.active') : t('services.filters.inactive')}</p>
                        <p className="text-xs text-muted-foreground">{t('services.form.activeHelp')}</p>
                      </div>
                      <Switch
                        checked={field.value}
                        onCheckedChange={field.onChange}
                        className={field.value ? 'data-[state=checked]:bg-green-500' : 'data-[state=unchecked]:bg-red-500'}
                      />
                    </div>
                  )}
                />
              </div>

              {/* Preview Card */}
              <div className="space-y-1.5">
                <Label className="text-muted-foreground">{t('services.form.preview')}</Label>
                <div className="rounded-xl border border-dashed bg-muted/30 p-4 space-y-3">
                  {uploadedImageUrl ? (
                    <div className="w-full h-32 rounded-lg overflow-hidden bg-muted">
                      <img src={uploadedImageUrl} alt="" className="object-cover w-full h-full" />
                    </div>
                  ) : (
                    <div className="w-full h-32 rounded-lg bg-muted flex items-center justify-center">
                      {isAppointment ? (
                        <Calendar className="h-8 w-8 text-muted-foreground" />
                      ) : (
                        <Users className="h-8 w-8 text-muted-foreground" />
                      )}
                    </div>
                  )}
                  <div>
                    <p className="font-medium text-sm truncate">
                      {watchedName || (isClass ? t('services.form.nameClassPlaceholder') : t('services.form.namePlaceholder'))}
                    </p>
                    <div className="flex items-center gap-2 text-xs text-muted-foreground mt-1">
                      <span>
                        {watchedPrice !== '' && Number(watchedPrice) === 0 ? t('services.free') : Currency(Number(watchedPrice) || 0)}
                      </span>
                      {isAppointment && watchedDuration && (
                        <>
                          <span>&middot;</span>
                          <span>{t('services.detail.duration', { minutes: watchedDuration })}</span>
                        </>
                      )}
                      {isClass && watchedMaxParticipants && (
                        <>
                          <span>&middot;</span>
                          <span>{t('services.detail.participants', { count: Number(watchedMaxParticipants) })}</span>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </form>
      )}
    </FullScreenModal>
  )
}
