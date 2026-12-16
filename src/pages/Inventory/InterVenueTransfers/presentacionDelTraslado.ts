import type { CantidadCapturada, CreateInterVenueTransferInput, InterVenueTransferItem } from '@/services/interVenueTransfer.service'
import type { RawMaterialPresentation } from '@/services/inventory.service'

/**
 * Surtir en caja, cono o kilo (CEDIS fase 2, hz:5e629f81:D4). El panel manda lo que la persona contó («3 cajas») y el SERVIDOR hace la
 * cuenta: aquí sólo se multiplica para ENSEÑAR cuánto es en la unidad del insumo.
 */

/** «Surtir en» la unidad del insumo (kilos, piezas), elegida a propósito. */
export const EN_LA_UNIDAD = '__unidad__'

/**
 * 3 × 21.96 = 65.88, como lo cuenta el SERVIDOR: con 3 decimales y sobre el acumulado. `yaIban` son las que ya entraron de ese renglón: la
 * segunda caja de 21.9605 suma 21.960 y no 21.961. `toPrecision` quita el ruido del flotante. Sólo para enseñarlo, nunca para mandarlo.
 */
export function enLaUnidad(cantidad: number, factor: number, yaIban = 0) {
  const milesimas = (cuantas: number) => Math.round(Number((cuantas * factor * 1000).toPrecision(15)))
  return (milesimas(yaIban + cantidad) - milesimas(yaIban)) / 1000
}

/** Las presentaciones en que se puede surtir. Las de un SERVIDOR que todavía no sabe surtir en presentación vienen sin `transferPrice`. */
export const paraSurtir = (presentaciones: RawMaterialPresentation[] | undefined) =>
  (presentaciones ?? []).filter(p => p.transferPrice !== undefined)

type RenglonDelAlta = {
  sourceRawMaterialId: string
  destinationRawMaterialId: string
  quantity: number
  presentationName?: string
  /** La equivalencia y el precio que la persona vio AL ELEGIR: si el catálogo se refresca con la ventana abierta, no cambian solos. */
  presentationFactor?: number
  presentationPrice?: number | null
  destinationArea?: string
  notes?: string
}

const precioDe = (p: RawMaterialPresentation) => (p.transferPrice == null ? null : Number(p.transferPrice))

/** Lo que se guarda en el renglón al elegir en qué se surte. */
export function alElegir(nombre: string, presentaciones: RawMaterialPresentation[]) {
  const vista = presentaciones.find(p => p.name === nombre)
  return { presentationFactor: vista && Number(vista.factorToBase), presentationPrice: vista && precioDe(vista) }
}

/** La presentación elegida ya no es la que se vio (otra equivalencia, otro precio, o la quitaron): hay que volver a elegirla. */
export function cambioLoElegido(item: Partial<RenglonDelAlta>, presentaciones: RawMaterialPresentation[] | undefined): boolean {
  if (!item.presentationName || item.presentationName === EN_LA_UNIDAD || !presentaciones) return false
  const hoy = presentaciones.find(p => p.name === item.presentationName)
  return !hoy || Number(hoy.factorToBase) !== item.presentationFactor || precioDe(hoy) !== item.presentationPrice
}

/**
 * Lo que se manda de un renglón. Si la presentación elegida ya no está (alguien la quitó con la ventana abierta), se manda igual y el
 * SERVIDOR lo rechaza: caer a kilos convertiría «3 cajas» en «3 kg» sin avisar.
 */
export function renglonDelAlta(item: RenglonDelAlta): CreateInterVenueTransferInput['items'][number] {
  const comun = {
    sourceRawMaterialId: item.sourceRawMaterialId,
    destinationRawMaterialId: item.destinationRawMaterialId,
    destinationArea: item.destinationArea?.trim() || undefined,
    notes: item.notes || undefined,
  }
  if (!item.presentationName || item.presentationName === EN_LA_UNIDAD) return { ...comun, quantity: item.quantity }
  // Lo que la persona vio va de testigo: si la equivalencia o el precio ya cambiaron, el SERVIDOR avisa y no crea el traslado.
  return {
    ...comun,
    presentationName: item.presentationName,
    presentationQuantity: item.quantity,
    presentationFactor: item.presentationFactor,
    presentationPrice: item.presentationPrice,
  }
}

/**
 * Cuántas presentaciones hay por despachar o por recibir, o `null` si ese renglón sólo se puede contar en la unidad del insumo (no lleva
 * presentación, o lo que falta no es un número exacto: 20 kg no son «0.911 cajas»).
 */
export function presentacionesDisponibles(kind: 'dispatch' | 'receive' | 'variance', item: InterVenueTransferItem): number | null {
  const cuantas = kind === 'dispatch' ? item.presentationQuantityRequested : kind === 'receive' ? item.presentationQuantityPending : null
  return cuantas == null ? null : Number(cuantas)
}

export const cantidadCapturada = (item: { quantity?: number; enPresentacion?: boolean }): CantidadCapturada =>
  item.enPresentacion ? { presentationQuantity: item.quantity } : { quantity: item.quantity }

/**
 * Cuántas presentaciones son esos kilos en la tabla del detalle, o `null` si no cuadran (una parte se recibió en kilos desde la tablet):
 * entonces la tabla dice sólo los kilos.
 */
export function presentacionesQueCuadran(item: InterVenueTransferItem, cuantas: string | null | undefined, base: string): number | null {
  if (cuantas == null || !item.presentationFactor) return null
  return Math.abs(enLaUnidad(Number(cuantas), Number(item.presentationFactor)) - Number(base)) < 0.0015 ? Number(cuantas) : null
}
