import type { Product } from '@/types'

/** Con cuántas piezas (o porciones, si va por receta) o menos se dice «Stock Bajo»: su punto de reorden, no un número fijo. */
export const umbralDePocoStock = (product: Pick<Product, 'lowStockThreshold' | 'inventoryMethod' | 'inventory'>): number =>
  product.lowStockThreshold ?? (product.inventoryMethod === 'RECIPE' ? 5 : Number(product.inventory?.minimumStock ?? 10))
