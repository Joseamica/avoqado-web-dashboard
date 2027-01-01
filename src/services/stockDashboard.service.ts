/**
 * Stock Dashboard API Service
 * Provides stock metrics, charts, alerts, and bulk upload
 * for PlayTelecom/White-Label dashboard.
 */
import api from '@/api'
import { hoyParaArchivo } from '@/lib/diasDeNegocio'

// ===========================================
// TYPES
// ===========================================

export interface StockMetrics {
  totalPieces: number
  totalValue: number
  availablePieces: number
  soldToday: number
  soldThisWeek: number
}

export interface CategoryStockInfo {
  id: string
  name: string
  color: string | null
  available: number
  sold7d: number
  suggestedPrice: number | null
  coverage: number | null
  alertLevel: 'CRITICAL' | 'WARNING' | 'OK'
  minimumStock: number | null
}

export interface CategoryStockResponse {
  categories: CategoryStockInfo[]
}

export interface StockVsSalesPoint {
  date: string
  stockLevel: number
  salesCount: number
}

export interface StockChartResponse {
  days: StockVsSalesPoint[]
}

export interface StockAlert {
  categoryId: string
  categoryName: string
  categoryColor: string | null
  currentStock: number
  minimumStock: number
  alertLevel: 'CRITICAL' | 'WARNING'
}

export interface StockAlertsResponse {
  alerts: StockAlert[]
}

export interface ConfigureAlertResult {
  success: boolean
}

export interface BulkUploadResult {
  success: boolean
  created: number
  duplicates: string[]
  errors: string[]
  total: number
}

export type Responsible =
  | { kind: 'promoter'; staffId: string; firstName: string; lastName: string }
  | { kind: 'supervisor'; staffId: string; firstName: string; lastName: string }
  | { kind: 'admin_held' }
  | { kind: 'sold'; staffId: string; firstName: string; lastName: string; via: 'promoter' | 'supervisor' }
  | null

export interface StockMovement {
  id: string
  serialNumber: string
  categoryName: string
  type: 'REGISTERED' | 'SOLD' | 'RETURNED' | 'DAMAGED' | 'BULK_UPLOAD'
  timestamp: string
  venueName: string | null
  userName: string | null
  itemCount?: number
  registeredFromVenueName?: string | null
  serialNumbers?: string[]
  soldByName?: string | null
  soldAtVenueName?: string | null
  responsible: Responsible
}

export interface StockMovementsResponse {
  movements: StockMovement[]
  pagination?: {
    page: number
    hasMore: boolean
  }
}

export interface ItemCategory {
  id: string
  name: string
  description: string | null
  color: string | null
  sortOrder: number
  requiresPreRegistration: boolean
  suggestedPrice: number | null
  barcodePattern: string | null
  active: boolean
  createdAt: string
  updatedAt: string
  source?: 'venue' | 'organization'
  // Stats (when includeStats=true)
  totalItems?: number
  availableItems?: number
  soldItems?: number
}

// ===========================================
// API FUNCTIONS
// ===========================================

/**
 * Get stock metrics summary
 */
export const getStockMetrics = async (venueId: string): Promise<StockMetrics> => {
  const response = await api.get(`/api/v1/dashboard/venues/${venueId}/stock/metrics`)
  return response.data.data
}

/**
 * Get stock by category with coverage estimation
 */
export const getCategoryStock = async (venueId: string): Promise<CategoryStockResponse> => {
  const response = await api.get(`/api/v1/dashboard/venues/${venueId}/stock/categories`)
  return response.data.data
}

/**
 * Get stock vs sales trend for chart
 */
export const getStockChart = async (venueId: string, params?: { days?: number }): Promise<StockChartResponse> => {
  const response = await api.get(`/api/v1/dashboard/venues/${venueId}/stock/chart`, { params })
  return response.data.data
}

/**
 * Get low stock alerts
 */
export const getStockAlerts = async (venueId: string): Promise<StockAlertsResponse> => {
  const response = await api.get(`/api/v1/dashboard/venues/${venueId}/stock/alerts`)
  return response.data.data
}

