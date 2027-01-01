import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, useEffect, useRef } from 'react'
import { useForm } from 'react-hook-form'

import { Button } from '@/components/ui/button'
import { useVerCostos } from '@/hooks/use-ver-costos'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { ScrollArea } from '@/components/ui/scroll-area'
import { NoCerrarMientras } from '@/components/ui/no-cerrar-mientras'
import { useToast } from '@/hooks/use-toast'
import { useUnitTranslation } from '@/hooks/use-unit-translation'
import { esRespuestaDudosa } from '@/lib/respuestaDudosa'
import { loSuyo } from '@/lib/soloLoQueCambio'
import { updateModifier } from '@/services/menu.service'
import { salesByItemKeys } from '@/services/reports/salesByItem.service'
import { rawMaterialsApi, type RawMaterial } from '@/services/inventory.service'
import { apiErrorDescription } from '@/utils/apiError'
import { Currency } from '@/utils/currency'
import { useTranslation } from 'react-i18next'
import { Loader2, Search, Package, X } from 'lucide-react'
import { ModifierInventoryMode, Unit, type Modifier, type ModifierLinkedProduct } from '@/types'
import { convertirUnidad } from '@/pages/Inventory/recipeUnits'
import { normalizeModifierSku } from './modifierSku'
import { LinkedProductField } from './LinkedProductField'
import { unidadesDelExtra } from './unidadesDelExtra'
import { MaxVecesField } from './MaxVecesField'

// Define form values type
type FormValues = {
  name: string
  price: number
  /** Código del extra en el otro sistema de caja. '' = sin SKU (se manda `null` al servidor). */
  sku: string
  /** Minutes this modifier adds to the booked service when picked. Null = price-only. */
  durationMin: number | null
  /** Veces que se puede elegir en un grupo que deja repetir (encargo a508f4). null = hasta el máximo del grupo. */
  maxQuantity: number | null
  active: boolean
  // Inventory fields
  trackInventory: boolean
  rawMaterialId: string | null
  quantityPerUnit: number | null
  unit: string | null
  inventoryMode: ModifierInventoryMode | null
  /** «Este extra es un platillo del menú» (encargo 27771e): excluye a `trackInventory` (ingrediente). */
  linkedEnabled: boolean
  linkedProduct: ModifierLinkedProduct | null
}

// Props for the EditModifier component
interface EditModifierProps {
  venueId: string
  modifierId: string
  modifierGroupId: string
  onBack: () => void
  onSuccess: () => void
  /** El grupo deja repetir la misma opción: enseña «Veces que se puede elegir». */
  permiteRepetir?: boolean
  /** Quien no puede cambiar el menú la abre para ver (hz:e8fc64b1:D12). */
  soloVer?: boolean
  initialValues: {
    name: string
    price: number
    sku?: string | null
    durationMin?: number | null
    maxQuantity?: number | null
    active: boolean
    // Inventory fields (optional - may not be present in older modifiers)
    rawMaterialId?: string | null
    rawMaterial?: Modifier['rawMaterial']
    quantityPerUnit?: number | null
    unit?: string | null
    inventoryMode?: ModifierInventoryMode | null
    linkedProductId?: string | null
    linkedProduct?: ModifierLinkedProduct | null
  }
}

