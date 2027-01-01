import { Separator } from '@radix-ui/react-separator'
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { AppSidebar } from './components/Sidebar/app-sidebar'
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from './components/ui/breadcrumb'
import { SidebarInset, SidebarProvider, SidebarTrigger } from './components/ui/sidebar'
import { ThemeToggle } from './components/theme-toggle'
import { useAuth } from './context/AuthContext'
import { useEffect, useState } from 'react'
// ChatBubble moved to sidebar footer; imported directly by AppSidebar.
import DashboardCommandPalette from './components/Sidebar/DashboardCommandPalette'
import type { SidebarMeta } from './components/Sidebar/app-sidebar'
import { DemoBanner } from './components/DemoBanner'
import { AvisoDeImpresoraQueNoImprime } from '@/components/AvisoDeImpresoraQueNoImprime'
import { AvisoDeCostos } from '@/components/AvisoDeCostos'
import { AvisoDeZonaHoraria } from '@/components/AvisoDeZonaHoraria'
import { TrialStatusBanner } from './components/TrialStatusBanner'
import { PaymentSetupAlert } from './components/PaymentSetupAlert'
import { VenueSuspendedScreen } from './components/VenueSuspendedScreen'
import { StaffRole } from './types'
import { isDemoVenueStatus, isOutOfServiceVenueStatus } from './types/superadmin'
import { useCurrentVenue } from './hooks/use-current-venue'
import { useAccess } from './hooks/use-access'
import { Button } from './components/ui/button'
import { Shield, ArrowLeft } from 'lucide-react'
import { NotificationBell } from './components/notifications/NotificationBell'
import { AnnouncementGate } from './components/announcements/AnnouncementGate'
import LanguageSwitcher from './components/language-switcher'
import { ImpersonationHeaderButton } from './components/impersonation/ImpersonationHeaderButton'
import { ImpersonationBanner } from './components/impersonation/ImpersonationBanner'
import { ImpersonationShortcut } from './components/impersonation/ImpersonationShortcut'
import { ImpersonationScreenRing } from './components/impersonation/ImpersonationScreenRing'
import { ImpersonationErrorListener } from './components/impersonation/ImpersonationErrorListener'
import { useInventoryWelcomeTourOrchestrator } from './hooks/useInventoryWelcomeTour'
import { useAutoLaunchPlatformWelcomeTour } from './hooks/useAutoLaunchPlatformWelcomeTour'
import { consumeAtomicTourReturnPath, usePeekAtomicTourCompletion } from './hooks/useAtomicTourListener'
import { useHomeChecklistAutoMark } from './hooks/useHomeChecklistAutoMark'
import { useTourProgressSync } from './hooks/useTourProgressSync'
import { useDemoTour } from './hooks/useDemoTour'
import { useTranslation } from 'react-i18next'
import { useTerminology } from './hooks/use-terminology'
import { BreadcrumbProvider, useBreadcrumb } from './context/BreadcrumbContext'
import { esIdDeRegistro } from './lib/esIdDeRegistro'
import { getDecodedPathSegments } from './lib/document-title'
import { ChatReferencesProvider } from './context/ChatReferencesContext'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import api from './api'
import { useToast } from './hooks/use-toast'
import { LoadingScreen } from './components/spinner'

// Segmentos que son sólo carpeta (no hay pantalla en esa ruta): la miga los pinta como texto, sin liga (evita el 404).
const SEGMENTOS_SIN_PAGINA = new Set(['exports'])

