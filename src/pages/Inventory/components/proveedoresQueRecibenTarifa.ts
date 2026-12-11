/**
 * hz:e0204fcf:D3 · Al guardar un insumo, ¿a qué proveedores se les da de alta una tarifa nueva «desde ahora»?
 * Antes se le daba a TODOS con el costo del insumo: cambiar el punto de reorden pisaba el precio propio de cada proveedor
 * (y su tarifa programada). Ahora:
 * - un proveedor sin tarifa vigente (recién agregado) recibe el costo del insumo, como siempre;
 * - uno con tarifa vigente sólo se toca si el dueño cambió el costo y la tarifa era ese mismo costo en la misma unidad
 *   (seguía al insumo); un precio distinto es del proveedor y no se pisa.
 * `vigentes === null` = la ficha aún no cargó sus tarifas: no se sabe cuál es nueva y no se manda ninguna.
 */
export interface TarifaVigente {
  supplierId: string
  pricePerUnit: number | string
  unit: string
}

const mismoPrecio = (a: number, b: number) => Math.abs(a - b) < 0.00005

export function proveedoresQueRecibenTarifa(
  seleccionados: string[],
  vigentes: TarifaVigente[] | null,
  costo: { tocoElCosto: boolean; anterior: number | null | undefined; nuevo: number; unidad: string },
): string[] {
  if (vigentes === null) return []
  const cambio = costo.tocoElCosto && costo.anterior != null && !mismoPrecio(Number(costo.anterior), costo.nuevo)
  return seleccionados.filter(id => {
    const suya = vigentes.find(t => t.supplierId === id)
    if (!suya) return true
    return cambio && suya.unit === costo.unidad && mismoPrecio(Number(suya.pricePerUnit), Number(costo.anterior))
  })
}
