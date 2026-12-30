import api from '@/api'
import type { AxiosRequestConfig } from 'axios'
import type { WasteReasonCode, WasteSummary } from '@/lib/inventoryWaste'
import type { IvaCompra } from '@/pages/Inventory/PurchaseOrders/impuestoDeLaOrden'

// ===========================================
// RAW MATERIALS API
// ===========================================

export interface RawMaterial {
  id: string
  venueId: string
  name: string
  description?: string
  sku: string
  gtin?: string | null
  category: string
  currentStock: number
  unit: string
  minimumStock: number
  reorderPoint: number
  maximumStock?: number
  costPerUnit: number
  avgCostPerUnit: number
  perishable: boolean
  shelfLifeDays?: number // Used to calculate batch expiration dates
  notifyOnLowStock: boolean
  /** «Lo hacemos aquí» (hz:ddfcd1d0:D4): se repone con «Registrar producción»; puede ir a $0. Un SERVIDOR viejo no lo manda. */
  producedInHouse?: boolean
  /** D8 (hz:b269897f:D8): IVA con que la orden de compra estima este insumo. Un SERVIDOR viejo no lo manda: se lee como 16 %. */
  ivaCompra?: IvaCompra
  /** «Ubicación en almacén» (hz:5e629f81:D4). Un SERVIDOR viejo no la manda. */
  storageLocation?: string | null
  active: boolean
  lastCountAt?: string
  lastRestockAt?: string
  createdAt: string
  updatedAt: string
  _count?: {
    recipeLines: number
  }
}

export interface CreateRawMaterialDto {
  name: string
  description?: string
  sku: string
  gtin?: string
  category: string
  currentStock: number
  unit: string
  minimumStock: number
  reorderPoint: number
  maximumStock?: number
  costPerUnit: number
  avgCostPerUnit?: number
  perishable: boolean
  shelfLifeDays?: number // Required if perishable=true
  notifyOnLowStock?: boolean
  producedInHouse?: boolean
  /** Sin él, el SERVIDOR guarda 16 %. */
  ivaCompra?: IvaCompra
  storageLocation?: string | null
}

export interface UpdateRawMaterialDto {
  name?: string
  description?: string
  sku?: string
  gtin?: string | null
  category?: string
  currentStock?: number
  unit?: string
  minimumStock?: number
  reorderPoint?: number
  maximumStock?: number
  costPerUnit?: number
  perishable?: boolean
  shelfLifeDays?: number
  active?: boolean
  notifyOnLowStock?: boolean
  /** Sólo si se tocó la casilla (Codex r4 #10): una ficha vieja no regresa lo que otro cambió. */
  producedInHouse?: boolean
  /** Sólo si se tocó (otro dueño pudo cambiarlo con la ficha abierta). Nunca null ni vacío: el SERVIDOR contesta 400. */
  ivaCompra?: IvaCompra
  /** Sólo si se tocó: vacía la quita. */
  storageLocation?: string | null
}

export interface AdjustStockDto {
  quantity: number
  type: 'PURCHASE' | 'USAGE' | 'ADJUSTMENT' | 'SPOILAGE' | 'TRANSFER' | 'RETURN' | 'COUNT'
  reason?: string
  reference?: string
  /** «¿Es otro?» (`useAjusteUnaSolaVez`): lo que la ventana ya enseñó. `null` = nada: si ya hay uno igual, el SERVIDOR pregunta. */
  lastSeenMovementId?: string | null
  /** Sólo un recuento: lo que enseñaba la pantalla (`recontar`). Si ya es otra cantidad, el SERVIDOR no guarda y contesta cuánto hay. */
  expectedStock?: number
  /** Sólo merma (SPOILAGE negativo): código del motivo. Sin él el servidor guarda UNSPECIFIED. */
  reasonCode?: WasteReasonCode
  /** Sólo merma: folio (UUID) que hace idempotente el envío. */
  idempotencyKey?: string
}

/**
 * Un ajuste con su llave (la merma lleva su folio en el cuerpo). Si el SERVIDOR no contesta en 30 s queda en duda, y repetirlo con la misma
 * llave o el mismo folio no lo suma dos veces.
 */
const conLlave = (clave?: string) => ({ timeout: 30_000, ...(clave ? { headers: { 'Idempotency-Key': clave } } : {}) })

export const rawMaterialsApi = {
  getAll: (venueId: string, filters?: { category?: string; lowStock?: boolean; active?: boolean; search?: string }) =>
    api.get(`/api/v1/dashboard/venues/${venueId}/inventory/raw-materials`, { params: filters }),

  getById: (venueId: string, rawMaterialId: string) => api.get(`/api/v1/dashboard/venues/${venueId}/inventory/raw-materials/${rawMaterialId}`),

  // Check if a SKU already exists (for validation)
  checkSkuExists: async (venueId: string, sku: string, excludeId?: string): Promise<boolean> => {
    const response = await api.get<{ data: RawMaterial[] }>(`/api/v1/dashboard/venues/${venueId}/inventory/raw-materials`, {
      params: { search: sku }
    })
    const materials = response.data?.data || []
    // Check for exact SKU match (case-insensitive), excluding the current item if editing
    return materials.some(m => m.sku.toLowerCase() === sku.toLowerCase() && m.id !== excludeId)
  },

  create: (venueId: string, data: CreateRawMaterialDto) => api.post(`/api/v1/dashboard/venues/${venueId}/inventory/raw-materials`, data),

  update: (venueId: string, rawMaterialId: string, data: UpdateRawMaterialDto) =>
    api.put(`/api/v1/dashboard/venues/${venueId}/inventory/raw-materials/${rawMaterialId}`, data),

  delete: (venueId: string, rawMaterialId: string) => api.delete(`/api/v1/dashboard/venues/${venueId}/inventory/raw-materials/${rawMaterialId}`),

  // `clave`: la `Idempotency-Key` de UN ajuste, igual que en `productInventoryApi.adjustStock` (hz:5b427945:D1).
  adjustStock: (venueId: string, rawMaterialId: string, data: AdjustStockDto, clave?: string) =>
    api.post<{ success: boolean; message: string; data: RawMaterial; waste?: WasteSummary }>(
      `/api/v1/dashboard/venues/${venueId}/inventory/raw-materials/${rawMaterialId}/adjust-stock`,
      data,
      conLlave(clave),
    ),

  getMovements: (venueId: string, rawMaterialId: string, filters?: { startDate?: string; endDate?: string; limit?: number }) =>
    api.get(`/api/v1/dashboard/venues/${venueId}/inventory/raw-materials/${rawMaterialId}/movements`, { params: filters }),

  getRecipes: (venueId: string, rawMaterialId: string) =>
    api.get(`/api/v1/dashboard/venues/${venueId}/inventory/raw-materials/${rawMaterialId}/recipes`),
}