// Route segment -> i18n key mapping
const routeKeyMap: Record<string, string> = {
  payments: 'sidebar:routes.payments',
  exchanges: 'sidebar:routes.exchanges',
  exports: 'sidebar:routes.exports',
  orders: 'sidebar:routes.orders',
  home: 'sidebar:routes.home',
  menu: 'sidebar:routes.menu',
  settings: 'sidebar:routes.settings',
  shifts: 'sidebar:routes.shifts',
  'cash-machine-doubts': 'sidebar:routes.cashMachineDoubts',
  categories: 'sidebar:routes.categories',
  products: 'sidebar:routes.products',
  users: 'sidebar:routes.users',
  waiters: 'sidebar:routes.waiters',
  tpv: 'sidebar:routes.tpv',
  devices: 'sidebar:routes.tpv',
  overview: 'sidebar:routes.overview',
  menumaker: 'sidebar:routes.menumaker',
  editvenue: 'sidebar:routes.editvenue',
  'activar-cobros': 'sidebar:routes.paymentActivation',
  'credit-packs': 'sidebar:routes.creditPacks',
  'payment-links': 'sidebar:routes.paymentLinks',
  // Toda el área de promociones venía saliendo en inglés en la miga de pan
  // ("Promotions › Discounts") porque nunca se mapearon sus segmentos.
  promotions: 'sidebar:promotionsMenu.title',
  discounts: 'sidebar:promotionsMenu.discounts',
  coupons: 'sidebar:promotionsMenu.coupons',
  upsell: 'sidebar:promotionsMenu.upsell',
  // Mismo descuido que el de promociones, repetido al montar la tarjeta digital:
  // la miga de pan salia "Loyalty > Card" sobre un dashboard en espanol.
  customers: 'sidebar:customersMenu.title',
  loyalty: 'sidebar:customersMenu.loyalty',
  card: 'sidebar:customersMenu.walletCard',
  referrals: 'sidebar:customersMenu.referrals',
  campaigns: 'sidebar:customersMenu.campaigns',
  'gift-cards': 'sidebar:customersMenu.giftCards',
  // Tercera vez que aparece el mismo descuido (promociones, luego la tarjeta digital), asi que
  // esta pasada mapea el resto de las secciones navegables de una vez. Un segmento sin entrada
  // aqui NO falla: cae al fallback de abajo, que humaniza el slug de la URL — y como los slugs
  // estan en ingles, el usuario en espanol acababa leyendo "Modifier groups", "Purchase orders"
  // o "Suppliers". `dashboard.breadcrumbs.test.ts` avisa si se agrega una ruta nueva sin pasar
  // por aqui, para que no haya una cuarta ronda.
  // Catalogo
  menus: 'menu:menumaker.nav.menus',
  services: 'menu:menumaker.nav.services',
  'modifier-groups': 'menu:menumaker.nav.modifierGroups',
  'product-options': 'menu:menumaker.nav.productOptions',
  groups: 'sidebar:routes.customerGroups',
  bundles: 'sidebar:routes.bundles',
  'sales-summary': 'sidebar:routes.reportSalesSummary',
  'kitchen-history': 'sidebar:reportsMenu.kitchenHistory',
  'class-attendance': 'sidebar:reportsMenu.classAttendance',
  'sales-by-item': 'sidebar:routes.reportSalesByItem',
  'sales-by-category': 'sidebar:routes.reportSalesByCategory',
  'home-charts': 'sidebar:routes.reportHomeCharts',
  'pay-later-aging': 'sidebar:routes.reportPayLaterAging',
  // Inventario y compras
  inventory: 'sidebar:routes.inventory',
  suppliers: 'sidebar:routes.suppliers',
  vendors: 'sidebar:routes.suppliers',
  'purchase-orders': 'sidebar:routes.purchaseOrders',
  'raw-materials': 'sidebar:routes.rawMaterials',
  ingredients: 'sidebar:routes.ingredients',
  recipes: 'sidebar:routes.recipes',
  modifiers: 'sidebar:routes.modifiers',
  'stock-counts': 'sidebar:routes.stockCounts',
  waste: 'sidebar:routes.waste',
  counts: 'sidebar:routes.stockCounts',
  transfers: 'sidebar:routes.transfers',
  transferencias: 'sidebar:routes.transfers',
  // Dinero (hz:42319dbd): la miga decía «Available balance» en el panel en español.
  'available-balance': 'sidebar:availableBalance',
  // Marca blanca: los nombres de su menú lateral (salía «Venues › … › Managers», hz:e07ccfdd:D1)
  venues: 'sidebar:venues',
  managers: 'sidebar:playtelecom.managers',
  sales: 'sidebar:playtelecom.sales',
  stock: 'sidebar:playtelecom.stock',
  stores: 'sidebar:playtelecom.stores',
  promoters: 'sidebar:playtelecom.promoters',
  'tpv-config': 'sidebar:routes.configuracion',
  // Operacion
  reservations: 'sidebar:routes.reservations',
  waitlist: 'sidebar:routes.waitlist',
  // «Canales de reserva»: salía «Online booking» en la miga de pan (D17, tutoriales 5-nov).
  'online-booking': 'sidebar:reservationsMenu.onlineBooking',
  passes: 'sidebar:routes.passes',
  reviews: 'sidebar:routes.reviews',
  delivery: 'sidebar:routes.delivery',
  'online-ordering': 'sidebar:routes.onlineOrdering',
  ecommerce: 'sidebar:routes.ecommerce',
  calendar: 'sidebar:routes.calendar',
  history: 'sidebar:routes.history',
  asistencia: 'sidebar:routes.attendance',
  team: 'sidebar:routes.teams',
  commissions: 'sidebar:routes.commissions',
  'servicio-pago': 'sidebar:teamMenu.servicePay',
  rh: 'rh:menu.title',
  puestos: 'rh:menu.positions',
  // Dinero
  refunds: 'sidebar:routes.refunds',
  disputes: 'sidebar:routes.disputes',
  subscriptions: 'sidebar:routes.subscriptions',
  billing: 'sidebar:routes.billing',
  bancos: 'sidebar:routes.banks',
  contabilidad: 'sidebar:routes.accounting',
  nomina: 'sidebar:routes.payroll',
  // Contabilidad: el mismo nombre que en el menú lateral (salía «Buzon», «Conciliacion», «Isr»)
  ingresos: 'sidebar:contabilidadMenu.income',
  conciliacion: 'sidebar:contabilidadMenu.reconciliation',
  resumen: 'sidebar:contabilidadMenu.summary',
  buzon: 'sidebar:contabilidadMenu.cfdiInbox',
  'cuentas-por-pagar': 'sidebar:contabilidadMenu.payable',
  catalogo: 'sidebar:contabilidadMenu.chart',
  'libro-diario': 'sidebar:contabilidadMenu.journal',
  balanza: 'sidebar:contabilidadMenu.trialBalance',
  impuestos: 'sidebar:contabilidadMenu.taxes',
  isr: 'sidebar:contabilidadMenu.isr',
  'activos-fijos': 'sidebar:contabilidadMenu.fixedAssets',
  'tender-types': 'sidebar:routes.tenderTypes',
  'service-charges': 'sidebar:routes.serviceCharges',
  'work-orders': 'sidebar:salesMenu.workOrders',
  'payment-methods': 'sidebar:routes.paymentMethods',
  fiscal: 'sidebar:routes.fiscal',
  cfdi: 'sidebar:routes.cfdi',
  configuracion: 'sidebar:routes.configuracion',
  preparacion: 'sidebar:routes.preparacion',
  // Reportes
  reports: 'sidebar:routes.reports',
  reportes: 'sidebar:routes.reports',
  // Ajustes
  account: 'sidebar:routes.account',
  profile: 'sidebar:routes.profile',
  security: 'sidebar:routes.security',
  preferences: 'sidebar:routes.preferences',
  notifications: 'sidebar:routes.notifications',
  documents: 'sidebar:routes.documents',
  privacy: 'venue:edit.nav.privacy',
  'basic-info': 'venue:edit.nav.basicInfo',
  'contact-images': 'venue:edit.nav.contactImages',
  general: 'sidebar:routes.general',
  branding: 'sidebar:routes.branding',
  integrations: 'sidebar:routes.integrations',
  pases: 'sidebar:routes.passes',
  shopify: 'sidebar:routes.shopify',
  'print-stations': 'sidebar:routes.printStations',
  'floor-plan': 'sidebar:routes.floorPlan',
  'receipt-layout': 'sidebar:routes.receiptLayout',
  'service-courses': 'serviceCourses:title',
  'role-permissions': 'sidebar:routes.rolePermissions',
  'activity-log': 'sidebar:routes.activityLog',
  // Inventario (el modulo mas grande: 24 rutas). "Stock overview" salia asi, en ingles,
  // en la miga de pan de su pantalla principal.
  'stock-overview': 'sidebar:routes.stockOverview',
  'product-stock': 'sidebar:routes.productStock',
  'auto-reorder': 'sidebar:routes.autoReorder',
  profitability: 'sidebar:routes.profitability',
  'inter-venue-transfers': 'sidebar:routes.interVenueTransfers',
  'modifier-analytics': 'sidebar:routes.modifierAnalytics',
  restocks: 'sidebar:routes.restocks',
  // Acciones
  create: 'sidebar:routes.create',
  edit: 'sidebar:routes.edit',
}

