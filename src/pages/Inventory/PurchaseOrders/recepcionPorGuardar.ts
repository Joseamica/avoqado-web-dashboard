import { nombreDelRenglon, PurchaseOrderItemStatus, type PurchaseOrderItem } from '@/services/purchaseOrder.service'

type EstadoLocal = 'damaged' | 'not_processed' | null | undefined
export type Visto = { quantityReceived: number; receiveStatus: PurchaseOrderItemStatus }

/** Lo que el panel pinta de un renglón (lo guardado en el SERVIDOR). */
export const vistoDe = (item: PurchaseOrderItem): Visto => ({
  quantityReceived: Number(item.quantityReceived || 0),
  receiveStatus: item.receiveStatus,
})

const estadoLocalDe = (estado: PurchaseOrderItemStatus): EstadoLocal =>
  estado === PurchaseOrderItemStatus.DAMAGED ? 'damaged' : estado === PurchaseOrderItemStatus.NOT_PROCESSED ? 'not_processed' : null

/**
 * Lo que «Guardar» manda de la recepción (hz:a66e7173:D14): sólo los renglones que el usuario cambió respecto a lo guardado,
 * cada uno con lo que el panel pintaba cuando empezó a cambiarlo (`vistos`; si no hay, lo de ahora). Con eso el SERVIDOR sabe
 * si alguien escribió el renglón mientras tanto y no lo pisa.
 */
export function renglonesPorGuardar(
  items: PurchaseOrderItem[],
  cantidades: Record<string, number>,
  estados: Record<string, EstadoLocal>,
  vistos: Record<string, Visto>,
) {
  return items.flatMap(item => {
    const guardado = vistoDe(item)
    const cantidad = cantidades[item.id] ?? guardado.quantityReceived
    const estado = estados[item.id] ?? null
    // Juzgado por lo que el usuario tocó, no por cómo se traduce: un renglón «Recibido 0.000» intacto no viaja (Codex r1 #4).
    if (cantidad === guardado.quantityReceived && estado === (estadoLocalDe(item.receiveStatus) ?? null)) return []
    const [receiveStatus, quantityReceived] =
      estado === 'damaged'
        ? [PurchaseOrderItemStatus.DAMAGED, 0]
        : estado === 'not_processed'
          ? [PurchaseOrderItemStatus.NOT_PROCESSED, 0]
          : cantidad > 0
            ? [PurchaseOrderItemStatus.RECEIVED, cantidad]
            : [PurchaseOrderItemStatus.PENDING, 0]
    const visto = vistos[item.id] ?? guardado
    return [
      {
        itemId: item.id,
        nombre: nombreDelRenglon(item),
        cuerpo: { receiveStatus, quantityReceived, quantityReceivedVisto: visto.quantityReceived, receiveStatusVisto: visto.receiveStatus },
      },
    ]
  })
}