export default function EditModifier({
  venueId,
  modifierId,
  modifierGroupId,
  onBack,
  onSuccess,
  initialValues,
  permiteRepetir = false,
  soloVer = false,
}: EditModifierProps) {
  const { t } = useTranslation('menu')
  const { t: tInventory } = useTranslation('inventory')
  const veCostos = useVerCostos()
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const { formatUnit, getFullName } = useUnitTranslation()

  // State for raw material selection
  const [searchTerm, setSearchTerm] = useState('')
  const [debouncedSearchTerm, setDebouncedSearchTerm] = useState('')
  const [selectedRawMaterial, setSelectedRawMaterial] = useState<NonNullable<Modifier['rawMaterial']> | null>(null)

  // Determine if inventory tracking is enabled based on initial values
  const hasInventoryTracking = Boolean(initialValues.rawMaterialId)

  // Setup the form
  const form = useForm<FormValues>({
    defaultValues: {
      name: initialValues.name,
      price: initialValues.price,
      sku: initialValues.sku ?? '',
      durationMin: initialValues.durationMin ?? null,
      maxQuantity: initialValues.maxQuantity ?? null,
      active: initialValues.active,
      trackInventory: hasInventoryTracking,
      rawMaterialId: initialValues.rawMaterialId || null,
      quantityPerUnit: initialValues.quantityPerUnit || null,
      unit: initialValues.unit || null,
      inventoryMode: initialValues.inventoryMode || null,
      linkedEnabled: Boolean(initialValues.linkedProductId),
      linkedProduct: initialValues.linkedProduct ?? null,
    },
  })

  const trackInventory = form.watch('trackInventory')
  const linkedEnabled = form.watch('linkedEnabled')
  const linkedProduct = form.watch('linkedProduct')
  const [showLinkedRequired, setShowLinkedRequired] = useState(false)

  // Un extra descuenta un ingrediente O un platillo, no los dos: prender uno apaga el otro.
  const setLinkedEnabled = (on: boolean) => {
    form.setValue('linkedEnabled', on, { shouldDirty: true })
    if (on) form.setValue('trackInventory', false, { shouldDirty: true })
    else form.setValue('linkedProduct', null, { shouldDirty: true })
    setShowLinkedRequired(false)
  }

  // Debounce search term
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearchTerm(searchTerm)
    }, 400)
    return () => clearTimeout(timer)
  }, [searchTerm])

  // Initialize form and selectedRawMaterial with the provided initial values
  useEffect(() => {
    form.reset({
      name: initialValues.name,
      price: initialValues.price,
      sku: initialValues.sku ?? '',
      durationMin: initialValues.durationMin ?? null,
      maxQuantity: initialValues.maxQuantity ?? null,
      active: initialValues.active,
      trackInventory: Boolean(initialValues.rawMaterialId),
      rawMaterialId: initialValues.rawMaterialId || null,
      quantityPerUnit: initialValues.quantityPerUnit || null,
      unit: initialValues.unit || null,
      inventoryMode: initialValues.inventoryMode || null,
      linkedEnabled: Boolean(initialValues.linkedProductId),
      linkedProduct: initialValues.linkedProduct ?? null,
    })

    // Set selected raw material from initial values
    if (initialValues.rawMaterial) {
      setSelectedRawMaterial(initialValues.rawMaterial)
    } else {
      setSelectedRawMaterial(null)
    }
  }, [initialValues, form])

  // Fetch raw materials
  const { data: rawMaterials, isLoading: materialsLoading } = useQuery({
    queryKey: ['rawMaterials', venueId, debouncedSearchTerm],
    queryFn: async () => {
      const response = await rawMaterialsApi.getAll(venueId, {
        active: true,
        ...(debouncedSearchTerm && { search: debouncedSearchTerm }),
      })
      return response.data.data as RawMaterial[]
    },
    enabled: !!venueId && trackInventory,
  })

  // Reset inventory fields when tracking is disabled
  useEffect(() => {
    if (!trackInventory) {
      form.setValue('rawMaterialId', null)
      form.setValue('quantityPerUnit', null)
      form.setValue('unit', null)
      form.setValue('inventoryMode', null)
      setSelectedRawMaterial(null)
      setSearchTerm('')
    }
  }, [trackInventory, form])

  // Un guardado que contesta error pudo entrar: desde ahí `initialValues` ya no dice qué hay en la base, y lo que sólo viaja si cambió
  // (inventario, platillo ligado y veces) viaja siempre.
  const guardadoEnDuda = useRef(false)
  // Lo mismo, dato por dato, con el nombre, el precio, el SKU, la duración y si está activo.
  const enDuda = useRef(new Set<string>())

  // Mutation for updating the modifier
  const updateModifierMutation = useMutation<unknown, Error, FormValues>({
    mutationFn: async formValues => {
      // hz:8095744c:D15: sólo lo que cambió. Corregir el nombre regresaba el precio que otra persona acababa de poner.
      const datosDe = (v: { name: string; price: number; sku?: string | null; durationMin?: number | null; active: boolean }) => ({
        name: v.name,
        price: v.price,
        // `null` (no ausente) para poder borrarlo: un `sku` ausente deja el que ya tenía.
        sku: normalizeModifierSku(v.sku),
        durationMin: v.durationMin ?? null,
        active: v.active,
      })
      const datos = loSuyo(datosDe(initialValues), datosDe(formValues), enDuda.current)
      const payload: any = {
        ...datos,
        // Sólo si el grupo deja repetir y se CAMBIÓ (Codex r2 #3): guardar el precio no restaura un tope viejo.
        ...(permiteRepetir && (guardadoEnDuda.current || formValues.maxQuantity !== (initialValues.maxQuantity ?? null))
          ? { maxQuantity: formValues.maxQuantity }
          : {}),
      }

      // El platillo ligado sólo viaja si CAMBIÓ: re-mandar el mismo pediría el plan otra vez a un negocio que ya bajó de plan.
      const linkedProductId = formValues.linkedEnabled && formValues.linkedProduct ? formValues.linkedProduct.id : null
      if (guardadoEnDuda.current || linkedProductId !== (initialValues.linkedProductId ?? null)) payload.linkedProductId = linkedProductId

      // El inventario viaja junto y sólo si CAMBIÓ (hz:1d0a395d:D2): guardar el precio no regresa el ingrediente que otra persona ya cambió.
      // Sin unidad propia cuenta la del ingrediente. El modo en `null` no es un cambio: el SERVIDOR lo deja como está.
      // Al ligar un platillo siempre van los `null`: el SERVIDOR rechaza que queden los dos.
      const rawMaterialId = formValues.trackInventory ? formValues.rawMaterialId : null
      const inventoryChanged =
        guardadoEnDuda.current ||
        Boolean(payload.linkedProductId) ||
        rawMaterialId !== (initialValues.rawMaterialId || null) ||
        (rawMaterialId !== null &&
          (Number(formValues.quantityPerUnit || 0) !== Number(initialValues.quantityPerUnit || 0) ||
            (formValues.unit || selectedRawMaterial?.unit) !== (initialValues.unit || initialValues.rawMaterial?.unit) ||
            (formValues.inventoryMode !== null && formValues.inventoryMode !== initialValues.inventoryMode)))

      if (inventoryChanged && rawMaterialId) {
        payload.rawMaterialId = rawMaterialId
        payload.quantityPerUnit = formValues.quantityPerUnit
        // El SERVIDOR sólo acepta las de `Unit`. Si la del ingrediente es otra (pieza, metro…), `null` = en la del ingrediente.
        payload.unit = formValues.unit === selectedRawMaterial?.unit && !(formValues.unit in Unit) ? null : formValues.unit
        payload.inventoryMode = formValues.inventoryMode
      } else if (inventoryChanged) {
        // Clear inventory fields if tracking is disabled
        payload.rawMaterialId = null
        payload.quantityPerUnit = null
        payload.unit = null
        payload.inventoryMode = null
      }

      if (inventoryChanged || payload.linkedProductId !== undefined || payload.maxQuantity !== undefined) guardadoEnDuda.current = true
      try {
        return await updateModifier(venueId, modifierGroupId, modifierId, payload)
      } catch (error) {
        if (esRespuestaDudosa(error)) Object.keys(datos).forEach(campo => enDuda.current.add(campo))
        throw error
      }
    },
    onSuccess: () => {
      toast({
        title: t('modifiers.editModifier.toast.updated'),
        description: t('modifiers.editModifier.toast.updatedDesc'),
      })

      // Invalidate and force refetch the relevant queries
      queryClient.invalidateQueries({
        queryKey: ['modifier-groups', venueId],
        refetchType: 'all',
      })

      queryClient.invalidateQueries({
        queryKey: ['modifier-group', modifierGroupId, venueId],
        refetchType: 'all',
      })

      queryClient.invalidateQueries({
        queryKey: ['modifiers', venueId],
        refetchType: 'all',
      })

      // La liga del extra mueve «Dentro de paquete» de Ventas por artículo (incluso el pasado): que el reporte no reuse su copia
      // en memoria de hasta 5 min, ni en pantalla ni en el CSV (Codex r1 #11).
      queryClient.invalidateQueries({ queryKey: salesByItemKeys.all })

      // Call the success callback
      onSuccess()
    },
    onError: error => {
      // Pudo entrar: que al cancelar y reabrir se vea lo que quedó guardado y no la copia de antes.
      queryClient.invalidateQueries({ queryKey: ['modifier-group', modifierGroupId, venueId] })
      toast({
        title: t('modifiers.editModifier.toast.error'),
        // La frase en español de siempre + el motivo que contesta el servidor (p. ej. «El SKU sólo admite letras,
        // números…»); sólo si no trae uno, el message de axios.
        description: t('modifiers.editModifier.toast.errorDesc', { message: apiErrorDescription(error) || error.message }),
        variant: 'destructive',
      })
    },
  })

  // Submit handler
  function onSubmit(values: FormValues) {
    if (values.linkedEnabled && !values.linkedProduct) {
      setShowLinkedRequired(true)
      return
    }
    updateModifierMutation.mutate(values)
  }

  const handleSelectRawMaterial = (material: RawMaterial) => {
    setSelectedRawMaterial(material)
    form.setValue('rawMaterialId', material.id, { shouldDirty: true })
    form.setValue('unit', material.unit, { shouldDirty: true })
    form.clearErrors(['rawMaterialId', 'quantityPerUnit'])
  }

  // hz:e8c8a280:D6: la cantidad era la del ingrediente que se quita: 30 gramos de queso no son 30 litros de leche.
  const handleClearRawMaterial = () => {
    setSelectedRawMaterial(null)
    form.setValue('rawMaterialId', null, { shouldDirty: true })
    form.setValue('quantityPerUnit', null, { shouldDirty: true })
    form.setValue('unit', null, { shouldDirty: true })
  }

  // Ligado sin cantidad nunca descuenta: se pide. Uno viejo que ya estaba así no frena un cambio de precio (como en la tablet).
  const validarCantidad = (cantidad: number | null) =>
    Number(cantidad) > 0 ||
    (!initialValues.quantityPerUnit && selectedRawMaterial?.id === initialValues.rawMaterialId) ||
    t('modifiers.inventory.quantityRequired', { name: selectedRawMaterial?.name })

  const receivedUnitCost = selectedRawMaterial?.costPerUnit
  const parsedUnitCost =
    typeof receivedUnitCost === 'number' || (typeof receivedUnitCost === 'string' && receivedUnitCost.trim() !== '')
      ? Number(receivedUnitCost)
      : null
  const displayedUnitCost = parsedUnitCost !== null && Number.isFinite(parsedUnitCost) ? parsedUnitCost : null

  return (
    <div className="space-y-6">
      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
          <NoCerrarMientras guarda={updateModifierMutation.isPending} />
          <fieldset disabled={soloVer} className="min-w-0 space-y-6 [&:disabled_button]:pointer-events-none">
            {/* Basic Info Card */}
            <Card>
              <CardHeader>
                <CardTitle>{soloVer ? initialValues?.name : t('modifiers.editModifier.title', 'Edit Modifier')}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <FormField
                  control={form.control}
                  name="name"
                  rules={{ required: t('modifiers.editModifier.validation.nameRequired') }}
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('modifiers.editModifier.fields.name')}</FormLabel>
                      <FormControl>
                        <Input placeholder={t('modifiers.editModifier.fields.namePlaceholder')} {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="price"
                  rules={{ required: t('modifiers.editModifier.validation.priceRequired') }}
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('modifiers.editModifier.fields.price')}</FormLabel>
                      <FormControl>
                        <Input
                          type="number"
                          placeholder="0.00"
                          value={field.value}
                          onChange={e => {
                            const value = e.target.value
                            field.onChange(value === '' ? '' : parseFloat(value))
                          }}
                          onBlur={field.onBlur}
                          name={field.name}
                          ref={field.ref}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {/* SKU — el código de este extra en el OTRO sistema de caja (caja externa) */}
                <FormField
                  control={form.control}
                  name="sku"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('modifiers.editModifier.fields.sku')}</FormLabel>
                      <FormControl>
                        <Input placeholder={t('modifiers.editModifier.fields.skuPlaceholder')} autoComplete="off" {...field} />
                      </FormControl>
                      <FormDescription>{t('modifiers.editModifier.fields.skuHelp')}</FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {permiteRepetir && <MaxVecesField control={form.control} name="maxQuantity" />}

                {/* Duration delta */}
                <FormField
                  control={form.control}
                  name="durationMin"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('modifiers.editModifier.fields.durationMin')}</FormLabel>
                      <FormControl>
                        <div>
                          <Input
                            type="number"
                            min={0}
                            max={480}
                            step={5}
                            placeholder="0"
                            value={field.value ?? ''}
                            onChange={e => {
                              const v = e.target.value.trim()
                              if (v === '') return field.onChange(null)
                              const n = parseInt(v, 10)
                              field.onChange(Number.isFinite(n) ? n : null)
                            }}
                            onBlur={field.onBlur}
                            name={field.name}
                            ref={field.ref}
                          />
                        </div>
                      </FormControl>
                      <FormDescription>{t('modifiers.editModifier.fields.durationMinDescription')}</FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="active"
                  render={({ field }) => (
                    <FormItem className="flex flex-row items-center justify-between rounded-lg border p-4">
                      <div className="space-y-0.5">
                        <FormLabel className="text-base">{t('modifiers.editModifier.fields.active')}</FormLabel>
                        <FormDescription>{t('modifiers.editModifier.fields.activeDesc')}</FormDescription>
                      </div>
                      <FormControl>
                        <div>
                          <Switch checked={field.value} onCheckedChange={field.onChange} name={field.name} ref={field.ref} />
                        </div>
                      </FormControl>
                    </FormItem>
                  )}
                />
              </CardContent>
            </Card>

            {/* Inventory Tracking Card */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Package className="h-5 w-5" />
                  {t('modifiers.inventory.title', 'Inventory Tracking')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                {/* Track Inventory Toggle */}
                <FormField
                  control={form.control}
                  name="trackInventory"
                  render={({ field }) => (
                    <FormItem className="flex flex-row items-center justify-between rounded-lg border p-3">
                      <div className="space-y-0.5">
                        <FormLabel>{t('modifiers.inventory.trackInventory', 'Track Inventory')}</FormLabel>
                        <FormDescription>
                          {t('modifiers.inventory.trackInventoryDesc', 'Automatically deduct raw materials when this modifier is used')}
                        </FormDescription>
                      </div>
                      <FormControl>
                        <div>
                          <Switch
                            checked={field.value}
                            onCheckedChange={on => {
                              field.onChange(on)
                              if (on) setLinkedEnabled(false)
                            }}
                            aria-label={t('modifiers.inventory.trackInventory', 'Track Inventory')}
                            name={field.name}
                            ref={field.ref}
                          />
                        </div>
                      </FormControl>
                    </FormItem>
                  )}
                />

                {/* Inventory Fields - Only show when tracking is enabled */}
                {trackInventory && (
                  <>
                    {/* Inventory Mode Selection */}
                    <FormField
                      control={form.control}
                      name="inventoryMode"
                      render={({ field }) => (
                        <FormItem className="space-y-3">
                          <FormLabel>{t('modifiers.inventory.mode', 'Inventory Mode')}</FormLabel>
                          <FormControl>
                            <RadioGroup onValueChange={field.onChange} value={field.value || undefined} className="flex flex-col space-y-1">
                              <FormItem className="flex items-center space-x-3 space-y-0">
                                <FormControl>
                                  <RadioGroupItem value={ModifierInventoryMode.ADDITION} />
                                </FormControl>
                                <div className="space-y-0.5">
                                  <FormLabel className="font-normal">{t('modifiers.inventory.modeAddition', 'Addition (Extra)')}</FormLabel>
                                  <FormDescription className="text-xs">
                                    {t('modifiers.inventory.modeAdditionDesc', 'Adds extra ingredients to the order (e.g., "Extra Bacon")')}
                                  </FormDescription>
                                </div>
                              </FormItem>
                              <FormItem className="flex items-center space-x-3 space-y-0">
                                <FormControl>
                                  <RadioGroupItem value={ModifierInventoryMode.SUBSTITUTION} />
                                </FormControl>
                                <div className="space-y-0.5">
                                  <FormLabel className="font-normal">{t('modifiers.inventory.modeSubstitution', 'Substitution')}</FormLabel>
                                  <FormDescription className="text-xs">
                                    {t(
                                      'modifiers.inventory.modeSubstitutionDesc',
                                      'Replaces a recipe ingredient (e.g., "Almond Milk" instead of regular milk)',
                                    )}
                                  </FormDescription>
                                </div>
                              </FormItem>
                            </RadioGroup>
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    {/* Raw Material Selection */}
                    <FormField
                      control={form.control}
                      name="rawMaterialId"
                      rules={{ validate: id => Boolean(id) || t('modifiers.inventory.rawMaterialRequired') }}
                      render={() => (
                        <FormItem>
                          <FormLabel>{t('modifiers.inventory.rawMaterial', 'Raw Material')} *</FormLabel>

                          {/* Selected Raw Material Display */}
                          {selectedRawMaterial ? (
                            <div className="p-3 rounded-lg border border-border bg-primary/5">
                              <div className="flex items-center justify-between">
                                <div>
                                  <p className="text-sm font-medium text-foreground">{selectedRawMaterial.name}</p>
                                  <p className="text-xs text-muted-foreground">
                                    {tInventory('rawMaterials.fields.currentStock')}: {Number(selectedRawMaterial.currentStock).toFixed(2)}{' '}
                                    {formatUnit(selectedRawMaterial.unit)}
                                    {veCostos && displayedUnitCost !== null && (
                                      <>
                                        {' '}
                                        · {Currency(displayedUnitCost)} / {formatUnit(selectedRawMaterial.unit)}
                                      </>
                                    )}
                                  </p>
                                </div>
                                <Button type="button" variant="ghost" size="sm" onClick={handleClearRawMaterial}>
                                  <X className="h-4 w-4" />
                                </Button>
                              </div>
                            </div>
                          ) : (
                            <>
                              {/* Search Input */}
                              <div className="relative">
                                <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                                <Input
                                  placeholder={tInventory('rawMaterials.filters.search')}
                                  value={searchTerm}
                                  onChange={e => setSearchTerm(e.target.value)}
                                  className="pl-10"
                                />
                                {searchTerm !== debouncedSearchTerm && (
                                  <Loader2 className="absolute right-3 top-1/2 transform -translate-y-1/2 h-4 w-4 animate-spin text-muted-foreground" />
                                )}
                              </div>

                              {/* Raw Materials List */}
                              <ScrollArea className="h-[200px] rounded-lg border border-border">
                                {materialsLoading ? (
                                  <div className="flex items-center justify-center py-8">
                                    <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
                                  </div>
                                ) : rawMaterials && rawMaterials.length > 0 ? (
                                  <div className="p-2 space-y-1">
                                    {rawMaterials.map(material => (
                                      <button
                                        key={material.id}
                                        type="button"
                                        onClick={() => handleSelectRawMaterial(material)}
                                        className="w-full p-3 rounded-lg border border-transparent hover:border-border hover:bg-accent/50 transition-colors text-left"
                                      >
                                        <div className="flex items-center justify-between">
                                          <div>
                                            <p className="text-sm font-medium text-foreground">{material.name}</p>
                                            <p className="text-xs text-muted-foreground">
                                              {material.sku} · {formatUnit(material.unit)}
                                            </p>
                                          </div>
                                          <div className="text-right">
                                            {veCostos && (
                                              <p className="text-sm font-medium text-foreground">
                                                {Currency(Number(material.costPerUnit))}
                                              </p>
                                            )}
                                            <p className="text-xs text-muted-foreground">
                                              {Number(material.currentStock).toFixed(2)} {formatUnit(material.unit)}
                                            </p>
                                          </div>
                                        </div>
                                      </button>
                                    ))}
                                  </div>
                                ) : (
                                  <div className="flex items-center justify-center py-8">
                                    <p className="text-sm text-muted-foreground">{tInventory('common.noData')}</p>
                                  </div>
                                )}
                              </ScrollArea>
                            </>
                          )}
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    {/* Quantity and Unit - Only show when raw material is selected */}
                    {selectedRawMaterial && (
                      <div className="grid grid-cols-2 gap-4">
                        <FormField
                          control={form.control}
                          name="quantityPerUnit"
                          rules={{ validate: validarCantidad }}
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel>{t('modifiers.inventory.quantityPerUnit', 'Quantity per modifier')}</FormLabel>
                              <FormControl>
                                <Input
                                  type="number"
                                  step="0.01"
                                  min="0.01"
                                  placeholder="0.00"
                                  value={field.value ?? ''}
                                  onChange={e => field.onChange(e.target.value === '' ? null : parseFloat(e.target.value))}
                                />
                              </FormControl>
                              <FormDescription className="text-xs">
                                {t('modifiers.inventory.quantityPerUnitDesc', 'How much raw material is used per modifier')}
                              </FormDescription>
                              <FormMessage />
                            </FormItem>
                          )}
                        />

                        <FormField
                          control={form.control}
                          name="unit"
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel>{t('modifiers.inventory.unit', 'Unit')}</FormLabel>
                              <Select onValueChange={field.onChange} value={field.value || selectedRawMaterial.unit}>
                                <FormControl>
                                  <SelectTrigger>
                                    <SelectValue placeholder={t('modifiers.inventory.selectUnit', 'Select unit')} />
                                  </SelectTrigger>
                                </FormControl>
                                <SelectContent>
                                  {unidadesDelExtra(selectedRawMaterial.unit, field.value).map(unit => (
                                    <SelectItem key={unit} value={unit}>
                                      {getFullName(unit)}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                              {field.value && convertirUnidad(1, field.value, selectedRawMaterial.unit) === null && (
                                <FormDescription className="text-xs text-destructive">
                                  {t('modifiers.inventory.unitMismatch', {
                                    unit: getFullName(field.value).toLowerCase(),
                                    ingredientUnit: getFullName(selectedRawMaterial.unit).toLowerCase(),
                                  })}
                                </FormDescription>
                              )}
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                      </div>
                    )}
                  </>
                )}

                {/* «Este extra es un platillo del menú» (encargo 27771e): Pro y Premium (20-nov), excluye al ingrediente */}
                <LinkedProductField
                  venueId={venueId}
                  enabled={linkedEnabled}
                  onEnabledChange={setLinkedEnabled}
                  value={linkedProduct}
                  onChange={product => {
                    form.setValue('linkedProduct', product, { shouldDirty: true })
                    setShowLinkedRequired(false)
                  }}
                  showRequired={showLinkedRequired}
                />
              </CardContent>
            </Card>
          </fieldset>

          <div className="flex justify-end space-x-4">
            <Button type="button" variant="outline" onClick={onBack} disabled={updateModifierMutation.isPending}>
              {soloVer ? t('common:back') : t('modifiers.editModifier.buttons.cancel')}
            </Button>
            {/* Tras un error se queda prendido: pudo entrar, y regresar todo a como se abrió también es un cambio (hz:1d0a395d:D2). */}
            {!soloVer && (
              <Button
                type="submit"
                disabled={updateModifierMutation.isPending || (!form.formState.isDirty && !updateModifierMutation.isError)}
              >
                {updateModifierMutation.isPending ? t('modifiers.editModifier.buttons.saving') : t('modifiers.editModifier.buttons.save')}
              </Button>
            )}
          </div>
        </form>
      </Form>
    </div>
  )
}