/**
 * Configure stock alert for a category
 */
export const configureStockAlert = async (
  venueId: string,
  data: { categoryId: string; minimumStock: number; alertEnabled: boolean },
): Promise<ConfigureAlertResult> => {
  const response = await api.post(`/api/v1/dashboard/venues/${venueId}/stock/alerts/configure`, data)
  return response.data.data
}

/**
 * Process bulk upload CSV
 */
export const processBulkUpload = async (venueId: string, data: { categoryId: string; csvContent: string }): Promise<BulkUploadResult> => {
  const response = await api.post(`/api/v1/dashboard/venues/${venueId}/stock/bulk-upload`, data)
  return response.data.data
}

/**
 * Bulk upload items to a category
 * Accepts either csvContent or serialNumbers array (compatible with itemCategory.service)
 * For white-label routes - uses /stock/bulk-upload endpoint
 */
export const bulkUploadItems = async (
  venueId: string,
  categoryId: string,
  data: { csvContent?: string; serialNumbers?: string[] },
): Promise<BulkUploadResult> => {
  // Convert serialNumbers to csvContent if provided
  let csvContent = data.csvContent || ''
  if (data.serialNumbers && data.serialNumbers.length > 0) {
    csvContent = data.serialNumbers.join('\n')
  }

  const response = await api.post(`/api/v1/dashboard/venues/${venueId}/stock/bulk-upload`, {
    categoryId,
    csvContent,
  })
  return response.data.data
}

/**
 * Get recent stock movements
 *
 * `dateFrom`/`dateTo` are ISO strings; pass `undefined` to skip the filter.
 */
export const getStockMovements = async (
  venueId: string,
  params?: { limit?: number; page?: number; dateFrom?: string; dateTo?: string; responsibleStaffId?: string },
): Promise<StockMovementsResponse> => {
  const response = await api.get(`/api/v1/dashboard/venues/${venueId}/stock/movements`, { params })
  return response.data.data
}

export interface StockResponsiblesResponse {
  adminHeld: { simsCount: number }
  supervisors: Array<{
    staffId: string
    firstName: string
    lastName: string
    ownSimsCount: number
    teamSimsCount: number
  }>
  promoters: Array<{
    staffId: string
    firstName: string
    lastName: string
    simsCount: number
  }>
}

export const getStockResponsibles = async (venueId: string): Promise<StockResponsiblesResponse> => {
  const response = await api.get(`/api/v1/dashboard/venues/${venueId}/stock/responsibles`)
  return response.data.data
}

/**
 * Get item categories for white-label stock dashboard
 * Uses the /stock/item-categories endpoint which bypasses checkPermission
 * and uses white-label role-based access instead
 */
export const getItemCategories = async (
  venueId: string,
  options: { includeStats?: boolean } = {},
): Promise<{ categories: ItemCategory[] }> => {
  const params = new URLSearchParams()
  if (options.includeStats) {
    params.append('includeStats', 'true')
  }

  const response = await api.get(`/api/v1/dashboard/venues/${venueId}/stock/item-categories${params.toString() ? `?${params}` : ''}`)
  return response.data.data
}

// ===========================================
// ORG-LEVEL STOCK CONTROL TYPES
// ===========================================

export type OrgStockItemStatus = 'AVAILABLE' | 'SOLD' | 'DAMAGED' | 'RETURNED'

export interface OrgStockOverviewItem {
  id: string
  serialNumber: string
  status: OrgStockItemStatus
  categoryId: string
  categoryName: string
  createdAt: string
  soldAt: string | null
  registeredFromVenueId: string | null
  registeredFromVenueName: string | null
  sellingVenueId: string | null
  sellingVenueName: string | null
  currentVenueId: string | null
  currentVenueName: string | null
  createdById: string | null
  createdByName: string | null
  // Org-internal identifier (white-label orgs like PlayTelecom). Optional
  // because older backends won't populate it.
  createdByEmployeeCode?: string | null
  // Chain-of-custody (plan §2.2). Optional for backward-compat with older
  // backend responses (TPV rule: backend supports old clients; here we treat
  // absent fields as ADMIN_HELD + no assignments).
  custodyState?: 'ADMIN_HELD' | 'SUPERVISOR_HELD' | 'PROMOTER_PENDING' | 'PROMOTER_HELD' | 'PROMOTER_REJECTED' | 'SOLD'
  assignedSupervisorId?: string | null
  assignedSupervisorName?: string | null
  assignedSupervisorEmployeeCode?: string | null
  assignedPromoterId?: string | null
  assignedPromoterName?: string | null
  assignedPromoterEmployeeCode?: string | null
  promoterAcceptedAt?: string | null
  promoterRejectedAt?: string | null
}