function DashboardContent() {
  const { t } = useTranslation()
  const { t: tVenue } = useTranslation('venue')
  const { term } = useTerminology()
  const { toast } = useToast()
  const location = useLocation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { user, authorizeVenue, allVenues, activeVenue, switchVenue } = useAuth()
  const { venue, venueSlug, fullBasePath, isLoading, hasVenueAccess } = useCurrentVenue()
  const { access, can } = useAccess()
  const { customSegments } = useBreadcrumb()

  // Mount the inventory welcome tour orchestrator here (stable across
  // venue sub-routes like /menumaker/* and /inventory/*), so the tour can
  // navigate between sections without losing state.
  useInventoryWelcomeTourOrchestrator()

  // Mount the platform-wide welcome tour orchestrator. Mounting it here
  // (instead of in Home.tsx) keeps it alive while the tour navigates
  // between pages, so the resume effect inside the hook can re-create
  // driver.js on each matching page.
  useAutoLaunchPlatformWelcomeTour()

  // Marca pasos del HomeSetupChecklist como done apenas un atomic tour
  // notifica completion. Listener cross-page (siempre vivo aquí en el
  // dashboard shell) — así no dependemos de que la Home esté montada en
  // el momento exacto del notify.
  useHomeChecklistAutoMark()

  // Sync del cache de tour-progress con backend (lastStepIndex por step
  // dentro de `home-checklist`). Hidrata el Map al boot, escribe writes
  // del cache vía `setValue` con debounce de 500ms.
  useTourProgressSync()

  // Live-demo journey (`?demoTour=venta-tpv`): crea el cobro simulado del
  // visitante vía /live-demo/sim/fast-payment y lo guía con un tour hasta
  // Ventas → Transacciones donde su pago acaba de aparecer. Inerte fuera
  // de venues demo (LIVE_DEMO/TRIAL). Montado aquí (no en una página) para
  // que el tour sobreviva la navegación entre rutas del venue.
  useDemoTour()

  // Cuando un atomic tour completa, si el HomeSetupChecklist había
  // registrado un return path antes de lanzarlo, regresamos al usuario a
  // esa ruta (típicamente Home). Pequeño delay para que el último popover
  // del tour termine de cerrarse antes del navigate. Usamos peek (no
  // drena la cola) para que HomeSetupChecklist al re-montar siga
  // recibiendo la completion y pueda marcar el step como done.
  usePeekAtomicTourCompletion(() => {
    const returnPath = consumeAtomicTourReturnPath()
    if (!returnPath) return
    window.setTimeout(() => navigate(returnPath), 150)
  })

  // Persistimos el fullBasePath actual del venue en sessionStorage para
  // que handlers DOM no-React (ej.: el botón "Volver a inicio" inyectado
  // dentro de un popover de driver.js) puedan leerlo sin tener acceso a
  // hooks. La ruta cambia cuando el user cambia de venue.
  useEffect(() => {
    if (!venueSlug) return
    try {
      sessionStorage.setItem('avoqado-current-venue-base-path', fullBasePath)
    } catch {
      /* noop */
    }
  }, [venueSlug, fullBasePath])

  // Command palette state
  const [commandOpen, setCommandOpen] = useState(false)
  const [sidebarMeta, setSidebarMeta] = useState<SidebarMeta>({ navItems: [], hiddenSidebarItems: [], isSuperadmin: false })
  // SUPERADMIN impersonation picker — popover open state controlled by the header button + global shortcut
  const [impersonationPickerOpen, setImpersonationPickerOpen] = useState(false)

  // Cmd+K / Ctrl+K shortcut
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === 'k' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        setCommandOpen(prev => !prev)
      }
    }
    document.addEventListener('keydown', down)
    return () => document.removeEventListener('keydown', down)
  }, [])

  // Record the last venue slug where the user had access, to recover from invalid deep links.
  const [lastAccessibleVenueSlug, setLastAccessibleVenueSlug] = useState<string | null>(null)

  // SUPERADMIN tiene acceso global entre venues; OWNER queda limitado a su scope backend.
  const hasGlobalVenueAccess = user?.role === StaffRole.SUPERADMIN

  // Cuando el usuario accede a un venue al que tiene permisos, recordarlo como último válido
  useEffect(() => {
    if (venueSlug && hasVenueAccess) {
      setLastAccessibleVenueSlug(venueSlug)
    }
  }, [venueSlug, hasVenueAccess])

  // Verificar autorización al montar y cuando cambia el slug
  useEffect(() => {
    if (venueSlug) {
      authorizeVenue(venueSlug)
    }
  }, [venueSlug, authorizeVenue])

  // Restore to the last valid venue without artificial delays.
  useEffect(() => {
    if (!venueSlug || hasVenueAccess || hasGlobalVenueAccess || isLoading) {
      return
    }

    if (!lastAccessibleVenueSlug || lastAccessibleVenueSlug === venueSlug) {
      return
    }

    const currentPath = location.pathname
    const newPath = currentPath.startsWith('/wl/')
      ? currentPath.replace(/wl\/venues\/[^/]+/, `wl/venues/${lastAccessibleVenueSlug}`)
      : currentPath.replace(/venues\/[^/]+/, `venues/${lastAccessibleVenueSlug}`)

    if (newPath !== currentPath) {
      navigate(newPath, { replace: true })
    }
  }, [venueSlug, hasVenueAccess, hasGlobalVenueAccess, isLoading, lastAccessibleVenueSlug, location.pathname, navigate])

  // Mutation para reactivar venue suspendido
  const reactivateVenueMutation = useMutation({
    mutationFn: async () => {
      await api.post(`/api/v1/dashboard/venues/${venue?.id}/reactivate`)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['status'] })
      window.location.reload()
    },
    onError: (error: any) => {
      toast({
        title: tVenue('venueSuspended.reactivateErrorTitle'),
        description: error?.response?.data?.message || tVenue('venueSuspended.reactivateError'),
        variant: 'destructive',
      })
    },
  })

  // Si está cargando el venue, mostrar estado de carga
  if (isLoading) {
    return <LoadingScreen message={t('dashboardShell.loadingVenue')} />
  }

  // Verificar si el venue está suspendido/cerrado (bloquear acceso completo)
  // SUPERADMIN puede acceder a cualquier venue, incluso suspendido
  const isVenueSuspended = venue?.status === 'SUSPENDED'
  const isVenueAdminSuspended = venue?.status === 'ADMIN_SUSPENDED'
  const isVenueClosed = venue?.status === 'CLOSED'
  const isSuperadmin = user?.role === StaffRole.SUPERADMIN

  if (venue && (isVenueSuspended || isVenueAdminSuspended || isVenueClosed) && !isSuperadmin) {
    // El permiso que pide el SERVIDOR para suspender y reactivar: el dueño de la organización lo tiene aunque aquí su puesto sea otro.
    // Mientras carga, o si no carga, el puesto en ESTA sucursal (quien es cajera aquí y administradora en otra no la reactiva).
    const roleHere = user?.venues?.find(v => v.id === venue.id)?.role ?? user?.role
    const canManage = access ? can('venues:manage') : [StaffRole.OWNER, StaffRole.ADMIN].includes(roleHere as StaffRole)
    const canReactivate = isVenueSuspended && canManage
    const otra = user?.venues?.find(v => v.id !== venue.id && !isOutOfServiceVenueStatus(v.status))

    return (
      <VenueSuspendedScreen
        status={venue.status as 'SUSPENDED' | 'ADMIN_SUSPENDED' | 'CLOSED'}
        venueName={venue.name}
        planVenueId={canManage && !isVenueClosed ? venue.id : undefined}
        suspensionReason={venue.suspensionReason}
        canReactivate={canReactivate}
        onReactivate={() => reactivateVenueMutation.mutate()}
        isReactivating={reactivateVenueMutation.isPending}
        onSelectOther={otra && (() => void switchVenue(otra.slug).catch(() => {}))}
      />
    )
  }

  // Si el usuario NO tiene acceso al slug, restaurar al último venue válido o mostrar acceso denegado.
  if (venueSlug && !hasVenueAccess && !hasGlobalVenueAccess) {
    // Mientras se restaura al último slug válido, mostrar estado de transición.
    if (lastAccessibleVenueSlug && lastAccessibleVenueSlug !== venueSlug) {
      return <LoadingScreen message={t('dashboardShell.restoringAccess')} />
    }

    // Si no hay venue válido anterior o no es privilegiado, mostrar mensaje de acceso denegado
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center">
          <h2 className="text-2xl font-bold text-foreground mb-2">{t('dashboardShell.accessDenied')}</h2>
          <p className="text-muted-foreground">{t('dashboardShell.noPermission')}</p>
        </div>
      </div>
    )
  }

  // Con acceso, authorizeVenue siempre deja activeVenue en la sucursal de la URL, así que esto se cumple
  // al siguiente render; sin acceso o sin sucursal no hay nada que esperar.
  const sucursalActivaAlDia = !venue || !hasVenueAccess || activeVenue?.id === venue.id

  // Determine the route prefix based on current location
  const isWhiteLabelRoute = location.pathname.startsWith('/wl/')
  const routePrefix = isWhiteLabelRoute ? '/wl' : '/venues'

  const pathSegments = getDecodedPathSegments(location.pathname).slice(1) // Remover 'venues' o 'wl' del inicio

  // Get the display name for a path segment
  const getDisplayName = (segment: string, index: number): string => {
    // Check for custom breadcrumb first
    if (customSegments[segment]) {
      return customSegments[segment]
    }

    // Si es el primer segmento (slug del venue), usar el nombre del venue actual
    if (index === 0 && venue && segment === venueSlug) {
      return venue.name
    }

    // Para otros segmentos, verificar si corresponde a un slug de venue
    // Para propietarios (OWNER), buscar en allVenues
    if (user?.role === StaffRole.OWNER && allVenues?.length) {
      const venueMatch = allVenues.find(v => v.slug === segment)
      if (venueMatch) return venueMatch.name
    }
    // Para usuarios regulares, buscar en su lista de venues
    else if (user?.venues?.length) {
      const venueMatch = user.venues.find(v => v.slug === segment)
      if (venueMatch) return venueMatch.name
    }

    // Check if we have a predefined display name for this segment
    const lowerSegment = segment.toLowerCase()
    // «loyalty/promotions» es la promo de lealtad, no el menú de combos/2×1 que también se llama «promotions».
    if (lowerSegment === 'promotions' && pathSegments[index - 1]?.toLowerCase() === 'loyalty') {
      return t('sidebar:customersMenu.loyaltyPromotions')
    }
    // «devices/orders» son los pedidos de terminales, no el historial de ventas; se llama como su pestaña.
    if (lowerSegment === 'orders' && pathSegments[index - 1]?.toLowerCase() === 'devices') {
      return t('tpv:tabs.orders')
    }
    // «reports/payment-methods» es cómo pagó el cliente («Formas de pago»); en Facturación es la tarjeta del plan («Métodos de pago»).
    if (lowerSegment === 'payment-methods' && pathSegments[index - 1]?.toLowerCase() === 'reports') {
      return t('sidebar:reportsMenu.paymentMethods')
    }
    // La palabra del giro, igual que en el menú lateral: «Menú», «Catálogo», «Productos/Servicios»…
    if (lowerSegment === 'menumaker') return term('menu')
    if (routeKeyMap[lowerSegment]) {
      return t(routeKeyMap[lowerSegment])
    }

    // El id de un registro no se lee: «Pagos › Detalle». Un nombre propio (setCustomSegment, arriba) sigue mandando.
    if (esIdDeRegistro(segment)) return t('sidebar:routes.detail')

    // Segmento sin mapear: se humaniza aqui (guiones -> espacios, solo la
    // primera letra en mayuscula). Antes lo hacia `capitalize` de CSS, que
    // ademas destrozaba los nombres ya traducidos: "Ligas de pago" -> "Ligas De Pago".
    return lowerSegment.replace(/[-_]+/g, ' ').replace(/^./, c => c.toUpperCase())
  }

  return (
    <SidebarProvider className="theme-scaled">
      <AppSidebar user={user} variant="inset" onSidebarReady={setSidebarMeta} onSearchClick={() => setCommandOpen(true)} />
      <SidebarInset
        style={
          {
            '--font-sans': 'var(--font-inter)',
          } as React.CSSProperties
        }
      >
        <header
          className={`flex h-14 md:h-16 shrink-0 items-center justify-between transition-[width,height] ease-linear group-has-data-[collapsible=icon]/sidebar-wrapper:h-12 px-3 md:px-4 text-foreground`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <SidebarTrigger className="-ml-1 shrink-0" />
            <Separator orientation="vertical" className="h-4 mr-2 hidden sm:block" />
            {/* Breadcrumb: Shows venue name + path segments */}
            <Breadcrumb className="hidden sm:block">
              <BreadcrumbList>
                {pathSegments.map((segment, index) => {
                  const isLast = index === pathSegments.length - 1
                  const linkPath = `${routePrefix}/${pathSegments.slice(0, index + 1).join('/')}`
                  const displayName = getDisplayName(segment, index)

                  return (
                    <BreadcrumbItem key={`${segment}-${index}`}>
                      {isLast ? (
                        <BreadcrumbPage>{displayName}</BreadcrumbPage>
                      ) : (
                        <>
                          {SEGMENTOS_SIN_PAGINA.has(segment.toLowerCase()) ? (
                            <span>{displayName}</span>
                          ) : (
                            <BreadcrumbLink as={Link} to={linkPath}>
                              {displayName}
                            </BreadcrumbLink>
                          )}
                          <BreadcrumbSeparator />
                        </>
                      )}
                    </BreadcrumbItem>
                  )
                })}
              </BreadcrumbList>
            </Breadcrumb>
          </div>
          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            {/* Superadmin Navigation Button - only show for SUPERADMIN users */}
            {user?.role === StaffRole.SUPERADMIN && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => navigate('/superadmin')}
                className="flex items-center space-x-1 sm:space-x-2"
              >
                <Shield className="w-4 h-4" />
                <span className="hidden sm:inline">{t('header.superadmin', { ns: 'superadmin' })}</span>
                <ArrowLeft className="w-3 h-3 hidden sm:block" />
              </Button>
            )}
            {/* SUPERADMIN impersonation — button hidden for non-superadmins.
                While an impersonation session is active, the button transforms
                into a destructive "Salir" action. */}
            <ImpersonationHeaderButton open={impersonationPickerOpen} onOpenChange={setImpersonationPickerOpen} />
            <LanguageSwitcher />
            {/* Payment setup alert (SUPERADMIN-only) — header variant shows
                a compact gradient icon button that opens a popover with the
                full alert card. Replaces the old fixed floating version that
                used to cover pagination in the bottom-right. */}
            {venue && <PaymentSetupAlert venueId={venue.id} variant="header" />}
            <NotificationBell />
            <ThemeToggle />
          </div>
        </header>

        {/* Impersonation banner — visible only while the SUPERADMIN is inside
            a read-only impersonation session. Sticky at the top with a striped
            amber→pink gradient that is visually distinct from every other banner. */}
        <ImpersonationBanner />

        {/* Demo conversion banner — shows for BOTH the onboarding TRIAL venue
            (convert-this-venue flow) and the public LIVE_DEMO venue
            (create-real-account flow). DemoBanner branches by status. */}
        {isDemoVenueStatus(venue?.status) && <DemoBanner />}

        {/* Trial Status Banner - show for non-demo venues with active feature trials */}
        {venue?.status !== 'TRIAL' && venue?.status !== 'LIVE_DEMO' && <TrialStatusBanner />}

        {/* Una impresora de cocina que no imprime se ve desde cualquier página (hz:ffa5d034:D3). */}
        <AvisoDeImpresoraQueNoImprime />

        {/* Cambió la zona horaria de la sucursal con el panel abierto (hz:5c5a6715:D9). */}
        <AvisoDeZonaHoraria />
        <AvisoDeCostos />

        <div className="flex flex-col flex-1 gap-4 p-4">
          {/* Main Content */}
          <div className={`flex-1 rounded-xl bg-background transition-colors duration-200`}>
            {/* Lo que una pantalla arma al montarse (el rango de fechas en la zona del negocio, filtros
                con ids de la sucursal) debe salir de la sucursal de la URL. Por eso: (1) la key la vuelve
                a montar al cambiar de sucursal, y (2) no se monta mientras `activeVenue` (de donde casi
                todas leen la zona) siga en la anterior; se pone al día en el efecto de authorizeVenue. */}
            {sucursalActivaAlDia && <Outlet key={venueSlug ?? undefined} />}
          </div>
        </div>

        {/* Anuncio de plataforma que Avoqado marcó para interrumpir. Vive AQUÍ, en el
            layout, no dentro del Home: si viviera en el Home sólo lo vería quien pasa por
            el inicio. Sale una vez, se cierra, y después queda en la campana. */}
        <AnnouncementGate />

        {/* PaymentSetupAlert moved to the header (see above) — the floating
            bottom-right version was covering DataTable pagination. */}

        {/* ChatBubble trigger has moved to the sidebar footer (see AppSidebar).
            The chat panel itself is still position:fixed so it opens from the
            bottom-right regardless of where the trigger button lives. */}
      </SidebarInset>
      <DashboardCommandPalette
        open={commandOpen}
        onOpenChange={setCommandOpen}
        navItems={sidebarMeta.navItems}
        hiddenSidebarItems={sidebarMeta.hiddenSidebarItems}
        isSuperadmin={sidebarMeta.isSuperadmin}
        onOpenImpersonation={() => setImpersonationPickerOpen(true)}
      />

      {/* Global keyboard shortcut (⌘⇧I) to toggle the impersonation picker / exit. */}
      <ImpersonationShortcut onTogglePicker={() => setImpersonationPickerOpen(prev => !prev)} />

      {/* Whole-screen amber ring while impersonating — peripheral-vision reminder. */}
      <ImpersonationScreenRing />

      {/* Turns impersonation 401/403 responses into toasts + state cleanup. */}
      <ImpersonationErrorListener />
    </SidebarProvider>
  )
}

export default function Dashboard() {
  return (
    <BreadcrumbProvider>
      <ChatReferencesProvider>
        <DashboardContent />
      </ChatReferencesProvider>
    </BreadcrumbProvider>
  )
}