// ===========================================
// PRODUCCIÓN (hz:ddfcd1d0:D4): entrada de los insumos «Lo hacemos aquí»
// ===========================================

export interface UltimaProduccion {
  runId: string
  quantity: string | null
  createdAt: string
  createdByName: string | null
  undoneAt: string | null
}

export interface InsumoDeProduccion {
  id: string
  name: string
  /** Distingue dos insumos con el mismo nombre (Codex código r1 #9). Opcional: un SERVIDOR anterior no lo manda. */
  sku?: string
  unit: string
  /** Decimal en texto; puede ser negativo (ventas por receta sin piezas registradas). */
  currentStock: string
  /** La última producción de este insumo (dirección A, 7-dic): se enseña junto al campo y se manda al registrar. */
  lastProduction: UltimaProduccion | null
}

export interface PaginaDeInsumosDeProduccion {
  items: InsumoDeProduccion[]
  total: number
  hasMore: boolean
  nextOffset: number | null
}

export interface RegistroDeProduccion {
  idempotencyKey: string
  items: { rawMaterialId: string; quantity: number; lastSeenProductionRunId: string | null }[]
}

export interface ResultadoDeProduccion {
  runId: string
  replayed: boolean
  items: { rawMaterialId: string; quantity: string; newStock: string }[]
  /** Sólo en una repetición: si alguien ya la deshizo (Codex r5 #3). */
  undoneAt?: string | null
  undoneByName?: string | null
}

/** Lo que el 409 `PRODUCTION_NEWER_EXISTS` dice de cada insumo: las producciones que esta pantalla no había visto. */
export interface ProduccionNoVista {
  rawMaterialId: string
  name: string
  unit: string
  lastProductionRunId: string
  unseen: { runId: string; quantity: string | null; createdAt: string; createdByName: string | null; undoneAt: string | null }[]
  moreUnseen: boolean
}

export interface CorridaDeProduccion {
  runId: string
  createdAt: string
  createdByName: string | null
  undoneAt: string | null
  undoneByName: string | null
  items: { rawMaterialId: string; name: string; unit: string; quantity: string }[]
}

export interface PaginaDeCorridas {
  items: CorridaDeProduccion[]
  total: number
  hasMore: boolean
  nextOffset: number | null
}

/** Con tope: sin respuesta en 30 s el panel dice «no sabemos si se registró» y el mismo toque reenvía la misma clave. */
const TIEMPO_LIMITE_DE_PRODUCCION_MS = 30_000

/** `alreadyExpired`: lo de esa tanda que ya había caducado; salió del inventario antes y no se vuelve a quitar. */
export interface ResultadoDeDeshacer {
  runId: string
  alreadyUndone: boolean
  undoneAt: string
  items: Array<{ rawMaterialId: string; name: string; unit: string; quantity: string; newStock?: string; alreadyExpired?: string }>
}

export const productionApi = {
  listRawMaterials: (venueId: string, params: { search?: string; offset?: number; limit?: number }) =>
    api.get<{ success: boolean; data: PaginaDeInsumosDeProduccion }>(
      `/api/v1/dashboard/venues/${venueId}/inventory/production/raw-materials`,
      { params },
    ),

  register: (venueId: string, body: RegistroDeProduccion) =>
    api.post<{ success: boolean; data: ResultadoDeProduccion }>(`/api/v1/dashboard/venues/${venueId}/inventory/production`, body, {
      timeout: TIEMPO_LIMITE_DE_PRODUCCION_MS,
    }),

  listRuns: (venueId: string, params: { offset?: number; limit?: number }) =>
    api.get<{ success: boolean; data: PaginaDeCorridas }>(`/api/v1/dashboard/venues/${venueId}/inventory/production/runs`, { params }),

  undo: (venueId: string, runId: string) =>
    api.post<{ success: boolean; data: ResultadoDeDeshacer }>(
      `/api/v1/dashboard/venues/${venueId}/inventory/production/${runId}/undo`,
      undefined,
      // Repetible: una producción deshecha no se deshace otra vez (el SERVIDOR contesta `alreadyUndone`).
      { timeout: TIEMPO_LIMITE_DE_PRODUCCION_MS, repetible: true },
    ),
}

// ===========================================
// RECIPES API
// ===========================================

export interface Recipe {
  id: string
  productId: string
  portionYield: number
  /** Costo de UNA porción: el SERVIDOR ya lo dividió entre `portionYield`. La tanda completa: `recipeCostBreakdown()`. */
  totalCost: number
  prepTime?: number
  cookTime?: number
  notes?: string
  lines: RecipeLine[]
  createdAt: string
  updatedAt: string
}

export interface RecipeLine {
  id: string
  recipeId: string
  rawMaterialId: string
  rawMaterial: RawMaterial
  quantity: number
  unit: string
  costPerServing: number
  displayOrder: number
  isOptional: boolean
  substituteNotes?: string
  // Variable ingredient fields for modifier substitution
  isVariable?: boolean
  linkedModifierGroupId?: string | null
  linkedModifierGroup?: {
    id: string
    name: string
  } | null
}

export interface CreateRecipeDto {
  portionYield: number
  prepTime?: number | null
  cookTime?: number | null
  notes?: string
  lines: Array<{
    rawMaterialId: string
    quantity: number
    unit: string
    isOptional?: boolean
    substituteNotes?: string
    isVariable?: boolean
    linkedModifierGroupId?: string | null
  }>
}

export interface UpdateRecipeDto {
  portionYield?: number
  prepTime?: number | null // `null` lo quita
  cookTime?: number | null
  notes?: string | null
  lines?: Array<{
    rawMaterialId: string
    quantity: number
    unit: string
    isOptional?: boolean
    substituteNotes?: string
    isVariable?: boolean
    linkedModifierGroupId?: string | null
  }>
}