export interface OrgStockBulkGroup {
  id: string
  firstCreatedAt: string
  lastCreatedAt: string
  categoryId: string
  categoryName: string
  registeredFromVenueId: string | null
  registeredFromVenueName: string | null
  createdById: string | null
  createdByName: string | null
  createdByEmployeeCode?: string | null
  itemCount: number
  serialNumberFirst: string
  serialNumberLast: string
  serialNumbers: string[]
  availableCount: number
  soldCount: number
  damagedCount: number
  returnedCount: number
}

export type OrgStockBulkGroupPageItem = Omit<OrgStockBulkGroup, 'serialNumbers'>

export interface OrgStockBulkGroupsPage {
  groups: OrgStockBulkGroupPageItem[]
  pagination: {
    page: number
    pageSize: number
    total: number
    totalPages: number
  }
}

export interface OrgStockSucursalAggregate {
  venueId: string
  venueName: string
  totalSims: number
  available: number
  sold: number
  damaged: number
  returned: number
  rotacionPct: number
  salesLast7Days: number[]
  lastActivity: string | null
}

export interface OrgStockCategoriaAggregate {
  categoryId: string
  categoryName: string
  totalSims: number
  available: number
  sold: number
  rotacionPct: number
  pctOfTotal: number
  sucursalesConStock: number
  estimatedCoverageDays: number | null
}

export interface OrgStockSummary {
  totalSims: number
  available: number
  sold: number
  damaged: number
  returned: number
  rotacionPct: number
  totalCargas: number
  sucursalesInvolucradas: number
  categoriasActivas: number
  dateRange: { from: string; to: string }
  generatedAt: string
  lastActivity: {
    timestamp: string
    venueName: string
    action: 'UPLOAD' | 'SALE'
  } | null
}

export interface OrgStockOverview {
  summary: OrgStockSummary
  items: OrgStockOverviewItem[]
  bulkGroups: OrgStockBulkGroup[]
  aggregatesBySucursal: OrgStockSucursalAggregate[]
  aggregatesByCategoria: OrgStockCategoriaAggregate[]
}

export interface OrgStockSummaryData {
  summary: OrgStockSummary
  aggregatesBySucursal: OrgStockSucursalAggregate[]
  aggregatesByCategoria: OrgStockCategoriaAggregate[]
}

export interface OrgStockItemsPage {
  items: OrgStockOverviewItem[]
  pagination: {
    page: number
    pageSize: number
    total: number
    totalPages: number
  }
}

export type OrgStockCustodyFilter = 'todos' | 'almacen' | 'pendientes' | 'aceptados' | 'rechazados' | 'vendidos' | 'estancados'

export interface OrgStockCustodyParams extends OrgStockOverviewParams {
  venueId: string
  page?: number
  pageSize?: number
  search?: string
  filter?: OrgStockCustodyFilter
}

export interface OrgStockCustodyPage {
  summary: {
    total: number
    almacen: number
    pendientes: number
    aceptados: number
    rechazados: number
    vendidos: number
    estancados: number
  }
  promoterRanking: Array<{
    id: string
    name: string
    pending: number
    held: number
    sold: number
  }>
  items: OrgStockOverviewItem[]
  pagination: {
    page: number
    pageSize: number
    total: number
    totalPages: number
  }
}

export interface OrgStockOverviewParams {
  dateFrom?: string
  dateTo?: string
}

