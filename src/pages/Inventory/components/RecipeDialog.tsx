import { useEffect, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useVerCostos } from '@/hooks/use-ver-costos'
import { Actualizando, AvisoDeCarga } from '@/components/AvisoDeCarga'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useToast } from '@/hooks/use-toast'
import { useUnitTranslation } from '@/hooks/use-unit-translation'
import { recipesApi, rawMaterialsApi, type Recipe, type CreateRecipeDto, type UpdateRecipeDto } from '@/services/inventory.service'
import { Loader2, Plus, Trash2, Package, Info, RefreshCw, Pencil, Check, X } from 'lucide-react'
import { Currency } from '@/utils/currency'
import { AddIngredientDialog } from './AddIngredientDialog'
import { InsigniaVariable } from './InsigniaVariable'
import { useAvisosDeGuardado } from './useAvisosDeGuardado'
import { aMilesimas, existencia } from '@/lib/existencia'
import { marcarViejas, useApertura, useConVieja } from '@/lib/lecturaVieja'
import { leerConPlazoTotal } from '@/lib/reintentoSinPermiso'
import { recipeCostBreakdown, recipeLineBatchCost } from '../recipeCost'

import { Alert, AlertDescription } from '@/components/ui/alert'
import { TapTooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { NoCerrarMientras } from '@/components/ui/no-cerrar-mientras'
import { costoDelRenglon, enUnidadDelInsumo } from '../recipeUnits'

interface ProductWithRecipe {
  id: string
  name: string
  price: number
  recipe?: Recipe
}

interface RecipeDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  mode: 'create' | 'edit'
  product: ProductWithRecipe | null
}

/** El vacío leído y el vacío escrito son el mismo: si no, dejarlo como estaba viajaría como «bórralo» (hz:2cf27d4c:D3). */
const minutosOVacio = (v: unknown) => (v === '' || v == null ? null : Number(v))

