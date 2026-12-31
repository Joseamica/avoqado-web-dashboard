/**
 * Notification Preferences — Collapsible categories + channel pills per type.
 * Master channel toggles at top with confirmation dialog.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  BarChart3,
  Bell,
  CalendarDays,
  Check,
  ChevronDown,
  CreditCard,
  Loader2,
  Mail,
  Search,
  Settings,
  Shield,
  ShoppingBag,
  Star,
  Users,
  X,
} from 'lucide-react'
import { useCallback, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { useAccess } from '@/hooks/use-access'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useToast } from '@/hooks/use-toast'
import { getAllNotificationTypes, notificationCategories } from '@/lib/notifications/categories'
import { cn } from '@/lib/utils'
import * as notificationService from '@/services/notification.service'
import { NotificationChannel, NotificationPreference, NotificationPriority, NotificationType } from '@/services/notification.service'
import { canShowNotifications, requestNotificationPermission } from '@/utils/notification.utils'
import { motivoParaAviso } from '@/utils/apiError'

const iconMap: Record<string, React.ComponentType<{ className?: string }>> = {
  BarChart3,
  Bell,
  CalendarDays,
  CreditCard,
  Settings,
  Shield,
  ShoppingBag,
  Star,
  Users,
}

const channelConfig = [
  { channel: NotificationChannel.IN_APP, icon: Bell, label: 'IN_APP' },
  { channel: NotificationChannel.EMAIL, icon: Mail, label: 'EMAIL' },
]

const allNotificationTypes = getAllNotificationTypes()
const notificationTypeMetadataMap = new Map(allNotificationTypes.map(td => [td.type, td]))

/** ¿Este canal se puede prender o apagar para el tipo? (`availableChannels` ausente = todos.) */
const isChannelAvailable = (td: { availableChannels?: NotificationChannel[] }, channel: NotificationChannel): boolean =>
  !td.availableChannels || td.availableChannels.includes(channel)

