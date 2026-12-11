/**
 * hz:e0204fcf:D3 · Al guardar un insumo, ¿a qué proveedores se les da de alta una tarifa «desde ahora» con el costo del insumo?
 * Antes, a TODOS: cambiar el punto de reorden pisaba el precio propio de cada proveedor (y su tarifa programada).
 * Ahora, sólo al proveedor recién agregado (sin tarifa vigente). El precio de un proveedor ya ligado es suyo, como en Square
 * y Odoo: el costo del insumo no lo arrastra (Codex r1 #1 y #3: seguir al costo confundía precios y leía tarifas viejas).
 * `vigentes === null` = la ficha aún no tiene sus tarifas frescas: no se sabe cuál es nueva y no se manda ninguna.
 */
export interface TarifaVigente {
  supplierId: string
}

export function proveedoresQueRecibenTarifa(seleccionados: string[], vigentes: TarifaVigente[] | null): string[] {
  if (vigentes === null) return []
  return seleccionados.filter(id => !vigentes.some(t => t.supplierId === id))
}
