import {
  AlertTriangle,
  Award,
  BarChart3,
  BookOpen,
  Building,
  CalendarDays,
  ClipboardList,
  Clock,
  CreditCard,
  DollarSign,
  Eye,
  FileSpreadsheet,
  FlaskConical,
  Gem,
  HandCoins,
  Handshake,
  Home,
  LayoutDashboard,
  Code2,
  Link2,
  Package,
  Receipt,
  Settings,
  Settings2,
  Shield,
  ShoppingCart,
  Smartphone,
  Star,
  Store,
  Tag,
  TrendingUp,
  UserCog,
  Users,
  UtensilsCrossed,
  Wallet,
  Warehouse,
  Zap,
  Search,
  LucideIcon,
  AlertCircle,
  RefreshCw,
  Monitor,
  Calculator,
  Inbox,
  Landmark,
  ChefHat,
  Percent,
  Scale,
  Upload,
  Truck,
  Tags,
  ShoppingBag,
} from 'lucide-react'
import * as React from 'react'
import { useQueryClient } from '@tanstack/react-query'

import { NavMain } from '@/components/Sidebar/nav-main'
import { useVerCostos } from '@/hooks/use-ver-costos'
import { NavUser } from '@/components/Sidebar/nav-user'
import { VenuesSwitcher } from '@/components/Sidebar/venues-switcher'
// TEMP: "Asistente IA" deshabilitado por ahora. No borrar — solo comentado para que no aparezca en el sidebar.
// import { ChatBubble } from '@/components/Chatbot'
import { AcceptPaymentTrigger } from '@/components/Sidebar/AcceptPaymentTrigger'
import { Sidebar, SidebarContent, SidebarFooter, SidebarHeader, SidebarRail, useSidebar } from '@/components/ui/sidebar'
import { useAuth } from '@/context/AuthContext'
import { SessionVenue, User, Venue } from '@/types'
import { useTranslation } from 'react-i18next'
import { useAccess } from '@/hooks/use-access'
import { useVenueTier } from '@/hooks/use-tier-feature-access'
import { canAccessOperationalFeatures } from '@/lib/kyc-utils'
import { useWhiteLabelConfig, getFeatureRoute } from '@/hooks/useWhiteLabelConfig'
import { useTerminology } from '@/hooks/use-terminology'
import { useHasOpenCashMachineDoubts } from '@/hooks/use-cash-machine-doubts'
import { useEncargosEnElMenu } from '@/hooks/use-work-orders'
import api from '@/api'
import { cn } from '@/lib/utils'

// ============================================
// Icon Mapping for White-Label Navigation
// ============================================

const ICON_MAP: Record<string, LucideIcon> = {
  Award,
  BarChart3,
  CalendarDays,
  ClipboardList,
  Clock,
  CreditCard,
  DollarSign,
  Eye,
  FileSpreadsheet,
  Gem,
  HandCoins,
  Handshake,
  Home,
  LayoutDashboard,
  Package,
  Receipt,
  Settings,
  Settings2,
  Shield,
  ShoppingCart,
  Smartphone,
  Star,
  Store,
  Tag,
  TrendingUp,
  UserCog,
  Users,
  UtensilsCrossed,
  Wallet,
  Warehouse,
}

/**
 * Default icon per feature code — used when the WL config doesn't specify one.
 * Mirrors the icons defined in feature-registry.ts.
 */
const FEATURE_DEFAULT_ICON: Record<string, string> = {
  // Avoqado core
  AVOQADO_DASHBOARD: 'LayoutDashboard',
  AVOQADO_ORDERS: 'ClipboardList',
  AVOQADO_PAYMENTS: 'CreditCard',
  AVOQADO_MENU: 'UtensilsCrossed',
  AVOQADO_INVENTORY: 'Warehouse',
  AVOQADO_TEAM: 'Users',
  AVOQADO_CUSTOMERS: 'Users',
  AVOQADO_TPVS: 'Smartphone',
  AVOQADO_BALANCE: 'Wallet',
  AVOQADO_PROMOTIONS: 'Tag',
  AVOQADO_ANALYTICS: 'TrendingUp',
  AVOQADO_SHIFTS: 'Clock',
  AVOQADO_COMMISSIONS: 'DollarSign',
  AVOQADO_LOYALTY: 'Award',
  AVOQADO_REVIEWS: 'Star',
  AVOQADO_REPORTS: 'BarChart3',
  AVOQADO_RESERVATIONS: 'CalendarDays',
  AVOQADO_SETTINGS: 'Settings2',
  // Module-specific
  COMMAND_CENTER: 'LayoutDashboard',
  SERIALIZED_STOCK: 'Package',
  PROMOTERS_AUDIT: 'Users',
  STORES_ANALYSIS: 'Store',
  MANAGERS_DASHBOARD: 'UserCog',
  SALES_REPORT: 'Receipt',
  SUPERVISOR_DASHBOARD: 'Eye',
  TPV_CONFIGURATION: 'Smartphone',
  CLOSING_REPORT: 'FileSpreadsheet',
  USERS_MANAGEMENT: 'Users',
  APPRAISALS: 'Gem',
  CONSIGNMENT: 'Handshake',
}

/**
 * Get icon component by name from the registry.
 * Falls back to a feature-code-specific default, then to LayoutDashboard.
 */
function getIconComponent(iconName: string | undefined, featureCode?: string): LucideIcon {
  // 1. Explicit icon name from WL config
  if (iconName && ICON_MAP[iconName]) return ICON_MAP[iconName]
  // 2. Default icon for this feature code
  if (featureCode) {
    const defaultName = FEATURE_DEFAULT_ICON[featureCode]
    if (defaultName && ICON_MAP[defaultName]) return ICON_MAP[defaultName]
  }
  // 3. Ultimate fallback
  return LayoutDashboard
}

/**
 * Maps feature codes to sidebar translation keys.
 * Translation takes priority over the database label so that
 * names stay in sync with i18n and code changes (e.g. renaming
 * "Config TPV" → "Configuración") without needing a DB migration.
 */
const FEATURE_CODE_TO_TRANSLATION_KEY: Record<string, string> = {
  COMMAND_CENTER: 'playtelecom.commandCenter',
  SERIALIZED_STOCK: 'playtelecom.stock',
  PROMOTERS_AUDIT: 'playtelecom.promoters',
  STORES_ANALYSIS: 'playtelecom.stores',
  MANAGERS_DASHBOARD: 'playtelecom.managers',
  USERS_MANAGEMENT: 'playtelecom.users',
  TPV_CONFIGURATION: 'playtelecom.tpvConfig',
  SALES_REPORT: 'playtelecom.sales',
}

export type SidebarMeta = {
  navItems: any[]
  hiddenSidebarItems: string[]
  isSuperadmin: boolean
}

