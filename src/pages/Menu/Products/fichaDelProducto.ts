/**
 * Qué cambió esta persona en la ficha del producto (hz:2cf27d4c:D3). Puro: sin React ni red.
 *
 * Antes «Guardar» mandaba la ficha completa y regresaba el precio que otra persona acababa de cambiar. Ahora todo se compara con UN punto
 * de partida, `base`: lo último que el SERVIDOR enseñó o confirmó.
 */
import type { Option } from '@/components/multi-selector'
import { sinCamposDelPadre } from '@/features/product-variants/families'
import { limpiarMarca } from './marcaDelProducto'

export interface FichaDelProducto {
  sku: string
  gtin: string
  name: string
  description: string
  brand: string
  allergens: string[]
  tags: string[]
  price: string
  type: string
  categoryId: string
  modifierGroups: Option[]
  allowCreditRedemption: boolean
  requireCreditForBooking: boolean
  soldByWeight: boolean
  upsellEnabled: boolean
  ivaTratamiento: string | null
  /** Un solo dato: si se llevan existencias y cómo. */
  inventario: { trackInventory: boolean; inventoryMethod: 'QUANTITY' | 'RECIPE' | null }
  unit: string
  costPerUnit: string
  // Sólo se ven: la ficha no los guarda.
  imageUrl: string
  currentStock: string
  reorderPoint: string
}
type Campo = keyof FichaDelProducto

export const FICHA_VACIA: FichaDelProducto = {
  sku: '',
  gtin: '',
  name: '',
  description: '',
  brand: '',
  allergens: [],
  tags: [],
  price: '',
  type: 'REGULAR',
  categoryId: '',
  modifierGroups: [],
  allowCreditRedemption: true,
  requireCreditForBooking: false,
  soldByWeight: false,
  upsellEnabled: false,
  ivaTratamiento: null,
  inventario: { trackInventory: false, inventoryMethod: null },
  unit: '',
  costPerUnit: '',
  imageUrl: '',
  currentStock: '',
  reorderPoint: '10',
}
const SOLO_SE_VEN: Campo[] = ['imageUrl', 'currentStock', 'reorderPoint']

/** Lo que contesta el SERVIDOR, con la forma del formulario. */
export const fichaDe = (data: any): FichaDelProducto => ({
  sku: data.sku || '',
  gtin: data.gtin || '',
  name: data.name || '',
  description: data.description || '',
  brand: data.brand || '',
  allergens: data.allergens ?? [],
  tags: data.tags ?? [],
  price: (data.price ?? '').toString(),
  type: data.type || 'REGULAR',
  categoryId: data.categoryId ?? data.category?.id ?? '',
  // `groupId` es el grupo; `id` es sólo su vínculo con el producto.
  modifierGroups: (Array.isArray(data.modifierGroups) ? data.modifierGroups : [])
    .map((mg: any) => ({ label: mg?.group?.name || mg?.name || '', value: mg?.groupId || mg?.group?.id, disabled: false }))
    .filter((o: Option) => o.value),
  allowCreditRedemption: data.allowCreditRedemption ?? true,
  requireCreditForBooking: data.requireCreditForBooking ?? false,
  soldByWeight: data.soldByWeight ?? false,
  upsellEnabled: data.upsellEnabled ?? false,
  ivaTratamiento: data.ivaTratamiento ?? null,
  inventario: { trackInventory: data.trackInventory || false, inventoryMethod: data.inventoryMethod || null },
  unit: data.unit || '',
  costPerUnit: data.cost?.toString() || '',
  imageUrl: data.imageUrl || '',
  currentStock: data.inventory?.currentStock?.toString() || '',
  reorderPoint: data.inventory?.minimumStock?.toString() || '10',
})

/** Vacío o en cero = sin costo. Un negativo viaja y lo rechaza el SERVIDOR: aquí borraría el que tenía sin decirlo. */
export const costoDe = (escrito: string) => Number(escrito) || null
export const porCantidad = ({ inventario }: FichaDelProducto) => inventario.trackInventory && inventario.inventoryMethod === 'QUANTITY'

/** El dato tal como viaja. Así también se compara: «250» y «250.00» son el mismo precio. Vacío = `null` = borrar (hz:e8c8a280:D1). */
function comoViaja(f: FichaDelProducto, campo: Campo): unknown {
  switch (campo) {
    case 'price':
      return Number(f.price)
    case 'costPerUnit':
      return costoDe(f.costPerUnit)
    case 'brand':
      return limpiarMarca(f.brand)
    case 'description':
    case 'gtin':
    case 'unit':
      return f[campo] || null
    case 'modifierGroups':
      return f.modifierGroups.map(o => o.value)
    default:
      return f[campo]
  }
}

