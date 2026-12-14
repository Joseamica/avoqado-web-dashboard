import { useState, useMemo, useCallback, useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useForm, useFieldArray, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import * as z from 'zod'
import { useAccess } from '@/hooks/use-access'
import { reintentarSalvoSinPermiso } from '@/lib/reintentoSinPermiso'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useAuth } from '@/context/AuthContext'
import { useUnitTranslation } from '@/hooks/use-unit-translation'
import { supplierService, type CreateSupplierDto } from '@/services/supplier.service'
import { mensajeDelServidor4xx } from '@/utils/apiError'
import { esRespuestaDudosa } from '@/lib/respuestaDudosa'
import {
  formatPrice,
  purchaseOrderService,
  Unit,
  CreatePurchaseOrderDto,
  PurchaseOrderStatus,
  type PurchaseOrder,
} from '@/services/purchaseOrder.service'
import { rawMaterialsApi } from '@/services/inventory.service'
import { getProducts } from '@/services/menu.service'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { FullScreenModal } from '@/components/ui/full-screen-modal'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { CampoNumero } from './CampoNumero'
import { usePurchaseOrderSave } from './PurchaseOrderSave'
import {
  aEscala,
  centavosDelRenglon,
  ivaDeCompraDelProducto,
  subtotalDeRenglones,
  tarifasEditables,
  tasaDelImpuesto,
  totalesDeLaOrden,
  totalesPorRenglon,
  type IvaCompra,
} from '../impuestoDeLaOrden'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Form, FormControl, FormField, FormItem, FormMessage } from '@/components/ui/form'
import { Separator } from '@/components/ui/separator'
import { Plus, Trash2, Search, Check, Loader2 } from 'lucide-react'
import { useToast } from '@/hooks/use-toast'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { ScrollArea } from '@/components/ui/scroll-area'
import { cn, includesNormalized } from '@/lib/utils'
import { zonaValida } from '@/utils/datetime'
import { familiasDe, variantesParaAgregar } from '@/features/product-variants/families'
import { PurchaseUnitSelect } from './PurchaseUnitSelect'
import { AvisoYaPedido, useYaPedido } from './YaPedido'
import { diaDeLaOrden, hoyEn, inicioDelDiaEn } from '../fechasDeLaOrden'

/**
 * Un artículo que se puede comprar: insumo de cocina o mercancía de reventa.
 * `kind` es lo que decide a cuál de los dos campos del renglón se manda el id.
 * `FAMILY` es «toda la familia» de un producto con variantes (`id` = la familia): se resuelve al elegirla en un
 * renglón por variante, así que ningún renglón la guarda.
 */
type ArticuloComprable = { id: string; name: string; unit: string; kind: 'RAW_MATERIAL' | 'PRODUCT' | 'FAMILY' }

/**
 * D8 (hz:b269897f:D8): el IVA de compra de un renglón, o por qué todavía no lo tiene. `pendiente` = el catálogo no ha llegado
 * desde que se abrió el asistente; `inactivo` = ya llegó y el artículo no viene; `error` = no se pudo leer.
 */
type EstadoDelIva = IvaCompra | 'pendiente' | 'inactivo' | 'error'
const ivaConocido = (estado?: EstadoDelIva): estado is IvaCompra => estado === 'IVA_16' || estado === 'IVA_0' || estado === 'EXENTO'

// Validation schema
//
// Un renglón apunta a UN insumo de cocina O a UN producto de reventa (mercancía de
// tienda), nunca a los dos. Antes `rawMaterialId` era obligatorio aquí, así que por
// el dashboard era IMPOSIBLE comprar mercancía para revender aunque el backend ya lo
// soportara: el formulario ni siquiera dejaba armar la orden.
const orderItemSchema = z
  .object({
    lineId: z.string().optional(),
    rawMaterialId: z.string().optional(),
    productId: z.string().optional(),
    quantityOrdered: z.number().positive('Cantidad debe ser mayor a 0'),
    unit: z.nativeEnum(Unit),
    unitPrice: z.number().positive('Precio debe ser mayor a 0'),
    // Unidad de compra ("caja"). Si viene, cantidad y precio están EN ESA unidad
    // y el backend convierte a la unidad base al recibir. Sólo aplica a insumos.
    presentationName: z.string().optional(),
    // D8: el IVA de compra del renglón, fijado al entrar el artículo (nunca se relee al enviar).
    ivaCompra: z.enum(['IVA_16', 'IVA_0', 'EXENTO']).optional(),
  })
  .superRefine((item, ctx) => {
    const insumo = !!item.rawMaterialId
    const producto = !!item.productId
    if (insumo && producto) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Un renglón no puede ser insumo y producto a la vez', path: ['rawMaterialId'] })
    }
    if (!insumo && !producto) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Selecciona un producto o insumo', path: ['rawMaterialId'] })
    }
    if (producto && item.presentationName) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Las presentaciones de compra todavía no aplican a mercancía de reventa',
        path: ['presentationName'],
      })
    }
  })

const purchaseOrderSchema = z.object({
  supplierId: z.string().min(1, 'Selecciona un proveedor'),
  orderDate: z.string().min(1, 'Fecha de orden requerida'),
  expectedDeliveryDate: z.string().optional(),
  shippingAddress: z
    .object({
      type: z.enum(['venue', 'custom']),
      address: z.string().optional(),
      city: z.string().optional(),
      state: z.string().optional(),
      zipCode: z.string().optional(),
    })
    .optional(),
  tax: z
    .object({
      enabled: z.boolean(),
      type: z.enum(['percentage', 'fixed']).optional(),
      rate: z.number().min(0).max(1).optional(),
      amount: z.number().min(0).optional(),
    })
    .optional(),
  notes: z.string().optional(),
  items: z.array(orderItemSchema).min(1, 'Agrega al menos un producto'),
})

type PurchaseOrderFormValues = z.infer<typeof purchaseOrderSchema>

interface PurchaseOrderWizardProps {
  operationId?: string
  open: boolean
  onClose: () => void
  purchaseOrder?: any // For edit mode - will be populated with existing PO data
  duplicateFrom?: any // For duplicate mode - will be populated with PO data to duplicate
  mode?: 'create' | 'edit'
  /** Al crear una orden nueva (no al editar): quien abrió el asistente decide a dónde llevar al usuario (p. ej. a la orden nueva). */
  onCreated?: (id: string) => void
}

export function PurchaseOrderWizard(props: PurchaseOrderWizardProps) {
  const { venue } = useCurrentVenue()
  const { user } = useAuth()
  if (!props.open) return null
  const sourceId = props.mode === 'edit' ? props.purchaseOrder?.id : props.duplicateFrom?.id
  return <PurchaseOrderForm key={`${venue?.id}:${user?.id}:${props.mode}:${sourceId}`} {...props} userId={user?.id} />
}