export function RecipeDialog({ open, onOpenChange, mode, product }: RecipeDialogProps) {
  const veCostos = useVerCostos()
  const { t } = useTranslation('inventory')
  const { t: tCommon } = useTranslation('common')
  const { getShortLabel } = useUnitTranslation()
  const { venueId } = useCurrentVenue()
  const { toast } = useToast()
  const avisos = useAvisosDeGuardado()
  const queryClient = useQueryClient()
  const [addIngredientOpen, setAddIngredientOpen] = useState(false)
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false)
  // El lápiz: uno a la vez, y es del ingrediente en su unidad, no del renglón (guardar la receta en otra computadora le cambia el id a todos). Mientras no
  // se escribe, enseña lo de la última lectura; `vista` es lo que enseñaba al empezar a escribir.
  const [lapiz, setLapiz] = useState<{ insumo: string; unidad: string; vista?: string; escrita?: string } | null>(null)
  const campoDelLapiz = useRef<HTMLInputElement>(null)
  // Track ingredients for create mode
  const [tempIngredients, setTempIngredients] = useState<
    Array<{
      rawMaterialId: string
      quantity: number
      unit: string
      isOptional?: boolean
      substituteNotes?: string
      isVariable?: boolean
      linkedModifierGroupId?: string | null
      linkedModifierGroupName?: string
    }>
  >([])

  const {
    register,
    handleSubmit,
    reset,
    getValues,
    watch,
    formState: { errors, dirtyFields },
  } = useForm<Omit<CreateRecipeDto, 'lines'>>({
    defaultValues: {
      portionYield: 1,
      prepTime: null,
      cookTime: null,
      notes: '',
    },
  })

  // Fetch recipe for edit mode
  const apertura = useApertura(open)
  const recipeKey = ['recipe', venueId, product?.id, apertura]
  const recipeQuery = useConVieja(
    useQuery({
      queryKey: recipeKey,
      queryFn: leerConPlazoTotal(async c => (await recipesApi.get(venueId, product!.id, c)).data.data as Recipe),
      retry: false, // los reintentos y el tope de 30 s son de `leerConPlazoTotal`
      enabled: !!venueId && !!product && mode === 'edit' && open,
      gcTime: 0,
    }),
    recipeKey,
  )
  const { data: recipe } = recipeQuery
  // La receta que ya llenó el formulario desde que se abrió.
  const [cargada, setCargada] = useState<string | null>(null)
  // Crear no lee nada. Al editar, sin la lectura no hay qué enseñar ni con qué comparar lo que se cambió; tras un «no sabemos si se guardó» tampoco sirve la
  // de antes: dejarla «como se ve» no viajaría (hz:2cf27d4c:D3). Se enseña ya que llenó el formulario, que mientras tanto recuerda lo de otra apertura.
  const lecturaLista = mode !== 'edit' || (!!recipe && cargada === recipe.id)
  const llenable = lecturaLista || (!!recipe && !recipeQuery.vieja)

  // Fetch raw materials to show names in create mode (use same cache as AddIngredientDialog)
  const { data: rawMaterialsData } = useQuery({
    queryKey: ['rawMaterials', venueId, ''],
    queryFn: async () => {
      const response = await rawMaterialsApi.getAll(venueId, { active: true })
      return response.data.data
    },
    enabled: !!venueId && open && mode === 'create',
  })

  // La receta se vuelve a leer después de guardar, quitar o agregar un ingrediente. Esa relectura no debe pisar lo que
  // el dueño escribió y aún no guarda (p. ej. «Porciones» de 24 a 12): sólo al abrir se carga todo desde la receta
  // (hz:ddfcd1d0:D15).
  useEffect(() => {
    if (!open) {
      setCargada(null)
      setLapiz(null)
    }
    if (open && mode === 'edit' && recipe && llenable) {
      reset(
        {
          portionYield: recipe.portionYield,
          prepTime: recipe.prepTime || null,
          cookTime: recipe.cookTime || null,
          notes: recipe.notes || '',
        },
        { keepDirtyValues: cargada === recipe.id },
      )
      setCargada(recipe.id)
    } else if (open && mode === 'create') {
      reset({
        portionYield: 1,
        prepTime: null,
        cookTime: null,
        notes: '',
      })
      setTempIngredients([]) // Clear temp ingredients
    }
  }, [open, mode, recipe, llenable, cargada, reset])

  const releer = () =>
    marcarViejas(
      queryClient,
      { queryKey: ['products-with-recipes'] },
      { queryKey: ['recipe', venueId, product?.id] },
      { queryKey: ['product-recipe', venueId, product?.id] },
      { queryKey: ['rawMaterials', venueId] },
    )

  const listo = (title: string) => {
    releer()
    toast({ title, variant: 'default' })
  }

  /** `alNoSaber`: si no se sabe si entró, la ventana se queda, vuelve a leer y enseña lo que quedó. Sin él (crear, eliminar) se cierra. */
  const fallo = (error: any, alNoSaber?: () => void, loQueQuedo = t('recipes.messages.saveUnknownShown')) => {
    releer()
    if (avisos.noSeSabe(error, product?.name, alNoSaber && loQueQuedo))
      return alNoSaber ? alNoSaber() : onOpenChange(false)
    toast({ title: tCommon('error'), description: error.response.data.message, variant: 'destructive' })
    // Otra persona ya la creó: se cierra para que se vea.
    if (error.response.data.message.toLowerCase().includes('already exists')) onOpenChange(false)
  }

  const createMutation = useMutation({
    mutationFn: (data: CreateRecipeDto) => recipesApi.create(venueId, product!.id, data),
    onSuccess: () => {
      listo(t('recipes.messages.created'))
      onOpenChange(false)
      reset()
      setTempIngredients([])
    },
    onError: error => fallo(error),
  })

  // Lo que cambió de la receta y la cantidad del lápiz abierto van en una sola petición: entra todo o nada, con un solo aviso (hz:2cf27d4c:D3).
  const soloCantidad = ({ lineQuantity, ...cambios }: UpdateRecipeDto) => !!lineQuantity && !Object.keys(cambios).length
  const updateMutation = useMutation({
    mutationFn: (data: UpdateRecipeDto) => recipesApi.update(venueId, product!.id, data),
    onSuccess: (_, data) => {
      setLapiz(null)
      if (soloCantidad(data)) return listo(t('recipes.messages.ingredientUpdated', { defaultValue: 'Ingrediente actualizado' }))
      // La ventana sigue abierta y mientras guardaba no se pudo escribir: lo que se ve es lo guardado, y desde ahí se cuenta el siguiente cambio.
      // Sin esto volvería a viajar encima de lo que otra persona guarde después.
      reset(getValues(), { keepValues: true })
      listo(t('recipes.messages.updated'))
    },
    onError: (error: any, data) => {
      // Otra persona quitó ese ingrediente o le cambió la unidad: esa cantidad ya no tiene dónde ir; lo demás sigue escrito.
      if (error.response?.data?.code === 'RECIPE_LINE_CHANGED') setLapiz(null)
      // Sin saber si entró, se llena otra vez con lo que diga la lectura nueva: lo escrito ya se mandó. Lo que no se mandó se queda.
      const alNoSaber = () => {
        setLapiz(null)
        if (!soloCantidad(data)) setCargada(null)
      }
      fallo(error, alNoSaber, t(soloCantidad(data) ? 'recipes.messages.saveUnknownLines' : 'recipes.messages.saveUnknownShown'))
    },
  })

  const deleteMutation = useMutation({
    mutationFn: () => recipesApi.delete(venueId, product!.id),
    onSuccess: () => {
      listo(t('recipes.messages.deleted'))
      onOpenChange(false)
      reset()
    },
    onError: error => fallo(error),
  })

  /** Lo que el lápiz abierto tiene por mandar. `{}`: nada, o no cambió (regresaría la que otra persona acaba de poner). `null`: no sirve, y ya se dijo. Si no
   *  sirve y su campo ya no está a la vista (otra persona quitó el ingrediente o le cambió la unidad), no hay qué corregir ni qué mandar. */
  const cantidadDelLapiz = (): UpdateRecipeDto | null => {
    if (lapiz?.escrita === undefined || parseFloat(lapiz.escrita) === Number(lapiz.vista)) return {}
    const quantity = parseFloat(lapiz.escrita)
    if (quantity > 0 && aMilesimas(quantity) === quantity) return { lineQuantity: { rawMaterialId: lapiz.insumo, unit: lapiz.unidad, quantity } }
    if (!campoDelLapiz.current) return {}
    toast({ title: t('recipes.messages.quantityNeeded'), variant: 'destructive' })
    campoDelLapiz.current.focus()
    return null
  }
  /** La palomita, o tocar el lápiz de otro (`siguiente`): lo escrito se guarda antes de pasar. */
  const cerrarLapiz = (siguiente: typeof lapiz = null) => {
    const data = cantidadDelLapiz()
    if (data?.lineQuantity) return !avisos.sinInternet() && updateMutation.mutate(data, { onSuccess: () => setLapiz(siguiente) })
    if (data) setLapiz(siguiente)
  }

  const removeIngredientMutation = useMutation({
    mutationFn: (recipeLineId: string) => recipesApi.removeLine(venueId, product!.id, recipeLineId),
    onSuccess: () => listo(t('recipes.messages.ingredientRemoved')),
    onError: error => fallo(error, () => undefined, t('recipes.messages.saveUnknownLines')),
  })

  const onSubmit = (data: Omit<CreateRecipeDto, 'lines'>) => {
    if (avisos.sinInternet()) return
    if (mode === 'create') {
      // For create mode, validate we have at least one ingredient
      if (tempIngredients.length === 0) {
        toast({
          title: 'Error',
          description: 'At least one ingredient is required',
          variant: 'destructive',
        })
        return
      }
      const payload: CreateRecipeDto = {
        ...data,
        lines: tempIngredients,
      }
      createMutation.mutate(payload)
    } else {
      if (!recipe) return
      // Sólo lo que se tocó: lo demás regresaría lo que otra persona acaba de cambiar (hz:2cf27d4c:D3). También la cantidad que siga escrita sin su palomita.
      const cambios = Object.fromEntries(Object.entries(data).filter(([campo]) => dirtyFields[campo as keyof typeof dirtyFields]))
      const cantidad = cantidadDelLapiz()
      if (cantidad) updateMutation.mutate({ ...cambios, ...cantidad })
    }
  }

  const handleDeleteRecipe = () => {
    setDeleteConfirmOpen(true)
  }

  const handleDeleteConfirm = () => {
    if (!avisos.sinInternet()) deleteMutation.mutate()
  }

  const isLoading = createMutation.isPending || updateMutation.isPending || deleteMutation.isPending
  const guardando = isLoading || removeIngredientMutation.isPending
  // Al pasar de un lápiz a otro, el campo sale apagado hasta que llega la receta: `autoFocus` no le sirve. A quien ya escribe en otro lado no se le quita.
  const lapizListo = !guardando && !recipeQuery.vieja && lapiz?.insumo
  useEffect(() => {
    if (lapizListo && !document.activeElement?.matches('input, textarea')) campoDelLapiz.current?.focus()
  }, [lapizListo])

  if (!product) return null

  const ingredients = recipe?.lines || []
  // `recipe.totalCost` ya es el costo de UNA porción (con las porciones guardadas) y se enseña tal cual, el mismo
  // centavo que en el detalle y la lista. La tanda es esa porción × las porciones guardadas. Sólo si el dueño cambia las porciones
  // sin guardar, la tanda no cambia y se reparte entre las nuevas.
  const savedPortionYield = recipe && recipe.portionYield > 0 ? recipe.portionYield : 1
  const recipeCost = recipe ? recipeCostBreakdown(recipe) : { costPerPortion: 0, batchCost: 0 }
  const totalCost = recipeCost.batchCost
  const portionYield = watch('portionYield') || 1
  const costPerServing = portionYield === savedPortionYield ? recipeCost.costPerPortion : totalCost / portionYield
  const salePrice = Number(product.price)

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <NoCerrarMientras guarda={guardando} />
          <DialogHeader>
            <DialogTitle>
              {mode === 'create' ? t('recipes.add') : t('recipes.edit')} - {product.name}
            </DialogTitle>
            <DialogDescription>{mode === 'create' ? t('recipes.subtitle') : `${tCommon('edit')} ${product.name}`}</DialogDescription>
          </DialogHeader>

          <AvisoDeCarga query={recipeQuery} hayDatos={lecturaLista} />
          {!lecturaLista && (llenable || recipeQuery.isFetching) ? (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
            </div>
          ) : !lecturaLista ? (
            recipe === null && <p className="py-8 text-center text-sm text-muted-foreground">{t('recipes.messages.noRecipe')}</p>
          ) : (
            <form onSubmit={handleSubmit(onSubmit)}>
              {/* Mientras guarda nada se toca: ni lo escrito, ni otro renglón, ni «Cancelar». */}
              <fieldset disabled={guardando} className="contents space-y-6">
                {/* Recipe Metadata */}
                <div className="grid grid-cols-3 gap-4">
                  <div className="space-y-2">
                    <div className="flex items-center gap-2">
                      <Label htmlFor="portionYield">{t('recipes.fields.portionYield')} *</Label>
                      <TooltipProvider delayDuration={200}>
                        <TapTooltip>
                          <TooltipTrigger asChild>
                            <Info className="h-4 w-4 text-muted-foreground cursor-help" />
                          </TooltipTrigger>
                          <TooltipContent className="max-w-sm bg-popover text-popover-foreground border border-border" side="right">
                            <div className="space-y-2 text-sm">
                              <p className="font-semibold">{t('recipes.portionYieldHelp.title')}</p>
                              <p>{t('recipes.portionYieldHelp.description')}</p>
                              <div className="space-y-1 text-xs">
                                <p className="font-medium">{t('recipes.portionYieldHelp.examples')}</p>
                                <ul className="list-disc list-inside space-y-0.5 text-muted-foreground">
                                  <li>{t('recipes.portionYieldHelp.example1')}</li>
                                  <li>{t('recipes.portionYieldHelp.example2')}</li>
                                  <li>{t('recipes.portionYieldHelp.example3')}</li>
                                </ul>
                              </div>
                            </div>
                          </TooltipContent>
                        </TapTooltip>
                      </TooltipProvider>
                    </div>
                    <Input
                      id="portionYield"
                      type="number"
                      step="1"
                      min="1"
                      {...register('portionYield', { required: true, valueAsNumber: true, min: 1 })}
                    />
                    {errors.portionYield && <p className="text-xs text-destructive">{t('validation.requiredMinValue', { value: '1' })}</p>}
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="prepTime">{t('recipes.fields.prepTime')}</Label>
                    <Input id="prepTime" type="number" step="1" {...register('prepTime', { setValueAs: minutosOVacio })} />
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="cookTime">{t('recipes.fields.cookTime')}</Label>
                    <Input id="cookTime" type="number" step="1" {...register('cookTime', { setValueAs: minutosOVacio })} />
                  </div>
                </div>

                {/* Cost Summary */}
                {veCostos && mode === 'edit' && recipe && (
                  <div className="p-4 rounded-lg bg-muted border border-border">
                    <div className="grid grid-cols-3 gap-4">
                      <div>
                        <p className="text-xs text-muted-foreground">{t('recipes.fields.totalCost')}</p>
                        <p className="text-lg font-bold text-foreground">{Currency(totalCost)}</p>
                      </div>
                      <div>
                        <p className="text-xs text-muted-foreground">{t('recipes.fields.costPerServing')}</p>
                        <p className="text-lg font-bold text-foreground">{Currency(costPerServing)}</p>
                      </div>
                      <div>
                        <p className="text-xs text-muted-foreground">{t('pricing.fields.foodCostPercentage')}</p>
                        <p className="text-lg font-bold text-foreground">
                          {/* Sin precio de venta no hay porcentaje («Infinity%»). */}
                          {Number.isFinite(salePrice) && salePrice > 0 ? `${((costPerServing / salePrice) * 100).toFixed(1)}%` : '—'}
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                {/* Ingredients List: con la receta de antes a la vista, el lápiz ofrecería la cantidad vieja y ✓ la regresaría. */}
                <fieldset disabled={mode === 'edit' && recipeQuery.vieja} className="space-y-3">
                  {mode === 'edit' && <Actualizando query={recipeQuery} />}
                  <div className="flex items-center justify-between">
                    <Label>{t('recipes.ingredients.title')}</Label>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="border border-border"
                      onClick={() => setAddIngredientOpen(true)}
                    >
                      <Plus className="h-4 w-4 mr-1" />
                      {t('recipes.addIngredient')}
                    </Button>
                  </div>

                  {(mode === 'create' && tempIngredients.length === 0) || (mode === 'edit' && ingredients.length === 0) ? (
                    <Alert>
                      <AlertDescription>
                        {t('recipes.messages.noRecipe')} - {t('recipes.addIngredient').toLowerCase()}
                      </AlertDescription>
                    </Alert>
                  ) : (
                    <div className="max-h-[330px] overflow-y-auto rounded-md border border-border">
                      <div className="space-y-2 p-3">
                        {mode === 'create'
                          ? tempIngredients.map((line, index) => {
                              // Find the raw material name from the fetched data
                              const rawMaterial = rawMaterialsData?.find(rm => rm.id === line.rawMaterialId)
                              const ingredientName = rawMaterial?.name || line.rawMaterialId
                              const costPerUnit = rawMaterial ? Number(rawMaterial.costPerUnit) : 0
                              const lineCost = costoDelRenglon(line, rawMaterial)

                              return (
                                <div
                                  key={index}
                                  className="flex items-center gap-3 p-3 rounded-lg border border-border bg-card hover:bg-accent/50 transition-colors"
                                >
                                  <div className="flex items-center justify-center w-10 h-10 rounded-lg bg-primary/10 border border-border">
                                    {line.isVariable ? (
                                      <RefreshCw className="h-5 w-5 text-amber-500" />
                                    ) : (
                                      <Package className="h-5 w-5 text-primary" />
                                    )}
                                  </div>

                                  <div className="flex-1">
                                    <div className="flex items-center gap-2">
                                      <p className="text-sm font-medium text-foreground">
                                        {ingredientName}
                                        {line.isOptional && (
                                          <span className="ml-2 text-xs text-muted-foreground">({t('recipes.ingredients.optional')})</span>
                                        )}
                                      </p>
                                      {line.isVariable && <InsigniaVariable grupo={line.linkedModifierGroupName} />}
                                    </div>
                                    <p className="text-xs text-muted-foreground">
                                      {existencia(Number(line.quantity))} {getShortLabel(line.unit)}
                                      {veCostos && rawMaterial && (
                                        <>
                                          {' '}
                                          × {Currency(costPerUnit)} = {Currency(lineCost)}
                                        </>
                                      )}
                                    </p>
                                  </div>

                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => setTempIngredients(prev => prev.filter((_, i) => i !== index))}
                                  >
                                    <Trash2 className="h-4 w-4 text-destructive" />
                                  </Button>
                                </div>
                              )
                            })
                          : ingredients.map(line => {
                              // `costPerServing` es un campo DERIVADO: llega null si a la receta
                              // nunca se le recalculo el costo (pasa en los venues del demo), y
                              // entonces cada ingrediente se pintaba en $0.00 aunque el costo total
                              // de la receta fuera correcto — el dueno concluia que sus insumos no
                              // cuestan nada. Cuando falta, se calcula igual que en modo `create`,
                              // con datos que ya estan en pantalla.
                              // Lo que cuesta en la tanda, igual que la suma de «Costo Total».
                              const lineCost = recipeLineBatchCost(line, savedPortionYield) ?? costoDelRenglon(line, line.rawMaterial)
                              const isEditing = lapiz?.insumo === line.rawMaterialId && lapiz.unidad === line.unit
                              const guardada = Number(line.quantity).toString()
                              const cantidad = lapiz?.escrita ?? guardada
                              return (
                                <div
                                  key={line.rawMaterialId} // no `line.id`: al cambiar, el campo perdía el foco a media cantidad
                                  className="flex items-center gap-3 p-3 rounded-lg border border-border bg-card hover:bg-accent/50 transition-colors"
                                >
                                  <div className="flex items-center justify-center w-10 h-10 rounded-lg bg-primary/10 border border-border">
                                    {line.isVariable ? (
                                      <RefreshCw className="h-5 w-5 text-amber-500" />
                                    ) : (
                                      <Package className="h-5 w-5 text-primary" />
                                    )}
                                  </div>

                                  <div className="flex-1">
                                    <div className="flex items-center gap-2">
                                      <p className="text-sm font-medium text-foreground">
                                        {line.rawMaterial.name}
                                        {line.isOptional && (
                                          <span className="ml-2 text-xs text-muted-foreground">({t('recipes.ingredients.optional')})</span>
                                        )}
                                      </p>
                                      {line.isVariable && <InsigniaVariable grupo={line.linkedModifierGroup?.name} />}
                                    </div>
                                    {isEditing ? (
                                      <div className="flex items-center gap-2 mt-1">
                                        <Input
                                          type="number"
                                          step="0.001"
                                          min="0.001"
                                          required
                                          ref={campoDelLapiz}
                                          value={cantidad}
                                          onChange={e => setLapiz({ ...lapiz, vista: lapiz.vista ?? guardada, escrita: e.target.value })}
                                          className="h-8 w-28 text-sm"
                                          onKeyDown={e => {
                                            if (e.key === 'Enter') {
                                              e.preventDefault()
                                              cerrarLapiz()
                                            }
                                            if (e.key === 'Escape') setLapiz(null)
                                          }}
                                        />
                                        <span className="text-xs text-muted-foreground">{getShortLabel(line.unit)}</span>
                                      </div>
                                    ) : (
                                      <p className="text-xs text-muted-foreground">
                                        {existencia(Number(line.quantity))} {getShortLabel(line.unit)}
                                        {line.unit !== line.rawMaterial.unit && (
                                          <span className="ml-1 text-muted-foreground/70">
                                            (= {existencia(enUnidadDelInsumo(Number(line.quantity), line.unit, line.rawMaterial.unit))}{' '}
                                            {getShortLabel(line.rawMaterial.unit)})
                                          </span>
                                        )}
                                        {veCostos && (
                                          <>
                                            {' × '}
                                            {Currency(Number(line.rawMaterial.costPerUnit))}/{getShortLabel(line.rawMaterial.unit)} ={' '}
                                            {Currency(lineCost)}
                                          </>
                                        )}
                                      </p>
                                    )}
                                  </div>

                                  {isEditing ? (
                                    <>
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        onClick={() => cerrarLapiz()}
                                        disabled={!(parseFloat(cantidad) > 0)}
                                        title={tCommon('save', { defaultValue: 'Guardar' })}
                                      >
                                        {updateMutation.isPending ? (
                                          <Loader2 className="h-4 w-4 animate-spin" />
                                        ) : (
                                          <Check className="h-4 w-4 text-green-600" />
                                        )}
                                      </Button>
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        onClick={() => setLapiz(null)}
                                        title={tCommon('cancel', { defaultValue: 'Cancelar' })}
                                      >
                                        <X className="h-4 w-4" />
                                      </Button>
                                    </>
                                  ) : (
                                    <>
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        onClick={() => cerrarLapiz({ insumo: line.rawMaterialId, unidad: line.unit })}
                                        title={tCommon('edit', { defaultValue: 'Editar' })}
                                      >
                                        <Pencil className="h-4 w-4 text-muted-foreground" />
                                      </Button>
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        onClick={() => !avisos.sinInternet() && removeIngredientMutation.mutate(line.id)}
                                        title={tCommon('delete', { defaultValue: 'Eliminar' })}
                                      >
                                        <Trash2 className="h-4 w-4 text-destructive" />
                                      </Button>
                                    </>
                                  )}
                                </div>
                              )
                            })}
                      </div>
                    </div>
                  )}
                </fieldset>

                {/* Notes */}
                <div className="space-y-2">
                  <Label htmlFor="notes">{t('recipes.fields.notes')}</Label>
                  <Textarea id="notes" rows={3} {...register('notes')} />
                </div>

                <DialogFooter className="flex justify-between">
                  <div>
                    {mode === 'edit' && (
                      <Button type="button" variant="destructive" onClick={handleDeleteRecipe}>
                        {t('recipes.delete')}
                      </Button>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                      {tCommon('cancel', { defaultValue: 'Cancelar' })}
                    </Button>
                    <Button type="submit">
                      {isLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                      {t('save')}
                    </Button>
                  </div>
                </DialogFooter>
              </fieldset>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* Add Ingredient Dialog */}
      <AddIngredientDialog
        open={addIngredientOpen}
        onOpenChange={setAddIngredientOpen}
        product={product}
        mode={mode}
        onAddTempIngredient={ingredient => {
          if (mode === 'create') {
            setTempIngredients(prev => [...prev, ingredient])
          }
        }}
      />

      {/* Delete Recipe Confirmation Dialog */}
      <ConfirmDialog
        open={deleteConfirmOpen}
        onOpenChange={setDeleteConfirmOpen}
        title={t('recipes.delete')}
        description={`${tCommon('confirm')}? ${t('recipes.delete')} "${product.name}"`}
        confirmText={tCommon('delete')}
        cancelText={tCommon('cancel', { defaultValue: 'Cancelar' })}
        variant="destructive"
        onConfirm={handleDeleteConfirm}
      />
    </>
  )
}
