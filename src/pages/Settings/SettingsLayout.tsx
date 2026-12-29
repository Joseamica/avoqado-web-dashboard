import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  ArrowLeft,
  Bell,
  CreditCard,
  HandPlatter,
  LayoutGrid,
  Clock,
  Link2,
  Lock,
  PencilRuler,
  Printer,
  Receipt,
  ScrollText,
  Shield,
  SlidersHorizontal,
  Star,
  Store,
  TicketCheck,
  User,
  Wallet,
  WalletCards,
  type LucideIcon,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useAccess } from '@/hooks/use-access'
import { useVenueTier } from '@/hooks/use-tier-feature-access'
import { useWhiteLabelConfig } from '@/hooks/useWhiteLabelConfig'
import { useEncargosEnElMenu } from '@/hooks/use-work-orders'
import { cn } from '@/lib/utils'
import { verTarjetasEnAjustes } from '@/pages/GiftCards/vista'
import { usePestanasDeFacturacion } from '@/pages/Settings/Billing/pestanasDeFacturacion'

interface HubItem {
  to: string
  label: string
  icon: LucideIcon
  dataTour: string
  /** Show the tier Star badge (gating itself stays inside the page) */
  premiumLocked?: boolean
}

const ADMIN_ROLES = ['ADMIN', 'OWNER', 'SUPERADMIN']

function HubNavLink({ item }: { item: HubItem }) {
  const linkClasses = ({ isActive }: { isActive: boolean }) =>
    cn(
      'flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm transition-colors',
      isActive ? 'bg-muted font-medium text-foreground' : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
    )
  return (
    <NavLink to={item.to} className={linkClasses} data-tour={item.dataTour}>
      <item.icon className="h-4 w-4 shrink-0" />
      <span className="truncate">{item.label}</span>
      {item.premiumLocked && <Star className="ml-auto h-3.5 w-3.5 shrink-0 text-emerald-400" />}
    </NavLink>
  )
}

