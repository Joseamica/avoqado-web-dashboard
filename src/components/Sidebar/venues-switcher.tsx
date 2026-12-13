import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Dialog } from '../ui/dialog'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from '@/components/ui/command'
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebar } from '@/components/ui/sidebar'
import { useAuth } from '@/context/AuthContext'
import { notifyVenueChange } from '@/services/chatService'

import { Venue, StaffRole, SessionVenue } from '@/types'
import { getMasterCatalogOrganizationLinks } from '@/features/master-catalog/types'
import { VenueStatus } from '@/types/superadmin'
import { Building2, ChevronRight, ChevronsUpDown, Plus, AlertTriangle, Ban, XCircle, Check, LibraryBig } from 'lucide-react'
import { useState, useMemo, useEffect } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { AddVenueDialog } from './add-venue-dialog'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useCurrentOrganization } from '@/hooks/use-current-organization'
import { canEnterOrganization, enseñaLaOrgEnElSelector, esDuenaDeAlgunaOrg, orgsDeDuenaSinSucursales } from '@/lib/permissions/organizationOwner'
import { VenueTierBadge, VenueTierBadgeById } from '@/components/venue-tier-badge'
import { useVenuePlanTier } from '@/hooks/use-tier-feature-access'
import { useTranslation } from 'react-i18next'
import { cn } from '@/lib/utils'

// Type for grouped venues by organization
interface VenueGroup {
  orgId: string
  orgName: string
  venues: Array<Venue | SessionVenue>
}

interface VenuesSwitcherProps {
  venues: Array<Venue | SessionVenue>
  defaultVenue: Venue | SessionVenue
}