export const recipesApi = {
  get: (venueId: string, productId: string, config?: AxiosRequestConfig) =>
    api.get(`/api/v1/dashboard/venues/${venueId}/inventory/products/${productId}/recipe`, config),

  create: (venueId: string, productId: string, data: CreateRecipeDto) => api.post(`/api/v1/dashboard/venues/${venueId}/inventory/products/${productId}/recipe`, data),

  update: (venueId: string, productId: string, data: UpdateRecipeDto) => 
    api.put(`/api/v1/dashboard/venues/${venueId}/inventory/products/${productId}/recipe`, data, { soloConNumero: true }),

  delete: (venueId: string, productId: string) => api.delete(`/api/v1/dashboard/venues/${venueId}/inventory/products/${productId}/recipe`),

  addLine: (venueId: string, productId: string, data: { rawMaterialId: string; quantity: number; unit: string; isOptional?: boolean; substituteNotes?: string; isVariable?: boolean; linkedModifierGroupId?: string | null }) =>
    api.post(`/api/v1/dashboard/venues/${venueId}/inventory/products/${productId}/recipe/lines`, data),

  removeLine: (venueId: string, productId: string, recipeLineId: string) =>
    api.delete(`/api/v1/dashboard/venues/${venueId}/inventory/products/${productId}/recipe/lines/${recipeLineId}`),

  updateLine: (
    venueId: string,
    productId: string,
    recipeLineId: string,
    data: { quantity?: number; unit?: string; isOptional?: boolean; substituteNotes?: string | null },
  ) =>
    api.patch(
      `/api/v1/dashboard/venues/${venueId}/inventory/products/${productId}/recipe/lines/${recipeLineId}`,
      data,
    ),
}

// ===========================================
// PRICING API
// ===========================================

export interface PricingPolicy {
  id: string
  venueId: string
  productId: string
  pricingStrategy: 'MANUAL' | 'AUTO_MARKUP' | 'AUTO_TARGET_MARGIN'
  targetFoodCostPercentage?: number
  targetMarkupPercentage?: number
  calculatedCost: number
  suggestedPrice?: number
  minimumPrice?: number
  currentPrice: number
  foodCostPercentage: number
  lastReviewedAt?: string
  lastUpdatedBy?: string
  createdAt: string
  updatedAt: string
}

export interface CreatePricingPolicyDto {
  pricingStrategy: 'MANUAL' | 'AUTO_MARKUP' | 'AUTO_TARGET_MARGIN'
  targetFoodCostPercentage?: number
  targetMarkupPercentage?: number
  minimumPrice?: number
}

export interface UpdatePricingPolicyDto {
  pricingStrategy?: 'MANUAL' | 'AUTO_MARKUP' | 'AUTO_TARGET_MARGIN'
  targetFoodCostPercentage?: number
  targetMarkupPercentage?: number
  minimumPrice?: number
  currentPrice?: number
}

export const pricingApi = {
  getPolicy: (venueId: string, productId: string, config?: AxiosRequestConfig) =>
    api.get(`/api/v1/dashboard/venues/${venueId}/inventory/products/${productId}/pricing-policy`, config),

  createPolicy: (venueId: string, productId: string, data: CreatePricingPolicyDto) =>
    api.post(`/api/v1/dashboard/venues/${venueId}/inventory/products/${productId}/pricing-policy`, data),

  updatePolicy: (venueId: string, productId: string, data: UpdatePricingPolicyDto) =>
    api.put(`/api/v1/dashboard/venues/${venueId}/inventory/products/${productId}/pricing-policy`, data),

  calculatePrice: (venueId: string, productId: string) => api.get(`/api/v1/dashboard/venues/${venueId}/inventory/products/${productId}/calculate-price`),

  applySuggestedPrice: (venueId: string, productId: string) => api.post(`/api/v1/dashboard/venues/${venueId}/inventory/products/${productId}/apply-suggested-price`),

  getAnalysis: (venueId: string, categoryId?: string) => api.get(`/api/v1/dashboard/venues/${venueId}/inventory/pricing-analysis`, { params: { categoryId } }),

  getProfitability: (venueId: string, categoryId?: string) =>
    api.get(`/api/v1/dashboard/venues/${venueId}/inventory/profitability`, { params: { categoryId } }),

  getMarketBenchmark: (venueId: string, productId: string) =>
    api.get(`/api/v1/dashboard/venues/${venueId}/inventory/products/${productId}/market-benchmark`),

  getBulkMarketBenchmark: (venueId: string, productIds: string[]) =>
    api.post(`/api/v1/dashboard/venues/${venueId}/inventory/market-benchmark/bulk`, { productIds }),
}

export interface BulkBenchmarkResponse {
  results: Array<MarketBenchmarkResult | { productId: string; error: string }>
  tokensAvailableBefore: number
  tokensAvailableAfter: number
  productsProcessed: number
  productsFailed: number
  warning?: string
}

export interface MarketBenchmarkResult {
  productId: string
  productName: string
  currency: string | null
  comparablesFound: number
  comparableVenues: string[]
  medianEstimate: number | null
  rangeLow: number | null
  rangeHigh: number | null
  confidence: 'low' | 'medium' | 'high'
  reasoning: string
  generatedAt: string
  cached: boolean
}

// ─── Unified Profitability types (Rentabilidad page) ────────────────────
export type ProfitabilityType = 'RECIPE' | 'QUANTITY'
export type ProfitabilityStatus = 'EXCELLENT' | 'HEALTHY' | 'ACCEPTABLE' | 'POOR' | 'UNDEFINED'
export type ProfitabilityStrategy = 'MANUAL' | 'AUTO_MARKUP' | 'AUTO_TARGET_MARGIN' | 'NONE'

export interface ProfitabilityApiRow {
  productId: string
  name: string
  category: string | null
  categoryId: string | null
  type: ProfitabilityType
  price: number
  cost: number | null
  costPct: number | null
  marginAmount: number | null
  marginPct: number | null
  status: ProfitabilityStatus
  strategy: ProfitabilityStrategy
  hasPolicy: boolean
  costDrift: boolean
  costLastUpdatedAt: string | null
  priceLastUpdatedAt: string | null
}

// ===========================================
// SUPPLIERS API
// ===========================================

