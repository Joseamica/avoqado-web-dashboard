import { useTranslation } from 'react-i18next'
import { Navigate, NavLink } from 'react-router-dom'
import { Home, Layers, Store } from 'lucide-react'
import LanguageSwitcher from '@/components/language-switcher'
import { NotificationBell } from '@/components/notifications/NotificationBell'
import { BusinessSwitcher, SwitcherPlace } from '@/components/Sidebar/BusinessSwitcher'
import { NavUser } from '@/components/Sidebar/nav-user'
import { LoadingScreen } from '@/components/spinner'
import { ThemeToggle } from '@/components/theme-toggle'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
} from '@/components/ui/sidebar'
import { useAuth } from '@/context/AuthContext'
import { useMyBusinesses } from '@/hooks/useMyBusinesses'
import { useOpenVenue } from '@/hooks/useOpenVenue'
import { cn } from '@/lib/utils'
import { BusinessPanel } from './BusinessPanel'

/** «Todos mis negocios»: su menú y su panel, para quien tiene sucursales en dos negocios o más. */
export default function MyBusinessesLayout() {
  const { t } = useTranslation(['sidebar', 'organization', 'businesses'])
  const { user } = useAuth()
  const { negocios } = useMyBusinesses()
  const abrirSucursal = useOpenVenue()

  // ProtectedRoute pinta antes de saber quién es: sin esto, recargar aquí la sacaría.
  if (!user) return <LoadingScreen />
  // `null` = el SERVIDOR no pudo leerlo: se queda, y el AuthContext lo vuelve a pedir.
  if (user.businessPanel !== null && user.businessPanel?.entry?.kind !== 'ALL') return <Navigate to="/" replace />

  const titulo = t('businesses:title.all')
  const sucursales = negocios.reduce((n, negocio) => n + negocio.venues.length, 0)
  const menu = [
    { to: '/my-businesses', name: t('organization:sidebar.dashboard'), icon: Home },
    ...negocios.map(({ id, name }) => ({ to: `/organizations/${id}`, name, icon: Store })),
  ]
  return (
    <SidebarProvider className="theme-scaled">
      <Sidebar collapsible="icon" variant="inset">
        <SidebarHeader>
          <BusinessSwitcher>
            <SwitcherPlace
              icon={Layers}
              title={titulo}
              subtitle={`${t('sidebar:businessSwitcher.businesses', { count: negocios.length })} · ${t('organization:venuesCount', { count: sucursales })}`}
            />
          </BusinessSwitcher>
        </SidebarHeader>
        <SidebarContent>
          <nav aria-label={titulo}>
            <SidebarGroup>
              <SidebarMenu>
                {menu.map(({ to, name, icon: Icon }) => (
                  <SidebarMenuItem key={to}>
                    <SidebarMenuButton asChild>
                      <NavLink
                        to={to}
                        className={({ isActive }) => cn(isActive && 'bg-sidebar-accent font-medium text-sidebar-accent-foreground')}
                      >
                        <Icon aria-hidden />
                        <span>{name}</span>
                      </NavLink>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroup>
          </nav>
        </SidebarContent>
        <SidebarFooter>
          <NavUser
            outsideVenue
            user={{ name: `${user.firstName ?? ''} ${user.lastName ?? ''}`.trim(), email: user.email, image: user.photoUrl ?? '' }}
          />
        </SidebarFooter>
        <SidebarRail />
      </Sidebar>
      <SidebarInset style={{ '--font-sans': 'var(--font-inter)' } as React.CSSProperties}>
        <header className="flex h-14 shrink-0 items-center justify-between px-3 text-foreground md:h-16 md:px-4">
          <SidebarTrigger className="-ml-1 shrink-0" />
          <div className="flex items-center gap-2">
            <LanguageSwitcher />
            <NotificationBell />
            <ThemeToggle />
          </div>
        </header>
        <BusinessPanel scope={{ kind: 'ALL' }} onOpenVenue={abrirSucursal} />
      </SidebarInset>
    </SidebarProvider>
  )
}
