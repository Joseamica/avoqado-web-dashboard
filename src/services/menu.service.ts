import api from '@/api'
import type { Menu, MenuCategory, CreateMenuDto, UpdateMenuDto, CloneMenuDto, Product, ModifierGroup, Modifier } from '@/types'
import type { ConfigDeLectura } from '@/lib/reintentoSinPermiso'
import { includesNormalized } from '@/lib/utils'

// ==========================================
// MENU OPERATIONS
// ==========================================

/**
 * Get all menus for a venue
 */
export const getMenus = async (venueId: string): Promise<Menu[]> => {
  const response = await api.get(`/api/v1/dashboard/venues/${venueId}/menus`)
  return response.data
}

/**
 * Get a single menu by ID
 */
export const getMenu = async (venueId: string, menuId: string): Promise<Menu> => {
  const response = await api.get(`/api/v1/dashboard/venues/${venueId}/menus/${menuId}`)
  return response.data
}

/**
 * Create a new menu
 */
export const createMenu = async (venueId: string, menuData: CreateMenuDto): Promise<Menu> => {
  const response = await api.post(`/api/v1/dashboard/venues/${venueId}/menus`, menuData)
  return response.data
}

/**
 * Update an existing menu
 */
export const updateMenu = async (venueId: string, menuId: string, menuData: UpdateMenuDto): Promise<Menu> => {
  const response = await api.patch(`/api/v1/dashboard/venues/${venueId}/menus/${menuId}`, menuData)
  return response.data
}

/**
 * Delete a menu
 */
export const deleteMenu = async (venueId: string, menuId: string): Promise<void> => {
  await api.delete(`/api/v1/dashboard/venues/${venueId}/menus/${menuId}`)
}

/**
 * Clone a menu
 */
export const cloneMenu = async (venueId: string, menuId: string, cloneData: CloneMenuDto): Promise<Menu> => {
  const response = await api.post(`/api/v1/dashboard/venues/${venueId}/menus/${menuId}/clone`, cloneData)
  return response.data
}

/**
 * Reorder menus by display order
 */
export const reorderMenus = async (venueId: string, menus: { id: string; displayOrder: number }[]): Promise<void> => {
  await api.post(`/api/v1/dashboard/venues/${venueId}/menus/reorder`, menus)
}

// ==========================================
// MENU CATEGORIES OPERATIONS
// ==========================================

/**
 * Get all menu categories for a venue
 */
export const getMenuCategories = async (venueId: string): Promise<MenuCategory[]> => {
  const response = await api.get(`/api/v1/dashboard/venues/${venueId}/menucategories`)
  return response.data
}

/**
 * Get a single menu category by ID
 */
export const getMenuCategory = async (venueId: string, categoryId: string): Promise<MenuCategory> => {
  const response = await api.get(`/api/v1/dashboard/venues/${venueId}/menucategories/${categoryId}`)
  return response.data
}

/**
 * Create a new menu category
 */
export const createMenuCategory = async (venueId: string, categoryData: any): Promise<MenuCategory> => {
  const response = await api.post(`/api/v1/dashboard/venues/${venueId}/menucategories`, categoryData)
  return response.data
}

/**
 * Update an existing menu category
 */
export const updateMenuCategory = async (venueId: string, categoryId: string, categoryData: any): Promise<MenuCategory> => {
  const response = await api.patch(`/api/v1/dashboard/venues/${venueId}/menucategories/${categoryId}`, categoryData)
  return response.data
}

/**
 * Delete a menu category
 */
export const deleteMenuCategory = async (venueId: string, categoryId: string): Promise<void> => {
  await api.delete(`/api/v1/dashboard/venues/${venueId}/menucategories/${categoryId}`)
}

/**
 * Reorder menu categories
 */
export const reorderMenuCategories = async (venueId: string, categories: { id: string; displayOrder: number }[]): Promise<void> => {
  await api.post(`/api/v1/dashboard/venues/${venueId}/menucategories/reorder`, categories)
}