export interface Supplier {
  id: string
  venueId: string
  name: string
  contactName?: string
  email?: string
  phone?: string
  website?: string
  address?: string
  city?: string
  state?: string
  country: string
  zipCode?: string
  taxId?: string
  rating?: number
  reliabilityScore?: number
  leadTimeDays: number
  minimumOrder?: number
  active: boolean
  notes?: string
  createdAt: string
  updatedAt: string
}

export interface CreateSupplierDto {
  name: string
  contactName?: string
  email?: string
  phone?: string
  website?: string
  address?: string
  city?: string
  state?: string
  country?: string
  zipCode?: string
  taxId?: string
  leadTimeDays?: number
  minimumOrder?: number
  notes?: string
}

export interface UpdateSupplierDto {
  name?: string
  contactName?: string
  email?: string
  phone?: string
  website?: string
  address?: string
  city?: string
  state?: string
  country?: string
  zipCode?: string
  taxId?: string
  rating?: number
  reliabilityScore?: number
  leadTimeDays?: number
  minimumOrder?: number
  active?: boolean
  notes?: string
}

export const suppliersApi = {
  getAll: (venueId: string, filters?: { active?: boolean; search?: string; rating?: number }) =>
    api.get(`/api/v1/dashboard/venues/${venueId}/inventory/suppliers`, { params: filters }),

  getById: (venueId: string, supplierId: string) => api.get(`/api/v1/dashboard/venues/${venueId}/inventory/suppliers/${supplierId}`),

  create: (venueId: string, data: CreateSupplierDto) => api.post(`/api/v1/dashboard/venues/${venueId}/inventory/suppliers`, data),

  update: (venueId: string, supplierId: string, data: UpdateSupplierDto) => api.put(`/api/v1/dashboard/venues/${venueId}/inventory/suppliers/${supplierId}`, data),

  delete: (venueId: string, supplierId: string) => api.delete(`/api/v1/dashboard/venues/${venueId}/inventory/suppliers/${supplierId}`),

  createPricing: (
    venueId: string,
    supplierId: string,
    data: {
      rawMaterialId: string
      pricePerUnit: number
      unit: string
      minimumQuantity: number
      bulkDiscount?: number
      effectiveFrom: string
      effectiveTo?: string
    },
  ) => api.post(`/api/v1/dashboard/venues/${venueId}/inventory/suppliers/${supplierId}/pricing`, data),

  getPricingHistory: (venueId: string, rawMaterialId: string) => api.get(`/api/v1/dashboard/venues/${venueId}/inventory/raw-materials/${rawMaterialId}/supplier-pricing`),

  getRecommendations: (venueId: string, rawMaterialId: string, quantity?: number) =>
    api.get(`/api/v1/dashboard/venues/${venueId}/inventory/raw-materials/${rawMaterialId}/supplier-recommendations`, { params: { quantity } }),

  getPerformance: (venueId: string, supplierId: string, filters?: { startDate?: string; endDate?: string }) =>
    api.get(`/api/v1/dashboard/venues/${venueId}/inventory/suppliers/${supplierId}/performance`, { params: filters }),
}

// ===========================================
// PURCHASE ORDERS API
// ===========================================

export interface PurchaseOrder {
  id: string
  venueId: string
  supplierId: string
  orderNumber: string
  orderDate: string
  expectedDeliveryDate?: string
  receivedDate?: string
  status: 'DRAFT' | 'SENT' | 'CONFIRMED' | 'SHIPPED' | 'RECEIVED' | 'PARTIAL' | 'CANCELLED'
  subtotal: number
  taxRate: number
  taxAmount: number
  total: number
  notes?: string
  createdBy?: string
  receivedBy?: string
  createdAt: string
  updatedAt: string
}

export interface CreatePurchaseOrderDto {
  supplierId: string
  orderDate: string
  expectedDeliveryDate?: string
  taxRate?: number
  notes?: string
  items: Array<{
    rawMaterialId: string
    quantityOrdered: number
    unit: string
    unitPrice: number
  }>
}

export interface UpdatePurchaseOrderDto {
  status?: 'DRAFT' | 'SENT' | 'CONFIRMED' | 'SHIPPED' | 'RECEIVED' | 'PARTIAL' | 'CANCELLED'
  expectedDeliveryDate?: string
  notes?: string
  items?: Array<{
    rawMaterialId: string
    quantityOrdered: number
    unit: string
    unitPrice: number
  }>
}

export interface ReceivePurchaseOrderDto {
  receivedDate: string
  items: Array<{
    purchaseOrderItemId: string
    quantityReceived: number
  }>
}

export const purchaseOrdersApi = {
  getAll: (venueId: string, filters?: { status?: string; supplierId?: string; startDate?: string; endDate?: string }) =>
    api.get(`/api/v1/dashboard/venues/${venueId}/inventory/purchase-orders`, { params: filters }),

  getById: (venueId: string, purchaseOrderId: string) => api.get(`/api/v1/dashboard/venues/${venueId}/inventory/purchase-orders/${purchaseOrderId}`),

  create: (venueId: string, data: CreatePurchaseOrderDto) => api.post(`/api/v1/dashboard/venues/${venueId}/inventory/purchase-orders`, data),

  update: (venueId: string, purchaseOrderId: string, data: UpdatePurchaseOrderDto) =>
    api.put(`/api/v1/dashboard/venues/${venueId}/inventory/purchase-orders/${purchaseOrderId}`, data),

  approve: (venueId: string, purchaseOrderId: string) => api.post(`/api/v1/dashboard/venues/${venueId}/inventory/purchase-orders/${purchaseOrderId}/approve`),

  receive: (venueId: string, purchaseOrderId: string, data: ReceivePurchaseOrderDto) =>
    api.post(`/api/v1/dashboard/venues/${venueId}/inventory/purchase-orders/${purchaseOrderId}/receive`, data),

  cancel: (venueId: string, purchaseOrderId: string, reason?: string) =>
    api.post(`/api/v1/dashboard/venues/${venueId}/inventory/purchase-orders/${purchaseOrderId}/cancel`, { reason }),

  getStats: (venueId: string, filters?: { startDate?: string; endDate?: string }) =>
    api.get(`/api/v1/dashboard/venues/${venueId}/inventory/purchase-orders/stats`, { params: filters }),
}

// ===========================================
// ALERTS API
// ===========================================

