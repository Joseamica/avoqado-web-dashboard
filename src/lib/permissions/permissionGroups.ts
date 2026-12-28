import { StaffRole } from '@/types'
import { PERMISSION_CATEGORIES, DEFAULT_PERMISSIONS } from './defaultPermissions'
import { SUPER_CATEGORY_KEYS } from './generated/permissionCatalog.generated'
import { includesNormalized } from '@/lib/utils'

/**
 * Permission Groups - Super-category definitions for the redesigned RolePermissions UI
 *
 * This file defines:
 * 1. Super-categories that group related permission categories
 * 2. Dashboard vs TPV permission split
 * 3. Role template metadata for the template selector
 *
 * Design inspiration: Stripe Dashboard, Square Advanced Access, Linear
 */

// ============================================================================
// TYPES
// ============================================================================

export type AccentColor = 'green' | 'blue' | 'purple' | 'orange'

export interface SuperCategory {
  id: string
  titleKey: string // i18n key
  descriptionKey: string // i18n key
  icon: string // Lucide icon name
  accentColor: AccentColor
  categoryKeys: readonly (keyof typeof PERMISSION_CATEGORIES)[]
}

export interface RoleTemplate {
  role: StaffRole
  icon: string // Lucide icon name
  descriptionKey: string // i18n key
  color: string
  permissionCount: number
}

// ============================================================================
// DASHBOARD SUPER-CATEGORIES (21 categories -> 6 super-categories)
// ============================================================================

export const DASHBOARD_SUPER_CATEGORIES: SuperCategory[] = [
  {
    id: 'core-operations',
    titleKey: 'rolePermissions.superCategories.coreOperations',
    descriptionKey: 'rolePermissions.superCategories.coreOperationsDesc',
    icon: 'LayoutDashboard',
    accentColor: 'blue',
    categoryKeys: SUPER_CATEGORY_KEYS['core-operations'],
  },
  {
    id: 'sales-orders',
    titleKey: 'rolePermissions.superCategories.salesOrders',
    descriptionKey: 'rolePermissions.superCategories.salesOrdersDesc',
    icon: 'ShoppingCart',
    accentColor: 'green',
    categoryKeys: SUPER_CATEGORY_KEYS['sales-orders'],
  },
  {
    id: 'operations',
    titleKey: 'rolePermissions.superCategories.operations',
    descriptionKey: 'rolePermissions.superCategories.operationsDesc',
    icon: 'Settings',
    accentColor: 'purple',
    categoryKeys: SUPER_CATEGORY_KEYS['operations'],
  },
  {
    id: 'customer-experience',
    titleKey: 'rolePermissions.superCategories.customerExperience',
    descriptionKey: 'rolePermissions.superCategories.customerExperienceDesc',
    icon: 'Star',
    accentColor: 'orange',
    categoryKeys: SUPER_CATEGORY_KEYS['customer-experience'],
  },
  {
    id: 'team-settings',
    titleKey: 'rolePermissions.superCategories.teamSettings',
    descriptionKey: 'rolePermissions.superCategories.teamSettingsDesc',
    icon: 'Building',
    accentColor: 'blue',
    categoryKeys: SUPER_CATEGORY_KEYS['team-settings'],
  },
  {
    id: 'marketing-loyalty',
    titleKey: 'rolePermissions.superCategories.marketingLoyalty',
    descriptionKey: 'rolePermissions.superCategories.marketingLoyaltyDesc',
    icon: 'Heart',
    accentColor: 'purple',
    categoryKeys: SUPER_CATEGORY_KEYS['marketing-loyalty'],
  },
]

// ============================================================================
// TPV SUPER-CATEGORIES (11 categories -> 4 super-categories)
// ============================================================================

export const TPV_SUPER_CATEGORIES: SuperCategory[] = [
  {
    id: 'terminal-operations',
    titleKey: 'rolePermissions.superCategories.terminalOperations',
    descriptionKey: 'rolePermissions.superCategories.terminalOperationsDesc',
    icon: 'Monitor',
    accentColor: 'blue',
    categoryKeys: SUPER_CATEGORY_KEYS['terminal-operations'],
  },
  {
    id: 'tpv-orders-payments',
    titleKey: 'rolePermissions.superCategories.tpvOrdersPayments',
    descriptionKey: 'rolePermissions.superCategories.tpvOrdersPaymentsDesc',
    icon: 'CreditCard',
    accentColor: 'green',
    categoryKeys: SUPER_CATEGORY_KEYS['tpv-orders-payments'],
  },
  {
    id: 'floor-management',
    titleKey: 'rolePermissions.superCategories.floorManagement',
    descriptionKey: 'rolePermissions.superCategories.floorManagementDesc',
    icon: 'Grid3x3',
    accentColor: 'purple',
    categoryKeys: SUPER_CATEGORY_KEYS['floor-management'],
  },
  {
    id: 'staff-customers',
    titleKey: 'rolePermissions.superCategories.staffCustomers',
    descriptionKey: 'rolePermissions.superCategories.staffCustomersDesc',
    icon: 'Users',
    accentColor: 'orange',
    categoryKeys: SUPER_CATEGORY_KEYS['staff-customers'],
  },
]