export default function SettingsLayout() {
  const { t } = useTranslation('settings')
  const { fullBasePath, venueId } = useCurrentVenue()
  const navigate = useNavigate()
  const { can, role, isWhiteLabelEnabled, canFeature } = useAccess()
  const { hasFeatureAccess } = useVenueTier()
  // La entrada de tarjetas sigue la MISMA señal de marca blanca que el menú lateral (el módulo de la sede), no la de `/access` (lote ⭐).
  const { isWhiteLabelEnabled: menuEnMarcaBlanca } = useWhiteLabelConfig()
  const { ofrecidos: encargosOfrecidos } = useEncargosEnElMenu(venueId ?? undefined)

  const isAdmin = ADMIN_ROLES.includes(role ?? '')
  const { pestanas: pestanasDeFacturacion } = usePestanasDeFacturacion()
  const showVenueGroup = !isWhiteLabelEnabled || canFeature('AVOQADO_SETTINGS')

  const accountItems: HubItem[] = [
    { to: 'profile', label: t('hub.items.profile'), icon: User, dataTour: 'settings-nav-profile' },
    { to: 'security', label: t('hub.items.security'), icon: Lock, dataTour: 'settings-nav-security' },
    { to: 'preferences', label: t('hub.items.preferences'), icon: SlidersHorizontal, dataTour: 'settings-nav-preferences' },
    { to: 'notifications', label: t('hub.items.notifications'), icon: Bell, dataTour: 'settings-nav-notifications' },
  ]

  const venueItems: HubItem[] = showVenueGroup
    ? [
        // hz:a3cf9914:D31: «Este local» también para quien tiene «Editar datos de la sucursal» (la ruta pide lo mismo).
        ...(isAdmin || can('venues:edit-info')
          ? [{ to: 'local', label: t('hub.items.venueInfo'), icon: Store, dataTour: 'settings-nav-venue-info' }]
          : []),
        ...(isAdmin
          ? [
              { to: 'integrations', label: t('hub.items.integrations'), icon: Link2, dataTour: 'settings-nav-integrations' },
              { to: 'role-permissions', label: t('hub.items.roles'), icon: Shield, dataTour: 'settings-nav-roles' },
            ]
          : []),
        // hz:11b514ad:D1: por permiso, como su ruta (también un GERENTE con «Ver suscripciones», «Ver historial» o «Ver métodos de pago»).
        ...(can('billing:read') && pestanasDeFacturacion.length > 0
          ? [{ to: 'billing', label: t('hub.items.billing'), icon: CreditCard, dataTour: 'settings-nav-billing' }]
          : []),
        ...(can('activity:read')
          ? [
              {
                to: 'activity-log',
                label: t('hub.items.activityLog'),
                icon: ScrollText,
                dataTour: 'settings-nav-activity-log',
                premiumLocked: !hasFeatureAccess('VENUE_AUDIT_LOG'),
              },
            ]
          : []),
        ...(can('printers:read')
          ? [{ to: 'print-stations', label: t('hub.items.printStations'), icon: Printer, dataTour: 'settings-nav-print-stations' }]
          : []),
        ...(can('tables:read')
          ? [
              {
                to: 'floor-plan',
                label: t('hub.items.floorPlan'),
                icon: LayoutGrid,
                dataTour: 'settings-nav-floor-plan',
                premiumLocked: !hasFeatureAccess('TABLE_SERVICE'),
              },
            ]
          : []),
        ...(can('settings:read')
          ? [
              {
                to: 'service-courses',
                label: t('hub.items.serviceCourses'),
                icon: Clock,
                dataTour: 'settings-nav-service-courses',
                premiumLocked: !hasFeatureAccess('TABLE_SERVICE'),
              },
            ]
          : []),
        ...(can('service-charges:read')
          ? [
              {
                to: 'service-charges',
                label: t('hub.items.serviceCharges'),
                icon: HandPlatter,
                dataTour: 'settings-nav-service-charges',
                premiumLocked: !hasFeatureAccess('TABLE_SERVICE'),
              },
            ]
          : []),
        // Apagada también sale: aquí se prende. Lo que decide es si el SERVIDOR la ofrece.
        ...(encargosOfrecidos && !menuEnMarcaBlanca && can('work-orders:configure')
          ? [{ to: 'work-orders', label: t('hub.items.workOrders'), icon: PencilRuler, dataTour: 'settings-nav-work-orders' }]
          : []),
        ...(can('receipt-layout:read')
          ? [{ to: 'receipt-layout', label: t('hub.items.receiptLayout'), icon: Receipt, dataTour: 'settings-nav-receipt-layout' }]
          : []),
        ...(can('tender-types:read')
          ? [{ to: 'tender-types', label: t('hub.items.tenderTypes'), icon: Wallet, dataTour: 'settings-nav-tender-types' }]
          : []),
        ...(verTarjetasEnAjustes({ puedeLeer: can('giftCards:read'), marcaBlanca: menuEnMarcaBlanca })
          ? [
              {
                to: 'gift-cards',
                label: t('hub.items.giftCards'),
                icon: WalletCards,
                dataTour: 'settings-nav-gift-cards',
                // Insignia del plan: vender es Pro (R9). La página explica y deja apagar aunque haya bajado de plan.
                premiumLocked: !hasFeatureAccess('GIFT_CARDS'),
              },
            ]
          : []),
        ...(can('area-tickets:configure')
          ? [
              {
                to: 'area-tickets',
                label: t('hub.items.areaTickets', 'Vales por área'),
                icon: TicketCheck,
                dataTour: 'settings-nav-area-tickets',
              },
            ]
          : []),
      ]
    : []

  const superadminItems: HubItem[] =
    role === 'SUPERADMIN'
      ? [
          {
            to: `${fullBasePath}/payment-config`,
            label: t('hub.items.paymentConfig'),
            icon: Shield,
            dataTour: 'settings-nav-sa-payment-config',
          },
          {
            to: `${fullBasePath}/ecommerce-merchants`,
            label: t('hub.items.ecommerceChannels'),
            icon: Shield,
            dataTour: 'settings-nav-sa-ecommerce',
          },
          {
            to: `${fullBasePath}/merchant-accounts`,
            label: t('hub.items.merchantAccounts'),
            icon: Shield,
            dataTour: 'settings-nav-sa-merchants',
          },
        ]
      : []

  const groups = [
    { key: 'account', label: t('hub.groups.account'), items: accountItems, superadmin: false },
    { key: 'venue', label: t('hub.groups.venue'), items: venueItems, superadmin: false },
    { key: 'superadmin', label: t('hub.groups.superadmin'), items: superadminItems, superadmin: true },
  ].filter(g => g.items.length > 0)

  const nav = (
    <>
      {groups.map(group => (
        <div key={group.key} className="mb-4">
          <p
            className={cn(
              'px-2.5 pb-1.5 pt-3 text-[11px] font-semibold uppercase tracking-wider',
              group.superadmin ? 'text-amber-700 dark:text-amber-400' : 'text-muted-foreground/70',
            )}
          >
            {group.label}
          </p>
          <div className="flex flex-col gap-0.5">
            {group.items.map(item => (
              <HubNavLink key={item.to} item={item} />
            ))}
          </div>
        </div>
      ))}
    </>
  )

  return (
    <div className="flex min-h-screen bg-background">
      {/* Desktop nav */}
      <aside className="hidden w-60 shrink-0 border-r border-border px-3 py-4 md:block" data-tour="settings-hub-nav">
        <Button
          variant="ghost"
          className="mb-2 w-full justify-start gap-2 px-2.5 font-semibold"
          onClick={() => navigate(`${fullBasePath}/home`)}
        >
          <ArrowLeft className="h-4 w-4" />
          {t('hub.title')}
        </Button>
        {nav}
      </aside>

      <div className="min-w-0 flex-1">
        {/* Mobile nav: horizontal scroll strip */}
        <div className="border-b border-border px-2 py-2 md:hidden">
          <div className="flex items-center gap-1 overflow-x-auto">
            <Button
              variant="ghost"
              size="icon"
              className="shrink-0"
              aria-label={t('hub.back')}
              onClick={() => navigate(`${fullBasePath}/home`)}
            >
              <ArrowLeft className="h-4 w-4" />
            </Button>
            {groups
              .flatMap(g => g.items)
              .map(item => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  data-tour={item.dataTour}
                  className={({ isActive }) =>
                    cn(
                      'flex items-center whitespace-nowrap rounded-full px-3 py-1.5 text-sm',
                      isActive ? 'bg-muted font-medium text-foreground' : 'text-muted-foreground',
                    )
                  }
                >
                  {item.label}
                  {item.premiumLocked && <Star className="ml-1 inline h-3 w-3 text-emerald-400" />}
                </NavLink>
              ))}
          </div>
        </div>

        <Outlet />
      </div>
    </div>
  )
}