export interface Alert {
  id: string
  venueId: string
  rawMaterialId: string
  alertType: 'LOW_STOCK' | 'OUT_OF_STOCK' | 'EXPIRING_SOON' | 'OVER_STOCK'
  status: 'ACTIVE' | 'ACKNOWLEDGED' | 'RESOLVED' | 'DISMISSED'
  threshold: number
  currentLevel: number
  acknowledgedBy?: string
  acknowledgedAt?: string
  resolvedBy?: string
  resolvedAt?: string
  createdAt: string
  updatedAt: string
}

export const alertsApi = {
  getAll: (venueId: string, filters?: { status?: string; alertType?: string; rawMaterialId?: string }) =>
    api.get(`/api/v1/dashboard/venues/${venueId}/inventory/alerts`, { params: filters }),

  getCount: (venueId: string) => api.get(`/api/v1/dashboard/venues/${venueId}/inventory/alerts/count`),

  getByCategory: (venueId: string) => api.get(`/api/v1/dashboard/venues/${venueId}/inventory/alerts/by-category`),

  acknowledge: (venueId: string, alertId: string) => api.post(`/api/v1/dashboard/venues/${venueId}/inventory/alerts/${alertId}/acknowledge`),

  resolve: (venueId: string, alertId: string) => api.post(`/api/v1/dashboard/venues/${venueId}/inventory/alerts/${alertId}/resolve`),

  dismiss: (venueId: string, alertId: string, reason?: string) => api.post(`/api/v1/dashboard/venues/${venueId}/inventory/alerts/${alertId}/dismiss`, { reason }),

  getHistory: (venueId: string, rawMaterialId: string) => api.get(`/api/v1/dashboard/venues/${venueId}/inventory/raw-materials/${rawMaterialId}/alerts`),

  getStats: (venueId: string, filters?: { startDate?: string; endDate?: string }) => api.get(`/api/v1/dashboard/venues/${venueId}/inventory/alerts/stats`, { params: filters }),

  createManual: (venueId: string, data: { rawMaterialId: string; alertType: string; notes?: string }) => api.post(`/api/v1/dashboard/venues/${venueId}/inventory/alerts`, data),
}

// ===========================================
// REPORTS API
// ===========================================

export const reportsApi = {
  getPMIX: (venueId: string, startDate: string, endDate: string) =>
    api.get(`/api/v1/dashboard/venues/${venueId}/inventory/reports/pmix`, { params: { startDate, endDate } }),

  getProfitability: (venueId: string, categoryId?: string) => api.get(`/api/v1/dashboard/venues/${venueId}/inventory/reports/profitability`, { params: { categoryId } }),

  getIngredientUsage: (venueId: string, startDate: string, endDate: string, rawMaterialId?: string) =>
    api.get(`/api/v1/dashboard/venues/${venueId}/inventory/reports/ingredient-usage`, { params: { startDate, endDate, rawMaterialId } }),

  getCostVariance: (venueId: string, startDate: string, endDate: string) =>
    api.get(`/api/v1/dashboard/venues/${venueId}/inventory/reports/cost-variance`, { params: { startDate, endDate } }),

  getValuation: (venueId: string) => api.get(`/api/v1/dashboard/venues/${venueId}/inventory/reports/valuation`),
}

// ===========================================
// PRODUCT WIZARD API (NEW - for flexible inventory)
// ===========================================

export type InventoryMethod = 'QUANTITY' | 'RECIPE'

export interface ProductWizardStep1Data {
  name: string
  description?: string
  price: number
  categoryId?: string
  imageUrl?: string
  type?: ProductType
  duration?: number | null        // For APPOINTMENTS_SERVICE (minutes)
  maxParticipants?: number | null // For CLASS
  printStationId?: string | null  // Print-station override; null inherits from category
  active?: boolean // «Disponible» al crear; sin él, el servidor lo deja activo
}

export interface ProductWizardStep2Data {
  useInventory: boolean
  inventoryMethod?: InventoryMethod
}

export interface ProductWizardStep3SimpleStockData {
  initialStock?: number
  reorderPoint: number
  costPerUnit: number
}

export interface ProductWizardStep3RecipeData {
  portionYield: number
  prepTime?: number
  cookTime?: number
  notes?: string
  ingredients: Array<{
    rawMaterialId: string
    quantity: number
    unit: string
    isOptional?: boolean
    substituteNotes?: string
  }>
}

export interface CreateProductWithInventoryDto {
  product: ProductWizardStep1Data
  inventory: ProductWizardStep2Data
  simpleStock?: ProductWizardStep3SimpleStockData
  recipe?: ProductWizardStep3RecipeData
}

/** La receta que la ventana leyó, completa: el SERVIDOR comprueba que siga siendo ésa antes de reemplazarla o quitarla. */
export interface RecetaVista {
  id: string
  portionYield: number
  prepTime: number | null
  cookTime: number | null
  notes: string | null
  lines: Array<{
    rawMaterialId: string
    quantity: number
    unit: string
    isOptional: boolean
    substituteNotes: string | null
    isVariable: boolean
    linkedModifierGroupId: string | null
  }>
}

/** Editar un producto y, en la misma petición, sus existencias o su receta. Lo que no viaja, el SERVIDOR lo deja como esté. */
export interface EditProductWithInventoryDto {
  product: Record<string, unknown>
  inventory:
    | { method: 'QUANTITY'; initialStock?: number; reorderPoint?: number }
    | {
        method: 'RECIPE'
        recipe: {
          portionYield?: number
          prepTime?: number | null
          cookTime?: number | null
          notes?: string | null
          lines?: Array<{
            rawMaterialId: string
            quantity: number
            unit: string
            isOptional: boolean
            substituteNotes?: string
            isVariable?: boolean
            linkedModifierGroupId?: string | null
          }>
        }
      }
  expectedRecipe: RecetaVista | null
}