export default function NotificationPreferences5() {
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const { t } = useTranslation('notifications')
  const { venueId } = useCurrentVenue()
  const { role } = useAccess()

  const [expandedCategories, setExpandedCategories] = useState<Set<string>>(new Set())
  const [searchTerm, setSearchTerm] = useState('')
  const [browserPermission, setBrowserPermission] = useState<NotificationPermission>(
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'default',
  )
  const [confirmDialog, setConfirmDialog] = useState<{
    open: boolean
    channel: NotificationChannel
    channelLabel: string
    action: 'enable' | 'disable'
  }>({ open: false, channel: NotificationChannel.IN_APP, channelLabel: '', action: 'disable' })
  const [pendingKeys, setPendingKeys] = useState<Set<string>>(new Set())
  const [masterPending, setMasterPending] = useState(false)
  const inFlightCount = useRef(0)

  const { data: preferences = [], isLoading } = useQuery({
    queryKey: ['notification-preferences', venueId],
    queryFn: () => notificationService.getPreferences(venueId),
  })

  // «De Avoqado»: preferencia de la persona (no del negocio), por eso su propia llave sin venueId.
  const announcementKey = ['announcement-email-preference']
  const { data: announcementPref, isLoading: announcementLoading } = useQuery({
    queryKey: announcementKey,
    queryFn: notificationService.getAnnouncementEmailPreference,
  })
  // Guarda síncrona: `isPending` llega tarde y un doble clic mandaba dos PUT.
  const anuncioEnVuelo = useRef(false)
  const announcementMutation = useMutation({
    mutationFn: (enabled: boolean) => notificationService.setAnnouncementEmailPreference(enabled),
    onMutate: async (enabled: boolean) => {
      await queryClient.cancelQueries({ queryKey: announcementKey })
      const previous = queryClient.getQueryData<{ enabled: boolean }>(announcementKey)
      queryClient.setQueryData(announcementKey, { enabled })
      return { previous }
    },
    onError: (error: any, _enabled, ctx) => {
      queryClient.setQueryData(announcementKey, ctx?.previous)
      toast({ title: t('error'), description: motivoParaAviso(error, t('failedToUpdate')), variant: 'destructive' })
    },
    // Tras guardar (bien o mal) se vuelve a leer lo que de verdad quedó en el servidor.
    onSettled: () => {
      anuncioEnVuelo.current = false
      return queryClient.invalidateQueries({ queryKey: announcementKey })
    },
  })

  function addPending(key: string): void {
    setPendingKeys(prev => new Set(prev).add(key))
  }

  function removePending(key: string): void {
    setPendingKeys(prev => {
      const next = new Set(prev)
      next.delete(key)
      return next
    })
  }

  // Lo que se le ofrece a este puesto: de aquí salen la lista, la búsqueda y los interruptores generales.
  // Esconder es comodidad, no permiso: sin puesto conocido se ofrece, para que «apagar Correo» no se lo salte.
  const categories = useMemo(
    () =>
      notificationCategories.map(category => ({
        ...category,
        types: category.types.filter(td => !td.roles || role === null || td.roles.includes(role)),
      })),
    [role],
  )
  const offeredTypes = useMemo(() => categories.flatMap(category => category.types), [categories])

  const preferenceMap = useMemo(() => {
    const map = new Map<NotificationType, NotificationPreference>()
    for (const p of preferences) map.set(p.type, p)
    return map
  }, [preferences])

  const getPreference = useCallback(
    (type: NotificationType): NotificationPreference => {
      const existing = preferenceMap.get(type)
      if (existing) return existing
      const metadata = notificationTypeMetadataMap.get(type)
      return {
        type,
        enabled: metadata?.defaultEnabled ?? true,
        channels: metadata?.defaultChannels ?? [NotificationChannel.IN_APP],
        priority: metadata?.defaultPriority ?? NotificationPriority.NORMAL,
      } as NotificationPreference
    },
    [preferenceMap],
  )

  const channelUsageCount = useMemo(() => {
    const counts: Record<string, number> = {}
    for (const ch of channelConfig) counts[ch.channel] = 0
    for (const td of offeredTypes) {
      const pref = getPreference(td.type)
      if (!pref.enabled) continue
      for (const ch of channelConfig) {
        // Un canal que no se puede apagar para este tipo no cuenta: si no, el interruptor general nunca llegaría a cero.
        if (isChannelAvailable(td, ch.channel) && pref.channels?.includes(ch.channel)) counts[ch.channel]++
      }
    }
    return counts
  }, [getPreference, offeredTypes])

  const applyOptimisticUpdate = useCallback(
    (type: NotificationType, updates: Partial<NotificationPreference>) => {
      queryClient.setQueryData<NotificationPreference[]>(['notification-preferences', venueId], old => {
        if (!old) return old
        const idx = old.findIndex(p => p.type === type)
        if (idx >= 0) {
          const updated = [...old]
          updated[idx] = { ...updated[idx], ...updates }
          return updated
        }
        return [...old, { ...getPreference(type), ...updates } as NotificationPreference]
      })
    },
    [queryClient, venueId, getPreference],
  )

  const updatePreference = useCallback(
    async (pendingKey: string, payload: Parameters<typeof notificationService.updatePreferences>[0]) => {
      addPending(pendingKey)
      inFlightCount.current++
      try {
        await notificationService.updatePreferences(payload, venueId)
      } catch (error: any) {
        toast({ title: t('error'), description: motivoParaAviso(error, t('failedToUpdate')), variant: 'destructive' })
      } finally {
        inFlightCount.current--
        removePending(pendingKey)
        if (inFlightCount.current === 0) {
          queryClient.invalidateQueries({ queryKey: ['notification-preferences', venueId] })
        }
      }
    },
    [queryClient, venueId, toast, t],
  )

  async function handleToggle(type: NotificationType, enabled: boolean): Promise<void> {
    applyOptimisticUpdate(type, { enabled })
    await updatePreference(`toggle-${type}`, { type, enabled })
  }

  async function handleToggleChannel(type: NotificationType, channel: NotificationChannel): Promise<void> {
    const currentChannels = getPreference(type).channels || []
    const newChannels = currentChannels.includes(channel) ? currentChannels.filter(c => c !== channel) : [...currentChannels, channel]
    applyOptimisticUpdate(type, { channels: newChannels })
    await updatePreference(`channel-${type}-${channel}`, { type, channels: newChannels })
  }

  function handleMasterChannelToggle(channel: NotificationChannel, label: string): void {
    const isActive = (channelUsageCount[channel] || 0) > 0
    setConfirmDialog({ open: true, channel, channelLabel: label, action: isActive ? 'disable' : 'enable' })
  }

  async function executeMasterChannelToggle(): Promise<void> {
    const { channel, action } = confirmDialog
    setConfirmDialog(prev => ({ ...prev, open: false }))

    const changes: { type: NotificationType; channels: NotificationChannel[] }[] = []
    for (const td of offeredTypes) {
      if (!isChannelAvailable(td, channel)) continue
      const pref = getPreference(td.type)
      if (!pref.enabled) continue
      const curr = pref.channels || []
      let next: NotificationChannel[]
      if (action === 'disable') {
        next = curr.filter(c => c !== channel)
      } else {
        next = curr.includes(channel) ? curr : [...curr, channel]
      }
      if (next.length !== curr.length) changes.push({ type: td.type, channels: next })
    }

    if (changes.length === 0) return

    // Optimistically flip every affected type, then persist the WHOLE batch in a
    // single atomic request. Doing this as one transaction (instead of N
    // best-effort PUTs) is what stops the master toggle from bouncing back "on"
    // with a lower count when one write fails — the derived toggle now flips in
    // one step, all-or-nothing.
    setMasterPending(true)
    for (const c of changes) applyOptimisticUpdate(c.type, { channels: c.channels })
    try {
      await notificationService.updateManyPreferences(changes, venueId)
      toast({ title: t('saved'), description: t('preferencesSaved') })
    } catch (error: any) {
      toast({ title: t('error'), description: motivoParaAviso(error, t('failedToUpdate')), variant: 'destructive' })
    } finally {
      setMasterPending(false)
      // Refetch the server truth: confirms the change on success, or reverts the
      // optimistic update on failure so the UI never shows a half-applied state.
      queryClient.invalidateQueries({ queryKey: ['notification-preferences', venueId] })
    }
  }

  const normalizedSearch = searchTerm.trim().toLowerCase()
  const isSearching = normalizedSearch.length > 0

  const filteredCategories = useMemo(() => {
    if (!isSearching) {
      return categories.map(category => ({ category, visibleTypes: category.types }))
    }

    const result: { category: (typeof categories)[number]; visibleTypes: (typeof categories)[number]['types'] }[] = []
    for (const category of categories) {
      const categoryName = t(`categories.${category.id}`, { defaultValue: '' }).toLowerCase()
      const categoryDesc = t(`categoryDescriptions.${category.id}`, { defaultValue: '' }).toLowerCase()
      const categoryMatches = categoryName.includes(normalizedSearch) || categoryDesc.includes(normalizedSearch)

      const matchedTypes = category.types.filter(td => {
        const name = t(`types.${td.type}`, { defaultValue: '' }).toLowerCase()
        const desc = t(`typeDescriptions.${td.type}`, { defaultValue: '' }).toLowerCase()
        return name.includes(normalizedSearch) || desc.includes(normalizedSearch)
      })

      if (categoryMatches) {
        result.push({ category, visibleTypes: category.types })
      } else if (matchedTypes.length > 0) {
        result.push({ category, visibleTypes: matchedTypes })
      }
    }
    return result
  }, [isSearching, normalizedSearch, t, categories])

  function toggleCategory(id: string): void {
    setExpandedCategories(prev => {
      const next = new Set(prev)
      if (next.has(id)) {
        next.delete(id)
      } else {
        next.add(id)
      }
      return next
    })
  }

  if (isLoading) {
    return (
      <div className="p-6 max-w-2xl mx-auto space-y-3 animate-pulse">
        <div className="h-24 bg-muted rounded-xl" />
        {[1, 2, 3, 4].map(i => (
          <div key={i} className="h-16 bg-muted rounded-xl" />
        ))}
      </div>
    )
  }

  const isDisabling = confirmDialog.action === 'disable'
  const channelInterpolation = { channel: confirmDialog.channelLabel }

  return (
    <div className="p-4 sm:p-6 max-w-2xl mx-auto">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-foreground">{t('preferences')}</h1>
        <p className="text-sm text-muted-foreground mt-1">{t('preferencesSubtitle')}</p>
      </div>

      {/* De Avoqado: anuncios por correo (preferencia de la persona; el interruptor por canal no la toca) */}
      <div className="mb-4">
        <h2 className="text-sm font-semibold text-foreground mb-1">{t('fromAvoqado.title')}</h2>
        <div className="flex items-center justify-between gap-3 rounded-xl border border-input bg-card p-3.5">
          <div>
            <span className="text-sm font-medium text-foreground block">{t('fromAvoqado.emailAnnouncements')}</span>
            <p className="text-xs text-muted-foreground mt-0.5">{t('fromAvoqado.emailAnnouncementsHelp')}</p>
          </div>
          <Switch
            aria-label={t('fromAvoqado.emailAnnouncements')}
            checked={announcementPref?.enabled ?? false}
            disabled={announcementLoading || !announcementPref || announcementMutation.isPending}
            onCheckedChange={enabled => {
              if (anuncioEnVuelo.current) return
              anuncioEnVuelo.current = true
              announcementMutation.mutate(enabled)
            }}
          />
        </div>
      </div>

      {/* Master channel toggles */}
      <div className="mb-4">
        <h2 className="text-sm font-semibold text-foreground mb-1">{t('channels')}</h2>
        <p className="text-xs text-muted-foreground mb-3">{t('channelsDescription')}</p>
        <div className="grid grid-cols-2 gap-2">
          {channelConfig.map(ch => {
            const count = channelUsageCount[ch.channel] || 0
            const isActive = count > 0
            return (
              <div
                key={ch.channel}
                className={cn(
                  'relative rounded-xl border bg-card p-3.5 transition-colors',
                  isActive ? 'border-input' : 'border-input/60 opacity-60',
                )}
              >
                <div className="flex items-start justify-between gap-2 mb-2">
                  <div
                    className={cn(
                      'flex items-center justify-center h-8 w-8 rounded-lg shrink-0',
                      isActive ? 'bg-foreground/10' : 'bg-muted',
                    )}
                  >
                    <ch.icon className={cn('h-4 w-4', isActive ? 'text-foreground' : 'text-muted-foreground')} />
                  </div>
                  <Switch
                    checked={isActive}
                    disabled={masterPending}
                    onCheckedChange={() => handleMasterChannelToggle(ch.channel, t(`channelNames.${ch.label}`))}
                  />
                </div>
                <span className="text-sm font-medium text-foreground block">{t(`channelNames.${ch.label}`)}</span>
                <p className="text-[11px] text-muted-foreground mt-0.5 leading-tight">
                  {isActive ? t('notificationCount', { count }) : t('disabled')}
                </p>
              </div>
            )
          })}
        </div>
      </div>

      {/* Browser notification banner */}
      {browserPermission !== 'granted' && (
        <div className="flex items-center justify-between rounded-xl border border-input bg-card px-4 py-3 mb-4">
          <div className="flex items-center gap-3">
            <div className="flex items-center justify-center h-9 w-9 rounded-lg bg-muted shrink-0">
              <Bell className="h-4 w-4 text-muted-foreground" />
            </div>
            <div>
              <p className="text-sm font-medium text-foreground">{t('enableBrowser')}</p>
              <p className="text-xs text-muted-foreground">{t('enableBrowserDesc')}</p>
            </div>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={async () => {
              const perm = await requestNotificationPermission()
              setBrowserPermission(perm)
            }}
          >
            {t('enable')}
          </Button>
        </div>
      )}

      {/* Search bar */}
      <div className="relative mb-3">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
        <Input
          type="search"
          value={searchTerm}
          onChange={e => setSearchTerm(e.target.value)}
          placeholder={t('searchPlaceholder')}
          aria-label={t('searchPlaceholder')}
          className="h-11 pl-10 pr-10 rounded-full"
          data-tour="notifications-preferences-search"
        />
        {isSearching && (
          <button
            type="button"
            onClick={() => setSearchTerm('')}
            aria-label={t('cancel')}
            className="absolute right-2 top-1/2 -translate-y-1/2 h-7 w-7 inline-flex items-center justify-center rounded-full hover:bg-muted text-muted-foreground cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Category cards */}
      <div className="space-y-2">
        {filteredCategories.length === 0 && (
          <div className="rounded-xl border border-input bg-card px-4 py-10 text-center">
            <p className="text-sm font-medium text-foreground">{t('noneFound')}</p>
            <p className="text-xs text-muted-foreground mt-1">{t('adjustFilters')}</p>
          </div>
        )}
        {filteredCategories.map(({ category, visibleTypes }) => {
          const Icon = iconMap[category.icon] || Bell
          const isExpanded = isSearching || expandedCategories.has(category.id)
          const enabledCount = category.types.filter(td => getPreference(td.type).enabled).length

          return (
            <div key={category.id} className="rounded-xl border border-input bg-card overflow-hidden">
              <button
                onClick={() => toggleCategory(category.id)}
                disabled={isSearching}
                className={cn(
                  'w-full flex items-center gap-3 px-4 py-3.5 transition-colors',
                  isSearching ? 'cursor-default' : 'hover:bg-muted/30 cursor-pointer',
                )}
              >
                <div className="flex items-center justify-center h-9 w-9 rounded-lg bg-muted shrink-0">
                  <Icon className="h-4 w-4 text-muted-foreground" />
                </div>
                <div className="flex-1 text-left min-w-0">
                  <span className="text-sm font-medium text-foreground">{t(`categories.${category.id}`)}</span>
                  <p className="text-xs text-muted-foreground truncate">{t(`categoryDescriptions.${category.id}`)}</p>
                </div>
                <Badge variant="secondary" className="text-xs tabular-nums shrink-0">
                  {enabledCount}/{category.types.length}
                </Badge>
                {!isSearching && (
                  <ChevronDown className={cn('h-4 w-4 text-muted-foreground transition-transform shrink-0', isExpanded && 'rotate-180')} />
                )}
              </button>

              {isExpanded && (
                <div className="border-t border-input/60">
                  {visibleTypes.map((typeData, i) => {
                    const pref = getPreference(typeData.type)
                    const typeChannels = channelConfig.filter(({ channel }) => isChannelAvailable(typeData, channel))
                    return (
                      <div key={typeData.type} className={cn('px-4 py-3 pl-16', i < visibleTypes.length - 1 && 'border-b border-input/40')}>
                        <div className="flex items-center justify-between">
                          <div className="min-w-0 flex-1">
                            <span className="text-sm font-medium text-foreground">{t(`types.${typeData.type}`)}</span>
                            <p className="text-xs text-muted-foreground mt-0.5">{t(`typeDescriptions.${typeData.type}`)}</p>
                          </div>
                          {/* Un tipo que no se puede apagar (canDisable: false) no lleva interruptor: sólo se eligen sus canales. */}
                          {typeData.canDisable && (
                            <Switch
                              checked={pref.enabled}
                              onCheckedChange={enabled => handleToggle(typeData.type, enabled)}
                              disabled={masterPending || pendingKeys.has(`toggle-${typeData.type}`)}
                            />
                          )}
                        </div>

                        {(pref.enabled || !typeData.canDisable) && (
                          <div className="flex items-center gap-1.5 mt-2">
                            {typeChannels.map(({ channel, icon: ChannelIcon, label }) => {
                              const isActive = pref.channels?.includes(channel) || false
                              const isPending = masterPending || pendingKeys.has(`channel-${typeData.type}-${channel}`)
                              return (
                                <button
                                  key={channel}
                                  onClick={() => handleToggleChannel(typeData.type, channel)}
                                  disabled={isPending}
                                  className={cn(
                                    'inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-all cursor-pointer',
                                    isActive
                                      ? 'bg-foreground/10 text-foreground'
                                      : 'bg-muted/50 text-muted-foreground/50 hover:text-muted-foreground',
                                    isPending && 'opacity-70',
                                  )}
                                >
                                  {isPending ? <Loader2 className="h-3 w-3 animate-spin" /> : <ChannelIcon className="h-3 w-3" />}
                                  {t(`channelNames.${label}`)}
                                  {isActive && !isPending && <Check className="h-3 w-3" />}
                                </button>
                              )
                            })}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          )
        })}
      </div>

      {/* Test notification */}
      <div className="rounded-xl border border-input bg-card px-4 py-3 mt-6">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-medium text-foreground">{t('testTitle')}</p>
            <p className="text-xs text-muted-foreground">{t('testDesc')}</p>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              if (canShowNotifications()) {
                new Notification(t('testTitle'), { body: t('testBody'), icon: '/favicon.ico' })
              } else {
                toast({ title: t('testTitle'), description: t('testBody') })
              }
            }}
          >
            {t('sendTest')}
          </Button>
        </div>
      </div>

      <ConfirmDialog
        open={confirmDialog.open}
        onOpenChange={open => setConfirmDialog(prev => ({ ...prev, open }))}
        title={t(isDisabling ? 'confirmDisableChannel' : 'confirmEnableChannel', channelInterpolation)}
        description={t(isDisabling ? 'confirmDisableChannelDesc' : 'confirmEnableChannelDesc', channelInterpolation)}
        confirmText={t(isDisabling ? 'disable' : 'enable')}
        cancelText={t('cancel')}
        variant={isDisabling ? 'destructive' : 'default'}
        onConfirm={executeMasterChannelToggle}
      />
    </div>
  )
}
