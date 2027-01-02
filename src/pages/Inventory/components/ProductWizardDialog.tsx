import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { useVerCostos } from '@/hooks/use-ver-costos'
import { esNoEncontrado, falloDeCarga } from '@/lib/falloDeCarga'
import { existencia } from '@/lib/existencia'
import { invalidarLecturas, useApertura } from '@/lib/lecturaVieja'
import { esSinPermiso } from '@/lib/reintentoSinPermiso'
import { FullScreenModal } from '@/components/ui/full-screen-modal'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Switch } from '@/components/ui/switch'
import { SearchCombobox, type SearchComboboxItem } from '@/components/search-combobox'
import { SatKeyPicker } from '@/components/SatKeyPicker'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useToast } from '@/hooks/use-toast'
import { VenderEnCanales } from '@/pages/Delivery/components/VenderEnCanales'
import { useVenderEnCanales, type EnvioVenderEn } from '@/pages/Delivery/components/useVenderEnCanales'
import { useImageUploader } from '@/hooks/use-image-uploader'
import { useUnitTranslation } from '@/hooks/use-unit-translation'
import { costoDelRenglon, enUnidadDelInsumo } from '../recipeUnits'
import { useTierFeatureAccess } from '@/hooks/use-tier-feature-access'
import { accessQueryKey } from '@/hooks/access-query-key'
import { useAccess } from '@/hooks/use-access'
import {
  productWizardApi,
  rawMaterialsApi,
  recipesApi,
  type InventoryMethod,
  type ProductType,
  type RecipeLine,
  type EditProductWithInventoryDto,
  type RecetaVista,
} from '@/services/inventory.service'
import { getMenuCategories, getModifierGroups, IVA_QUERY_KEY, type BloqueoIva } from '@/services/menu.service'
import {
  bloqueosDelError,
  esperaDelIva,
  ConfirmarEncendidoIva,
  SelectorIva,
  useEstadoIva,
  type TratamientoElegible,
} from '@/pages/Menu/Products/components/SelectorIva'
import {
  Loader2,
  Check,
  Package,
  Beef,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  Info,
  UtensilsCrossed,
  Calendar,
  Ticket,
  Download,
  Heart,
  Users,
  ImagePlus,
  Grid3X3,
  Pencil,
  ChefHat,
  ChevronDown,
  Receipt,
  Crown,
  Layers,
  RefreshCw,
} from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { TapTooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { Currency } from '@/utils/currency'
import Cropper from 'react-easy-crop'
import { AddIngredientDialog } from './AddIngredientDialog'
import { InsigniaVariable } from './InsigniaVariable'
import { SimpleConfirmDialog } from './SimpleConfirmDialog'
import { ProductOptionalSection } from './ProductOptionalSection'
import { usePrintStations } from '@/hooks/use-print-stations'
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogCancel, AlertDialogAction } from '@/components/ui/alert-dialog'
import { PrintStationField } from '@/components/PrintStationField'
import { MarcaDelProductoField } from '@/pages/Menu/Products/components/MarcaDelProductoField'
import { limpiarMarca, marcasKey } from '@/pages/Menu/Products/marcaDelProducto'
import { useAvisosDeGuardado } from './useAvisosDeGuardado'
import { NoCerrarMientras } from '@/components/ui/no-cerrar-mientras'
import api from '@/api'
import { cn, includesNormalized } from '@/lib/utils'
import { useMasterCatalogError } from '@/features/master-catalog/use-master-catalog-error'
import { isCanonicalProductType, productTypeLabel } from '@/lib/product-types'
import { VenueTierBadge } from '@/components/venue-tier-badge'
import { useNombreDelPlan } from '@/hooks/usePlanOffer'
import { usePlanQueTrae } from '@/hooks/usePlanQueTrae'
import { VARIANTES_INICIALES, VariantsSection, type ValorVariantes } from '@/features/product-variants/components/VariantsSection'
import {
  filaParaServidor,
  limpiarOpciones,
  validarFilas,
  validarOpciones,
} from '@/features/product-variants/combinations'
import { mensajeDeVariantes } from '@/features/product-variants/errors'
import { VariantNotice } from '@/features/product-variants/components/VariantNotice'
import { sinCamposDelPadre } from '@/features/product-variants/families'
import { useInvalidarCatalogo } from '@/features/product-variants/hooks'
import { createProductGroup } from '@/services/productGroups.service'
import { ALLOWED_GROUP_TYPES, type CreateGroupBody } from '@/types/productGroup'

// Icon mapping for product types
const PRODUCT_TYPE_ICONS: Record<ProductType, React.ElementType> = {
  REGULAR: Package,
  FOOD_AND_BEV: UtensilsCrossed,
  APPOINTMENTS_SERVICE: Calendar,
  CLASS: Users,
  EVENT: Ticket,
  DIGITAL: Download,
  DONATION: Heart,
  OTHER: Package,
}

// Product type labels: los mismos de la ficha de edición (`@/lib/product-types`, W1).

// Types that don't use inventory tracking
const NO_INVENTORY_TYPES: ProductType[] = ['APPOINTMENTS_SERVICE', 'CLASS', 'DIGITAL', 'DONATION']

// Types that don't use category (digital goods, donations)
// Note: services/classes DO use categories (e.g. "Hair", "Nails", "Yoga", "Spinning")
const NO_CATEGORY_TYPES: ProductType[] = ['DIGITAL', 'DONATION']

// Types that don't use modifier groups (services, classes, digital goods, donations)
const NO_MODIFIER_GROUP_TYPES: ProductType[] = ['APPOINTMENTS_SERVICE', 'CLASS', 'DIGITAL', 'DONATION']

type OptionalSectionId = 'variants' | 'inventory' | 'codes' | 'weight' | 'modifiers' | 'preparation' | 'description' | 'fiscal'
type OptionalOpener = OptionalSectionId | 'recipe'
// Con variantes, cada combinación lleva su código, su peso y sus existencias: estas secciones se ocultan y la familia no las manda.
const SECCIONES_QUE_OCULTAN_VARIANTES: OptionalSectionId[] = ['codes', 'weight', 'inventory']

interface ProductWizardDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onSuccess?: (productId: string) => void
  mode: 'create' | 'edit'
  productId?: string
  productType?: ProductType | null
}

interface Step1FormData {
  name: string
  description?: string
  /** Marca (hz:5fad4f26:D18), sólo para reportes. Vacía = sin marca. */
  brand?: string | null
  price: number
  // Venta por peso: price pasa a ser precio/kg y el backend fuerza unit=KILOGRAM.
  soldByWeight?: boolean
  categoryId?: string
  imageUrl?: string
  modifierGroups?: Array<{ label: string; value: string }>
  type?: ProductType
  duration?: number | null
  maxParticipants?: number | null
  // Optional inventory codes — SKU auto-generated by backend if left empty.
  sku?: string
  gtin?: string
  // Optional SAT fiscal codes (CFDI). Only shown/sent when the venue has the
  // CFDI feature; products inherit their category's keys when left empty.
  satProductKey?: string | null
  satUnitKey?: string | null
  // Optional print-station override — where this item's kitchen/service ticket
  // prints. null (or omitted) inherits from the product's category.
  printStationId?: string | null
}

interface Step2FormData {
  useInventory: boolean
  inventoryMethod?: InventoryMethod
}

interface Step3SimpleStockFormData {
  unit: string // Unit of measurement (UNIT, KILOGRAM, etc.)
  initialStock: number
  costPerUnit: number
  reorderPoint: number
}

interface Step3RecipeFormData {
  portionYield: number
  prepTime?: number
  cookTime?: number
  notes?: string
  ingredients: Array<{
    rawMaterialId: string
    rawMaterialName?: string
    quantity: number
    unit: string
    isOptional: boolean // Always boolean, not optional
    substituteNotes?: string
    isVariable?: boolean
    linkedModifierGroupId?: string | null
    linkedModifierGroupName?: string
  }>
}

// Los ingredientes de la receta guardada, como los usa el formulario.
const ingredientesLeidos = (lines: RecipeLine[]): Step3RecipeFormData['ingredients'] =>
  lines.map(line => ({
    rawMaterialId: line.rawMaterialId,
    rawMaterialName: line.rawMaterial?.name,
    quantity: Number(line.quantity),
    unit: line.unit,
    isOptional: line.isOptional || false,
    substituteNotes: line.substituteNotes,
    isVariable: line.isVariable,
    linkedModifierGroupId: line.linkedModifierGroupId,
    linkedModifierGroupName: line.linkedModifierGroup?.name,
  }))

// La receta como viaja al actualizarla: un dato vacío es `null`, que lo quita.
const recetaComoViaja = ({ portionYield, prepTime = null, cookTime = null, notes = null, ingredients }: Step3RecipeFormData) => ({
  portionYield,
  prepTime,
  cookTime,
  notes,
  lines: ingredients,
})
type RecetaComoViaja = ReturnType<typeof recetaComoViaja>

// Para saber si algo cambió: un campo vacío es lo mismo sea `null`, '', NaN o que no venga, y no importa en qué orden llegó.
const conDatos = (campos: object | null) =>
  JSON.stringify(
    Object.entries(campos ?? {})
      .filter(([, valor]) => valor !== undefined && valor !== null && valor !== '' && !Number.isNaN(valor))
      .sort(([a], [b]) => (a < b ? -1 : 1)),
    // Ni el nombre de un grupo de extras (otra persona lo pudo renombrar; cuenta cuál es) ni los saltos de Windows, que el campo cambia solo.
    (llave, valor) => (llave === 'label' ? undefined : typeof valor === 'string' ? valor.replace(/\r\n/g, '\n') : valor),
  )

// Lo que se guarda al editar: el producto y, si se tocó, sus existencias o su receta.
interface Edicion {
  venueId: string
  productId: string
  nombre: string
  product: Record<string, unknown>
  inventory?: EditProductWithInventoryDto['inventory']
  expectedRecipe: RecetaVista | null
}

// Section header component (from RawMaterialDialog style)
const SectionHeader = ({ icon: Icon, title, className }: { icon: React.ElementType; title: string; className?: string }) => (
  <div className={cn('flex items-center gap-3 mb-6', className)}>
    <div className="p-2.5 rounded-xl bg-primary/10">
      <Icon className="h-5 w-5 text-primary" />
    </div>
    <h2 className="text-lg font-semibold">{title}</h2>
  </div>
)

// Field with tooltip component
const FieldLabel = ({ htmlFor, label, required, tooltip }: { htmlFor: string; label: string; required?: boolean; tooltip?: string }) => (
  <div className="flex items-center gap-2 mb-2">
    <Label htmlFor={htmlFor} className="text-sm font-medium">
      {label} {required && <span className="text-destructive">*</span>}
    </Label>
    {tooltip && (
      <TooltipProvider delayDuration={200}>
        <TapTooltip>
          <TooltipTrigger asChild>
            <Info className="h-4 w-4 text-muted-foreground cursor-help" />
          </TooltipTrigger>
          <TooltipContent className="max-w-sm bg-popover text-popover-foreground border border-border">
            <p className="text-sm">{tooltip}</p>
          </TooltipContent>
        </TapTooltip>
      </TooltipProvider>
    )}
  </div>
)