// ===========================
// PRODUCT SERVICES
// ===========================

/**
 * Get all products for a venue
 */
export const getProducts = async (
  venueId: string,
  options?: {
    orderBy?: 'displayOrder' | 'name'
    categoryId?: string
    includeRecipe?: boolean
    includeModifiers?: boolean
  },
): Promise<Product[]> => {
  const params = new URLSearchParams()
  if (options?.orderBy) params.append('orderBy', options.orderBy)
  if (options?.categoryId) params.append('categoryId', options.categoryId)
  if (options?.includeRecipe) params.append('includeRecipe', 'true')
  // The recipe + modifier trees default ON server-side (backward-compatible). Callers that only
  // need id/name/price OPT OUT with includeRecipe/includeModifiers:false to skip the deep includes
  // — a big speed win on large catalogs (this list is fanned out to ~10 dashboard pages).
  if (options?.includeRecipe === false) params.append('includeRecipe', 'false')
  if (options?.includeModifiers === false) params.append('includeModifiers', 'false')

  const url = `/api/v1/dashboard/venues/${venueId}/products${params.toString() ? `?${params.toString()}` : ''}`
  const response = await api.get(url)
  return (response.data?.data ?? response.data) as Product[]
}

/**
 * Get a specific product by ID
 */
export const getProduct = async (venueId: string, productId: string, config?: ConfigDeLectura): Promise<Product> => {
  const response = await api.get(`/api/v1/dashboard/venues/${venueId}/products/${productId}`, config)
  return (response.data?.data ?? response.data) as Product
}

/**
 * Create a new product
 */
export interface CreateProductPayload extends Record<string, unknown> {
  sku: string
  name: string
  gtin?: string
}

export function normalizeCreateProductPayload<T extends CreateProductPayload>(productData: T): Omit<T, 'gtin'> & { gtin?: string } {
  const trimmedGtin = productData.gtin?.trim()
  const { gtin: _gtin, ...rest } = productData
  return trimmedGtin ? { ...rest, gtin: trimmedGtin } : rest
}

export const createProduct = async (venueId: string, productData: CreateProductPayload): Promise<Product> => {
  const response = await api.post(`/api/v1/dashboard/venues/${venueId}/products`, normalizeCreateProductPayload(productData))
  return (response.data?.data ?? response.data) as Product
}

interface LegacyProductSearchCandidate {
  name?: string | null
  sku?: string | null
  gtin?: string | null
  category?: { name?: string | null } | null
  modifierGroups?: Array<{ group?: { name?: string | null } | null }> | null
}

export function matchesLegacyProductSearch(product: LegacyProductSearchCandidate, searchTerm: string): boolean {
  return (
    includesNormalized(product.name ?? '', searchTerm) ||
    includesNormalized(product.sku ?? '', searchTerm) ||
    includesNormalized(product.gtin ?? '', searchTerm) ||
    includesNormalized(product.category?.name ?? '', searchTerm) ||
    product.modifierGroups?.some(group => includesNormalized(group.group?.name ?? '', searchTerm)) === true
  )
}

/**
 * Update an existing product
 */
export const updateProduct = async (venueId: string, productId: string, productData: any): Promise<Product> => {
  const response = await api.put(`/api/v1/dashboard/venues/${venueId}/products/${productId}`, productData)
  return (response.data?.data ?? response.data) as Product
}

/** Una marca del negocio (hz:5fad4f26:D18): la forma que más productos usan y cuántos productos vivos la llevan. */
export type MarcaDelNegocio = { name: string; products: number }

/** Las marcas de los productos del negocio, para el selector «Marca» de la ficha (una por marca, en orden alfabético). */
export const getProductBrands = async (venueId: string): Promise<MarcaDelNegocio[]> => {
  const response = await api.get(`/api/v1/dashboard/venues/${venueId}/product-brands`)
  return response.data?.data ?? []
}