export const productWizardApi = {
  // Check if venue should use inventory (returns recommendations)
  // Con tiempo límite y sin el reintento automático de `api` ante un error de red (`_retry`): una petición colgada no deja el asistente
  // en «Cargando…» sin fin, y el único reintento es el de la consulta (na1d52b5, Codex r3 #7, r4 #8 y r5 #3).
  shouldUseInventory: (venueId: string) => api.get(`/api/v1/dashboard/venues/${venueId}/inventory/should-use-inventory`, { timeout: 10_000, _retry: true } as AxiosRequestConfig),

  // Step 1: Create basic product
  createProductStep1: (venueId: string, data: ProductWizardStep1Data) => api.post(`/api/v1/dashboard/venues/${venueId}/inventory/wizard/step1`, data),

  // Step 2: Configure inventory type
  configureInventoryStep2: (venueId: string, productId: string, data: ProductWizardStep2Data) => api.post(`/api/v1/dashboard/venues/${venueId}/inventory/products/${productId}/wizard/step2`, data),

  // Step 3A: Setup simple stock (for retail/jewelry)
  setupSimpleStockStep3: (venueId: string, productId: string, data: ProductWizardStep3SimpleStockData) =>
    api.post(`/api/v1/dashboard/venues/${venueId}/inventory/products/${productId}/wizard/step3-simple`, data),

  // Step 3B: Setup recipe (for restaurants)
  setupRecipeStep3: (venueId: string, productId: string, data: ProductWizardStep3RecipeData) =>
    api.post(`/api/v1/dashboard/venues/${venueId}/inventory/products/${productId}/wizard/step3-recipe`, data),

  // Get wizard progress for a product
  getWizardProgress: (venueId: string, productId: string) => api.get(`/api/v1/dashboard/venues/${venueId}/inventory/products/${productId}/wizard/progress`),

  // All-in-one: Create product with inventory in single call
  createProductWithInventory: (venueId: string, data: CreateProductWithInventoryDto) => api.post(`/api/v1/dashboard/venues/${venueId}/inventory/wizard/complete`, data),

  // Todo o nada; lo que otra persona cambió mientras tanto contesta 409 PRODUCT_CHANGED (hz:2cf27d4c:D3).
  editProduct: (venueId: string, productId: string, data: EditProductWithInventoryDto) =>
    api.put(`/api/v1/dashboard/venues/${venueId}/inventory/products/${productId}/wizard`, data, { soloConNumero: true }),
}

// ===========================================
// PRODUCT INVENTORY STATUS API
// ===========================================

export interface ProductInventoryStatus {
  inventoryMethod: InventoryMethod | null
  available: boolean
  currentStock?: number
  reorderPoint?: number
  lowStock?: boolean
  maxPortions?: number
  insufficientIngredients?: Array<{
    rawMaterialId: string
    name: string
    required: number
    available: number
    unit: string
  }>
  limitingIngredient?: {
    rawMaterialId: string
    name: string
    required: number
    available: number
    unit: string
    maxPortions: number
  } | null
  recipeCost?: number
  message: string
}

export interface AdjustInventoryStockDto {
  type: 'PURCHASE' | 'SALE' | 'ADJUSTMENT' | 'LOSS' | 'TRANSFER' | 'COUNT'
  quantity: number // Positive for additions, negative for reductions
  reason?: string
  reference?: string
  unitCost?: number // Cost per unit for this movement (for PURCHASE)
  supplier?: string // Supplier name for this movement (for PURCHASE)
  /** «¿Es otro?» (`useAjusteUnaSolaVez`): lo que la ventana ya enseñó. `null` = nada: si ya hay uno igual, el SERVIDOR pregunta. */
  lastSeenMovementId?: string | null
  /** Sólo un recuento: lo que enseñaba la pantalla (`recontar`). Si ya es otra cantidad, el SERVIDOR no guarda y contesta cuánto hay. */
  expectedStock?: number
  /** Sólo merma (LOSS negativo): código del motivo. */
  reasonCode?: WasteReasonCode
  /** Sólo merma: folio (UUID). */
  idempotencyKey?: string
}

export interface InventoryMovement {
  id: string
  type: string
  quantity: number
  previousStock: number
  newStock: number
  reason: string | null
  reference: string | null
  unitCost: number | null
  supplier: string | null
  createdBy: string | null
  /** Quién hizo el movimiento; un SERVIDOR de antes no lo manda. */
  staffName?: string | null
  createdAt: string
}

export const productInventoryApi = {
  // Get inventory status for a product
  getStatus: (venueId: string, productId: string) => api.get<ProductInventoryStatus>(`/api/v1/dashboard/venues/${venueId}/inventory/products/${productId}/inventory-status`),

  // Get inventory method
  getMethod: (venueId: string, productId: string) => api.get<{ inventoryMethod: InventoryMethod | null }>(`/api/v1/dashboard/venues/${venueId}/inventory/products/${productId}/inventory-method`),

  // Set inventory method
  setMethod: (venueId: string, productId: string, inventoryMethod: InventoryMethod) => api.put(`/api/v1/dashboard/venues/${venueId}/inventory/products/${productId}/inventory-method`, { inventoryMethod }),

  // Switch inventory method (auto-conversion between QUANTITY ↔ RECIPE)
  // Automatically removes old configuration and switches to new method
  switchInventoryMethod: (venueId: string, productId: string, newMethod: InventoryMethod) =>
    api.post(`/api/v1/dashboard/venues/${venueId}/inventory/products/${productId}/switch-inventory-method`, { inventoryMethod: newMethod }),

  // Adjust stock for QUANTITY product
  // D2 (18-nov-2026): `clave` = `Idempotency-Key` de UN ajuste (`useEnvioUnico`). Un reintento tras perder la respuesta lleva la misma y el
  // SERVIDOR devuelve la del primero: no suma dos veces. Sin clave, como siempre.
  adjustStock: (venueId: string, productId: string, data: AdjustInventoryStockDto, clave?: string) =>
    api.post<{
      message: string
      data: { currentStock: number; minimumStock: number; reservedStock: number }
      correlationId?: string
      waste?: WasteSummary
    }>(
      `/api/v1/dashboard/venues/${venueId}/inventory/products/${productId}/adjust-stock`,
      data,
      conLlave(clave),
    ),

  // Get movements for QUANTITY product
  getMovements: (venueId: string, productId: string) =>
    api.get<{ data: InventoryMovement[] }>(`/api/v1/dashboard/venues/${venueId}/inventory/products/${productId}/movements`),
}

// ===========================================
// INVENTORY HISTORY API (Global Movements)
// ===========================================