export function ProductWizardDialog({ open, onOpenChange, onSuccess, mode, productId, productType }: ProductWizardDialogProps) {
  const veCostos = useVerCostos()
  const { t, i18n } = useTranslation('inventory')
  const { t: tCommon } = useTranslation('common')
  const { t: tCfdi } = useTranslation('cfdi')
  const { t: tMenu } = useTranslation('menu') // el texto del toast de los bloqueos del IVA vive con el selector (menu.json)
  const { hasAccess: hasCfdi } = useTierFeatureAccess('CFDI')
  // Recipe-based products belong to the advanced-inventory feature (INVENTORY_TRACKING = Premium 👑),
  // exactly like the Recipes page. Free venues without an explicit grant cannot build recipe products.
  // na1d52b5: la receta (y editar las piezas de un producto que ya existe) siguen COMO HOY: las decide el plan del panel y, al guardar,
  // el candado del SERVIDOR. Decidirlas con la recomendación del SERVIDOR abría una familia de casos con respuestas viejas (Codex r4-r8).
  const {
    hasAccess: hasInventoryTracking,
    requiredTier: planDeLaReceta,
    requiredPlan: planNuevoDeLaReceta,
  } = useTierFeatureAccess('INVENTORY_TRACKING')
  // El plan que trae la receta, de las listas del SERVIDOR; `null` = ya ningún plan la trae. Con planes libres, su nombre (Básico).
  const nombreDelTierDeLaReceta = useNombreDelPlan(planDeLaReceta ?? 'PREMIUM')
  const nombreDelPlanDeLaReceta = planNuevoDeLaReceta?.nombre ?? nombreDelTierDeLaReceta
  const recetaBloqueadaPorPlan =
    planDeLaReceta === null ? t('billing:featureGate.notInPlans') : t('wizard.step2.recipePremiumLocked', { plan: nombreDelPlanDeLaReceta })
  const { venue, venueId, venueSlug, fullBasePath } = useCurrentVenue()
  const handleMasterCatalogError = useMasterCatalogError(venue?.organizationId)
  const navigate = useNavigate()
  const isSpanish = i18n.language.startsWith('es')
  const { toast } = useToast()
  const avisos = useAvisosDeGuardado()
  const { getShortLabel } = useUnitTranslation()
  const queryClient = useQueryClient()

  const [openSections, setOpenSections] = useState<Set<OptionalSectionId>>(new Set())
  const removedSections = useRef(new Set<OptionalSectionId>())
  const fiscalInitialized = useRef(false)
  const [sectionToRemove, setSectionToRemove] = useState<OptionalSectionId | null>(null)
  const { data: printStations } = usePrintStations(open ? venueId : null)
  const hasPrintStations = (printStations ?? []).some(station => station.active)

  // Single-step wizard - no step navigation needed
  const [createdProductId, setCreatedProductId] = useState<string | undefined>(productId)
  const sesion = useRef(0) // sube cada vez que el asistente se cierra (ver handleWizardComplete)
  // Al editar sólo viaja lo que esta persona cambió (hz:2cf27d4c:D3): lo distinto de `cargado`, lo que la ventana enseñó al abrir. Si otra
  // persona cambió el precio, la marca o la foto mientras tanto, guardar otro dato no lo regresa.
  const cargado = useRef<Step1FormData | null>(null)
  const llevabaInventario = useRef(false) // al abrir: con el control prendido o con un método puesto
  // La receta que se enseñó: `campos`, para mandar sólo lo que cambió; `vista`, para que el SERVIDOR compruebe que siga siendo ésa.
  const recetaLeida = useRef<{ campos?: RecetaComoViaja; enPantalla?: Step3RecipeFormData; vista: RecetaVista | null } | null>(null)
  const sesionGuardando = useRef<number | null>(null) // de qué apertura es el guardado en camino (ver pedirCerrar)
  const inventarioLeido = useRef<Step3SimpleStockFormData | null>(null) // lo que el formulario enseñó al abrir: tocar = distinto de esto
  // El método que se enseñó al abrir (`undefined` = no se pudo leer). Con el seguimiento apagado puede conservarlo (la app móvil lo deja
  // así): lo que se vio es «sin inventario». Viaja con lo que toca el inventario: si otra persona lo convirtió a receta, cambiar el mínimo
  // no la borra.
  const metodoLeido = useRef<InventoryMethod | null | undefined>(undefined)
  const seguimientoApagado = useRef(false)
  const metodoVisto = () => (seguimientoApagado.current ? null : metodoLeido.current)
  const marcarEnvio = () => {
    sesionGuardando.current = sesion.current
    return { sesion: sesion.current }
  }
  // D1 «Vender en» (sólo en el alta de UN producto): lo marcado viaja en las variables del alta, así una respuesta tardía aplica lo de
  // SU envío y no lo de otra apertura. Con el asistente cerrado o en edición no se consultan los canales.
  const venderEn = useVenderEnCanales(venueId ?? '', {}, open && mode === 'create')
  const reiniciarVenderEn = venderEn.reiniciar
  const [selectedInventoryMethod, setSelectedInventoryMethod] = useState<InventoryMethod | null>(null)
  const [addIngredientOpen, setAddIngredientOpen] = useState(false)

  // Store wizard data in state (only submit on final step)
  const [step1Data, setStep1Data] = useState<Step1FormData | null>(null)
  const [_step2Data, setStep2Data] = useState<Step2FormData | null>(null)
  const [highlightAddButton, setHighlightAddButton] = useState(false)
  const [advancedRecipeOpen, setAdvancedRecipeOpen] = useState(false)

  // Track if we've already loaded existing data to prevent overwriting user changes
  const [hasLoadedExistingData, setHasLoadedExistingData] = useState(false)
  const [hasLoadedProductDetails, setHasLoadedProductDetails] = useState(false)
  const [categorySearch, setCategorySearch] = useState('')
  const [modifierGroupSearch, setModifierGroupSearch] = useState('')

  // IVA por producto (6b), sólo en modo edición: lo elegido (si el dueño lo tocó), los bloqueos del 409 y el guardado en espera
  // del aviso de primer encendido. `resetWizard` los limpia: un IVA elegido y abandonado no viaja en otro guardado.
  const [iva, setIva] = useState<TratamientoElegible | undefined>()
  const [bloqueosIva, setBloqueosIva] = useState<BloqueoIva[] | undefined>()
  const [porConfirmarIva, setPorConfirmarIva] = useState<Step1FormData | null>(null)
  const [porQuitarReceta, setPorQuitarReceta] = useState<Step1FormData | null>(null)

  // Step 1 Form
  const step1Form = useForm<Step1FormData>({
    defaultValues: {
      name: '',
      description: '',
      brand: null,
      price: undefined,
      soldByWeight: false,
      categoryId: '',
      imageUrl: '',
      modifierGroups: [],
      sku: '',
      gtin: '',
      satProductKey: null,
      satUnitKey: null,
      printStationId: null,
    },
  })

  // In edit mode, productType prop may be null — resolve from loaded product data
  // step1Form 'type' is populated by useEffect from existingProduct
  const effectiveProductType: ProductType | null = productType ?? (step1Form.watch('type') as ProductType | undefined) ?? null

  // Step 2 Form (always start with default values, will be updated by useEffect)
  const step2Form = useForm<Step2FormData>({
    defaultValues: {
      useInventory: false,
      inventoryMethod: 'QUANTITY' as InventoryMethod, // Default to avoid undefined
    },
  })

  // Step 3 Simple Stock Form
  const step3SimpleForm = useForm<Step3SimpleStockFormData>({
    defaultValues: {
      unit: 'UNIT', // Default to pieces
      initialStock: undefined, // No default value - user must enter
      costPerUnit: undefined,
      reorderPoint: 10,
    },
  })

  // Step 3 Recipe Form
  const step3RecipeForm = useForm<Step3RecipeFormData>({
    defaultValues: {
      portionYield: 1,
      prepTime: undefined,
      cookTime: undefined,
      notes: '',
      ingredients: [],
    },
  })

  // Image uploader hook
  const {
    uploading,
    imageUrl,
    imageForCrop,
    crop,
    zoom,
    onCropComplete,
    handleFileUpload,
    handleCropConfirm,
    handleFileRemove,
    resetImage,
    setImageForCrop,
    setCrop,
    setZoom,
  } = useImageUploader(`venues/${venueSlug}/productos`, step1Form.watch('name') || '', { minWidth: 320, minHeight: 320 })

  // Handle image delete
  const handleDeleteImage = () => {
    handleFileRemove()
    step1Form.setValue('imageUrl', '', { shouldDirty: true })
  }
  // La foto pasa al formulario cuando ya subió, no al tocar «Confirmar»: si la subida falla, se conserva la que tenía.
  useEffect(() => {
    if (imageUrl) step1Form.setValue('imageUrl', imageUrl, { shouldDirty: true })
  }, [imageUrl, step1Form])

  // Fetch recommendations for inventory usage
  const recomendacionesQuery = useQuery({
    // Encargo 27fd34 (Codex r1 #3): cuelga del acceso de la persona (`accessQueryKey`) A PROPÓSITO. TanStack invalida por prefijo: entrar
    // o salir de «ver como» y un cambio de permisos (los dos invalidan el acceso) vuelven a preguntar; con una clave propia quedaba la
    // respuesta de la sesión anterior.
    queryKey: [...accessQueryKey(venueId), 'inventory-recommendations'],
    queryFn: async () => {
      const response = await productWizardApi.shouldUseInventory(venueId)
      return response.data.data
    },
    enabled: !!venueId && open,
    // Un reintento como máximo (la petición no se repite sola por la red, `shouldUseInventory`), con 10 s cada uno: si no contesta,
    // el aviso sale en ~21 s, no «Cargando…» sin fin (na1d52b5, Codex r4 #8 y r5 #3). Un 4xx (p. ej. 403) es definitivo: no se reintenta,
    // así el «sí» de antes no sigue a la vista mientras se reintenta (Codex r11 #3).
    retry: (veces, error) => {
      const estado = (error as { response?: { status?: number } } | null)?.response?.status
      return veces < 1 && !(estado !== undefined && estado >= 400 && estado < 500)
    },
  })
  // Si la consulta falló o se pausó sin red (aunque haya una respuesta de antes), no se usa la vieja: la sección lo dice (Codex r9 #3). Y
  // mientras se reintenta tras un error, tampoco: «Cargando…» hasta que conteste (r10 #3).
  // Tampoco mientras espera su reintento tras un fallo (un 503): TanStack sigue en «éxito» con la respuesta de antes (Codex r12 #1).
  const recommendations =
    recomendacionesQuery.isError || recomendacionesQuery.failureCount > 0 || falloDeCarga(recomendacionesQuery)
      ? undefined
      : recomendacionesQuery.data
  // na1d52b5 (17-nov-2026): contar piezas al DAR DE ALTA es de todos los planes (founder, 29-sep, «B»): lo dice la opción QUANTITY de la
  // recomendación, que en un SERVIDOR nuevo no cambia con el plan ni con quien pregunta (una respuesta vieja dice lo mismo; uno viejo no
  // la habilita sin Premium y todo queda como antes). Editar las piezas de un producto que ya existe sigue siendo Premium (Codex r1).
  const opciones = recommendations?.options as Array<{ type?: string; enabled?: boolean }> | undefined
  const opcionPiezas = opciones?.find(o => o.type === 'QUANTITY')
  const opcionReceta = opciones?.find(o => o.type === 'RECIPE')
  // Al dar de alta decide la opción del SERVIDOR (encargo 27fd34, Codex r1 #2): con Premium también dice si ESTA persona puede guardar
  // con inventario (le quitaron `inventory:update`, «ver como»). Un SERVIDOR viejo sin opciones: como antes, el plan. Al editar, como hoy.
  const puedeContarPiezas =
    mode === 'create'
      ? opcionPiezas
        ? opcionPiezas.enabled === true
        : !!recommendations?.hasInventoryFeature
      : !!recommendations?.hasInventoryFeature
  // Empezar a contar piezas pide lo que cuesta cada una (hz:e255fb63:D1): sin «Ver costos» sólo se mueven las de un producto que ya las lleva.
  const piezasPidenCosto = !veCostos && (mode === 'create' || metodoLeido.current !== 'QUANTITY')
  // La receta, con la MISMA regla que hoy: al dar de alta pide el «sí» del SERVIDOR (ahora su opción RECIPE, que también mira el permiso)
  // y el plan del panel (Codex r9 #2). Al editar, como hoy.
  const recetaDisponible =
    hasInventoryTracking &&
    (mode === 'edit' || (opcionReceta ? opcionReceta.enabled === true : !!recommendations?.hasInventoryFeature))
  // Encargo 27fd34 (Codex r2 #3): el negocio ya tiene Premium y lo que falta es el PERMISO de esta persona (o es «ver como»): nada de
  // «Mejorar a Premium» ni etiqueta Premium; se dice el porqué del SERVIDOR.
  const recetaSinPermiso = mode === 'create' && !!recommendations?.hasInventoryFeature && hasInventoryTracking && !recetaDisponible
  // Encargo 27fd34 (Codex r13 #1): al dar de alta CON inventario, mientras el SERVIDOR vuelve a contestar si se puede (al regresar a la
  // pestaña, al reintentar), no se guarda con el «sí» de antes: «Crear» espera la respuesta nueva (a quien le quitaron el permiso le
  // saldría un 403). Sin inventario no espera. Si la consulta se pausa sin red, `isFetching` es false y decide `falloDeCarga`, como hoy.
  const revisandoAccesoDeInventario =
    mode === 'create' &&
    recomendacionesQuery.isFetching &&
    step2Form.watch('useInventory') === true &&
    !(effectiveProductType && NO_INVENTORY_TYPES.includes(effectiveProductType))

  // Fetch raw materials for recipe ingredients
  const insumosQuery = useQuery({
    queryKey: ['raw-materials', venueId],
    queryFn: async () => {
      const response = await rawMaterialsApi.getAll(venueId)
      return response.data.data
    },
    enabled: !!venueId && open && selectedInventoryMethod === 'RECIPE',
  })
  const { data: rawMaterialsData } = insumosQuery

  // Lo que se recuerda de otra vez no llena el formulario: pudo cambiar en la ficha, en otra computadora o en la tablet, y aquí ya no se corregía.
  const apertura = useApertura(open)

  // Fetch existing product data in edit mode
  const progresoQuery = useQuery({
    queryKey: ['product-wizard-progress', venueId, productId, apertura],
    queryFn: async () => {
      if (!productId) return null
      const response = await productWizardApi.getWizardProgress(venueId, productId)
      return response.data.data
    },
    enabled: !!venueId && !!productId && mode === 'edit' && open,
    gcTime: 0,
  })
  const { data: existingProductData, isLoading: isLoadingExistingData } = progresoQuery

  // Fetch full product details in edit mode (for name, price, description, etc.)
  const productoQuery = useQuery({
    queryKey: ['product-detail', venueId, productId, apertura],
    queryFn: async () => {
      if (!productId) return null
      const response = await api.get(`/api/v1/dashboard/venues/${venueId}/products/${productId}`)
      return response.data.data
    },
    enabled: !!venueId && !!productId && mode === 'edit' && open,
    gcTime: 0,
  })
  const { data: existingProduct, isLoading: isLoadingProduct } = productoQuery
  const ivaActual = existingProduct?.ivaTratamiento
  // Otras pantallas abren el asistente por id: si es una variante, nombre, descripción, categoría, foto, extras, impresora, claves SAT e
  // IVA son del padre — se ven deshabilitados y NO se mandan (deshabilitar no basta: `description: ''` cuenta como cambio ⇒ 409).
  const esVariante = mode === 'edit' && !!existingProduct?.productGroupId
  // Sin permiso la ventana sirve para ver, como la de un producto con variantes; antes dejaba escribir y al guardar tronaba (hz:e8fc64b1:D6).
  // Sin saber su puesto (no ha llegado o falló) no se apaga: decide el SERVIDOR.
  const { can, role } = useAccess()
  const soloVer = mode === 'edit' && !!role && !can('menu:update')
  const fotoFija = esVariante || soloVer

  // Fetch full recipe data - always try to load in edit mode (recipe existence overrides inventoryMethod)
  const recetaQuery = useQuery({
    queryKey: ['product-recipe', venueId, productId, apertura],
    queryFn: async () => {
      if (!productId) return null
      try {
        const response = await recipesApi.get(venueId, productId)
        return response.data.data
      } catch (error) {
        // Sólo un 404 significa «sin receta». Tragarse un fallo dejaba guardar una receta vacía encima de la real.
        if (esNoEncontrado(error)) return null
        throw error
      }
    },
    enabled: !!venueId && !!productId && mode === 'edit' && open,
    gcTime: 0,
  })
  const existingRecipeData = recetaQuery.data
  // Con la receta sin leer no se arma otra: al llegar borraría lo escrito. Un «no tiene» de una lectura anterior también se espera.
  const recetaSinLeer =
    mode === 'edit' && !!productId && !recetaLeida.current && (recetaQuery.data === undefined || (recetaQuery.data === null && recetaQuery.isFetching))

  // Fetch menu categories for category dropdown
  const { data: categories, isLoading: isCategoriesLoading } = useQuery({
    queryKey: ['menu-categories', venueId],
    queryFn: () => getMenuCategories(venueId),
    enabled: !!venueId && open,
  })

  // Fetch modifier groups for modifier groups dropdown
  const { data: modifierGroups, isLoading: isModifierGroupsLoading } = useQuery({
    queryKey: ['modifier-groups', venueId],
    queryFn: () => getModifierGroups(venueId!),
    enabled: !!venueId && open,
  })

  // Memoized category options for SearchCombobox
  const categoryOptions = useMemo<SearchComboboxItem[]>(
    () =>
      (categories || []).map(cat => ({
        id: cat.id,
        label: cat.name,
      })),
    [categories],
  )

  // Filtered category options based on search
  const filteredCategoryOptions = useMemo(
    () => (categorySearch.trim() ? categoryOptions.filter(opt => includesNormalized(opt.label ?? '', categorySearch)) : categoryOptions),
    [categoryOptions, categorySearch],
  )

  // Selected category label for display
  const watchedCategoryId = step1Form.watch('categoryId')
  const selectedCategoryLabel = useMemo(
    () => categoryOptions.find(c => c.id === watchedCategoryId)?.label || '',
    [categoryOptions, watchedCategoryId],
  )

  // Single mutation: Create product with inventory in one call
  const createProductWithInventoryMutation = useMutation({
    mutationFn: ({
      venderEn: _canales,
      ...data
    }: {
      product: Step1FormData
      inventory: Step2FormData
      simpleStock?: Step3SimpleStockFormData
      recipe?: Step3RecipeFormData
      venderEn: EnvioVenderEn
    }) => {
      return productWizardApi.createProductWithInventory(venueId, data)
    },
    onMutate: marcarEnvio,
    onSettled: (_data, _error, _variables, contexto) => {
      if (contexto?.sesion === sesion.current) sesionGuardando.current = null
    },
    onSuccess: async (response, variables, contexto) => {
      const productId = response.data.data.productId
      if (contexto?.sesion === sesion.current) setCreatedProductId(productId) // el de un alta anterior no se cuela en la siguiente

      toast({
        title: t('wizard.success'),
        description: t('wizard.successMessage'),
        variant: 'default',
      })
      // Aunque el asistente ya se haya cerrado o reabierto: lo marcado en ESTE envío.
      await venderEn.aplicar(productId, { ...variables.venderEn, alta: true })

      handleWizardComplete(contexto?.sesion, venueId, productId)
    },
    onError: (error: any) => {
      if (handleMasterCatalogError(error)) return
      toast({
        title: tCommon('error'),
        description: error.response?.data?.message || t('wizard.error'),
        variant: 'destructive',
      })
    },
  })

  // Producto con variantes (Tarea 5): sólo en el alta y en los tipos que admiten familia. Con el plan sin resolver, la casilla
  // sale apagada (nunca se abre lo de pago con estado desconocido); en Gratis, además, con la etiqueta Pro.
  const { t: tv } = useTranslation('variants')
  // Los planes que traen las variantes, de la versión vigente (null = ninguno: sin plan que recomendar).
  const planQueTrae = usePlanQueTrae()
  const planesDeVariantes = planQueTrae('PRODUCT_VARIANTS')
  const casillaBloqueada = planesDeVariantes ? tv('alta.casillaBloqueada', { planes: planesDeVariantes.planes }) : t('billing:featureGate.notInPlans')
  const accesoVariantes = useTierFeatureAccess('PRODUCT_VARIANTS')
  const puedeVariantes = accesoVariantes.hasAccess && accesoVariantes.isResolved
  const tipoAdmiteVariantes = (ALLOWED_GROUP_TYPES as readonly string[]).includes(String(effectiveProductType ?? ''))
  const [conVariantes, setConVariantes] = useState(false)
  const [variantes, setVariantes] = useState<ValorVariantes>(VARIANTES_INICIALES)
  const [costoVaciado, setCostoVaciado] = useState(false) // cambió entre pieza y peso y se le vació el costo que había escrito
  const [confirmarDescartar, setConfirmarDescartar] = useState(false) // «¿Descartar cambios?» (ver pedirCerrar)
  const conVariantesActiva = mode === 'create' && tipoAdmiteVariantes && conVariantes
  const enviando = useRef(false) // isPending no cambia entre dos clics del mismo instante
  const invalidarCatalogo = useInvalidarCatalogo()
  const crearFamilia = useMutation({
    mutationFn: (body: CreateGroupBody) => createProductGroup(venueId!, body),
    onMutate: marcarEnvio,
    onSuccess: (_data, _body, contexto) => {
      toast({ title: tv('alta.creada') })
      handleWizardComplete(contexto?.sesion) // el mismo cierre que el alta normal (invalida ['products', venueId], lo mismo que useInvalidarCatalogo)
    },
    onError: error => {
      // Tras CUALQUIER error se relee: el reintento automático de src/api.ts pudo haber creado la familia (409 nombre ya usado).
      void invalidarCatalogo(venueId!)
      if (handleMasterCatalogError(error)) return
      toast({ title: tCommon('error'), description: mensajeDeVariantes(error, tv, planesDeVariantes), variant: 'destructive' })
    },
    onSettled: (_data, _error, _variables, contexto) => {
      if (contexto?.sesion !== sesion.current) return
      enviando.current = false
      sesionGuardando.current = null
    },
  })

  // Editar guarda TODO en una petición (hz:2cf27d4c:D3): queda todo o nada. Mientras guarda, la ventana no se cierra ni se edita.
  const guardarEdicion = useMutation({
    networkMode: 'always', // sin internet falla y lo dice; TanStack la dejaría esperando para mandarla después
    mutationFn: ({ venueId: enVenue, productId: deProducto, product, inventory, expectedRecipe }: Edicion) =>
      inventory
        ? productWizardApi.editProduct(enVenue, deProducto, { product, inventory, expectedRecipe })
        : api.put(`/api/v1/dashboard/venues/${enVenue}/products/${deProducto}`, product, { soloConNumero: true }),
    onMutate: marcarEnvio,
    onSuccess: (_respuesta, { venueId: enVenue, productId: deProducto }, contexto) => {
      // Es una edición: el texto de la ficha («Producto guardado»), no el del alta («Producto creado»).
      toast({ title: tMenu('products.detail.toasts.saved'), description: tMenu('products.detail.toasts.savedDesc'), variant: 'default' })
      handleWizardComplete(contexto?.sesion, enVenue, deProducto)
    },
    onError: (error: any, { venueId: enVenue, productId: deProducto, nombre }, contexto) => {
      // No se sabe si entró: seguir editando sobre lo de antes podría pisar lo recién guardado o una venta. Se cierra, se relee y se dice.
      if (avisos.noSeSabe(error, nombre)) return handleWizardComplete(contexto?.sesion, enVenue, deProducto)
      if (handleMasterCatalogError(error)) return
      // El aviso pide volver a abrirlo: que entonces enseñe lo de ahora, no la copia con la que se rechazó. Lo escrito no se toca.
      if (error.response?.data?.code === 'PRODUCT_CHANGED') releerProducto(enVenue, deProducto)
      const bloqueos = bloqueosDelError(error)
      if (contexto?.sesion === sesion.current) setBloqueosIva(bloqueos)
      toast({
        title: tCommon('error'),
        // Con bloqueos del IVA, el toast manda a la lista de junto al selector (el texto del servidor termina en «…esto:» sin la lista).
        description: bloqueos ? tMenu('iva.bloqueos.toast') : error.response?.data?.message || t('wizard.error'),
        variant: bloqueos || esperaDelIva(error) ? 'default' : 'destructive', // bloqueos y esperas del IVA: nunca en rojo
      })
    },
    onSettled: (_data, _error, _variables, contexto) => {
      if (contexto?.sesion !== sesion.current) return
      enviando.current = false
      sesionGuardando.current = null
    },
  })

  const releerProducto = (venue: typeof venueId, producto: typeof productId) => {
    for (const lectura of ['product', 'product-detail', 'product-wizard-progress', 'product-recipe', 'recipe'])
      void invalidarLecturas(queryClient, { queryKey: [lectura, venue, producto], refetchType: 'all' })
  }

  // Handle wizard completion. `sesionDelEnvio` (de onMutate): si el asistente se cerró desde que se envió, el guardado sólo refresca la
  // lista; NO cierra ni limpia el alta que se haya abierto después (Codex r3 #3).
  const handleWizardComplete = (sesionDelEnvio?: number, venueDelEnvio = venueId, productoCompletado = createdProductId) => {
    queryClient.invalidateQueries({ queryKey: ['products', venueDelEnvio] })
    queryClient.invalidateQueries({ queryKey: ['products-with-recipes', venueDelEnvio] })
    queryClient.invalidateQueries({ queryKey: IVA_QUERY_KEY(venueDelEnvio) }) // el primer encendido pudo prender el IVA por producto
    queryClient.invalidateQueries({ queryKey: marcasKey(venueDelEnvio) }) // una marca nueva sale en el selector de los demás productos
    // Llenan el formulario una sola vez al abrir: con la copia de antes, guardar sin tocar nada devolvía todo a como estaba.
    releerProducto(venueDelEnvio, productoCompletado)
    if (sesionDelEnvio !== undefined && sesionDelEnvio !== sesion.current) return

    if (onSuccess && productoCompletado) {
      onSuccess(productoCompletado)
    }

    // Reset flag before closing so next opening loads fresh data
    setHasLoadedExistingData(false)

    // Reset and close
    resetWizard()
    onOpenChange(false)
  }

  // Reset wizard state - wrapped in useCallback to prevent infinite loop
  const resetWizard = useCallback(() => {
    setOpenSections(new Set())
    removedSections.current.clear()
    fiscalInitialized.current = false
    setSectionToRemove(null)
    setCreatedProductId(productId)
    setSelectedInventoryMethod(null)
    setStep1Data(null)
    setStep2Data(null)
    setHighlightAddButton(false)
    setAdvancedRecipeOpen(false)
    setHasLoadedExistingData(false)
    setHasLoadedProductDetails(false)
    inventarioLeido.current = null
    metodoLeido.current = undefined
    seguimientoApagado.current = false
    setIva(undefined)
    setBloqueosIva(undefined)
    setPorConfirmarIva(null)
    setPorQuitarReceta(null)
    setConVariantes(false) // el asistente sigue montado al cerrarse: el siguiente alta arranca sin la casilla
    setCategorySearch('') // igual: con lo buscado antes, el siguiente producto enseñaba otra categoría
    setModifierGroupSearch('')
    reiniciarVenderEn() // igual: la siguiente apertura arranca con «Vender en» como está cada canal
    enviando.current = false
    setVariantes(VARIANTES_INICIALES)
    setCostoVaciado(false)
    setConfirmarDescartar(false) // la X durante el guardado no deja la pregunta abierta tras cerrar
    resetImage()
    step1Form.reset()
    step2Form.reset()
    step3SimpleForm.reset()
    step3RecipeForm.reset()
    cargado.current = null
    recetaLeida.current = null
    llevabaInventario.current = false
  }, [productId, step1Form, step2Form, step3SimpleForm, step3RecipeForm, resetImage, reiniciarVenderEn])

  // Handle dialog close
  useEffect(() => {
    if (!open) {
      sesion.current += 1
      resetWizard()
    }
  }, [open, resetWizard])

  // Load existing product data into step1Form in edit mode
  // Uses its own flag (hasLoadedProductDetails) independent from inventory data loading
  useEffect(() => {
    if (open && mode === 'edit' && existingProduct && !isLoadingProduct && !hasLoadedProductDetails) {
      // Populate step1Form with existing product data
      step1Form.setValue('name', existingProduct.name || '')
      step1Form.setValue('description', existingProduct.description || '')
      step1Form.setValue('brand', limpiarMarca((existingProduct as { brand?: string | null }).brand))
      step1Form.setValue('price', Number(existingProduct.price) || 0)
      step1Form.setValue('soldByWeight', (existingProduct as any).soldByWeight ?? false)
      step1Form.setValue('categoryId', existingProduct.categoryId || '')
      step1Form.setValue('imageUrl', existingProduct.imageUrl || '')
      step1Form.setValue('sku', (existingProduct as any).sku || '')
      step1Form.setValue('gtin', (existingProduct as any).gtin || '')

      // SAT fiscal codes (CFDI) — prefill so the picker shows the saved key.
      step1Form.setValue('satProductKey', (existingProduct as any).satProductKey ?? null)
      step1Form.setValue('satUnitKey', (existingProduct as any).satUnitKey ?? null)

      // Print-station override — prefill so the selector shows the saved station.
      step1Form.setValue('printStationId', (existingProduct as any).printStationId ?? null)

      // Load modifier groups if available
      // modifierGroups is the junction table (ProductModifierGroup[]), each with a .group relation
      if (existingProduct.modifierGroups && existingProduct.modifierGroups.length > 0) {
        // hz:960ee149:D1: el orden de la caja es el `displayOrder`; no se confía en cómo llegue la lista.
        const modifierGroupsForForm = [...existingProduct.modifierGroups]
          .sort((a: any, b: any) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0))
          .map((mg: any) => ({
            label: mg.group?.name ?? mg.name,
            value: mg.group?.id ?? mg.groupId ?? mg.id,
          }))
        step1Form.setValue('modifierGroups', modifierGroupsForForm)
      }

      // Set product type if available
      if (existingProduct.type) {
        step1Form.setValue('type', existingProduct.type as ProductType)
      }

      // Load service/class specific fields
      if (existingProduct.duration != null) {
        step1Form.setValue('duration', existingProduct.duration)
      }
      if (existingProduct.maxParticipants != null) {
        step1Form.setValue('maxParticipants', existingProduct.maxParticipants)
      }

      cargado.current = structuredClone(step1Form.getValues())
      if (existingProduct.trackInventory !== false) llevabaInventario.current = true
      else seguimientoApagado.current = true
      setHasLoadedProductDetails(true)
    }
  }, [open, mode, existingProduct, isLoadingProduct, hasLoadedProductDetails, step1Form])

  // Load existing inventory data in edit mode
  useEffect(() => {
    // Only load data ONCE when first opening the wizard
    // This prevents overwriting user changes when they modify inventory settings
    if (
      open &&
      mode === 'edit' &&
      existingProductData &&
      !isLoadingExistingData &&
      !hasLoadedExistingData &&
      !removedSections.current.has('inventory')
    ) {
      const { inventoryMethod, details } = existingProductData
      metodoLeido.current = (inventoryMethod as InventoryMethod) ?? null

      // ✅ WORLD-CLASS: inventoryMethod column is the SOURCE OF TRUTH
      // Recipe data should only be loaded if inventoryMethod === 'RECIPE'
      // This ensures the UI matches the database state, not orphaned recipe data

      if (inventoryMethod) {
        llevabaInventario.current = true
        step2Form.setValue('useInventory', true)
        step2Form.setValue('inventoryMethod', inventoryMethod as InventoryMethod)
        setSelectedInventoryMethod(inventoryMethod as InventoryMethod)

        // Load QUANTITY data
        if (inventoryMethod === 'QUANTITY' && details) {
          step3SimpleForm.setValue('initialStock', details.currentStock || 0)
          // Sin costo capturado el campo queda vacío, no en 0: el mínimo del campo no frena «Guardar» por un dato que nadie escribió.
          if (details.costPerUnit > 0) step3SimpleForm.setValue('costPerUnit', details.costPerUnit)
          step3SimpleForm.setValue('reorderPoint', details.minimumStock ?? 10) // el SERVIDOR lo manda como `minimumStock`; 0 es válido
        }
        if (inventoryMethod === 'QUANTITY') inventarioLeido.current = step3SimpleForm.getValues()
      } else {
        step2Form.setValue('useInventory', false)
        step2Form.setValue('inventoryMethod', 'QUANTITY' as InventoryMethod) // Keep a default to avoid undefined
      }

      // Mark that we've loaded the data once
      setHasLoadedExistingData(true)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- step2Form, step3SimpleForm, step3RecipeForm are stable refs from useForm
  }, [open, mode, existingProductData, isLoadingExistingData, hasLoadedExistingData])

  // La receta, en cuanto se ve la sección de recetas y ya llegó: también la guardada de un producto que hoy va por cantidad. Una sola vez: si
  // después se relee, no pisa lo escrito. Una sin ingredientes también es una receta.
  useEffect(() => {
    if (!open || mode !== 'edit' || selectedInventoryMethod !== 'RECIPE' || recetaSinLeer || recetaLeida.current) return
    // «No tiene receta» también es lo que se vio: si alguien le crea una mientras se arma otra aquí, no cae encima de lo escrito.
    if (!existingRecipeData) {
      recetaLeida.current = { vista: null }
      return
    }
    const { id, portionYield, prepTime = null, cookTime = null, notes = null, lines = [] } = existingRecipeData
    step3RecipeForm.setValue('portionYield', portionYield || 1)
    step3RecipeForm.setValue('prepTime', prepTime)
    step3RecipeForm.setValue('cookTime', cookTime)
    step3RecipeForm.setValue('notes', notes || '')
    step3RecipeForm.setValue('ingredients', ingredientesLeidos(lines))
    recetaLeida.current = {
      campos: recetaComoViaja(cleanRecipeDataForBackend(step3RecipeForm.getValues())),
      enPantalla: structuredClone(step3RecipeForm.getValues()),
      vista: {
        id,
        portionYield,
        prepTime,
        cookTime,
        notes,
        lines: lines.map(l => ({
          rawMaterialId: l.rawMaterialId,
          quantity: Number(l.quantity),
          unit: l.unit,
          isOptional: !!l.isOptional,
          substituteNotes: l.substituteNotes ?? null,
          isVariable: !!l.isVariable,
          linkedModifierGroupId: l.linkedModifierGroupId ?? null,
        })),
      },
    }
  }, [open, mode, selectedInventoryMethod, existingRecipeData, recetaSinLeer, step3RecipeForm])

  useEffect(() => {
    if (!open) return
    const saved: OptionalSectionId[] = []
    if (hasCfdi && !fiscalInitialized.current) {
      saved.push('fiscal')
      fiscalInitialized.current = true
    }
    if (mode === 'edit' && hasLoadedProductDetails && existingProduct) {
      if (existingProduct.sku || existingProduct.gtin) saved.push('codes')
      if (existingProduct.description) saved.push('description')
      if (existingProduct.soldByWeight) saved.push('weight')
      if (existingProduct.modifierGroups?.length) saved.push('modifiers')
      if (existingProduct.printStationId) saved.push('preparation')
      if (hasCfdi && (existingProduct.satProductKey || existingProduct.satUnitKey)) saved.push('fiscal')
    }
    if (mode === 'edit' && hasLoadedExistingData && existingProductData?.inventoryMethod) saved.push('inventory')
    setOpenSections(current => {
      const additions = saved.filter(id => !current.has(id) && !removedSections.current.has(id))
      return additions.length ? new Set([...current, ...additions]) : current
    })
  }, [open, mode, hasCfdi, hasLoadedProductDetails, existingProduct, hasLoadedExistingData, existingProductData, existingRecipeData])

  // Helper function to clean recipe data for backend (remove rawMaterialName)
  const cleanRecipeDataForBackend = (recipeData: Step3RecipeFormData) => {
    // ✅ FIX: Clean optional fields (prepTime, cookTime, notes) to avoid sending null/undefined/NaN
    // ✅ FIX: Explicitly map ingredients to ensure all required fields are present
    // ✅ FIX: Filter out ingredients with invalid rawMaterialId

    const validIngredients = recipeData.ingredients
      .filter(ingredient => {
        // Only include ingredients with valid rawMaterialId
        return ingredient.rawMaterialId && typeof ingredient.rawMaterialId === 'string' && ingredient.rawMaterialId.trim().length > 0
      })
      .map(ingredient => ({
        rawMaterialId: ingredient.rawMaterialId.trim(),
        quantity: ingredient.quantity,
        unit: ingredient.unit,
        isOptional: ingredient.isOptional ?? false,
        ...(ingredient.substituteNotes && { substituteNotes: ingredient.substituteNotes }),
        // Siempre viaja, también apagado: sin él, el SERVIDOR conserva lo que ese ingrediente tenía.
        isVariable: ingredient.isVariable ?? false,
        linkedModifierGroupId: ingredient.linkedModifierGroupId ?? null,
      }))

    const cleanedData: any = {
      portionYield: recipeData.portionYield,
      ingredients: validIngredients,
    }

    // Only include prepTime if it's a valid number
    if (recipeData.prepTime && !isNaN(recipeData.prepTime) && recipeData.prepTime > 0) {
      cleanedData.prepTime = recipeData.prepTime
    }

    // Only include cookTime if it's a valid number
    if (recipeData.cookTime && !isNaN(recipeData.cookTime) && recipeData.cookTime > 0) {
      cleanedData.cookTime = recipeData.cookTime
    }

    // Only include notes if it's not empty
    if (recipeData.notes && recipeData.notes.trim().length > 0) {
      cleanedData.notes = recipeData.notes
    }

    return cleanedData
  }

  const fotoDe = (d: Step1FormData) => d.imageUrl?.trim() || null
  const needsCategory = effectiveProductType ? !NO_CATEGORY_TYPES.includes(effectiveProductType as ProductType) : true
  const needsModifiers = effectiveProductType ? !NO_MODIFIER_GROUP_TYPES.includes(effectiveProductType as ProductType) : true
  const comoViaja = (d: Step1FormData): Record<string, unknown> => {
    const trimmedSku = d.sku?.trim()
    const trimmedGtin = d.gtin?.trim()
    const marca = limpiarMarca(d.brand)
    return {
      name: d.name,
      description: d.description,
      price: d.price,
      // Venta por peso: flag + unidad KILOGRAM (el backend también la fuerza).
      soldByWeight: d.soldByWeight === true,
      ...(d.soldByWeight === true ? { unit: 'KILOGRAM' } : {}),
      ...(needsCategory && d.categoryId ? { categoryId: d.categoryId } : {}),
      ...(needsModifiers ? { modifierGroupIds: Array.isArray(d.modifierGroups) ? d.modifierGroups.map(m => m.value) : [] } : {}),
      ...(effectiveProductType === 'APPOINTMENTS_SERVICE' && d.duration != null ? { duration: d.duration } : {}),
      ...(effectiveProductType === 'CLASS' && d.maxParticipants != null ? { maxParticipants: d.maxParticipants } : {}),
      // Only include SKU/GTIN if user actually entered something — backend auto-generates SKU when omitted/empty.
      // Al editar, vaciar el código de barras lo quita; el SKU vacío no pasa del formulario: un producto siempre lleva uno.
      ...(mode === 'edit' ? { sku: trimmedSku ?? '', gtin: trimmedGtin || null } : {}),
      ...(trimmedSku ? { sku: trimmedSku } : {}),
      ...(trimmedGtin ? { gtin: trimmedGtin } : {}),
      // Marca (hz:5fad4f26:D18) y foto: al crear, sólo si trae; al editar, `null` = quitarla.
      ...(mode === 'edit' || marca !== null ? { brand: marca } : {}),
      ...(mode === 'edit' || fotoDe(d) !== null ? { imageUrl: fotoDe(d) } : {}),
      // SAT fiscal codes (CFDI). Only sent for CFDI venues; null clears so the
      // product falls back to its category's keys.
      ...(hasCfdi ? { satProductKey: d.satProductKey || null, satUnitKey: d.satUnitKey || null } : {}),
      // Print-station override. null clears it so the product falls back to its category's station.
      ...(d.printStationId !== undefined ? { printStationId: d.printStationId } : {}),
    }
  }

  // Step 1 Submit Handler - Single step: product data + inventory selection + inventory config
  const handleStep1Submit = (data: Step1FormData, quitarReceta = false) => {
    if (enviando.current) return
    // Encargo 27fd34 (Codex r13 #1): el botón ya está en gris mientras se vuelve a preguntar; esto cubre el envío con Enter.
    if (revisandoAccesoDeInventario) return
    const foto = fotoDe(data)

    // Extract modifier group IDs from the form
    const modifierGroupIds = Array.isArray(data.modifierGroups) ? data.modifierGroups.map(m => m.value) : []

    // Producto con variantes: se crea la FAMILIA (nunca el producto suelto). Precio, SKU, código y existencias van por variante;
    // sin IVA (nace al 16 %, P4).
    if (conVariantesActiva) {
      const opciones = limpiarOpciones(variantes.opciones)
      const problema = validarOpciones(opciones) ?? validarFilas(data.name, variantes.filas, variantes.conInventario)
      if (problema) {
        revealSection('variants', section => {
          const rowFields: Record<string, string> = { sinPrecio: 'price', precioInvalido: 'price', costoInvalido: 'cost', skuInvalido: 'sku', codigoLargo: 'gtin', existenciasInvalidas: 'initialStock' }
          if ('nombre' in problema) {
            // El nombre visible puede coincidir entre combinaciones; la misma regla localiza la fila por su key.
            const failed = variantes.filas.find(row => row.incluida && validarFilas(data.name, [row], variantes.conInventario)?.code === problema.code)
            const row = Array.from(section.querySelectorAll<HTMLElement>('[data-variant-key]')).find(node => node.dataset.variantKey === failed?.key)
            return row?.querySelector<HTMLElement>(`[data-variant-field="${rowFields[problema.code]}"]`) ?? null
          }
          if (problema.code === 'skuRepetido') return Array.from(section.querySelectorAll<HTMLInputElement>('[data-variant-field="sku"]')).filter(input => !input.disabled && input.value.trim() === problema.sku)[1] ?? null
          if (problema.code === 'sinFilas') return section.querySelector<HTMLElement>('[data-variant-field="included"]')
          let index = 'name' in problema ? opciones.findIndex(option => option.name === problema.name) : 0
          let field = problema.code === 'opcionSinValores' || problema.code === 'demasiadosValores' ? 'option-values' : 'option-name'
          if (problema.code === 'opcionSinNombre') index = opciones.findIndex(option => !option.name)
          if (problema.code === 'textoLargo') {
            index = opciones.findIndex(option => option.name === problema.text || option.values.includes(problema.text))
            field = opciones[index]?.name === problema.text ? 'option-name' : 'option-values'
          }
          if (problema.code === 'demasiadasCombinaciones' || problema.code === 'demasiadasOpciones') {
            index = opciones.length - 1
            field = problema.code === 'demasiadasOpciones' ? 'remove-option' : 'option-values'
          }
          const control = section.querySelector<HTMLElement>(`[data-variant-option-index="${Math.max(0, index)}"] [data-variant-field="${field}"]`)
          return control?.matches('input, button') ? control : control?.querySelector<HTMLElement>('input') ?? section.querySelector<HTMLElement>('[data-tour="product-variants-add-option"]')
        })
        toast({ title: tv(`validacion.${problema.code}`, problema), variant: 'destructive' })
        return
      }
      enviando.current = true
      crearFamilia.mutate({
        name: data.name.trim(),
        categoryId: data.categoryId,
        type: String(effectiveProductType),
        ...(data.description?.trim() ? { description: data.description.trim() } : {}),
        ...(foto ? { imageUrl: foto } : {}),
        printStationId: data.printStationId ?? null,
        ...(hasCfdi ? { satProductKey: data.satProductKey || null, satUnitKey: data.satUnitKey || null } : {}),
        modifierGroupIds,
        trackInventory: variantes.conInventario,
        options: opciones,
        variants: variantes.filas.filter(f => f.incluida).map(f => filaParaServidor(f, variantes.conInventario)),
      })
      return
    }

    let productData: any = comoViaja(data)
    if (mode === 'edit') {
      if (!cargado.current) return // todavía no llega el producto: no hay contra qué comparar
      const antes = comoViaja(cargado.current)
      for (const campo of Object.keys(productData))
        if (JSON.stringify(productData[campo]) === JSON.stringify(antes[campo])) delete productData[campo]
      // IVA por producto (6b): sólo si cambió; en el alta no (el producto nace al 16 %).
      if (iva && iva !== ivaActual) productData.ivaTratamiento = iva
      // El precio es de una forma de venta: si esta persona la cambió, viaja el que vio con ella. Y siempre, cómo se vendía al abrir: si otra
      // persona ya lo pasó a kilo, el SERVIDOR no guarda encima el precio de la pieza.
      if ('soldByWeight' in productData) productData.price = data.price
      if ('price' in productData) productData.expectedSoldByWeight = cargado.current.soldByWeight === true
    }
    if (esVariante) productData = sinCamposDelPadre(productData)

    const enviarEdicion = (product: Record<string, unknown>, inventory?: Edicion['inventory']) => {
      if (avisos.sinInternet()) return
      enviando.current = true // también para el doble clic del mismo instante
      guardarEdicion.mutate({
        venueId: venueId!,
        productId: productId!,
        nombre: data.name,
        product,
        inventory,
        expectedRecipe: recetaLeida.current?.vista ?? null,
      })
    }

    setStep1Data(productData)

    // Get inventory selection from step2Form (now part of step 1)
    const inventoryData = step2Form.getValues()
    setStep2Data(inventoryData)

    // Non-inventoriable types never use inventory — treat as "no inventory" path
    if (effectiveProductType && NO_INVENTORY_TYPES.includes(effectiveProductType)) {
      inventoryData.useInventory = false
    }

    // If not using inventory, complete the wizard
    if (!inventoryData.useInventory) {
      if (mode === 'edit') {
        enviarEdicion({
          ...productData,
          // Sin poder leer su inventario no se sabe si lo lleva: mandar `false` lo apagaría sin haberlo visto.
          // Si no lo llevaba al abrir, tampoco: otra persona pudo prenderlo mientras tanto.
          ...(esSinPermiso(progresoQuery.error) || esSinPermiso(recetaQuery.error) || (!llevabaInventario.current && metodoLeido.current === null)
            ? {}
            : { trackInventory: false, ...(metodoVisto() === undefined ? {} : { expectedInventoryMethod: metodoVisto() }) }),
        })
        return
      }

      // In create mode, submit product without inventory
      createProductWithInventoryMutation.mutate({
        product: { ...productData, type: effectiveProductType ?? undefined },
        inventory: { useInventory: false },
        venderEn: venderEn.envio(),
      })
      return
    }

    // Using inventory - submit with inventory configuration directly
    const inventoryMethod = inventoryData.inventoryMethod
    // hz:fadcb147:D29: si cambió la forma de venta, viaja el costo confirmado aunque sea el mismo número: sin él, el SERVIDOR vacía el viejo.
    const costoConfirmado = Number(step3SimpleForm.getValues().costPerUnit)
    if (mode === 'edit' && inventoryMethod === 'QUANTITY' && costoConfirmado > 0 && 'soldByWeight' in productData)
      productData.cost = costoConfirmado

    if (mode === 'edit') {
      // In edit mode, update product data AND inventory configuration
      if (!inventoryMethod) {
        toast({
          title: tCommon('error'),
          description: 'Missing inventory method',
          variant: 'destructive',
        })
        return
      }

      // Lo que toca el inventario viaja con el método que se vio; si otra persona ya lo cambió, el SERVIDOR contesta 409 y no toca nada.
      const conLoQueSeVio = { expectedInventoryMethod: metodoVisto() ?? null }

      if (inventoryMethod === 'QUANTITY') {
        const simpleStockData = step3SimpleForm.getValues()
        // Existencias, costo y mínimo se comparan con lo que se enseñó al abrir (no con `dirtyFields`: ése compara contra los valores
        // iniciales del formulario, y bajar el mínimo guardado de 3 al 10 inicial no contaría como cambio).
        const igual = (a?: number, b?: number) => a === b || (!Number.isFinite(a) && !Number.isFinite(b))
        const leido = inventarioLeido.current
        const siguePorCantidad = metodoLeido.current === 'QUANTITY'
        const tocado = (campo: 'initialStock' | 'reorderPoint' | 'costPerUnit') =>
          !leido || !igual(simpleStockData[campo], leido[campo])
        const inventarioTocado = tocado('initialStock') || tocado('reorderPoint') || tocado('costPerUnit')
        // Con el seguimiento apagado (la app móvil lo deja así) guardar lo prende, salvo que falte el costo que el SERVIDOR exige para eso.
        // `inventarioLeido` sólo existe si al abrir era por cantidad: otro aparato pudo cambiar el método y la lectura refrescarse; sin tocar nada no se le regresa.
        const soloProducto = !inventarioTocado && siguePorCantidad && (!seguimientoApagado.current || !(simpleStockData.costPerUnit > 0))
        // Existencias en blanco: se piden en el formulario, no viaja un `null` que el SERVIDOR contestaba en inglés. Si ya estaban en
        // blanco al abrir (sin saldo leído), no es un cambio y el saldo queda como esté.
        if (!soloProducto && !Number.isFinite(simpleStockData.initialStock) && (!leido || Number.isFinite(leido.initialStock))) {
          pedirExistencias()
          return
        }
        // El SERVIDOR no acepta guardar existencias sin costo: si tocó la sección, se pide el costo.
        if (!soloProducto && piezasPidenCosto) return avisarQueFaltaVerCostos()
        if (!soloProducto && veCostos && !(simpleStockData.costPerUnit > 0)) return pedirCosto(data.soldByWeight)
        if (!soloProducto && !(simpleStockData.reorderPoint >= 0)) return pedirMinimo()
        // Sin tocar la sección, sólo se guarda el producto: el SERVIDOR escribe las existencias como número absoluto, y reenviar las
        // que se leyeron al abrir desharía lo vendido desde entonces (D7).
        if (soloProducto) return enviarEdicion(productData)
        // Pasar de receta a cantidad borra la receta que se enseñó: se pregunta antes.
        if (metodoVisto() === 'RECIPE' && recetaLeida.current?.vista && !quitarReceta) return setPorQuitarReceta(data)
        // Sólo viaja lo que se tocó; el SERVIDOR deja lo demás como esté en ese momento (lo vendido, el mínimo o el costo que otro cambió).
        // Si al abrir no llevaba existencias, el mínimo y el costo que se ven van completos.
        const nuevo = !Number.isFinite(leido?.initialStock)
        const existencias: Edicion['inventory'] = { method: 'QUANTITY' }
        if (tocado('initialStock')) existencias.initialStock = simpleStockData.initialStock
        if (nuevo || tocado('reorderPoint')) existencias.reorderPoint = simpleStockData.reorderPoint
        if (veCostos && (nuevo || tocado('costPerUnit'))) productData.cost = simpleStockData.costPerUnit
        // Las existencias, el mínimo y el costo también son por pieza o por kilo.
        productData.expectedSoldByWeight = cargado.current?.soldByWeight === true
        enviarEdicion({ ...productData, ...conLoQueSeVio }, existencias)
        return
      } else if (inventoryMethod === 'RECIPE') {
        const recipeData = step3RecipeForm.getValues()

        // «Con receta» pero sin receta, y no se empezó a armar una: eso no frena guardar lo demás.
        const { ingredients, portionYield, prepTime, cookTime, notes } = recipeData
        const sinArmar = !ingredients?.length && (portionYield ?? 1) === 1 && !prepTime && !cookTime && !notes
        if (metodoVisto() === 'RECIPE' && recetaLeida.current?.vista === null && sinArmar) return enviarEdicion(productData)

        // Validate that at least one ingredient is added
        if (!recipeData.ingredients || recipeData.ingredients.length === 0) {
          toast({
            title: tCommon('error'),
            description: t('recipes.messages.noRecipe'),
            variant: 'destructive',
          })

          revealSection('inventory', section => section.querySelector<HTMLElement>('[data-tour="product-wizard-add-ingredient"]'))
          // Highlight the "Add Ingredient" button
          setHighlightAddButton(true)
          setTimeout(() => setHighlightAddButton(false), 4000)

          return
        }

        // Validate that all ingredients have valid rawMaterialId
        const invalidIngredients = recipeData.ingredients.filter(
          ingredient =>
            !ingredient.rawMaterialId || typeof ingredient.rawMaterialId !== 'string' || ingredient.rawMaterialId.trim().length === 0,
        )

        if (invalidIngredients.length > 0) {
          toast({
            title: tCommon('error'),
            description: 'Some ingredients are missing or invalid. Please check your recipe.',
            variant: 'destructive',
          })
          return
        }

        // De la receta también viaja sólo lo que cambió: reenviar los ingredientes que se leyeron al abrir quitaría los que otro agregó. Si
        // no se leyó ninguna, va completa. Con el seguimiento apagado, guardar lo prende, como siempre.
        const antes = recetaLeida.current?.campos
        const recipe: Partial<RecetaComoViaja> = Object.fromEntries(
          Object.entries(recetaComoViaja(cleanRecipeDataForBackend(recipeData))).filter(
            ([campo, valor]) => !antes || JSON.stringify(valor) !== JSON.stringify(antes[campo as keyof RecetaComoViaja]),
          ),
        )
        if (metodoVisto() === 'RECIPE' && Object.keys(recipe).length === 0) return enviarEdicion(productData)
        enviarEdicion({ ...productData, ...conLoQueSeVio }, { method: 'RECIPE', recipe })
        return
      }
      return
    }

    // In create mode, submit product with inventory configuration
    if (inventoryMethod === 'QUANTITY') {
      // La sección pudo abrirse cuando sí se podía: si la respuesta de AHORA ya no deja contar piezas (cambió el acceso o el plan) o no se
      // pudo revisar, no se manda algo que el SERVIDOR rechazaría; se dice por qué (Codex r12 #2).
      if (!puedeContarPiezas) {
        toast({
          title: tCommon('error'),
          description: recommendations ? t('wizard.step2.quantityNotAllowedNow') : t('wizard.step2.recommendationError'),
          variant: 'destructive',
        })
        return
      }
      const simpleStockData = step3SimpleForm.getValues()
      if (!Number.isFinite(simpleStockData.initialStock)) return pedirExistencias()
      if (piezasPidenCosto) return avisarQueFaltaVerCostos()
      if (!(simpleStockData.costPerUnit > 0)) return pedirCosto(data.soldByWeight)
      if (!(simpleStockData.reorderPoint >= 0)) return pedirMinimo()
      createProductWithInventoryMutation.mutate({
        product: { ...productData, type: effectiveProductType ?? undefined },
        inventory: inventoryData,
        simpleStock: simpleStockData,
        venderEn: venderEn.envio(),
      })
    } else if (inventoryMethod === 'RECIPE') {
      // Encargo 27fd34 (Codex r1 #1): igual que las piezas: si la respuesta de AHORA ya no deja la receta (bajó de plan, le quitaron el
      // permiso) o no se pudo revisar, no se manda lo que el SERVIDOR rechazaría, aunque los ingredientes sigan capturados.
      if (!recetaDisponible) {
        toast({
          title: tCommon('error'),
          description: recommendations ? t('wizard.step2.quantityNotAllowedNow') : t('wizard.step2.recommendationError'),
          variant: 'destructive',
        })
        return
      }
      const recipeData = step3RecipeForm.getValues()

      // Validate that at least one ingredient is added
      if (!recipeData.ingredients || recipeData.ingredients.length === 0) {
        toast({
          title: tCommon('error'),
          description: t('recipes.messages.noRecipe'),
          variant: 'destructive',
        })

        revealSection('inventory', section => section.querySelector<HTMLElement>('[data-tour="product-wizard-add-ingredient"]'))
        // Highlight the "Add Ingredient" button
        setHighlightAddButton(true)
        setTimeout(() => setHighlightAddButton(false), 4000)

        return
      }

      // Validate that all ingredients have valid rawMaterialId
      const invalidIngredients = recipeData.ingredients.filter(
        ingredient =>
          !ingredient.rawMaterialId || typeof ingredient.rawMaterialId !== 'string' || ingredient.rawMaterialId.trim().length === 0,
      )

      if (invalidIngredients.length > 0) {
        toast({
          title: tCommon('error'),
          description: 'Some ingredients are missing or invalid. Please check your recipe.',
          variant: 'destructive',
        })
        return
      }

      const cleanedRecipe = cleanRecipeDataForBackend(recipeData)

      createProductWithInventoryMutation.mutate({
        product: { ...productData, type: effectiveProductType ?? undefined },
        inventory: inventoryData,
        recipe: cleanedRecipe,
        venderEn: venderEn.envio(),
      })
    }
  }

  // IVA por producto (6b): un estado que no dice `encendido: true` (apagado, cargando o con error) nunca se salta el aviso del
  // primer encendido — «Guardar» lo abre y sólo «Continuar» deja seguir.
  const estadoIva = useEstadoIva(mode === 'edit' && open ? venueId : null)
  const ivaCambio = mode === 'edit' && iva !== undefined && iva !== ivaActual
  const pideAvisoIva = ivaCambio && iva !== 'IVA_16' && estadoIva.data?.encendido !== true
  const scrollToCategoryError = () => requestAnimationFrame(() => {
    // Enfocarlo abriría las sugerencias encima del mensaje de error.
    document.querySelector<HTMLInputElement>('[data-tour="product-wizard-category"] input')?.scrollIntoView?.({ block: 'center' })
  })
  const handleStep1Intercept = (data: Step1FormData) => {
    if (!esVariante && !NO_CATEGORY_TYPES.includes(effectiveProductType as ProductType) && !data.categoryId) {
      step1Form.setError('categoryId', { type: 'required', message: t('wizard.step1.categoryRequired') })
      toast({ title: t('wizard.step1.categoryRequired'), variant: 'destructive' })
      scrollToCategoryError()
      return
    }
    if (pideAvisoIva) {
      setPorConfirmarIva(data)
      return
    }
    handleStep1Submit(data)
  }

  const isLoading = guardarEdicion.isPending || createProductWithInventoryMutation.isPending || crearFamilia.isPending

  // True while edit-mode wizard is fetching the product to prefill the form.
  // During this window we render a skeleton and lock the action buttons so the
  // user can't submit empty data or close mid-fetch.
  // Sólo el producto es indispensable. Sin plan o permiso de inventario, progreso y receta contestan 403: esperar no lo arregla, y el
  // nombre y el precio se siguen pudiendo editar.
  const lecturasDeEdicion =
    mode === 'edit' && open && !!productId ? [productoQuery, ...[progresoQuery, recetaQuery].filter(q => !esSinPermiso(q.error))] : []
  // Sin internet `isLoading` es false: sin esto salía el formulario vacío con «Guardar» activo, que guarda encima de lo real.
  const lecturaSinLlegar = lecturasDeEdicion.find(q => q.data === undefined && falloDeCarga(q))
  const faltaLeer = lecturasDeEdicion.some(q => q.data === undefined)
  const isInitialLoadingEdit =
    mode === 'edit' &&
    open &&
    !!productId &&
    !lecturaSinLlegar &&
    (isLoadingProduct || isLoadingExistingData)

  // Lo que la ventana enseñó al abrir: lo leído al editar; en el alta, vacío. Es lo que «Quitar» regresa y contra lo que se compara al cerrar.
  // El costo es por pieza o por kilo: con la otra forma de venta, el guardado no vale.
  const costoAlAbrir = (porPeso: boolean) =>
    (porPeso === !!cargado.current?.soldByWeight ? inventarioLeido.current?.costPerUnit : undefined) as number
  const existenciasAlAbrir = () => inventarioLeido.current ?? (step3SimpleForm.formState.defaultValues as Step3SimpleStockFormData)
  const recetaAlAbrir = () => recetaLeida.current?.enPantalla ?? (step3RecipeForm.formState.defaultValues as Step3RecipeFormData)
  // Cancelar, la X y Esc preguntan antes de tirar lo capturado (guardar con éxito cierra por handleWizardComplete, sin preguntar). Una sola
  // regla para el alta y la edición (Codex r3): lo escrito, tal cual, contra lo que se enseñó al abrir, esté a la vista o no. No se usa:
  // - `comoViaja`: no trae las claves del SAT mientras el plan se vuelve a consultar (Codex r4);
  // - `isDirty`: sale `true` sin tocar nada;
  // - `dirtyFields`: se pierde al desmontar un campo, y no ve que se vació un texto guardado.
  // En variantes cuenta lo escrito, no el identificador interno de cada opción (agregar y quitar opciones vacías no es captura), y también
  // un valor en las fichas que aún no es ficha (`data-por-confirmar`).
  // Mientras se guarda un alta cierra directo, sin «descartar»: sigue hasta el final y avisa si falla (D9); sin red no se queda sin salida
  // (Codex r2). Una edición no se cierra mientras guarda (`NoCerrarMientras`).
  const hayCambios = () => {
    if (mode === 'edit' && !cargado.current) return false
    const distinto = (a: object, b: object) => conDatos(a) !== conDatos(b)
    const { useInventory, inventoryMethod } = step2Form.getValues()
    return (
      distinto(step1Form.getValues(), cargado.current ?? step1Form.formState.defaultValues!) ||
      distinto(step3SimpleForm.getValues(), existenciasAlAbrir()) ||
      distinto(step3RecipeForm.getValues(), recetaAlAbrir()) ||
      // En el alta, abrir el inventario sin escribir nada no es captura; al editar, prenderlo, quitarlo o cambiar de método se guarda.
      (mode === 'edit' && (ivaCambio || (useInventory ? inventoryMethod : null) !== (metodoLeido.current ?? null))) ||
      variantes.filas.length > 0 ||
      variantes.conInventario ||
      venderEn.cambio ||
      variantes.opciones.some(o => o.name.trim() !== '' || o.values.length > 0)
    )
  }
  const alDescartar = useRef<(() => void) | undefined>(undefined)
  const pedirCerrar = (despues?: () => void) => {
    // Guardando ESTA apertura: lo que va en camino sí se guarda (y sin red no se queda sin salida). Un guardado de una apertura
    // anterior no cuenta: el alta de ahora pregunta como siempre (Codex r4).
    if (isLoading && sesionGuardando.current === sesion.current) return onOpenChange(false)
    alDescartar.current = despues
    const textoPorConfirmar =
      mode === 'create' &&
      Array.from(document.querySelectorAll<HTMLInputElement>('input[data-por-confirmar]')).some(i => i.value.trim() !== '')
    // `imageForCrop`: una foto elegida que aún no se recorta o que va subiendo.
    if (hayCambios() || !!imageForCrop || textoPorConfirmar) setConfirmarDescartar(true)
    else cerrar()
  }
  const cerrar = () => {
    onOpenChange(false)
    alDescartar.current?.()
  }

  // Render action buttons - single step, always show "Finish"
  const renderActions = () => {
    return (
      <>
        <Button
          type="button"
          className="min-h-11 px-2 sm:px-4"
          variant="outline"
          onClick={() => pedirCerrar()}
          disabled={isLoading || isInitialLoadingEdit}
        >
          {tCommon('cancel')}
        </Button>
        <Button
          type="submit"
          form="step1-form"
          data-tour="product-wizard-finish"
          className="min-h-11 px-2 sm:px-4"
          disabled={
            isLoading ||
            revisandoAccesoDeInventario ||
            faltaLeer ||
            uploading ||
            (!!imageForCrop && !esVariante)
          }
        >
          {(isLoading || (faltaLeer && !lecturaSinLlegar) || revisandoAccesoDeInventario) && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          {mode === 'edit' ? tCommon('save') : t('wizard.finish')}
          <Check className="ml-2 h-4 w-4" />
        </Button>
      </>
    )
  }

  const revealSection = (id: OptionalSectionId, correctionTarget?: (section: HTMLElement) => HTMLElement | null) => {
    setOpenSections(current => new Set([...current, id]))
    requestAnimationFrame(() => {
      const node = document.querySelector<HTMLElement>(`[data-tour="product-wizard-optional-${id}"]`)
      if (!node) return
      const field = correctionTarget?.(node) ?? node.querySelector<HTMLElement>('[aria-invalid="true"]')
      field?.focus({ preventScroll: true })
      ;(field ?? node).scrollIntoView?.({ block: field ? 'center' : 'nearest', behavior: 'smooth' })
    })
  }
  // Existencias en blanco: el aviso va junto al campo (la validación del navegador no corre fuera del formulario principal).
  // Se puede vender de más: un saldo en negativo que nadie tocó no frena guardar lo demás. Escribir otro negativo lo rechaza el SERVIDOR.
  const existenciasMinimas = Math.min(0, inventarioLeido.current?.initialStock || 0)
  const pedirExistencias = () => {
    step3SimpleForm.setError('initialStock', { type: 'required', message: t('wizard.step3.initialStockRequired') })
    revealSection('inventory', section => section.querySelector<HTMLElement>('#initialStock'))
  }
  // En blanco (o negativo) tampoco viaja: el SERVIDOR contestaba sin decir qué campo era.
  const pedirMinimo = () => {
    step3SimpleForm.setError('reorderPoint', { type: 'required', message: t('wizard.step3.reorderPointRequired') })
    revealSection('inventory', section => section.querySelector<HTMLElement>('#reorderPoint'))
  }
  const avisarQueFaltaVerCostos = () =>
    void toast({ title: tCommon('error'), description: t('costosOcultos.piezas'), variant: 'destructive' })
  const pedirCosto = (porPeso?: boolean) => {
    toast({
      title: tCommon('error'),
      description: t(porPeso ? 'wizard.step3.costPerKgRequired' : 'wizard.step3.costPerUnitMinimum'),
      variant: 'destructive',
    })
    revealSection('inventory', section => section.querySelector<HTMLElement>('#costPerUnit'))
  }
  // hz:7dc9092c:D19: cada venta guarda el costo del producto por unidad de venta (pieza o kilo). Al cambiar la forma de venta, el costo
  // guardado ya no vale y se vacía; el guardado ya exige un costo cuando la sección cambió. Volver a la forma guardada lo regresa.
  // hz:e8fc64b1:D13: igual en el alta, con el interruptor o con «Quitar» (ahí no hay costo guardado: queda vacío). Las existencias se quedan.
  const cambiarVentaPorPeso = (checked: boolean) => {
    if (checked === !!step1Form.getValues('soldByWeight')) return
    if (mode !== 'edit' && step3SimpleForm.getValues('costPerUnit') > 0) setCostoVaciado(true)
    step1Form.setValue('soldByWeight', checked, { shouldDirty: true })
    step3SimpleForm.setValue('costPerUnit', costoAlAbrir(checked))
  }
  const costoPorConfirmar =
    mode === 'edit' &&
    (inventarioLeido.current?.costPerUnit ?? 0) > 0 &&
    !!step1Form.watch('soldByWeight') !== !!cargado.current?.soldByWeight &&
    !(Number(step3SimpleForm.watch('costPerUnit')) > 0)
  const openOptional = (opener: OptionalOpener) => {
    const id = opener === 'recipe' ? 'inventory' : opener
    if (id === 'inventory') {
      if (!puedeContarPiezas || (opener === 'recipe' ? !recetaDisponible : piezasPidenCosto)) return
      const method = opener === 'recipe' ? 'RECIPE' : 'QUANTITY'
      step2Form.setValue('useInventory', true)
      step2Form.setValue('inventoryMethod', method)
      setSelectedInventoryMethod(method)
    }
    if (id === 'variants' && !puedeVariantes) return
    removedSections.current.delete(id)
    revealSection(id)
  }
  const hasSectionData = (id: OptionalSectionId) => {
    const data = step1Form.getValues()
    switch (id) {
      case 'codes': return !!(data.sku?.trim() || data.gtin?.trim())
      case 'description': return !!data.description?.trim()
      case 'weight': return data.soldByWeight === true
      case 'preparation': return !!data.printStationId
      case 'modifiers': return !!data.modifierGroups?.length
      case 'fiscal': return !!(data.satProductKey || data.satUnitKey)
      case 'variants': return variantes.filas.length > 0 || variantes.conInventario || variantes.opciones.some(o => o.name.trim() || o.values.length) ||
        Array.from(document.querySelectorAll<HTMLInputElement>('[data-tour="product-wizard-variants"] input[data-por-confirmar]')).some(i => i.value.trim())
      case 'inventory': {
        const stock = step3SimpleForm.getValues()
        const recipe = step3RecipeForm.getValues()
        const entered = (value: unknown) => typeof value === 'number' && Number.isFinite(value)
        return (mode === 'edit' && !!existingProductData?.inventoryMethod) || entered(stock.initialStock) || entered(stock.costPerUnit) ||
          stock.reorderPoint !== 10 || recipe.ingredients.length > 0 ||
          recipe.portionYield !== 1 || entered(recipe.prepTime) || entered(recipe.cookTime) || !!recipe.notes?.trim()
      }
    }
  }
  const removeOptional = (id: OptionalSectionId) => {
    removedSections.current.add(id)
    setOpenSections(current => { const next = new Set(current); next.delete(id); return next })
    if (id === 'inventory') {
      step2Form.setValue('useInventory', false, { shouldDirty: mode === 'edit' })
      step2Form.setValue('inventoryMethod', undefined)
      setSelectedInventoryMethod(null)
      // «Quitar» tira lo escrito: si se vuelve a abrir, está lo de siempre. Con cuatro RHF dentro del mismo <form>, reset() sin valores
      // reinicia también los campos de las otras secciones; y sin `keepDefaultValues`, el siguiente producto nacería con lo de éste.
      const costPerUnit = costoAlAbrir(step1Form.getValues('soldByWeight') === true)
      step3SimpleForm.reset({ ...existenciasAlAbrir(), costPerUnit }, { keepDefaultValues: true })
      step3RecipeForm.reset(recetaAlAbrir(), { keepDefaultValues: true })
      setAdvancedRecipeOpen(false)
      setCostoVaciado(false)
    } else if (mode === 'create') {
      switch (id) {
        case 'variants': setConVariantes(false); setVariantes(VARIANTES_INICIALES); break
        case 'codes': step1Form.resetField('sku'); step1Form.resetField('gtin'); break
        case 'description': step1Form.resetField('description'); break
        case 'weight': cambiarVentaPorPeso(false); break
        case 'preparation': step1Form.setValue('printStationId', null, { shouldDirty: true }); break
        case 'modifiers': step1Form.setValue('modifierGroups', [], { shouldDirty: true }); setModifierGroupSearch(''); break
        case 'fiscal': step1Form.setValue('satProductKey', null, { shouldDirty: true }); step1Form.setValue('satUnitKey', null, { shouldDirty: true }); break
      }
    }
    setSectionToRemove(null)
  }
  const requestRemoval = (id: OptionalSectionId) => {
    if (hasSectionData(id)) setSectionToRemove(id)
    else removeOptional(id)
  }
  const inventoryAllowed = !NO_INVENTORY_TYPES.includes(effectiveProductType as ProductType) && !conVariantesActiva
  const allowedOptions: OptionalOpener[] = [
    ...(mode === 'create' && tipoAdmiteVariantes ? ['variants' as const] : []),
    ...(inventoryAllowed ? ['inventory' as const, 'recipe' as const] : []),
    ...(!conVariantesActiva ? ['codes' as const, 'weight' as const] : []),
    ...(!NO_MODIFIER_GROUP_TYPES.includes(effectiveProductType as ProductType) ? ['modifiers' as const] : []),
    ...(hasPrintStations ? ['preparation' as const] : []),
    'description', ...(hasCfdi ? ['fiscal' as const] : []),
  ]
  const recommended: OptionalOpener[] = effectiveProductType === 'FOOD_AND_BEV' || !effectiveProductType
    ? ['modifiers', 'recipe', 'preparation']
    : effectiveProductType === 'EVENT' ? ['inventory', 'description']
      : effectiveProductType === 'DIGITAL' || effectiveProductType === 'DONATION' ? ['description']
        : ['variants', 'inventory', 'codes']
  // Quantity and recipe are two entrances to the same form; show its open content only once.
  // A quien sólo ve, nada más lo que el producto trae.
  const seOfrece = (id: OptionalOpener) => allowedOptions.includes(id) && (!soloVer || openSections.has(id === 'recipe' ? 'inventory' : id))
  const primaryOptions = recommended.filter(seOfrece)
  const preferredInventory = primaryOptions.includes('recipe') ? 'recipe' : 'inventory'
  const moreOptions = allowedOptions.filter(id => seOfrece(id) && !primaryOptions.includes(id) && !((id === 'recipe' || id === 'inventory') && openSections.has('inventory')))
  const icons: Record<OptionalSectionId, React.ElementType> = { variants: Layers, inventory: Package, codes: Grid3X3, weight: Package, modifiers: Plus, preparation: ChefHat, description: Pencil, fiscal: Receipt }
  const renderOptional = (opener: OptionalOpener) => {
    const id = opener === 'recipe' ? 'inventory' : opener
    const isOpen = openSections.has(id)
    if (isOpen && id === 'inventory' && opener !== preferredInventory) return null
    const copyId = isOpen && id === 'inventory'
      ? step2Form.watch('inventoryMethod') === 'RECIPE' ? 'recipe' : 'inventory'
      : opener
    const disabledReason = id === 'variants' && !puedeVariantes ? (accesoVariantes.isResolved ? casillaBloqueada : tCommon('loading'))
      : id === 'inventory' && !puedeContarPiezas ? (
        // Nunca «Cargando…» para siempre: si la consulta falló, se dice (na1d52b5). Al editar sin Premium, por qué no se ofrece.
        recommendations
          ? mode === 'edit'
            ? planDeLaReceta === null ? t('billing:featureGate.notInPlans') : t('wizard.step2.editQuantityPremium', { plan: nombreDelPlanDeLaReceta })
            : t(recommendations.recommendation || 'wizard.step2.useInventoryDesc')
          : falloDeCarga(recomendacionesQuery)
            ? (recomendacionesQuery.error as { response?: { status?: number } } | null)?.response?.status === 403
              ? (recomendacionesQuery.error as { response?: { data?: { featureCode?: string } } }).response?.data?.featureCode
                ? t('wizard.step2.recommendationDisabled') // SERVIDOR anterior: su candado de plan (Codex r9 #4)
                : t('wizard.step2.recommendationNoAccess') // sin permiso de inventario (p. ej. marca blanca sin Inventario): no es el plan
              : t('wizard.step2.recommendationError')
            : tCommon('loading')) // sin red la consulta se PAUSA (Codex r2 #6)
        : opener === 'inventory' && piezasPidenCosto
          ? t('costosOcultos.piezas')
        : opener === 'recipe' && !recetaDisponible
          ? recetaSinPermiso ? t('wizard.step2.recommendationNoAccess') : recetaBloqueadaPorPlan
          : undefined
    const tierBadge = id === 'variants' && accesoVariantes.isResolved && !accesoVariantes.hasAccess ? <VenueTierBadge tier={accesoVariantes.requiredTier} nombre={accesoVariantes.requiredPlan?.nombre} />
      : copyId === 'recipe' && !recetaDisponible && !recetaSinPermiso
        ? <VenueTierBadge tier={planDeLaReceta} nombre={planNuevoDeLaReceta?.nombre} /> // con el plan y sin permiso no es el plan (encargo 27fd34)
        : undefined
    return <div key={opener} data-tour={id === 'inventory' && opener === preferredInventory ? 'product-wizard-track-inventory' : undefined} className="min-w-0">
      <ProductOptionalSection id={isOpen ? id : opener} title={t(`wizard.optional.${copyId}.title`)} description={t(`wizard.optional.${copyId}.description`)}
        icon={icons[id]} open={isOpen} onOpen={() => openOptional(opener)} disabledReason={disabledReason} tierBadge={tierBadge}
        onRemove={!soloVer && (mode === 'create' || id === 'inventory') ? () => requestRemoval(id) : undefined}>
        {optionalFields[id]}
      </ProductOptionalSection>
    </div>
  }

  const coreType = <>                  {/* Product Type Display (read-only, shows selected type) */}
                  {effectiveProductType && (
                    <section className="bg-card rounded-2xl border border-border/50 p-4">
                      <div className="flex items-center gap-3">
                        <div className="p-2.5 rounded-xl bg-muted">
                          {(() => {
                            const TypeIcon = PRODUCT_TYPE_ICONS[effectiveProductType] || Package
                            return <TypeIcon className="h-5 w-5 text-muted-foreground" />
                          })()}
                        </div>
                        <div>
                          <p className="text-xs text-muted-foreground">{t('productTypes.label', { defaultValue: 'Tipo de producto' })}</p>
                          <p className="font-medium">
                            {isCanonicalProductType(effectiveProductType)
                              ? productTypeLabel(effectiveProductType, i18n.language)
                              : tMenu(`products.create.types.${(effectiveProductType as string).toLowerCase()}`, { defaultValue: effectiveProductType })}
                          </p>
                        </div>
                      </div>
                    </section>
                  )}

</>
  const coreName = <>                      {/* Name */}
                      <div data-tour="product-wizard-name">
                        <FieldLabel htmlFor="name" label={t('wizard.step1.name')} required />
                        <Input
                          id="name"
                          aria-invalid={!!step1Form.formState.errors.name}
                          {...step1Form.register('name', { validate: nombre => !!nombre?.trim() })}
                          placeholder={t('wizard.step1.namePlaceholder')}
                          className="h-12 scroll-mt-24 text-base"
                          disabled={esVariante}
                        />
                        {step1Form.formState.errors.name && (
                          <p className="text-xs text-destructive mt-1">{t('wizard.step1.nameRequired')}</p>
                        )}
                      </div>

</>
  const corePrice = <>{!conVariantesActiva && <>                          {/* Price */}
                          <div data-tour="product-wizard-price">
                            <FieldLabel htmlFor="price" label={t('wizard.step1.price')} required />
                            <div className="relative">
                              <span className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground text-base">$</span>
                              <Input
                                id="price"
                                aria-invalid={!!step1Form.formState.errors.price}
                                type="number"
                                step="0.01"
                                min="0"
                                {...step1Form.register('price', { required: true, valueAsNumber: true, min: 0 })}
                                placeholder="0.00"
                                className="h-12 text-base pl-8"
                              />
                            </div>
                            {step1Form.formState.errors.price && (
                              <p className="text-xs text-destructive mt-1">{t('wizard.step1.priceRequired')}</p>
                            )}
                            {step1Form.watch('soldByWeight') && (
                              <p className="text-xs text-muted-foreground mt-1">{t('wizard.step1.soldByWeightDesc')}</p>
                            )}
                          </div>

                          {/* IVA por producto (6b): sólo al editar; el alta nace al 16 %. Del mismo ancho y alto (h-12) que el precio y los demás campos. */}
                          {mode === 'edit' && (
                            <SelectorIva
                              venueId={venueId}
                              actual={ivaActual}
                              ajusteDeliveryAlgunaVez={existingProduct?.ajusteDeliveryAlgunaVez}
                              value={iva}
                              onChange={v => {
                                setIva(v)
                                setBloqueosIva(undefined)
                              }}
                              bloqueos={bloqueosIva}
                              disabled={esVariante}
                              className="max-w-none"
                              triggerClassName="h-12 text-base"
                            />
                          )}

</>}</>
  const coreCategory = <>                  {/* Category Section — hidden for digital/donation types */}
                  {!NO_CATEGORY_TYPES.includes(effectiveProductType as ProductType) && (
                    <section data-tour="product-wizard-category" className="min-w-0">
                      <SectionHeader icon={Grid3X3} title={t('wizard.step1.category')} className="mb-4" />
                      <p className="text-xs text-muted-foreground mb-3">
                        {t('wizard.step1.categoryHelp', {
                          defaultValue: 'Organiza tus productos en categorías para facilitar la navegación.',
                        })}
                      </p>
                      <SearchCombobox
                        items={filteredCategoryOptions}
                        value={categorySearch || selectedCategoryLabel}
                        onChange={val => {
                          setCategorySearch(val)
                          if (!val) step1Form.setValue('categoryId', '', { shouldValidate: true })
                        }}
                        onSelect={item => {
                          step1Form.setValue('categoryId', item.id, { shouldValidate: true, shouldDirty: true })
                          // El combobox no registra el campo en RHF: su error manual se limpia al elegir.
                          step1Form.clearErrors('categoryId')
                          setCategorySearch('')
                        }}
                        placeholder={t('wizard.step1.categoryPlaceholder')}
                        className={step1Form.formState.errors.categoryId ? '[&_input]:border-destructive' : undefined}
                        isLoading={isCategoriesLoading}
                        disabled={esVariante}
                      />
                      {step1Form.formState.errors.categoryId && (
                        <p role="alert" className="text-xs text-destructive mt-2">{t('wizard.step1.categoryRequired')}</p>
                      )}
                    </section>
                  )}

</>
  const corePhoto = <>                  {/* Image Upload Section */}
                  <section className="min-w-0">
                    <SectionHeader icon={ImagePlus} title={t('wizard.step1.imageUrl')} />

                    {/* Cropper Mode */}
                    {imageForCrop ? (
                      <div className="space-y-4">
                        <div className="relative w-full h-64 bg-muted rounded-xl overflow-hidden">
                          <Cropper
                            image={imageForCrop}
                            crop={crop}
                            zoom={zoom}
                            maxZoom={2}
                            aspect={4 / 3}
                            onCropChange={setCrop}
                            onZoomChange={setZoom}
                            onCropComplete={onCropComplete}
                          />
                        </div>
                        <div className="flex justify-between">
                          <Button variant="outline" type="button" onClick={() => setImageForCrop(null)} disabled={uploading || esVariante}>
                            {tCommon('cancel')}
                          </Button>
                          <Button
                            type="button"
                            onClick={() => void handleCropConfirm()}
                            disabled={uploading || esVariante}
                          >
                            {uploading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                            {t('wizard.step1.confirm')}
                          </Button>
                        </div>
                      </div>
                    ) : step1Form.watch('imageUrl') ? (
                      /* Image Preview Mode - Modern hover overlay design */
                      <div className="group relative w-full max-w-xs aspect-[4/3] rounded-xl overflow-hidden bg-muted border border-border/50">
                        <img
                          src={step1Form.watch('imageUrl')}
                          alt={t('wizard.step1.imageUrl')}
                          className="object-cover w-full h-full"
                        />
                        {/* Overlay with actions - appears on hover */}
                        <div className="absolute inset-0 bg-foreground/60 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 transition-opacity duration-200 flex flex-col items-center justify-center gap-3">
                          <Button
                            variant="secondary"
                            type="button"
                            size="sm"
                            disabled={uploading || esVariante}
                            className="h-11 w-32"
                            onClick={() => {
                              const fileInput = document.createElement('input')
                              fileInput.type = 'file'
                              fileInput.accept = 'image/*'
                              fileInput.onchange = (e: any) => {
                                const file = e.target.files?.[0]
                                if (file) handleFileUpload(file)
                              }
                              fileInput.click()
                            }}
                          >
                            <ImagePlus className="h-4 w-4 mr-2" />
                            {t('wizard.step1.replace')}
                          </Button>
                          <Button
                            variant="destructive"
                            type="button"
                            size="sm"
                            disabled={uploading || esVariante}
                            className="h-11 w-32"
                            onClick={handleDeleteImage}
                          >
                            <Trash2 className="h-4 w-4 mr-2" />
                            {t('wizard.step1.delete')}
                          </Button>
                        </div>
                        {/* Always visible edit indicator */}
                        <div className="absolute bottom-2 right-2 bg-foreground/50 backdrop-blur-sm rounded-full p-1.5 opacity-70 group-hover:opacity-0 transition-opacity">
                          <Pencil className="h-3 w-3 text-background" />
                        </div>
                      </div>
                    ) : (
                      /* Upload Zone */
                      <div
                        className={cn(
                          'relative flex flex-col items-center justify-center h-40 border-2 border-border border-dashed rounded-xl bg-muted/30 hover:bg-muted/50 transition-colors cursor-pointer',
                          // Sin pointer-events-none: la foto soltada aquí la abriría el navegador, y sacaría del panel.
                          fotoFija && 'cursor-not-allowed opacity-50 hover:bg-muted/30',
                        )}
                        role="button"
                        tabIndex={fotoFija ? -1 : 0}
                        aria-label={t('wizard.step1.browseFile')}
                        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.currentTarget.click() } }}
                        aria-disabled={fotoFija || undefined}
                        onClick={() => {
                          if (fotoFija) return
                          const fileInput = document.createElement('input')
                          fileInput.type = 'file'
                          fileInput.accept = 'image/*'
                          fileInput.onchange = (e: any) => {
                            const file = e.target.files?.[0]
                            if (file) handleFileUpload(file)
                          }
                          fileInput.click()
                        }}
                        onDragOver={e => e.preventDefault()}
                        onDrop={e => {
                          e.preventDefault()
                          const file = e.dataTransfer.files[0]
                          if (!fotoFija && file?.type.startsWith('image/')) handleFileUpload(file)
                        }}
                      >
                        <ImagePlus className="h-8 w-8 text-muted-foreground mb-2" />
                        <p className="text-sm text-muted-foreground">{t('wizard.step1.dropImage')}</p>
                        <p className="text-xs text-primary mt-1">{t('wizard.step1.browseFile')}</p>
                      </div>
                    )}
                  </section>

