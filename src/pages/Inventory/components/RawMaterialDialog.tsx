import { useEffect, useMemo, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { FullScreenModal } from '@/components/ui/full-screen-modal'
import { useVerCostos } from '@/hooks/use-ver-costos'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Checkbox } from '@/components/ui/checkbox'
import { Textarea } from '@/components/ui/textarea'
import { SearchableSelect, type SearchableSelectOption } from '@/components/ui/searchable-select'
import { MultiSelectCombobox } from '@/components/multi-select-combobox'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useAccess } from '@/hooks/use-access'
import { RawMaterialPresentationsSection } from './RawMaterialPresentationsSection'
import { useToast } from '@/hooks/use-toast'
import { rawMaterialsApi, type RawMaterial, type CreateRawMaterialDto, type UpdateRawMaterialDto } from '@/services/inventory.service'
import { supplierService } from '@/services/supplier.service'
import { guardadoSinConfirmar } from '@/services/purchaseOrder.service'
import { Loader2, Info, Package, DollarSign, BarChart3, FileText, Wand2, Sparkles, Timer, Truck } from 'lucide-react'
import { ALL_UNIT_OPTIONS, RAW_MATERIAL_CATEGORY_OPTIONS } from '@/lib/inventory-constants'
import { Currency } from '@/utils/currency'
import { TapTooltip, Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { NoCerrarMientras } from '@/components/ui/no-cerrar-mientras'
import type { IvaCompra } from '../PurchaseOrders/impuestoDeLaOrden'

// D8 (hz:b269897f:D8): el orden en que se ofrece el IVA de compra; el 16 % es el de fábrica (también el de un SERVIDOR viejo).
const OPCIONES_IVA_COMPRA: IvaCompra[] = ['IVA_16', 'IVA_0', 'EXENTO']
const IVA_COMPRA_DE_FABRICA: IvaCompra = 'IVA_16'

// Maps base unit → purchase sub-unit options with conversion factors
const PURCHASE_UNIT_OPTIONS: Record<string, { label: string; toBase: number }[]> = {
  KILOGRAM: [
    { label: 'g', toBase: 0.001 },
    { label: 'kg', toBase: 1 },
  ],
  GRAM: [
    { label: 'g', toBase: 1 },
    { label: 'kg', toBase: 1000 },
  ],
  POUND: [
    { label: 'lb', toBase: 1 },
    { label: 'oz', toBase: 0.0625 },
  ],
  OUNCE: [
    { label: 'oz', toBase: 1 },
    { label: 'lb', toBase: 16 },
  ],
  LITER: [
    { label: 'ml', toBase: 0.001 },
    { label: 'L', toBase: 1 },
  ],
  MILLILITER: [
    { label: 'ml', toBase: 1 },
    { label: 'L', toBase: 1000 },
  ],
  UNIT: [{ label: 'pzas', toBase: 1 }],
  PIECE: [{ label: 'pzas', toBase: 1 }],
  DOZEN: [
    { label: 'pzas', toBase: 1 / 12 },
    { label: 'dz', toBase: 1 },
  ],
}

/**
 * Costo por unidad del insumo con 8 decimales, los del SERVIDOR (hz:ca369b5a:D1), redondeando el cociente EXACTO: en punto flotante
 * $600.40 ÷ 128,000 g da 0.0046906249… y bajaba a 0.00469062 en vez de 0.00469063 (Codex D1 código r2 #5). Cada `toBase` es un
 * entero o 1/entero (1/12 de docena). Los números se leen con `Number`, como el campo numérico y como antes de D1 («1e2»,
 * «1e+0002», «0e401»; Codex D1 código r11 #5, r12 #2, r13 #5); la cuenta va sobre su forma decimal más corta (`String(0.1)` es
 * «0.1»). `null` mientras falte el precio o la cantidad, o no sean mayores a cero (la calculadora no se usa, como antes). Si no da
 * un costo que el SERVIDOR guarde (Codex D1 código r3 #5), el motivo: menos de $0.00000001 (se guardaría en $0) o $1,000,000 o más.
 */
export type ResultadoCalculadora = number | 'muyChico' | 'muyGrande' | null

function costoPorUnidad(precio: string, cantidad: string, toBase: number): ResultadoCalculadora {
  const a = Number(precio)
  const b = Number(cantidad)
  if (!precio.trim() || !cantidad.trim() || !(a > 0) || !(b > 0) || !Number.isFinite(a) || !Number.isFinite(b)) return null
  const fraccion = (x: number) => {
    const [, entero, decimales = '', exp = '0'] = /^(\d+)(?:\.(\d+))?(?:e([+-]\d+))?$/.exec(String(x))!
    const exponente = Number(exp) - decimales.length
    return {
      n: BigInt(entero + decimales) * BigInt(10) ** BigInt(Math.max(exponente, 0)),
      d: BigInt(10) ** BigInt(Math.max(-exponente, 0)),
    }
  }
  const p = fraccion(a)
  const q = fraccion(b)
  const [baseN, baseD] = toBase >= 1 ? [BigInt(Math.round(toBase)), BigInt(1)] : [BigInt(1), BigInt(Math.round(1 / toBase))]
  // precio ÷ (cantidad × base) × 10^8, redondeado a la mitad hacia arriba, como Postgres.
  const num = p.n * q.d * baseD * BigInt(10) ** BigInt(8)
  const den = p.d * q.n * baseN
  const redondeado = (BigInt(2) * num + den) / (BigInt(2) * den)
  if (redondeado === BigInt(0)) return 'muyChico'
  if (redondeado >= BigInt(10) ** BigInt(14)) return 'muyGrande'
  return Number(redondeado) / 1e8
}

interface RawMaterialDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  mode: 'create' | 'edit'
  rawMaterial?: RawMaterial | null
}

// Lo que «Guardar» liga, tomado en ese momento: la ficha puede cambiar de insumo antes de que conteste (Codex r5 #1).
// D2 (hz:b3f543f2:D2, founder «B», 12-dic): lo que se ve en el precio de cada proveedor es lo que se guarda. Un agregado sin tarifa trae
// escrito el costo del insumo y se liga con lo que diga su campo («no tenía ninguno»); a uno con tarifa, sólo si lo cambió, con la que vio
// (`replacesPricingId`): si otro la cambió mientras tanto, el SERVIDOR contesta 409.
type CambioDePrecio = { proveedor: string; precio: number; tarifaVista: string | null }
type PorLigar = {
  sesion: string | null
  insumo?: string
  unidad: string
  precios: Record<string, number>
  cambios: CambioDePrecio[]
  nombres: Record<string, string>
}
/** El precio que se puede guardar de un renglón: mayor a cero, como exige el SERVIDOR. Vacío = no tecleó nada. */
const precioTecleado = (texto: string): number | 'vacio' | 'invalido' => {
  if (!texto.trim()) return 'vacio'
  const n = Number(texto)
  return Number.isFinite(n) && n > 0 ? n : 'invalido'
}