export function AppSidebar({
  user,
  onSidebarReady,
  onSearchClick,
  ...props
}: React.ComponentProps<typeof Sidebar> & {
  user: User
  onSidebarReady?: (meta: SidebarMeta) => void
  onSearchClick?: () => void
}) {
  const { allVenues, activeVenue, staffInfo, checkModuleAccess } = useAuth()
  const { t } = useTranslation(['translation', 'sidebar'])
  const veCostos = useVerCostos()
  const { can, canFeature, role } = useAccess()
  // Tier-aware feature access for BADGE (premiumLocked) decisions on normal (non-white-label)
  // venues. `checkFeatureAccess` / `canFeature` short-circuit to true for normal venues, so they
  // can't drive tier badges — `hasFeatureAccess` checks the venue's plan tier vs the feature's
  // required tier. Use this ONLY for premiumLocked flags, never for hiding/showing nav items.
  const { hasFeatureAccess } = useVenueTier()

  // Use venue-specific role from staffInfo (properly derived from active venue)
  const effectiveRole = staffInfo?.role || user.role

  // Check if venue can access operational features (KYC verification)
  const hasKYCAccess = React.useMemo(() => canAccessOperationalFeatures(activeVenue), [activeVenue])

  // ========== Sector-Aware Terminology ==========
  const { term } = useTerminology()

  const queryClient = useQueryClient()

  // Máquina de efectivo: la entrada sólo sale si el negocio tiene cobros de la máquina en duda abiertos (la ruta sigue por URL).
  const hasCashMachineDoubts = useHasOpenCashMachineDoubts(activeVenue?.id, can('cash-machine:resolve'))
  const { enElMenu: encargosEnElMenu } = useEncargosEnElMenu(activeVenue?.id)

  // ========== Sidebar Visibility (Superadmin Toggle) ==========
  const isSuperadmin = effectiveRole === 'SUPERADMIN'
  const [hiddenSidebarItems, setHiddenSidebarItems] = React.useState<string[]>(activeVenue?.settings?.hiddenSidebarItems ?? [])

  // Sync local state when venue changes
  React.useEffect(() => {
    setHiddenSidebarItems(activeVenue?.settings?.hiddenSidebarItems ?? [])
  }, [activeVenue?.id, activeVenue?.settings?.hiddenSidebarItems])

  const handleToggleVisibility = React.useCallback(
    async (url: string) => {
      if (!activeVenue?.id) return

      const current = hiddenSidebarItems
      const updated = current.includes(url) ? current.filter(u => u !== url) : [...current, url]

      // Optimistic update
      setHiddenSidebarItems(updated)

      try {
        await api.put(`/api/v1/dashboard/venues/${activeVenue.id}/settings`, {
          hiddenSidebarItems: updated,
        })
        // Refresh venue data so other components stay in sync
        await queryClient.refetchQueries({ queryKey: ['status'] })
      } catch {
        // Revert on failure
        setHiddenSidebarItems(current)
      }
    },
    [activeVenue?.id, hiddenSidebarItems, queryClient],
  )

  // ========== White-Label Dashboard Mode ==========
  const { isWhiteLabelEnabled, navigation: wlNavigation, isFeatureEnabled } = useWhiteLabelConfig()

  const navMain = React.useMemo(() => {
    const isWhiteLabelVenue = isWhiteLabelEnabled

    // ── White-Label Module Items (non-AVOQADO_* features like Supervisor, Gerentes) ──
    // These routes ONLY exist under /wl/venues/:slug, so URLs must be absolute.
    const wlBasePath = activeVenue?.slug ? `/wl/venues/${activeVenue.slug}` : ''
    const whiteLabelModuleItems: Array<any> = []
    if (isWhiteLabelVenue && wlNavigation.length > 0 && wlBasePath) {
      const enabledModuleItems = wlNavigation.filter(navItem => {
        const featureCode = navItem.featureCode || ''
        if (!featureCode) return false
        // Skip AVOQADO_* features — they are handled by the Avoqado core section below
        if (featureCode.startsWith('AVOQADO_')) return false
        if (!isFeatureEnabled(featureCode)) return false
        return canFeature(featureCode)
      })

      for (const navItem of enabledModuleItems) {
        const featureCode = navItem.featureCode || ''
        const translationKey = FEATURE_CODE_TO_TRANSLATION_KEY[featureCode]
        const title = translationKey
          ? t(`sidebar:${translationKey}`, { orgName: activeVenue?.organization?.name || 'White Label' })
          : navItem.label || featureCode || 'Untitled'

        whiteLabelModuleItems.push({
          title,
          url: `${wlBasePath}/${getFeatureRoute(featureCode)}`,
          icon: getIconComponent(navItem.icon, featureCode),
          isActive: true,
          locked: false,
          isAvoqadoCore: false,
        })
      }
    }

    // ── Cash Out / Comisiones — static item (not a WL feature code) ──
    // Founder's gate: cash-out appears by default wherever SERIALIZED_INVENTORY is on,
    // never a separate module/feature. Mirrors the route guard in router.tsx
    // (requiredModule=SERIALIZED_INVENTORY + MANAGER/ADMIN/OWNER/SUPERADMIN).
    if (isWhiteLabelVenue && wlBasePath && checkModuleAccess('SERIALIZED_INVENTORY')) {
      const comisionesRoles = ['MANAGER', 'ADMIN', 'OWNER', 'SUPERADMIN']
      if (effectiveRole && comisionesRoles.includes(effectiveRole)) {
        whiteLabelModuleItems.push({
          title: t('sidebar:playtelecom.comisiones', { defaultValue: 'Comisiones' }),
          url: `${wlBasePath}/comisiones`,
          icon: getIconComponent('DollarSign'),
          isActive: true,
          locked: false,
          isAvoqadoCore: false,
        })
        // Celulares de promotores (A7): mismo candado que Comisiones (router.tsx).
        whiteLabelModuleItems.push({
          title: t('organization:celulares.titulo', { defaultValue: 'Celulares de promotores' }),
          url: `${wlBasePath}/celulares-de-promotores`,
          icon: getIconComponent('Smartphone'),
          isActive: true,
          locked: false,
          isAvoqadoCore: false,
        })
      }
    }

    // ── Helper: check white-label feature + role access ──
    const canWL = (featureCode: string) => {
      if (!isWhiteLabelVenue) return true
      return isFeatureEnabled(featureCode) && canFeature(featureCode)
    }

    // ===================================================================
    // Sub-Sidebar Sections
    // Each section defines items shown when user clicks a trigger in the
    // main sidebar. Items with `items` array render as collapsible
    // dropdowns within the sub-sidebar.
    // ===================================================================

    // ── Menu / Carta ──
    const menuSubItems = [
      { title: t('menu:menumaker.nav.overview'), url: 'menumaker/overview', permission: 'menu:read' },
      { title: t('menu:menumaker.nav.menus'), url: 'menumaker/menus', permission: 'menu:read' },
      {
        title: t('menu:menumaker.nav.categories'),
        url: 'menumaker/categories',
        permission: 'menu:read',
        keywords: ['secciones', 'grupos'],
      },
      {
        title: t('menu:menumaker.nav.products'),
        url: 'menumaker/products',
        permission: 'menu:read',
        keywords: ['platillos', 'articulos', 'items'],
      },
      ...(canWL('AVOQADO_PROMOTIONS')
        ? [
            {
              title: t('sidebar:routes.bundles'),
              url: 'menumaker/bundles',
              permission: 'discounts:read',
              premiumLocked: !hasFeatureAccess('PROMOTIONS'),
              gatedFeature: 'PROMOTIONS',
              keywords: ['combos', 'paquetes', 'bundle'],
            },
          ]
        : []),
      { title: t('menu:menumaker.nav.services'), url: 'menumaker/services', permission: 'menu:read' },
      { title: t('menu:menumaker.nav.modifierGroups'), url: 'menumaker/modifier-groups', permission: 'menu:read' },
      {
        title: t('menu:menumaker.nav.productOptions'),
        url: 'menumaker/product-options',
        permission: 'menu:read',
        // Espeja el <FeatureGate feature="PRODUCT_VARIANTS"> de la página: la insignia Pro sale cuando la página sale borrosa.
        premiumLocked: !hasFeatureAccess('PRODUCT_VARIANTS'),
        gatedFeature: 'PRODUCT_VARIANTS',
        keywords: ['talla', 'color', 'tamaño', 'variantes', 'plantillas'],
      },
      {
        title: t('sidebar:creditPacks'),
        url: 'menumaker/credit-packs',
        permission: 'creditPacks:read',
        keywords: ['creditos', 'paquetes', 'bundles', 'prepagados'],
      },
    ].filter(item => {
      // Combos conserva su acceso de Promociones aunque el resto de Menú esté deshabilitado.
      const featureCode = item.url === 'menumaker/bundles' ? 'AVOQADO_PROMOTIONS' : 'AVOQADO_MENU'
      return canWL(featureCode) && (!item.permission || can(item.permission))
    }) as any[]

    // ── Inventario ──
    // VISIBLE TEASER (like Facturación): the group is ALWAYS built so it stays
    // discoverable. Sub-items are still permission-filtered (inventory:read).
    // The FEATURE/tier gate no longer HIDES the group — instead the parent nav
    // item is marked `premiumLocked` (👑/⭐ badge) when the venue's plan lacks
    // INVENTORY_TRACKING, and the inventory page shows the <FeatureGate> paywall.
    const inventorySubItems = [
      {
        title: t('sidebar:inventoryMenu.stockOverview'),
        url: 'inventory/stock-overview',
        permission: 'inventory:read',
        keywords: ['stock', 'materia prima', 'almacen'],
      },
      {
        title: t('sidebar:inventoryMenu.history'),
        url: 'inventory/history',
        permission: 'inventory:read',
        keywords: ['movimientos', 'registro'],
      },
      {
        title: t('inventory:wasteReports.navTitle', { defaultValue: 'Mermas' }),
        url: 'inventory/waste',
        permission: 'inventory:read',
        keywords: ['merma', 'desperdicio', 'perdida', 'caducado', 'robo'],
      },
      {
        title: t('sidebar:routes.purchaseOrders', { defaultValue: 'Órdenes de compra' }),
        url: 'inventory/purchase-orders',
        permission: 'inventory:read',
        keywords: ['pedidos', 'ordenes de compra', 'abastecimiento'],
      },
      {
        title: t('sidebar:inventoryMenu.suppliers'),
        url: 'inventory/suppliers',
        permission: 'inventory:read',
        keywords: ['suppliers', 'compras', 'abastecimiento'],
      },
      {
        title: t('inventory:autoReorder.title', { defaultValue: 'Re-orden automático' }),
        url: 'inventory/auto-reorder',
        permission: 'inventory:read',
        keywords: ['auto reorder', 'reabastecimiento automatico', 'punto de reorden', 'orden automatica'],
      },
      {
        title: t('sidebar:inventoryMenu.ingredients'),
        url: 'inventory/ingredients',
        permission: 'inventory:read',
        keywords: ['materia prima', 'insumos', 'materiales'],
      },
      {
        title: t('sidebar:routes.recipes', { defaultValue: 'Recetas' }),
        url: 'inventory/recipes',
        permission: 'inventory:read',
        keywords: ['preparaciones', 'formulas', 'costos'],
      },
      {
        title: t('sidebar:inventoryMenu.profitability'),
        url: 'inventory/profitability',
        permission: 'inventory:read',
        keywords: ['margen', 'precio', 'utilidad', 'rentabilidad', 'pricing', 'policy', 'política'],
      },
      { title: t('sidebar:inventoryMenu.modifiers'), url: 'inventory/modifier-analytics', permission: 'inventory:read' },
      {
        title: t('sidebar:inventoryMenu.stockCounts'),
        url: 'inventory/stock-counts',
        permission: 'inventory:read',
        keywords: ['recuentos', 'conteo fisico', 'auditoria'],
      },
      {
        title: t('sidebar:inventoryMenu.transfers'),
        url: 'inventory/transfers',
        permission: 'inventory:read',
        keywords: ['traslados', 'movimientos entre ubicaciones'],
      },
      {
        title: t('inventory:interVenueTransfers.title', { defaultValue: 'Traslados entre sucursales' }),
        url: 'inventory/inter-venue-transfers',
        permission: 'inventory-transfers:read',
        keywords: ['cedis', 'traslados', 'transferencias entre sucursales', 'inventario en transito'],
      },
      { title: t('sidebar:inventoryMenu.pendingRestocks'), url: 'inventory/restocks', permission: 'inventory:read', comingSoon: true },
    ].filter(
      item =>
        (!item.permission || can(item.permission)) &&
        // Rentabilidad es de costos y márgenes, y el reorden automático compra con un tope de gasto: sin «Ver costos» no salen (hz:e255fb63:D1).
        (veCostos || !['inventory/profitability', 'inventory/auto-reorder'].includes(item.url)),
    ) as any[]

    // ── Ventas ──
    const salesSubItems = [
      {
        title: t('sidebar:salesMenu.transactions', { defaultValue: 'Transacciones' }),
        url: 'payments',
        permission: 'payments:read',
        keywords: ['cobros', 'pagos', 'dinero'],
      },
      {
        title: t('sidebar:salesMenu.exchanges'),
        url: 'payments/exchanges',
        permission: 'payments:read',
      },
      {
        title: t('merchantRouting:sidebar', { defaultValue: 'Reglas de cobro' }),
        url: 'payments/routing-rules',
        permission: 'payments:routing-read',
        locked: !hasKYCAccess,
        keywords: ['merchant', 'reglas', 'routing', 'cuentas de cobro', 'enrutamiento', 'afiliacion'],
      },
      {
        title: t('sidebar:salesMenu.orders', { defaultValue: 'Historial de ventas' }),
        url: 'orders',
        permission: 'orders:read',
        keywords: ['pedidos', 'ventas', 'historial', 'ordenes', 'comandas', 'tickets'],
      },
      // Pedidos en línea (PRO): el ítem navega normal; la Bandeja no tiene candado y el <FeatureGate> vive en la página.
      {
        title: t('sidebar:salesMenu.onlineOrdering', { defaultValue: 'Pedidos en línea' }),
        url: 'online-ordering',
        icon: ShoppingBag,
        permission: 'orders:read',
        premiumLocked: !hasFeatureAccess('ONLINE_ORDERING'),
        gatedFeature: 'ONLINE_ORDERING',
        keywords: ['pedidos en linea', 'online', 'tienda en linea', 'para recoger', 'pickup', 'bandeja', 'pedir en linea'],
      },
      // Encargos: sólo si el SERVIDOR la ofrece y está prendida o le quedan encargos vivos.
      ...(encargosEnElMenu
        ? [
            {
              title: t('sidebar:salesMenu.workOrders'),
              url: 'work-orders',
              permission: 'work-orders:read',
              keywords: [
                'encargos',
                'cotización',
                'cotizar',
                'presupuesto',
                'a la medida',
                'pedido especial',
                'anticipo',
                'etapas',
                'taller',
              ],
            },
          ]
        : []),
      // «Turnos» de caja: los cortes viven con Ventas; no es RH (fase 1a lo sacó del grupo de personal). Misma URL, permiso y
      // condición enableShifts de siempre.
      ...(activeVenue?.settings?.enableShifts
        ? [
            {
              title: t('sidebar:routes.shifts'),
              url: 'shifts',
              permission: 'shifts:read',
              keywords: ['horarios', 'turnos', 'reloj checador', 'cortes de caja', 'caja', 'cierre', 'arqueo'],
            },
          ]
        : []),
      // Máquina de efectivo (fase 1a, R4-4): cobros cuyo final la PC no alcanzó a oír; los resuelve un gerente. Sólo con dudas
      // abiertas: un negocio sin máquina no la ve.
      ...(hasCashMachineDoubts
        ? [
            {
              title: t('sidebar:routes.cashMachineDoubts'),
              url: 'cash-machine-doubts',
              permission: 'cash-machine:resolve',
              keywords: ['maquina de efectivo', 'quickpay', 'en duda', 'esperando', 'efectivo', 'cobro', 'resolver'],
            },
          ]
        : []),
      {
        title: t('sidebar:salesMenu.paymentLinks', { defaultValue: 'Ligas de Pago' }),
        url: '#payment-links',
        icon: Link2,
        permission: 'payment-link:read',
        locked: !hasKYCAccess,
        keywords: ['ligas de pago', 'cobrar', 'link', 'whatsapp', 'qr', 'liga'],
        items: [
          { title: t('sidebar:paymentLinksMenu.links'), url: 'payment-links', permission: 'payment-link:read' },
          { title: t('sidebar:paymentLinksMenu.settings'), url: 'payment-links/settings', permission: 'payment-link:read' },
          { title: t('sidebar:paymentLinksMenu.branding'), url: 'payment-links/branding', permission: 'payment-link:read' },
        ],
      },
      {
        title: t('sidebar:salesMenu.ecommerce', { defaultValue: 'E-commerce' }),
        url: 'ecommerce',
        icon: Code2,
        permission: 'payment-link:read',
        locked: !hasKYCAccess,
        keywords: [
          'ecommerce',
          'e-commerce',
          'widget',
          'embebido',
          'insertar',
          'sitio web',
          'cobrar en mi pagina',
          'embed',
          'checkout',
          'stripe',
          'mercado pago',
        ],
      },
      // Delivery — VISIBLE TEASER (Premium feature, Task 1 plan-catalog). Sales channel sibling of
      // E-commerce: single page (4 data-driven states, Task 6), not a whole subSidebar section. Navigates
      // NORMALLY to its url; the page itself renders the <FeatureGate> paywall when premiumLocked.
      // Never use checkFeatureAccess/canFeature here — it can't tier-gate (short-circuits true).
      {
        title: t('sidebar:salesMenu.delivery', { defaultValue: 'Delivery' }),
        url: 'delivery',
        icon: Truck,
        permission: 'delivery-channels:read',
        premiumLocked: !hasFeatureAccess('DELIVERY_CHANNELS'),
        gatedFeature: 'DELIVERY_CHANNELS',
        keywords: [
          'delivery',
          'domicilio',
          'entrega',
          'reparto',
          'uber eats',
          'rappi',
          'didi',
          'didi food',
          'canales de entrega',
          'pedidos a domicilio',
          'deliverect',
        ],
      },
      {
        title: t('sidebar:salesMenu.virtualTerminal', { defaultValue: 'Terminal Virtual' }),
        url: 'virtual-terminal',
        icon: Monitor,
        permission: 'payments:read',
        locked: !hasKYCAccess,
        comingSoon: true,
        keywords: ['cobrar', 'tarjeta', 'manual', 'terminal'],
      },
      {
        title: t('sidebar:salesMenu.subscriptions', { defaultValue: 'Suscripciones' }),
        url: 'subscriptions',
        icon: RefreshCw,
        permission: 'payments:read',
        locked: !hasKYCAccess,
        comingSoon: true,
        keywords: ['membresia', 'recurrente', 'plan', 'mensual'],
      },
      {
        title: t('sidebar:salesMenu.disputes', { defaultValue: 'Disputas' }),
        url: 'disputes',
        icon: AlertCircle,
        permission: 'payments:read',
        locked: !hasKYCAccess,
        comingSoon: true,
        keywords: ['contracargos', 'reclamos', 'fraude'],
      },
    ].filter(item => {
      if (item.permission && !can(item.permission)) return false
      if (isWhiteLabelVenue) {
        if (item.url === 'payments' && !canWL('AVOQADO_PAYMENTS')) return false
        if (item.url === 'orders' && !canWL('AVOQADO_ORDERS')) return false
        if (item.url === 'online-ordering') return false
        if (item.url === 'work-orders') return false
        if (item.url === 'shifts' && !canWL('AVOQADO_SHIFTS')) return false
        if (item.url === '#payment-links' && !canWL('AVOQADO_PAYMENT_LINKS')) return false
        if (item.url === 'ecommerce' && !canWL('AVOQADO_PAYMENT_LINKS')) return false
      }
      return true
    }) as any[]

    // ── Reservaciones ──
    // La misma regla que `AjustesDeReservasRoute`: quien los puede guardar y, sólo para ver, gerente, administrador y dueño (hz:0e9fdf20:D25).
    const permisoDeAjustes = ['MANAGER', 'ADMIN', 'OWNER', 'SUPERADMIN'].includes(role ?? '')
      ? 'reservations:read'
      : 'reservations:configure'
    const reservationsSubItems = [
      { title: t('sidebar:reservationsMenu.overview'), url: 'reservations', permission: 'reservations:read' },
      { title: t('sidebar:reservationsMenu.calendar'), url: 'reservations/calendar', permission: 'reservations:read' },
      {
        title: t('sidebar:reservationsMenu.waitlist'),
        url: 'reservations/waitlist',
        permission: 'reservations:read',
        keywords: ['lista de espera', 'fila'],
      },
      // Pases — VISIBLE TEASER (Pro): se ve siempre con su ⭐ si el plan no lo cubre; la página pinta el <FeatureGate>.
      {
        title: t('sidebar:reservationsMenu.passes', { defaultValue: 'Pases (TotalPass · Wellhub)' }),
        url: 'reservations/passes',
        permission: 'reservations:read',
        premiumLocked: !hasFeatureAccess('AGGREGATOR_PASSES'),
        gatedFeature: 'AGGREGATOR_PASSES',
        keywords: ['pases', 'totalpass', 'wellhub', 'gympass', 'check-in', 'socios', 'agregador'],
      },
      {
        title: t('sidebar:reservationsMenu.onlineBookingGroup', { defaultValue: 'Reservas en línea' }),
        url: '#reservations-online',
        permission: permisoDeAjustes,
        items: [
          {
            title: t('sidebar:reservationsMenu.channels', { defaultValue: 'Canales' }),
            url: 'reservations/online-booking',
            permission: permisoDeAjustes,
            keywords: ['link', 'reservar', 'booking', 'embed', 'widget', 'wordpress', 'sitio web', 'codigo', 'snippet'],
          },
          {
            title: t('sidebar:reservationsMenu.advancedWidget', { defaultValue: 'Widget avanzado' }),
            url: 'reservations/widget-advanced',
            permission: permisoDeAjustes,
            comingSoon: true,
            keywords: ['widget avanzado', 'personalizar widget'],
          },
          {
            title: t('sidebar:reservationsMenu.inviteClients', { defaultValue: 'Invitar clientes' }),
            url: 'reservations/invite-clients',
            permission: permisoDeAjustes,
            comingSoon: true,
            keywords: ['invitar clientes', 'whatsapp', 'campaña'],
          },
        ],
      },
      {
        title: t('sidebar:reservationsMenu.settingsGroup', { defaultValue: 'Ajustes' }),
        url: '#reservations-settings',
        permission: permisoDeAjustes,
        items: [
          {
            title: t('sidebar:reservationsMenu.general', { defaultValue: 'General' }),
            url: 'reservations/settings',
            permission: permisoDeAjustes,
          },
          {
            title: t('sidebar:reservationsMenu.branding', { defaultValue: 'Identidad de marca' }),
            url: 'reservations/branding',
            permission: permisoDeAjustes,
            keywords: ['marca', 'branding', 'color', 'logo', 'tipografía', 'apariencia', 'identidad'],
          },
          {
            title: t('sidebar:reservationsMenu.communications', { defaultValue: 'Comunicaciones' }),
            url: 'reservations/communications',
            permission: permisoDeAjustes,
            comingSoon: true,
          },
        ],
      },
    ].filter(item => !item.permission || can(item.permission)) as any[]

    // ── RH (antes «Equipo») ──
    // Personas · Puestos · Asistencia y turnos · Comisiones · Pago al personal. Documentos no lleva entrada propia en la fase 1a:
    // vive como pestaña de la ficha de la persona (todavía no existe una página de lista).
    const teamSubItems = [
      {
        title: t('rh:menu.people', { defaultValue: 'Personas' }),
        url: 'team',
        permission: 'teams:read',
        keywords: ['empleados', 'meseros', 'personal', 'staff', 'recursos humanos', 'rh'],
      },
      // Puestos — fase 1a es GRATIS: sin candado de plan (ni premiumLocked ni gatedFeature).
      {
        title: t('rh:menu.positions', { defaultValue: 'Puestos' }),
        url: 'rh/puestos',
        permission: 'teams:read',
        keywords: ['puestos', 'cargos', 'coach', 'barista', 'recursos humanos', 'rh'],
      },
      ...((activeVenue?.settings?.attendanceEnabled ?? true)
        ? [
            {
              title: t('rh:menu.attendance', { defaultValue: 'Asistencia y turnos' }),
              url: 'asistencia',
              permission: 'attendance:read',
              keywords: ['checador', 'reloj checador', 'entradas', 'salidas', 'horas', 'asistencia', 'faltas', 'retardos'],
            },
          ]
        : []),
      // Commissions — VISIBLE TEASER (Premium feature). Normal venues always see it with a 👑 badge
      // (the commissions pages themselves show the <FeatureGate> paywall); white-label venues keep the
      // per-partner AVOQADO_COMMISSIONS toggle below. Never use checkFeatureAccess here — it can't tier-gate.
      {
        title: t('rh:menu.commissions', { defaultValue: 'Comisiones' }),
        url: 'commissions',
        permission: 'commissions:read',
        premiumLocked: !hasFeatureAccess('COMMISSIONS'),
        gatedFeature: 'COMMISSIONS',
        keywords: ['propinas', 'bonos', 'metas', 'goals'],
      },
      {
        title: t('rh:menu.staffPay', { defaultValue: 'Pago al personal' }),
        url: 'servicio-pago',
        permission: 'staffpay:read',
        premiumLocked: !hasFeatureAccess('SERVICE_PAY'),
        gatedFeature: 'SERVICE_PAY',
        keywords: ['coach', 'instructor', 'tabulador', 'nómina', 'pago por clase', 'comisiones', 'propinas', 'recibo'],
      },
    ].filter(item => {
      if (item.permission && !can(item.permission)) return false
      if (isWhiteLabelVenue) {
        if (item.url === 'team' && !canWL('AVOQADO_TEAM')) return false
        if (item.url === 'asistencia') return false
        if (item.url === 'servicio-pago') return false
        if (item.url === 'rh/puestos') return false
        if (item.url === 'commissions' && !canWL('AVOQADO_COMMISSIONS')) return false
      }
      return true
    }) as any[]

    // ── Clientes ──
    const customersSubItems = (() => {
      const items: any[] = [
        { title: t('sidebar:customersMenu.all'), url: 'customers', permission: 'customers:read', keywords: ['consumidores', 'comensales'] },
        { title: t('sidebar:customersMenu.groups'), url: 'customers/groups', permission: 'customer-groups:read', keywords: ['segmentos'] },
      ]

      // Loyalty — VISIBLE TEASER (Pro feature). Normal venues always see it with a ⭐ badge
      // (the loyalty page itself shows the <FeatureGate> paywall); white-label venues keep the
      // per-partner AVOQADO_LOYALTY toggle. Never use checkFeatureAccess here — it can't tier-gate.
      if (isWhiteLabelVenue ? canWL('AVOQADO_LOYALTY') : can('loyalty:read')) {
        items.push({
          title: t('sidebar:customersMenu.loyalty'),
          url: 'loyalty',
          permission: 'loyalty:read',
          premiumLocked: !hasFeatureAccess('LOYALTY_PROGRAM'),
          gatedFeature: 'LOYALTY_PROGRAM',
          keywords: ['lealtad', 'puntos', 'fidelidad'],
        })

        // La credencial que el cliente guarda en su teléfono. Va como subapartado
        // de Clientes y NO como entrada nueva del menú principal: es una parte del
        // programa de lealtad, no un módulo aparte.
        items.push({
          title: t('sidebar:customersMenu.walletCard'),
          url: 'loyalty/card',
          permission: 'loyalty:read',
          premiumLocked: !hasFeatureAccess('LOYALTY_PROGRAM'),
          gatedFeature: 'LOYALTY_PROGRAM',
          keywords: ['tarjeta', 'sellos', 'wallet', 'cartera', 'credencial', 'apple'],
        })

        // Sello doble, puntos dobles. Siempre «Promociones de lealtad», nunca «Promociones» a secas: ése es el menú de
        // combos y 2×1, que es otra cosa.
        items.push({
          title: t('sidebar:customersMenu.loyaltyPromotions'),
          url: 'loyalty/promotions',
          permission: 'loyalty:read',
          premiumLocked: !hasFeatureAccess('LOYALTY_PROGRAM'),
          gatedFeature: 'LOYALTY_PROGRAM',
          keywords: ['sello doble', 'puntos dobles', 'promoción', 'buen fin', 'lealtad', 'bono'],
        })
      }

      // Tarjetas de regalo (fase 1a) — TEASER VISIBLE, como lealtad: se ve con la insignia del plan y la página decide el
      // cartel. 🔴 Sólo VENDER y PRENDER son de Pro (R9): ver saldos e historial sigue al bajar de plan, así que la entrada
      // nunca desaparece por el plan (sólo por el permiso). Fuera de marca blanca en la fase 1.
      if (!isWhiteLabelVenue) {
        items.push({
          title: t('sidebar:customersMenu.giftCards', { defaultValue: 'Tarjetas de regalo' }),
          url: 'gift-cards',
          permission: 'giftCards:read',
          premiumLocked: !hasFeatureAccess('GIFT_CARDS'),
          gatedFeature: 'GIFT_CARDS',
          keywords: ['tarjeta de regalo', 'regalo', 'gift card', 'saldo', 'certificado', 'monedero'],
        })
      }

      // Campañas de correo del negocio a SUS clientes (PRO) — TEASER VISIBLE, igual que
      // lealtad: la entrada se ve con la insignia del plan y la pantalla pinta el
      // <FeatureGate>. 🔴 El permiso es `marketing:manage`, NO `:read` — `:read` lo tienen
      // roles de piso (cajero, mesero) y con él verían todos los borradores y el conteo de
      // audiencia de cada campaña. Y como en el resto de este archivo: nunca
      // `checkFeatureAccess` aquí, que no puede gatear por tier.
      items.push({
        title: t('sidebar:customersMenu.campaigns', { defaultValue: 'Campañas de correo' }),
        url: 'campaigns',
        permission: 'marketing:manage',
        premiumLocked: !hasFeatureAccess('CUSTOMER_CAMPAIGNS'),
        gatedFeature: 'CUSTOMER_CAMPAIGNS',
        keywords: ['campanas', 'campañas', 'correo', 'email', 'promociones', 'newsletter', 'cumpleanos', 'cumpleaños'],
      })

      // Referral program — same gating posture as loyalty (per-venue toggle + per-org WL feature).
      // Backend permission 'referral:read' filters the menu out for staff that can't see it.
      items.push({
        title: t('sidebar:customersMenu.referrals'),
        url: 'referrals',
        permission: 'referral:read',
        premiumLocked: !hasFeatureAccess('REFERRAL_PROGRAM'),
        gatedFeature: 'REFERRAL_PROGRAM',
        keywords: ['referidos', 'codigo', 'recomienda', 'referral'],
      })

      if (canWL('AVOQADO_REVIEWS')) {
        items.push({
          title: t('sidebar:routes.reviews'),
          url: 'reviews',
          permission: 'reviews:read',
          keywords: ['comentarios', 'opiniones', 'calificaciones', 'feedback', 'ratings'],
        })
      }

      // Promotions dropdown — VISIBLE TEASER (Pro feature). Discounts + coupons stay
      // visible with a ⭐ Pro tier badge when the venue's plan lacks PROMOTIONS; the
      // pages themselves render the <FeatureGate> paywall. Never use checkFeatureAccess
      // here — it can't tier-gate (short-circuits true for normal venues).
      const hasPromotionsFeature = hasFeatureAccess('PROMOTIONS')
      const promoItems = [
        {
          title: t('sidebar:promotionsMenu.discounts'),
          url: 'promotions/discounts',
          permission: 'discounts:read',
          premiumLocked: !hasPromotionsFeature,
          gatedFeature: 'PROMOTIONS',
          keywords: ['ofertas', 'promociones'],
        },
        {
          title: t('sidebar:promotionsMenu.coupons'),
          url: 'promotions/coupons',
          permission: 'coupons:read',
          premiumLocked: !hasPromotionsFeature,
          gatedFeature: 'PROMOTIONS',
          keywords: ['codigos', 'vouchers'],
        },
        // Upsell "¿Algo más?" — se gatea con su PROPIO feature (UPSELL, PRO), no con
        // PROMOTIONS: son ventas distintas y un venue puede tener uno sin el otro.
        {
          title: t('sidebar:promotionsMenu.upsell'),
          url: 'promotions/upsell',
          permission: 'upsells:read',
          premiumLocked: !hasFeatureAccess('UPSELL'),
          gatedFeature: 'UPSELL',
          keywords: ['sugerencias', 'algo mas', 'upsell', 'cobrar', 'ticket promedio'],
        },
      ].filter(sub => !sub.permission || can(sub.permission))

      if (promoItems.length > 0 && canWL('AVOQADO_PROMOTIONS')) {
        items.push({
          title: t('sidebar:promotionsMenu.title'),
          url: '#promotions',
          premiumLocked: !hasPromotionsFeature,
          gatedFeature: 'PROMOTIONS',
          items: promoItems,
        })
      }

      return items.filter(item => {
        if ('permission' in item && item.permission && !can(item.permission)) return false
        if (isWhiteLabelVenue && item.url === 'customers' && !canWL('AVOQADO_CUSTOMERS')) return false
        return true
      })
    })() as any[]

    // ── Reportes ──
    // La marca blanca no conoce ADVANCED_REPORTS: ahí lo dice cada reporte con lo que contesta el SERVIDOR (hz:0a8a6dbd:D4).
    const sinReportesAvanzados = !isWhiteLabelVenue && !hasFeatureAccess('ADVANCED_REPORTS')
    const reportsSubItems = [
      {
        title: t('sidebar:availableBalance'),
        url: 'available-balance',
        icon: Wallet,
        permission: 'settlements:read',
        locked: !hasKYCAccess,
        premiumLocked: !hasFeatureAccess('ADVANCED_REPORTS', 'AVOQADO_BALANCE'),
        gatedFeature: 'ADVANCED_REPORTS',
        keywords: ['balance', 'liquidaciones', 'depositos', 'transferencias'],
      },
      {
        title: t('sidebar:reportsMenu.payLaterAging', { defaultValue: 'Cuentas por cobrar' }),
        url: 'reports/pay-later-aging',
        icon: HandCoins,
        permission: 'tpv-reports:pay-later-aging',
        keywords: ['pay later', 'fiado', 'deudas'],
      },
      {
        title: t('sidebar:reportsMenu.salesSummary'),
        url: 'reports/sales-summary',
        icon: BarChart3,
        permission: 'reports:read',
        keywords: ['reporte', 'ventas diarias', 'ganancias', 'ingresos'],
      },
      {
        title: t('sidebar:reportsMenu.salesByItem'),
        url: 'reports/sales-by-item',
        icon: Receipt,
        permission: 'reports:read',
        premiumLocked: sinReportesAvanzados,
        gatedFeature: 'ADVANCED_REPORTS',
        keywords: ['reporte de productos', 'items vendidos'],
      },
      // «Gráficas (Home)» (`reports/home-charts`) es LEGACY (founder, 2-dic-2026) y ya no sale en el menú ni en el
      // buscador. Su ruta y su página siguen vivas para quien tenga la liga: no se borran, no se arreglan ni se les
      // hacen proyectos. Las tendencias se ven en el Inicio y en «Resumen de ventas».
      {
        title: t('sidebar:reportsMenu.salesByCategory'),
        url: 'reports/sales-by-category',
        icon: Tag,
        permission: 'reports:read',
        premiumLocked: sinReportesAvanzados,
        gatedFeature: 'ADVANCED_REPORTS',
        keywords: ['categorias', 'familias de productos', 'ventas por categoria'],
      },
      {
        title: t('sidebar:reportsMenu.paymentMethods'),
        url: 'reports/payment-methods',
        icon: CreditCard,
        permission: 'reports:read',
        keywords: ['formas de pago', 'metodos de pago', 'efectivo', 'tarjeta', 'propinas', 'comisiones'],
      },
      {
        title: t('sidebar:reportsMenu.refunds'),
        url: 'reports/refunds',
        icon: RefreshCw,
        permission: 'reports:read',
        premiumLocked: sinReportesAvanzados,
        gatedFeature: 'ADVANCED_REPORTS',
        keywords: ['reembolsos', 'devoluciones', 'refunds', 'dinero devuelto'],
      },
      {
        title: t('sidebar:reportsMenu.appliedDiscounts'),
        url: 'reports/discounts',
        icon: Percent,
        permission: 'reports:read',
        keywords: ['descuentos', 'motivo de descuento', 'ajuste de precio', 'discounts', 'por qué'],
      },
      {
        title: t('sidebar:reportsMenu.kitchenHistory'),
        url: 'reports/kitchen-history',
        icon: ChefHat,
        permission: 'reports:read',
        premiumLocked: !isWhiteLabelVenue && !hasFeatureAccess('KITCHEN_DISPLAY'),
        gatedFeature: 'KITCHEN_DISPLAY',
        keywords: ['cocina', 'comandas', 'kds', 'tiempos', 'cuánto tarda la cocina', 'pantalla de cocina'],
      },
      {
        title: t('sidebar:reportsMenu.classAttendance'),
        url: 'reports/class-attendance',
        icon: CalendarDays,
        permission: 'reports:read',
        premiumLocked: !isWhiteLabelVenue && !hasFeatureAccess('RESERVATIONS'),
        gatedFeature: 'RESERVATIONS',
        keywords: ['asistencia', 'clases', 'alumnas', 'alumnos', 'inscritos', 'llegaron', 'no se presentó', 'faltas', 'instructor'],
      },
      {
        title: t('sidebar:reportsMenu.promotions'),
        url: 'reports/promotions',
        icon: Tags,
        permission: 'reports:read',
        premiumLocked: !isWhiteLabelVenue && !hasFeatureAccess('PROMOTIONS'),
        gatedFeature: 'PROMOTIONS',
        keywords: ['promociones', 'combos', 'bundles', '2x1', 'descuentos por promocion'],
      },
      { title: t('sidebar:reportsMenu.taxes'), url: 'reports/taxes', icon: FileSpreadsheet, permission: 'reports:read', comingSoon: true },
      { title: t('sidebar:reportsMenu.voids'), url: 'reports/voids', icon: Receipt, permission: 'reports:read', comingSoon: true },
      { title: t('sidebar:reportsMenu.modifiers'), url: 'reports/modifiers', icon: Receipt, permission: 'reports:read', comingSoon: true },
    ].filter(item => {
      if (item.permission && !can(item.permission)) return false
      if (isWhiteLabelVenue) {
        if (item.url === 'available-balance' && !canWL('AVOQADO_BALANCE')) return false
        if (item.url.startsWith('reports/') && !canWL('AVOQADO_REPORTS')) return false
      }
      return true
    }) as any[]

    // ── Facturación (CFDI) ──
    // VISIBLE TEASER (not hidden-when-locked): the group is ALWAYS present so
    // the feature stays discoverable. Sub-items are still permission-filtered
    // (cfdi:view / cfdi:configure). When the venue lacks the CFDI VenueFeature
    // (billing feature), items are marked `premiumLocked` → a green Star badge
    // renders in the sidebar and the page itself shows the upsell teaser.
    // The items still navigate NORMALLY to their url (NOT to kyc-required).
    const hasCfdiFeature = hasFeatureAccess('CFDI')
    const facturacionSubItems = [
      {
        title: t('sidebar:facturacionMenu.invoices'),
        url: 'cfdi',
        permission: 'cfdi:view',
        premiumLocked: !hasCfdiFeature,
        gatedFeature: 'CFDI',
        keywords: ['facturas', 'cfdi', 'comprobantes', 'sat'],
      },
      {
        title: t('sidebar:facturacionMenu.settings'),
        url: 'cfdi/configuracion',
        permission: 'cfdi:configure',
        premiumLocked: !hasCfdiFeature,
        gatedFeature: 'CFDI',
        keywords: ['emisor', 'rfc', 'csd', 'certificado', 'comercios'],
      },
    ].filter(item => !item.permission || can(item.permission)) as any[]

    // Contabilidad — el módulo completo (gerencial Capa A + fiscal Capa B + bancos).
    // Tier badges (teaser visible) — cada item espeja el <FeatureGate> de su página:
    //   • Capa A gerencial (ingresos / resumen / bancos) → Free, sin badge.
    //   • Conciliación con IA → PRO (BANK_RECONCILIATION ⭐).
    //   • Capa B fiscal (catálogo / configuración / libro diario / balanza / reportes) → PREMIUM (CFDI 👑).
    // Para superadmin el badge igual se muestra (informativo) aunque tenga bypass — ver showTierBadge.
    const hasBankReconFeature = hasFeatureAccess('BANK_RECONCILIATION')
    const contabilidadSubItems = [
      {
        title: t('sidebar:contabilidadMenu.readiness', { defaultValue: 'Preparación fiscal' }),
        url: 'contabilidad/preparacion',
        icon: ClipboardList,
        permission: 'accounting:read',
        premiumLocked: !hasCfdiFeature,
        gatedFeature: 'CFDI',
        keywords: ['preparacion fiscal', 'onboarding', 'que me falta', 'csd', 'listo para facturar', 'checklist'],
      },
      {
        title: t('sidebar:contabilidadMenu.income', { defaultValue: '¿Cuánto gané?' }),
        url: 'contabilidad/ingresos',
        icon: DollarSign,
        permission: 'accounting:read',
        keywords: ['cuanto gane', 'ingresos', 'estado de resultados', 'utilidad', 'ganancias'],
      },
      {
        title: t('sidebar:contabilidadMenu.reconciliation', { defaultValue: 'Conciliación con IA' }),
        url: 'contabilidad/conciliacion',
        icon: Upload,
        permission: 'accounting:read',
        premiumLocked: !hasBankReconFeature,
        gatedFeature: 'BANK_RECONCILIATION',
        keywords: ['conciliacion', 'estado de cuenta', 'banco', 'ia'],
      },
      {
        title: t('sidebar:contabilidadMenu.summary', { defaultValue: 'Resumen del negocio' }),
        url: 'contabilidad/resumen',
        icon: TrendingUp,
        permission: 'accounting:read',
        keywords: ['resumen', 'negocio', 'portada', 'cuanto facture', 'como me fue'],
      },
      {
        title: t('sidebar:contabilidadMenu.cfdiInbox', { defaultValue: 'Buzón de CFDIs' }),
        url: 'contabilidad/buzon',
        icon: Inbox,
        permission: 'accounting:read',
        premiumLocked: !hasCfdiFeature,
        gatedFeature: 'CFDI',
        keywords: ['cfdi recibidos', 'gastos', 'proveedores'],
      },
      {
        title: t('sidebar:contabilidadMenu.payable', { defaultValue: 'Cuentas por pagar' }),
        url: 'contabilidad/cuentas-por-pagar',
        icon: HandCoins,
        permission: 'accounting:read',
        premiumLocked: !hasCfdiFeature,
        gatedFeature: 'CFDI',
        keywords: ['cuentas por pagar', 'proveedores', 'a quien le debo', 'antiguedad de saldos', 'cxp', 'deuda proveedores'],
      },
      {
        title: t('sidebar:contabilidadMenu.banks', { defaultValue: 'Bancos y cajas' }),
        url: 'contabilidad/bancos',
        icon: Wallet,
        permission: 'accounting:read',
        keywords: ['bancos', 'cajas', 'efectivo', 'deposito', 'banco'],
      },
      {
        title: t('sidebar:contabilidadMenu.chart', { defaultValue: 'Catálogo de cuentas' }),
        url: 'contabilidad/catalogo',
        icon: Landmark,
        permission: 'accounting:read',
        premiumLocked: !hasCfdiFeature,
        gatedFeature: 'CFDI',
        keywords: ['catalogo', 'cuentas', 'codigo agrupador', 'sat'],
      },
      {
        title: t('sidebar:contabilidadMenu.mapping', { defaultValue: 'Configuración contable' }),
        url: 'contabilidad/configuracion',
        icon: Settings2,
        permission: 'accounting:read',
        premiumLocked: !hasCfdiFeature,
        gatedFeature: 'CFDI',
        keywords: ['configuracion contable', 'mapeo', 'cuentas', 'el sistema dicta', 'polizas'],
      },
      {
        title: t('sidebar:contabilidadMenu.journal', { defaultValue: 'Libro diario · Pólizas' }),
        url: 'contabilidad/libro-diario',
        icon: BookOpen,
        permission: 'accounting:read',
        premiumLocked: !hasCfdiFeature,
        gatedFeature: 'CFDI',
        keywords: ['polizas', 'libro diario', 'asientos', 'doble partida'],
      },
      {
        title: t('sidebar:contabilidadMenu.trialBalance', { defaultValue: 'Balanza de comprobación' }),
        url: 'contabilidad/balanza',
        icon: Scale,
        permission: 'accounting:read',
        premiumLocked: !hasCfdiFeature,
        gatedFeature: 'CFDI',
        keywords: ['balanza', 'comprobacion', 'saldos', 'cuadre', 'debe haber'],
      },
      {
        title: t('sidebar:contabilidadMenu.taxes', { defaultValue: 'IVA en flujo · DIOT' }),
        url: 'contabilidad/impuestos',
        icon: Percent,
        permission: 'accounting:read',
        premiumLocked: !hasCfdiFeature,
        gatedFeature: 'CFDI',
        keywords: ['iva', 'diot', 'impuestos', 'flujo de efectivo'],
      },
      {
        title: t('sidebar:contabilidadMenu.isr', { defaultValue: 'ISR · Pago provisional' }),
        url: 'contabilidad/isr',
        icon: Percent,
        permission: 'accounting:read',
        premiumLocked: !hasCfdiFeature,
        gatedFeature: 'CFDI',
        keywords: ['isr', 'pago provisional', 'resico', 'impuesto sobre la renta', 'declaracion'],
      },
      {
        title: t('sidebar:contabilidadMenu.fixedAssets', { defaultValue: 'Activos fijos' }),
        url: 'contabilidad/activos-fijos',
        icon: Package,
        permission: 'accounting:read',
        premiumLocked: !hasCfdiFeature,
        gatedFeature: 'CFDI',
        keywords: ['activos fijos', 'depreciacion', 'inversiones', 'deduccion de inversiones', 'activo', 'equipo', 'mobiliario'],
      },
      {
        title: t('sidebar:contabilidadMenu.payroll', { defaultValue: 'Nómina' }),
        url: 'contabilidad/nomina',
        icon: Users,
        permission: 'accounting:read',
        premiumLocked: !hasCfdiFeature,
        gatedFeature: 'CFDI',
        keywords: ['nomina', 'empleados', 'sueldos', 'salarios', 'imss', 'isr nomina', 'recibo de nomina'],
      },
      {
        title: t('sidebar:contabilidadMenu.reports', { defaultValue: 'Reportes contables' }),
        url: 'contabilidad/reportes',
        icon: FileSpreadsheet,
        permission: 'accounting:read',
        premiumLocked: !hasCfdiFeature,
        gatedFeature: 'CFDI',
        keywords: ['estado de resultados', 'balance general', 'reportes contables', 'auxiliares'],
      },
    ].filter(item => !item.permission || can(item.permission)) as any[]

    // «Bancos» (hub de banca en vivo: saldo, transferencias, SPEI) es LEGACY (founder, 11-nov-2026) y ya no sale en el
    // menú para nadie (D35, 15-nov). Las rutas `bancos/*` siguen vivas para quien llegue por la liga directa.
    // No confundir con «Contabilidad → Bancos y cajas» ni «Conciliación con IA», que se quedan.

    // ===================================================================
    // Build Main Sidebar Items (triggers + direct links)
    // ===================================================================
    const mainItems: any[] = []

    // Home
    if (can('home:read') && canWL('AVOQADO_DASHBOARD')) {
      mainItems.push({
        title: t('sidebar:routes.home'),
        url: 'home',
        icon: Home,
        keywords: ['inicio', 'dashboard', 'resumen', 'panel'],
      })
    }

    // Menu / Carta
    if (menuSubItems.length > 0) {
      mainItems.push({
        title: term('menu'),
        url: '#menu',
        icon: BookOpen,
        subSidebar: 'menu',
        keywords: ['carta', 'menu', 'platillos'],
      })
    }

    // Inventario
    if (inventorySubItems.length > 0 && canWL('AVOQADO_INVENTORY')) {
      const hasInventoryFeature = hasFeatureAccess('INVENTORY_TRACKING')
      mainItems.push({
        title: t('sidebar:routes.inventory'),
        url: '#inventory',
        icon: Package,
        subSidebar: 'inventory',
        premiumLocked: !hasInventoryFeature,
        gatedFeature: 'INVENTORY_TRACKING',
        keywords: ['almacen', 'bodega', 'stock'],
      })
    }

    // Ventas
    if (salesSubItems.length > 0) {
      mainItems.push({
        title: t('sidebar:salesMenu.title', { defaultValue: 'Ventas' }),
        url: '#sales',
        icon: ShoppingCart,
        subSidebar: 'sales',
        keywords: ['pedidos', 'cobros', 'pagos', 'ventas', 'transacciones'],
      })
    }

    // Reservaciones — visible teaser. Pro tier badge (⭐) when the venue's plan lacks RESERVATIONS;
    // the reservation pages show the <FeatureGate> paywall.
    if (reservationsSubItems.length > 0 && canWL('AVOQADO_RESERVATIONS')) {
      mainItems.push({
        title: t('sidebar:routes.reservations'),
        url: '#reservations',
        icon: CalendarDays,
        subSidebar: 'reservations',
        premiumLocked: !hasFeatureAccess('RESERVATIONS'),
        gatedFeature: 'RESERVATIONS',
        keywords: ['reservas', 'mesas', 'booking'],
      })
    }

    // TPV (direct link, no sub-sidebar)
    if (can('tpv:read') && canWL('AVOQADO_TPVS')) {
      mainItems.push({
        title: t('sidebar:routes.tpv'),
        url: 'devices',
        icon: Smartphone,
        keywords: ['terminal', 'punto de venta', 'pos', 'dispositivo'],
      })
    }

    // Clientes
    if (customersSubItems.length > 0) {
      mainItems.push({
        title: t('sidebar:customersMenu.title'),
        url: '#customers',
        icon: Handshake,
        subSidebar: 'customers',
        keywords: ['consumidores', 'comensales', 'clientes'],
      })
    }

    // Reportes — NO tier badge: Free can access the section (basic today-only Sales Summary).
    // The Pro parts are gated INSIDE: SalesSummary filters/history + the fully-Pro sub-pages
    // (Ventas por Artículo, Ventas por Categoría, Reembolsos) each show their own <FeatureGate feature="ADVANCED_REPORTS"> paywall.
    if (reportsSubItems.length > 0) {
      mainItems.push({
        title: t('sidebar:reportsMenu.title', { defaultValue: 'Reportes' }),
        url: '#reports',
        icon: BarChart3,
        subSidebar: 'reports',
        keywords: ['reportes', 'analytics', 'estadisticas'],
      })
    }

    // RH (antes «Equipo») — después de lo del día a día y antes de lo administrativo (spec F5). La clave '#team' / 'team' se queda
    // igual para no perder lo que un superadmin ya ocultó (hiddenSidebarItems guarda esa URL).
    if (teamSubItems.length > 0) {
      mainItems.push({
        title: t('rh:menu.title', { defaultValue: 'RH' }),
        url: '#team',
        icon: Users,
        subSidebar: 'team',
        keywords: ['usuarios', 'empleados', 'personal', 'staff', 'rh', 'recursos humanos'],
      })
    }

    // Facturación (CFDI) — always shown (visible teaser). Tier badge
    // on the group when the venue lacks the CFDI feature.
    if (facturacionSubItems.length > 0) {
      mainItems.push({
        title: t('sidebar:facturacionMenu.title', { defaultValue: 'Facturación' }),
        url: '#facturacion',
        icon: Receipt,
        subSidebar: 'facturacion',
        premiumLocked: !hasCfdiFeature,
        gatedFeature: 'CFDI',
        keywords: ['facturas', 'cfdi', 'facturacion', 'sat', 'comprobantes', 'fiscal'],
      })
    }

    // Contabilidad — su propio collapsible (gerencial + fiscal + bancos), gateado por accounting:read.
    if (contabilidadSubItems.length > 0) {
      mainItems.push({
        title: t('sidebar:contabilidadMenu.title', { defaultValue: 'Contabilidad' }),
        url: '#contabilidad',
        icon: Calculator,
        subSidebar: 'contabilidad',
        keywords: ['contabilidad', 'cuanto gane', 'iva', 'fiscal', 'conciliacion', 'estado de resultados', 'polizas', 'balanza', 'diot'],
      })
    }

    // Configuracion — single link into the Settings Hub (account + venue settings).
    // Sub-items now live in the hub's own left nav; keywords keep them findable
    // in the command palette.
    if (!isWhiteLabelVenue || canWL('AVOQADO_SETTINGS')) {
      mainItems.push({
        title: t('sidebar:settingsMenu.title', { defaultValue: 'Configuración' }),
        url: 'settings',
        icon: Settings,
        keywords: [
          'ajustes',
          'configuracion',
          'settings',
          'cuenta',
          'perfil',
          'seguridad',
          'idioma',
          'tema',
          'integraciones',
          'integrations',
          'stripe',
          'google',
          'pos',
          'plan',
          'suscripcion',
          'facturacion',
          'roles',
          'permisos',
          'bitacora',
          'notificaciones',
        ],
      })
    }

    // Mark Avoqado core items with badge when WL module items are present
    if (isWhiteLabelVenue && whiteLabelModuleItems.length > 0) {
      mainItems.forEach(item => {
        ;(item as any).isAvoqadoCore = true
      })
    }

    // Build sub-sidebar sections map
    const allSubSidebarSections: Record<string, any[]> = {}
    if (menuSubItems.length > 0) allSubSidebarSections.menu = menuSubItems
    if (inventorySubItems.length > 0) allSubSidebarSections.inventory = inventorySubItems
    if (salesSubItems.length > 0) allSubSidebarSections.sales = salesSubItems
    if (reservationsSubItems.length > 0) allSubSidebarSections.reservations = reservationsSubItems
    if (teamSubItems.length > 0) allSubSidebarSections.team = teamSubItems
    if (customersSubItems.length > 0) allSubSidebarSections.customers = customersSubItems
    if (reportsSubItems.length > 0) allSubSidebarSections.reports = reportsSubItems
    if (facturacionSubItems.length > 0) allSubSidebarSections.facturacion = facturacionSubItems
    if (contabilidadSubItems.length > 0) allSubSidebarSections.contabilidad = contabilidadSubItems

    // Combine: WL module items first, then Avoqado core items
    return {
      items: [...whiteLabelModuleItems, ...mainItems],
      subSidebarSections: allSubSidebarSections,
    }
  }, [
    t,
    term,
    role,
    effectiveRole,
    checkModuleAccess,
    can,
    hasKYCAccess,
    hasFeatureAccess,
    activeVenue,
    isWhiteLabelEnabled,
    wlNavigation,
    isFeatureEnabled,
    canFeature,
    hasCashMachineDoubts,
    encargosEnElMenu,
    veCostos,
  ])

  // Expose sidebar data to parent for command palette
  // Include sub-sidebar items in navItems for search/command palette discoverability
  const allNavItems = React.useMemo(() => {
    const subItems = Object.values(navMain.subSidebarSections).flat()
    return [...navMain.items, ...subItems]
  }, [navMain])

  React.useEffect(() => {
    onSidebarReady?.({ navItems: allNavItems, hiddenSidebarItems, isSuperadmin })
  }, [allNavItems, hiddenSidebarItems, isSuperadmin, onSidebarReady])

  const superAdminRoutes = React.useMemo(
    () => [
      { title: t('sidebar:summary'), isActive: true, url: '/superadmin', icon: BarChart3 },
      { title: t('sidebar:venues'), isActive: true, url: '/superadmin/venues', icon: Building },
      { title: t('sidebar:features'), isActive: true, url: '/superadmin/features', icon: Zap },
      { title: t('sidebar:revenue'), isActive: true, url: '/superadmin/revenue', icon: DollarSign },
      { title: t('sidebar:analytics'), isActive: true, url: '/superadmin/analytics', icon: TrendingUp },
      { title: t('sidebar:alerts'), isActive: true, url: '/superadmin/alerts', icon: AlertTriangle },
      { title: t('sidebar:testing'), isActive: true, url: '/superadmin/testing', icon: FlaskConical },
      { title: t('sidebar:legacy_admin'), isActive: true, url: '/admin', icon: Settings2, superadminOnly: true },
    ],
    [t],
  )

  // Use all venues for SUPERADMIN and OWNER (consistent with AuthContext), otherwise use user's assigned venues
  const venuesToShow: Array<Venue | SessionVenue> =
    (effectiveRole === 'SUPERADMIN' || effectiveRole === 'OWNER') && allVenues.length > 0 ? allVenues : user.venues
  const defaultVenue: Venue | SessionVenue | null = venuesToShow.length > 0 ? venuesToShow[0] : null

  // Map app User -> NavUser expected shape
  const navUser = React.useMemo(
    () => ({
      name: `${user.firstName} ${user.lastName}`.trim(),
      email: user.email,
      image: user.photoUrl ?? '',
    }),
    [user.firstName, user.lastName, user.email, user.photoUrl],
  )

  const { state: sidebarState, isMobile } = useSidebar()
  const isSidebarCollapsed = sidebarState === 'collapsed' && !isMobile
  const isMac = typeof navigator !== 'undefined' && /Mac|iPod|iPhone|iPad/.test(navigator.userAgent)

  return (
    <Sidebar collapsible="icon" {...props}>
      <SidebarHeader className="shrink-0 p-0 border-b border-sidebar-border">
        {defaultVenue && <VenuesSwitcher venues={venuesToShow} defaultVenue={defaultVenue} />}
      </SidebarHeader>
      {/* Search trigger for command palette */}
      <div className="shrink-0 px-2 py-2">
        <button
          type="button"
          onClick={onSearchClick}
          className={cn(
            'flex w-full items-center gap-2 rounded-md border border-sidebar-border bg-sidebar-accent/50 px-3 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground',
            isSidebarCollapsed && 'justify-center px-0',
          )}
        >
          <Search className="h-4 w-4 shrink-0" />
          {!isSidebarCollapsed && (
            <>
              <span className="flex-1 text-left">{t('sidebar:searchTrigger')}</span>
              <kbd className="pointer-events-none inline-flex h-5 select-none items-center gap-0.5 rounded border border-sidebar-border bg-sidebar px-1.5 font-mono text-[10px] font-medium text-muted-foreground">
                {isMac ? '⌘' : 'Ctrl+'} K
              </kbd>
            </>
          )}
        </button>
      </div>
      <SidebarContent className="overscroll-contain">
        <NavMain
          items={navMain.items}
          superadminItems={user.role === 'SUPERADMIN' ? superAdminRoutes : []}
          hiddenSidebarItems={hiddenSidebarItems}
          isSuperadmin={isSuperadmin}
          onToggleVisibility={isSuperadmin ? handleToggleVisibility : undefined}
          subSidebarSections={navMain.subSidebarSections}
        />
        {/* <NavProjects projects={data.projects} /> */}
      </SidebarContent>
      <SidebarFooter className="shrink-0 p-0 border-t border-sidebar-border">
        {/* TEMP: "Asistente IA" (ChatBubble) deshabilitado por ahora. No borrar — solo comentado
            para que no aparezca en el sidebar. Reactivar descomentando el import arriba y la línea de abajo. */}
        {/* <ChatBubble variant="sidebar" /> */}
        <AcceptPaymentTrigger />
        <NavUser user={navUser} />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  )
}
