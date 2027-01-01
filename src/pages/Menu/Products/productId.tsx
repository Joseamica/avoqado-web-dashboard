import {
  getProduct,
  updateProduct,
  getMenuCategories,
  getModifierGroups,
  deleteProduct as deleteProductService,
  IVA_QUERY_KEY,
  type BloqueoIva,
} from '@/services/menu.service'
import { Actualizando, AvisoDeCarga } from '@/components/AvisoDeCarga'
import { useVerCostos } from '@/hooks/use-ver-costos'
import { PermissionGate } from '@/components/PermissionGate'
import { existencia } from '@/lib/existencia'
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
import { useAccess } from '@/hooks/use-access'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useToast } from '@/hooks/use-toast'
import { useBreadcrumb } from '@/context/BreadcrumbContext'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, ImageIcon, Package, Store, Beef } from 'lucide-react'
import Cropper from 'react-easy-crop' // <-- Import del Cropper
import { useEffect, useState } from 'react'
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
import { useConVieja } from '@/lib/lecturaVieja'
import { leerConPlazoTotal } from '@/lib/reintentoSinPermiso'
import type { Product } from '@/types'
import { isCanonicalProductType, isLegacyProductType, PRODUCT_TYPES_EN_LA_FICHA, productTypeLabel } from '@/lib/product-types'
import { AvisoAparatosIva } from '@/pages/Menu/Products/components/AvisoAparatosIva'
import {
  bloqueosDelError,
  esperaDelIva,
  ConfirmarEncendidoIva,
  SelectorIva,
  useEstadoIva,
} from '@/pages/Menu/Products/components/SelectorIva'
import { VariantNotice } from '@/features/product-variants/components/VariantNotice'
import { sinCamposDelPadre } from '@/features/product-variants/families'
import { cambiosDeLaFicha, costoDe, FICHA_VACIA, fichaDe, mezclarLectura, porCantidad, type FichaDelProducto } from './fichaDelProducto'
import { AjustarExistencias } from './components/AjustarExistencias'
import { MarcaDelProductoField } from './components/MarcaDelProductoField'
import { ListaDeTextosField } from './components/ListaDeTextosField'
import { marcasKey } from './marcaDelProducto'
import { deriveBusinessCategory } from '@/config/sector-terminology'
import { codigoDelError } from '@/features/product-variants/errors'
import { esRespuestaDudosa } from '@/lib/respuestaDudosa'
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

/** Una ficha por negocio y producto: al pasar de uno a otro, nada de lo pendiente llega al segundo (hz:2cf27d4c:D3). */
export default function ProductId() {
  const { productId } = useParams()
  const { venueId } = useCurrentVenue()
  return <Ficha key={`${venueId}/${productId}`} />
}

/** Lo que viaja con UN guardado. Se arma al tocar «Guardar»: lo que otro cambie mientras se confirma el IVA no cuenta como de esta persona. */
type Envio = ReturnType<typeof cambiosDeLaFicha> & {
  foto: string | null
  venderEn?: ReturnType<ReturnType<typeof useVenderEnCanales>['envio']>
}

