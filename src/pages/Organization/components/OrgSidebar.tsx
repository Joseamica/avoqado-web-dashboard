import { BusinessSwitcher, SwitcherPlace } from '@/components/Sidebar/BusinessSwitcher'
import { NavUser } from '@/components/Sidebar/nav-user'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from '@/components/ui/sidebar'
import { useAuth } from '@/context/AuthContext'
import { useCurrentOrganization } from '@/hooks/use-current-organization'
import { useMyBusinesses } from '@/hooks/useMyBusinesses'
import { useOpenVenue } from '@/hooks/useOpenVenue'
import { VenueLink } from '@/pages/Businesses/components/VenueLink'
import { VenueStatus } from '@/types/superadmin'
import {
  Clock,
  ChevronRight,
  Coins,
  LayoutDashboard,
  Link2,
  MessageSquare,
  Package,
  Receipt,
  MapPin,
  ScrollText,
  Send,
  Settings,
  Smartphone,
  Store,
  Target,
  Upload,
  Users,
} from 'lucide-react'
import React, { useEffect, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { matchPath, NavLink, useLocation, useParams } from 'react-router-dom'

type OrgSidebarProps = React.ComponentProps<typeof Sidebar> & { catalogOnly?: boolean }

const OrgSidebar: React.FC<OrgSidebarProps> = ({ catalogOnly = false, ...props }) => {
  const { t } = useTranslation('organization')
  const { orgId } = useParams<{ orgId: string }>()
  const { pathname, key } = useLocation()
  const { setOpenMobile } = useSidebar()
  const { organization, statsQuery, hasSerializedInventory } = useCurrentOrganization({ includeVenues: false })
  const { user, allVenues } = useAuth()
  const { negocios } = useMyBusinesses()
  const abrirSucursal = useOpenVenue()

  // En el teléfono el menú tapa la página: se quita al tocar un renglón, también el de la página donde ya está.
  useEffect(() => setOpenMobile(false), [key, setOpenMobile])

  // Check if current org has white-label features enabled (any venue with WHITE_LABEL_DASHBOARD module)
  const isWhiteLabelOrg = useMemo(() => {
    return allVenues.some(v => v.organizationId === orgId && v.modules?.some(m => m.module?.code === 'WHITE_LABEL_DASHBOARD' && m.enabled))
  }, [allVenues, orgId])

  const navigationItems = useMemo(
    () =>
      catalogOnly
        ? [
            {
              title: t('sidebar.masterCatalog', { defaultValue: 'Catálogo maestro' }),
              items: [
                {
                  name: t('masterCatalog.navigation.items', { defaultValue: 'Productos' }),
                  href: `/organizations/${orgId}/master-catalog/items`,
                  icon: Package,
                  end: true,
                },
                {
                  name: t('masterCatalog.navigation.imports', { defaultValue: 'Importar' }),
                  href: `/organizations/${orgId}/master-catalog/imports`,
                  icon: Upload,
                },
                {
                  name: t('masterCatalog.navigation.bindings', { defaultValue: 'Asignaciones' }),
                  href: `/organizations/${orgId}/master-catalog/bindings`,
                  icon: Link2,
                },
                {
                  name: t('masterCatalog.navigation.publications', { defaultValue: 'Publicaciones' }),
                  href: `/organizations/${orgId}/master-catalog/publications`,
                  icon: Send,
                },
                {
                  name: t('masterCatalog.navigation.audit', { defaultValue: 'Bitácora' }),
                  href: `/organizations/${orgId}/master-catalog/audit`,
                  icon: ScrollText,
                },
              ],
            },
          ]
        : [
            {
              title: t('sidebar.overview'),
              items: [
                { name: t('sidebar.dashboard'), href: `/organizations/${orgId}`, icon: LayoutDashboard, end: true },
              ],
            },
            {
              title: t('sidebar.management'),
              items: [
                { name: t('sidebar.venues'), href: `/organizations/${orgId}/venues`, icon: Store },
                { name: t('sidebar.team'), href: `/organizations/${orgId}/team`, icon: Users },
                { name: t('sidebar.terminals'), href: `/organizations/${orgId}/terminals`, icon: Smartphone },
                ...(hasSerializedInventory
                  ? [
                      {
                        name: t('sidebar.celulares', { defaultValue: 'Celulares de promotores' }),
                        href: `/organizations/${orgId}/celulares-de-promotores`,
                        icon: Smartphone,
                      },
                    ]
                  : []),
                { name: t('sidebar.activityLog'), href: `/organizations/${orgId}/activity-log`, icon: ScrollText },
              ],
            },
            {
              title: t('sidebar.configuration'),
              items: [
                { name: t('sidebar.settings'), href: `/organizations/${orgId}/settings`, icon: Settings, end: true },
                { name: t('sidebar.serviceCourses'), href: `/organizations/${orgId}/settings/service-courses`, icon: Clock },
              ],
            },
            // White-label org config section (only shown for orgs with WL module)
            ...(isWhiteLabelOrg
              ? [
                  {
                    title: t('organization:sidebar.orgConfig', { defaultValue: 'Configuración del negocio' }),
                    items: [
                      {
                        name: t('organization:sidebar.orgUsers', { defaultValue: 'Usuarios' }),
                        href: `/organizations/${orgId}/users`,
                        icon: Users,
                      },
                      {
                        name: t('organization:sidebar.orgTpvConfig', { defaultValue: 'Configuración TPV' }),
                        href: `/organizations/${orgId}/org-config`,
                        icon: Smartphone,
                      },
                      {
                        name: t('organization:sidebar.orgGoals', { defaultValue: 'Metas' }),
                        href: `/organizations/${orgId}/org-goals`,
                        icon: Target,
                      },
                      {
                        name: t('organization:sidebar.orgCategories', { defaultValue: 'Categorías' }),
                        href: `/organizations/${orgId}/org-categories`,
                        icon: Store,
                      },
                      {
                        name: t('organization:sidebar.orgMessages', { defaultValue: 'Mensajes' }),
                        href: `/organizations/${orgId}/org-messages`,
                        icon: MessageSquare,
                      },
                      {
                        name: t('organization:sidebar.orgStockControl', { defaultValue: 'Control de Stock' }),
                        href: `/organizations/${orgId}/stock-control`,
                        icon: Package,
                      },
                      {
                        name: t('organization:sidebar.sales', { defaultValue: 'Ventas' }),
                        href: `/organizations/${orgId}/sales`,
                        icon: Receipt,
                      },
                      {
                        name: t('organization:sidebar.orgComisiones', { defaultValue: 'Comisiones' }),
                        href: `/organizations/${orgId}/comisiones`,
                        icon: Coins,
                      },
                      {
                        name: t('organization:sidebar.orgManualSales', { defaultValue: 'Subir ventas fuera de TPV' }),
                        href: `/organizations/${orgId}/ventas-externas`,
                        icon: Upload,
                      },
                      {
                        name: t('organization:sidebar.liveLocation', { defaultValue: 'Ubicación de TPVs' }),
                        href: `/organizations/${orgId}/ubicacion-tpvs`,
                        icon: MapPin,
                      },
                    ],
                  },
                ]
              : []),
          ],
    [t, orgId, isWhiteLabelOrg, catalogOnly, hasSerializedInventory],
  )

  // Map app User -> NavUser expected shape
  const navUser = useMemo(
    () => ({
      name: `${user?.firstName || ''} ${user?.lastName || ''}`.trim(),
      email: user?.email || '',
      image: user?.photoUrl ?? '',
    }),
    [user?.firstName, user?.lastName, user?.email, user?.photoUrl],
  )

  return (
    <Sidebar collapsible="icon" {...props}>
      <SidebarHeader>
        <BusinessSwitcher orgId={orgId}>
          <SwitcherPlace
            icon={Store}
            title={organization?.name || t('myOrganization')}
            subtitle={statsQuery.data ? t('businesses:table.venues', { count: statsQuery.data.venueCount }) : '\u00a0'}
          />
        </BusinessSwitcher>
      </SidebarHeader>

      <SidebarContent>
        {navigationItems.map(section => (
          <SidebarGroup key={section.title}>
            <SidebarGroupLabel>{section.title}</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {section.items.map(item => (
                  <SidebarMenuItem key={item.href}>
                    <SidebarMenuButton asChild isActive={!!matchPath({ path: item.href, end: !!item.end }, pathname)}>
                      <NavLink to={item.href} end={item.end}>
                        <item.icon className="size-4" />
                        <span>{item.name}</span>
                      </NavLink>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}

        {/* Quick Access to Venues (only this org's venues) */}
        {!catalogOnly &&
          (() => {
            const currentOrgVenues = (negocios.find(n => n.id === orgId)?.venues ?? []).filter(v => v.status !== VenueStatus.CLOSED)
            if (currentOrgVenues.length === 0) return null
            return (
              <SidebarGroup>
                <SidebarGroupLabel>{t('sidebar.quickAccess')}</SidebarGroupLabel>
                <SidebarGroupContent>
                  <SidebarMenu>
                    {currentOrgVenues.slice(0, 5).map(venue => (
                      <SidebarMenuItem key={venue.id}>
                        <SidebarMenuButton asChild>
                          <VenueLink
                            venue={{ slug: venue.slug, state: 'open' }}
                            destino="inicio"
                            onOpenVenue={abrirSucursal}
                            className="flex items-center gap-2"
                          >
                            <Avatar className="h-4 w-4 rounded">
                              <AvatarImage src={venue.logo} alt={venue.name} />
                              <AvatarFallback className="text-[10px]">{venue.name?.charAt(0).toUpperCase() || 'V'}</AvatarFallback>
                            </Avatar>
                            <span className="truncate">{venue.name}</span>
                          </VenueLink>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    ))}
                    {currentOrgVenues.length > 5 && (
                      <SidebarMenuItem>
                        <SidebarMenuButton asChild>
                          <NavLink to={`/organizations/${orgId}/venues`} className="flex items-center gap-2 text-primary">
                            <ChevronRight className="size-4" />
                            <span>{t('sidebar.viewAll', { count: currentOrgVenues.length })}</span>
                          </NavLink>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    )}
                  </SidebarMenu>
                </SidebarGroupContent>
              </SidebarGroup>
            )
          })()}
      </SidebarContent>

      <SidebarFooter>
        <NavUser user={navUser} outsideVenue />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  )
}

export default OrgSidebar