export interface OrgStockItemsParams extends OrgStockOverviewParams {
  page?: number
  pageSize?: number
  search?: string
  status?: OrgStockItemStatus
  custodyState?: NonNullable<OrgStockOverviewItem['custodyState']>
  custodyStates?: Array<NonNullable<OrgStockOverviewItem['custodyState']>>
  categoryId?: string
  registeredFromVenueId?: string
}

export interface OrgStockBulkGroupsParams extends OrgStockOverviewParams {
  page?: number
  pageSize?: number
  search?: string
  categoryId?: string
  registeredFromVenueId?: string
}

// ===========================================
// ORG-LEVEL API FUNCTIONS
// ===========================================

export const getOrgStockOverview = async (orgId: string, params?: OrgStockOverviewParams): Promise<OrgStockOverview> => {
  const query = new URLSearchParams()
  if (params?.dateFrom) query.set('dateFrom', params.dateFrom)
  if (params?.dateTo) query.set('dateTo', params.dateTo)
  const qs = query.toString()

  const response = await api.get(`/api/v1/dashboard/organizations/${orgId}/stock-control/overview${qs ? `?${qs}` : ''}`)
  return response.data.data
}

export const getOrgStockSummary = async (orgId: string, params?: OrgStockOverviewParams): Promise<OrgStockSummaryData> => {
  const query = new URLSearchParams()
  if (params?.dateFrom) query.set('dateFrom', params.dateFrom)
  if (params?.dateTo) query.set('dateTo', params.dateTo)
  const qs = query.toString()

  const response = await api.get(`/api/v1/dashboard/organizations/${orgId}/stock-control/summary${qs ? `?${qs}` : ''}`)
  return response.data.data
}

export const getOrgStockItems = async (orgId: string, params: OrgStockItemsParams = {}): Promise<OrgStockItemsPage> => {
  const query = new URLSearchParams()
  if (params.page) query.set('page', String(params.page))
  if (params.pageSize) query.set('pageSize', String(params.pageSize))
  if (params.search) query.set('search', params.search)
  if (params.status) query.set('status', params.status)
  if (params.custodyState) query.set('custodyState', params.custodyState)
  if (params.custodyStates?.length) query.set('custodyStates', params.custodyStates.join(','))
  if (params.categoryId) query.set('categoryId', params.categoryId)
  if (params.registeredFromVenueId) query.set('registeredFromVenueId', params.registeredFromVenueId)
  if (params.dateFrom) query.set('dateFrom', params.dateFrom)
  if (params.dateTo) query.set('dateTo', params.dateTo)
  const qs = query.toString()

  const response = await api.get(`/api/v1/dashboard/organizations/${orgId}/stock-control/items${qs ? `?${qs}` : ''}`)
  return response.data.data
}

export const getOrgStockCustody = async (orgId: string, params: OrgStockCustodyParams): Promise<OrgStockCustodyPage> => {
  const query = new URLSearchParams()
  query.set('venueId', params.venueId)
  if (params.page) query.set('page', String(params.page))
  if (params.pageSize) query.set('pageSize', String(params.pageSize))
  if (params.search) query.set('search', params.search)
  if (params.filter) query.set('filter', params.filter)
  if (params.dateFrom) query.set('dateFrom', params.dateFrom)
  if (params.dateTo) query.set('dateTo', params.dateTo)

  const response = await api.get(`/api/v1/dashboard/organizations/${orgId}/stock-control/custody?${query}`)
  return response.data.data
}

/**
 * Explicit export helper: walks bounded 100-row pages only after the user asks
 * for a complete file. Normal screen loads never call this function.
 */
export const getAllOrgStockItemsForExport = async (
  orgId: string,
  params: Omit<OrgStockItemsParams, 'page' | 'pageSize'> = {},
): Promise<OrgStockOverviewItem[]> => {
  const items: OrgStockOverviewItem[] = []
  let page = 1
  let totalPages = 1

  do {
    const result = await getOrgStockItems(orgId, { ...params, page, pageSize: 100 })
    items.push(...result.items)
    totalPages = result.pagination.totalPages
    page += 1
  } while (page <= totalPages)

  return items
}