// ============================================================================
// ROLE TEMPLATES
// ============================================================================

/**
 * Get the number of permissions for a role (handles wildcard)
 */
function getPermissionCount(role: StaffRole): number {
  const perms = DEFAULT_PERMISSIONS[role]
  if (perms.includes('*:*')) {
    // Count all available permissions
    return Object.values(PERMISSION_CATEGORIES).reduce((sum, cat) => sum + cat.permissions.length, 0)
  }
  return perms.length
}

/**
 * Role template metadata for the template selector
 * Only includes roles that can be used as templates (not SUPERADMIN)
 */
export const ROLE_TEMPLATES: RoleTemplate[] = [
  {
    role: StaffRole.ADMIN,
    icon: 'ShieldCheck',
    descriptionKey: 'rolePermissions.templates.adminDesc',
    color: 'indigo',
    permissionCount: getPermissionCount(StaffRole.ADMIN),
  },
  {
    role: StaffRole.OWNER,
    icon: 'Crown',
    descriptionKey: 'rolePermissions.templates.ownerDesc',
    color: 'amber',
    permissionCount: getPermissionCount(StaffRole.OWNER),
  },
  {
    role: StaffRole.MANAGER,
    icon: 'Briefcase',
    descriptionKey: 'rolePermissions.templates.managerDesc',
    color: 'blue',
    permissionCount: getPermissionCount(StaffRole.MANAGER),
  },
  {
    role: StaffRole.CASHIER,
    icon: 'Wallet',
    descriptionKey: 'rolePermissions.templates.cashierDesc',
    color: 'green',
    permissionCount: getPermissionCount(StaffRole.CASHIER),
  },
  {
    role: StaffRole.WAITER,
    icon: 'UtensilsCrossed',
    descriptionKey: 'rolePermissions.templates.waiterDesc',
    color: 'orange',
    permissionCount: getPermissionCount(StaffRole.WAITER),
  },
  {
    role: StaffRole.KITCHEN,
    icon: 'ChefHat',
    descriptionKey: 'rolePermissions.templates.kitchenDesc',
    color: 'red',
    permissionCount: getPermissionCount(StaffRole.KITCHEN),
  },
  {
    role: StaffRole.HOST,
    icon: 'UserCircle',
    descriptionKey: 'rolePermissions.templates.hostDesc',
    color: 'teal',
    permissionCount: getPermissionCount(StaffRole.HOST),
  },
  {
    role: StaffRole.VIEWER,
    icon: 'Eye',
    descriptionKey: 'rolePermissions.templates.viewerDesc',
    color: 'gray',
    permissionCount: getPermissionCount(StaffRole.VIEWER),
  },
]

// ============================================================================
// HELPER FUNCTIONS
// ============================================================================

/**
 * Get categories for a super-category
 */
export function getCategoriesForSuperCategory(superCategory: SuperCategory) {
  return superCategory.categoryKeys.map(key => ({
    key,
    ...PERMISSION_CATEGORIES[key],
  }))
}

/**
 * Get all permissions for a super-category
 */
export function getPermissionsForSuperCategory(superCategory: SuperCategory): string[] {
  return superCategory.categoryKeys.flatMap(key => PERMISSION_CATEGORIES[key].permissions)
}

/**
 * Get all dashboard permissions
 */
export function getAllDashboardPermissions(): string[] {
  return DASHBOARD_SUPER_CATEGORIES.flatMap(getPermissionsForSuperCategory)
}

/**
 * Get all TPV permissions
 */
export function getAllTpvPermissions(): string[] {
  return TPV_SUPER_CATEGORIES.flatMap(getPermissionsForSuperCategory)
}

/**
 * Detect which template (if any) matches the current permissions
 * Returns the role if exact match, 'custom' if modified, or null if no base detected
 */