export function RawMaterialDialog({ open, onOpenChange, mode, rawMaterial }: RawMaterialDialogProps) {
  const veCostos = useVerCostos()
  const { t } = useTranslation('inventory')
  const { t: _tCommon } = useTranslation('common')
  const { venueId } = useCurrentVenue()
  const { can } = useAccess()
  const { toast } = useToast()
  const queryClient = useQueryClient()

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    watch,
    setError,
    formState: { errors },
  } = useForm<CreateRawMaterialDto>({
    defaultValues: {
      name: '',
      sku: '',
      gtin: '',
      category: 'OTHER',
      currentStock: undefined,
      unit: 'KILOGRAM',
      minimumStock: undefined,
      reorderPoint: undefined,
      maximumStock: undefined,
      costPerUnit: undefined,
      notifyOnLowStock: true,
      perishable: false,
      shelfLifeDays: undefined,
      description: '',
      producedInHouse: false,
      storageLocation: '',
      ivaCompra: IVA_COMPRA_DE_FABRICA,
    },
  })

  const perishable = watch('perishable')
  const producedInHouse = watch('producedInHouse') ?? false
  const ivaCompra = watch('ivaCompra') ?? IVA_COMPRA_DE_FABRICA
  const selectedCategory = watch('category')
  const selectedUnit = watch('unit')

  // State for SKU generation loading
  const [isGeneratingSku, setIsGeneratingSku] = useState(false)

  // Supplier selection state
  const [selectedSuppliers, setSelectedSuppliers] = useState<{ label: string; value: string }[]>([])

  // Fetch raw material detail (includes supplierPricing) when editing
  const {
    data: rawMaterialDetail,
    isLoading: cargandoTarifas,
    dataUpdatedAt: fichaLeidaEn,
  } = useQuery({
    queryKey: ['rawMaterial', venueId, rawMaterial?.id],
    queryFn: () => rawMaterialsApi.getById(venueId, rawMaterial!.id),
    enabled: !!venueId && open && mode === 'edit' && !!rawMaterial?.id,
  })

  // Fetch suppliers
  const { data: suppliersData, isLoading: isSuppliersLoading } = useQuery({
    queryKey: ['suppliers', venueId],
    queryFn: () => supplierService.getSuppliers(venueId, { active: true }),
    enabled: !!venueId && open,
  })

  const supplierOptions = useMemo(() => {
    const list = suppliersData?.data ?? suppliersData ?? []
    if (!Array.isArray(list)) return []
    return list.map((s: { id: string; name: string }) => ({
      value: s.id,
      label: s.name,
    }))
  }, [suppliersData])

  // Purchase cost calculator state
  const [purchasePrice, setPurchasePrice] = useState('')
  const [purchaseQty, setPurchaseQty] = useState('')
  const [purchaseUnit, setPurchaseUnit] = useState('')
  const [manualCostMode, setManualCostMode] = useState(false)

  // Auto-generate SKU like Square (e.g., "C754889")
  const generateSku = () => {
    const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
    const randomLetter = letters.charAt(Math.floor(Math.random() * letters.length))
    const randomNumber = Math.floor(100000 + Math.random() * 900000) // 6-digit number
    return `${randomLetter}${randomNumber}`
  }

  const handleGenerateSku = async () => {
    if (!venueId) return

    setIsGeneratingSku(true)
    const maxRetries = 5
    let attempts = 0
    let uniqueSku = ''

    try {
      while (attempts < maxRetries) {
        const candidateSku = generateSku()
        const exists = await rawMaterialsApi.checkSkuExists(venueId, candidateSku, rawMaterial?.id)

        if (!exists) {
          uniqueSku = candidateSku
          break
        }
        attempts++
      }

      if (uniqueSku) {
        setValue('sku', uniqueSku)
      } else {
        toast({
          title: 'Error',
          description:
            t('rawMaterials.messages.skuGenerationFailed') || 'Could not generate unique SKU. Please try again or enter manually.',
          variant: 'destructive',
        })
      }
    } catch (error) {
      console.error('Error checking SKU uniqueness:', error)
      // Fallback: set the SKU anyway, backend will validate
      setValue('sku', generateSku())
    } finally {
      setIsGeneratingSku(false)
    }
  }

  // Transform options for SearchableSelect
  const categoryOptions = useMemo<SearchableSelectOption[]>(
    () =>
      RAW_MATERIAL_CATEGORY_OPTIONS.map(cat => ({
        value: cat.value,
        label: t(`rawMaterials.categories.${cat.value}`),
        icon: cat.icon,
      })),
    [t],
  )

  const ivaCompraOptions = useMemo<SearchableSelectOption[]>(
    () => OPCIONES_IVA_COMPRA.map(v => ({ value: v, label: t(`rawMaterials.ivaCompra.options.${v}`) })),
    [t],
  )

  const unidadGuardada = rawMaterial?.unit
  const unitOptions = useMemo<SearchableSelectOption[]>(() => {
    const opciones: SearchableSelectOption[] = ALL_UNIT_OPTIONS.map(unit => ({
      value: unit.value,
      label: `${unit.label} (${t(`units.${unit.value}`)})`,
    }))
    // hz:fadcb147:D40 (Codex r3 #5): una unidad válida que esta lista no ofrece (hora, °C…, dada de alta por API o MCP)
    // se muestra igual; si no, el campo apagado diría «Seleccionar unidad».
    if (unidadGuardada && !opciones.some(o => o.value === unidadGuardada)) {
      opciones.push({ value: unidadGuardada, label: t(`units.${unidadGuardada}`) })
    }
    return opciones
  }, [t, unidadGuardada])

  // ¿El dueño eligió un costo (lo tecleó o lo aplicó la calculadora)? Sólo entonces viaja al guardar (Codex D1 código r3 #6), aunque
  // sea igual al de cuando abrió: una compra recibida mientras tanto lo pudo cambiar (Codex D1 código r13 #3).
  const costoElegido = useRef(false)

  // Reset form when dialog opens with edit data
  useEffect(() => {
    costoElegido.current = false
    if (open && mode === 'edit' && rawMaterial) {
      reset({
        name: rawMaterial.name,
        sku: rawMaterial.sku,
        gtin: rawMaterial.gtin || '',
        category: rawMaterial.category,
        currentStock: Number(rawMaterial.currentStock),
        unit: rawMaterial.unit,
        minimumStock: Number(rawMaterial.minimumStock),
        reorderPoint: Number(rawMaterial.reorderPoint),
        maximumStock: rawMaterial.maximumStock ? Number(rawMaterial.maximumStock) : undefined,
        costPerUnit: Number(rawMaterial.costPerUnit),
        perishable: rawMaterial.perishable,
        shelfLifeDays: rawMaterial.shelfLifeDays || undefined,
        notifyOnLowStock: rawMaterial.notifyOnLowStock ?? true,
        description: rawMaterial.description || '',
        producedInHouse: rawMaterial.producedInHouse ?? false,
        storageLocation: rawMaterial.storageLocation ?? '',
        ivaCompra: rawMaterial.ivaCompra ?? IVA_COMPRA_DE_FABRICA,
      })
    } else if (open && mode === 'create') {
      reset({
        name: '',
        sku: '',
        gtin: '',
        category: 'OTHER',
        currentStock: undefined,
        unit: 'KILOGRAM',
        minimumStock: undefined,
        reorderPoint: undefined,
        maximumStock: undefined,
        costPerUnit: undefined,
        notifyOnLowStock: true,
        perishable: false,
        shelfLifeDays: undefined,
        description: '',
        producedInHouse: false,
        storageLocation: '',
        ivaCompra: IVA_COMPRA_DE_FABRICA,
      })
    }
    if (open) {
      setPurchasePrice('')
      setPurchaseQty('')
      setPurchaseUnit('')
      setManualCostMode(false)
    }
  }, [open, mode, rawMaterial, reset])

  // D3 (hz:e0204fcf:D3, Codex r3 y r4): la selección es del DUEÑO. Al abrir la ficha (u otro insumo) empieza con los proveedores ya
  // ligados, o vacía mientras llegan; cuando llegan (o se recargan) se SUMAN a lo que él ya eligió, nunca lo reemplazan, y un fallo
  // no borra nada. Codex r5: al guardar sólo reciben precio los que el DUEÑO AGREGÓ a mano en esta edición (`agregados`), con lo que diga
  // su campo; los que ya venían ligados sólo se enseñan, así una tarifa que venció mientras tanto no revive.
  // D2: lo que el DUEÑO teclea en el precio de cada proveedor, con la tarifa que veía al empezar a teclear (no la de una recarga posterior).
  // «¿Cambió?» se compara al guardar con lo que está guardado en ese momento (Codex r9 #1, founder «B»).
  // Codex r8 #1: un proveedor agregado sin precio no se puede ligar (el SERVIDOR liga por su tarifa): se pide ahí mismo.
  const [faltaPrecio, setFaltaPrecio] = useState<Set<string>>(new Set())
  const [tecleados, setTecleados] = useState<Record<string, { texto: string; tarifaVista?: string }>>({})
  const tecleadosAhora = useRef(tecleados) // la recarga de abajo lo lee sin volver a correr por cada tecla
  tecleadosAhora.current = tecleados
  const detalleDeTarifas = mode === 'edit' ? rawMaterialDetail?.data?.data || rawMaterialDetail?.data || rawMaterialDetail : undefined
  const vistos = useMemo(() => {
    const porProveedor: Record<string, { id: string; precio: number; unidad: string }> = {}
    if (Array.isArray(detalleDeTarifas?.supplierPricing))
      for (const sp of detalleDeTarifas.supplierPricing)
        if (sp.active && sp.supplier) porProveedor[sp.supplier.id] = { id: sp.id, precio: Number(sp.pricePerUnit), unidad: sp.unit }
    return porProveedor
  }, [detalleDeTarifas])
  const agregados = useRef<Set<string>>(new Set())
  // Codex r9–r13 (founder «B»): el permiso sigue a la lista de permisos HASTA que se edita un precio o se agrega un proveedor; desde
  // ahí ya no cambia la forma de la ficha a media edición: si se lo quitan, decide el SERVIDOR (403) y el aviso «no se guardó el
  // precio de…» lo dice.
  const permisoDeEstaApertura = useRef<{ sesion: string; puede: boolean }>({ sesion: '', puede: false })
  const aperturaDePermiso = `${open}:${mode}:${rawMaterial?.id ?? ''}`
  if (permisoDeEstaApertura.current.sesion !== aperturaDePermiso)
    permisoDeEstaApertura.current = { sesion: aperturaDePermiso, puede: false }
  // Codex r14: volver a elegir uno que ya tenía tarifa no es editar precios (no manda nada).
  const yaEditoPrecios = Object.keys(tecleados).length > 0 || [...agregados.current].some(v => !vistos[v])
  if (can('inventory:create') && veCostos) permisoDeEstaApertura.current.puede = true
  else if (!yaEditoPrecios) permisoDeEstaApertura.current.puede = false
  const puedePonerPrecio = permisoDeEstaApertura.current.puede
  // D2 (founder: «A», 12-dic): el precio de un proveedor sólo cambia si el DUEÑO lo escribe. Uno que ya tiene tarifa enseña la suya,
  // aunque lo quite y lo vuelva a elegir, y si no escribe nada no se manda nada; el costo del insumo sólo es para uno que no tiene ninguna.
  // Founder «B» (Codex r5-r7): un agregado sin tarifa trae ESCRITO el costo del insumo, y eso es lo que se guarda; sin saber aún su precio
  // (la ficha cargando) o sin permiso para guardarlo, no trae nada y no se manda nada.
  const costoDelInsumo = Number(watch('costPerUnit') || 0)
  // Codex r8 #2 y r9 #3: sólo con la ficha leída en ESTA apertura (en edición) se sabe que no tiene tarifa; con la copia de una
  // apertura anterior (la lectura nueva falló o no ha llegado) no se adivina.
  const abiertaEn = useMemo(() => Date.now(), [open, rawMaterial?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const fichaLeida = mode === 'create' || (!!detalleDeTarifas && fichaLeidaEn >= abiertaEn)
  const sugerido = (proveedor: string) =>
    agregados.current.has(proveedor) && !vistos[proveedor] && fichaLeida && puedePonerPrecio && costoDelInsumo > 0
      ? String(costoDelInsumo)
      : undefined
  const textoDelPrecio = (proveedor: string) =>
    tecleados[proveedor]?.texto ?? (vistos[proveedor] ? String(vistos[proveedor].precio) : (sugerido(proveedor) ?? ''))
  const teclearPrecio = (proveedor: string, texto: string) =>
    setTecleados(prev => {
      const antes = prev[proveedor]
      const visto = vistos[proveedor]
      return {
        ...prev,
        // Codex r5 #4: si el campo estaba vacío, el DUEÑO empieza de nuevo sobre el precio que ahora ve de fondo.
        [proveedor]: antes && antes.texto.trim() ? { ...antes, texto } : { texto, tarifaVista: visto?.id },
      }
    })
  const sesionDeProveedores = useRef<string | null>(null)
  const aperturas = useRef({ n: 0, abierta: false }) // r6 #1: reabrir el mismo insumo (o «Nuevo» otra vez) es otra sesión
  const elegirProveedores = (nuevos: { label: string; value: string }[]) => {
    const antes = new Set(selectedSuppliers.map(s => s.value))
    const ahora = new Set(nuevos.map(s => s.value))
    for (const v of ahora) if (!antes.has(v)) agregados.current.add(v)
    const quitados = [...antes].filter(v => !ahora.has(v))
    for (const v of quitados) agregados.current.delete(v)
    // Codex r2 #2: lo escrito para un proveedor que se quitó no regresa con una recarga.
    if (quitados.length) setTecleados(prev => Object.fromEntries(Object.entries(prev).filter(([v]) => !quitados.includes(v))))
    setSelectedSuppliers(nuevos)
  }
  useEffect(() => {
    if (open && !aperturas.current.abierta) aperturas.current.n += 1
    aperturas.current.abierta = open
    const sesion = open ? `${aperturas.current.n}:${mode}:${rawMaterial?.id ?? ''}` : null
    const detail = mode === 'edit' ? rawMaterialDetail?.data?.data || rawMaterialDetail?.data || rawMaterialDetail : undefined
    const ligados: { label: string; value: string }[] = Array.isArray(detail?.supplierPricing)
      ? detail.supplierPricing
          .filter((sp: any) => sp.active && sp.supplier)
          .map((sp: any) => ({ value: sp.supplier.id, label: sp.supplier.name }))
      : []
    if (sesionDeProveedores.current !== sesion) {
      sesionDeProveedores.current = sesion
      agregados.current = new Set()
      setTecleados({})
      setFaltaPrecio(new Set())
      setSelectedSuppliers(ligados)
    } else if (detail) {
      // r6 #2: la recarga dice cuáles siguen ligados (una tarifa vencida ya no sale); lo que el DUEÑO agregó se queda. D2 (Codex r1
      // #4): también uno cuyo precio ya está escribiendo; al guardar, el SERVIDOR le dice que esa tarifa ya no vale.
      const sigue = (p: { value: string }) => agregados.current.has(p.value) || !!tecleadosAhora.current[p.value]
      setSelectedSuppliers(prev => [...ligados, ...prev.filter(p => sigue(p) && !ligados.some(l => l.value === p.value))])
    }
  }, [open, mode, rawMaterial?.id, rawMaterialDetail])

  // Reset purchase unit when base unit changes or dialog opens — default to the base unit (toBase === 1)
  useEffect(() => {
    const options = PURCHASE_UNIT_OPTIONS[selectedUnit]
    if (options?.length) {
      const baseOption = options.find(o => o.toBase === 1)
      setPurchaseUnit(baseOption ? baseOption.label : options[0].label)
    }
  }, [selectedUnit, open])

  // Auto-calculate cost per unit from purchase inputs
  // A 2 decimales, $5.49 el kilo quedaba en $0.01 el gramo (hz:ca369b5a:D1). El indicador, el campo y «Guardar» leen ESTE resultado
  // (Codex D1 código r3 #5: el indicador miraba `parseFloat` y decía «Aplicado» con «1e2» mientras se guardaba el costo de antes).
  const opcionDeCompra = PURCHASE_UNIT_OPTIONS[selectedUnit]?.find(o => o.label === purchaseUnit)
  const calculadora: ResultadoCalculadora =
    opcionDeCompra && !manualCostMode ? costoPorUnidad(purchasePrice, purchaseQty, opcionDeCompra.toBase) : null
  useEffect(() => {
    // Un costo que viene de la calculadora es un costo elegido, y viaja al guardar (r3 #6).
    if (typeof calculadora !== 'number') return
    setValue('costPerUnit', calculadora, { shouldDirty: true })
    costoElegido.current = true
  }, [calculadora, setValue])

  // Create mutation
  const createMutation = useMutation({
    mutationFn: ({ datos }: { datos: CreateRawMaterialDto & { supplierIds?: string[] }; ligar: PorLigar }) =>
      rawMaterialsApi.create(venueId, datos),
    onSuccess: async (result: any, { ligar }) => {
      const newId = result?.data?.data?.id || result?.data?.id || result?.id
      const fallidos = newId ? await linkSuppliers(newId, ligar) : []
      queryClient.invalidateQueries({ queryKey: ['rawMaterials', venueId] })
      // El asistente de órdenes de compra guarda su catálogo con otra llave, y de ahí sale el IVA de cada renglón.
      queryClient.invalidateQueries({ queryKey: ['raw-materials', venueId] })
      toast({
        title: t('rawMaterials.messages.created'),
        variant: 'default',
      })
      avisarFallidos(fallidos)
      sigueAbierta(ligar)
    },
    onError: (error: any) => {
      const msg = error.response?.data?.message || ''
      if (msg.toLowerCase().includes('unique') && msg.toLowerCase().includes('gtin')) {
        setError('gtin', { type: 'server', message: t('rawMaterials.validation.gtinDuplicate') })
        scrollToField('gtin')
      } else if (msg.toLowerCase().includes('unique') && msg.toLowerCase().includes('sku')) {
        setError('sku', { type: 'server', message: t('rawMaterials.validation.skuDuplicate') })
        scrollToField('sku')
      } else {
        toast({ title: 'Error', description: msg || 'Failed to create raw material', variant: 'destructive' })
      }
    },
  })

  // Update mutation
  const updateMutation = useMutation({
    mutationFn: ({ datos, ligar }: { datos: UpdateRawMaterialDto & { supplierIds?: string[] }; ligar: PorLigar }) =>
      rawMaterialsApi.update(venueId, ligar.insumo!, datos),
    onSuccess: async (result: any, { ligar }) => {
      const fallidos = await linkSuppliers(ligar.insumo!, ligar)
      queryClient.invalidateQueries({ queryKey: ['rawMaterials', venueId] })
      queryClient.invalidateQueries({ queryKey: ['inventory-history', venueId] })
      queryClient.invalidateQueries({ queryKey: ['rawMaterial', venueId, ligar.insumo] })
      // El asistente de órdenes de compra guarda su catálogo con otra llave, y de ahí sale el IVA de cada renglón.
      queryClient.invalidateQueries({ queryKey: ['raw-materials', venueId] })
      toast({
        title: t('rawMaterials.messages.updated'),
        description: avisoDeCosto(result?.data?.data?.stockCostCorrection),
        variant: 'default',
      })
      avisarFallidos(fallidos)
      sigueAbierta(ligar)
    },
    onError: (error: any) => {
      const msg = error.response?.data?.message || ''
      if (msg.toLowerCase().includes('unique') && msg.toLowerCase().includes('gtin')) {
        setError('gtin', { type: 'server', message: t('rawMaterials.validation.gtinDuplicate') })
        scrollToField('gtin')
      } else if (msg.toLowerCase().includes('unique') && msg.toLowerCase().includes('sku')) {
        setError('sku', { type: 'server', message: t('rawMaterials.validation.skuDuplicate') })
        scrollToField('sku')
      } else {
        // Sin respuesta, `Toaster` cambia «Network Error» por «Por favor revisa tu conexión…».
        toast({ title: 'Error', description: msg || error.message, variant: 'destructive' })
      }
    },
  })

  // hz:bda06625:D1: al corregir el costo, lo que ya hay toma el costo nuevo; se le dice cuánto valía y cuánto vale, y si algo conservó
  // el suyo. Un SERVIDOR de antes no manda el dato: queda el aviso de siempre.
  const avisoDeCosto = (c?: { before: number; after: number; keptOwnPrice: boolean }) =>
    [
      c && c.before !== c.after && t('rawMaterials.messages.stockCostCorrected', { before: Currency(c.before), after: Currency(c.after) }),
      c?.keptOwnPrice && t('rawMaterials.messages.stockCostKept'),
    ]
      .filter(Boolean)
      .join(' ') || undefined

  // Codex r5 #1: si mientras se guardaba el DUEÑO ya abrió otro insumo, no se le cierra ni se le borra lo que lleva.
  const sigueAbierta = (ligar: PorLigar) => {
    if (sesionDeProveedores.current !== ligar.sesion) return
    onOpenChange(false)
    reset()
  }

  // Liga los proveedores que el DUEÑO agregó a mano, con lo que había en pantalla al tocar «Guardar» (Codex r5 #1), y guarda el precio
  // que cambió de los que ya estaban (D2). Devuelve los que no se guardaron, con su motivo: el insumo ya quedó guardado y el DUEÑO lo
  // tiene que saber (antes sólo iba a la consola y la ventana se cerraba como éxito; D3 caso 8).
  const linkSuppliers = async (rawMaterialId: string, ligar: PorLigar): Promise<{ nombre: string; motivo?: string }[]> => {
    if (!venueId) return []
    const comun = { rawMaterialId, unit: ligar.unidad, minimumQuantity: 1, effectiveFrom: new Date().toISOString() }
    const envios = [
      // D2 (Codex r1 #2): un agregado va «no tenía ninguno» (null): si alguien le puso otro mientras tanto, 409 en vez de un éxito con el
      // precio de otro.
      ...Object.entries(ligar.precios).map(([proveedor, precio]) => ({
        proveedor,
        dto: { ...comun, pricePerUnit: precio, replacesPricingId: null },
      })),
      ...ligar.cambios.map(c => ({ proveedor: c.proveedor, dto: { ...comun, pricePerUnit: c.precio, replacesPricingId: c.tarifaVista } })),
    ]
    const resultados = await Promise.allSettled(envios.map(e => supplierService.addPricing(venueId, e.proveedor, e.dto)))
    return resultados.flatMap((r, i) => {
      if (r.status !== 'rejected') return []
      // Codex r1 #6 y r2 #5: sin respuesta, o con un 5xx/504 de en medio, no sabemos si quedó: no se afirma que no se guardó. La misma
      // regla que la orden de compra.
      return [
        {
          nombre: ligar.nombres[envios[i].proveedor] ?? envios[i].proveedor,
          motivo: (r.reason as any)?.response?.data?.message,
          sinRespuesta: guardadoSinConfirmar(r.reason),
        },
      ]
    })
  }

  const avisarFallidos = (fallidos: { nombre: string; motivo?: string; sinRespuesta?: boolean }[]) => {
    for (const grupo of [fallidos.filter(f => !f.sinRespuesta), fallidos.filter(f => f.sinRespuesta)]) {
      if (grupo.length === 0) continue
      const suppliers = grupo.map(f => f.nombre).join(', ')
      toast({
        title: grupo[0].sinRespuesta
          ? t('rawMaterials.messages.supplierPriceUnknown', { suppliers })
          : t('rawMaterials.messages.supplierPriceNotSaved', { suppliers }),
        description: grupo[0].sinRespuesta
          ? t('rawMaterials.messages.supplierPriceUnknownHint')
          : // Codex r4 #5: con dos o más, cada motivo lleva su proveedor («ahora es $26» no dice de quién).
            grupo
              .filter(f => f.motivo)
              .map(f => (grupo.length > 1 ? `${f.nombre}: ${f.motivo}` : f.motivo))
              .join(' ') || t('rawMaterials.messages.supplierPriceRetry'),
        variant: 'destructive',
        duration: 15000,
      })
    }
  }

  // Scroll to the first field with an error
  const scrollToField = (fieldName: string) => {
    setTimeout(() => {
      const el = document.getElementById(fieldName)
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      el?.focus()
    }, 50)
  }

  const onSubmit = (data: CreateRawMaterialDto) => {
    // Validate minimumStock <= reorderPoint — show inline on the field
    if (data.minimumStock > data.reorderPoint) {
      setError('minimumStock', {
        type: 'validate',
        message: t('validation.minimumStockMustBeLessOrEqualToReorderPoint'),
      })
      scrollToField('minimumStock')
      return
    }

    // La calculadora llena pero sin un costo que se pueda guardar: guardar mandaría el costo de antes (Codex D1 código r3 #5).
    if (typeof calculadora === 'string') {
      scrollToField('costPerUnit')
      return
    }

    // En edición, el costo y la casilla viajan sólo si se tocaron (Codex r4 #10 y código r1 #6; Codex D1 código r3 #6): una ficha abierta
    // antes no regresa lo que otro cambió (un $4 viejo encima de un $0, o el costo de una compra recibida mientras tanto), y un insumo
    // viejo en $0 se puede renombrar.
    const tocoLaCasilla = mode === 'create' || (data.producedInHouse ?? false) !== (rawMaterial?.producedInHouse ?? false)
    const tocoElCosto = mode === 'create' || costoElegido.current
    // El IVA de compra igual (D8): se compara contra el que cargó la ficha; si otro dueño lo cambió mientras tanto, no se pisa.
    const tocoElIva = mode === 'create' || (data.ivaCompra ?? IVA_COMPRA_DE_FABRICA) !== (rawMaterial?.ivaCompra ?? IVA_COMPRA_DE_FABRICA)

    // $0 sólo si lo hacen ellos (hz:ddfcd1d0:D4): su costo ya va en la receta del producto que lo vende. El SERVIDOR lo exige igual.
    if ((tocoElCosto || tocoLaCasilla) && !(data.costPerUnit > 0) && !data.producedInHouse) {
      setError('costPerUnit', { type: 'validate', message: t('validation.costRequiresInHouse') })
      scrollToField('costPerUnit')
      return
    }

    // En edición la existencia no viaja (sólo cambia con «Ajustar Stock»): una existencia negativa, que deja una venta sin
    // existencia, tumbaba el guardado con 400 en un SERVIDOR que exige ≥ 0 (hz:fadcb147:D40).
    // La ubicación (hz:5e629f81:D4), como el IVA: sólo viaja si se tocó. Vacía la quita.
    const ubicacion = data.storageLocation?.trim() ?? ''
    const tocoLaUbicacion = ubicacion !== ((mode === 'edit' && rawMaterial?.storageLocation) || '')
    const comun = {
      storageLocation: tocoLaUbicacion ? ubicacion || null : undefined,
      gtin: data.gtin?.trim() || undefined, // Omit empty GTIN — backend Zod rejects null
      supplierIds: selectedSuppliers.map(s => s.value),
    }

    // D2: un precio tecleado que el SERVIDOR no aceptaría ($0, letras) frena el guardado ahí mismo, en su renglón.
    const precios: Record<string, number> = {}
    const cambios: CambioDePrecio[] = []
    const sinPrecio = selectedSuppliers
      .map(s => s.value)
      .filter(v => agregados.current.has(v) && !vistos[v] && precioTecleado(textoDelPrecio(v)) === 'vacio')
    // Codex r15: con el campo apagado (sin permiso) no se puede exigir un precio: se guarda el insumo y no se manda ninguno.
    if (sinPrecio.length && puedePonerPrecio) {
      setFaltaPrecio(new Set(sinPrecio))
      scrollToField(`supplier-price-${sinPrecio[0]}`)
      return
    }
    for (const { value: proveedor } of selectedSuppliers) {
      const escrito = sugerido(proveedor)
      const tecleado = tecleados[proveedor] ?? (escrito !== undefined ? { texto: escrito } : undefined)
      if (!tecleado) continue
      const precio = precioTecleado(tecleado.texto)
      if (precio === 'invalido') {
        scrollToField(`supplier-price-${proveedor}`)
        return
      }
      if (precio === 'vacio') continue
      // Codex r2 #4: si al escribir ya se veía su tarifa (lo quitó y lo volvió a elegir), es un cambio de ESA tarifa, no «sin precio»;
      // si escribió lo mismo o lo borró, no cambia nada (founder: «A»).
      if (tecleado.tarifaVista) {
        // Codex r1 #3: la misma cifra en otra unidad también es un cambio (corrige la tarifa que el reorden no usa). Codex r9 #1 y r10 #1:
        // no cambia nada sólo si la guardada sigue siendo la que él vio y el campo dice lo mismo; si otro la cambió (aunque la recarga
        // traiga la cifra que escribió), se manda con la que vio: el SERVIDOR acepta si ya es igual y contesta 409 si es otra.
        const guardado = vistos[proveedor]
        if (guardado?.id !== tecleado.tarifaVista || precio !== guardado.precio || guardado.unidad !== data.unit)
          cambios.push({ proveedor, precio, tarifaVista: tecleado.tarifaVista })
      } else if (agregados.current.has(proveedor)) precios[proveedor] = precio
      // Codex r7 #1: uno ya ligado sin tarifa a la vista (venció, o nunca tuvo) también guarda lo escrito, como «no tenía ninguno».
      else cambios.push({ proveedor, precio, tarifaVista: null })
    }
    const ligar: PorLigar = {
      sesion: sesionDeProveedores.current,
      insumo: rawMaterial?.id,
      unidad: data.unit,
      precios,
      cambios,
      nombres: Object.fromEntries(selectedSuppliers.map(s => [s.value, s.label])),
    }
    if (mode === 'create') {
      createMutation.mutate({ datos: { ...data, ...comun, avgCostPerUnit: data.costPerUnit }, ligar })
    } else {
      const { currentStock: _existencia, producedInHouse: casilla, costPerUnit, ivaCompra: iva, ...resto } = data
      updateMutation.mutate({
        datos: {
          ...resto,
          ...comun,
          ...(tocoElCosto ? { costPerUnit, avgCostPerUnit: costPerUnit } : {}),
          ...(tocoLaCasilla ? { producedInHouse: casilla } : {}),
          ...(tocoElIva ? { ivaCompra: iva } : {}),
        },
        ligar,
      })
    }
  }

  const isLoading = createMutation.isPending || updateMutation.isPending
  // Codex r6: mientras se guarda ESTA apertura, los proveedores no se cambian (lo elegido se tomó al tocar «Guardar»). Otra
  // apertura (otro insumo, o el mismo reabierto) sí puede elegir.
  const enVuelo = updateMutation.isPending ? updateMutation.variables : createMutation.isPending ? createMutation.variables : undefined
  const guardandoEsta = !!enVuelo && enVuelo.ligar.sesion === sesionDeProveedores.current

  // Section header component
  const SectionHeader = ({ icon: Icon, title }: { icon: React.ElementType; title: string }) => (
    <div className="flex items-center gap-3 mb-6">
      <div className="p-2.5 rounded-xl bg-primary/10">
        <Icon className="h-5 w-5 text-primary" />
      </div>
      <h2 className="text-lg font-semibold">{title}</h2>
    </div>
  )

  // Field with tooltip component
  const FieldLabel = ({ htmlFor, label, required, helpKey }: { htmlFor: string; label: string; required?: boolean; helpKey?: string }) => (
    <div className="flex items-center gap-2 mb-2">
      <Label htmlFor={htmlFor} className="text-sm font-medium">
        {label} {required && <span className="text-destructive">*</span>}
      </Label>
      {helpKey && (
        <TooltipProvider delayDuration={200}>
          <TapTooltip>
            <TooltipTrigger asChild>
              <Info className="h-4 w-4 text-muted-foreground cursor-help" />
            </TooltipTrigger>
            <TooltipContent className="max-w-sm bg-popover text-popover-foreground border border-border">
              <p className="text-sm">{t(helpKey)}</p>
            </TooltipContent>
          </TapTooltip>
        </TooltipProvider>
      )}
    </div>
  )

  return (
    <FullScreenModal
      open={open}
      onClose={() => onOpenChange(false)}
      title={mode === 'create' ? t('rawMaterials.add') : t('rawMaterials.edit')}
      actions={
        <Button data-tour="ingredient-dialog-save" onClick={handleSubmit(onSubmit)} disabled={isLoading} className="h-10 px-6">
          {isLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          {t('save')}
        </Button>
      }
      contentClassName="bg-muted/30"
    >
      <NoCerrarMientras guarda={guardandoEsta} sePuedeSalir />
      <form onSubmit={handleSubmit(onSubmit)} className="max-w-4xl mx-auto p-6 space-y-8">
        {/* Basic Information Section */}
        <section className="bg-card rounded-2xl border border-border/50 p-6">
          <SectionHeader icon={Package} title={t('rawMaterials.fields.name')} />

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Name */}
            <div data-tour="ingredient-dialog-name">
              <FieldLabel htmlFor="name" label={t('rawMaterials.fields.name')} required />
              <Input
                id="name"
                {...register('name', { required: true })}
                className="h-12 text-base"
                placeholder={t('rawMaterials.fields.name')}
              />
              {errors.name && <p className="text-xs text-destructive mt-1">{t('validation.required')}</p>}
            </div>

            {/* SKU */}
            <div data-tour="ingredient-dialog-sku">
              <FieldLabel htmlFor="sku" label={t('rawMaterials.fields.sku')} required helpKey="rawMaterials.fieldHelp.sku" />
              <div className="flex gap-2">
                <Input id="sku" {...register('sku', { required: true })} className="h-12 text-base flex-1" placeholder="TOM-001" />
                <TooltipProvider delayDuration={200}>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="h-12 w-12 shrink-0"
                        onClick={handleGenerateSku}
                        disabled={isGeneratingSku}
                      >
                        {isGeneratingSku ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent className="bg-popover text-popover-foreground border border-border">
                      <p className="text-sm">{t('rawMaterials.autoGenerateSkuTooltip')}</p>
                    </TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              </div>
              {errors.sku && <p className="text-xs text-destructive mt-1">{errors.sku.message || t('validation.required')}</p>}
            </div>

            {/* GTIN */}
            <div>
              <FieldLabel htmlFor="gtin" label={t('rawMaterials.fields.gtin')} helpKey="rawMaterials.fieldHelp.gtin" />
              <Input id="gtin" {...register('gtin')} className="h-12 text-base" placeholder={t('rawMaterials.fields.gtinPlaceholder')} />
              {errors.gtin && <p className="text-xs text-destructive mt-1">{errors.gtin.message}</p>}
            </div>

            {/* Category */}
            <div data-tour="ingredient-dialog-category">
              <FieldLabel htmlFor="category" label={t('rawMaterials.fields.category')} required />
              <SearchableSelect
                options={categoryOptions}
                value={selectedCategory}
                onValueChange={value => setValue('category', value as any)}
                placeholder={t('rawMaterials.selectCategory')}
                searchPlaceholder={t('rawMaterials.searchCategory')}
                emptyMessage={t('rawMaterials.noCategoryFound')}
                size="lg"
              />
            </div>

            {/* Unit */}
            <div data-tour="ingredient-dialog-unit">
              <FieldLabel htmlFor="unit" label={t('rawMaterials.fields.unit')} required helpKey="rawMaterials.fieldHelp.unit" />
              <SearchableSelect
                options={unitOptions}
                value={selectedUnit}
                onValueChange={value => setValue('unit', value as any)}
                placeholder={t('rawMaterials.selectUnit')}
                searchPlaceholder={t('rawMaterials.searchUnit')}
                emptyMessage={t('rawMaterials.noUnitFound')}
                size="lg"
                disabled={mode === 'edit'}
              />
              {/* hz:fadcb147:D40 (founder, 5-dic): la unidad se elige al crear y ya no se cambia; cambiarla no convertiría lo
                  registrado (5 kg leídos como 5 g). El SERVIDOR contesta 409 UNIDAD_FIJA si llega otra. */}
              <p className="text-xs text-muted-foreground mt-1">
                {t(mode === 'edit' ? 'rawMaterials.fieldHelp.unitLocked' : 'rawMaterials.fieldHelp.unitChooseCarefully')}
              </p>
            </div>

            {/* Ubicación en almacén (CEDIS). Un SERVIDOR que todavía no la guarda no la manda: el campo no sale. */}
            {(mode === 'create' || rawMaterial?.storageLocation !== undefined) && (
              <div data-tour="ingredient-dialog-storage-location">
                <FieldLabel htmlFor="storageLocation" label={t('rawMaterials.fields.storageLocation')} helpKey="rawMaterials.fieldHelp.storageLocation" />
                <Input id="storageLocation" maxLength={40} {...register('storageLocation')} className="h-12 text-base" placeholder="A1-P2" />
              </div>
            )}
          </div>
        </section>

        {/* Suppliers Section */}
        <section className="bg-card rounded-2xl border border-border/50 p-6">
          <SectionHeader icon={Truck} title={t('rawMaterials.fields.suppliers')} />
          <MultiSelectCombobox
            options={supplierOptions}
            selected={selectedSuppliers}
            onChange={elegirProveedores}
            disabled={guardandoEsta || !puedePonerPrecio} // r8 #1: ligar a un proveedor ES ponerle precio (r5 #5)
            placeholder={t('rawMaterials.fields.suppliersPlaceholder')}
            emptyText={t('rawMaterials.fields.noSuppliersFound')}
            isLoading={isSuppliersLoading}
          />
          <p className="text-xs text-muted-foreground mt-2">{t('rawMaterials.fields.suppliersHint')}</p>
          {/* D2: el precio de compra de CADA proveedor (el que usa el reorden automático), por unidad del insumo. Guardarlo pide el permiso
              de crear en inventario, como la ruta del SERVIDOR: sin él se ve y no se edita (Codex r1 #12). */}
          {!veCostos && <p className="text-xs text-muted-foreground mt-1">{t('costosOcultos.proveedores')}</p>}
          {veCostos && selectedSuppliers.length > 0 && (
            <div className="mt-4 space-y-3" data-tour="ingredient-dialog-supplier-prices">
              {selectedSuppliers.map(({ value: proveedor, label }) => {
                const texto = textoDelPrecio(proveedor)
                const malo = !!tecleados[proveedor] && precioTecleado(texto) === 'invalido' // r4 #1: el rojo, sólo en lo tecleado (es lo que frena)
                const visto = vistos[proveedor]
                // Vacío con tarifa = se queda la que tiene: la enseña de fondo, en su unidad, y el aviso si es otra.
                const otraUnidad = !!visto && visto.unidad !== selectedUnit && (!tecleados[proveedor] || precioTecleado(texto) === 'vacio')
                return (
                  <div key={proveedor} className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-4">
                    <Label htmlFor={`supplier-price-${proveedor}`} className="text-sm font-medium sm:w-1/3 truncate">
                      {label}
                    </Label>
                    <div className="flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-muted-foreground">$</span>
                        <Input
                          id={`supplier-price-${proveedor}`}
                          type="number"
                          inputMode="decimal"
                          step="any"
                          min="0"
                          className="h-12 text-base"
                          value={texto}
                          placeholder={
                            visto
                              ? String(visto.precio)
                              : agregados.current.has(proveedor) && !cargandoTarifas && puedePonerPrecio
                                ? t('rawMaterials.fields.supplierPricePlaceholder')
                                : undefined
                          }
                          disabled={guardandoEsta || !puedePonerPrecio || cargandoTarifas}
                          aria-invalid={malo}
                          onChange={e => teclearPrecio(proveedor, e.target.value)}
                        />
                        <span className="text-sm text-muted-foreground whitespace-nowrap">
                          {t('rawMaterials.fields.supplierPricePerUnit', {
                            unit: t(`units.${otraUnidad ? visto.unidad : selectedUnit}_abbr`, {
                              defaultValue: otraUnidad ? visto.unidad : selectedUnit,
                            }),
                          })}
                        </span>
                      </div>
                      {malo && <p className="text-xs text-destructive mt-1">{t('rawMaterials.validation.supplierPricePositive')}</p>}
                      {!malo && faltaPrecio.has(proveedor) && precioTecleado(texto) === 'vacio' && (
                        <p className="text-xs text-destructive mt-1">{t('rawMaterials.validation.supplierPriceRequired')}</p>
                      )}
                      {otraUnidad && (
                        <p className="text-xs text-muted-foreground mt-1">{t('rawMaterials.fields.supplierPriceOtherUnit')}</p>
                      )}
                    </div>
                  </div>
                )
              })}
              <p className="text-xs text-muted-foreground">
                {t(puedePonerPrecio ? 'rawMaterials.fields.supplierPricesHint' : 'rawMaterials.fields.supplierPriceNoPermission')}
              </p>
            </div>
          )}
        </section>

        {/* Stock Levels Section */}
        <section className="bg-card rounded-2xl border border-border/50 p-6" data-tour="ingredient-dialog-stock">
          <SectionHeader icon={BarChart3} title={t('rawMaterials.fields.currentStock')} />

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
            {/* Current Stock — IMPORTANT: read-only in edit mode to prevent stock changes
               that bypass FIFO batch tracking. Stock must be changed via "Adjust Stock". */}
            <div>
              <FieldLabel
                htmlFor="currentStock"
                label={t('rawMaterials.fields.currentStock')}
                required={mode === 'create'}
                helpKey="rawMaterials.fieldHelp.currentStock"
              />
              <Input
                id="currentStock"
                type="number"
                step="0.01"
                {...register('currentStock', { required: mode === 'create', valueAsNumber: true })}
                className={`h-12 text-base ${mode === 'edit' ? 'bg-muted cursor-not-allowed opacity-70' : ''}`}
                placeholder="0"
                disabled={mode === 'edit'}
              />
              {mode === 'edit' && (
                <p className="text-xs text-amber-600 dark:text-amber-400 mt-1">{t('rawMaterials.fieldHelp.currentStockReadonly')}</p>
              )}
              {errors.currentStock && <p className="text-xs text-destructive mt-1">{t('validation.required')}</p>}
            </div>

            {/* Minimum Stock */}
            <div>
              <FieldLabel
                htmlFor="minimumStock"
                label={t('rawMaterials.fields.minimumStock')}
                required
                helpKey="rawMaterials.fieldHelp.minimumStock"
              />
              <Input
                id="minimumStock"
                type="number"
                step="0.01"
                {...register('minimumStock', { required: true, valueAsNumber: true })}
                className="h-12 text-base"
                placeholder="0"
              />
              {errors.minimumStock && (
                <p className="text-xs text-destructive mt-1">{errors.minimumStock.message || t('validation.required')}</p>
              )}
            </div>

            {/* Reorder Point */}
            <div>
              <FieldLabel
                htmlFor="reorderPoint"
                label={t('rawMaterials.fields.reorderPoint')}
                required
                helpKey="rawMaterials.fieldHelp.reorderPoint"
              />
              <Input
                id="reorderPoint"
                type="number"
                step="0.01"
                {...register('reorderPoint', { required: true, valueAsNumber: true })}
                className="h-12 text-base"
                placeholder="0"
              />
              {errors.reorderPoint && <p className="text-xs text-destructive mt-1">{t('validation.required')}</p>}
            </div>

            {/* Notify on Low Stock */}
            <div className="flex items-start gap-3 col-span-full">
              <Checkbox
                id="notifyOnLowStock"
                checked={watch('notifyOnLowStock') ?? true}
                onCheckedChange={(checked: boolean) => setValue('notifyOnLowStock', checked)}
              />
              <div className="space-y-1">
                <Label htmlFor="notifyOnLowStock" className="text-sm font-medium cursor-pointer">
                  {t('rawMaterials.fields.notifyOnLowStock')}
                </Label>
                <p className="text-xs text-muted-foreground">{t('rawMaterials.fieldHelp.notifyOnLowStock')}</p>
              </div>
            </div>

            {/* Maximum Stock */}
            <div>
              <FieldLabel
                htmlFor="maximumStock"
                label={t('rawMaterials.fields.maximumStock')}
                helpKey="rawMaterials.fieldHelp.maximumStock"
              />
              <Input
                id="maximumStock"
                type="number"
                step="0.01"
                {...register('maximumStock', { valueAsNumber: true })}
                className="h-12 text-base"
                placeholder={t('rawMaterials.fields.maximumStock')}
              />
            </div>
          </div>
        </section>

        {/* Cost Section */}
        <section className="bg-card rounded-2xl border border-border/50 p-6">
          <SectionHeader icon={DollarSign} title={t(veCostos ? 'rawMaterials.costCalculator.sectionTitle' : 'rawMaterials.ivaCompra.label')} />

          {/* Cost calculator — guided steps (hidden in manual mode) */}
          {veCostos && PURCHASE_UNIT_OPTIONS[selectedUnit] && !manualCostMode && (
            <div className="p-5 rounded-xl border border-border/50 bg-muted/30 space-y-4">
              <p className="text-xs text-muted-foreground">{t('rawMaterials.costCalculator.hint')}</p>
              <div className="grid grid-cols-[1fr_1fr_auto] gap-4 items-end">
                {/* Step 1: How much did you pay? */}
                <div>
                  <div className="flex items-center gap-2 mb-2">
                    <span className="flex items-center justify-center h-5 w-5 rounded-full bg-primary/15 text-primary text-[11px] font-bold shrink-0">
                      1
                    </span>
                    <Label className="text-sm font-medium">{t('rawMaterials.costCalculator.pricePaid')}</Label>
                  </div>
                  <div className="relative">
                    <span className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground text-base">$</span>
                    <Input
                      type="number"
                      step="0.01"
                      value={purchasePrice}
                      onChange={e => setPurchasePrice(e.target.value)}
                      className="h-12 text-base pl-8"
                      placeholder="Ej: 203.57"
                    />
                  </div>
                </div>

                {/* Step 2: How much did you buy? */}
                <div>
                  <div className="flex items-center gap-2 mb-2">
                    <span className="flex items-center justify-center h-5 w-5 rounded-full bg-primary/15 text-primary text-[11px] font-bold shrink-0">
                      2
                    </span>
                    <Label className="text-sm font-medium">{t('rawMaterials.costCalculator.quantity')}</Label>
                  </div>
                  <Input
                    type="number"
                    step="0.01"
                    value={purchaseQty}
                    onChange={e => setPurchaseQty(e.target.value)}
                    className="h-12 text-base"
                    placeholder="Ej: 908"
                  />
                </div>

                {/* Step 3: Unit selector as badges */}
                <div>
                  <div className="flex items-center gap-2 mb-2">
                    <span className="flex items-center justify-center h-5 w-5 rounded-full bg-primary/15 text-primary text-[11px] font-bold shrink-0">
                      3
                    </span>
                    <Label className="text-sm font-medium">{t('rawMaterials.costCalculator.unit')}</Label>
                  </div>
                  <div className="flex gap-2">
                    {PURCHASE_UNIT_OPTIONS[selectedUnit]?.map(opt => (
                      <button
                        key={opt.label}
                        type="button"
                        onClick={() => setPurchaseUnit(opt.label)}
                        className={`h-10 min-w-10 px-3 rounded-lg text-sm font-medium transition-colors border ${
                          purchaseUnit === opt.label
                            ? 'bg-primary text-primary-foreground border-primary'
                            : 'bg-transparent text-muted-foreground border-input hover:text-foreground hover:border-foreground/30'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Cost Per Unit */}
          {veCostos && (() => {
            const calculatorActive = calculadora !== null
            const aplicado = typeof calculadora === 'number'
            const unitAbbr = selectedUnit ? t(`units.${selectedUnit}_abbr`, { defaultValue: selectedUnit?.toLowerCase() }) : ''
            return (
              <div className="mt-5" data-tour="ingredient-dialog-cost">
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-2">
                    <FieldLabel
                      htmlFor="costPerUnit"
                      label={t('rawMaterials.fields.costPerUnit')}
                      required
                      helpKey="rawMaterials.fieldHelp.costPerUnit"
                    />
                    {aplicado && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-primary bg-primary/10 px-2 py-0.5 rounded-full -mt-1.5">
                        <Sparkles className="h-3 w-3" />
                        {t('rawMaterials.costCalculator.applied')}
                      </span>
                    )}
                  </div>
                  {calculatorActive && (
                    <button
                      type="button"
                      onClick={() => {
                        setManualCostMode(true)
                        setPurchasePrice('')
                        setPurchaseQty('')
                      }}
                      className="text-xs px-3 py-1 rounded-full border border-input text-muted-foreground hover:text-foreground hover:border-foreground/30 transition-colors"
                    >
                      {t('rawMaterials.costCalculator.manualEdit')}
                    </button>
                  )}
                  {manualCostMode && PURCHASE_UNIT_OPTIONS[selectedUnit] && (
                    <button
                      type="button"
                      onClick={() => setManualCostMode(false)}
                      className="text-xs px-3 py-1 rounded-full border border-primary/50 text-primary hover:bg-primary/10 transition-colors"
                    >
                      {t('rawMaterials.costCalculator.useCalculator')}
                    </button>
                  )}
                </div>
                <div className="relative">
                  <span className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground text-base">$</span>
                  <Input
                    id="costPerUnit"
                    type="number"
                    step="any"
                    {...register('costPerUnit', {
                      required: true,
                      valueAsNumber: true,
                      onChange: () => (costoElegido.current = true),
                    })}
                    readOnly={calculatorActive}
                    className={`h-12 text-base pl-8 ${unitAbbr ? 'pr-16' : ''} ${
                      calculatorActive ? 'border-primary/50 ring-1 ring-primary/20 bg-primary/5 text-foreground font-semibold' : ''
                    }`}
                    placeholder="0.00"
                  />
                  {unitAbbr && (
                    <span className="absolute right-4 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">/ {unitAbbr}</span>
                  )}
                </div>
                {typeof calculadora === 'string' && (
                  <p className="text-xs text-destructive mt-1" role="alert">
                    {t(`rawMaterials.costCalculator.${calculadora}`)}
                  </p>
                )}
                {errors.costPerUnit && (
                  <p className="text-xs text-destructive mt-1">{errors.costPerUnit.message || t('validation.required')}</p>
                )}
                {/* Sanity check for unit confusion: $X/g > $1 almost always means
                    the user meant $X/kg. Same for ml vs liter. Surfaces the bug
                    that took us all day to track down (Dátiles $224.20/g). El ejemplo va con los 8 decimales que se
                    guardan (hz:ca369b5a:D1): con 4, $5.49/kg decía $0.0055/g y quien lo copiaba quedaba 0.2 % arriba. */}
                {(() => {
                  const cost = Number(watch('costPerUnit') || 0)
                  if (cost <= 1) return null
                  const isPerGram = selectedUnit === 'GRAM'
                  const isPerMl = selectedUnit === 'MILLILITER'
                  if (!isPerGram && !isPerMl) return null
                  const bigUnit = isPerGram ? 'kilogramo' : 'litro'
                  const bigUnitTotal = (cost * 1000).toLocaleString(undefined, { maximumFractionDigits: 2 })
                  const smallUnit = isPerGram ? 'gramo' : 'mililitro'
                  return (
                    <div className="mt-2 rounded-md border border-amber-300 dark:border-amber-900/50 bg-amber-50/50 dark:bg-amber-950/20 px-3 py-2">
                      <p className="text-xs text-amber-800 dark:text-amber-300">
                        <strong>¿Estás seguro?</strong> ${cost.toFixed(2)} por {smallUnit} = ${bigUnitTotal} por {bigUnit}. Si lo compras
                        por {bigUnit}, divide entre 1000 (ej: ${cost.toFixed(2)}/kg → ${Number((cost / 1000).toFixed(8))}/g).
                      </p>
                    </div>
                  )
                })()}
              </div>
            )
          })()}

          {/* «Lo hacemos aquí» (hz:ddfcd1d0:D4): la pieza que preparan ellos y va dentro de otra receta */}
          {veCostos && <div className="mt-5 flex items-start gap-3 rounded-lg border border-input p-4" data-tour="ingredient-dialog-produced-in-house">
            <Checkbox
              id="producedInHouse"
              checked={producedInHouse}
              onCheckedChange={checked => setValue('producedInHouse', checked === true)}
              className="mt-0.5"
            />
            <div>
              <Label htmlFor="producedInHouse" className="cursor-pointer text-base font-medium">
                {t('rawMaterials.fields.producedInHouse')}
              </Label>
              <p className="text-xs text-muted-foreground mt-0.5">{t('rawMaterials.fieldHelp.producedInHouse')}</p>
            </div>
          </div>}

          {/* «IVA de compra» (D8): con él la orden de compra estima el IVA de cada renglón; el real es el de la factura */}
          <div className="mt-5" data-tour="ingredient-dialog-iva-compra">
            {veCostos && <FieldLabel htmlFor="ivaCompra" label={t('rawMaterials.ivaCompra.label')} />}
            <SearchableSelect
              options={ivaCompraOptions}
              value={ivaCompra}
              onValueChange={value => setValue('ivaCompra', value as IvaCompra)}
              size="lg"
            />
            <p className="text-xs text-muted-foreground mt-1">{t('rawMaterials.ivaCompra.help')}</p>
          </div>
        </section>

        {/* Perishable Section */}
        <section className="bg-card rounded-2xl border border-border/50 p-6">
          <SectionHeader icon={Timer} title={t('rawMaterials.fields.perishable')} />

          <div className="flex items-start gap-6">
            <div className="flex items-center gap-3 flex-1">
              <Checkbox
                id="perishable"
                checked={perishable}
                onCheckedChange={checked => setValue('perishable', checked as boolean)}
                className="h-5 w-5 mt-0.5"
              />
              <div className="flex-1">
                <Label htmlFor="perishable" className="cursor-pointer text-base font-medium">
                  {t('rawMaterials.fields.perishable')}
                </Label>
                <p className="text-xs text-muted-foreground mt-0.5">{t('rawMaterials.fieldHelp.perishable')}</p>
              </div>
            </div>

            {perishable && (
              <div className="w-48 shrink-0">
                <FieldLabel htmlFor="shelfLifeDays" label={t('rawMaterials.fields.shelfLifeDays')} required />
                <Input
                  id="shelfLifeDays"
                  type="number"
                  {...register('shelfLifeDays', { valueAsNumber: true, required: perishable })}
                  className="h-12 text-base"
                  placeholder="7"
                />
                {errors.shelfLifeDays && <p className="text-xs text-destructive mt-1">{t('validation.required')}</p>}
              </div>
            )}
          </div>
        </section>

        {/* Description Section */}
        <section className="bg-card rounded-2xl border border-border/50 p-6">
          <SectionHeader icon={FileText} title={t('rawMaterials.fields.description')} />

          <div>
            <Textarea
              id="description"
              rows={4}
              {...register('description')}
              className="text-base resize-none"
              placeholder={t('rawMaterials.fields.description')}
            />
          </div>
        </section>

        {/* Presentaciones de compra/salida — sólo al editar: necesita un insumo ya
            creado, y se guardan por su cuenta (endpoint propio, replace-all). */}
        {mode === 'edit' && rawMaterial?.id && venueId && (
          <RawMaterialPresentationsSection
            key={rawMaterial.id}
            venueId={venueId}
            rawMaterialId={rawMaterial.id}
            baseUnit={selectedUnit}
            canEdit={can('inventory:update')}
            conPrecio={rawMaterial.storageLocation !== undefined}
          />
        )}

        {/* Bottom padding for scroll */}
        <div className="h-8" />
      </form>
    </FullScreenModal>
  )
}