/** IVA por producto (plan 6b): estado del negocio — encendido o apagado, bloqueos y avisos. Informativo; la decisión es al guardar. */
export type BloqueoIva = { codigo: string; mensaje: string; comoArreglar: string }
export type AvisoIva = { codigo: 'APARATO_VIEJO' | 'POS_SIN_IDENTIDAD'; mensaje: string }
export type EstadoIvaPorProducto = {
  encendido: boolean
  habilitadoAt: string | null
  contabilidad: boolean
  bloqueos: BloqueoIva[]
  avisos: AvisoIva[]
  /** Sólo cuando hay más avisos que los que trae `avisos` (el servidor manda a lo más 20). */
  avisosTotal?: number
  facturasSinSello: Array<{ cfdiId: string; folio: string; motivo: string }>
  /** El servidor lo manda cuando ya hubo una revisión del negocio (opcional: versiones viejas del servidor no lo traen). */
  revisado?: boolean
}
export const IVA_QUERY_KEY = (venueId: string) => ['iva-por-producto', venueId] as const
export const getIvaPorProducto = async (venueId: string): Promise<EstadoIvaPorProducto> => {
  const response = await api.get(`/api/v1/dashboard/venues/${venueId}/iva-por-producto`)
  return (response.data?.data ?? response.data) as EstadoIvaPorProducto
}

/**
 * Delete a product
 */
export const deleteProduct = async (venueId: string, productId: string): Promise<void> => {
  await api.delete(`/api/v1/dashboard/venues/${venueId}/products/${productId}`)
}

/**
 * Reorder products
 */
export const reorderProducts = async (venueId: string, products: { id: string; displayOrder: number }[]): Promise<void> => {
  await api.put(`/api/v1/dashboard/venues/${venueId}/products/reorder`, products)
}

// ===========================
// MODIFIER GROUP SERVICES
// ===========================

/**
 * Get all modifier groups for a venue
 */
export const getModifierGroups = async (venueId: string): Promise<ModifierGroup[]> => {
  const response = await api.get(`/api/v1/dashboard/venues/${venueId}/modifier-groups`)
  // Los extras archivados no se ofrecen en ningún selector, conteo ni exportación. Sólo `getModifierGroup` los trae, para reactivarlos.
  return (response.data as ModifierGroup[]).map(group => ({ ...group, modifiers: group.modifiers?.filter(m => m.active !== false) }))
}

/**
 * Get a specific modifier group by ID
 */
export const getModifierGroup = async (venueId: string, modifierGroupId: string): Promise<ModifierGroup> => {
  const response = await api.get(`/api/v1/dashboard/venues/${venueId}/modifier-groups/${modifierGroupId}`)
  return response.data
}

/**
 * Create a new modifier group
 */
export const createModifierGroup = async (venueId: string, modifierGroupData: any): Promise<ModifierGroup> => {
  const response = await api.post(`/api/v1/dashboard/venues/${venueId}/modifier-groups`, modifierGroupData)
  return response.data
}

/**
 * Update an existing modifier group
 */
export const updateModifierGroup = async (venueId: string, modifierGroupId: string, modifierGroupData: any): Promise<ModifierGroup> => {
  const response = await api.put(`/api/v1/dashboard/venues/${venueId}/modifier-groups/${modifierGroupId}`, modifierGroupData)
  return response.data
}

/**
 * Delete a modifier group
 */
export const deleteModifierGroup = async (venueId: string, modifierGroupId: string): Promise<void> => {
  await api.delete(`/api/v1/dashboard/venues/${venueId}/modifier-groups/${modifierGroupId}`)
}

// ===========================
// MODIFIER SERVICES
// ===========================

/**
 * Get all modifiers for a modifier group
 */
export const getModifiers = async (venueId: string, modifierGroupId: string): Promise<Modifier[]> => {
  const response = await api.get(`/api/v1/dashboard/venues/${venueId}/modifier-groups/${modifierGroupId}/modifiers`)
  return response.data
}