</>
  const typeFields = <>                  {/* CLASS: maxParticipants field */}
                  {effectiveProductType === 'CLASS' && (
                    <section className="min-w-0">
                      <SectionHeader icon={Users} title={isSpanish ? 'Configuración de clase' : 'Class configuration'} className="mb-4" />
                      <div className="space-y-2">
                        <Label htmlFor="maxParticipants">
                          {isSpanish ? 'Cupo máximo de participantes' : 'Max participants'}
                          <span className="text-muted-foreground text-xs ml-1">({isSpanish ? 'opcional' : 'optional'})</span>
                        </Label>
                        <Input
                          id="maxParticipants"
                          type="number"
                          min={1}
                          placeholder={isSpanish ? 'Ej. 15' : 'e.g. 15'}
                          className="h-12 max-w-48 text-base"
                          {...step1Form.register('maxParticipants', { valueAsNumber: true })}
                        />
                        <p className="text-xs text-muted-foreground">
                          {isSpanish
                            ? 'El cupo puede ajustarse por sesión al crear el calendario de clases.'
                            : 'Capacity can be adjusted per session when scheduling classes.'}
                        </p>
                      </div>
                    </section>
                  )}

                  {/* APPOINTMENTS_SERVICE: duration field */}
                  {effectiveProductType === 'APPOINTMENTS_SERVICE' && (
                    <section className="min-w-0">
                      <SectionHeader
                        icon={Calendar}
                        title={isSpanish ? 'Configuración del servicio' : 'Service configuration'}
                        className="mb-4"
                      />
                      <div className="space-y-2">
                        <Label htmlFor="duration">
                          {isSpanish ? 'Duración (minutos)' : 'Duration (minutes)'}
                          <span className="text-muted-foreground text-xs ml-1">({isSpanish ? 'opcional' : 'optional'})</span>
                        </Label>
                        <Input
                          id="duration"
                          type="number"
                          min={1}
                          max={1440}
                          placeholder={isSpanish ? 'Ej. 60' : 'e.g. 60'}
                          className="h-12 max-w-48 text-base"
                          {...step1Form.register('duration', { valueAsNumber: true })}
                        />
                        <p className="text-xs text-muted-foreground">
                          {isSpanish
                            ? 'Se usa para calcular automáticamente la hora de fin al crear una cita.'
                            : 'Used to automatically calculate end time when booking an appointment.'}
                        </p>
                      </div>
                    </section>
                  )}

