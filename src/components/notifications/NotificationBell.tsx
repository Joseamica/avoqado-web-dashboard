import { AnnouncementModal } from '@/components/announcements/AnnouncementModal'
import React, { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Bell } from 'lucide-react'
import { useNotificationBadge, useNotifications } from '@/context/NotificationContext'
import { useAuth } from '@/context/AuthContext'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useDefaultVenue } from '@/hooks/useDefaultVenue'
import { destinoDelAviso, formatNotificationTime, type Notification } from '@/services/notification.service'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Badge } from '@/components/ui/badge'

interface NotificationBellProps {
  className?: string
}

export function NotificationBell({ className }: NotificationBellProps) {
  const { unreadCount, hasUnread } = useNotificationBadge()
  const { notifications, markAsRead, markAllAsRead, loading, venueId } = useNotifications()
  const { t } = useTranslation('notifications')
  // BUG #6 FIX: Use fullBasePath for white-label compatibility
  // fullBasePath returns /venues/:slug in normal mode, /wl/venues/:slug in white-label mode
  // venueSlug is used to verify we're in a valid venue context
  const { fullBasePath, venueBasePath, venueSlug } = useCurrentVenue()
  const { allVenues, getVenueBasePath } = useAuth()
  const porOmision = useDefaultVenue()
  // Desde el panel de varios negocios no hay sucursal abierta, y «/venues/notifications» se lee como una llamada «notifications».
  const actual =
    venueSlug || !porOmision
      ? { venueBasePath, fullBasePath, venueSlug }
      : { venueBasePath, fullBasePath: getVenueBasePath(porOmision), venueSlug: porOmision.slug }

  const [isOpen, setIsOpen] = useState(false)
  const [anuncioAbierto, setAnuncioAbierto] = useState<string | null>(null)

  const handleNotificationClick = async (notification: Notification) => {
    const { id: notificationId, actionUrl, entityType, entityId } = notification
    await markAsRead(notificationId)

    // Un anuncio de plataforma NO navega: abre su detalle aquí mismo. No existe una ruta
    // `/announcements/<id>` en este dashboard — esa vive en el superadmin, y navegar allá
    // daba 404. Además `.claude/rules/ui-patterns.md` pide modal para vistas de detalle.
    if (entityType === 'PlatformAnnouncement' && entityId) {
      setAnuncioAbierto(entityId)
      setIsOpen(false)
      return
    }

    if (actionUrl) {
      window.location.href = destinoDelAviso(actionUrl, notification, actual, id => allVenues.find(v => v.id === id)?.slug ?? null)
    }
  }

  return (
    <>
    <DropdownMenu open={isOpen} onOpenChange={(open) => {
      setIsOpen(open)
      // Mark all as read when opening the dropdown
      if (open && hasUnread) {
        markAllAsRead()
      }
    }} modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className={`relative p-2 ${className}`}
          aria-label={hasUnread ? t('bell_with_unread', { count: unreadCount }) : t('bell')}
        >
          <Bell className="h-5 w-5" />
          {hasUnread && (
            <Badge variant="destructive" className="absolute -top-1 -right-1 h-5 w-5 flex items-center justify-center p-0 text-xs">
              {unreadCount > 99 ? '99+' : unreadCount}
            </Badge>
          )}
        </Button>
      </DropdownMenuTrigger>

      <DropdownMenuContent align="end" className="w-80 p-0" sideOffset={5}>
        {/* Header */}
        <div className="p-4 border-b border-border">
          <h3 className="font-semibold text-foreground">{t('title')}</h3>
          <p className="text-sm text-muted-foreground">
            {/* Al abrir se marcan como leídas: con avisos en la lista, «No hay notificaciones» mentía (C10). */}
            {hasUnread ? t('unread_count', { count: unreadCount }) : notifications.length > 0 ? t('allRead') : loading ? t('loading') : t('none')}
          </p>
        </div>

        {/* Notifications List */}
        <div className="max-h-96 overflow-y-auto">
          {loading ? (
            <div className="p-3 space-y-3">
              {Array.from({ length: 3 }).map((_, i) => (
                <div key={i} className="flex items-start space-x-3">
                  <div className="w-2 h-2 rounded-full mt-2 bg-muted animate-pulse" />
                  <div className="flex-1 space-y-2">
                    <div className="h-4 w-3/4 bg-muted rounded animate-pulse" />
                    <div className="h-3 w-1/2 bg-muted rounded animate-pulse" />
                    <div className="h-3 w-1/4 bg-muted rounded animate-pulse" />
                  </div>
                </div>
              ))}
            </div>
          ) : notifications.length === 0 ? (
            <div className="text-center py-8">
              <p className="text-muted-foreground">{t('none')}</p>
            </div>
          ) : (
            notifications.map((notification, index) => (
              <div 
                key={notification.id} 
                className={`p-3 hover:bg-accent cursor-pointer ${index < notifications.length - 1 ? 'border-b border-border' : ''}`}
                onClick={() => handleNotificationClick(notification)}
              >
                <div className="flex items-start space-x-3">
                  <div
                    className={`w-2 h-2 rounded-full mt-2 ${
                      notification.priority === 'HIGH'
                        ? 'bg-red-500'
                        : notification.priority === 'NORMAL'
                          ? 'bg-amber-500'
                          : 'bg-blue-500'
                    }`}
                  />
                  <div className="flex-1">
                    <p className="text-sm font-medium text-foreground">{notification.title}</p>
                    {/* Pantallas de organización: cada aviso dice de qué negocio es (los anuncios de Avoqado no llevan). */}
                    {!venueId && notification.type !== 'ANNOUNCEMENT' && notification.venue?.name && (
                      <p className="text-xs text-muted-foreground">{notification.venue.name}</p>
                    )}
                    <p className="text-xs text-muted-foreground">{notification.message}</p>
                    <p className="text-xs text-muted-foreground mt-1">{formatNotificationTime(notification.createdAt)}</p>
                    {notification.actionLabel && (
                      <p className="text-xs text-blue-600 dark:text-blue-400 font-medium mt-1">{notification.actionLabel}</p>
                    )}
                  </div>
                  {!notification.isRead && (
                    <div className="w-2 h-2 bg-red-500 rounded-full" title={t('unread')} />
                  )}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Footer */}
        <div className="p-3 border-t border-border">
          <Button
            variant="ghost"
            className="w-full text-sm text-muted-foreground hover:text-foreground"
            onClick={() => {
              setIsOpen(false)
              // Navigate to full notifications page using fullBasePath (white-label compatible)
              window.location.href = actual.fullBasePath ? `${actual.fullBasePath}/notifications` : '/notifications'
            }}
          >
            {t('view_all')}
          </Button>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>

    <AnnouncementModal
      announcementId={anuncioAbierto}
      open={Boolean(anuncioAbierto)}
      onClose={() => setAnuncioAbierto(null)}
    />
    </>
  )
}