export const getOrgStockBulkGroups = async (
  orgId: string,
  params: OrgStockBulkGroupsParams = {},
): Promise<OrgStockBulkGroupsPage> => {
  const query = new URLSearchParams()
  if (params.page) query.set('page', String(params.page))
  if (params.pageSize) query.set('pageSize', String(params.pageSize))
  if (params.search) query.set('search', params.search)
  if (params.categoryId) query.set('categoryId', params.categoryId)
  if (params.registeredFromVenueId) query.set('registeredFromVenueId', params.registeredFromVenueId)
  if (params.dateFrom) query.set('dateFrom', params.dateFrom)
  if (params.dateTo) query.set('dateTo', params.dateTo)
  const qs = query.toString()

  const response = await api.get(`/api/v1/dashboard/organizations/${orgId}/stock-control/bulk-groups${qs ? `?${qs}` : ''}`)
  return response.data.data
}

export const downloadOrgStockExport = async (orgId: string, params?: OrgStockOverviewParams): Promise<{ blob: Blob; filename: string }> => {
  const query = new URLSearchParams()
  if (params?.dateFrom) query.set('dateFrom', params.dateFrom)
  if (params?.dateTo) query.set('dateTo', params.dateTo)
  const qs = query.toString()

  const response = await api.get(`/api/v1/dashboard/organizations/${orgId}/stock-control/export.xlsx${qs ? `?${qs}` : ''}`, {
    responseType: 'blob',
  })

  const disposition = (response.headers['content-disposition'] as string) || ''
  const match = /filename="([^"]+)"/.exec(disposition)
  const filename = match ? match[1] : `control-stock-${hoyParaArchivo()}.xlsx`

  return { blob: response.data, filename }
}

// ===========================================
// INVENTARIO POR RESPONSABLE (Ciudad › Supervisor › Promotor)
// ===========================================

/** Las 7 columnas de la tabla. Espeja `ResponsibleCounts` del server. */
export interface ResponsibleCounts {
  assigned: number
  receptionApproved: number
  saleApproved: number
  saleInAdminReview: number
  saleInPromoterReview: number
  saleRejected: number
  inHandToday: number
}

export interface PromoterNode extends ResponsibleCounts {
  promoterId: string
  promoterName: string
}

export interface SupervisorNode extends ResponsibleCounts {
  supervisorId: string | null
  supervisorName: string
  promoters: PromoterNode[]
}

export interface CityNode extends ResponsibleCounts {
  city: string
  supervisors: SupervisorNode[]
}

export interface FilterOption {
  id: string
  name: string
  itemCount: number
}

export interface InventoryFilters {
  receivingVenues: FilterOption[]
  categories: FilterOption[]
  /** Almacén de entrada configurado para la org. `null` = abrir mostrando todo. */
  defaultReceivingVenueId: string | null
}

export interface InventoryByResponsible {
  /** Fila "Total País": ciudades + el renglón de no asignables. */
  total: ResponsibleCounts
  cities: CityNode[]
  /** Promotores dados de baja o sin sucursal. Se muestran SIEMPRE. */
  unassigned: ResponsibleCounts & { label: string; promoters: PromoterNode[] }
  filters: InventoryFilters
}

export interface InventoryByResponsibleParams {
  dateFrom?: string
  dateTo?: string
  /** Filtro "Sucursal Receptora". Sin él se ve TODO lo que el promotor trae en la mano. */
  receivingVenueId?: string | null
  categoryId?: string | null
}

export const getOrgInventoryByResponsible = async (
  orgId: string,
  params?: InventoryByResponsibleParams,
): Promise<InventoryByResponsible> => {
  const query = new URLSearchParams()
  if (params?.dateFrom) query.set('dateFrom', params.dateFrom)
  if (params?.dateTo) query.set('dateTo', params.dateTo)
  if (params?.receivingVenueId) query.set('receivingVenueId', params.receivingVenueId)
  if (params?.categoryId) query.set('categoryId', params.categoryId)
  const qs = query.toString()

  const response = await api.get(`/api/v1/dashboard/organizations/${orgId}/stock-control/by-responsible${qs ? `?${qs}` : ''}`)
  return response.data.data
}