</>
  // Lo escrito en las secciones que las variantes ocultan se conserva (al quitar las tallas regresa), pero la familia no lo
  // manda: se avisa a la vista para que no se pierda en silencio (pizarrón D2, 5-nov).
  const ocultasPorVariantes = conVariantesActiva ? SECCIONES_QUE_OCULTAN_VARIANTES.filter(id => hasSectionData(id)) : []
  const optionalFields: Record<OptionalSectionId, React.ReactNode> = {
    variants: <>                      {/* Producto con variantes (Tarea 5): sólo en el alta y en los tipos que admiten familia; antes del precio */}
                      {mode === 'create' && tipoAdmiteVariantes && (
                        <div
                          className="flex items-start gap-3 rounded-lg border border-input p-4"
                          data-tour="product-wizard-variants-toggle"
                        >
                          <Checkbox
                            id="producto-con-variantes"
                            checked={conVariantes}
                            disabled={!puedeVariantes || crearFamilia.isPending}
                            onCheckedChange={v => {
                              // El precio va por variante: sale del form (conserva lo tecleado) y no depende de que RHF salte un campo
                              // desmontado. Al desmarcar, el campo se vuelve a registrar con `required`.
                              if (v === true) step1Form.unregister('price', { keepValue: true, keepDefaultValue: true })
                              setConVariantes(v === true)
                            }}
                            className="relative mt-0.5 before:absolute before:-inset-3 before:content-['']"
                          />
                          <div className="space-y-1">
                            <Label htmlFor="producto-con-variantes" className="flex items-center gap-2 text-base">
                              {tv('alta.casilla')}
                              {accesoVariantes.isResolved && !accesoVariantes.hasAccess && <VenueTierBadge tier={accesoVariantes.requiredTier} nombre={accesoVariantes.requiredPlan?.nombre} />}
                            </Label>
                            <p className="text-sm text-muted-foreground">
                              {accesoVariantes.isResolved && !accesoVariantes.hasAccess
                                ? casillaBloqueada
                                : tv('alta.casillaAyuda')}
                            </p>
                          </div>
                        </div>
                      )}

                   {/* Variantes (Tarea 5). Vive dentro del <form>: Enter en un campo de la sección no guarda el asistente (los botones sí actúan). */}
                  {conVariantesActiva && (
                    <section
                      data-tour="product-wizard-variants"
                      className="min-w-0"
                      onKeyDown={e => {
                        if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') e.preventDefault()
                      }}
                    >
                      <SectionHeader icon={Layers} title={tv('alta.seccion')} className="mb-2" />
                      <p className="text-sm text-muted-foreground mb-6">{tv('alta.seccionAyuda')}</p>
                      {ocultasPorVariantes.length > 0 && (
                        <div role="status" data-tour="product-wizard-variants-hidden-data" className="mb-6 rounded-lg border border-input bg-muted/40 p-4 text-sm">
                          <p className="font-medium">{t('wizard.optional.variantsHiddenTitle')}</p>
                          <ul className="mt-2 list-disc space-y-1 pl-5">
                            {ocultasPorVariantes.map(id => (
                              <li key={id}>
                                {t(`wizard.optional.${id === 'inventory' && step2Form.getValues('inventoryMethod') === 'RECIPE' ? 'recipe' : id}.title`)}
                              </li>
                            ))}
                          </ul>
                          <p className="mt-2 text-muted-foreground">{t('wizard.optional.variantsHiddenHint')}</p>
                        </div>
                      )}
                      <VariantsSection
                        venueId={venueId!}
                        nombrePadre={step1Form.watch('name') ?? ''}
                        value={variantes}
                        onChange={setVariantes}
                        disabled={crearFamilia.isPending}
                      />
                    </section>
                  )}

</>,
    inventory: <>                  {/* Inventory Selection Section - hidden for non-inventoriable types (and with variants: stock goes per variant) */}
                  {!NO_INVENTORY_TYPES.includes(effectiveProductType as ProductType) && !conVariantesActiva && (
                    <section className="min-w-0">
                      <SectionHeader icon={Package} title={t('wizard.step2.title', { defaultValue: 'Inventario' })} className="mb-4" />

                      {/* Sin respuesta del plan (cargando, sin red o con error): la sección abierta también lo dice (Codex r9 #2 y #3). */}
                      {!recommendations && mode === 'create' && (
                        <div className="text-xs p-2 rounded-lg mb-4 bg-muted text-muted-foreground" data-testid="plan-sin-respuesta">
                          {falloDeCarga(recomendacionesQuery) ? t('wizard.step2.recommendationError') : tCommon('loading')}
                        </div>
                      )}

                      {/* Recommendations - compact version */}
                      {recommendations && !soloVer && (
                        <div
                          className={cn(
                            'text-xs p-2 rounded-lg mb-4',
                            puedeContarPiezas
                              ? 'bg-blue-50 dark:bg-blue-950/30 text-blue-700 dark:text-blue-300'
                              : 'bg-orange-50 dark:bg-orange-950/30 text-orange-700 dark:text-orange-300',
                          )}
                        >
                          <strong>{t('wizard.step2.recommendation')}:</strong>{' '}
                          {/* Sin Premium pero contando piezas, el texto del SERVIDOR («no está habilitada») ya no es verdad (na1d52b5). */}
                          {recommendations.hasInventoryFeature || !puedeContarPiezas ? t(recommendations.recommendation) : planDeLaReceta === null ? t('billing:featureGate.notInPlans') : t('wizard.step2.recommendationQuantityOnly', { plan: nombreDelPlanDeLaReceta })}
                        </div>
                      )}

                      <div className="space-y-3">
                        {/* Inventory Method Selection (conditional) */}
                        {step2Form.watch('useInventory') && (
                          <div className="space-y-2 pt-3 border-t border-border/50">
                            <p className="text-xs text-muted-foreground">{t('wizard.step2.inventoryMethodQuestion')}</p>

                            <RadioGroup
                              disabled={soloVer}
                              value={step2Form.watch('inventoryMethod') || ''}
                              onValueChange={value => {
                                // RECIPE is a Premium (INVENTORY_TRACKING) capability — block selection
                                // for Free venues without access (the option is also disabled below).
                                if (value === 'RECIPE' && !recetaDisponible) return
                                step2Form.setValue('inventoryMethod', value as InventoryMethod, { shouldDirty: true })
                                setSelectedInventoryMethod(value as InventoryMethod)
                              }}
                              className="grid grid-cols-1 md:grid-cols-2 gap-3"
                            >
                              <Label
                                htmlFor="quantity-tracking-left"
                                data-tour="product-wizard-method-quantity"
                                className={cn(
                                  'flex items-center gap-3 p-4 rounded-lg border transition-colors',
                                  piezasPidenCosto ? 'cursor-not-allowed opacity-60' : 'cursor-pointer',
                                  step2Form.watch('inventoryMethod') === 'QUANTITY'
                                    ? 'border-green-500 bg-green-50 dark:bg-green-950/30'
                                    : 'border-border hover:bg-accent/50',
                                )}
                              >
                                <RadioGroupItem value="QUANTITY" id="quantity-tracking-left" disabled={piezasPidenCosto} />
                                <Package className="h-5 w-5 text-green-600 dark:text-green-400 shrink-0" />
                                <div className="flex-1 min-w-0">
                                  <p className="text-sm font-medium">{t('wizard.step2.quantityTracking')}</p>
                                  <p className="text-xs text-muted-foreground">{t(piezasPidenCosto ? 'costosOcultos.piezas' : 'wizard.step2.quantityTrackingDesc')}</p>
                                </div>
                              </Label>

                              <Label
                                htmlFor="recipe-based-left"
                                data-tour="product-wizard-method-recipe"
                                aria-disabled={!recetaDisponible}
                                title={!recetaDisponible ? (recetaSinPermiso ? t('wizard.step2.recommendationNoAccess') : recetaBloqueadaPorPlan) : undefined}
                                className={cn(
                                  'flex items-center gap-3 p-4 rounded-lg border transition-colors',
                                  !recetaDisponible ? 'cursor-not-allowed opacity-60 border-input' : 'cursor-pointer',
                                  recetaDisponible && step2Form.watch('inventoryMethod') === 'RECIPE'
                                    ? 'border-orange-500 bg-orange-50 dark:bg-orange-950/30'
                                    : recetaDisponible
                                      ? 'border-border hover:bg-accent/50'
                                      : '',
                                )}
                              >
                                <RadioGroupItem value="RECIPE" id="recipe-based-left" disabled={!recetaDisponible} />
                                <Beef className="h-5 w-5 text-orange-600 dark:text-orange-400 shrink-0" />
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center gap-1.5">
                                    <p className="text-sm font-medium">{t('wizard.step2.recipeBased')}</p>
                                    {!recetaDisponible && !recetaSinPermiso && (mode === 'edit' || !!recommendations) && (
                                      <VenueTierBadge tier={planDeLaReceta} nombre={planNuevoDeLaReceta?.nombre} className="shrink-0" />
                                    )}
                                  </div>
                                  <p className="text-xs text-muted-foreground">{t('wizard.step2.recipeBasedDesc')}</p>
                                </div>
                              </Label>
                            </RadioGroup>

                            {/* Inventory Configuration (inline after method selection) */}
                            {step2Form.watch('inventoryMethod') === 'QUANTITY' && (
                              <div className="space-y-4 pt-4 border-t border-border/50">
                                <Alert className="bg-green-50 dark:bg-green-950/50 border-green-200 dark:border-green-800">
                                  <Package className="h-4 w-4 text-green-600 dark:text-green-400" />
                                  <AlertDescription className="text-green-800 dark:text-green-200">
                                    {t(step1Form.watch('soldByWeight') ? 'wizard.step3.simpleStockInfoWeight' : 'wizard.step3.simpleStockInfo')}
                                  </AlertDescription>
                                </Alert>

                                <div className="space-y-2" data-tour="product-wizard-initial-stock">
                                  <Label htmlFor="initialStock">{t('wizard.step3.initialStock')} *</Label>
                                  <Input
                                    id="initialStock"
                                    type="number"
                                    step="any"
                                    min={existenciasMinimas}
                                    placeholder="0"
                                    className="h-12 scroll-mt-24 text-base"
                                    {...step3SimpleForm.register('initialStock', {
                                      required: t('wizard.step3.initialStockRequired'),
                                      valueAsNumber: true,
                                      onChange: () => step3SimpleForm.clearErrors('initialStock'),
                                      min: { value: existenciasMinimas, message: t('wizard.step3.initialStockMinimum') },
                                    })}
                                  />
                                  {step3SimpleForm.formState.errors.initialStock && (
                                    <p className="text-xs text-destructive">{step3SimpleForm.formState.errors.initialStock.message}</p>
                                  )}
                                  <p className="text-xs text-muted-foreground">
                                    {t(step1Form.watch('soldByWeight') ? 'wizard.step3.initialStockWeightHelp' : 'wizard.step3.initialStockHelp')}
                                  </p>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                  {veCostos && <div className="space-y-2">
                                    <Label htmlFor="costPerUnit">{t(step1Form.watch('soldByWeight') ? 'wizard.step3.costPerKg' : 'wizard.step3.costPerUnit')} *</Label>
                                    <Input
                                      id="costPerUnit"
                                      type="number"
                                      step="0.01"
                                      min="0.01"
                                      placeholder="0.00"
                                      className="h-12 scroll-mt-24 text-base"
                                      {...step3SimpleForm.register('costPerUnit', {
                                        required: t(step1Form.watch('soldByWeight') ? 'wizard.step3.costPerKgRequired' : 'wizard.step3.costPerUnitRequired'),
                                        valueAsNumber: true,
                                        min: { value: 0.01, message: t(step1Form.watch('soldByWeight') ? 'wizard.step3.costPerKgRequired' : 'wizard.step3.costPerUnitMinimum') },
                                      })}
                                    />
                                    {step3SimpleForm.formState.errors.costPerUnit && (
                                      <p className="text-xs text-destructive">{step3SimpleForm.formState.errors.costPerUnit.message}</p>
                                    )}
                                    {costoPorConfirmar ? (
                                      <p className="text-xs text-amber-700 dark:text-amber-400">
                                        {t('wizard.step3.costChanged', { costo: Currency(inventarioLeido.current?.costPerUnit ?? 0) })}
                                      </p>
                                    ) : costoVaciado && !(Number(step3SimpleForm.watch('costPerUnit')) > 0) ? (
                                      <p className="text-xs text-amber-700 dark:text-amber-400">{t('wizard.step3.costCleared')}</p>
                                    ) : (
                                      <p className="text-xs text-muted-foreground">
                                        {t(step1Form.watch('soldByWeight') ? 'wizard.step3.costPerKgHelp' : 'wizard.step3.costPerUnitHelp')}
                                      </p>
                                    )}
                                  </div>}

                                  <div className="space-y-2">
                                    <Label htmlFor="reorderPoint">{t('wizard.step3.reorderPoint')} *</Label>
                                    <Input
                                      id="reorderPoint"
                                      type="number"
                                      step="any"
                                      min="0"
                                      placeholder="10"
                                      className="h-12 scroll-mt-24 text-base"
                                      {...step3SimpleForm.register('reorderPoint', {
                                        required: t('wizard.step3.reorderPointRequired'),
                                        valueAsNumber: true,
                                        onChange: () => step3SimpleForm.clearErrors('reorderPoint'),
                                        min: { value: 0, message: t('wizard.step3.reorderPointRequired') },
                                      })}
                                    />
                                    {step3SimpleForm.formState.errors.reorderPoint && (
                                      <p className="text-xs text-destructive">{step3SimpleForm.formState.errors.reorderPoint.message}</p>
                                    )}
                                    <p className="text-xs text-muted-foreground">{t('wizard.step3.reorderPointHelp')}</p>
                                  </div>
                                </div>
                              </div>
                            )}

                            {/* Grandfathered-edit fallback: the product is already RECIPE-based but this
                              venue lost INVENTORY_TRACKING (e.g. downgraded to Free). Don't hard-crash
                              and don't expose the editable recipe form — show a subtle Premium upsell hint. */}
                            {step2Form.watch('inventoryMethod') === 'RECIPE' && recetaSinPermiso && (
                              <p className="pt-4 border-t border-border/50 text-xs text-muted-foreground" data-testid="receta-sin-permiso">
                                {t(recommendations?.recommendation || 'wizard.step2.recommendationNoAccess')}
                              </p>
                            )}
                            {step2Form.watch('inventoryMethod') === 'RECIPE' && !recetaDisponible && !recetaSinPermiso && (mode === 'edit' || !!recommendations) && (
                              <div className="space-y-3 pt-4 border-t border-border/50">
                                <div className="flex items-start gap-3 rounded-lg border border-amber-400/40 bg-amber-400/10 p-4">
                                  <div className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-amber-400/15">
                                    <Crown className="h-4 w-4 text-amber-500" />
                                  </div>
                                  <div className="flex-1 min-w-0">
                                    {/* Sin plan que traiga la receta (`null`), sólo se dice: no se invita a un plan que no la trae. */}
                                    <p className="text-sm font-medium text-foreground">
                                      {planDeLaReceta === null
                                        ? t('billing:featureGate.notInPlans')
                                        : t('wizard.step2.recipePremiumTitle', { plan: nombreDelPlanDeLaReceta })}
                                    </p>
                                    {planDeLaReceta !== null && (
                                      <>
                                        <p className="mt-1 text-xs text-muted-foreground">
                                          {t('wizard.step2.recipePremiumBody', { plan: nombreDelPlanDeLaReceta })}
                                        </p>
                                        <Button
                                          type="button"
                                          size="sm"
                                          variant="outline"
                                          className="mt-3 h-11 cursor-pointer gap-1.5 border-amber-400/40 text-amber-600 hover:bg-amber-400/10 dark:text-amber-400"
                                          onClick={() => navigate(`${fullBasePath}/settings/billing/subscriptions`)}
                                        >
                                          <Crown className="h-3.5 w-3.5" />
                                          {t('wizard.step2.recipePremiumUpgrade', { plan: nombreDelPlanDeLaReceta })}
                                        </Button>
                                      </>
                                    )}
                                  </div>
                                </div>
                              </div>
                            )}

                            {step2Form.watch('inventoryMethod') === 'RECIPE' && recetaDisponible && (
                              <div className="space-y-4 pt-4 border-t border-border/50" data-tour="product-wizard-recipe-section">
                                {/* Portion Yield */}
                                <div className="space-y-2" data-tour="product-wizard-portion-yield">
                                  <div className="flex items-center gap-2">
                                    <Label htmlFor="portionYield">{t('recipes.fields.portionYield')} *</Label>
                                    <TooltipProvider>
                                      <TapTooltip>
                                        <TooltipTrigger asChild>
                                          <Info className="h-4 w-4 text-muted-foreground cursor-help" />
                                        </TooltipTrigger>
                                        <TooltipContent className="max-w-xs">
                                          <div className="space-y-2">
                                            <p className="font-semibold">{t('recipes.portionYieldHelp.title')}</p>
                                            <p className="text-sm">{t('recipes.portionYieldHelp.description')}</p>
                                            <div className="text-sm">
                                              <p className="font-medium">{t('recipes.portionYieldHelp.examples')}</p>
                                              <ul className="list-disc list-inside space-y-1 mt-1">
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
                                    placeholder="1"
                                    className="h-12 scroll-mt-24 text-base"
                                    {...step3RecipeForm.register('portionYield', { required: true, valueAsNumber: true, min: 1 })}
                                    disabled={recetaSinLeer} // lo escrito antes de que llegue la receta se perdería al llegar
                                  />
                                  <p className="text-xs text-muted-foreground">{t('recipes.portionYieldHelp.description')}</p>
                                </div>

                                {/* Advanced Options - Collapsible */}
                                <Collapsible open={advancedRecipeOpen || soloVer} onOpenChange={setAdvancedRecipeOpen}>
                                  <CollapsibleTrigger asChild>
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="sm"
                                      className="w-full justify-between text-muted-foreground"
                                    >
                                      <span>{t('common:advancedOptions', { defaultValue: 'Opciones avanzadas' })}</span>
                                      <ChevronDown className={cn('h-4 w-4 transition-transform', advancedRecipeOpen && 'rotate-180')} />
                                    </Button>
                                  </CollapsibleTrigger>
                                  {/* Plegada sigue en el formulario: si no, el navegador dejaba de revisar los minutos y unos negativos borraban los
                                      que tenía. Con uno mal escrito se abre sola y lo señala. */}
                                  <CollapsibleContent
                                    forceMount
                                    className="space-y-4 pt-2 data-[state=closed]:hidden"
                                    onInvalidCapture={({ target }) => {
                                      if (advancedRecipeOpen) return
                                      setAdvancedRecipeOpen(true)
                                      requestAnimationFrame(() => (target as HTMLInputElement).reportValidity())
                                    }}
                                  >
                                    {/* Prep Time & Cook Time */}
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                      <div className="space-y-2">
                                        <Label htmlFor="prepTime">{t('recipes.fields.prepTime')}</Label>
                                        <Input
                                          id="prepTime"
                                          type="number"
                                          step="1"
                                          min="0"
                                          placeholder="0"
                                          className="h-12 scroll-mt-24 text-base"
                                          {...step3RecipeForm.register('prepTime', { valueAsNumber: true })}
                                          disabled={recetaSinLeer}
                                        />
                                        <p className="text-xs text-muted-foreground">
                                          {t('recipes.prepTimeHelp', { defaultValue: 'Tiempo de preparación en minutos' })}
                                        </p>
                                      </div>

                                      <div className="space-y-2">
                                        <Label htmlFor="cookTime">{t('recipes.fields.cookTime')}</Label>
                                        <Input
                                          id="cookTime"
                                          type="number"
                                          step="1"
                                          min="0"
                                          placeholder="0"
                                          className="h-12 scroll-mt-24 text-base"
                                          {...step3RecipeForm.register('cookTime', { valueAsNumber: true })}
                                          disabled={recetaSinLeer}
                                        />
                                        <p className="text-xs text-muted-foreground">
                                          {t('recipes.cookTimeHelp', { defaultValue: 'Tiempo de cocción en minutos' })}
                                        </p>
                                      </div>
                                    </div>

                                    {/* Notes */}
                                    <div className="space-y-2">
                                      <Label htmlFor="notes">{t('recipes.fields.notes')}</Label>
                                      <Textarea
                                        id="notes"
                                        rows={2}
                                        {...step3RecipeForm.register('notes')}
                                        disabled={recetaSinLeer}
                                        placeholder={t('wizard.step3.notesPlaceholder')}
                                        className="resize-none"
                                      />
                                      <p className="text-xs text-muted-foreground">
                                        {t('recipes.notesHelp', { defaultValue: 'Instrucciones o notas adicionales para la preparación' })}
                                      </p>
                                    </div>
                                  </CollapsibleContent>
                                </Collapsible>

                                {/* Ingredients List */}
                                <div className="space-y-3" data-tour="product-wizard-ingredients">
                                  <div className="flex items-center justify-between">
                                    <Label>{t('recipes.ingredients.title')} *</Label>
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="sm"
                                      disabled={recetaSinLeer}
                                      data-tour="product-wizard-add-ingredient"
                                      onClick={() => {
                                        setAddIngredientOpen(true)
                                        setHighlightAddButton(false)
                                      }}
                                      className={
                                        highlightAddButton
                                          ? 'animate-bounce bg-orange-500 hover:bg-orange-600 text-primary-foreground border-orange-600 shadow-[0_0_20px_rgba(249,115,22,0.6)] ring-4 ring-orange-300'
                                          : 'border border-border'
                                      }
                                    >
                                      <Plus className="h-4 w-4 mr-1" />
                                      {t('recipes.addIngredient')}
                                    </Button>
                                  </div>

                                  <AvisoDeCarga query={insumosQuery} hayDatos={rawMaterialsData !== undefined} />
                                  {recetaSinLeer ? (
                                    falloDeCarga(recetaQuery) ? (
                                      <AvisoDeCarga query={recetaQuery} hayDatos={false} />
                                    ) : (
                                      <Skeleton className="h-24 w-full" />
                                    )
                                  ) : step3RecipeForm.watch('ingredients').length === 0 ? (
                                    <Alert>
                                      <AlertDescription>
                                        {t('recipes.messages.noRecipe')} - {t('recipes.addIngredient').toLowerCase()}
                                      </AlertDescription>
                                    </Alert>
                                  ) : (
                                    <div className="space-y-2">
                                      {/* Scrollable ingredients list */}
                                      <div className="max-h-[280px] overflow-y-auto space-y-2 pr-1">
                                        {step3RecipeForm.watch('ingredients').map((ingredient, index) => {
                                          const rawMaterial = rawMaterialsData?.find(rm => rm.id === ingredient.rawMaterialId)
                                          const ingredientName = ingredient.rawMaterialName || rawMaterial?.name || ingredient.rawMaterialId
                                          const costPerUnit = rawMaterial ? Number(rawMaterial.costPerUnit) : 0
                                          const lineCost = costoDelRenglon(ingredient, rawMaterial)

                                          return (
                                            <div
                                              key={index}
                                              className="flex items-center gap-3 p-3 rounded-lg border border-border bg-card hover:bg-accent/50 transition-colors"
                                            >
                                              <div className="flex items-center justify-center w-10 h-10 rounded-lg bg-primary/10 border border-border">
                                                {ingredient.isVariable ? (
                                                  <RefreshCw className="h-5 w-5 text-amber-500" />
                                                ) : (
                                                  <Package className="h-5 w-5 text-primary" />
                                                )}
                                              </div>

                                              <div className="flex-1">
                                                <div className="flex flex-wrap items-center gap-x-2">
                                                  <p className="text-sm font-medium text-foreground">
                                                    {ingredientName}
                                                    {ingredient.isOptional && (
                                                      <span className="ml-2 text-xs text-muted-foreground">
                                                        ({t('recipes.ingredients.optional')})
                                                      </span>
                                                    )}
                                                  </p>
                                                  {ingredient.isVariable && <InsigniaVariable grupo={ingredient.linkedModifierGroupName} />}
                                                </div>
                                                <p className="text-xs text-muted-foreground">
                                                  {existencia(Number(ingredient.quantity))} {getShortLabel(ingredient.unit)}
                                                  {rawMaterial && (
                                                    <>
                                                      {ingredient.unit !== rawMaterial.unit && (
                                                        <span className="ml-1 text-muted-foreground/70">
                                                          (= {existencia(enUnidadDelInsumo(Number(ingredient.quantity), ingredient.unit, rawMaterial.unit))}{' '}
                                                          {getShortLabel(rawMaterial.unit)})
                                                        </span>
                                                      )}
                                                      {veCostos && (
                                                        <>
                                                          {' × '}
                                                          {Currency(costPerUnit)}/{getShortLabel(rawMaterial.unit)} ={' '}
                                                          <span className="text-green-600 dark:text-green-400 font-medium">
                                                            {Currency(lineCost)}
                                                          </span>
                                                        </>
                                                      )}
                                                    </>
                                                  )}
                                                </p>
                                              </div>

                                              <Button
                                                type="button"
                                                variant="ghost"
                                                size="sm"
                                                aria-label={tCommon('delete')}
                                                onClick={() => {
                                                  const current = step3RecipeForm.getValues('ingredients')
                                                  step3RecipeForm.setValue(
                                                    'ingredients',
                                                    current.filter((_, i) => i !== index),
                                                    { shouldDirty: true },
                                                  )
                                                }}
                                              >
                                                <Trash2 className="h-4 w-4 text-destructive" />
                                              </Button>
                                            </div>
                                          )
                                        })}
                                      </div>

                                      {/* Total Cost - Always visible outside scroll */}
                                      {veCostos && <div className="flex items-center justify-between p-3 rounded-lg border border-border bg-muted/50">
                                        <span className="text-sm font-semibold">
                                          {t('recipes.totalCost', { defaultValue: 'Costo total de receta' })}
                                        </span>
                                        <span className="text-base font-bold text-green-600 dark:text-green-400">
                                          {rawMaterialsData === undefined ? '—' : Currency(
                                            step3RecipeForm.watch('ingredients').reduce((sum, ing) => {
                                              const rm = rawMaterialsData?.find(r => r.id === ing.rawMaterialId)
                                              const cost = costoDelRenglon(ing, rm)
                                              return sum + cost
                                            }, 0),
                                          )}
                                        </span>
                                      </div>}
                                    </div>
                                  )}
                                  <p className="text-xs text-muted-foreground">
                                    {t('recipes.ingredientsHelp', {
                                      defaultValue:
                                        'Los ingredientes se descontarán automáticamente del inventario al vender este producto',
                                    })}
                                  </p>
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </section>
                  )}
</>,
    codes: <>                          {/* SKU + GTIN. Al crear, el SKU vacío se genera solo; al editar es obligatorio, como en la página del producto. */}
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4" data-tour="product-wizard-codes">
                            <div data-tour="product-wizard-sku">
                              <FieldLabel
                                htmlFor="sku"
                                label="SKU"
                                tooltip={t(mode === 'edit' ? 'wizard.step1.skuTooltipEdit' : 'wizard.step1.skuTooltip')}
                              />
                              <Input
                                id="sku"
                                aria-invalid={!!step1Form.formState.errors.sku}
                                {...step1Form.register('sku', { validate: v => !cargado.current?.sku || !!v?.trim() })}
                                placeholder={t(mode === 'edit' ? 'wizard.step1.skuPlaceholderEdit' : 'wizard.step1.skuPlaceholder')}
                                className="h-12 scroll-mt-24 text-base"
                                autoComplete="off"
                              />
                              {step1Form.formState.errors.sku && (
                                <p className="text-xs text-destructive mt-1">{t('wizard.step1.skuRequired')}</p>
                              )}
                            </div>
                            <div data-tour="product-wizard-gtin">
                              <FieldLabel
                                htmlFor="gtin"
                                label={`GTIN / ${t('wizard.step1.barcode')}`}
                                tooltip={t('wizard.step1.gtinTooltip')}
                              />
                              <Input
                                id="gtin"
                                {...step1Form.register('gtin')}
                                placeholder={t('wizard.step1.optional')}
                                className="h-12 scroll-mt-24 text-base"
                                autoComplete="off"
                                inputMode="numeric"
                              />
                            </div>
                          </div>
</>,
    weight: <>                          {/* Venta por peso (charcutería/granel) */}
                          <div className="flex items-center justify-between rounded-lg border p-4">
                            <div className="space-y-0.5">
                              <FieldLabel htmlFor="soldByWeight" label={t('wizard.step1.soldByWeight')} />
                              <p className="text-xs text-muted-foreground">{t('wizard.step1.soldByWeightDesc')}</p>
                            </div>
                            <Switch
                              id="soldByWeight"
                              className="relative before:absolute before:-inset-3 before:content-['']"
                              checked={!!step1Form.watch('soldByWeight')}
                              onCheckedChange={cambiarVentaPorPeso}
                            />
                          </div>

</>,
    description: <>                      {/* Description */}
                      <div>
                        <FieldLabel
                          htmlFor="description"
                          label={t('wizard.step1.description')}
                          tooltip={t('wizard.step1.descriptionTooltip', { defaultValue: 'Descripción que verán los clientes al ordenar' })}
                        />
                        <Textarea
                          id="description"
                          {...step1Form.register('description')}
                          placeholder={t('wizard.step1.descriptionPlaceholder')}
                          rows={4}
                          className="text-base resize-none"
                          disabled={esVariante}
                        />
                      </div>
</>,
    preparation: <>                  {/* Print station override — self-hides (incl. its own card) when the venue has no active stations */}
                  <PrintStationField
                    venueId={venueId}
                    namespace="inventory"
                    value={step1Form.watch('printStationId')}
                    onChange={val => step1Form.setValue('printStationId', val, { shouldDirty: true })}
                    disabled={esVariante}
                  />

</>,
    fiscal: <>                  {/* Datos fiscales (CFDI) — only for venues with the CFDI feature */}
                  {hasCfdi && (
                    <section data-tour="product-sat-keys" className="min-w-0">
                      <SectionHeader icon={Receipt} title={tCfdi('satKeys.sectionTitle')} className="mb-4" />
                      <p className="text-xs text-muted-foreground mb-4">{tCfdi('satKeys.sectionDescription')}</p>

                      <div className="space-y-4">
                        {/* SAT product key (ClaveProdServ) */}
                        <div className="space-y-1.5">
                          <Label className="text-sm font-medium">{tCfdi('satKeys.productKey')}</Label>
                          <SatKeyPicker
                            type="product"
                            venueId={venueId}
                            value={step1Form.watch('satProductKey') ?? null}
                            onChange={key => step1Form.setValue('satProductKey', key, { shouldDirty: true })}
                            disabled={esVariante || soloVer}
                          />
                          <p className="text-xs text-muted-foreground">{tCfdi('satKeys.productKeyHint')}</p>
                        </div>

                        {/* SAT unit key (ClaveUnidad) */}
                        <div className="space-y-1.5">
                          <Label className="text-sm font-medium">{tCfdi('satKeys.unitKey')}</Label>
                          <SatKeyPicker
                            type="unit"
                            venueId={venueId}
                            value={step1Form.watch('satUnitKey') ?? null}
                            onChange={key => step1Form.setValue('satUnitKey', key, { shouldDirty: true })}
                            disabled={esVariante || soloVer}
                          />
                        </div>
                      </div>
                    </section>
                  )}

</>,
    modifiers: <>                  {/* Modifier Groups Section — hidden for service/class/digital/donation types */}
                  {!NO_MODIFIER_GROUP_TYPES.includes(effectiveProductType as ProductType) && (
                    <section className="min-w-0">
                      <SectionHeader icon={Plus} title={t('wizard.step1.modifierGroups')} className="mb-4" />
                      <p className="text-xs text-muted-foreground mb-3">
                        {t('wizard.step1.modifierGroupsHelp', { defaultValue: 'Agrega opciones y extras que los clientes pueden elegir.' })}
                      </p>

                      {/* Searchable multiselect via SearchCombobox */}
                      {(() => {
                        const selectedModifierGroups = step1Form.watch('modifierGroups') || []
                        const selectedIds = new Set(selectedModifierGroups.map(g => g.value))
                        const availableOptions: SearchComboboxItem[] = (modifierGroups ?? [])
                          .filter(mg => !selectedIds.has(mg.id))
                          .filter(mg => !modifierGroupSearch.trim() || includesNormalized(mg.name ?? '', modifierGroupSearch))
                          .map(mg => ({ id: mg.id, label: mg.name }))
                        const hasModifierGroups = (modifierGroups ?? []).length > 0

                        return hasModifierGroups ? (
                          <SearchCombobox
                            items={availableOptions}
                            value={modifierGroupSearch}
                            onChange={setModifierGroupSearch}
                            onSelect={item => {
                              const current = step1Form.watch('modifierGroups') || []
                              step1Form.setValue('modifierGroups', [...current, { label: item.label, value: item.id }], {
                                shouldDirty: true,
                              })
                              setModifierGroupSearch('')
                            }}
                            placeholder={t('wizard.step1.selectModifierGroups')}
                            isLoading={isModifierGroupsLoading}
                            disabled={esVariante}
                          />
                        ) : (
                          <p className="text-xs text-muted-foreground italic">
                            {t('wizard.step1.noModifierGroupsAvailable', { defaultValue: 'No hay grupos de modificadores disponibles' })}
                          </p>
                        )
                      })()}

                      {/* Selected Modifier Groups List */}
                      {(step1Form.watch('modifierGroups') || []).length > 0 && (
                        <div className="mt-4 space-y-2">
                          {(step1Form.watch('modifierGroups') || []).map((selectedGroup, index, selectedList) => {
                            // hz:960ee149:D1: el orden de esta lista es el que viaja en `modifierGroupIds` (y el de la caja).
                            const moveGroup = (to: number) => {
                              const next = [...selectedList]
                              ;[next[index], next[to]] = [next[to], next[index]]
                              step1Form.setValue('modifierGroups', next, { shouldDirty: true })
                            }
                            // Find full modifier group data to show details
                            const fullGroupData = modifierGroups?.find(mg => mg.id === selectedGroup.value)
                            const modifiersList = fullGroupData?.modifiers?.map(m => m.name).join(', ') || ''
                            const minMax = fullGroupData
                              ? fullGroupData.required
                                ? t('wizard.step1.modifierRequired', {
                                    min: fullGroupData.minSelections,
                                    max: fullGroupData.maxSelections || '∞',
                                    defaultValue: `Requerido: ${fullGroupData.minSelections}-${fullGroupData.maxSelections || '∞'}`,
                                  })
                                : t('wizard.step1.modifierOptional', { defaultValue: 'Opcional' })
                              : ''

                            return (
                              <div
                                key={selectedGroup.value}
                                className="flex items-start justify-between p-3 rounded-lg border border-border/50 bg-muted/30 hover:bg-muted/50 transition-colors"
                              >
                                <div className="flex-1 min-w-0">
                                  <p className="font-medium text-sm">{selectedGroup.label}</p>
                                  {modifiersList && <p className="text-xs text-muted-foreground mt-0.5 line-clamp-1">{modifiersList}</p>}
                                  {minMax && <p className="text-xs text-muted-foreground mt-0.5">{minMax}</p>}
                                </div>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  className="h-11 w-11 cursor-pointer text-muted-foreground shrink-0"
                                  disabled={esVariante || index === 0}
                                  aria-label={t('wizard.step1.moveGroupUp', { name: selectedGroup.label })}
                                  onClick={() => moveGroup(index - 1)}
                                >
                                  <ArrowUp className="h-4 w-4" />
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  className="h-11 w-11 cursor-pointer text-muted-foreground shrink-0"
                                  disabled={esVariante || index === selectedList.length - 1}
                                  aria-label={t('wizard.step1.moveGroupDown', { name: selectedGroup.label })}
                                  onClick={() => moveGroup(index + 1)}
                                >
                                  <ArrowDown className="h-4 w-4" />
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  className="h-11 w-11 cursor-pointer text-muted-foreground hover:text-destructive shrink-0"
                                  disabled={esVariante}
                                  onClick={() => {
                                    const currentValues = step1Form.watch('modifierGroups') || []
                                    step1Form.setValue(
                                      'modifierGroups',
                                      currentValues.filter(g => g.value !== selectedGroup.value),
                                      { shouldDirty: true },
                                    )
                                  }}
                                >
                                  <Trash2 className="h-4 w-4" />
                                </Button>
                              </div>
                            )
                          })}
                          {(step1Form.watch('modifierGroups') || []).length > 1 && (
                            <p className="text-xs text-muted-foreground">{t('wizard.step1.modifierGroupsOrderHint')}</p>
                          )}
                        </div>
                      )}
                    </section>
                  )}

</>,
  }

  return (
    <>
      <FullScreenModal
        open={open}
        onClose={() => pedirCerrar()}
        title={
          // Show product name if available, otherwise show wizard title
          // For edit mode, also check existingProductData in case form hasn't loaded yet
          step1Form.watch('name') ||
          existingProductData?.name ||
          (mode === 'create' ? t('wizard.title') : t('products.detail.configureInventory'))
        }
        actions={soloVer ? undefined : renderActions()}
        contentClassName="bg-muted/30"
        titleClassName="max-sm:sr-only pointer-events-none left-20 right-[13.5rem] translate-x-0 min-w-0 text-left sm:left-1/2 sm:right-auto sm:-translate-x-1/2 sm:max-w-[calc(100%-28rem)] sm:text-center [&>*]:truncate"
      >
        {/* Una edición no se cierra mientras guarda; un alta sí se puede dejar, pero sus campos se quedan quietos. */}
        <NoCerrarMientras
          guarda={guardarEdicion.isPending || (isLoading && sesionGuardando.current === sesion.current)}
          sePuedeSalir={!guardarEdicion.isPending}
        />
        <div className="mx-auto max-w-5xl min-w-0 p-3 sm:p-6 space-y-4 sm:space-y-6">
          {!lecturaSinLlegar && <AvisoDeCarga query={lecturasDeEdicion.find(q => falloDeCarga(q)) ?? null} hayDatos deUnRegistro />}
          {lecturaSinLlegar ? (
            <AvisoDeCarga query={lecturaSinLlegar} hayDatos={false} deUnRegistro />
          ) : isInitialLoadingEdit ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6" aria-busy="true" aria-live="polite">
              <div className="lg:col-span-8 space-y-6">
                <section className="bg-card rounded-2xl border border-border/50 p-4">
                  <div className="flex items-center gap-3">
                    <Skeleton className="h-10 w-10 rounded-xl" />
                    <div className="space-y-2">
                      <Skeleton className="h-3 w-24" />
                      <Skeleton className="h-4 w-40" />
                    </div>
                  </div>
                </section>
                <section className="bg-card rounded-2xl border border-border/50 p-6 space-y-5">
                  <Skeleton className="h-5 w-48" />
                  <div className="space-y-2">
                    <Skeleton className="h-4 w-20" />
                    <Skeleton className="h-12 w-full" />
                  </div>
                  <div className="space-y-2">
                    <Skeleton className="h-4 w-20" />
                    <Skeleton className="h-12 w-full" />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Skeleton className="h-4 w-16" />
                      <Skeleton className="h-12 w-full" />
                    </div>
                    <div className="space-y-2">
                      <Skeleton className="h-4 w-16" />
                      <Skeleton className="h-12 w-full" />
                    </div>
                  </div>
                  <div className="space-y-2">
                    <Skeleton className="h-4 w-24" />
                    <Skeleton className="h-24 w-full" />
                  </div>
                </section>
                <section className="bg-card rounded-2xl border border-border/50 p-6 space-y-4">
                  <Skeleton className="h-5 w-32" />
                  <Skeleton className="h-32 w-full" />
                </section>
                <section className="bg-card rounded-2xl border border-border/50 p-6 space-y-4">
                  <Skeleton className="h-5 w-40" />
                  <Skeleton className="h-20 w-full" />
                </section>
              </div>
              <div className="lg:col-span-4 space-y-6">
                <section className="bg-card rounded-2xl border border-border/50 p-6 space-y-3">
                  <Skeleton className="h-5 w-28" />
                  <Skeleton className="h-12 w-full" />
                </section>
                <section className="bg-card rounded-2xl border border-border/50 p-6 space-y-3">
                  <Skeleton className="h-5 w-36" />
                  <Skeleton className="h-12 w-full" />
                </section>
              </div>
            </div>
          ) : (
            /* Single step wizard - product configuration form */
            <form id="step1-form" onSubmit={step1Form.handleSubmit(handleStep1Intercept, errors => {
              if (errors.categoryId && !errors.name && !errors.price) {
                scrollToCategoryError()
                return
              }
              const optionalErrors: Array<[keyof Step1FormData, OptionalSectionId]> = [['sku', 'codes'], ['gtin', 'codes'], ['description', 'description'], ['satProductKey', 'fiscal'], ['satUnitKey', 'fiscal']]
              const target = optionalErrors.find(([field]) => errors[field])
              if (target) revealSection(target[1])
              requestAnimationFrame(() => document.querySelector<HTMLElement>('[aria-invalid="true"]')?.scrollIntoView?.({ block: 'nearest' }))
            })}>
              {esVariante && (
                <div className="mb-6">
                  <VariantNotice
                    product={existingProduct}
                    onOpenFamily={() =>
                      pedirCerrar(() => navigate(`${fullBasePath}/menumaker/products?familia=${existingProduct.productGroupId}`))
                    }
                  />
                </div>
              )}
              {soloVer && (
                <p role="note" className="mb-4 rounded-xl border border-input bg-muted p-4 text-sm sm:mb-6">
                  {tMenu('products.soloVer')}
                </p>
              )}
              <fieldset
                disabled={guardarEdicion.isPending || soloVer}
                className="min-w-0 [&:disabled_button]:pointer-events-none space-y-4 sm:space-y-6 [&_button:not([role=switch]):not([role=checkbox]):not([role=radio])]:min-h-11"
              >
                {coreType}
                <section data-tour="product-wizard-core" className="rounded-2xl border border-input bg-card p-4 sm:p-6">
                  <div className="grid min-w-0 grid-cols-1 gap-5 sm:grid-cols-2">
                    <div className="min-w-0">{coreName}</div>
                    <div className="min-w-0 space-y-4">{corePrice}</div>
                    <div className="min-w-0 space-y-5">
                      {coreCategory}
                      {/* Marca (hz:5fad4f26:D18): datos generales, sólo para reportes. Una familia nueva no la lleva (cada variante la suya). */}
                      {!conVariantesActiva && (
                        <MarcaDelProductoField
                          venueId={venueId}
                          value={step1Form.watch('brand')}
                          onChange={m => step1Form.setValue('brand', m, { shouldDirty: true })}
                          triggerClassName="h-12 max-w-none text-base"
                        />
                      )}
                    </div>
                    <div className="min-w-0">{corePhoto}</div>
                  </div>
                </section>
                {typeFields}
                {mode === 'create' && !conVariantesActiva && (
                  <VenderEnCanales estado={venderEn} className="rounded-2xl bg-card sm:p-6" />
                )}
                <div data-tour="product-wizard-primary-options" className="min-w-0 space-y-3">{primaryOptions.map(renderOptional)}</div>
                {moreOptions.length > 0 && <div className="min-w-0 space-y-3">
                  <h2 className="text-sm font-medium text-muted-foreground">{t('wizard.optional.more')}</h2>
                  {moreOptions.map(renderOptional)}
                </div>}
              </fieldset>
            </form>
          )}
        </div>
      </FullScreenModal>

      <AlertDialog open={sectionToRemove !== null} onOpenChange={value => { if (!value) setSectionToRemove(null) }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('wizard.optional.removeTitle', { section: sectionToRemove ? t(`wizard.optional.${sectionToRemove}.title`) : '' })}</AlertDialogTitle>
            <AlertDialogDescription>{t('wizard.optional.removeDescription')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tCommon('cancel')}</AlertDialogCancel>
            <AlertDialogAction onClick={() => { if (sectionToRemove) removeOptional(sectionToRemove) }}>{t('wizard.optional.confirmRemove')}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <SimpleConfirmDialog
        open={confirmarDescartar}
        onOpenChange={setConfirmarDescartar}
        title={t('wizard.discard.title')}
        message={t(mode === 'edit' ? 'wizard.discard.editDescription' : 'wizard.discard.description')}
        confirmLabel={t('wizard.discard.confirm')}
        cancelLabel={t('wizard.discard.keepEditing')}
        variant="destructive"
        onConfirm={() => {
          setConfirmarDescartar(false)
          cerrar()
        }}
      />

      {/* Primer encendido del IVA por producto (decisión del founder, 12-oct): sin «Continuar» no se guarda */}
      <ConfirmarEncendidoIva
        open={porConfirmarIva !== null}
        onContinuar={() => {
          if (porConfirmarIva) handleStep1Submit(porConfirmarIva)
          setPorConfirmarIva(null)
        }}
        onCancelar={() => setPorConfirmarIva(null)}
      />

      <SimpleConfirmDialog
        open={porQuitarReceta !== null}
        onOpenChange={abierto => !abierto && setPorQuitarReceta(null)}
        title={t('conversion.toQuantity.title')}
        message={t('conversion.toQuantity.message')}
        confirmLabel={t('conversion.toQuantity.confirm')}
        cancelLabel={t('conversion.toQuantity.cancel')}
        variant="destructive"
        onConfirm={() => {
          if (porQuitarReceta) handleStep1Submit(porQuitarReceta, true)
          setPorQuitarReceta(null)
        }}
      />

      {/* Add Ingredient Dialog - works in both create and edit modes */}
      <AddIngredientDialog
        open={addIngredientOpen}
        onOpenChange={setAddIngredientOpen}
        product={{
          id: createdProductId || productId || 'temp-product',
          name: step1Form.watch('name') || step1Data?.name || t('wizard.newProduct', { defaultValue: 'Nuevo Producto' }),
        }}
        mode="create"
        onAddTempIngredient={ingredient => {
          const current = step3RecipeForm.getValues('ingredients')
          step3RecipeForm.setValue('ingredients', [...current, { ...ingredient, isOptional: ingredient.isOptional ?? false }], {
            shouldDirty: true,
          })
          toast({
            title: t('recipes.messages.ingredientAdded'),
            variant: 'default',
          })
        }}
      />
    </>
  )
}
