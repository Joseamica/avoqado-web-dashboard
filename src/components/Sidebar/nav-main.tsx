import { useState, useEffect, useRef } from 'react'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/Sidebar/collapsible'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  useSidebar,
} from '@/components/ui/sidebar'
import { ArrowLeft, ChevronRight, Crown, Eye, EyeOff, Lock, Star, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { NavLink, useLocation, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import avoqadoIsotipo from '@/assets/Isotipo.png'
import { useNombresDelPlan, usePlanDeFuncion, usePlanQueAbre } from '@/hooks/usePlanOffer'
import { useVenueTier } from '@/hooks/use-tier-feature-access'
import { enlaceActivo } from './enlace-activo'

export type NavSubItem = {
  title: string
  url: string
  superadminOnly?: boolean
  permission?: string | null
  comingSoon?: boolean
  keywords?: string[]
  /**
   * Premium teaser flag — the item belongs to a paid feature the venue
   * hasn't subscribed to. Unlike `locked` (KYC), it still navigates NORMALLY
   * to its `url`; the destination page renders the upsell teaser. Renders a
   * small tier badge so the feature stays discoverable.
   */
  premiumLocked?: boolean
  /**
   * The feature code that gates this item (e.g. 'CFDI', 'INVENTORY_TRACKING').
   * Used by TierBadge to pick ⭐ (Pro) vs 👑 (Premium). Only needed when
   * premiumLocked is true.
   */
  gatedFeature?: string
}

export type NavItem = {
  title: string
  url: string
  icon?: LucideIcon
  isActive?: boolean
  superadminOnly?: boolean
  locked?: boolean
  /**
   * Premium teaser flag — see NavSubItem.premiumLocked. Distinct from
   * `locked` (KYC, routes to kyc-required). A premium-locked item still
   * navigates to its real `url`.
   */
  premiumLocked?: boolean
  /**
   * The feature code that gates this item. Used by TierBadge to pick ⭐ (Pro)
   * vs 👑 (Premium). Only needed when premiumLocked is true.
   */
  gatedFeature?: string
  permission?: string
  isAvoqadoCore?: boolean
  items?: NavSubItem[]
  group?: string
  comingSoon?: boolean
  keywords?: string[]
  subSidebar?: string
}

type SuperadminNavItem = {
  title: string
  url: string
  icon?: LucideIcon
  isActive?: boolean
  superadminOnly?: boolean
  items?: {
    title: string
    url: string
    superadminOnly?: boolean
  }[]
}

export function NavMain({
  items,
  superadminItems,
  hiddenSidebarItems = [],
  isSuperadmin = false,
  onToggleVisibility,
  subSidebarSections = {},
}: {
  items: NavItem[]
  superadminItems?: SuperadminNavItem[]
  hiddenSidebarItems?: string[]
  isSuperadmin?: boolean
  onToggleVisibility?: (url: string) => void
  subSidebarSections?: Record<string, NavItem[]>
}) {
  const navigate = useNavigate()
  const location = useLocation()
  const { t } = useTranslation('sidebar')
  const { state: sidebarState, isMobile, setOpenMobile } = useSidebar()
  // El plan de cada renglón sale de las listas del SERVIDOR (sin ellas, el mapa de hoy).
  const planDe = usePlanDeFuncion()
  const planQueAbre = usePlanQueAbre()
  const nombreDelPlan = useNombresDelPlan()
  // Planes libres: con una v2, /plan-tier dice qué plan trae cada función (`?.`: varias pruebas simulan el gancho a medias).
  const { planDeLaFuncion } = useVenueTier()
  const isCollapsed = sidebarState === 'collapsed' && !isMobile
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({})
  const [activeSubSidebar, setActiveSubSidebar] = useState<string | null>(null)
  // Keep last sub-sidebar key so content stays visible during exit slide animation
  const lastSubSidebarRef = useRef<string | null>(null)
  if (activeSubSidebar) lastSubSidebarRef.current = activeSubSidebar

  const isSuperadminPath = (url: string) => url.startsWith('/superadmin')
  const superadminButtonClass =
    'hover:bg-amber-500/10 dark:hover:bg-amber-500/20 focus-visible:ring-amber-400/60 data-[active=true]:bg-amber-500/15 dark:data-[active=true]:bg-amber-500/25 data-[active=true]:shadow-[0_0_14px_rgba(251,191,36,0.35)]'
  const superadminSubButtonClass =
    'hover:bg-amber-500/10 dark:hover:bg-amber-500/20 focus-visible:ring-amber-400/60 data-[active=true]:bg-amber-500/15 dark:data-[active=true]:bg-amber-500/25'
  const superadminGradientTextClass =
    'inline-block bg-linear-to-r from-amber-300 via-orange-400 to-pink-500 bg-clip-text text-transparent font-semibold drop-shadow-[0_0_12px_rgba(251,191,36,0.35)] dark:from-amber-200 dark:via-orange-300 dark:to-pink-400'
  const superadminIconClass =
    'text-amber-300 drop-shadow-[0_0_8px_rgba(251,191,36,0.35)] dark:text-amber-200 dark:drop-shadow-[0_0_10px_rgba(251,191,36,0.45)]'

  // Extract the relative path after /venues/:slug/ or /wl/venues/:slug/
  const getRelativePath = (pathname: string): string => {
    const match = pathname.match(/^\/(?:wl\/)?venues\/[^/]+\/(.*)$/)
    return match ? match[1] : pathname
  }

  // Determine if a primary item is active based on current pathname.
  const isItemActive = (url: string) => {
    const path = location.pathname
    if (!url || url.startsWith('#')) return false
    // Absolute routes
    if (url.startsWith('/')) return path === url || path.startsWith(`${url}/`)
    // Relative routes: compare against path relative to venue base
    const relativePath = getRelativePath(path)
    const cleanUrl = url.replace(/^\/+|\/+$/g, '')
    return relativePath === cleanUrl || relativePath.startsWith(`${cleanUrl}/`)
  }

  /**
   * Sub-items are distinct top-level pages — exact match only. Using a
   * prefix match here caused shorter sub-urls (e.g. `payment-links`) to
   * stay highlighted when the user navigated to a deeper sibling like
   * `payment-links/branding`. Keep the parent (`isItemActive`) prefix-based
   * so the parent group still highlights / auto-opens for ANY descendant.
   */
  const isSubItemActive = (url: string) => {
    const path = location.pathname
    if (!url || url.startsWith('#')) return false
    if (url.startsWith('/')) return path === url
    const relativePath = getRelativePath(path)
    const cleanUrl = url.replace(/^\/+|\/+$/g, '')
    return relativePath === cleanUrl
  }

  // Check if a URL is hidden
  const isHidden = (url: string) => hiddenSidebarItems.includes(url)

  // Auto-open collapsible sections when navigating to a nested route
  useEffect(() => {
    const allItems = [...items, ...(superadminItems ?? []), ...Object.values(subSidebarSections).flat()]
    for (const item of allItems) {
      if (item.items?.some(s => isSubItemActive(s.url))) {
        setOpenSections(prev => {
          if (prev[item.url]) return prev
          return { ...prev, [item.url]: true }
        })
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname])

  // Auto-activate sub-sidebar when navigating to a route that belongs to it.
  // subSidebarSections is included so the effect re-runs when feature flags load
  // asynchronously (e.g. LOYALTY_PROGRAM), preventing the sidebar from being stuck
  // on the main panel after a hard refresh.
  useEffect(() => {
    if (isCollapsed) {
      setActiveSubSidebar(null)
      return
    }
    for (const [sectionKey, sectionItems] of Object.entries(subSidebarSections)) {
      const isInSection = sectionItems.some(item => {
        if (isItemActive(item.url)) return true
        return item.items?.some(sub => isSubItemActive(sub.url))
      })
      if (isInSection) {
        setActiveSubSidebar(sectionKey)
        return
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname, isCollapsed, subSidebarSections])

  // Auto-close mobile sheet when navigating to a new route
  useEffect(() => {
    if (isMobile) {
      setOpenMobile(false)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname])

  // Tiny Avoqado badge for core platform items in white-label venues
  const AvoqadoBadge = () => <img src={avoqadoIsotipo} alt="Avoqado" className="w-2.5 shrink-0 object-contain opacity-50" />

  // Tier-aware badge for premium-locked items (paid feature not yet subscribed).
  // PRO → ⭐ emerald Star; PREMIUM → 👑 amber Crown; fallback → Star.
  // The item still navigates normally to its url — the page shows the FeatureGate.
  const TierBadge = ({ feature, className }: { feature?: string; className?: string }) => {
    const nuevo = feature ? planDeLaFuncion?.(feature) : undefined
    // Quitada de todos los planes por el SERVIDOR: el candado, sin ofrecer un plan que no la trae.
    if (feature && (nuevo === null || (nuevo === undefined && planQueAbre(feature) === null))) {
      return (
        <span title={t('notInPlans')} className={cn('ml-auto inline-flex shrink-0 items-center', className)}>
          <Lock className="h-3.5 w-3.5 text-muted-foreground" aria-label={t('notInPlans')} />
        </span>
      )
    }
    // Planes libres: el plan que la trae por su nombre (Básico, por ejemplo); la corona sólo para Premium.
    if (nuevo) {
      if (nuevo.id === 'FREE') return null
      const etiqueta = t('includedInPlan', { plan: nuevo.nombre })
      const Icono = nuevo.id === 'PREMIUM' ? Crown : Star
      return (
        <span title={etiqueta} className={cn('ml-auto inline-flex shrink-0 items-center', className)}>
          <Icono className={cn('h-3.5 w-3.5', nuevo.id === 'PREMIUM' ? 'text-amber-400' : 'text-emerald-400')} aria-label={etiqueta} />
        </span>
      )
    }
    const tier = feature ? planDe(feature) : 'PREMIUM'
    if (tier === 'FREE') return null // ya es de Gratis: no hay plan que anunciar
    // Tooltip/screen-reader text must match the icon's tier: ⭐ Pro says "Pro plan",
    // 👑 Premium says "Premium plan" (was hardcoded to premiumPro for both).
    const label = t('includedInPlan', { plan: nombreDelPlan(tier === 'PRO' ? 'PRO' : 'PREMIUM') })
    if (tier === 'PRO') {
      return (
        <span title={label} className={cn('ml-auto inline-flex shrink-0 items-center', className)}>
          <Star className="h-3.5 w-3.5 text-emerald-400" aria-label={label} />
        </span>
      )
    }
    return (
      <span title={label} className={cn('ml-auto inline-flex shrink-0 items-center', className)}>
        <Crown className="h-3.5 w-3.5 text-amber-400" aria-label={label} />
      </span>
    )
  }

  // Whether to render the tier icon next to a nav item.
  // - Normal user lacking the feature → premiumLocked is true (the visible-teaser badge). Unchanged.
  // - SUPERADMIN → hasFeatureAccess() short-circuits to true (they bypass every gate), so premiumLocked
  //   is always false and they'd see NO tier icons. But a superadmin inspecting a venue WANTS to see
  //   which features are Pro/Premium on it, so we show the icon for ANY gated item (informational, not
  //   a paywall — the page still lets them through). Items with no gatedFeature (Free) never get one.
  const showTierBadge = (navItem: { premiumLocked?: boolean; gatedFeature?: string }) =>
    !!navItem.premiumLocked || (isSuperadmin && !!navItem.gatedFeature)

  // Eye toggle button for superadmin visibility control
  const VisibilityToggle = ({ url, className }: { url: string; className?: string }) => {
    if (!isSuperadmin || !onToggleVisibility) return null
    const hidden = isHidden(url)
    return (
      <div
        role="button"
        tabIndex={0}
        onClick={e => {
          e.preventDefault()
          e.stopPropagation()
          onToggleVisibility(url)
        }}
        onKeyDown={e => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            e.stopPropagation()
            onToggleVisibility(url)
          }
        }}
        className={cn(
          'shrink-0 rounded-sm p-0.5 transition-opacity',
          hidden
            ? 'opacity-100 text-muted-foreground'
            : 'opacity-0 group-hover/sidebar-item:opacity-100 text-muted-foreground hover:text-foreground',
          className,
        )}
        title={hidden ? 'Mostrar para usuarios' : 'Ocultar para usuarios'}
      >
        {hidden ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
      </div>
    )
  }

  // Sub-item visibility toggle (smaller)
  const SubItemVisibilityToggle = ({ url }: { url: string }) => {
    if (!isSuperadmin || !onToggleVisibility) return null
    const hidden = isHidden(url)
    return (
      <div
        role="button"
        tabIndex={0}
        onClick={e => {
          e.preventDefault()
          e.stopPropagation()
          onToggleVisibility(url)
        }}
        onKeyDown={e => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            e.stopPropagation()
            onToggleVisibility(url)
          }
        }}
        className={cn(
          'absolute right-1 top-1/2 -translate-y-1/2 z-10 rounded-sm p-0.5 transition-opacity',
          hidden
            ? 'opacity-100 text-muted-foreground'
            : 'opacity-0 group-hover/sub-item:opacity-100 text-muted-foreground hover:text-foreground',
        )}
        title={hidden ? 'Mostrar para usuarios' : 'Ocultar para usuarios'}
      >
        {hidden ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
      </div>
    )
  }

  // Group items by their `group` field, preserving order
  const GROUP_ORDER = ['main', 'operations', 'people', 'reports', 'settings']
  const GROUP_LABELS: Record<string, string> = {
    main: '', // No label for top items
    operations: t('groups.operations', { defaultValue: 'Operaciones' }),
    people: t('groups.people', { defaultValue: 'Personas' }),
    reports: t('groups.reports', { defaultValue: 'Reportes' }),
    settings: t('groups.settings', { defaultValue: 'Configuración' }),
  }

  const groupedItems = GROUP_ORDER.reduce<Record<string, typeof items>>((acc, group) => {
    const groupItems = items.filter(item => (item.group || 'main') === group)
    if (groupItems.length > 0) acc[group] = groupItems
    return acc
  }, {})

  // Catch any items with unknown groups
  const knownGroups = new Set(GROUP_ORDER)
  const ungroupedItems = items.filter(item => item.group && !knownGroups.has(item.group))
  if (ungroupedItems.length > 0) {
    groupedItems['other'] = ungroupedItems
  }

  const tourKey = (url: string) => `sidebar-${url.replace(/^#/, '').replace(/\//g, '-')}`

  const renderItem = (item: NavItem, hermanos: NavItem[]) => {
    const isSuperadminItem = isSuperadminPath(item.url) || !!item.superadminOnly
    const itemHidden = isHidden(item.url)

    // Non-superadmin: skip hidden items entirely
    if (!isSuperadmin && itemHidden) return null

    // Sub-sidebar trigger item (e.g. "Ventas")
    if (item.subSidebar && !isCollapsed) {
      const sectionItems = subSidebarSections[item.subSidebar] ?? []
      const hasActiveChild = sectionItems.some(si => {
        if (isItemActive(si.url)) return true
        return si.items?.some(sub => isSubItemActive(sub.url))
      })
      return (
        <SidebarMenuItem key={item.url} data-tour={tourKey(item.url)} className={cn('group/sidebar-item', itemHidden && isSuperadmin && 'opacity-40')}>
          <SidebarMenuButton tooltip={item.title} isActive={hasActiveChild} onClick={() => setActiveSubSidebar(item.subSidebar!)}>
            {item.isAvoqadoCore && <AvoqadoBadge />}
            {item.icon && <item.icon />}
            <span>{item.title}</span>
            {item.locked && <Lock className="ml-auto h-3 w-3 text-muted-foreground opacity-70" aria-label={t('requiresKycVerification')} />}
            {!item.locked && showTierBadge(item) && <TierBadge feature={item.gatedFeature} />}
            {!item.locked && <VisibilityToggle url={item.url} className={showTierBadge(item) ? 'ml-1' : 'ml-auto'} />}
            <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
          </SidebarMenuButton>
        </SidebarMenuItem>
      )
    }

    // Sub-sidebar trigger item in collapsed mode — use DropdownMenu with all sub-items flat
    if (item.subSidebar && isCollapsed) {
      const sectionItems = subSidebarSections[item.subSidebar] ?? []
      const hasActiveChild = sectionItems.some(si => {
        if (isItemActive(si.url)) return true
        return si.items?.some(sub => isSubItemActive(sub.url))
      })
      // Flatten all items (including nested sub-items) for the dropdown
      const flatItems: NavSubItem[] = []
      for (const si of sectionItems) {
        if (si.items && si.items.length > 0) {
          for (const sub of si.items) {
            flatItems.push(sub)
          }
        } else {
          flatItems.push({ title: si.title, url: si.url, permission: si.permission, comingSoon: si.comingSoon })
        }
      }
      return (
        <SidebarMenuItem key={item.url} data-tour={tourKey(item.url)} className={cn(itemHidden && isSuperadmin && 'opacity-40')}>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <SidebarMenuButton tooltip={item.title} isActive={hasActiveChild} className="relative">
                {item.icon && <item.icon />}
                <span
                  className={cn(
                    'absolute bottom-1 right-1 h-1.5 w-1.5 rounded-full transition-colors',
                    hasActiveChild ? 'bg-foreground' : 'bg-muted-foreground/40',
                  )}
                />
              </SidebarMenuButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent side="right" align="start" sideOffset={4}>
              {flatItems.map(subItem => {
                if (subItem.comingSoon) {
                  return (
                    <DropdownMenuItem key={subItem.url} disabled className="flex items-center gap-2 opacity-60">
                      <span>{subItem.title}</span>
                      <span className="ml-auto shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-[9px] font-medium text-muted-foreground">
                        Pronto
                      </span>
                    </DropdownMenuItem>
                  )
                }
                return (
                  <DropdownMenuItem key={subItem.url} asChild className={isSubItemActive(subItem.url) ? 'bg-accent' : ''}>
                    <NavLink
                      to={subItem.url}
                      onClick={e => {
                        if (!subItem.url.startsWith('/') && !subItem.url.startsWith('#')) {
                          e.preventDefault()
                          navigate(subItem.url)
                        }
                      }}
                    >
                      {subItem.title}
                    </NavLink>
                  </DropdownMenuItem>
                )
              })}
            </DropdownMenuContent>
          </DropdownMenu>
        </SidebarMenuItem>
      )
    }

    if (item.items) {
      // Filter sub-items for non-superadmin
      const visibleSubItems = isSuperadmin ? item.items : item.items.filter(sub => !isHidden(sub.url))

      // If all sub-items are hidden and item itself is hidden, skip
      if (!isSuperadmin && visibleSubItems.length === 0) return null

      // When collapsed, use DropdownMenu instead of Collapsible
      if (isCollapsed) {
        const hasActiveChild = visibleSubItems?.some(s => isSubItemActive(s.url))
        return (
          <SidebarMenuItem key={item.url} data-tour={tourKey(item.url)} className={cn(itemHidden && isSuperadmin && 'opacity-40')}>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <SidebarMenuButton
                  tooltip={item.title}
                  isActive={isItemActive(item.url) && !hasActiveChild}
                  className={cn('relative', isSuperadminItem ? superadminButtonClass : undefined)}
                >
                  {item.icon && <item.icon className={isSuperadminItem ? superadminIconClass : undefined} />}
                  <span
                    className={cn(
                      'absolute bottom-1 right-1 h-1.5 w-1.5 rounded-full transition-colors',
                      hasActiveChild ? 'bg-foreground' : 'bg-muted-foreground/40',
                    )}
                  />
                </SidebarMenuButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent side="right" align="start" sideOffset={4}>
                {visibleSubItems.map(subItem => {
                  const isSuperadminSubItem = isSuperadminPath(subItem.url) || !!subItem.superadminOnly
                  const subHidden = isHidden(subItem.url)
                  if (subItem.comingSoon) {
                    return (
                      <DropdownMenuItem
                        key={subItem.url}
                        disabled
                        className={cn('flex items-center gap-2 opacity-60', subHidden && isSuperadmin && 'opacity-40')}
                      >
                        <span>{subItem.title}</span>
                        <span className="ml-auto shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-[9px] font-medium text-muted-foreground">
                          Pronto
                        </span>
                      </DropdownMenuItem>
                    )
                  }
                  return (
                    <DropdownMenuItem
                      key={subItem.url}
                      asChild
                      className={cn(isSubItemActive(subItem.url) ? 'bg-accent' : '', subHidden && isSuperadmin && 'opacity-40')}
                    >
                      <NavLink
                        to={subItem.url}
                        className={isSuperadminSubItem ? superadminGradientTextClass : undefined}
                        onClick={e => {
                          if (!subItem.url.startsWith('/') && !subItem.url.startsWith('#')) {
                            e.preventDefault()
                            navigate(subItem.url)
                          }
                        }}
                      >
                        {subItem.title}
                      </NavLink>
                    </DropdownMenuItem>
                  )
                })}
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarMenuItem>
        )
      }

      // When expanded, use Collapsible
      const hasActiveChild = visibleSubItems?.some(s => isSubItemActive(s.url)) ?? false
      return (
        <Collapsible
          key={item.url}
          asChild
          open={openSections[item.url] ?? (item.isActive || hasActiveChild)}
          onOpenChange={isOpen => setOpenSections(prev => ({ ...prev, [item.url]: isOpen }))}
          className="group/collapsible"
        >
          <SidebarMenuItem className={cn('group/sidebar-item', itemHidden && isSuperadmin && 'opacity-40')}>
            <CollapsibleTrigger asChild>
              <SidebarMenuButton
                tooltip={item.title}
                isActive={isItemActive(item.url) && !hasActiveChild}
                className={isSuperadminItem ? superadminButtonClass : undefined}
              >
                {item.isAvoqadoCore && !isCollapsed && <AvoqadoBadge />}
                {item.icon && <item.icon className={isSuperadminItem ? superadminIconClass : undefined} />}
                <span className={isSuperadminItem ? superadminGradientTextClass : undefined}>{item.title}</span>
                {!item.locked && showTierBadge(item) && <TierBadge feature={item.gatedFeature} />}
                {!item.locked && <VisibilityToggle url={item.url} className={showTierBadge(item) ? 'ml-1' : 'ml-auto'} />}
                <ChevronRight className="transition-transform duration-200 group-data-[state=open]/collapsible:rotate-90" />
              </SidebarMenuButton>
            </CollapsibleTrigger>
            <CollapsibleContent>
              <SidebarMenuSub>
                {visibleSubItems.map(subItem => {
                  const isSuperadminSubItem = isSuperadminPath(subItem.url) || !!subItem.superadminOnly
                  const subHidden = isHidden(subItem.url)

                  if (subItem.comingSoon) {
                    return (
                      <SidebarMenuSubItem key={subItem.url} className={cn(subHidden && isSuperadmin && 'opacity-40')}>
                        <SidebarMenuSubButton className="opacity-50 cursor-not-allowed pointer-events-none h-auto py-1.5">
                          <span className="flex flex-col items-start gap-0.5 leading-tight">
                            <span>{subItem.title}</span>
                            <span className="rounded-full bg-muted-foreground/10 px-1.5 py-px text-[9px] font-medium text-muted-foreground">
                              {t('common:common.comingSoon', { defaultValue: 'Muy pronto' })}
                            </span>
                          </span>
                        </SidebarMenuSubButton>
                      </SidebarMenuSubItem>
                    )
                  }
                  return (
                    <SidebarMenuSubItem
                      key={subItem.url}
                      className={cn('group/sub-item relative', subHidden && isSuperadmin && 'opacity-40')}
                    >
                      <SidebarMenuSubButton
                        asChild
                        isActive={isSubItemActive(subItem.url)}
                        className={isSuperadminSubItem ? superadminSubButtonClass : undefined}
                      >
                        <NavLink
                          to={subItem.url}
                          onClick={e => {
                            // For non-absolute paths, ensure navigation works
                            if (!subItem.url.startsWith('/') && !subItem.url.startsWith('#')) {
                              e.preventDefault()
                              navigate(subItem.url)
                            }
                          }}
                        >
                          <span className={isSuperadminSubItem ? superadminGradientTextClass : undefined}>{subItem.title}</span>
                          {showTierBadge(subItem) && <TierBadge feature={subItem.gatedFeature} />}
                          <SubItemVisibilityToggle url={subItem.url} />
                        </NavLink>
                      </SidebarMenuSubButton>
                    </SidebarMenuSubItem>
                  )
                })}
              </SidebarMenuSub>
            </CollapsibleContent>
          </SidebarMenuItem>
        </Collapsible>
      )
    }

    // Coming soon items — disabled with badge
    if (item.comingSoon) {
      return (
        <SidebarMenuItem key={item.url} data-tour={tourKey(item.url)} className={cn('group/sidebar-item', itemHidden && isSuperadmin && 'opacity-40')}>
          <SidebarMenuButton tooltip={item.title} className="opacity-50 cursor-not-allowed pointer-events-none h-auto!">
            {item.icon && <item.icon />}
            <span className="flex flex-wrap items-center gap-x-2">
              {item.title}
              <span className="rounded-full bg-muted-foreground/10 px-1.5 py-px text-[9px] leading-4 font-medium text-muted-foreground">
                {t('common:common.comingSoon', { defaultValue: 'Muy pronto' })}
              </span>
            </span>
          </SidebarMenuButton>
        </SidebarMenuItem>
      )
    }

    return (
      // Render direct link for items without sub-items
      <SidebarMenuItem key={item.url} data-tour={tourKey(item.url)} className={cn('group/sidebar-item', itemHidden && isSuperadmin && 'opacity-40')}>
        <SidebarMenuButton
          asChild
          tooltip={item.title}
          isActive={enlaceActivo(item.url, hermanos.map(h => h.url), isItemActive)}
          className={isSuperadminItem ? superadminButtonClass : undefined}
        >
          <NavLink
            to={item.locked ? 'kyc-required' : item.url}
            className="flex items-center gap-2"
            onClick={e => {
              // For locked items, redirect to KYC required page
              if (item.locked) {
                e.preventDefault()
                navigate('kyc-required')
                return
              }
              // For superadmin routes, prevent default and navigate manually
              if (item.url.startsWith('/superadmin')) {
                e.preventDefault()
                navigate(item.url)
              }
            }}
          >
            {item.isAvoqadoCore && !isCollapsed && <AvoqadoBadge />}
            {item.icon && <item.icon className={isSuperadminItem ? superadminIconClass : undefined} />}
            <span className={isSuperadminItem ? superadminGradientTextClass : undefined}>{item.title}</span>
            {item.locked && <Lock className="ml-auto h-3 w-3 text-muted-foreground opacity-70" aria-label={t('requiresKycVerification')} />}
            {!item.locked && showTierBadge(item) && <TierBadge feature={item.gatedFeature} />}
            {!item.locked && <VisibilityToggle url={item.url} className={showTierBadge(item) ? 'ml-1' : 'ml-auto'} />}
          </NavLink>
        </SidebarMenuButton>
      </SidebarMenuItem>
    )
  }

  // ===================================================================
  // Sliding panel render
  // Two panels side-by-side: main sidebar and sub-sidebar.
  // CSS translateX slides between them with a smooth transition.
  // ===================================================================
  const isSubSidebarActive = !!activeSubSidebar && !isCollapsed
  const displayedKey = activeSubSidebar ?? lastSubSidebarRef.current
  const displayedSectionItems = displayedKey ? (subSidebarSections[displayedKey] ?? []) : []
  const displayedParentItem = displayedKey ? items.find(i => i.subSidebar === displayedKey) : null

  return (
    // `shrink-0` is required: this wrapper uses `overflow-hidden` to clip the horizontal
    // sliding sub-sidebar panels, but per the flexbox spec an overflow!=visible flex item
    // resolves `min-height:auto` to 0, letting it shrink to fit and clip its nav items with
    // no scrollbar. Forcing no-shrink keeps full content height so SidebarContent scrolls.
    <div className={cn('shrink-0', !isCollapsed && 'overflow-hidden')}>
      <div
        className={cn(!isCollapsed && 'flex transition-transform duration-200 ease-in-out', isSubSidebarActive && '-translate-x-full')}
        onTransitionEnd={e => {
          if (e.target === e.currentTarget && !activeSubSidebar) {
            lastSubSidebarRef.current = null
          }
        }}
      >
        {/* Panel 1: Main sidebar */}
        <div className={cn(!isCollapsed && 'min-w-full')}>
          {Object.entries(groupedItems).map(([group, groupItems]) => (
            <SidebarGroup key={group}>
              {GROUP_LABELS[group] && <SidebarGroupLabel>{GROUP_LABELS[group]}</SidebarGroupLabel>}
              <SidebarMenu>{groupItems.map(item => renderItem(item, groupItems))}</SidebarMenu>
            </SidebarGroup>
          ))}

          {superadminItems && superadminItems.length > 0 && (
            <SidebarGroup>
              <SidebarGroupLabel>{t('superadmin')}</SidebarGroupLabel>
              <SidebarMenu>
                {superadminItems.map(item => {
                  if (item.items) {
                    // When collapsed, use DropdownMenu
                    if (isCollapsed) {
                      const hasActiveChild = item.items?.some(s => isSubItemActive(s.url))
                      return (
                        <SidebarMenuItem key={item.url}>
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <SidebarMenuButton
                                tooltip={item.title}
                                isActive={isItemActive(item.url) && !hasActiveChild}
                                className={cn('relative', superadminButtonClass)}
                              >
                                {item.icon && <item.icon className={superadminIconClass} />}
                                <span
                                  className={cn(
                                    'absolute bottom-1 right-1 h-1.5 w-1.5 rounded-full transition-colors',
                                    hasActiveChild ? 'bg-amber-400' : 'bg-amber-400/40',
                                  )}
                                />
                              </SidebarMenuButton>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent side="right" align="start" sideOffset={4}>
                              {item.items.map(subItem => (
                                <DropdownMenuItem key={subItem.url} asChild className={isSubItemActive(subItem.url) ? 'bg-accent' : ''}>
                                  <NavLink to={subItem.url} className={superadminGradientTextClass}>
                                    {subItem.title}
                                  </NavLink>
                                </DropdownMenuItem>
                              ))}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </SidebarMenuItem>
                      )
                    }

                    // When expanded, use Collapsible
                    const hasActiveChild = item.items?.some(s => isSubItemActive(s.url)) ?? false
                    return (
                      <Collapsible
                        key={item.url}
                        asChild
                        open={openSections[item.url] ?? (item.isActive || hasActiveChild)}
                        onOpenChange={isOpen => setOpenSections(prev => ({ ...prev, [item.url]: isOpen }))}
                        className="group/collapsible"
                      >
                        <SidebarMenuItem>
                          <CollapsibleTrigger asChild>
                            <SidebarMenuButton
                              tooltip={item.title}
                              isActive={isItemActive(item.url) && !hasActiveChild}
                              className={superadminButtonClass}
                            >
                              {item.icon && <item.icon className={superadminIconClass} />}
                              <span className={superadminGradientTextClass}>{item.title}</span>
                              <ChevronRight className="ml-auto transition-transform duration-200 group-data-[state=open]/collapsible:rotate-90" />
                            </SidebarMenuButton>
                          </CollapsibleTrigger>
                          <CollapsibleContent>
                            <SidebarMenuSub>
                              {item.items.map(subItem => (
                                <SidebarMenuSubItem key={subItem.url}>
                                  <SidebarMenuSubButton
                                    asChild
                                    isActive={isSubItemActive(subItem.url)}
                                    className={superadminSubButtonClass}
                                  >
                                    <NavLink to={subItem.url}>
                                      <span className={superadminGradientTextClass}>{subItem.title}</span>
                                    </NavLink>
                                  </SidebarMenuSubButton>
                                </SidebarMenuSubItem>
                              ))}
                            </SidebarMenuSub>
                          </CollapsibleContent>
                        </SidebarMenuItem>
                      </Collapsible>
                    )
                  }

                  return (
                    <SidebarMenuItem key={item.url}>
                      <SidebarMenuButton asChild tooltip={item.title} isActive={isItemActive(item.url)} className={superadminButtonClass}>
                        <NavLink
                          to={item.url}
                          className="flex items-center"
                          onClick={e => {
                            if (item.url.startsWith('/superadmin')) {
                              e.preventDefault()
                              navigate(item.url)
                            }
                          }}
                        >
                          {item.icon && <item.icon className={superadminIconClass} />}
                          <span className={superadminGradientTextClass}>{item.title}</span>
                        </NavLink>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  )
                })}
              </SidebarMenu>
            </SidebarGroup>
          )}
        </div>

        {/* Panel 2: Sub-sidebar (only rendered in expanded mode) */}
        {!isCollapsed && (
          <div className="min-w-full">
            {displayedKey && displayedSectionItems.length > 0 && (
              <SidebarGroup>
                <SidebarMenu>
                  {/* Back button */}
                  <SidebarMenuItem>
                    <SidebarMenuButton
                      onClick={() => setActiveSubSidebar(null)}
                      className="gap-2 text-muted-foreground hover:text-foreground"
                    >
                      <ArrowLeft className="h-4 w-4" />
                      <span className="font-medium text-foreground">{displayedParentItem?.title ?? ''}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>

                  {/* Separator */}
                  <div className="mx-3 my-1 border-t border-sidebar-border" />

                  {/* Sub-sidebar items */}
                  {displayedSectionItems.map(item => renderItem(item, displayedSectionItems))}
                </SidebarMenu>
              </SidebarGroup>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