export function VenuesSwitcher({ venues, defaultVenue }: VenuesSwitcherProps) {
  const { isMobile, state: sidebarState } = useSidebar()
  const isCollapsed = sidebarState === 'collapsed' && !isMobile
  const navigate = useNavigate()
  const location = useLocation()
  const { checkVenueAccess, user, switchVenue, isLoading, isAuthenticated, allVenues } = useAuth()
  const { venue: activeVenue } = useCurrentVenue()
  // Sin la lista de tiendas de la org: el selector dibuja las del perfil y no debe disparar esa consulta (Codex r7 #8).
  const { organization, orgId, isOwner } = useCurrentOrganization({ includeVenues: false })
  const { t } = useTranslation()

  const [isDialogOpen, setDialogOpen] = useState(false)
  const [popoverOpen, setPopoverOpen] = useState(false)
  const [searchValue, setSearchValue] = useState('')
  const canAddVenue = (user?.role as StaffRole) === StaffRole.SUPERADMIN
  const masterCatalogOrganizations = useMemo(() => getMasterCatalogOrganizationLinks(user), [user])

  // Check if user can see organization link (OWNER or SUPERADMIN)
  const isSuperadmin = user?.role === StaffRole.SUPERADMIN

  // Helper to get suspension status info for a venue
  const getSuspensionInfo = (venue: Venue | SessionVenue) => {
    const status = (venue as Venue).status as VenueStatus
    switch (status) {
      case VenueStatus.SUSPENDED:
        return { isSuspended: true, label: t('venuesSwitcher.suspended'), icon: AlertTriangle, textColor: 'text-amber-600' }
      case VenueStatus.ADMIN_SUSPENDED:
        return { isSuspended: true, label: t('venuesSwitcher.adminSuspended'), icon: Ban, textColor: 'text-red-600' }
      case VenueStatus.CLOSED:
        return { isSuspended: true, label: t('venuesSwitcher.closed'), icon: XCircle, textColor: 'text-muted-foreground' }
      default:
        return { isSuspended: false, label: '', icon: null, textColor: '' }
    }
  }

  // Group venues by organization for SUPERADMIN/OWNER users
  const venueGroups = useMemo((): VenueGroup[] => {
    // También la dueña por membresía cuyas fichas dicen ADMIN (hz:f65dda20:D4): si no, no hay grupo ni «Ir a org».
    if (!isSuperadmin && !isOwner && !esDuenaDeAlgunaOrg(user)) {
      return [{
        orgId: orgId || 'default',
        orgName: organization?.name || '',
        venues: venues,
      }]
    }

    const groups = new Map<string, VenueGroup>()

    venues.forEach(venue => {
      const venueOrgId = venue.organizationId || 'unknown'
      const venueOrgName = venue.organization?.name || 'Unknown Organization'

      if (!groups.has(venueOrgId)) {
        groups.set(venueOrgId, {
          orgId: venueOrgId,
          orgName: venueOrgName,
          venues: [],
        })
      }
      groups.get(venueOrgId)!.venues.push(venue)
    })

    const sortedGroups = Array.from(groups.values())
      .sort((a, b) => a.orgName.localeCompare(b.orgName))
      .map(group => ({
        ...group,
        venues: group.venues.sort((a, b) => a.name.localeCompare(b.name)),
      }))

    // Y las de dueña sin ninguna sucursal en su perfil: sólo su encabezado con «Ir a org» (Codex r7 #2, hz:f65dda20:D4).
    const sinSucursales = orgsDeDuenaSinSucursales(user, allVenues)
      .filter(o => !groups.has(o.orgId))
      .map(o => ({ orgId: o.orgId, orgName: o.orgName, venues: [] as Array<Venue | SessionVenue> }))
    return [...sortedGroups, ...sinSucursales]
  }, [venues, isSuperadmin, isOwner, orgId, organization?.name, user, allVenues])

  // Usar el venue actual del contexto, url, localStorage, o fallback al default
  const currentVenueSlug = (() => {
    const path = location.pathname
    const venueMatch = path.match(/^\/venues\/([^/]+)/)
    if (venueMatch) return venueMatch[1]

    const wlVenueMatch = path.match(/^\/wl\/venues\/([^/]+)/)
    if (wlVenueMatch) return wlVenueMatch[1]

    return ''
  })()

  const venueFromSlug = currentVenueSlug ? venues.find(v => v.slug === currentVenueSlug) : null
  const savedVenueSlug = typeof window !== 'undefined' ? localStorage.getItem('avoqado_current_venue_slug') : null
  const venueFromStorage = savedVenueSlug ? venues.find(v => v.slug === savedVenueSlug) : null

  const currentVenue = (venueFromSlug || activeVenue || venueFromStorage || defaultVenue) as Venue | SessionVenue

  // Subscription tier of the active venue — shown as a badge on the collapsed trigger card.
  const { tier: currentVenueTier, basic: currentVenueBasic } = useVenuePlanTier(currentVenue?.id)

  useEffect(() => {
    if (!isAuthenticated) return
    if (currentVenue?.slug) {
      localStorage.setItem('avoqado_current_venue_slug', currentVenue.slug)
    }
  }, [currentVenue?.slug, isAuthenticated])

  const handleOpenChange = (open: boolean) => {
    setPopoverOpen(open)
    if (!open) setSearchValue('')
  }

  const handleVenueChange = async (venue: Venue | SessionVenue) => {
    if (venue.slug === currentVenue.slug) {
      setPopoverOpen(false)
      return
    }

    if (user?.role !== StaffRole.OWNER && user?.role !== StaffRole.SUPERADMIN) {
      if (!checkVenueAccess(venue.slug)) {
        console.warn(`Attempted to access unauthorized venue: ${venue.slug}`)
        return
      }
    }

    try {
      await switchVenue(venue.slug)
      notifyVenueChange(venue.slug)
      setPopoverOpen(false)
    } catch (error) {
      console.error('Error switching venue:', error)
    }
  }

  const handleAddVenueClick = () => {
    if (!canAddVenue) return
    setDialogOpen(true)
    setPopoverOpen(false)
  }

  const handleDialogClose = () => {
    setDialogOpen(false)
  }

  // Auto-scroll to active venue when popover opens (centers it in the list)
  useEffect(() => {
    if (popoverOpen && !searchValue) {
      const timer = setTimeout(() => {
        const activeEl = document.querySelector('[data-active-venue="true"]')
        if (activeEl) {
          activeEl.scrollIntoView({ block: 'center', behavior: 'instant' })
        }
      }, 80)
      return () => clearTimeout(timer)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [popoverOpen])

  return (
    <>
      <SidebarMenu>
        <SidebarMenuItem>
          <Popover open={popoverOpen} onOpenChange={handleOpenChange} modal={true}>
            <PopoverTrigger asChild>
              <SidebarMenuButton
                size="lg"
                className="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground cursor-pointer rounded-none h-auto! px-4! py-6!"
                disabled={isLoading}
              >
                <Avatar className={`flex justify-center items-center rounded-lg aspect-square ${isCollapsed ? 'size-7' : 'size-8'}`}>
                  <AvatarImage src={currentVenue?.logo} alt={`${currentVenue?.name} Logo`} />
                  <AvatarFallback className="text-xs">{currentVenue?.name?.charAt(0).toLocaleUpperCase() || 'V'}</AvatarFallback>
                </Avatar>
                {!isCollapsed && (
                  <>
                    <div className="grid flex-1 text-sm leading-tight text-left">
                      <span className="font-semibold truncate">{currentVenue?.name || t('venuesSwitcher.selectVenue')}</span>
                      <span className="text-xs truncate text-muted-foreground">{currentVenue?.city || ''}</span>
                    </div>
                    <VenueTierBadge tier={currentVenueTier} basic={currentVenueBasic} className="ml-auto shrink-0" />
                    <ChevronsUpDown className="size-4 shrink-0 text-muted-foreground" />
                  </>
                )}
              </SidebarMenuButton>
            </PopoverTrigger>
            <PopoverContent
              className={`p-0 ${isMobile ? 'w-[calc(100vw-2rem)]' : 'w-[340px] lg:w-[380px]'}`}
              align="start"
              side={isMobile ? 'bottom' : 'right'}
              sideOffset={8}
            >
              <Command
                shouldFilter={true}
                filter={(value, search, keywords) => {
                  const query = search.trim().toLowerCase()
                  if (!query) return 1
                  const haystack = [value, ...(keywords ?? [])].join(' ').toLowerCase()
                  return haystack.includes(query) ? 1 : 0
                }}
              >
                <CommandInput
                  placeholder={t('venuesSwitcher.searchPlaceholder')}
                  value={searchValue}
                  onValueChange={setSearchValue}
                />
                <CommandList className="max-h-[min(70vh,600px)] lg:max-h-[min(80vh,800px)]">
                  <CommandEmpty className="py-8 text-center text-sm text-muted-foreground">
                    {t('venuesSwitcher.noResults')}
                  </CommandEmpty>

                  {masterCatalogOrganizations.length > 0 && (
                    <>
                      <CommandGroup heading={t('venuesSwitcher.organizationCatalogs')}>
                        {masterCatalogOrganizations.map(membership => (
                          <CommandItem
                            key={membership.organizationId}
                            value={`master-catalog-${membership.organizationId}`}
                            keywords={[membership.organizationName, t('venuesSwitcher.masterCatalog')]}
                            onSelect={() => {
                              setPopoverOpen(false)
                              navigate(`/organizations/${membership.organizationId}/master-catalog`)
                            }}
                            className="gap-2.5 py-2.5 cursor-pointer"
                          >
                            <LibraryBig className="size-4 shrink-0 text-primary" />
                            <div className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-medium">{t('venuesSwitcher.masterCatalog')}</span>
                              <span className="block truncate text-xs text-muted-foreground">{membership.organizationName}</span>
                            </div>
                          </CommandItem>
                        ))}
                      </CommandGroup>
                      <CommandSeparator className="my-1" />
                    </>
                  )}

                  {venueGroups.map((group, groupIndex) => {
                    const showOrgHeader = isSuperadmin || enseñaLaOrgEnElSelector(user, allVenues, group.orgId, group.venues.length)
                    // «Ir a org» sólo si la puerta la va a dejar entrar (Codex r2, hz:f65dda20:D4).
                    const isClickableOrg =
                      group.orgId !== 'unknown' && group.orgId !== 'default' && canEnterOrganization(user, allVenues, group.orgId)

                    return (
                      <div key={group.orgId}>
                        {groupIndex > 0 && <CommandSeparator className="my-1" />}
                        <CommandGroup
                          heading={showOrgHeader ? (
                            isClickableOrg ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setPopoverOpen(false)
                                  navigate(`/organizations/${group.orgId}`)
                                }}
                                className="flex items-center gap-2 w-full cursor-pointer group/org hover:text-foreground transition-colors duration-150"
                              >
                                <Building2 className="size-3.5 shrink-0" />
                                <span className="truncate">{group.orgName || t('organization:myOrganization')}</span>
                                <span className="ml-auto shrink-0 flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[11px] font-medium text-primary opacity-60 group-hover/org:opacity-100 transition-opacity duration-150">
                                  {t('venuesSwitcher.goToOrg', { defaultValue: 'Ir a org' })}
                                  <ChevronRight className="size-3 group-hover/org:translate-x-0.5 transition-transform duration-150" />
                                </span>
                              </button>
                            ) : (
                              <div className="flex items-center gap-2 w-full">
                                <Building2 className="size-3.5 shrink-0" />
                                <span className="truncate">{group.orgName || t('organization:myOrganization')}</span>
                              </div>
                            )
                          ) : undefined}
                        >
                          {group.venues.map((venue) => {
                            const isActive = venue.slug === currentVenue?.slug
                            const hasAccess = user?.role === StaffRole.OWNER || user?.role === StaffRole.SUPERADMIN || checkVenueAccess(venue.slug)
                            const suspensionInfo = getSuspensionInfo(venue)
                            const SuspensionIcon = suspensionInfo.icon

                            return (
                              <CommandItem
                                key={venue.id}
                                value={`${venue.name}-${venue.slug}`}
                                keywords={[venue.city || '', venue.slug, group.orgName || '']}
                                onSelect={() => handleVenueChange(venue)}
                                disabled={!hasAccess || isLoading}
                                data-active-venue={isActive || undefined}
                                className={cn(
                                  'gap-2.5 py-2.5 cursor-pointer transition-colors',
                                  isActive && 'bg-primary/8 dark:bg-primary/12',
                                )}
                              >
                                <Avatar className="size-7 rounded-lg shrink-0">
                                  <AvatarImage src={venue?.logo} alt={`${venue?.name} Logo`} />
                                  <AvatarFallback className="text-[10px] rounded-lg">
                                    {venue?.name?.charAt(0).toLocaleUpperCase() || 'V'}
                                  </AvatarFallback>
                                </Avatar>
                                <div className="flex-1 min-w-0">
                                  <span className={cn('truncate block text-sm', isActive && 'font-medium')}>{venue.name}</span>
                                  {venue.city && !suspensionInfo.isSuspended && (
                                    <span className="text-xs text-muted-foreground truncate block">{venue.city}</span>
                                  )}
                                  {suspensionInfo.isSuspended && (
                                    <div className={`flex items-center gap-1 ${suspensionInfo.textColor}`}>
                                      {SuspensionIcon && <SuspensionIcon className="size-3" />}
                                      <span className="text-xs">{suspensionInfo.label}</span>
                                    </div>
                                  )}
                                </div>
                                <VenueTierBadgeById venueId={venue.id} enabled={popoverOpen} className="shrink-0" />
                                {isActive && <Check className="size-4 text-primary shrink-0" />}
                              </CommandItem>
                            )
                          })}
                        </CommandGroup>
                      </div>
                    )
                  })}

                  {canAddVenue && (
                    <>
                      <CommandSeparator />
                      <CommandGroup>
                        <CommandItem
                          onSelect={handleAddVenueClick}
                          className="gap-2.5 py-2 cursor-pointer"
                          value="__add_venue__"
                        >
                          <div className="flex justify-center items-center rounded-lg border size-7 border-dashed border-muted-foreground/40 shrink-0">
                            <Plus className="size-4 text-muted-foreground" />
                          </div>
                          <span className="text-muted-foreground font-medium text-sm">{t('venuesSwitcher.addVenue')}</span>
                        </CommandItem>
                      </CommandGroup>
                    </>
                  )}
                </CommandList>
              </Command>
            </PopoverContent>
          </Popover>
        </SidebarMenuItem>
      </SidebarMenu>

      {/* Dialog Component */}
      <Dialog open={isDialogOpen} onOpenChange={setDialogOpen}>
        <AddVenueDialog onClose={handleDialogClose} navigate={navigate} />
      </Dialog>
    </>
  )
}