export interface GlobalInventoryMovement extends InventoryMovement {
  itemName: string
  sku: string
  category: 'PRODUCT' | 'INGREDIENT'
  unit: string
  cost: number
  /** Con signo (negativo = salió valor). En una merma CON folio, `null` = «sin valorar». */
  totalCost: number | null
  supplierName?: string
  /** Folio de merma; null si el movimiento no pertenece a una merma registrada con folio. */
  wasteReportId?: string | null
  wasteReasonCode?: string | null
  /** «Sin existencia» del folio: SÓLO en su primer movimiento (en los hermanos, null). */
  wasteUnrecorded?: number | null
}

export const inventoryHistoryApi = {
  getGlobalMovements: (
    venueId: string,
    filters?: {
      startDate?: string
      endDate?: string
      type?: string
      search?: string
      limit?: number
      /** 1-based. El backend pagina por `page`, NO por `offset` — mandar
       *  `offset` era un parámetro que el server ignoraba en silencio. */
      page?: number
    },
  ) => api.get<{ data: GlobalInventoryMovement[]; meta: { total: number; page: number; limit: number } }>(`/api/v1/dashboard/venues/${venueId}/inventory/movements`, { params: filters }),
}

// ===========================================
// COST RECALCULATION API
// ===========================================

export interface CostChangePreview {
  rawMaterial: {
    id: string
    name: string
    currentCost: number
    proposedNewCost: number
    costChange: number
    percentageChange: number
  }
  affectedRecipes: Array<{
    productId: string
    productName: string
    currentRecipeCost: number
    estimatedNewRecipeCost: number
    costImpact: number
    currentPrice: number
    currentFoodCostPercentage: number
    estimatedNewFoodCostPercentage: number
    recommendation: 'INCREASE_PRICE' | 'REVIEW_PRICE' | 'OK'
  }>
  summary: {
    totalRecipes: number
    needPriceIncrease: number
    needPriceReview: number
    ok: number
  }
}

export const costRecalculationApi = {
  // Get recipes with stale costs (ingredients updated more recently than recipe)
  getStaleRecipes: (venueId: string) => api.get(`/api/v1/dashboard/venues/${venueId}/inventory/stale-recipes`),

  // Recalculate all stale recipes
  recalculateStaleRecipes: (venueId: string) => api.post(`/api/v1/dashboard/venues/${venueId}/inventory/recalculate-stale-recipes`),

  // Force recalculation of all recipes (maintenance)
  recalculateAllRecipes: (venueId: string) => api.post(`/api/v1/dashboard/venues/${venueId}/inventory/recalculate-all-recipes`),

  // Get recipes with poor margins (high food cost %)
  getRecipeCostVariances: (venueId: string, minVariancePercentage?: number, sort?: 'highest' | 'lowest' | 'alphabetical') =>
    api.get(`/api/v1/dashboard/venues/${venueId}/inventory/recipe-cost-variances`, { params: { minVariancePercentage, sort } }),
}

// ===========================================
// MODIFIER INVENTORY ANALYTICS API
// ===========================================

export interface ModifierUsageStats {
  modifierId: string
  modifierName: string
  groupId: string
  groupName: string
  timesUsed: number
  totalQuantityUsed: number
  totalCostImpact: number
  rawMaterial?: {
    id: string
    name: string
    unit: string
    currentStock: number
    costPerUnit: number
  }
  inventoryMode: 'ADDITION' | 'SUBSTITUTION' | null
  quantityPerUnit: number | null
  /** Extra ligado a un platillo del menú (encargo 27771e): qué platillo descuenta y el costo de hoy de una porción. */
  linkedProduct?: { id: string; name: string; costPerPortion: number | null }
}

export interface ModifierLowStockItem {
  modifierId: string
  modifierName: string
  groupId: string
  groupName: string
  rawMaterialId: string
  rawMaterialName: string
  unit: string
  currentStock: number
  reorderPoint: number
  quantityPerUnit: number
  estimatedUsesRemaining: number
  inventoryMode: 'ADDITION' | 'SUBSTITUTION'
}

export interface ModifierInventorySummary {
  totalModifiersWithInventory: number
  totalModifiersLowStock: number
  totalCostImpactPeriod: number
  topCostModifiers: ModifierUsageStats[]
  lowStockModifiers: ModifierLowStockItem[]
}

export interface ModifierWithInventory {
  id: string
  name: string
  groupId: string
  groupName: string
  rawMaterialId: string | null
  rawMaterialName: string | null
  quantityPerUnit: number | null
  unit: string | null
  inventoryMode: 'ADDITION' | 'SUBSTITUTION'
  cost: number | null
  currentStock: number | null
  active: boolean
}

export const modifierInventoryApi = {
  // Get modifier usage statistics
  getUsageStats: (
    venueId: string,
    filters?: {
      startDate?: string
      endDate?: string
      modifierGroupId?: string
      limit?: number
    },
  ) => api.get<{ success: boolean; data: ModifierUsageStats[] }>(`/api/v1/dashboard/venues/${venueId}/modifiers/inventory/usage`, { params: filters }),

  // Get modifiers with low stock raw materials
  getLowStock: (venueId: string) =>
    api.get<{ success: boolean; data: ModifierLowStockItem[]; count: number }>(`/api/v1/dashboard/venues/${venueId}/modifiers/inventory/low-stock`),

  // Get comprehensive modifier inventory summary
  getSummary: (
    venueId: string,
    filters?: {
      startDate?: string
      endDate?: string
    },
  ) => api.get<{ success: boolean; data: ModifierInventorySummary }>(`/api/v1/dashboard/venues/${venueId}/modifiers/inventory/summary`, { params: filters }),

  // Get all modifiers with their inventory configuration
  getModifiersWithInventory: (
    venueId: string,
    filters?: {
      includeInactive?: boolean
      groupId?: string
    },
  ) =>
    api.get<{ success: boolean; data: ModifierWithInventory[]; count: number }>(`/api/v1/dashboard/venues/${venueId}/modifiers/inventory/list`, {
      params: filters,
    }),
}

// ===========================================
// PRODUCT TYPES API (Square-aligned)
// ===========================================

export type ProductType =
  | 'REGULAR'
  | 'FOOD_AND_BEV'
  | 'APPOINTMENTS_SERVICE'
  | 'CLASS'
  | 'EVENT'
  | 'DIGITAL'
  | 'DONATION'
  | 'OTHER'