export function detectMatchingTemplate(currentPermissions: string[], targetRole: StaffRole): StaffRole | 'custom' | null {
  const currentSet = new Set(currentPermissions)

  // Check if it's a wildcard match
  if (currentSet.has('*:*')) {
    // Check if the target role's default is also wildcard
    if (DEFAULT_PERMISSIONS[targetRole].includes('*:*')) {
      return targetRole
    }
    // Otherwise it's custom (upgraded to wildcard)
    return 'custom'
  }

  // Get all permissions for comparison
  const allPermissions = Object.values(PERMISSION_CATEGORIES).flatMap(cat => cat.permissions)

  // Check against each role template
  for (const template of ROLE_TEMPLATES) {
    const templatePerms = DEFAULT_PERMISSIONS[template.role]

    // Handle wildcard templates
    if (templatePerms.includes('*:*')) {
      // Check if current has all permissions
      const hasAll = allPermissions.every(p => currentSet.has(p))
      if (hasAll && currentSet.size === allPermissions.length) {
        return template.role
      }
      continue
    }

    // Exact match check
    if (templatePerms.length === currentPermissions.length) {
      const templateSet = new Set(templatePerms)
      const isExactMatch = currentPermissions.every(p => templateSet.has(p))
      if (isExactMatch) {
        return template.role
      }
    }
  }

  // No exact match found
  return 'custom'
}

/**
 * Get relevant templates for a target role
 * Shows templates that make sense given the role hierarchy
 */
export function getRelevantTemplates(targetRole: StaffRole): RoleTemplate[] {
  // For roles with wildcard (*:*), show all templates
  if (DEFAULT_PERMISSIONS[targetRole].includes('*:*')) {
    return ROLE_TEMPLATES
  }

  // For other roles, show templates with same or fewer permissions
  const targetCount = getPermissionCount(targetRole)

  return ROLE_TEMPLATES.filter(template => {
    // Always include the same role
    if (template.role === targetRole) return true
    // Include templates with fewer or equal permissions
    return template.permissionCount <= targetCount * 1.5 // Allow some flexibility
  })
}

/**
 * Check if a permission belongs to Dashboard or TPV
 */
export function getPermissionPlatform(permission: string): 'dashboard' | 'tpv' | 'both' {
  const dashboardPerms = new Set(getAllDashboardPermissions())
  const tpvPerms = new Set(getAllTpvPermissions())

  const inDashboard = dashboardPerms.has(permission)
  const inTpv = tpvPerms.has(permission)

  if (inDashboard && inTpv) return 'both'
  if (inTpv) return 'tpv'
  return 'dashboard'
}

/**
 * Categorías de un módulo (VenueModule), no de un plan: sólo las ve la tienda que lo tiene (founder, 2-nov y 26-dic).
 * A las demás no les sirven y confunden: un dueño marcó «Retirar efectivo» de CASH_OUT creyendo que era sacar dinero de la caja,
 * que es `cash-drawer:pay-out` (hz:99e19f75:D27). El módulo es el que prende la función en el SERVIDOR, así ninguna queda viva sin casilla.
 * «Inventario serializado» NO va aquí: también se vende por plan.
 * Esconder una categoría no toca lo seleccionado: lo que el rol o el conjunto ya tiene se guarda igual.
 */
const CATEGORY_REQUIRED_MODULE: Partial<Record<keyof typeof PERMISSION_CATEGORIES, readonly string[]>> = {
  SALE_VERIFICATIONS: ['SERIALIZED_INVENTORY'],
  CASH_OUT: ['SERIALIZED_INVENTORY'],
  MANUAL_SALES: ['SERIALIZED_INVENTORY'],
  // Con cualquiera de los dos: el stock de la marca blanca funciona aunque el de números de serie esté apagado.
  INVENTORY_ORG: ['SERIALIZED_INVENTORY', 'WHITE_LABEL_DASHBOARD'],
  GOALS: ['WHITE_LABEL_DASHBOARD'],
}

const laVe = (key: keyof typeof PERMISSION_CATEGORIES, hasModule: (moduleCode: string) => boolean) =>
  CATEGORY_REQUIRED_MODULE[key]?.some(hasModule) ?? true

export function filterCategoriesByModules(superCategories: SuperCategory[], hasModule: (moduleCode: string) => boolean): SuperCategory[] {
  return superCategories
    .map(superCat => ({ ...superCat, categoryKeys: superCat.categoryKeys.filter(key => laVe(key, hasModule)) }))
    .filter(superCat => superCat.categoryKeys.length > 0)
}

/**
 * Sin los permisos cuya casilla este negocio no ve por módulo. Sólo para DECIR a qué da acceso un puesto, nunca para guardar: la
 * sesión puede traer los módulos de hace rato y la lista quedaría mal para siempre (hz:99e19f75:D27, auditoría r2 #4).
 */