function PurchaseOrderForm({
  open,
  onClose,
  purchaseOrder,
  duplicateFrom,
  mode = 'create',
  operationId,
  onCreated,
  userId,
}: PurchaseOrderWizardProps & { userId?: string }) {
  const { t } = useTranslation(['purchaseOrders', 'common'])
  const { t: tv } = useTranslation('variants')
  const { getShortLabel } = useUnitTranslation()
  const { venue, fullBasePath } = useCurrentVenue()
  const zona = zonaValida(venue?.timezone)
  const isEditMode = mode === 'edit' && !!purchaseOrder
  const isDuplicateMode = mode === 'create' && !!duplicateFrom
  // D8: una orden nueva (o duplicada) va con IVA por renglón; editar sólo si la orden ya lo era. La de cabecera se edita como siempre.
  const porRenglon = !isEditMode || purchaseOrder?.ivaPorRenglon === true
  const { can } = useAccess()
  const canCreate = can('inventory:create')
  const canUpdate = can('inventory:update')
  const canSubmit = canUpdate && (isEditMode || (!!userId && canCreate))
  const queryClient = useQueryClient()
  const { toast } = useToast()

  // Debug logs (can be removed after testing)
  // console.log('🎨 PurchaseOrderWizard opened:', { open, mode, isEditMode, isDuplicateMode, duplicateFrom, purchaseOrder })

  // Supplier combobox state
  const [supplierComboboxOpen, setSupplierComboboxOpen] = useState(false)
  const [supplierSearchValue, setSupplierSearchValue] = useState('')

  const [isCreatingNewSupplier, setIsCreatingNewSupplier] = useState(false)
  const [newSupplierData, setNewSupplierData] = useState<Partial<CreateSupplierDto>>({})
  const [supplierError, setSupplierError] = useState<string>()
  const [createdSupplier, setCreatedSupplier] = useState<{ id: string; name: string }>()
  const supplierName = newSupplierData.name?.trim()

  // Shipping address state
  const [shippingDialogOpen, setShippingDialogOpen] = useState(false)
  const [shippingType, setShippingType] = useState<'venue' | 'custom'>('venue')

  // Form setup - determine source data (edit, duplicate, or empty)
  const sourceData = isEditMode ? purchaseOrder : isDuplicateMode ? duplicateFrom : null
  // console.log('📝 Form sourceData:', { isEditMode, isDuplicateMode, sourceData })

  const form = useForm<PurchaseOrderFormValues>({
    resolver: zodResolver(purchaseOrderSchema),
    defaultValues: sourceData
      ? {
          supplierId: sourceData.supplierId || '',
          orderDate: (isEditMode && diaDeLaOrden(sourceData.orderDate, zona)) || hoyEn(zona),
          expectedDeliveryDate: diaDeLaOrden(sourceData.expectedDeliveryDate, zona) ?? '',
          shippingAddress: {
            type: sourceData.shippingAddressType === 'CUSTOM' ? 'custom' : 'venue',
            address: sourceData.shippingAddress || '',
            city: sourceData.shippingCity || '',
            state: sourceData.shippingState || '',
            zipCode: sourceData.shippingZipCode || '',
          },
          tax: {
            enabled: (Number(sourceData.taxRate) || 0) > 0,
            type: 'percentage',
            rate: Number(sourceData.taxRate) || 0,
            amount: 0,
          },
          notes: sourceData.notes || '',
          items:
            sourceData.items?.map((item: any) => ({
              lineId: isEditMode ? item.id : undefined,
              rawMaterialId: item.rawMaterial?.id || item.rawMaterialId || undefined,
              productId: item.product?.id || item.productId || undefined,
              quantityOrdered: Number(item.quantityOrdered),
              unit: item.unit || item.rawMaterial?.unit || item.product?.unit,
              unitPrice: Number(item.unitPrice),
              // sin esto, editar o duplicar una orden comprada en cajas la devolvería
              // a unidad base y el costo del lote saldría inflado por el factor
              presentationName: item.presentationName ?? undefined,
              // D8: al editar una orden por renglón o al duplicar cualquiera, el IVA VIGENTE del artículo, del detalle que se acaba de
              // releer (también si el artículo ya está inactivo). Sin él (servidor viejo), el renglón lo toma del catálogo al abrir.
              ivaCompra:
                (isEditMode && porRenglon) || isDuplicateMode
                  ? (item.rawMaterial?.ivaCompra ?? item.product?.ivaCompraTraducido ?? undefined)
                  : undefined,
            })) || [],
        }
      : {
          supplierId: '',
          orderDate: hoyEn(zona),
          expectedDeliveryDate: '',
          shippingAddress: {
            type: 'venue',
            address: '',
            city: '',
            state: '',
            zipCode: '',
          },
          tax: {
            enabled: false,
            type: 'percentage',
            rate: 0,
            amount: 0,
          },
          notes: '',
          items: [
            {
              rawMaterialId: '',
              productId: undefined,
              quantityOrdered: 0,
              unit: Unit.KILOGRAM,
              unitPrice: 0,
            },
          ],
        },
  })

  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: 'items',
  })

  const [orderAtOpen] = useState<PurchaseOrder | undefined>(() => (isEditMode ? purchaseOrder : undefined))
  const versionAlAbrir = orderAtOpen?.updatedAt

  // Queries
  const { data: suppliers } = useQuery({
    queryKey: ['suppliers', venue?.id, { active: true }],
    queryFn: () => supplierService.getSuppliers(venue!.id, { active: true }),
    enabled: !!venue,
  })

  const {
    data: rawMaterials,
    isError: insumosConError,
    isFetching: insumosLeyendo,
    isFetchedAfterMount: insumosLeidosAlAbrir,
    refetch: releerInsumos,
  } = useQuery({
    queryKey: ['raw-materials', venue?.id, { active: true }],
    queryFn: async () => {
      const response = await rawMaterialsApi.getAll(venue!.id, { active: true })
      return response.data
    },
    enabled: !!venue,
    // D8: siempre se relee al abrir; lo que ya había en caché no cuenta para el IVA de un renglón.
    refetchOnMount: 'always',
  })

  // Mercancía de reventa (tienda de conveniencia). Sólo los productos que RASTREAN
  // inventario y tienen unidad: sin eso el backend rechaza la compra, y descubrirlo
  // cuando el camión ya está en la puerta no le sirve a nadie. `includeRecipe:false`
  // y `includeModifiers:false` porque aquí sólo hacen falta id, nombre y unidad.
  const {
    data: productosComprables,
    isError: productosConError,
    error: errorDeProductos,
    isFetching: productosLeyendo,
    isFetchedAfterMount: productosLeidosAlAbrir,
    refetch: releerProductos,
  } = useQuery({
    queryKey: ['productos-comprables', venue?.id],
    queryFn: async () => {
      const productos = await getProducts(venue!.id, { includeRecipe: false, includeModifiers: false })
      return productos.filter(p => p.trackInventory && p.unit)
    },
    enabled: !!venue,
    refetchOnMount: 'always',
    // Sin permiso de leer el menú, reintentar no lo arregla: el renglón de mercancía duplicado sale ya con el IVA del detalle.
    retry: reintentarSalvoSinPermiso,
  })

  // Sólo una lectura que llegó DESPUÉS de abrir (y no falló) da el IVA de un renglón.
  const insumosFrescos = insumosLeidosAlAbrir && !insumosConError ? rawMaterials : undefined
  const productosFrescos = productosLeidosAlAbrir && !productosConError ? productosComprables : undefined
  // R2-3: quien compra sin permiso de leer el menú recibe 403 en la mercancía; sólo ese error (no un 500 ni la red) cuenta aquí.
  const menuSinPermiso = (errorDeProductos as { response?: { status?: number } } | null)?.response?.status === 403
  /** El IVA de compra de un artículo según la lectura fresca del catálogo; undefined si no hay lectura fresca o no viene. */
  const ivaFresco = useCallback(
    (articulo: { rawMaterialId?: string; productId?: string }): IvaCompra | undefined => {
      if (articulo.productId) return ivaDeCompraDelProducto(productosFrescos?.find(p => p.id === articulo.productId)?.ivaTratamiento)
      const insumo = insumosFrescos?.data?.find((m: { id: string }) => m.id === articulo.rawMaterialId)
      // Un SERVIDOR viejo no manda el IVA del insumo: se lee como 16 %, igual que la ficha del insumo. A un producto nunca se le supone.
      return insumo ? ((insumo.ivaCompra as IvaCompra | undefined) ?? 'IVA_16') : undefined
    },
    [insumosFrescos, productosFrescos],
  )

  // Familias con al menos una variante comprable (ya filtradas arriba); sin familias, la lista queda igual que siempre.
  const familiasComprables = useMemo(() => familiasDe(productosComprables ?? []), [productosComprables])

  // Una sola lista para el selector: el usuario busca "refresco" sin tener que saber
  // de antemano si está catalogado como insumo o como producto.
  const articulosComprables = useMemo<ArticuloComprable[]>(
    () => [
      ...(rawMaterials?.data ?? []).map((m: any) => ({ id: m.id, name: m.name, unit: m.unit, kind: 'RAW_MATERIAL' as const })),
      ...familiasComprables.map(f => ({
        id: f.groupId,
        name: tv('selector.todaLaFamilia', { name: f.name, count: f.variantes.length }),
        unit: f.variantes[0].unit as string,
        kind: 'FAMILY' as const,
      })),
      ...(productosComprables ?? []).map(p => ({ id: p.id, name: p.name, unit: p.unit as string, kind: 'PRODUCT' as const })),
    ],
    [rawMaterials?.data, productosComprables, familiasComprables, tv],
  )

  // Mutations
  const formSupplierId = form.watch('supplierId')
  const selectedSupplier =
    suppliers?.data?.find(s => s.id === formSupplierId && s.name) ?? (createdSupplier?.id === formSupplierId ? createdSupplier : undefined)
  const esperandoProveedor = !!formSupplierId && !selectedSupplier
  const supplierInFlight = useRef(false)
  const lineWarning = useRef<{ dismiss: () => void }>()
  const { mutate: createSupplier, isPending: savingSupplier } = useMutation({
    mutationFn: ({ venueId, data }: { venueId: string; data: CreateSupplierDto }) =>
      supplierService.createSupplier(venueId, data, AbortSignal.timeout(20_000)),
    networkMode: 'always',
    retry: false,
    onSettled: (_supplier, _error, { venueId }) => {
      void queryClient.invalidateQueries({ queryKey: ['suppliers', venueId] })
    },
  })

  // D8: un renglón que entró sin IVA (catálogo viejo o en camino) lo toma de la primera lectura fresca; el que ya lo tiene no cambia.
  useEffect(() => {
    if (!porRenglon) return
    form.getValues('items').forEach((item, index) => {
      if (item.ivaCompra || !(item.rawMaterialId || item.productId)) return
      const iva = ivaFresco(item)
      if (iva) form.setValue(`items.${index}.ivaCompra`, iva)
    })
  }, [porRenglon, ivaFresco, form])

  // Calculate totals - using useWatch for better reactivity
  const formItems = useWatch({ control: form.control, name: 'items' }) || []
  // D54: al editar no avisa de la propia orden; al duplicar, la de origen sí cuenta si sigue abierta.
  const yaPedido = useYaPedido(venue?.id, formItems, isEditMode ? purchaseOrder?.id : undefined)
  const formTax = useWatch({ control: form.control, name: 'tax' })

  const itemsToSave = formItems.flatMap((item, index) => (item.rawMaterialId || item.productId ? [{ item, index }] : []))
  // Match the server's ordered comparison at the precision that each column stores.
  const linesUnchanged =
    orderAtOpen?.total != null &&
    orderAtOpen.items.length === itemsToSave.length &&
    itemsToSave.every(({ item }, index) => {
      const saved = orderAtOpen.items[index]
      return (
        item.lineId === saved.id &&
        (item.rawMaterialId || null) === (saved.rawMaterialId ?? null) &&
        (item.productId || null) === (saved.productId ?? null) &&
        item.unit === saved.unit &&
        (item.presentationName || null) === (saved.presentationName ?? null) &&
        Number.isFinite(item.quantityOrdered) &&
        Number.isFinite(item.unitPrice) &&
        aEscala(item.quantityOrdered, 3) === aEscala(Number(saved.quantityOrdered), 3) &&
        aEscala(item.unitPrice, 8) === aEscala(Number(saved.unitPrice), 8)
      )
    })
  const savedOrder = linesUnchanged && !porRenglon ? orderAtOpen : undefined
  const lineTotals = savedOrder && new Map(itemsToSave.map(({ index }, i) => [index, savedOrder.items[i].total]))
  const subtotal = savedOrder
    ? Number(savedOrder.subtotal)
    : subtotalDeRenglones(
        itemsToSave
          .filter(({ item }) => item.quantityOrdered > 0 && item.unitPrice > 0)
          .map(({ item }) => ({ cantidad: item.quantityOrdered, precio: item.unitPrice })),
      )
  const tasa = isEditMode ? Number(orderAtOpen?.taxRate ?? 0) : tasaDelImpuesto(formTax, subtotal)
  const comisionDeLaOrden = Number((isEditMode ? orderAtOpen : duplicateFrom)?.commissionRate ?? 0)

  // D8: el IVA de cada renglón con artículo. Mientras uno no lo tenga, no se guarda y el resumen no inventa un IVA.
  const estadoDelIva = (item: { rawMaterialId?: string; productId?: string; ivaCompra?: IvaCompra }): EstadoDelIva => {
    const frescos = item.productId ? productosFrescos : insumosFrescos
    // Con «Reintentar» leyendo otra vez, el error viejo ya no aplica.
    const falla = item.productId ? productosConError && !productosLeyendo : insumosConError && !insumosLeyendo
    // «Duplicar» crea una orden NUEVA: el IVA que trae el detalle no vale hasta que el catálogo fresco diga que el artículo sigue
    // activo (mientras llega, «IVA…» y no se guarda); si ya no viene, no se puede comprar. Al editar no aplica: ahí el IVA sale
    // del detalle aunque el artículo esté inactivo (diseño D8). Tampoco a la mercancía sin permiso de leer el menú (403): ahí el
    // catálogo nunca va a llegar y, como al editar, vale el IVA del detalle (R2-3).
    if (isDuplicateMode && !(item.productId && menuSinPermiso)) {
      if (!frescos) return falla ? 'error' : 'pendiente'
      if (!ivaFresco(item)) return 'inactivo'
    }
    // La celda y el formulario nunca discrepan: sólo se enseña el IVA que el renglón ya trae escrito.
    if (item.ivaCompra) return item.ivaCompra
    if (frescos) return ivaFresco(item) ? 'pendiente' : 'inactivo' // lo escribe el efecto de arriba
    return falla ? 'error' : 'pendiente'
  }
  const estados = porRenglon ? new Map(itemsToSave.map(({ item, index }) => [index, estadoDelIva(item)])) : undefined
  const ivaPendiente = !!estados && [...estados.values()].some(estado => !ivaConocido(estado))
  const cuentaPorRenglon =
    estados && !ivaPendiente
      ? totalesPorRenglon(
          itemsToSave
            .filter(({ item }) => item.quantityOrdered > 0 && item.unitPrice > 0)
            .map(({ item, index }) => ({ cantidad: item.quantityOrdered, precio: item.unitPrice, iva: estados.get(index) as IvaCompra })),
          comisionDeLaOrden,
        )
      : undefined
  const totales =
    cuentaPorRenglon ??
    (savedOrder
      ? { subtotal, impuesto: Number(savedOrder.taxAmount), comision: Number(savedOrder.commission), total: Number(savedOrder.total) }
      : totalesDeLaOrden(subtotal, tasa, comisionDeLaOrden))

  // Va después de `ivaPendiente`: su confirmación del duplicado se apaga con el mismo estado que los botones de guardar.
  const guardar = usePurchaseOrderSave<CreatePurchaseOrderDto & { version?: string }>({
    operationId,
    createConfirmation: isEditMode
      ? undefined
      : {
          orderBasePath: `${fullBasePath}/inventory/purchase-orders`,
          // R2-2: con un IVA por saber (el catálogo se releyó y el artículo ya no está), «Sí, crear otra» también se apaga.
          canConfirm: canSubmit && !isCreatingNewSupplier && !esperandoProveedor && !ivaPendiente,
          onConfirm: attempt => handleSubmit(false, attempt),
        },
    send: ({ venueId, orderId, data }) =>
      orderId ? purchaseOrderService.updatePurchaseOrder(venueId, orderId, data) : purchaseOrderService.createPurchaseOrder(venueId, data),
    errorMessage: t(isEditMode ? 'messages.updateError' : 'messages.createError'),
    onSuccess: ({ data }) => {
      toast({
        ...(data?.orderNumber && !isEditMode ? { title: data.orderNumber } : {}),
        description: t(isEditMode ? 'messages.updateSuccess' : 'messages.createSuccess'),
      })
      onClose()
      if (!isEditMode && data?.id) onCreated?.(data.id)
    },
  })

  const { clearDuplicate } = guardar
  useEffect(() => {
    const subscription = form.watch(clearDuplicate)
    return () => subscription.unsubscribe()
  }, [form, clearDuplicate])

  const displayAmount = (amount: number) => (isEditMode ? formatPrice(amount) : `$${amount.toFixed(2)}`)

  const handleSubmit = (saveAsDraft: boolean, confirmationAttempt?: number) => {
    if (isCreatingNewSupplier || supplierInFlight.current || !(saveAsDraft ? canCreate : canSubmit)) return
    const values = form.getValues()

    // Validate before submitting
    if (!values.supplierId) {
      toast({ description: t('validation.supplierRequired'), variant: 'destructive' })
      return
    }
    if (!isEditMode && !saveAsDraft && selectedSupplier?.id !== values.supplierId) return

    // Un renglón vale si apunta a un insumo O a un producto de reventa, con
    // cantidad y precio > 0. Antes exigía `rawMaterialId`, así que descartaba en
    // SILENCIO toda la mercancía de tienda justo antes de enviar.
    // D43 (hz:77bc0e80:D43): el renglón vacío (sin artículo) se quita; el que tiene artículo y una cantidad o un precio que
    // no se pudo leer («1,500») o en 0 detiene el envío con su número de renglón, en vez de salir sin él.
    const malo = values.items.findIndex(
      item => (item.rawMaterialId || item.productId) && !(Number(item.quantityOrdered) > 0 && Number(item.unitPrice) > 0),
    )
    if (malo >= 0) {
      // D56: además del número de renglón, se marca y se enfoca el campo que hay que corregir.
      const cantidadBien = Number(values.items[malo].quantityOrdered) > 0
      const campo = `items.${malo}.${cantidadBien ? 'unitPrice' : 'quantityOrdered'}` as const
      form.setError(campo, { message: t(cantidadBien ? 'validation.invalidPrice' : 'validation.invalidQuantity') })
      form.setFocus(campo)
      lineWarning.current?.dismiss() // tocar otra vez reemplaza el aviso, no lo apila
      lineWarning.current = toast({ description: t('validation.checkLine', { n: malo + 1 }), variant: 'destructive' })
      return
    }
    const validItems = values.items.filter(item => item.rawMaterialId || item.productId)

    if (validItems.length === 0) {
      toast({ description: t('validation.noItems'), variant: 'destructive' })
      return
    }
    // D8: todos los renglones van con un IVA conocido, el mismo estado que apaga los botones (R2-2: no basta con que el renglón
    // traiga uno escrito; al duplicar, el catálogo releído puede decir que el artículo ya no está activo).
    if (ivaPendiente || (porRenglon && validItems.some(item => !item.ivaCompra))) return

    // La tasa que guarda el SERVIDOR, la misma del resumen. Por renglón, la común o la efectiva (la leen los lectores viejos); en
    // cabecera, la de la orden (al editar, el SERVIDOR conserva la suya).
    const renglones = validItems.map(item => ({ cantidad: Number(item.quantityOrdered), precio: Number(item.unitPrice) }))
    const taxRate = porRenglon
      ? totalesPorRenglon(validItems.map((item, i) => ({ ...renglones[i], iva: item.ivaCompra! }))).tasa
      : tasaDelImpuesto(values.tax, subtotalDeRenglones(renglones))

    const dto: CreatePurchaseOrderDto = {
      supplierId: values.supplierId,
      orderDate: inicioDelDiaEn(values.orderDate, zona),
      expectedDeliveryDate: values.expectedDeliveryDate ? inicioDelDiaEn(values.expectedDeliveryDate, zona) : undefined,
      taxRate,
      commissionRate: isDuplicateMode ? comisionDeLaOrden : undefined,
      notes: values.notes || undefined,
      // Shipping address
      shippingAddressType: values.shippingAddress?.type === 'custom' ? 'CUSTOM' : 'VENUE',
      shippingAddress: values.shippingAddress?.type === 'custom' ? values.shippingAddress.address : undefined,
      shippingCity: values.shippingAddress?.type === 'custom' ? values.shippingAddress.city : undefined,
      shippingState: values.shippingAddress?.type === 'custom' ? values.shippingAddress.state : undefined,
      shippingZipCode: values.shippingAddress?.type === 'custom' ? values.shippingAddress.zipCode : undefined,
      // Only send valid items (filtered above)
      items: validItems.map(item => ({
        ...(isEditMode && { id: item.lineId ?? null }),
        // Exactamente uno de los dos, nunca ambos ni cadenas vacías: el backend
        // valida la exclusividad en Zod, en el servicio y con un CHECK en la base.
        rawMaterialId: item.rawMaterialId || undefined,
        productId: item.productId || undefined,
        quantityOrdered: Number(item.quantityOrdered),
        unit: item.unit,
        unitPrice: Number(item.unitPrice),
        // Las presentaciones de compra sólo aplican a insumos.
        presentationName: item.productId ? undefined : item.presentationName || undefined,
        ...(porRenglon && { ivaCompra: item.ivaCompra }),
      })),
    }

    if (!venue) return
    const status = !isEditMode && !saveAsDraft ? PurchaseOrderStatus.CONFIRMED : undefined
    // D56: al editar, lo que se borró se manda como `null`; si no se manda, el SERVIDOR conserva lo de antes.
    const borrados = {
      ...(orderAtOpen?.expectedDeliveryDate && !values.expectedDeliveryDate && { expectedDeliveryDate: null }),
      ...(orderAtOpen?.notes && !values.notes && { notes: null }),
    }
    guardar.save(
      venue.id,
      isEditMode ? purchaseOrder.id : undefined,
      { ...dto, ...borrados, version: versionAlAbrir, status, expectedStaffId: status ? userId : undefined },
      confirmationAttempt,
    )
  }

  const elegirFamilia = useCallback(
    (index: number, groupId: string) => {
      const familia = familiasComprables.find(f => f.groupId === groupId)
      if (!familia) return
      const enOtrosRenglones = form.getValues('items').flatMap((it, i) => (i !== index && it.productId ? [it.productId] : []))
      const [primera, ...resto] = variantesParaAgregar(familia, enOtrosRenglones)
      if (!primera) {
        // Ya están todas en la orden: no se agrega nada, pero se dice (el combobox se cierra igual).
        toast({ description: tv('selector.familiaYaEnLaOrden', { name: familia.name }) })
        return
      }
      if (form.getValues(`items.${index}.productId`) !== primera.id) {
        form.setValue(`items.${index}.lineId`, undefined, { shouldDirty: true })
        form.setValue(`items.${index}.rawMaterialId`, '', { shouldDirty: true })
        form.setValue(`items.${index}.productId`, primera.id, { shouldDirty: true })
        form.setValue(`items.${index}.unit`, primera.unit as Unit, { shouldDirty: true })
        form.setValue(`items.${index}.presentationName`, undefined, { shouldDirty: true })
        form.setValue(`items.${index}.ivaCompra`, porRenglon ? ivaFresco({ productId: primera.id }) : undefined, { shouldDirty: true })
      }
      if (resto.length > 0) {
        append(
          resto.map(v => ({
            rawMaterialId: '',
            productId: v.id,
            quantityOrdered: 0,
            unit: v.unit as Unit,
            unitPrice: 0,
            ivaCompra: porRenglon ? ivaFresco({ productId: v.id }) : undefined,
          })),
        )
      }
    },
    [familiasComprables, form, append, toast, tv, porRenglon, ivaFresco],
  )

  const handleAddItem = useCallback(() => {
    append({
      rawMaterialId: '',
      productId: undefined,
      quantityOrdered: 0,
      unit: Unit.KILOGRAM,
      unitPrice: 0,
    })
  }, [append])

  // Filter suppliers based on search
  const filteredSuppliers = useMemo(() => {
    if (!supplierSearchValue) return suppliers?.data || []
    return suppliers?.data?.filter(supplier => includesNormalized(supplier.name ?? '', supplierSearchValue)) || []
  }, [suppliers, supplierSearchValue])

  const handleStartCreatingSupplier = () => {
    if (guardar.blocked || guardar.isSaving()) return
    setNewSupplierData({ name: supplierSearchValue })
    setSupplierError(undefined)
    setSupplierComboboxOpen(false)
    setIsCreatingNewSupplier(true)
  }

  const selectSupplierFromDialog = (supplier: { id: string; name: string }) => {
    setCreatedSupplier(supplier)
    form.setValue('supplierId', supplier.id)
    form.clearErrors('supplierId')
    setIsCreatingNewSupplier(false)
    setSupplierSearchValue('')
  }

  const handleSaveNewSupplier = () => {
    if (!venue || !isCreatingNewSupplier || !supplierName || supplierInFlight.current || guardar.isSaving()) return

    const dto: CreateSupplierDto = {
      name: supplierName,
      email: newSupplierData.email || undefined,
      phone: newSupplierData.phone || undefined,
      address: newSupplierData.address || undefined,
      city: newSupplierData.city || undefined,
      state: newSupplierData.state || undefined,
      zipCode: newSupplierData.zipCode || undefined,
      contactName: newSupplierData.contactName || undefined,
      notes: newSupplierData.notes || undefined,
      active: true,
    }

    supplierInFlight.current = true
    setSupplierError(undefined)
    createSupplier(
      { venueId: venue.id, data: dto },
      {
        onSuccess: newSupplier => {
          selectSupplierFromDialog(newSupplier.data)
          toast({ description: t('wizard.supplierCreated') })
        },
        onError: error => {
          const message = mensajeDelServidor4xx(error)
          const code = (error as { response?: { data?: { code?: unknown } } } | null)?.response?.data?.code
          // Un servidor anterior sólo identifica este rechazo por su texto.
          if (code === 'SUPPLIER_NAME_ALREADY_EXISTS' || message?.startsWith('Ya existe un proveedor ')) {
            // Sólo el aviso: el proveedor se elige en la lista de siempre (`onSettled` ya la vuelve a leer).
            setSupplierError(t('wizard.supplierAlreadyExists'))
            return
          }
          // D56: sin respuesta o con un 5xx el alta pudo quedar; `onSettled` ya vuelve a leer la lista.
          setSupplierError(esRespuestaDudosa(error) ? t('wizard.supplierUnconfirmed') : (message ?? t('wizard.supplierCreateError')))
        },
        onSettled: () => {
          supplierInFlight.current = false
        },
      },
    )
  }

  return (
    <FullScreenModal
      open={open}
      onClose={() => {
        if (isCreatingNewSupplier || guardar.isSaving()) return
        if (venue) void queryClient.invalidateQueries({ queryKey: ['purchase-orders', venue.id] })
        onClose()
      }}
      title={isEditMode ? t('edit') : t('wizard.title')}
      titleClassName="max-sm:invisible"
      actions={
        <div className="flex gap-2">
          {!isEditMode && (
            <Button
              type="button"
              variant="outline"
              onClick={() => handleSubmit(true)}
              disabled={guardar.blocked || isCreatingNewSupplier || !canCreate || ivaPendiente}
              className="rounded-full max-sm:px-3 max-sm:text-xs"
              data-tour="po-wizard-save-draft"
            >
              {t('wizard.saveDraft')}
            </Button>
          )}
          <Button
            type="button"
            onClick={() => handleSubmit(false)}
            disabled={guardar.blocked || isCreatingNewSupplier || (!isEditMode && esperandoProveedor) || !canSubmit || ivaPendiente}
            aria-describedby={(isEditMode || canCreate) && !canUpdate ? 'po-confirm-permission' : undefined}
            className="rounded-full max-sm:px-3 max-sm:text-xs"
            data-tour="po-wizard-submit"
          >
            {guardar.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {isEditMode ? t('actions.save') : t('wizard.submit')}
          </Button>
        </div>
      }
    >
      <div className="max-w-4xl mx-auto px-6 py-8">
        {guardar.feedback}
        {guardar.isPending && (
          <p role="status" className="mb-4 text-sm text-muted-foreground">
            {t('wizard.savingOrder')}
          </p>
        )}
        {(isEditMode || canCreate) && !canUpdate && (
          <p id="po-confirm-permission" className="mb-4 text-sm text-muted-foreground">
            {t(isEditMode ? 'wizard.editPermissionRequired' : 'wizard.confirmPermissionRequired')}
          </p>
        )}
        <Form {...form}>
          <fieldset disabled={guardar.blocked || isCreatingNewSupplier} className="min-w-0 space-y-6">
            {/* Square-style Information Table */}
            <div className="overflow-hidden">
              <div className="bg-muted/50 px-4 py-3 mb-px">
                <h3 className="font-semibold">Información del pedido</h3>
              </div>

              <div className="divide-y divide-border/50">
                {/* Nombre de proveedor */}
                <div className="grid grid-cols-1 sm:grid-cols-[200px_1fr]" data-tour="po-wizard-supplier">
                  <div className="bg-muted/30 px-4 py-3 font-medium text-sm">Nombre de proveedor</div>
                  <div className="px-4 py-3 bg-background">
                    {isEditMode ? (
                      // D56: el SERVIDOR no cambia el proveedor de una orden ya creada; no se ofrece.
                      <>
                        <span className="text-sm">{selectedSupplier?.name ?? orderAtOpen?.supplier?.name}</span>
                        <p className="mt-1 text-xs text-muted-foreground">{t('wizard.supplierLocked')}</p>
                      </>
                    ) : (
                      <FormField
                        control={form.control}
                        name="supplierId"
                        render={({ field }) => (
                          <FormItem>
                            <Popover
                              open={supplierComboboxOpen && !guardar.blocked && !isCreatingNewSupplier}
                              onOpenChange={next => setSupplierComboboxOpen(next && !guardar.blocked && !guardar.isSaving())}
                              modal={true}
                            >
                              <PopoverTrigger asChild>
                                {!selectedSupplier ? (
                                  <button type="button" className="text-muted-foreground hover:text-foreground text-sm text-left">
                                    {esperandoProveedor ? t('wizard.selectedSupplierUnavailable') : 'Seleccionar proveedor'}
                                  </button>
                                ) : (
                                  <div className="flex items-center justify-between w-full">
                                    <span className="text-sm">{selectedSupplier.name}</span>
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="sm"
                                      className="text-muted-foreground hover:text-foreground h-auto px-2 py-1 text-xs"
                                    >
                                      Cambiar
                                    </Button>
                                  </div>
                                )}
                              </PopoverTrigger>
                              <PopoverContent className="w-[400px] p-0" align="start">
                                <Command shouldFilter={false}>
                                  <CommandInput
                                    placeholder={t('wizard.searchSupplierPlaceholder')}
                                    value={supplierSearchValue}
                                    onValueChange={setSupplierSearchValue}
                                  />
                                  <CommandList>
                                    <CommandEmpty>
                                      <div className="py-6 text-center text-sm">
                                        <p className="text-muted-foreground mb-3">{t('wizard.noSuppliersFound')}</p>
                                        {canCreate && (
                                          <Button
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            onClick={handleStartCreatingSupplier}
                                            className="gap-2"
                                          >
                                            <Plus className="h-4 w-4" />
                                            {t('wizard.createSupplier', { name: supplierSearchValue || '...' })}
                                          </Button>
                                        )}
                                      </div>
                                    </CommandEmpty>
                                    <CommandGroup>
                                      {filteredSuppliers.map(supplier => (
                                        <CommandItem
                                          key={supplier.id}
                                          value={supplier.id}
                                          onSelect={() => {
                                            if (guardar.isSaving()) return
                                            form.setValue('supplierId', supplier.id)
                                            form.clearErrors('supplierId')
                                            setSupplierComboboxOpen(false)
                                            setSupplierSearchValue('')
                                          }}
                                        >
                                          <Check
                                            className={cn('mr-2 h-4 w-4', supplier.id === field.value ? 'opacity-100' : 'opacity-0')}
                                          />
                                          <div className="flex-1">
                                            <p className="font-medium">{supplier.name}</p>
                                            {(supplier.email || supplier.phone) && (
                                              <div className="flex gap-3 text-xs text-muted-foreground">
                                                {supplier.email && <span>{supplier.email}</span>}
                                                {supplier.phone && <span>{supplier.phone}</span>}
                                              </div>
                                            )}
                                          </div>
                                        </CommandItem>
                                      ))}
                                    </CommandGroup>
                                  </CommandList>
                                </Command>
                              </PopoverContent>
                            </Popover>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    )}
                  </div>
                </div>

                {/* Enviar a */}
                <div className="grid grid-cols-1 sm:grid-cols-[200px_1fr]">
                  <div className="bg-muted/30 px-4 py-3 font-medium text-sm">Enviar a</div>
                  <div className="px-4 py-3 bg-background">
                    <div className="flex items-center justify-between">
                      <div className="text-sm">
                        {form.watch('shippingAddress.type') === 'custom' && form.watch('shippingAddress.address') ? (
                          <div>
                            <div className="font-medium text-foreground">{form.watch('shippingAddress.address')}</div>
                            <div className="text-muted-foreground">
                              {[
                                form.watch('shippingAddress.city'),
                                form.watch('shippingAddress.state'),
                                form.watch('shippingAddress.zipCode'),
                              ]
                                .filter(Boolean)
                                .join(', ')}
                            </div>
                          </div>
                        ) : (
                          <span className="text-foreground">{venue?.name || 'Seleccionar dirección'}</span>
                        )}
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        onClick={() => {
                          const currentType = form.getValues('shippingAddress.type')
                          if (currentType) {
                            setShippingType(currentType)
                          }
                          setShippingDialogOpen(true)
                        }}
                        className="text-muted-foreground hover:text-foreground h-auto px-2 py-1 text-xs"
                      >
                        Cambiar
                      </Button>
                    </div>
                  </div>
                </div>

                {/* Fecha prevista */}
                <div className="grid grid-cols-1 sm:grid-cols-[200px_1fr]">
                  <div className="bg-muted/30 px-4 py-3 font-medium text-sm">Fecha prevista</div>
                  <div className="px-4 py-3 bg-background">
                    <FormField
                      control={form.control}
                      name="expectedDeliveryDate"
                      render={({ field }) => (
                        <FormItem>
                          <FormControl>
                            <button
                              type="button"
                              onClick={() => {
                                const input = document.getElementById('expected-delivery-date') as HTMLInputElement
                                input?.showPicker()
                              }}
                              className={cn(
                                'text-sm text-left',
                                field.value ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
                              )}
                            >
                              {field.value ? field.value.split('-').reverse().join('/') : 'Establecer fecha prevista'}
                            </button>
                          </FormControl>
                          <input
                            id="expected-delivery-date"
                            type="date"
                            {...field}
                            value={field.value || ''}
                            onChange={e => field.onChange(e.target.value)}
                            className="sr-only"
                          />
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>
                </div>

                {/* Notas */}
                <div className="grid grid-cols-1 sm:grid-cols-[200px_1fr]">
                  <div className="bg-muted/30 px-4 py-3 font-medium text-sm">Notas</div>
                  <div className="px-4 py-3 bg-background">
                    <FormField
                      control={form.control}
                      name="notes"
                      render={({ field }) => (
                        <FormItem>
                          <FormControl>
                            <Textarea placeholder="Añadir nota" {...field} rows={3} className="resize-none text-sm" />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Hidden orderDate field - maintains current date as default */}
            <FormField control={form.control} name="orderDate" render={({ field }) => <input type="hidden" {...field} />} />

            {/* Items Section */}
            <div className="space-y-4" data-tour="po-wizard-items">
              <div className="flex items-center justify-between">
                <div>
                  <Label className="text-base font-semibold">{t('wizard.addItems')}</Label>
                  {selectedSupplier && (
                    <p className="text-sm text-muted-foreground">
                      {t('wizard.supplier')}: <span className="font-medium">{selectedSupplier.name}</span>
                    </p>
                  )}
                </div>
                <Button type="button" variant="outline" size="sm" onClick={handleAddItem} data-tour="po-wizard-add-item">
                  <Plus className="h-4 w-4 mr-2" />
                  {t('wizard.addItem')}
                </Button>
              </div>

              <div className="rounded-lg overflow-hidden bg-muted/30">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t('wizard.columns.material')}</TableHead>
                      <TableHead>{t('wizard.columns.quantity')}</TableHead>
                      <TableHead>{t('wizard.columns.unitPrice')}</TableHead>
                      <TableHead>{t('wizard.columns.subtotal')}</TableHead>
                      {porRenglon && <TableHead>{t('wizard.tax')}</TableHead>}
                      <TableHead className="w-[50px]"></TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {fields.map((field, index) => {
                      const item = form.watch(`items.${index}`)
                      const qty = Number(item?.quantityOrdered) || 0
                      const price = Number(item?.unitPrice) || 0
                      const itemSubtotal = Number(lineTotals?.get(index) ?? centavosDelRenglon(qty, price) / 100)
                      // El artículo puede ser insumo o mercancía de reventa: se busca
                      // por el id que traiga el renglón, sea cual sea.
                      const idSeleccionado = item?.rawMaterialId || item?.productId || ''
                      const unitLabel = idSeleccionado && item?.unit ? getShortLabel(item.unit) : ''
                      const estado = estados?.get(index)

                      return (
                        <TableRow key={field.id}>
                          <TableCell>
                            <FormField
                              control={form.control}
                              name={`items.${index}.rawMaterialId`}
                              render={({ field }) => (
                                <FormItem>
                                  <MaterialCombobox
                                    materials={articulosComprables}
                                    value={idSeleccionado}
                                    onChange={({ id: value, kind, unit }) => {
                                      if (kind === 'FAMILY') return elegirFamilia(index, value)
                                      const actual = kind === 'PRODUCT' ? form.getValues(`items.${index}.productId`) : field.value
                                      if (value === actual) return
                                      form.setValue(`items.${index}.lineId`, undefined, { shouldDirty: true })
                                      // Exclusivo: se llena uno y se LIMPIA el otro.
                                      // Sin el limpiado, cambiar de insumo a producto
                                      // dejaría los dos ids puestos y el backend
                                      // rechazaría la orden entera.
                                      if (kind === 'PRODUCT') {
                                        field.onChange('')
                                        form.setValue(`items.${index}.productId`, value, { shouldDirty: true })
                                      } else {
                                        field.onChange(value)
                                        form.setValue(`items.${index}.productId`, undefined, { shouldDirty: true })
                                      }
                                      form.setValue(`items.${index}.presentationName`, undefined, { shouldDirty: true })
                                      form.setValue(`items.${index}.unit`, unit as Unit, { shouldDirty: true })
                                      // D8: otro artículo, su IVA (de la lectura fresca; si todavía no llega, «IVA…»).
                                      const articulo = kind === 'PRODUCT' ? { productId: value } : { rawMaterialId: value }
                                      form.setValue(`items.${index}.ivaCompra`, porRenglon ? ivaFresco(articulo) : undefined, {
                                        shouldDirty: true,
                                      })
                                    }}
                                  />
                                  <FormMessage />
                                  <AvisoYaPedido pedido={yaPedido(item)} orderBasePath={`${fullBasePath}/inventory/purchase-orders`} />
                                </FormItem>
                              )}
                            />
                          </TableCell>
                          <TableCell>
                            <FormField
                              control={form.control}
                              name={`items.${index}.quantityOrdered`}
                              render={({ field, fieldState }) => (
                                <FormItem>
                                  <FormControl>
                                    <div className="w-28">
                                      <CampoNumero
                                        maxDecimales={3}
                                        placeholder="0"
                                        value={field.value}
                                        error={fieldState.error?.message}
                                        onChange={n => {
                                          if (fieldState.error) form.clearErrors(field.name)
                                          field.onChange(n)
                                        }}
                                        onBlur={field.onBlur}
                                        name={field.name}
                                        ref={field.ref}
                                        className={cn('w-full', unitLabel && 'pr-10')}
                                        sufijo={
                                          <PurchaseUnitSelect
                                            venueId={venue?.id ?? ''}
                                            rawMaterialId={item?.rawMaterialId}
                                            baseUnitLabel={unitLabel}
                                            value={item?.presentationName}
                                            disabled={guardar.blocked || isCreatingNewSupplier}
                                            onChange={presentationName => {
                                              if (presentationName === form.getValues(`items.${index}.presentationName`)) return
                                              form.setValue(`items.${index}.lineId`, undefined, { shouldDirty: true })
                                              form.setValue(`items.${index}.presentationName`, presentationName, { shouldDirty: true })
                                            }}
                                          />
                                        }
                                      />
                                    </div>
                                  </FormControl>
                                </FormItem>
                              )}
                            />
                          </TableCell>
                          <TableCell>
                            <FormField
                              control={form.control}
                              name={`items.${index}.unitPrice`}
                              render={({ field, fieldState }) => (
                                <FormItem>
                                  <FormControl>
                                    <CampoNumero
                                      maxDecimales={8}
                                      placeholder="0.00"
                                      value={field.value}
                                      error={fieldState.error?.message}
                                      onChange={n => {
                                        if (fieldState.error) form.clearErrors(field.name)
                                        field.onChange(n)
                                      }}
                                      onBlur={field.onBlur}
                                      name={field.name}
                                      ref={field.ref}
                                      className="w-24"
                                    />
                                  </FormControl>
                                </FormItem>
                              )}
                            />
                          </TableCell>
                          <TableCell>
                            <span className="font-medium">{idSeleccionado ? displayAmount(itemSubtotal) : '—'}</span>
                          </TableCell>
                          {porRenglon && (
                            <TableCell className="max-w-48 text-sm">
                              {/* Un renglón sin artículo no se guarda: no tiene IVA que enseñar. */}
                              {!estado ? null : ivaConocido(estado) ? (
                                // hz:e0204fcf:D13: «16 %» no se parte en dos renglones cuando la columna queda angosta.
                                <span className="whitespace-nowrap">{t(`wizard.ivaCompra.${estado}`)}</span>
                              ) : estado === 'pendiente' ? (
                                <span className="text-muted-foreground">{t('wizard.ivaPendiente')}</span>
                              ) : estado === 'inactivo' ? (
                                <span className="text-destructive">
                                  {t(item?.productId ? 'wizard.productoInactivo' : 'wizard.articuloInactivo')}
                                </span>
                              ) : (
                                <span className="text-destructive">
                                  {t('wizard.catalogoNoLeido')}{' '}
                                  <Button
                                    type="button"
                                    variant="link"
                                    className="h-auto p-0 cursor-pointer"
                                    onClick={() => void (item?.productId ? releerProductos() : releerInsumos())}
                                  >
                                    {t('wizard.reintentarCatalogo')}
                                  </Button>
                                </span>
                              )}
                            </TableCell>
                          )}
                          <TableCell>
                            {fields.length > 1 && (
                              <Button type="button" variant="ghost" size="icon" onClick={() => remove(index)}>
                                <Trash2 className="h-4 w-4 text-destructive" />
                              </Button>
                            )}
                          </TableCell>
                        </TableRow>
                      )
                    })}
                  </TableBody>
                </Table>
              </div>

              <div className="flex justify-end space-y-2" data-tour="po-wizard-totals">
                <div className="w-80 space-y-3">
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">{t('wizard.subtotal')}</span>
                    <span className="font-medium">{displayAmount(totales.subtotal)}</span>
                  </div>

                  {/* Tax Section */}
                  {porRenglon ? (
                    // D8: el IVA es la suma de cada renglón con su tasa; es estimado (el real es el de la factura).
                    <div className="space-y-2 border-t pt-2">
                      <div className="flex justify-between text-sm">
                        <span className="text-muted-foreground">{t('wizard.ivaEstimado')}</span>
                        <span className="font-medium">{cuentaPorRenglon ? displayAmount(cuentaPorRenglon.impuesto) : '—'}</span>
                      </div>
                      {isEditMode && (comisionDeLaOrden > 0 || totales.comision > 0) && (
                        <div className="flex justify-between text-sm">
                          <span className="text-muted-foreground">
                            {t('wizard.commissionLine', { rate: Number((comisionDeLaOrden * 100).toFixed(2)) })}
                          </span>
                          <span className="font-medium">{displayAmount(totales.comision)}</span>
                        </div>
                      )}
                      {isEditMode && (
                        <p className="text-xs text-muted-foreground">
                          {/* Aquí «Editar tarifas» sólo cambia la comisión: el IVA sale de cada renglón. */}
                          {t(tarifasEditables(purchaseOrder?.status) ? 'wizard.ivaDeCadaRenglon' : 'wizard.taxLockedForStatus')}
                        </p>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-2 border-t pt-2">
                      <div className="flex justify-between text-sm">
                        <span className="text-muted-foreground">
                          {tasa || !totales.impuesto
                            ? t('wizard.taxRateLine', { rate: Number((tasa * 100).toFixed(2)) })
                            : t('details.tax')}
                        </span>
                        <span className="font-medium">{displayAmount(totales.impuesto)}</span>
                      </div>
                      {(comisionDeLaOrden > 0 || totales.comision > 0) && (
                        <div className="flex justify-between text-sm">
                          <span className="text-muted-foreground">
                            {t('wizard.commissionLine', { rate: Number((comisionDeLaOrden * 100).toFixed(2)) })}
                          </span>
                          <span className="font-medium">{displayAmount(totales.comision)}</span>
                        </div>
                      )}
                      <p className="text-xs text-muted-foreground">
                        {/* D43 (Codex r3 #4): sólo manda a «Editar tarifas» si el SERVIDOR la acepta en este estado. */}
                        {t(tarifasEditables(purchaseOrder.status) ? 'wizard.taxEditedInOrder' : 'wizard.taxLockedForStatus')}
                      </p>
                    </div>
                  )}

                  {!isEditMode && totales.comision > 0 && (
                    <div className="flex justify-between text-sm border-t pt-2">
                      <span className="text-muted-foreground">
                        {t('wizard.commission', { rate: Number((comisionDeLaOrden * 100).toFixed(2)) })}
                      </span>
                      <span className="font-medium">{displayAmount(totales.comision)}</span>
                    </div>
                  )}

                  <Separator />
                  <div className="flex justify-between">
                    <span className="font-semibold">{t(porRenglon ? 'wizard.totalEstimado' : 'wizard.total')}</span>
                    <span className="font-semibold text-lg">{porRenglon && !cuentaPorRenglon ? '—' : displayAmount(totales.total)}</span>
                  </div>
                </div>
              </div>
            </div>
          </fieldset>
        </Form>

        <Dialog
          open={isCreatingNewSupplier}
          onOpenChange={next => {
            if (!next && !supplierInFlight.current) setIsCreatingNewSupplier(false)
          }}
        >
          <DialogContent hasTitle className={cn('max-h-[90dvh] overflow-y-auto', savingSupplier && '[&>button]:hidden')}>
            <DialogHeader>
              <DialogTitle>{t('wizard.newSupplierDetails')}</DialogTitle>
              <DialogDescription>{t('wizard.newSupplierDescription')}</DialogDescription>
            </DialogHeader>
            {supplierError && (
              <p role="alert" className="text-sm text-destructive">
                {supplierError}
              </p>
            )}
            {savingSupplier && (
              <p className="sr-only" role="status">
                {t('wizard.savingSupplier')}
              </p>
            )}
            <fieldset disabled={savingSupplier} className="space-y-4">
              {/* Supplier Name */}
              <div className="space-y-2">
                <Label htmlFor="supplier-name">{t('wizard.supplierName')}</Label>
                <Input
                  id="supplier-name"
                  data-autofocus
                  data-tour="po-supplier-name"
                  value={newSupplierData.name ?? ''}
                  onChange={e => {
                    setSupplierError(undefined)
                    setNewSupplierData(prev => ({ ...prev, name: e.target.value }))
                  }}
                  placeholder={t('wizard.supplierNamePlaceholder')}
                />
              </div>

              {/* Contact Name */}
              <div className="space-y-2">
                <Label htmlFor="contact-name">{t('wizard.contactName')}</Label>
                <Input
                  id="contact-name"
                  value={newSupplierData.contactName ?? ''}
                  onChange={e => setNewSupplierData(prev => ({ ...prev, contactName: e.target.value }))}
                  placeholder={t('wizard.contactNamePlaceholder')}
                />
              </div>

              {/* Email */}
              <div className="space-y-2">
                <Label htmlFor="supplier-email">{t('common:email')}</Label>
                <Input
                  id="supplier-email"
                  type="email"
                  value={newSupplierData.email ?? ''}
                  onChange={e => setNewSupplierData(prev => ({ ...prev, email: e.target.value }))}
                  placeholder={t('wizard.emailPlaceholder')}
                />
              </div>

              {/* Phone */}
              <div className="space-y-2">
                <Label htmlFor="supplier-phone">{t('common:phone')}</Label>
                <Input
                  id="supplier-phone"
                  type="tel"
                  value={newSupplierData.phone ?? ''}
                  onChange={e => setNewSupplierData(prev => ({ ...prev, phone: e.target.value }))}
                  placeholder={t('wizard.phonePlaceholder')}
                />
              </div>

              {/* Address */}
              <div className="space-y-2">
                <Label htmlFor="supplier-address">{t('wizard.address')}</Label>
                <Input
                  id="supplier-address"
                  value={newSupplierData.address ?? ''}
                  onChange={e => setNewSupplierData(prev => ({ ...prev, address: e.target.value }))}
                  placeholder={t('wizard.addressPlaceholder')}
                />
              </div>

              {/* City, State, Zip */}
              <div className="grid grid-cols-3 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="supplier-city">{t('wizard.city')}</Label>
                  <Input
                    id="supplier-city"
                    value={newSupplierData.city ?? ''}
                    onChange={e => setNewSupplierData(prev => ({ ...prev, city: e.target.value }))}
                    placeholder={t('wizard.cityPlaceholder')}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="supplier-state">{t('wizard.state')}</Label>
                  <Input
                    id="supplier-state"
                    value={newSupplierData.state ?? ''}
                    onChange={e => setNewSupplierData(prev => ({ ...prev, state: e.target.value }))}
                    placeholder={t('wizard.statePlaceholder')}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="supplier-zip">{t('wizard.zipCode')}</Label>
                  <Input
                    id="supplier-zip"
                    value={newSupplierData.zipCode ?? ''}
                    onChange={e => setNewSupplierData(prev => ({ ...prev, zipCode: e.target.value }))}
                    placeholder={t('wizard.zipCodePlaceholder')}
                  />
                </div>
              </div>

              {/* Notes */}
              <div className="space-y-2">
                <Label htmlFor="supplier-notes">{t('wizard.supplierNotes')}</Label>
                <Textarea
                  id="supplier-notes"
                  value={newSupplierData.notes ?? ''}
                  onChange={e => setNewSupplierData(prev => ({ ...prev, notes: e.target.value }))}
                  placeholder={t('wizard.supplierNotesPlaceholder')}
                  rows={2}
                />
              </div>
              <Button
                type="button"
                onClick={handleSaveNewSupplier}
                disabled={!supplierName || savingSupplier}
                className="w-full"
                data-tour="po-save-supplier"
              >
                {savingSupplier ? t('wizard.savingSupplier') : t('wizard.saveSupplier')}
              </Button>
            </fieldset>
          </DialogContent>
        </Dialog>

        {/* Shipping Address Dialog */}
        <Dialog open={shippingDialogOpen} onOpenChange={setShippingDialogOpen}>
          <DialogContent className="sm:max-w-[600px]">
            <DialogHeader>
              <DialogTitle>Dirección de envío</DialogTitle>
              <DialogDescription>Selecciona dónde deseas recibir este pedido</DialogDescription>
            </DialogHeader>

            <div className="py-4 space-y-4">
              {/* Radio buttons para tipo de dirección */}
              <div className="space-y-3">
                <button
                  type="button"
                  onClick={() => {
                    setShippingType('venue')
                    form.setValue('shippingAddress.type', 'venue')
                  }}
                  className={cn(
                    'w-full text-left p-4 rounded-lg border-2 transition-all',
                    shippingType === 'venue' ? 'border-foreground bg-muted/50' : 'border-border hover:border-border/80',
                  )}
                >
                  <div className="flex items-start gap-3">
                    <div
                      className={cn(
                        'mt-0.5 w-4 h-4 rounded-full border-2 flex items-center justify-center',
                        shippingType === 'venue' ? 'border-foreground' : 'border-border',
                      )}
                    >
                      {shippingType === 'venue' && <div className="w-2 h-2 rounded-full bg-foreground" />}
                    </div>
                    <div>
                      <p className="font-medium text-sm">Enviar a {venue?.name}</p>
                      <p className="text-xs text-muted-foreground mt-1">
                        {venue?.address && (
                          <>
                            {venue.address}
                            {venue.city && `, ${venue.city}`}
                            {venue.state && `, ${venue.state}`}
                            {venue.zipCode && ` ${venue.zipCode}`}
                          </>
                        )}
                      </p>
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShippingType('custom')
                    form.setValue('shippingAddress.type', 'custom')
                  }}
                  className={cn(
                    'w-full text-left p-4 rounded-lg border-2 transition-all',
                    shippingType === 'custom' ? 'border-foreground bg-muted/50' : 'border-border hover:border-border/80',
                  )}
                >
                  <div className="flex items-start gap-3">
                    <div
                      className={cn(
                        'mt-0.5 w-4 h-4 rounded-full border-2 flex items-center justify-center',
                        shippingType === 'custom' ? 'border-foreground' : 'border-border',
                      )}
                    >
                      {shippingType === 'custom' && <div className="w-2 h-2 rounded-full bg-foreground" />}
                    </div>
                    <div className="flex-1">
                      <p className="font-medium text-sm">Otra dirección</p>
                      <p className="text-xs text-muted-foreground mt-1">Enviar a una dirección diferente</p>
                    </div>
                  </div>
                </button>
              </div>

              {/* Campos de dirección personalizada */}
              {shippingType === 'custom' && (
                <div className="space-y-3 pt-2">
                  <div>
                    <Label htmlFor="custom-address" className="text-sm">
                      Dirección
                    </Label>
                    <Input
                      id="custom-address"
                      placeholder="Calle y número"
                      value={form.watch('shippingAddress.address') || ''}
                      onChange={e => form.setValue('shippingAddress.address', e.target.value)}
                      className="mt-1.5"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <Label htmlFor="custom-city" className="text-sm">
                        Ciudad
                      </Label>
                      <Input
                        id="custom-city"
                        placeholder="Ciudad"
                        value={form.watch('shippingAddress.city') || ''}
                        onChange={e => form.setValue('shippingAddress.city', e.target.value)}
                        className="mt-1.5"
                      />
                    </div>
                    <div>
                      <Label htmlFor="custom-state" className="text-sm">
                        Estado
                      </Label>
                      <Input
                        id="custom-state"
                        placeholder="Estado"
                        value={form.watch('shippingAddress.state') || ''}
                        onChange={e => form.setValue('shippingAddress.state', e.target.value)}
                        className="mt-1.5"
                      />
                    </div>
                  </div>

                  <div>
                    <Label htmlFor="custom-zip" className="text-sm">
                      Código Postal
                    </Label>
                    <Input
                      id="custom-zip"
                      placeholder="00000"
                      value={form.watch('shippingAddress.zipCode') || ''}
                      onChange={e => form.setValue('shippingAddress.zipCode', e.target.value)}
                      className="mt-1.5"
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setShippingDialogOpen(false)}>
                Cancelar
              </Button>
              <Button type="button" onClick={() => setShippingDialogOpen(false)} className="rounded-full px-6">
                Guardar
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </div>
    </FullScreenModal>
  )
}

// Material Combobox Component
interface MaterialComboboxProps {
  materials: ArticuloComprable[]
  value: string
  onChange: (material: ArticuloComprable) => void
}

function MaterialCombobox({ materials, value, onChange }: MaterialComboboxProps) {
  const { t } = useTranslation('purchaseOrders')
  const { getShortLabel } = useUnitTranslation()
  const [open, setOpen] = useState(false)
  const [searchValue, setSearchValue] = useState('')

  const filteredMaterials = useMemo(() => {
    if (!searchValue) return materials
    return materials.filter(m => includesNormalized(m.name ?? '', searchValue))
  }, [materials, searchValue])

  const selectedMaterial = materials.find(m => m.id === value)

  return (
    <Popover open={open} onOpenChange={setOpen} modal={true}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          className={cn('w-full justify-between', !value && 'text-muted-foreground')}
        >
          {selectedMaterial ? <span className="truncate">{selectedMaterial.name}</span> : t('wizard.selectMaterial')}
          <Search className="ml-2 h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[300px] p-0" align="start">
        <Command shouldFilter={false}>
          <CommandInput placeholder={t('wizard.searchMaterialPlaceholder')} value={searchValue} onValueChange={setSearchValue} />
          <CommandList>
            <CommandEmpty>{t('wizard.noMaterialsFound')}</CommandEmpty>
            <ScrollArea className="h-[300px]">
              <CommandGroup>
                {filteredMaterials.map(material => (
                  <CommandItem
                    key={`${material.kind}:${material.id}`}
                    value={`${material.kind}:${material.id}`}
                    onSelect={() => {
                      onChange(material)
                      setOpen(false)
                      setSearchValue('')
                    }}
                  >
                    <Check className={cn('mr-2 h-4 w-4', material.id === value ? 'opacity-100' : 'opacity-0')} />
                    <div className="flex-1">
                      <p className="font-medium">{material.name}</p>
                      {/* Un insumo de cocina y una mercancía de tienda pueden llamarse
                          igual ("Coca 600"). Sin la etiqueta, quien captura no sabe
                          cuál de los dos está eligiendo y el inventario se va al
                          sistema equivocado. */}
                      <p className="text-xs text-muted-foreground">
                        {getShortLabel(material.unit)}
                        {' · '}
                        {material.kind === 'RAW_MATERIAL' ? 'Insumo' : 'Mercancía de reventa'}
                      </p>
                    </div>
                  </CommandItem>
                ))}
              </CommandGroup>
            </ScrollArea>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