/**
 * Get a specific modifier by ID
 */
export const getModifier = async (venueId: string, modifierGroupId: string, modifierId: string): Promise<Modifier> => {
  const response = await api.get(`/api/v1/dashboard/venues/${venueId}/modifier-groups/${modifierGroupId}/modifiers/${modifierId}`)
  return response.data
}

/**
 * Create a new modifier
 */
/** Platillo del menú que un extra puede «ser» (encargo 27771e), tal como lo devuelve el buscador acotado del servidor. */
export interface LinkableProduct {
  id: string
  name: string
  active: boolean
  categoryName: string | null
  inventoryMethod: 'QUANTITY' | 'RECIPE' | null
  linkable: boolean
  /** `DEDUCT_NEEDS_PREMIUM`: lleva inventario y el negocio no tiene Premium (descontar es Premium, founder 20-nov). */
  blockedReason: 'NOT_INVENTORIED' | 'SOLD_BY_WEIGHT' | 'DEDUCT_NEEDS_PREMIUM' | null
}

export interface LinkableProductsPage {
  data: LinkableProduct[]
  total: number
  hasMore: boolean
  nextCursor: string | null
}

/** Busca platillos para ligar a un extra: página acotada en el servidor (nunca el menú entero). */
export const searchLinkableProducts = async (
  venueId: string,
  params: { search?: string; cursor?: string | null; limit?: number },
): Promise<LinkableProductsPage> => {
  const query = new URLSearchParams()
  if (params.search) query.append('search', params.search)
  if (params.cursor) query.append('cursor', params.cursor)
  if (params.limit) query.append('limit', String(params.limit))
  const qs = query.toString()
  const response = await api.get(`/api/v1/dashboard/venues/${venueId}/modifier-linkable-products${qs ? `?${qs}` : ''}`)
  return response.data as LinkableProductsPage
}

export const createModifier = async (venueId: string, modifierGroupId: string, modifierData: any): Promise<Modifier> => {
  const response = await api.post(`/api/v1/dashboard/venues/${venueId}/modifier-groups/${modifierGroupId}/modifiers`, modifierData)
  return response.data
}

/**
 * Update an existing modifier
 */
export const updateModifier = async (
  venueId: string,
  modifierGroupId: string,
  modifierId: string,
  modifierData: any,
): Promise<Modifier> => {
  const response = await api.put(
    `/api/v1/dashboard/venues/${venueId}/modifier-groups/${modifierGroupId}/modifiers/${modifierId}`,
    modifierData,
  )
  return response.data
}

/**
 * Quitar un extra lo archiva, nunca lo borra: el borrado real le cambia el precio a las ligas ya enviadas,
 * se lo quita al reporte y rechaza las ventas sin red que lo traen (founder, 9-nov-2026).
 */
export const archiveModifier = async (venueId: string, modifierGroupId: string, modifierId: string): Promise<void> => {
  await api.patch(`/api/v1/dashboard/venues/${venueId}/modifier-groups/${modifierGroupId}/modifiers/${modifierId}`, { active: false })
}

// ===========================
// PRODUCT <-> MODIFIER GROUP ASSIGNMENTS
// ===========================

/**
 * Assign a modifier group to a product
 */
export const assignModifierGroupToProduct = async (
  venueId: string,
  productId: string,
  data: { modifierGroupId: string; displayOrder?: number },
): Promise<unknown> => {
  const response = await api.post(
    `/api/v1/dashboard/venues/${venueId}/products/${productId}/modifier-groups`,
    data,
  )
  return response.data
}

/**
 * Remove a modifier group from a product
 */
export const removeModifierGroupFromProduct = async (
  venueId: string,
  productId: string,
  modifierGroupId: string,
): Promise<void> => {
  await api.delete(
    `/api/v1/dashboard/venues/${venueId}/products/${productId}/modifier-groups/${modifierGroupId}`,
  )
}