function Ficha() {
  const { t, i18n } = useTranslation('menu')
  const { t: tCommon } = useTranslation('common')
  const veCostos = useVerCostos()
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
  // El producto como estaba al abrir «Ajustar Stock»: si otra lectura moviera la cuenta, un reconteo sumaría dos veces.
  const [ajustando, setAjustando] = useState<Product | null>(null)

  // Lo último que el SERVIDOR enseñó o confirmó. Contra esto se decide qué cambió esta persona (hz:2cf27d4c:D3).
  const [base, setBase] = useState(FICHA_VACIA)
  const [sinConfirmar, setSinConfirmar] = useState<string[]>([]) // lo de un guardado que no se supo si entró, hasta la siguiente lectura
  const form = useForm<FichaDelProducto>({ defaultValues: FICHA_VACIA })

  // IVA por producto (6b): los bloqueos del 409 y el guardado en espera del aviso de primer encendido
  const [bloqueosIva, setBloqueosIva] = useState<BloqueoIva[] | undefined>()
  const [porConfirmarIva, setPorConfirmarIva] = useState<Envio | null>(null)

  const invalidarCatalogo = useInvalidarCatalogo()

  // Traemos la información del producto
  const productQuery = useConVieja(
    useQuery({
      queryKey: ['product', venueId, productId],
      queryFn: leerConPlazoTotal(c => getProduct(venueId!, productId!, c)),
      retry: false, // los reintentos y el tope de 30 s son de `leerConPlazoTotal`
      enabled: !!venueId && !!productId,
    }),
    ['product', venueId, productId],
  )
  const { data, isLoading, dataUpdatedAt } = productQuery
  // Una variante (talla/color): nombre, descripción, categoría, tipo, foto, IVA y extras son del padre — se ven, no se editan ni se mandan.
  const esVariante = !!data?.productGroupId
  // Sin permiso la página sirve para ver, como la ventana (hz:e8fc64b1:D6). Sin saber su puesto no se apaga: decide el SERVIDOR.
  const { can, role } = useAccess()
  const soloVer = !!role && !can('menu:update')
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
  // Un grupo ya borrado no se enseña ni cuenta como cambio.
  const sinGruposBorrados = (f: FichaDelProducto): FichaDelProducto =>
    modifierGroups ? { ...f, modifierGroups: f.modifierGroups.filter(o => modifierGroups.some(mg => mg.id === o.value)) } : f

  const estadoIva = useEstadoIva(venueId)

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

  const saveProduct = useMutation({
    mutationFn: async ({ cuerpo, foto }: Envio) => {
      // Foto: sólo la recién subida; reenviar la de antes desharía la que otro le puso.
      const todo = { ...cuerpo, ...(foto ? { imageUrl: foto } : {}) }
      const payload = esVariante ? sinCamposDelPadre(todo) : todo
      // Nada que mandar: p. ej. lo único escrito fue un alérgeno que ya estaba.
      return Object.keys(payload).length ? updateProduct(venueId!, productId!, payload) : undefined
    },
    onSuccess: async (_data, { guardado, foto, venderEn: canales }) => {
      setBase(b => ({ ...b, ...guardado }))
      setSinConfirmar([])
      toast({
        title: t('products.detail.toasts.saved'),
        description: t('products.detail.toasts.savedDesc'),
      })
      // Ya guardada, la foto deja de estar pendiente.
      if (foto) {
        confirmarFoto(foto)
        quitarPendiente(foto)
      }
      queryClient.invalidateQueries({ queryKey: ['product', venueId, productId] }) // Refetch product data
      // hz:3a184f5b:D5: «No se vende» al día. reset descarta también una lectura que arrancó antes de guardar, aunque sea la
      // primera y todavía no traiga datos (Codex r6 #3, r7 #1, r8 #1).
      queryClient.resetQueries({ queryKey: ['credit-packs', venueId] })
      queryClient.invalidateQueries({ queryKey: marcasKey(venueId) }) // una marca nueva sale en el selector de los demás productos
      setBloqueosIva(undefined)
      queryClient.invalidateQueries({ queryKey: IVA_QUERY_KEY(venueId!) })
      // «Vender en» que viajó con ESTE guardado: se aplica ya guardado el producto (si falla, avisa por canal; no deshace nada).
      // Si quedó, la casilla vuelve a seguir al canal (lo tocado ya está en la lectura nueva); si no, se conserva para reintentar.
      if (canales && (await venderEn.aplicar(productId!, { ...canales, alta: false }))) venderEn.reiniciar()
    },
    onError: (error: any, { guardado }) => {
      if (esRespuestaDudosa(error)) setSinConfirmar(ya => [...ya, ...Object.keys(guardado)])
      if (handleMasterCatalogError(error)) return
      // Codex C4: otra sesión lo volvió variante con la ficha abierta. Al releer pasa a modo variante y lo escrito se queda (`mezclarLectura`).
      if (codigoDelError(error) === 'PRODUCT_FIELD_OWNED_BY_GROUP') void invalidarCatalogo(venueId!)
      // No se supo si entró, u otro cambió la forma de venta: se relee para enseñar cómo quedó.
      if (esRespuestaDudosa(error) || codigoDelError(error) === 'PRODUCT_CHANGED')
        void queryClient.invalidateQueries({ queryKey: ['product', venueId, productId] })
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

  // Un guardado que no ha contestado o no se supo si entró: lo que llevaba sigue contando como de esta persona, aunque lo regrese al de antes.
  const enDuda = [...sinConfirmar, ...(saveProduct.isPending ? Object.keys(saveProduct.variables.guardado) : [])]
  const enPantalla = form.watch()
  const { trackInventory, inventoryMethod } = enPantalla.inventario
  const cambios = cambiosDeLaFicha(sinGruposBorrados(base), sinGruposBorrados(enPantalla), enDuda)
  const porGuardar = Object.keys(cambios.cuerpo).length > 0
  // Un estado que no dice `encendido: true` (apagado, cargando o con error) nunca se salta el aviso del primer encendido.
  const pideAvisoIva =
    'ivaTratamiento' in cambios.cuerpo && cambios.cuerpo.ivaTratamiento !== 'IVA_16' && estadoIva.data?.encendido !== true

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

  useEffect(() => {
    if (productId && data?.name) setCustomSegment(productId, data.name)
  }, [productId, data?.name, setCustomSegment])

  // Con cada lectura del SERVIDOR, lo escrito se queda y lo demás se pone al día. Corre por la hora y no por `data`, que no cambia si la
  // lectura vino igual que la anterior (otra persona pudo deshacer lo recién guardado); y sólo por la hora: lo ya leído no se repite.
  useEffect(() => {
    if (!data) return
    const leida = fichaDe(data)
    const mezcla = mezclarLectura(sinGruposBorrados(base), sinGruposBorrados(form.getValues()), leida, esVariante, enDuda)
    for (const campo of Object.keys(mezcla) as (keyof FichaDelProducto)[]) form.setValue(campo, mezcla[campo])
    setBase(leida)
    setSinConfirmar([]) // con lo recién leído ya no hay duda
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataUpdatedAt])

  // hz:7dc9092c:D19: cada venta guarda el costo del producto por unidad de venta (pieza o kilo). Si cambió la forma de venta, el costo
  // guardado ya no vale: el interruptor lo vacía y no se guarda hasta escribir el nuevo.
  const costoPorConfirmar = costoDe(base.costPerUnit) !== null && enPantalla.soldByWeight !== base.soldByWeight

  function onSubmit(ficha: FichaDelProducto) {
    if (!modificadoresListos) return
    if (costoPorConfirmar && porCantidad(ficha) && costoDe(ficha.costPerUnit) === null) {
      navigate(`${location.pathname}#inventory`, { replace: true })
      form.setError('costPerUnit', { type: 'required', message: t('products.detail.inventory.costChanged') })
      return
    }
    const envio: Envio = {
      ...cambiosDeLaFicha(sinGruposBorrados(base), sinGruposBorrados(ficha), enDuda),
      foto: fotoPorGuardar,
      ...(venderEn.cambio ? { venderEn: venderEn.envio() } : {}),
    }
    if (pideAvisoIva) {
      setPorConfirmarIva(envio) // el guardado espera el «Continuar» del aviso del primer encendido
      return
    }
    saveProduct.mutate(envio)
  }

  // Sólo cambió «Vender en»: el producto no se toca (ni se valida), sólo sus canales.
  const soloCanales = venderEn.cambio && !porGuardar && !fotoPorGuardar
  async function guardarSoloCanales() {
    setGuardandoCanales(true)
    const quedo = await venderEn.aplicar(productId!, { ...venderEn.envio(), alta: false, soloCanales: true })
    setGuardandoCanales(false)
    if (!quedo) return // lo marcado se queda para reintentar; el aviso ya salió
    venderEn.reiniciar() // la casilla vuelve a seguir al canal: un cambio posterior desde Delivery se ve tal cual
    toast({ title: t('products.detail.toasts.saved'), description: t('products.detail.toasts.savedDesc') })
  }

  // Hasta que lo leído esté en el formulario no hay ficha que enseñar: salía vacía un instante y, si los modificadores llegaban justo ahí,
  // «Guardar» se prendía solo (hz:8095744c:D13).
  if (!venueId || !productId || isLoading || categoriesQuery.isLoading || (data && base === FICHA_VACIA)) {
    return <div>{t('forms.messages.loading')}</div>
  }

  if (!data) {
    // Un 404 es un producto que no existe; lo demás es una lectura que no llegó.
    const noExiste = (productQuery.error as { response?: { status?: number } } | null)?.response?.status === 404
    if (noExiste || !falloDeCarga(productQuery)) return <div>{t('products.detail.notFound')}</div>
    return <AvisoDeCarga query={productQuery} hayDatos={false} />
  }

  // Sin categorías, el selector saldría vacío y parecería que el producto no tiene.
  if (categories === undefined) {
    return <AvisoDeCarga query={categoriesQuery} hayDatos={false} />
  }

  // La guardada siempre está entre las opciones, aunque otra persona la acabe de crear: Radix vacía el selector si su valor no es opción.
  const guardada = data.category
  const categoriasALaVista = !guardada || categories.some(c => c.id === guardada.id) ? categories : [...categories, guardada]

  const displayedImageUrl = fotoPorGuardar || (fotoEnServidor?.sobre === dataUpdatedAt ? fotoEnServidor.url : data.imageUrl)

  // Get current tab from URL or default to "details"
  const currentTab = location.hash.replace('#', '') || 'details'

  const avisoDeRelectura = (
    <>
      <Actualizando query={productQuery} />
      <AvisoDeCarga query={productQuery} hayDatos deUnRegistro />
    </>
  )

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
          {(!role || can('menu:delete')) && (
            <AlertDialogWrapper
              triggerTitle={t('products.detail.delete')}
              title={t('products.detail.deleteTitle')}
              message={t('products.detail.deleteMessage')}
              rightButtonLabel={t('products.detail.deleteConfirm')}
              rightButtonVariant="default"
              onRightButtonClick={() => deleteProduct.mutate()}
            />
          )}
          {!soloVer && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setWizardOpen(true)}
              className="border-primary text-primary hover:bg-primary/10"
            >
              <Package className="mr-2 h-4 w-4" />
              {t('products.detail.configureInventory')}
            </Button>
          )}
          {(!soloVer || venderEn.visible) && (
            <LoadingButton
              loading={saveProduct.isPending || guardandoCanales}
              onClick={soloCanales ? guardarSoloCanales : form.handleSubmit(onSubmit)}
              variant="default"
              size="sm"
              disabled={
                !(porGuardar || listaAMedias || venderEn.cambio || fotoPorGuardar) ||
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
          )}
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
            {soloVer && (
              <p role="note" className="mb-6 rounded-xl border border-input bg-muted p-4 text-sm">
                {t('products.soloVer')}
              </p>
            )}
            {/* Details Section */}
            {currentTab === 'details' && (
              <fieldset disabled={soloVer} className="min-w-0 space-y-6 [&:disabled_button]:pointer-events-none">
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
                        onChange={marca => form.setValue('brand', marca ?? '')}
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
                            onChange={valores => form.setValue(lista, valores)}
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
                  actual={enPantalla.ivaTratamiento}
                  ajusteDeliveryAlgunaVez={data?.ajusteDeliveryAlgunaVez}
                  value={undefined}
                  onChange={v => {
                    form.setValue('ivaTratamiento', v)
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
                              {categoriasALaVista.map(category => (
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
                            form.setValue('costPerUnit', checked === base.soldByWeight ? base.costPerUnit : '')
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
              </fieldset>
            )}
            {/* Fuera: quien maneja el reparto lo cambia sin poder tocar el producto. */}
            {currentTab === 'details' && <VenderEnCanales estado={venderEn} className="mt-6" />}

            {/* Inventory Section */}
            {currentTab === 'inventory' && (
              <fieldset disabled={soloVer} className="min-w-0 space-y-6 [&:disabled_button]:pointer-events-none">
                {/* ✅ TOAST POS PATTERN: Progressive disclosure - radio group with conditional fields */}
                <div className="space-y-4">
                  <div className="space-y-2">
                    <Label>{t('products.detail.inventory.trackingMethod')}</Label>
                    <RadioGroup
                      value={trackInventory ? inventoryMethod || 'QUANTITY' : 'none'}
                      onValueChange={value => {
                        const inventoryMethod = value === 'none' ? null : (value as 'QUANTITY' | 'RECIPE')
                        form.setValue('inventario', { trackInventory: inventoryMethod !== null, inventoryMethod })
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
                              <Input
                                placeholder={t('products.detail.inventory.unitPlaceholder')}
                                className="max-w-96"
                                {...field}
                                {...(enPantalla.soldByWeight ? { value: 'KILOGRAM', disabled: true } : {})} // por peso siempre es kilo
                              />
                            </FormControl>
                            <FormDescription>{t('products.detail.inventory.unitHelp')}</FormDescription>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      {veCostos && (
                        <FormField
                          control={form.control}
                          name="costPerUnit"
                          render={({ field }) => (
                            <FormItem className="max-w-96">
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
                      )}

                      {/* Datos, no cajas: «Guardar» no los manda (hz:e8fc64b1:D2). Las existencias cambian con su movimiento, como en la lista. */}
                      {porCantidad(fichaDe(data)) ? (
                        <>
                          <div className="space-y-1">
                            <p className="text-sm font-medium">{t('products.detail.inventory.currentStock')}</p>
                            <p className="text-lg font-semibold">{existencia(Number(data.inventory?.currentStock ?? 0))}</p>
                            {/* Tras un ajuste, este número espera a releerse: con el de antes no se empieza otro, y si no llega se dice. */}
                            {avisoDeRelectura}
                            <PermissionGate permission="menu:update">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={productQuery.vieja}
                                onClick={() => setAjustando(data)}
                              >
                                {t('products.actions.adjustStock')}
                              </Button>
                            </PermissionGate>
                          </div>
                          <div className="space-y-1">
                            <p className="text-sm font-medium">{t('products.detail.inventory.reorderPoint')}</p>
                            <p className="text-lg font-semibold">{existencia(Number(data.inventory?.minimumStock ?? 0))}</p>
                            <p className="text-xs text-muted-foreground">{t('products.detail.inventory.reorderPointHelp')}</p>
                          </div>
                        </>
                      ) : porCantidad(base) ? (
                        avisoDeRelectura // ya se guardó: falta releerlo
                      ) : (
                        <p className="text-sm text-muted-foreground">{t('products.detail.inventory.saveFirst')}</p>
                      )}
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
              </fieldset>
            )}

            {/* Modifiers Section */}
            {currentTab === 'modifiers' && (
              <fieldset disabled={soloVer} className="min-w-0 space-y-6 [&:disabled_button]:pointer-events-none">
                <FormField
                  control={form.control}
                  name="modifierGroups"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('products.create.modifierGroups')}</FormLabel>
                      <FormControl>
                        <MultipleSelector
                          {...field}
                          value={sinGruposBorrados(enPantalla).modifierGroups}
                          options={modifierGroups?.map(mg => ({ label: mg.name, value: mg.id, disabled: false })) || []}
                          hidePlaceholderWhenSelected
                          placeholder={t('products.create.selectGroups')}
                          disabled={esVariante || soloVer}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </fieldset>
            )}
          </div>
        </form>
      </Form>

      {/* Primer encendido del IVA por producto (decisión del founder, 12-oct): sin «Continuar» no se guarda */}
      <ConfirmarEncendidoIva
        open={porConfirmarIva !== null}
        onContinuar={() => {
          if (porConfirmarIva) saveProduct.mutate(porConfirmarIva)
          setPorConfirmarIva(null)
        }}
        onCancelar={() => setPorConfirmarIva(null)}
      />

      <AjustarExistencias open={!!ajustando} onOpenChange={() => setAjustando(null)} product={ajustando} />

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