export function sinCasillasDeOtroModulo(permisos: readonly string[], hasModule: (moduleCode: string) => boolean): string[] {
  const escondidos = new Set<string>(
    (Object.keys(CATEGORY_REQUIRED_MODULE) as Array<keyof typeof PERMISSION_CATEGORIES>)
      .filter(key => !laVe(key, hasModule))
      .flatMap(key => PERMISSION_CATEGORIES[key].permissions),
  )
  return permisos.filter(p => !escondidos.has(p))
}

type Traductor = (key: string, options?: { defaultValue?: string; categoria?: string; accion?: string }) => string

/**
 * Descriptive label for a permission.
 * Looks up `permissionLabels.<key>` first, falls back to generic action label.
 */
export function formatPermissionLabel(permission: string, t: Traductor) {
  const labelKey = `rolePermissions.permissionLabels.${permission.replace(/:/g, '_')}`
  const explicitLabel = t(labelKey, { defaultValue: '' })
  if (explicitLabel) return explicitLabel

  // Comodines («incluido en…» del editor de conjuntos): se nombran por lo que abarcan, nunca con el asterisco crudo.
  const [recurso, accionDelComodin] = permission.split(':')
  if (permission === '*:*') return t('rolePermissions.comodin.todo', { defaultValue: 'Acceso completo' })
  if (accionDelComodin === '*') {
    const clave = (Object.keys(PERMISSION_CATEGORIES) as Array<keyof typeof PERMISSION_CATEGORIES>).find(k =>
      PERMISSION_CATEGORIES[k].permissions.some(p => p.startsWith(`${recurso}:`)),
    )
    const categoria = clave
      ? t(`rolePermissions.categories.${String(clave).toLowerCase()}`, { defaultValue: PERMISSION_CATEGORIES[clave].label })
      : recurso
    return t('rolePermissions.comodin.recurso', { categoria, defaultValue: 'Todo en «{{categoria}}»' })
  }
  if (recurso === '*') {
    const accion = t(`rolePermissions.actions.${accionDelComodin}`, { defaultValue: accionDelComodin })
    return t('rolePermissions.comodin.accion', { accion, defaultValue: '«{{accion}}» en todo' })
  }

  const parts = permission.split(':')
  const action = parts.slice(1).join(':')
  const actionKey = `rolePermissions.actions.${action}`
  const actionLabel = t(actionKey, { defaultValue: '' })
  return (
    actionLabel ||
    parts
      .slice(1)
      .map(part => t(`rolePermissions.actions.${part}`, { defaultValue: part.charAt(0).toUpperCase() + part.slice(1) }))
      .join(': ')
  )
}

/** ¿Este permiso coincide con lo que se busca? Por lo que el dueño lee en pantalla, o por su nombre interno. */
export function permisoCoincide(permission: string, searchTerm: string, t: Traductor) {
  return includesNormalized(permission ?? '', searchTerm) || includesNormalized(formatPermissionLabel(permission ?? '', t), searchTerm)
}

/** Los permisos de una categoría que se ven al buscar: todos si coincide su nombre, y si no, sólo los que coinciden. */
export function permisosQueCoinciden(categoryKey: string, searchTerm: string, t: Traductor): readonly string[] {
  const category = PERMISSION_CATEGORIES[categoryKey as keyof typeof PERMISSION_CATEGORIES]
  if (!category) return []
  if (!searchTerm.trim()) return category.permissions
  const nombre = t(`rolePermissions.categories.${categoryKey.toLowerCase()}`, { defaultValue: category.label })
  if (includesNormalized(nombre, searchTerm)) return category.permissions
  return category.permissions.filter(p => permisoCoincide(p, searchTerm, t))
}

/** Qué categoría queda abierta al buscar: la misma si sigue en los resultados, y si no, la primera que sí coincide. */
export function categoriaTrasBuscar(superCategories: SuperCategory[], selectedKey: string | null, searchTerm: string): string | null {
  if (!searchTerm.trim()) return selectedKey
  const claves = superCategories.flatMap(s => s.categoryKeys as readonly string[])
  if (selectedKey && claves.includes(selectedKey)) return selectedKey
  return claves[0] ?? selectedKey
}

/**
 * Filter permissions by search term
 */
export function filterPermissionsBySearch(superCategories: SuperCategory[], searchTerm: string, t: Traductor): SuperCategory[] {
  if (!searchTerm.trim()) return superCategories

  return superCategories
    .map(superCat => ({
      ...superCat,
      categoryKeys: superCat.categoryKeys.filter(key => permisosQueCoinciden(key, searchTerm, t).length > 0),
    }))
    .filter(superCat => superCat.categoryKeys.length > 0) as SuperCategory[]
}