const igual = (a: FichaDelProducto, b: FichaDelProducto, campo: Campo) =>
  JSON.stringify(comoViaja(a, campo)) === JSON.stringify(comoViaja(b, campo))

/** `enDuda`: lo de un guardado que no ha contestado o no se supo si entró. Sigue siendo de esta persona aunque se vea igual que `base`. */
const tocados = (base: FichaDelProducto, enPantalla: FichaDelProducto, enDuda: string[]) =>
  (Object.keys(FICHA_VACIA) as Campo[]).filter(c => enDuda.includes(c) || (!SOLO_SE_VEN.includes(c) && !igual(base, enPantalla, c)))

/** Lo que manda «Guardar» (`cuerpo`), y esos mismos campos como quedan en la ficha para adelantar `base` cuando el SERVIDOR confirme. */
export function cambiosDeLaFicha(base: FichaDelProducto, enPantalla: FichaDelProducto, enDuda: string[] = []) {
  const cuerpo: Record<string, unknown> = {}
  const guardado: Record<string, unknown> = {}
  const { trackInventory, inventoryMethod } = enPantalla.inventario
  const cambian = tocados(base, enPantalla, enDuda)
  for (const campo of cambian) {
    if (campo === 'inventario') Object.assign(cuerpo, { trackInventory, inventoryMethod: trackInventory ? inventoryMethod : null })
    else if (campo === 'unit') {
      if (!trackInventory || enPantalla.soldByWeight) continue // sin inventario no se ve; por peso siempre es kilo
      cuerpo.unit = comoViaja(enPantalla, campo)
    } else if (campo === 'costPerUnit') {
      if (!porCantidad(enPantalla)) continue // no se ve
      cuerpo.cost = comoViaja(enPantalla, campo)
    } else cuerpo[campo === 'modifierGroups' ? 'modifierGroupIds' : campo] = comoViaja(enPantalla, campo)
    guardado[campo] = enPantalla[campo]
  }
  if (cambian.includes('soldByWeight')) {
    if (enPantalla.soldByWeight) cuerpo.unit = 'KILOGRAM'
    // hz:7dc9092c:D19 y hz:fadcb147:D29: pieza ↔ kilo pide el costo otra vez y viaja aunque sea el mismo número; sin él, el SERVIDOR lo vacía.
    const costo = costoDe(enPantalla.costPerUnit)
    if (porCantidad(enPantalla) && costo !== null) cuerpo.cost = costo
    // El precio que esta persona vio al cambiarla también va, aunque sea el mismo número: es el de la pieza o el del kilo.
    cuerpo.price = comoViaja(enPantalla, 'price')
    Object.assign(guardado, { price: enPantalla.price, costPerUnit: enPantalla.costPerUnit })
  }
  // Cómo se vendía cuando esta persona lo vio: si otro ya lo cambió, el SERVIDOR no guarda $25 por pieza como $25 por kilo.
  if (['price', 'cost', 'unit'].some(c => c in cuerpo) && !enDuda.includes('soldByWeight')) cuerpo.expectedSoldByWeight = base.soldByWeight
  return { cuerpo, guardado: guardado as Partial<FichaDelProducto> }
}

/**
 * Llegó una lectura con la ficha abierta: lo que esta persona cambió se queda y lo demás toma el valor nuevo. Si ahora es una variante, los
 * datos del padre son siempre los leídos (ahí no se editan).
 */
export function mezclarLectura(
  base: FichaDelProducto,
  enPantalla: FichaDelProducto,
  leida: FichaDelProducto,
  esVariante: boolean,
  enDuda: string[] = [],
): FichaDelProducto {
  const mios = new Set<Campo>(tocados(base, enPantalla, enDuda))
  // El precio, el costo y la unidad son de una forma de venta: si otra persona la cambió, valen los suyos; si fue ésta, los que tiene en pantalla.
  if (leida.soldByWeight !== base.soldByWeight && !enDuda.includes('soldByWeight'))
    ['price', 'costPerUnit', 'unit'].forEach(c => mios.delete(c as Campo))
  else if (mios.has('soldByWeight')) mios.add('price').add('costPerUnit')
  // «250.» a medio escribir equivale al 250 leído: no se reescribe.
  for (const c of Object.keys(FICHA_VACIA) as Campo[]) if (typeof leida[c] === 'string' && igual(leida, enPantalla, c)) mios.add(c)
  const suyo: Partial<FichaDelProducto> = Object.fromEntries([...mios].map(c => [c, enPantalla[c]]))
  if (esVariante) delete suyo.modifierGroups // en el formulario, `modifierGroupIds` se llama así
  return { ...leida, ...(esVariante ? sinCamposDelPadre(suyo) : suyo) }
}