export interface ProductTypeConfig {
  code: ProductType
  label: string
  labelEs: string
  description: string
  descriptionEs: string
  hasAlcoholToggle?: boolean
  fields: string[]
  canTrackInventory: boolean
  icon?: string
}

export interface ProductTypesResponse {
  types: ProductTypeConfig[]
  venueType: string
  recommended: ProductType[]
}

export const productTypesApi = {
  // Get available product types for a venue (filtered by industry)
  getForVenue: (venueId: string) =>
    api.get<{ data: ProductTypesResponse }>(`/api/v1/dashboard/venues/${venueId}/product-types`),

  // Get all product types (admin/reference)
  getAll: () =>
    api.get<{ data: { types: ProductTypeConfig[] } }>(`/api/v1/dashboard/product-types`),
}

// ===========================================
// AUTO-REORDER API (PREMIUM AUTO_REORDER)
// ===========================================

export type ReorderUrgency = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL'

export interface AutoReorderConfig {
  enabled: boolean
  dailyCapMxn: number | null
  minUrgency: ReorderUrgency
}

export interface AutoReorderPreviewItem {
  name: string
  currentStock: number
  reorderPoint: number
  urgency: ReorderUrgency
  suggestedQuantity: number
  estimatedCost: number | null
  supplier: string | null
  /** D46: el pedido a su proveedor queda bajo el «pedido mínimo» de ese proveedor (pesos, con IVA): el reorden no lo prepara. */
  belowSupplierMinimum?: { supplier: string; minimumOrder: number; orderTotal: number; missing: number } | null
  /** Por qué la corrida no lo pediría; null = sí se pide. Un SERVIDOR anterior no lo manda. */
  skippedReason?:
    | 'NO_SUPPLIER'
    | 'NO_QUANTITY'
    | 'UNUSABLE_PRICE'
    | 'OPEN_ORDER'
    | 'REJECTED_ORDER'
    | 'LOW_URGENCY'
    | 'BELOW_MINIMUM'
    | 'DAILY_CAP'
    | null
}

export interface AutoReorderSettingsResponse {
  config: AutoReorderConfig
  /** False when the venue has no delivery address — auto-reorder cannot be enabled until it's set. */
  hasDeliveryAddress: boolean
  preview: { totalSuggestions: number; criticalCount: number; items: AutoReorderPreviewItem[] }
}

export async function getAutoReorderSettings(venueId: string): Promise<AutoReorderSettingsResponse> {
  const { data } = await api.get(`/api/v1/dashboard/venues/${venueId}/inventory/auto-reorder`)
  return data
}

export async function updateAutoReorderSettings(
  venueId: string,
  config: Partial<AutoReorderConfig>,
): Promise<{ config: AutoReorderConfig }> {
  if (!navigator.onLine) throw new Error('Offline')
  const { data } = await api.put(`/api/v1/dashboard/venues/${venueId}/inventory/auto-reorder`, config, {
    repetible: false,
    signal: AbortSignal.timeout(20_000),
  })
  return data
}

export async function runAutoReorderNow(
  venueId: string,
): Promise<{ result: { ordersCreated: number; emailsSent: number; skippedBajoElMinimo?: number; skippedCap?: number } }> {
  if (!navigator.onLine) throw new Error('Offline')
  const { data } = await api.post(
    `/api/v1/dashboard/venues/${venueId}/inventory/auto-reorder/run-now`,
    {},
    { repetible: false, signal: AbortSignal.timeout(20_000) },
  )
  return data
}

// ===========================================
// PRESENTACIONES DE COMPRA/SALIDA (CEDIS)
// ===========================================

/**
 * Unidad en la que un insumo se COMPRA o se REMISIONA (caja, cono, kilo…), con
 * su equivalencia a la unidad base del insumo. El factor es explícito por
 * producto, así que puede cruzar dimensiones: "1 kilo = 18.18 huevos".
 * Un insumo sin presentaciones opera sólo en su unidad base.
 */
export interface RawMaterialPresentation {
  id: string
  rawMaterialId: string
  venueId: string
  name: string
  factorToBase: string | number
  /** «Empaque vacío»: lo que pesa el empaque solo, en la unidad base. Sólo insumos por peso (CEDIS, hz:8c61d087:D1). */
  tareWeight?: string | number | null
  /** «Precio de surtido» por cada una, en pesos con IVA: sale en la remisión, no toca el costo. Un SERVIDOR viejo no lo manda. */
  transferPrice?: string | number | null
  isPurchase: boolean
  isDefaultOut: boolean
}

export interface RawMaterialPresentationInput {
  name: string
  factorToBase: number
  /** `null` lo quita; sin el campo, el SERVIDOR conserva el guardado. */
  tareWeight?: number | null
  /** Igual que el empaque vacío: `null` lo quita; sin el campo se conserva. */
  transferPrice?: number | null
  isPurchase?: boolean
  isDefaultOut?: boolean
}

/** Sin plazo, una respuesta que nunca llega dejaba la ficha apagada para siempre. */
const PLAZO_DE_LAS_PRESENTACIONES = { timeout: 15_000 }

export async function getRawMaterialPresentations(venueId: string, rawMaterialId: string): Promise<RawMaterialPresentation[]> {
  const response = await api.get<{ success: boolean; data: RawMaterialPresentation[] }>(
    `/api/v1/dashboard/venues/${venueId}/inventory/raw-materials/${rawMaterialId}/presentations`,
    PLAZO_DE_LAS_PRESENTACIONES,
  )
  return response.data.data
}

/** Reemplaza el conjunto COMPLETO de presentaciones del insumo. */
export async function setRawMaterialPresentations(
  venueId: string,
  rawMaterialId: string,
  presentations: RawMaterialPresentationInput[],
  /** Las que se tenían a la vista: si ya cambiaron, el SERVIDOR contesta 409 `PRESENTATIONS_CHANGED` y no guarda nada. */
  expectedPresentations?: Required<RawMaterialPresentationInput>[],
): Promise<RawMaterialPresentation[]> {
  const response = await api.put<{ success: boolean; data: RawMaterialPresentation[] }>(
    `/api/v1/dashboard/venues/${venueId}/inventory/raw-materials/${rawMaterialId}/presentations`,
    { presentations, expectedPresentations },
    PLAZO_DE_LAS_PRESENTACIONES,
  )
  return response.data.data
}
