import type { QueryClient } from '@tanstack/react-query'

export const inventoryKeys = {
  products: (venueId: string) => ['products', venueId] as const,
  productsSummary: (venueId: string) => ['products', venueId, 'inventory-summary'] as const,
  rawMaterials: (venueId: string) => ['rawMaterials', venueId] as const,
  /** Lista del diálogo «Registrar producción» (hz:ddfcd1d0:D4). Cuelga de `rawMaterials`: refrescar insumos la refresca. */
  productionRawMaterials: (venueId: string, search: string) => ['rawMaterials', venueId, 'production', search] as const,
  /**
   * «Últimas producciones» con «Deshacer» (hz:ddfcd1d0:D4). También cuelga de `rawMaterials`; el objeto no choca con la búsqueda
   * (texto) de la lista de Insumos, que vive en el mismo lugar de la clave.
   */
  productionRuns: (venueId: string) => ['rawMaterials', venueId, { production: 'runs' }] as const,
  productMovements: (venueId: string, productId: string) =>
    ['productInventoryMovements', venueId, productId] as const,
  rawMaterialMovements: (venueId: string, rawMaterialId: string) =>
    ['stockMovements', venueId, rawMaterialId] as const,
  confirmedStock: (venueId: string) => ['purchase-orders-confirmed-stock', venueId] as const,
  history: (venueId: string) => ['inventory-history', venueId] as const,
  wasteReports: (venueId: string) => ['waste-reports', venueId] as const,
}

type StockTarget = { kind: 'product' | 'ingredient'; id: string }

export function invalidateStockOverviewQueries(
  qc: QueryClient,
  venueId: string,
  target: StockTarget,
) {
  qc.invalidateQueries({ queryKey: inventoryKeys.products(venueId) })
  qc.invalidateQueries({ queryKey: inventoryKeys.rawMaterials(venueId) })
  if (target.kind === 'product') {
    qc.invalidateQueries({ queryKey: inventoryKeys.productMovements(venueId, target.id) })
  } else {
    qc.invalidateQueries({ queryKey: inventoryKeys.rawMaterialMovements(venueId, target.id) })
    qc.invalidateQueries({ queryKey: inventoryKeys.confirmedStock(venueId) })
  }
}

/** Después de registrar una merma: lo mismo que un ajuste + el Historial y la lista de mermas. */
export function invalidateWasteQueries(qc: QueryClient, venueId: string, target: StockTarget) {
  invalidateStockOverviewQueries(qc, venueId, target)
  qc.invalidateQueries({ queryKey: inventoryKeys.history(venueId) })
  qc.invalidateQueries({ queryKey: inventoryKeys.wasteReports(venueId) })
}
