/**
 * Qué renglones manda el panel al servidor en «Recibir», «Cerrar diferencia» y «Despachar».
 * Al recibir o cerrar una diferencia, un insumo en 0 es «de éste no llegó nada / no cierro nada»: no se manda,
 * igual que en el POS (hz:35560d5d:D3). Al despachar se mandan todos: el servidor exige cada cantidad > 0.
 */
export function renglonesAMandar<T extends { quantity?: number }>(kind: 'dispatch' | 'receive' | 'variance', items: T[]): T[] {
  return kind === 'dispatch' ? items : items.filter(item => (item.quantity ?? 0) > 0)
}
