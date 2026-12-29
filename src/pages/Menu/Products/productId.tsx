import {
  getProduct,
  updateProduct,
  getMenuCategories,
  getModifierGroups,
  deleteProduct as deleteProductService,
  IVA_QUERY_KEY,
  type BloqueoIva,
} from '@/services/menu.service'
import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { falloDeCarga } from '@/lib/falloDeCarga'
import { recipesApi } from '@/services/inventory.service'
import AlertDialogWrapper from '@/components/alert-dialog'
import MultipleSelector from '@/components/multi-selector'
import { LoadingButton } from '@/components/loading-button'
import { Button } from '@/components/ui/button'
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage, FormDescription } from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Label } from '@/components/ui/label'
import { useImageUploader } from '@/hooks/use-image-uploader'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useToast } from '@/hooks/use-toast'
import { useBreadcrumb } from '@/context/BreadcrumbContext'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, ImageIcon, Package, Store, Beef } from 'lucide-react'
import Cropper from 'react-easy-crop' // <-- Import del Cropper
import { useEffect, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import api from '@/api'
import { mensajeDelServidor4xx } from '@/utils/apiError'
import { ProductWizardDialog } from '@/pages/Inventory/components/ProductWizardDialog'
import { useMasterCatalogError } from '@/features/master-catalog/use-master-catalog-error'
import { cn } from '@/lib/utils'
import {
  getSkuValidationRules,
  getNameValidationRules,
  getPriceValidationRules,
  getCategoryValidationRules,
  getTypeValidationRules,
  transformSkuToUppercase,
} from '@/lib/validators/product'
import { isCanonicalProductType, isLegacyProductType, PRODUCT_TYPES_EN_LA_FICHA, productTypeLabel } from '@/lib/product-types'
import { AvisoAparatosIva } from '@/pages/Menu/Products/components/AvisoAparatosIva'
import {
  bloqueosDelError,
  esperaDelIva,
  ConfirmarEncendidoIva,
  SelectorIva,
  useEstadoIva,
  type TratamientoElegible,
} from '@/pages/Menu/Products/components/SelectorIva'
import { VariantNotice } from '@/features/product-variants/components/VariantNotice'
import { sinCamposDelPadre } from '@/features/product-variants/families'
import { MarcaDelProductoField } from './components/MarcaDelProductoField'
import { ListaDeTextosField } from './components/ListaDeTextosField'
import { limpiarMarca, marcasKey } from './marcaDelProducto'
import { deriveBusinessCategory } from '@/config/sector-terminology'
import { codigoDelError } from '@/features/product-variants/errors'
import { useInvalidarCatalogo } from '@/features/product-variants/hooks'
import { VenderEnCanales } from '@/pages/Delivery/components/VenderEnCanales'
import { useVenderEnCanales } from '@/pages/Delivery/components/useVenderEnCanales'
import { PaquetesQueDejanDeVenderse } from '@/pages/CreditPacks/PaquetesQueDejanDeVenderse'

// Esquema de validación
// const FormSchema = z.object({
//   name: z
//     .string()
//     .min(3, { message: 'El nombre debe tener al menos 3 caracteres.' })
//     .max(30, { message: 'El nombre no debe tener más de 30 caracteres.' }),
//   description: z
//     .string()
//     .min(10, { message: 'La descripción debe tener al menos 10 caracteres.' })
//     .max(160, { message: 'La descripción no debe tener más de 160 caracteres.' }),
//   imageUrl: z.string().optional(),
//   categories: z.array(z.string()).min(1, { message: 'Selecciona al menos una categoría.' }),
// })

export default function ProductId() {
  const { t, i18n } = useTranslation('menu')
  const { t: tCommon } = useTranslation('common')
  const { productId } = useParams()
  const { venue, venueId, venueSlug, fullBasePath } = useCurrentVenue()
  const handleMasterCatalogError = useMasterCatalogError(venue?.organizationId)
  const queryClient = useQueryClient()
  const location = useLocation()
  const { toast } = useToast()
  const navigate = useNavigate()
  const { setCustomSegment, clearCustomSegment } = useBreadcrumb()

  // State to handle broken images
  const [imageError, setImageError] = useState(false)
  const [wizardOpen, setWizardOpen] = useState(false)

  // State for inventory tracking
  const [trackInventory, setTrackInventory] = useState<boolean>(false)
  const [inventoryMethod, setInventoryMethod] = useState<'QUANTITY' | 'RECIPE' | null>(null)

  // IVA por producto (6b): lo elegido (sólo si el dueño lo tocó), los bloqueos del 409 y el guardado en espera del aviso de primer encendido
  const [iva, setIva] = useState<TratamientoElegible | undefined>()
  const [bloqueosIva, setBloqueosIva] = useState<BloqueoIva[] | undefined>()
  const [porConfirmarIva, setPorConfirmarIva] = useState<any>(null)

  // Codex C4: si otra sesión volvió variante este producto con la ficha abierta, guardar da 409 PRODUCT_FIELD_OWNED_BY_GROUP. Se relee
  // la ficha (pasa a modo variante) y el catálogo. En el error sólo queda esta marca: al llegar la ficha nueva se conserva lo que el
  // formulario tenga EN ESE MOMENTO (el dueño pudo seguir tecleando mientras recargaba), y el inventario sólo si el dueño lo cambió
  // respecto de la ficha de antes del 409 (si otra sesión lo activó, no se pisa).
  const invalidarCatalogo = useInvalidarCatalogo()
  const conservarTrasConflicto = useRef<{
    fichaAntes: unknown
    trackInventory: boolean
    inventoryMethod: 'QUANTITY' | 'RECIPE' | null
  } | null>(null)
  // El efecto que adopta la ficha no depende del inventario elegido: lo lee de aquí para no usar un valor de un render viejo.
  const inventarioElegido = useRef({ trackInventory, inventoryMethod })
  inventarioElegido.current = { trackInventory, inventoryMethod }

  // Traemos la información del producto
  const productQuery = useQuery({
    queryKey: ['product', venueId, productId],
    queryFn: () => getProduct(venueId!, productId!),
    enabled: !!venueId && !!productId,
  })
  const { data, isLoading, dataUpdatedAt } = productQuery
  // Una variante (talla/color): nombre, descripción, categoría, tipo, foto, IVA y extras son del padre — se ven, no se editan ni se mandan.
  const esVariante = !!data?.productGroupId
  const [listaAMedias, setListaAMedias] = useState(false)
  // «Alérgenos» en giros de comida; en los demás, sólo si el producto es de comida o ya trae alguno (para poder quitarlo).
  const conAlergenos =
    deriveBusinessCategory(venue?.type) === 'FOOD_SERVICE' ||
    ['FOOD_AND_BEV', 'FOOD', 'BEVERAGE', 'ALCOHOL'].includes(data?.type) ||
    !!data?.allergens?.length

  // Traemos las categorías disponibles para el selector
  const categoriesQuery = useQuery({
    queryKey: ['menu-categories', venueId],
    queryFn: () => getMenuCategories(venueId!),
    enabled: !!venueId,
  })
  const { data: categories } = categoriesQuery

  // Traemos los grupos de modificadores disponibles para el selector
  const modifierGroupsQuery = useQuery({
    queryKey: ['modifier-groups', venueId],
    queryFn: () => getModifierGroups(venueId!),
    enabled: !!venueId,
  })
  const { data: modifierGroups } = modifierGroupsQuery
  // Sin la lista, todo modificador parece borrado: se mandaría vacío y el SERVIDOR quitaría los que tiene, mientras la pantalla los sigue enseñando.
  const modificadoresListos = modifierGroups !== undefined

  const estadoIva = useEstadoIva(venueId)
  const ivaCambio = iva !== undefined && iva !== data?.ivaTratamiento
  // Un estado que no dice `encendido: true` (apagado, cargando o con error) nunca se salta el aviso del primer encendido.
  const pideAvisoIva = ivaCambio && iva !== 'IVA_16' && estadoIva.data?.encendido !== true

  // D1 «Vender en»: con la lista vieja por código, el canal reconoce al producto por su código (el de la ficha guardada).
  const venderEn = useVenderEnCanales(venueId ?? '', { id: productId, sku: data?.sku })
  const [guardandoCanales, setGuardandoCanales] = useState(false)

  // Fetch recipe data if product has RECIPE inventory method
  const recipeQuery = useQuery({
    queryKey: ['product-recipe', venueId, productId],
    queryFn: async () => {
      if (!productId) return null
      try {
        const response = await recipesApi.get(venueId!, productId)
        return response.data.data
      } catch (error) {
        // Sólo un 404 significa «sin receta»; lo demás es un fallo, no un producto sin ingredientes.
        if ((error as { response?: { status?: number } })?.response?.status === 404) return null
        throw error
      }
    },
    enabled: !!venueId && !!productId && data?.inventoryMethod === 'RECIPE',
  })
  const recipeData = recipeQuery.data

  const from = (location.state as any)?.from || '/'
  const listasGuardadas = useRef<{ allergens?: string[]; tags?: string[] }>({})

  const saveProduct = useMutation({
    mutationFn: async (formValues: any) => {
      // Filter out invalid modifier groups (ones deleted from database)
      const requestedModifierIds = Array.isArray(formValues.modifierGroups) ? formValues.modifierGroups.map((o: any) => o?.value ?? o) : []

      const validModifierIds = requestedModifierIds.filter((id: string) => modifierGroups?.some(mg => mg.id === id))

      const payload: any = {
        name: formValues.name,
        // hz:e8c8a280:D1: vacío = `null` (borrar). `undefined` no viaja en el JSON y el SERVIDOR conservaba el dato de antes.
        description: formValues.description || null,
        price: Number(formValues.price),
        type: formValues.type,
        sku: formValues.sku,
        gtin: formValues.gtin || null,
        categoryId: formValues.categoryId,
        modifierGroupIds: validModifierIds, // Only send valid modifier groups
        allowCreditRedemption: formValues.allowCreditRedemption,
        requireCreditForBooking: formValues.requireCreditForBooking,
        soldByWeight: formValues.soldByWeight === true,
        upsellEnabled: formValues.upsellEnabled === true,
        // Inventory tracking configuration
        trackInventory: trackInventory,
        inventoryMethod: trackInventory ? inventoryMethod : null,
        // IVA por producto (6b): sólo si el dueño lo cambió (reenviar el mismo IVA no es un cambio)
        ...(iva && iva !== data?.ivaTratamiento ? { ivaTratamiento: iva } : {}),
        // Foto: sólo la recién subida; reenviar la de antes desharía la que otro le puso.
        ...(formValues.fotoPorGuardar ? { imageUrl: formValues.fotoPorGuardar } : {}),
        // Marca (hz:5fad4f26:D18): sólo si cambió; quien no usa marcas manda lo mismo que antes. `null` = quitarla.
        ...(limpiarMarca(formValues.brand) !== (data?.brand ?? null) ? { brand: limpiarMarca(formValues.brand) } : {}),
      }
      // Alérgenos y etiquetas (hz:2cf27d4c:D1): sólo la lista que cambió, completa; vacía = se quitan todos. Se compara con lo último
      // que esta ficha guardó o leyó: con `data`, reponer uno recién quitado no se mandaba si la recarga aún no llegaba.
      for (const lista of ['allergens', 'tags'] as const)
        if (JSON.stringify(formValues[lista] ?? []) !== JSON.stringify(listasGuardadas.current[lista] ?? []))
          payload[lista] = formValues[lista]

      // El costo por cantidad viaja si cambió. hz:7dc9092c:D19: al cambiar la forma de venta se pide de nuevo (pieza ↔ kilo), y
      // hz:fadcb147:D29: entonces viaja SIEMPRE, aunque sea el mismo número (sin él, el SERVIDOR vacía el costo viejo).
      const costo = Number(formValues.costPerUnit)
      const cambioLaForma = !!formValues.soldByWeight !== !!data?.soldByWeight
      if (trackInventory && inventoryMethod === 'QUANTITY' && costo > 0 && (cambioLaForma || costo !== Number(data?.cost)))
        payload.cost = costo

      // Add unit if tracking inventory
      if (trackInventory && formValues.unit) {
        payload.unit = formValues.unit
      }

      // Venta por peso: fijar unidad a KILOGRAM (aunque no rastree inventario). El
      // backend también lo fuerza; lo enviamos explícito para dejar el catálogo consistente.
      if (formValues.soldByWeight === true) {
        payload.unit = 'KILOGRAM'
      }

      return await updateProduct(venueId!, productId!, esVariante ? sinCamposDelPadre(payload) : payload)
    },
    onSuccess: async (_data, formValues: any) => {
      listasGuardadas.current = formValues
      // Y para el formulario: si no, volver a poner el que se acaba de quitar no prendía «Guardar» hasta que llegaba la recarga. Lo
      // escrito mientras se guardaba se queda.
      for (const lista of ['allergens', 'tags'] as const) {
        const ahora = form.getValues(lista)
        form.resetField(lista, { defaultValue: formValues[lista] ?? [] })
        form.setValue(lista, ahora, { shouldDirty: true })
      }
      toast({
        title: t('products.detail.toasts.saved'),
        description: t('products.detail.toasts.savedDesc'),
      })
      // Ya guardada, la foto deja de estar pendiente. No se toca la ficha en memoria: rellenaría el formulario y borraría lo tecleado mientras.
      if (formValues.fotoPorGuardar) {
        confirmarFoto(formValues.fotoPorGuardar)
        quitarPendiente(formValues.fotoPorGuardar)
      }
      queryClient.invalidateQueries({ queryKey: ['product', venueId, productId] }) // Refetch product data
      // hz:3a184f5b:D5: «No se vende» al día. reset descarta también una lectura que arrancó antes de guardar, aunque sea la
      // primera y todavía no traiga datos (Codex r6 #3, r7 #1, r8 #1).
      queryClient.resetQueries({ queryKey: ['credit-packs', venueId] })
      queryClient.invalidateQueries({ queryKey: marcasKey(venueId) }) // una marca nueva sale en el selector de los demás productos
      setIva(undefined)
      setBloqueosIva(undefined)
      queryClient.invalidateQueries({ queryKey: IVA_QUERY_KEY(venueId!) })
      // «Vender en» que viajó con ESTE guardado: se aplica ya guardado el producto (si falla, avisa por canal; no deshace nada).
      // Si quedó, la casilla vuelve a seguir al canal (lo tocado ya está en la lectura nueva); si no, se conserva para reintentar.
      if (formValues.venderEn && (await venderEn.aplicar(productId!, { ...formValues.venderEn, alta: false }))) venderEn.reiniciar()
    },
    onError: (error: any) => {
      if (handleMasterCatalogError(error)) return
      if (codigoDelError(error) === 'PRODUCT_FIELD_OWNED_BY_GROUP') {
        conservarTrasConflicto.current = {
          fichaAntes: data,
          trackInventory: data?.trackInventory || false,
          inventoryMethod: data?.inventoryMethod || null,
        }
        setIva(undefined) // el IVA es del padre: en una variante ni se elige ni se manda
        void invalidarCatalogo(venueId!)
      }
      const bloqueos = bloqueosDelError(error)
      setBloqueosIva(bloqueos)
      toast({
        title: t('products.detail.toasts.saveError'),
        // Con bloqueos del IVA, el toast manda a la lista de junto al selector (el texto del servidor termina en «…esto:» sin la lista).
        // Si no, el texto del servidor primero (un 403 de «sólo dueño»), no el genérico de Axios.
        description: bloqueos
          ? t('iva.bloqueos.toast')
          : error.response?.data?.message || error.message || t('products.detail.toasts.saveErrorDesc'),
        // Los bloqueos de encender el IVA son algo por resolver (ámbar en la lista) y «hay facturas en proceso» es una espera: no van en rojo.
        variant: bloqueos || esperaDelIva(error) ? 'default' : 'destructive',
      })
    },
  })

  const deleteImage = useMutation({
    mutationFn: async (_pendiente: string | null) => {
      await api.patch(`/api/v1/dashboard/venues/${venueId}/products/${productId}/image`)
    },
    onSuccess: (_data, pendiente) => {
      // Hasta que el SERVIDOR confirma: si falla, la foto sigue ahí y se ve. Y sólo la que había al tocar «Eliminar», no otra subida después.
      quitarPendiente(pendiente)
      confirmarFoto(null)
      toast({
        title: t('products.detail.toasts.imageDeleted'),
        description: t('products.detail.toasts.imageDeletedDesc'),
      })
      queryClient.invalidateQueries({ queryKey: ['product', venueId, productId] })
    },
  })
  const deleteProduct = useMutation({
    mutationFn: async () => {
      await deleteProductService(venueId!, productId!)
    },
    onSuccess: () => {
      toast({
        title: t('products.detail.toasts.deleted'),
        description: t('products.detail.toasts.deletedDesc'),
      })
      navigate(from)
    },
    // hz:78d02b29:D1: sin esto, un «no se puede borrar» del servidor no se veía (el botón sólo dejaba de girar).
    onError: (error: unknown) => {
      toast({
        title: tCommon('error'),
        description: mensajeDelServidor4xx(error) ?? t('products.detail.toasts.saveErrorDesc'),
        variant: 'destructive',
      })
    },
  })

  // Configuración del formulario
  const form = useForm({
    defaultValues: {
      sku: '',
      gtin: '',
      name: '',
      description: '',
      brand: '',
      allergens: [] as string[],
      tags: [] as string[],
      price: '',
      type: 'REGULAR',
      imageUrl: '',
      categoryId: '',
      modifierGroups: [],
      allowCreditRedemption: true,
      requireCreditForBooking: false,
      soldByWeight: false,
      upsellEnabled: false,
      // Inventory fields
      trackInventory: false,
      inventoryMethod: null as 'QUANTITY' | 'RECIPE' | null,
      unit: '',
      currentStock: '',
      costPerUnit: '',
      reorderPoint: '10',
    },
  })

  const {
    uploading,
    imageUrl, // la foto nueva, ya subida y sin guardar
    imageForCrop, // Aquí se guarda la imagen que se seleccionó pero no se recortó
    crop,
    zoom,
    onCropComplete,
    handleFileUpload,
    handleCropConfirm,
    setImageUrl,
    setImageForCrop,
    setCrop,
    setZoom,
  } = useImageUploader(
    `venues/${venueSlug}/productos`,
    form.watch('name') || '',
    { minWidth: 320, minHeight: 320 }, // Aquí pasas tu configuración
  )

  // La foto ya subida que falta guardar. Si mientras tanto agruparon el producto, la foto es de la familia: aquí ya no se guarda.
  const fotoPorGuardar = esVariante ? null : imageUrl
  // Lo último que el SERVIDOR confirmó sobre la foto. Vale hasta la siguiente lectura de la ficha, que puede tardar o fallar.
  const [fotoEnServidor, setFotoEnServidor] = useState<{ url: string | null; sobre: number } | null>(null)
  // La hora se toma del almacén y no de lo ya pintado: una lectura anterior puede haber llegado un instante antes de esta confirmación.
  const confirmarFoto = (url: string | null) =>
    setFotoEnServidor({ url, sobre: queryClient.getQueryState(['product', venueId, productId])?.dataUpdatedAt ?? 0 })
  const quitarPendiente = (url: string | null) => setImageUrl(actual => (actual === url ? null : actual))
  // Se guardó pero se perdió la respuesta: al releer, el SERVIDOR ya la trae.
  useEffect(() => {
    if (imageUrl && imageUrl === data?.imageUrl) setImageUrl(null)
  }, [imageUrl, data?.imageUrl, setImageUrl])

  // Reset image error when product data changes
  useEffect(() => {
    setImageError(false)
  }, [data?.imageUrl])

  // Clean up breadcrumb on unmount
  useEffect(() => {
    return () => {
      if (productId) {
        clearCustomSegment(productId)
      }
    }
  }, [productId, clearCustomSegment])

  // Mark form as dirty when inventory tracking changes
  useEffect(() => {
    if (data) {
      const hasChanged = trackInventory !== (data.trackInventory || false) || inventoryMethod !== (data.inventoryMethod || null)
      if (hasChanged) {
        form.setValue('trackInventory', trackInventory, { shouldDirty: true })
        form.setValue('inventoryMethod', inventoryMethod, { shouldDirty: true })
      }
    }
  }, [trackInventory, inventoryMethod, data, form])

  // La ficha con la que ya se llenó el formulario
  const fichaAdoptada = useRef<unknown>(null)

  // Sincronizar datos del producto con el formulario cuando carguen
  useEffect(() => {
    // Only proceed if we have both product data AND categories loaded
    if (!data || !categories) return

    // Set custom breadcrumb with product name
    if (productId && data.name) {
      setCustomSegment(productId, data.name)
    }

    const mappedModifierGroups = Array.isArray(data.modifierGroups)
      ? data.modifierGroups
          .map((mg: any) => {
            // FIXED: Use groupId first (the actual ModifierGroup ID), not the join table ID
            const mapped = {
              label: mg?.group?.name || mg?.name || '',
              value: mg?.groupId || mg?.group?.id,
              disabled: false,
            }
            return mapped
          })
          .filter((opt: any) => {
            // Filter out invalid IDs only
            if (!opt.value) return false

            // If modifier groups query hasn't loaded yet, keep all items temporarily
            if (!modifierGroups) return true

            // Check if this modifier group still exists in the database
            const exists = modifierGroups.some(availableMg => availableMg.id === opt.value)
            return exists
          })
      : []

    // La misma ficha: sólo llegaron los modificadores (o cambió una lista). Llenar todo otra vez borraba lo que la persona ya había escrito.
    if (fichaAdoptada.current === data) {
      if (!form.getFieldState('modifierGroups').isDirty) form.resetField('modifierGroups', { defaultValue: mappedModifierGroups as any })
      return
    }
    fichaAdoptada.current = data
    listasGuardadas.current = data

    const categoryId = data.categoryId ?? data.category?.id ?? ''

    // Tras el 409 de «ahora es variante» (Codex C4): lo tecleado AHORA (antes del reset, que lo borra), sólo con la ficha nueva.
    const marca = conservarTrasConflicto.current
    const conservar = marca && marca.fichaAntes !== data ? marca : null
    const tecleado = conservar
      ? Object.fromEntries(
          Object.entries(form.getValues() as Record<string, unknown>).filter(
            // el inventario elegido es estado del componente (abajo); el formulario sólo lo refleja
            ([k]) => k !== 'trackInventory' && k !== 'inventoryMethod' && form.getFieldState(k as any).isDirty,
          ),
        )
      : {}
    const inventario = inventarioElegido.current
    if (conservar) conservarTrasConflicto.current = null

    // Sync inventory state
    const hasInventory = data.trackInventory || false
    const method = data.inventoryMethod || null
    setTrackInventory(hasInventory)
    setInventoryMethod(method)

    form.reset({
      sku: data.sku || '',
      gtin: data.gtin || '',
      name: data.name || '',
      description: data.description || '',
      brand: data.brand || '',
      allergens: data.allergens ?? [],
      tags: data.tags ?? [],
      price: (data.price ?? '').toString(),
      type: data.type || 'REGULAR',
      imageUrl: data.imageUrl || '',
      categoryId: categoryId,
      modifierGroups: mappedModifierGroups,
      allowCreditRedemption: data.allowCreditRedemption ?? true,
      requireCreditForBooking: data.requireCreditForBooking ?? false,
      soldByWeight: data.soldByWeight ?? false,
      upsellEnabled: data.upsellEnabled ?? false,
      // Inventory fields
      trackInventory: hasInventory,
      inventoryMethod: method,
      unit: data.unit || '',
      currentStock: data.inventory?.currentStock?.toString() || '',
      costPerUnit: data.cost?.toString() || '',
      reorderPoint: data.inventory?.minimumStock?.toString() || '10',
    })

    // …y vuelve, menos los campos del padre si ahora es variante. El inventario, sólo si el dueño lo cambió antes del 409.
    if (conservar) {
      const { modifierGroups: _extras, ...sinExtras } = tecleado // en el formulario, `modifierGroupIds` se llama así
      const campos = data.productGroupId ? sinCamposDelPadre(sinExtras) : tecleado
      for (const [campo, valor] of Object.entries(campos)) form.setValue(campo as any, valor as any, { shouldDirty: true })
      // Una sola elección: si cambió cualquiera de los dos, se reponen los dos. Y se marca en el formulario: el efecto que lo marca corrió
      // ANTES de este `reset` (que borra la marca) y el estado no cambia de valor, así que no vuelve a correr («Guardar» quedaba apagado).
      if (inventario.trackInventory !== conservar.trackInventory || inventario.inventoryMethod !== conservar.inventoryMethod) {
        setTrackInventory(inventario.trackInventory)
        setInventoryMethod(inventario.inventoryMethod)
        form.setValue('trackInventory', inventario.trackInventory, { shouldDirty: true })
        form.setValue('inventoryMethod', inventario.inventoryMethod, { shouldDirty: true })
      }
    }
  }, [data, categories, modifierGroups, form, productId, setCustomSegment])

  // hz:7dc9092c:D19: cada venta guarda el costo del producto por unidad de venta (pieza o kilo). Si cambió la forma de venta, el costo
  // guardado ya no vale: el interruptor lo vacía y no se guarda hasta escribir el nuevo.
  const costoPorConfirmar = Number(data?.cost) > 0 && !!form.watch('soldByWeight') !== !!data?.soldByWeight

  // Manejador del submit
  // function onSubmit(formValues: z.infer<typeof FormSchema>) {
  function onSubmit(formValues: any) {
    if (!modificadoresListos) return
    if (costoPorConfirmar && trackInventory && inventoryMethod === 'QUANTITY' && !(Number(formValues.costPerUnit) > 0)) {
      navigate(`${location.pathname}#inventory`, { replace: true })
      form.setError('costPerUnit', { type: 'required', message: t('products.detail.inventory.costChanged') })
      return
    }
    // Ni `venderEn` ni `fotoPorGuardar` son campos del formulario: viajan con ESTE guardado y su onSuccess los lee.
    const conCanales = { ...formValues, fotoPorGuardar, ...(venderEn.cambio ? { venderEn: venderEn.envio() } : {}) }
    if (pideAvisoIva) {
      setPorConfirmarIva(conCanales) // el guardado espera el «Continuar» del aviso del primer encendido
      return
    }
    saveProduct.mutate(conCanales)
  }

  // Sólo cambió «Vender en»: el producto no se toca (ni se valida), sólo sus canales.
  const soloCanales = venderEn.cambio && !form.formState.isDirty && !ivaCambio && !fotoPorGuardar
  async function guardarSoloCanales() {
    setGuardandoCanales(true)
    const quedo = await venderEn.aplicar(productId!, { ...venderEn.envio(), alta: false, soloCanales: true })
    setGuardandoCanales(false)
    if (!quedo) return // lo marcado se queda para reintentar; el aviso ya salió
    venderEn.reiniciar() // la casilla vuelve a seguir al canal: un cambio posterior desde Delivery se ve tal cual
    toast({ title: t('products.detail.toasts.saved'), description: t('products.detail.toasts.savedDesc') })
  }

  if (!venueId || !productId || isLoading || categoriesQuery.isLoading) {
    return <div>{t('forms.messages.loading')}</div>
  }

  if (!data) {
    // Un 404 es un producto que no existe; lo demás es una lectura que no llegó.
    const noExiste = (productQuery.error as { response?: { status?: number } } | null)?.response?.status === 404
    if (noExiste || !falloDeCarga(productQuery)) return <div>{t('products.detail.notFound')}</div>
    return <AvisoDeCarga query={productQuery} hayDatos={false} />
  }

  // Sin categorías el formulario nunca se llena (ver el efecto de arriba): saldría la ficha en blanco.
  if (categories === undefined) {
    return <AvisoDeCarga query={categoriesQuery} hayDatos={false} />
  }

  const displayedImageUrl = fotoPorGuardar || (fotoEnServidor?.sobre === dataUpdatedAt ? fotoEnServidor.url : data.imageUrl)

  // Get current tab from URL or default to "details"
  const currentTab = location.hash.replace('#', '') || 'details'

  return (
    <div className="flex flex-col min-h-screen bg-background">
      {/* Se queda pegado debajo de las pestañas del menú (MenuMakerLayout, h-14) para tener «Guardar» a la mano; en el celular
          ocupa varios renglones, así que ahí se quedan las secciones (hz:0f92f3e4:D4). */}
      <div className="md:sticky top-14 z-20 flex flex-wrap xl:flex-nowrap justify-between gap-y-2 w-full px-4 py-3 bg-background/95 border-b border-border shadow-md backdrop-blur-sm">
        <div className="space-x-3 flex items-center">
          <Button variant="ghost" size="icon" onClick={() => navigate(from)}>
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <h1 className="text-xl font-semibold text-foreground">{form.watch('name') || data.name}</h1>
        </div>
        <div className="flex flex-wrap xl:flex-nowrap items-center gap-2">
          <AlertDialogWrapper
            triggerTitle={t('products.detail.delete')}
            title={t('products.detail.deleteTitle')}
            message={t('products.detail.deleteMessage')}
            rightButtonLabel={t('products.detail.deleteConfirm')}
            rightButtonVariant="default"
            onRightButtonClick={() => deleteProduct.mutate()}
          />
          <Button
            variant="outline"
            size="sm"
            onClick={() => setWizardOpen(true)}
            className="border-primary text-primary hover:bg-primary/10"
          >
            <Package className="mr-2 h-4 w-4" />
            {t('products.detail.configureInventory')}
          </Button>
          <LoadingButton
            loading={saveProduct.isPending || guardandoCanales}
            onClick={soloCanales ? guardarSoloCanales : form.handleSubmit(onSubmit)}
            variant="default"
            size="sm"
            disabled={
              !(form.formState.isDirty || listaAMedias || ivaCambio || venderEn.cambio || fotoPorGuardar) ||
              saveProduct.isPending ||
              deleteImage.isPending || // una a la vez: si las respuestas se cruzan, la pantalla enseñaría otra foto
              guardandoCanales ||
              !modificadoresListos ||
              uploading ||
              (!!imageForCrop && !esVariante) // una foto que aún no sube se perdería al guardar
            }
          >
            {saveProduct.isPending || guardandoCanales ? t('products.detail.saving') : t('modifiers.forms.save')}
          </LoadingButton>
        </div>
      </div>

      {/* Horizontal Navigation - VenueEditLayout Pattern */}
      <nav className="max-md:sticky top-14 bg-card h-14 z-10 shadow-sm flex items-center space-x-6 lg:space-x-8 border-b border-border px-6">
        <a
          href="#details"
          className={cn(
            'text-sm font-medium transition-colors py-4 border-b-2',
            currentTab === 'details' ? 'text-foreground border-primary' : 'text-muted-foreground border-transparent hover:text-primary',
          )}
        >
          {t('products.tabs.details')}
        </a>
        <a
          href="#inventory"
          className={cn(
            'text-sm font-medium transition-colors py-4 border-b-2',
            currentTab === 'inventory' ? 'text-foreground border-primary' : 'text-muted-foreground border-transparent hover:text-primary',
          )}
        >
          {t('products.tabs.inventory')}
        </a>
        <a
          href="#modifiers"
          className={cn(
            'text-sm font-medium transition-colors py-4 border-b-2',
            currentTab === 'modifiers' ? 'text-foreground border-primary' : 'text-muted-foreground border-transparent hover:text-primary',
          )}
        >
          {t('products.tabs.modifiers')}
        </a>
      </nav>

      {/* Content */}
      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="container mx-auto pt-6 pb-20 px-4 grow overflow-auto">
          <div className="max-w-4xl">
            <AvisoDeCarga query={categoriesQuery} hayDatos />
            <AvisoDeCarga query={modifierGroupsQuery} hayDatos={modificadoresListos} />
            {/* IVA por producto (6b, §5.5): aviso fijo de aparatos viejos, sólo con el IVA encendido */}
            <AvisoAparatosIva venueId={venueId!} className="mb-4" />
            {esVariante && (
              <div className="mb-4">
                <VariantNotice
                  product={data}
                  onOpenFamily={() => navigate(`${fullBasePath}/menumaker/products?familia=${data.productGroupId}`)}
                />
              </div>
            )}
            {/* Details Section */}
            {currentTab === 'details' && (
              <div className="space-y-6">
                <FormField
                  control={form.control}
                  name="sku"
                  rules={getSkuValidationRules(t)}
                  render={({ field }) => {
                    return (
                      <FormItem>
                        <FormLabel>{t('products.create.sku')}</FormLabel>
                        <FormControl>
                          <Input
                            placeholder={t('products.detail.skuPlaceholder')}
                            className="max-w-96 uppercase"
                            {...field}
                            onChange={e => field.onChange(transformSkuToUppercase(e.target.value))}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )
                  }}
                />

                {/* GTIN */}
                <FormField
                  control={form.control}
                  name="gtin"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('products.create.gtin')}</FormLabel>
                      <FormControl>
                        <Input placeholder={t('products.create.gtinPlaceholder')} className="max-w-96" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {/* Nombre */}
                <FormField
                  control={form.control}
                  name="name"
                  // Una variante no valida el nombre (QA ALTO-1): es del padre («Playera QA Pro · S · Azul · Corta» pasa de 30), no se edita
                  // ni se manda. Las reglas en `undefined` (no `{}`) apagan las que el campo ya tenía si la ficha pasa a variante abierta.
                  rules={esVariante ? { required: false, minLength: undefined, maxLength: undefined } : getNameValidationRules(t)}
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('forms.name')}</FormLabel>
                      <FormControl>
                        <Input placeholder={t('products.create.namePlaceholder')} className="max-w-96" {...field} disabled={esVariante} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                {/* Campo Descripción */}
                <FormField
                  control={form.control}
                  name="description"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('products.create.descriptionOptional')}</FormLabel>
                      <FormControl>
                        <Textarea
                          placeholder={t('products.create.descriptionPlaceholder')}
                          className="max-w-96"
                          {...field}
                          disabled={esVariante}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {/* Marca (hz:5fad4f26:D18): datos generales, sólo para reportes. Cada variante lleva la suya. */}
                <FormField
                  control={form.control}
                  name="brand"
                  render={({ field }) => (
                    <FormItem>
                      <MarcaDelProductoField
                        venueId={venueId}
                        value={field.value}
                        onChange={marca => form.setValue('brand', marca ?? '', { shouldDirty: true })}
                      />
                    </FormItem>
                  )}
                />

                {/* Alérgenos y etiquetas (hz:2cf27d4c:D1): son de cada producto, también de cada variante. */}
                {(['allergens', 'tags'] as const).map(lista => {
                  if (lista === 'allergens' && !conAlergenos) return null
                  return (
                    <FormField
                      key={lista}
                      control={form.control}
                      name={lista}
                      render={({ field }) => (
                        <FormItem>
                          <ListaDeTextosField
                            label={t(`products.${lista}.label`)}
                            help={t(`products.${lista}.help`)}
                            placeholder={t(`products.${lista}.placeholder`)}
                            value={field.value ?? []}
                            onChange={valores => form.setValue(lista, valores, { shouldDirty: true })}
                            onEscribiendo={setListaAMedias}
                          />
                        </FormItem>
                      )}
                    />
                  )
                })}

                <FormField
                  control={form.control}
                  name="price"
                  rules={getPriceValidationRules(t)}
                  render={({ field }) => {
                    return (
                      <FormItem>
                        <FormLabel>{form.watch('soldByWeight') ? t('forms.pricePerKg') : t('forms.price')}</FormLabel>
                        <FormControl>
                          <Input placeholder={t('products.create.pricePlaceholder')} className="max-w-96" {...field} />
                        </FormControl>
                        {form.watch('soldByWeight') && <FormDescription>{t('products.detail.pricePerKgHint')}</FormDescription>}
                        <FormMessage />
                      </FormItem>
                    )
                  }}
                />
                <SelectorIva
                  venueId={venueId!}
                  actual={data?.ivaTratamiento}
                  ajusteDeliveryAlgunaVez={data?.ajusteDeliveryAlgunaVez}
                  value={iva}
                  onChange={v => {
                    setIva(v)
                    setBloqueosIva(undefined)
                  }}
                  bloqueos={bloqueosIva}
                  disabled={esVariante}
                />
                <FormField
                  control={form.control}
                  name="type"
                  rules={getTypeValidationRules(t)}
                  render={({ field }) => {
                    // W1: los tipos alineados con Square, sin servicio con cita ni clase (los maneja «Servicios», y el alta
                    // tampoco los ofrece). El tipo GUARDADO del producto siempre está entre las opciones: un servicio, una
                    // clase o uno viejo (RETAIL, FOOD…) se muestra con su nombre y se conserva si nadie lo cambia. Un valor que
                    // no es opción en el momento en que llega deja el select vacío (Radix lo borra) y el formulario no guarda
                    // («El tipo es requerido»): por eso la opción sale de `data.type`, que ya está en el render en que el
                    // formulario todavía no se llena, y no de `field.value`.
                    const guardado = typeof data.type === 'string' ? data.type : ''
                    const fueraDeLista = guardado && !(PRODUCT_TYPES_EN_LA_FICHA as string[]).includes(guardado) ? guardado : null
                    // Lo que se agenda ya no cambia de tipo (founder, 29-dic): hz:3b3000c9:D4. El SERVIDOR lo rechaza; aquí se dice antes.
                    const tipoFijo = ['APPOINTMENTS_SERVICE', 'CLASS', 'EVENT', 'SERVICE'].includes(guardado)
                    return (
                      <FormItem className="max-w-96">
                        <FormLabel>{t('products.create.type')}</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value} disabled={esVariante || tipoFijo}>
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue placeholder={t('products.create.typePlaceholder')} />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectGroup>
                              <SelectLabel>{t('products.create.selectType')}</SelectLabel>
                              {PRODUCT_TYPES_EN_LA_FICHA.map(code => (
                                <SelectItem key={code} value={code}>
                                  {productTypeLabel(code, i18n.language)}
                                </SelectItem>
                              ))}
                              {fueraDeLista && (
                                <SelectItem value={fueraDeLista}>
                                  {isCanonicalProductType(fueraDeLista)
                                    ? productTypeLabel(fueraDeLista, i18n.language)
                                    : isLegacyProductType(fueraDeLista)
                                      ? t(`products.create.types.${fueraDeLista.toLowerCase()}`)
                                      : fueraDeLista}
                                </SelectItem>
                              )}
                            </SelectGroup>
                          </SelectContent>
                        </Select>
                        {tipoFijo && <FormDescription>{t('products.detail.tipoFijo')}</FormDescription>}
                        <FormMessage />
                      </FormItem>
                    )
                  }}
                />
                {/* Campo para subir imagen */}
                <FormField
                  control={form.control}
                  name="imageUrl"
                  render={() => (
                    <FormItem>
                      <FormLabel>{t('products.create.photo')}</FormLabel>
                      <FormControl>
                        <div className="pb-4">
                          {/* 1) Si el usuario ya seleccionó una imagen pero todavía no la recorta, mostramos el Cropper */}
                          {imageForCrop ? (
                            <div>
                              <div className="relative w-full h-64 bg-muted">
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
                              <div className="flex justify-between mt-4">
                                <Button
                                  variant="outline"
                                  type="button"
                                  onClick={() => setImageForCrop(null)}
                                  disabled={uploading || esVariante}
                                >
                                  {t('forms.buttons.cancel')}
                                </Button>
                                <Button type="button" onClick={() => void handleCropConfirm()} disabled={uploading || esVariante}>
                                  {t('products.create.confirm')}
                                </Button>
                              </div>
                            </div>
                          ) : displayedImageUrl && !imageError ? (
                            // 2) Si ya hay una imagen (de la BD o subida) y NO estamos recortando:
                            <div className="relative flex space-x-4">
                              {/* Sección Izquierda: Imagen */}
                              <div className="w-1/3">
                                <img
                                  src={displayedImageUrl}
                                  alt={t('products.imageAlt')}
                                  className="object-cover w-full h-auto rounded-md"
                                  onError={() => setImageError(true)}
                                />
                              </div>

                              {/* Sección Derecha: Texto y Botones */}
                              <div className="flex-1 space-y-2">
                                <p className="text-base">{t('products.create.photoVisible')}</p>
                                <p className="text-sm text-green-600">
                                  <a href="https://www.ubereats.com" target="_blank" rel="noreferrer">
                                    {t('products.create.photoGuidelines')}
                                  </a>
                                  .
                                </p>
                                <p className="text-sm text-muted-foreground">{t('products.create.photoRequirements')}</p>

                                <div className="absolute bottom-0 flex mt-2 space-x-2">
                                  <Button
                                    variant="outline"
                                    type="button"
                                    disabled={uploading || esVariante}
                                    onClick={() => {
                                      // Simulamos un click en un input "file" invisible
                                      // o podrías usar un <Input type="file" hidden /> con ref
                                      const fileInput = document.createElement('input')
                                      fileInput.type = 'file'
                                      fileInput.accept = 'image/*'
                                      fileInput.onchange = (e: any) => {
                                        const file = e.target.files?.[0]
                                        if (file) {
                                          handleFileUpload(file)
                                          setImageError(false) // Reset error state when uploading new image
                                        }
                                      }
                                      fileInput.click()
                                    }}
                                  >
                                    {t('products.create.replace')}
                                  </Button>
                                  <Button
                                    variant="destructive"
                                    type="button"
                                    disabled={uploading || esVariante || saveProduct.isPending || deleteImage.isPending}
                                    onClick={() => deleteImage.mutate(imageUrl)}
                                  >
                                    {t('products.create.delete')}
                                  </Button>
                                </div>
                              </div>
                            </div>
                          ) : displayedImageUrl && imageError ? (
                            // 2b) Si hay una imagen pero falló al cargar, mostrar placeholder elegante
                            <div className="relative flex space-x-4">
                              {/* Sección Izquierda: Placeholder para imagen rota */}
                              <div className="w-64 h-64 flex flex-col items-center justify-center bg-muted border-2 border-border rounded-md">
                                <ImageIcon className="w-12 h-12 text-muted-foreground mb-2" />
                                <p className="text-sm text-muted-foreground text-center">{t('products.detail.imageUnavailable')}</p>
                                <p className="text-xs text-muted-foreground text-center mt-1">{t('products.detail.imageCouldNotLoad')}</p>
                              </div>

                              {/* Sección Derecha: Texto y Botones */}
                              <div className="flex-1 space-y-2">
                                <p className="text-base">{t('products.create.photoVisible')}</p>
                                <p className="text-sm text-green-600">
                                  <a href="https://www.ubereats.com" target="_blank" rel="noreferrer">
                                    {t('products.create.photoGuidelines')}
                                  </a>
                                  .
                                </p>
                                <p className="text-sm text-muted-foreground">{t('products.create.photoRequirements')}</p>

                                <div className="absolute bottom-0 flex mt-2 space-x-2">
                                  <Button
                                    variant="outline"
                                    type="button"
                                    disabled={uploading || esVariante}
                                    onClick={() => {
                                      // Simulamos un click en un input "file" invisible
                                      // o podrías usar un <Input type="file" hidden /> con ref
                                      const fileInput = document.createElement('input')
                                      fileInput.type = 'file'
                                      fileInput.accept = 'image/*'
                                      fileInput.onchange = (e: any) => {
                                        const file = e.target.files?.[0]
                                        if (file) {
                                          handleFileUpload(file)
                                          setImageError(false) // Reset error state when uploading new image
                                        }
                                      }
                                      fileInput.click()
                                    }}
                                  >
                                    {t('products.create.replace')}
                                  </Button>
                                  <Button
                                    variant="destructive"
                                    type="button"
                                    disabled={uploading || esVariante || saveProduct.isPending || deleteImage.isPending}
                                    onClick={() => deleteImage.mutate(imageUrl)}
                                  >
                                    {t('products.create.delete')}
                                  </Button>
                                </div>
                              </div>
                            </div>
                          ) : (
                            // 3) Si no hay nada de imagen y no estamos recortando, mostramos input normal
                            <div className="relative flex space-x-4">
                              {/* Sección Izquierda: recuadro para subir imagen */}
                              <div className="relative flex flex-col items-center justify-center w-64 h-64 border-2 border-border border-dashed rounded-md ">
                                <p className="text-sm text-center text-muted-foreground">{t('products.create.dropImage')}</p>
                                <p className="text-muted-foreground">{t('products.create.or')}</p>

                                {/* Input "invisible" sobre la zona de drag & drop para que sea clickeable */}
                                <Input
                                  type="file"
                                  accept="image/*"
                                  onChange={e => {
                                    const file = e.target.files?.[0]
                                    if (file) {
                                      handleFileUpload(file)
                                      setImageError(false) // Reset error state when uploading new image
                                    }
                                  }}
                                  className="absolute top-0 left-0 w-full h-full opacity-0 cursor-pointer "
                                  disabled={uploading || esVariante}
                                />

                                {/* Texto que se ve (debajo del input invisible) */}
                                <p className="font-normal text-sm text-green-600">{t('products.create.browseFile')}</p>
                              </div>

                              {/* Sección Derecha: descripción y botones */}
                              <div className="flex-1 space-y-2 ">
                                <p className="text-base">{t('products.create.photoHelp')}</p>
                                <p className="text-sm text-green-600">
                                  <a href="https://www.ubereats.com" target="_blank" rel="noreferrer">
                                    {t('products.create.photoGuidelines')}
                                  </a>
                                </p>
                                <p className="text-sm text-muted-foreground">{t('products.create.photoRequirements')}</p>

                                <div className="absolute bottom-0 flex mt-2 space-x-2">
                                  <Button
                                    type="button"
                                    disabled={uploading || esVariante}
                                    onClick={() => {
                                      // Puedes forzar a que se abra el input file manualmente
                                      const fileInput = document.createElement('input')
                                      fileInput.type = 'file'
                                      fileInput.accept = 'image/*'
                                      fileInput.onchange = (e: any) => {
                                        const file = e.target.files?.[0]
                                        if (file) {
                                          handleFileUpload(file)
                                          setImageError(false) // Reset error state when uploading new image
                                        }
                                      }
                                      fileInput.click()
                                    }}
                                  >
                                    {t('products.create.addPhoto')}
                                  </Button>
                                </div>
                              </div>
                            </div>
                          )}
                        </div>
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="categoryId"
                  rules={getCategoryValidationRules(t)}
                  render={({ field }) => (
                    <FormItem className="max-w-96">
                      <FormLabel>{t('products.create.category')}</FormLabel>
                      <FormControl>
                        <Select
                          onValueChange={value => {
                            field.onChange(value)
                            form.clearErrors('categoryId')
                          }}
                          value={field.value || ''}
                          disabled={esVariante}
                        >
                          <SelectTrigger>
                            <SelectValue placeholder={t('products.create.categoryPlaceholder')} />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectGroup>
                              <SelectLabel>{t('products.create.selectCategory')}</SelectLabel>
                              {(categories || []).map(category => (
                                <SelectItem key={category.id} value={category.id}>
                                  {category.name}
                                </SelectItem>
                              ))}
                            </SelectGroup>
                          </SelectContent>
                        </Select>
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {/* Venta por peso (charcutería/granel) */}
                <FormField
                  control={form.control}
                  name="soldByWeight"
                  render={({ field }) => (
                    <FormItem className="flex items-center justify-between rounded-lg border p-4">
                      <div className="space-y-0.5">
                        <FormLabel className="text-base">{t('products.detail.soldByWeight')}</FormLabel>
                        <FormDescription>{t('products.detail.soldByWeightDesc')}</FormDescription>
                      </div>
                      <FormControl>
                        <Switch
                          checked={field.value}
                          onCheckedChange={checked => {
                            field.onChange(checked)
                            if (Number(data.cost) > 0)
                              form.setValue('costPerUnit', checked === !!data.soldByWeight ? String(data.cost) : '')
                          }}
                        />
                      </FormControl>
                    </FormItem>
                  )}
                />

                {/* Upsell "¿Algo más?" — permiso del dueño para sugerir este producto */}
                <FormField
                  control={form.control}
                  name="upsellEnabled"
                  render={({ field }) => (
                    <FormItem className="flex items-center justify-between rounded-lg border p-4">
                      <div className="space-y-0.5">
                        <FormLabel className="text-base">Sugerir en promociones</FormLabel>
                        <FormDescription>
                          Permite que este producto aparezca como sugerencia al cobrar, en la pantalla del cliente. Apagado, no lo sugiere
                          nada ni nadie.
                        </FormDescription>
                      </div>
                      <FormControl>
                        <Switch checked={field.value} onCheckedChange={field.onChange} />
                      </FormControl>
                    </FormItem>
                  )}
                />

                {/* Credit Redemption Toggle */}
                <FormField
                  control={form.control}
                  name="allowCreditRedemption"
                  render={({ field }) => (
                    <FormItem className="flex items-center justify-between rounded-lg border p-4">
                      <div className="space-y-0.5">
                        <FormLabel className="text-base">{t('products.detail.allowCreditRedemption')}</FormLabel>
                        <FormDescription>{t('products.detail.allowCreditRedemptionDesc')}</FormDescription>
                        <PaquetesQueDejanDeVenderse venueId={venueId} productId={productId} acepta={field.value} />
                      </div>
                      <FormControl>
                        <Switch checked={field.value} onCheckedChange={field.onChange} />
                      </FormControl>
                    </FormItem>
                  )}
                />

                {/* Require Credit for Booking Toggle */}
                <FormField
                  control={form.control}
                  name="requireCreditForBooking"
                  render={({ field }) => (
                    <FormItem className="flex items-center justify-between rounded-lg border p-4">
                      <div className="space-y-0.5">
                        <FormLabel className="text-base">{t('products.detail.requireCreditForBooking')}</FormLabel>
                        <FormDescription>{t('products.detail.requireCreditForBookingDesc')}</FormDescription>
                      </div>
                      <FormControl>
                        <Switch checked={field.value} onCheckedChange={field.onChange} />
                      </FormControl>
                    </FormItem>
                  )}
                />

                <VenderEnCanales estado={venderEn} />
              </div>
            )}

            {/* Inventory Section */}
            {currentTab === 'inventory' && (
              <div className="space-y-6">
                {/* ✅ TOAST POS PATTERN: Progressive disclosure - radio group with conditional fields */}
                <div className="space-y-4">
                  <div className="space-y-2">
                    <Label>{t('products.detail.inventory.trackingMethod')}</Label>
                    <RadioGroup
                      value={trackInventory ? inventoryMethod || 'QUANTITY' : 'none'}
                      onValueChange={value => {
                        if (value === 'none') {
                          setTrackInventory(false)
                          setInventoryMethod(null)
                        } else {
                          setTrackInventory(true)
                          setInventoryMethod(value as 'QUANTITY' | 'RECIPE')
                        }
                      }}
                    >
                      {/* No Tracking Option */}
                      <div className="flex items-center space-x-2 p-4 rounded-lg border border-border bg-card hover:bg-accent/50 transition-colors cursor-pointer">
                        <RadioGroupItem value="none" id="no-tracking" />
                        <Label htmlFor="no-tracking" className="flex-1 cursor-pointer">
                          <div className="flex items-center gap-3">
                            <div className="flex items-center justify-center w-10 h-10 rounded-lg bg-muted">
                              <Store className="h-5 w-5 text-muted-foreground" />
                            </div>
                            <div>
                              <p className="font-medium text-foreground">{t('products.detail.inventory.noTracking')}</p>
                              <p className="text-xs text-muted-foreground">{t('products.detail.inventory.noTrackingDesc')}</p>
                            </div>
                          </div>
                        </Label>
                      </div>

                      {/* Quantity Tracking Option */}
                      <div className="flex items-center space-x-2 p-4 rounded-lg border border-border bg-card hover:bg-accent/50 transition-colors cursor-pointer">
                        <RadioGroupItem value="QUANTITY" id="track-quantity" />
                        <Label htmlFor="track-quantity" className="flex-1 cursor-pointer">
                          <div className="flex items-center gap-3">
                            <div className="flex items-center justify-center w-10 h-10 rounded-lg bg-green-100 dark:bg-green-950/50">
                              <Package className="h-5 w-5 text-green-600 dark:text-green-400" />
                            </div>
                            <div>
                              <p className="font-medium text-foreground">{t('products.detail.inventory.trackByQuantity')}</p>
                              <p className="text-xs text-muted-foreground">{t('products.detail.inventory.trackByQuantityDesc')}</p>
                            </div>
                          </div>
                        </Label>
                      </div>

                      {/* Recipe Tracking Option */}
                      <div className="flex items-center space-x-2 p-4 rounded-lg border border-border bg-card hover:bg-accent/50 transition-colors cursor-pointer">
                        <RadioGroupItem value="RECIPE" id="track-recipe" />
                        <Label htmlFor="track-recipe" className="flex-1 cursor-pointer">
                          <div className="flex items-center gap-3">
                            <div className="flex items-center justify-center w-10 h-10 rounded-lg bg-orange-100 dark:bg-orange-950/50">
                              <Beef className="h-5 w-5 text-orange-600 dark:text-orange-400" />
                            </div>
                            <div>
                              <p className="font-medium text-foreground">{t('products.detail.inventory.trackByRecipe')}</p>
                              <p className="text-xs text-muted-foreground">{t('products.detail.inventory.trackByRecipeDesc')}</p>
                            </div>
                          </div>
                        </Label>
                      </div>
                    </RadioGroup>
                  </div>

                  {/* ✅ PROGRESSIVE DISCLOSURE: Show quantity fields only when tracking by quantity */}
                  {trackInventory && inventoryMethod === 'QUANTITY' && (
                    <div className="space-y-4 pl-4 border-l-2 border-primary">
                      <FormField
                        control={form.control}
                        name="unit"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>{t('products.detail.inventory.unit')}</FormLabel>
                            <FormControl>
                              <Input placeholder={t('products.detail.inventory.unitPlaceholder')} className="max-w-96" {...field} />
                            </FormControl>
                            <FormDescription>{t('products.detail.inventory.unitHelp')}</FormDescription>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="currentStock"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>{t('products.detail.inventory.currentStock')}</FormLabel>
                            <FormControl>
                              <Input
                                type="number"
                                step="0.01"
                                placeholder={t('products.detail.inventory.currentStockPlaceholder')}
                                className="max-w-96"
                                {...field}
                              />
                            </FormControl>
                            <FormDescription>{t('products.detail.inventory.currentStockHelp')}</FormDescription>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <div className="grid grid-cols-2 gap-4 max-w-96">
                        <FormField
                          control={form.control}
                          name="costPerUnit"
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel>
                                {t(
                                  form.watch('soldByWeight')
                                    ? 'products.detail.inventory.costPerKg'
                                    : 'products.detail.inventory.costPerUnit',
                                )}
                              </FormLabel>
                              <FormControl>
                                <Input
                                  type="number"
                                  step="0.01"
                                  placeholder={t('products.detail.inventory.costPerUnitPlaceholder')}
                                  {...field}
                                />
                              </FormControl>
                              <FormDescription className="text-xs">
                                {t(
                                  form.watch('soldByWeight')
                                    ? 'products.detail.inventory.costPerKgHelp'
                                    : 'products.detail.inventory.costPerUnitHelp',
                                )}
                              </FormDescription>
                              <FormMessage />
                            </FormItem>
                          )}
                        />

                        <FormField
                          control={form.control}
                          name="reorderPoint"
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel>{t('products.detail.inventory.reorderPoint')}</FormLabel>
                              <FormControl>
                                <Input
                                  type="number"
                                  step="1"
                                  placeholder={t('products.detail.inventory.reorderPointPlaceholder')}
                                  {...field}
                                />
                              </FormControl>
                              <FormDescription className="text-xs">{t('products.detail.inventory.reorderPointHelp')}</FormDescription>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                      </div>
                    </div>
                  )}

                  {/* ✅ PROGRESSIVE DISCLOSURE: Show recipe ingredients when tracking by recipe */}
                  {trackInventory && inventoryMethod === 'RECIPE' && (
                    <div className="pl-4 border-l-2 border-primary space-y-4">
                      {falloDeCarga(recipeQuery) && !recipeData ? (
                        <AvisoDeCarga query={recipeQuery} hayDatos={false} />
                      ) : recipeData && recipeData.lines && recipeData.lines.length > 0 ? (
                        <>
                          <div className="space-y-2">
                            <Label>{t('products.detail.inventory.ingredients')}</Label>
                            <div className="rounded-lg border border-border overflow-hidden">
                              <table className="w-full">
                                <thead className="bg-muted">
                                  <tr>
                                    <th className="text-left p-3 font-medium text-sm">{t('products.detail.inventory.ingredientName')}</th>
                                    <th className="text-right p-3 font-medium text-sm">{t('products.detail.inventory.quantity')}</th>
                                    <th className="text-right p-3 font-medium text-sm">{t('products.detail.inventory.unit')}</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-border">
                                  {recipeData.lines.map((line: any, index: number) => (
                                    <tr key={index} className="hover:bg-muted/50">
                                      <td className="p-3 text-sm">{line.rawMaterial?.name || 'Unknown'}</td>
                                      <td className="p-3 text-sm text-right">{Number(line.quantity).toFixed(2)}</td>
                                      <td className="p-3 text-sm text-right">{line.unit}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </div>
                          <Button
                            type="button"
                            variant="outline"
                            className="border-primary text-primary hover:bg-primary/10"
                            onClick={() => setWizardOpen(true)}
                          >
                            <Package className="mr-2 h-4 w-4" />
                            {t('products.detail.inventory.editRecipe')}
                          </Button>
                        </>
                      ) : (
                        <div className="p-4 rounded-lg bg-orange-50 dark:bg-orange-950/50 border border-orange-200 dark:border-orange-800">
                          <p className="text-sm text-orange-800 dark:text-orange-200">{t('products.detail.inventory.noIngredients')}</p>
                          <Button
                            type="button"
                            variant="outline"
                            className="mt-3 border-primary text-primary hover:bg-primary/10"
                            onClick={() => setWizardOpen(true)}
                          >
                            <Package className="mr-2 h-4 w-4" />
                            {t('products.detail.inventory.addIngredient')}
                          </Button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Modifiers Section */}
            {currentTab === 'modifiers' && (
              <div className="space-y-6">
                <FormField
                  control={form.control}
                  name="modifierGroups"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('products.create.modifierGroups')}</FormLabel>
                      <FormControl>
                        <MultipleSelector
                          {...field}
                          options={modifierGroups?.map(mg => ({ label: mg.name, value: mg.id, disabled: false })) || []}
                          hidePlaceholderWhenSelected
                          placeholder={t('products.create.selectGroups')}
                          disabled={esVariante}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
            )}
          </div>
        </form>
      </Form>

      {/* Primer encendido del IVA por producto (decisión del founder, 12-oct): sin «Continuar» no se guarda */}
      <ConfirmarEncendidoIva
        open={porConfirmarIva !== null}
        onContinuar={() => {
          saveProduct.mutate(porConfirmarIva)
          setPorConfirmarIva(null)
        }}
        onCancelar={() => setPorConfirmarIva(null)}
      />

      {/* Product Wizard Dialog */}
      <ProductWizardDialog
        open={wizardOpen}
        onOpenChange={setWizardOpen}
        mode="edit"
        productId={productId}
        onSuccess={() => {
          queryClient.invalidateQueries({ queryKey: ['product', venueId, productId] }) // el aviso de «guardado» lo da el asistente
        }}
      />
    </div>
  )
}
