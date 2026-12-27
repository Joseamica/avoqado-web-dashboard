import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Bell, Filter, Search, Check, CheckCheck, Trash2, Settings, RefreshCw } from 'lucide-react'
import { PageTitleWithInfo } from '@/components/PageTitleWithInfo'
import { useNotifications } from '@/context/NotificationContext'
import { deleteAllNotifications, destinoDelAviso } from '@/services/notification.service'
import { useAuth } from '@/context/AuthContext'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import {
  formatNotificationTime,
  getNotificationPriorityColor,
  formatNotificationType,
  groupNotificationsByDate,
  NotificationType,
  NotificationPriority,
} from '@/services/notification.service'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { includesNormalized } from '@/lib/utils'

interface NotificationsPageProps {
  className?: string
}

export function NotificationsPage({ className }: NotificationsPageProps) {
  const { t } = useTranslation(['notifications', 'common'])
  // Un tipo que este panel todavía no conoce sale con su nombre, no con la llave de la traducción.
  const etiquetaDelTipo = (tipo: NotificationType) => t(`types.${tipo}`, { defaultValue: formatNotificationType(tipo) })
  const navigate = useNavigate()
  const { venueSlug, venueBasePath, fullBasePath } = useCurrentVenue()
  const { allVenues } = useAuth()
  const {
    notifications,
    unreadCount,
    loading,
    error,
    filters,
    markAsRead,
    markAllAsRead,
    deleteNotification,
    setFilters,
    refreshNotifications,
    venueId,
  } = useNotifications()
  const [vaciando, setVaciando] = useState(false)

  const [selectedNotifications, setSelectedNotifications] = useState<string[]>([])
  const [searchQuery, setSearchQuery] = useState('')
  const [showFilters, setShowFilters] = useState(false)
  const [showSettings, setShowSettings] = useState(false)

  // Filter notifications based on search query
  const filteredNotifications = notifications.filter(
    notification =>
      includesNormalized(notification.title ?? '', searchQuery) ||
      includesNormalized(notification.message ?? '', searchQuery),
  )

  const groupedNotifications = groupNotificationsByDate(filteredNotifications)

  const handleSelectNotification = (notificationId: string, checked: boolean) => {
    if (checked) {
      setSelectedNotifications(prev => [...prev, notificationId])
    } else {
      setSelectedNotifications(prev => prev.filter(id => id !== notificationId))
    }
  }

  const handleSelectAll = (checked: boolean) => {
    if (checked) {
      setSelectedNotifications(notifications.map(n => n.id))
    } else {
      setSelectedNotifications([])
    }
  }

  const handleBulkMarkAsRead = async () => {
    for (const id of selectedNotifications) {
      await markAsRead(id)
    }
    setSelectedNotifications([])
  }

  const handleBulkDelete = async () => {
    for (const id of selectedNotifications) {
      await deleteNotification(id)
    }
    setSelectedNotifications([])
  }

  const handleNotificationClick = async (notification: any) => {
    if (!notification.isRead) {
      await markAsRead(notification.id)
    }

    if (notification.actionUrl) {
      window.location.href = destinoDelAviso(
        notification.actionUrl,
        notification,
        { venueBasePath, fullBasePath, venueSlug },
        id => allVenues.find(v => v.id === id)?.slug ?? null,
      )
    }
  }

  return (
    <div className={`max-w-4xl mx-auto p-6 ${className}`}>
      {/* Header */}
      <div className="flex flex-wrap lg:flex-nowrap items-center justify-between gap-3 mb-6">
        <div>
          <PageTitleWithInfo
            title={
              <>
                <Bell className="h-6 w-6 mr-2" />
                {t('title')}
                {unreadCount > 0 && (
                  <Badge variant="destructive" className="ml-2">
                    {unreadCount}
                  </Badge>
                )}
              </>
            }
            className="text-2xl font-bold text-foreground flex items-center"
            tooltip={t('info.page', {
              defaultValue: 'Centro de notificaciones de la sucursal con filtros y acciones rápidas.',
            })}
          />
          <p className="text-muted-foreground mt-1">{t('subtitle')}</p>
        </div>

        <div className="flex flex-wrap lg:flex-nowrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={refreshNotifications} disabled={loading}>
            <RefreshCw className={`h-4 w-4 mr-2 ${loading ? 'animate-spin' : ''}`} />
            {t('common:refresh')}
          </Button>
          <Button variant="outline" size="sm" onClick={() => navigate(`${fullBasePath}/settings/notifications`)}>
            <Settings className="h-4 w-4 mr-2" />
            {t('common:settings')}
          </Button>
        </div>
      </div>

      {/* Filters and Search */}
      <Card className="mb-6">
        <CardContent className="p-4">
          <div className="flex flex-wrap items-center gap-4">
            {/* Search */}
            <div className="w-full sm:w-auto sm:flex-1">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-muted-foreground h-4 w-4" />
                <Input
                  placeholder={t('searchPlaceholder')}
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  className="pl-10"
                />
              </div>
            </div>

            {/* Filter Toggle */}
            <Button variant="outline" size="sm" onClick={() => setShowFilters(!showFilters)}>
              <Filter className="h-4 w-4 mr-2" />
              {t('common:filters.label')}
            </Button>

            {/* Mark All as Read */}
            {unreadCount > 0 && (
              <Button variant="outline" size="sm" onClick={markAllAsRead}>
                <CheckCheck className="h-4 w-4 mr-2" />
                {t('markAllAsRead')}
              </Button>
            )}
          </div>

          {/* Filter Options */}
          {showFilters && (
            <div className="mt-4 pt-4 border-t">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="text-sm font-medium text-foreground mb-2 block">{t('status')}</label>
                  <Select
                    value={filters.isRead === undefined ? 'all' : filters.isRead ? 'read' : 'unread'}
                    onValueChange={value => {
                      setFilters({
                        ...filters,
                        isRead: value === 'all' ? undefined : value === 'read',
                      })
                    }}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">{t('all')}</SelectItem>
                      <SelectItem value="unread">{t('unread')}</SelectItem>
                      <SelectItem value="read">{t('read')}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div>
                  <label className="text-sm font-medium text-foreground mb-2 block">{t('type')}</label>
                  <Select
                    value={filters.type || 'all'}
                    onValueChange={value => {
                      setFilters({
                        ...filters,
                        type: value === 'all' ? undefined : (value as NotificationType),
                      })
                    }}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">{t('allTypes')}</SelectItem>
                      {Object.values(NotificationType).map(type => (
                        <SelectItem key={type} value={type}>
                          {etiquetaDelTipo(type)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div>
                  <label className="text-sm font-medium text-foreground mb-2 block">{t('priority')}</label>
                  <Select
                    value={filters.priority || 'all'}
                    onValueChange={value => {
                      setFilters({
                        ...filters,
                        priority: value === 'all' ? undefined : (value as NotificationPriority),
                      })
                    }}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">{t('allPriorities')}</SelectItem>
                      {Object.values(NotificationPriority).map(priority => (
                        <SelectItem key={priority} value={priority}>
                          {t(`priorities.${priority}`)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Bulk Actions */}
      {selectedNotifications.length > 0 && (
        <Card className="mb-6">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <span className="text-sm text-muted-foreground">{t('selectedCount', { count: selectedNotifications.length })}</span>
              <div className="flex items-center space-x-2">
                <Button variant="outline" size="sm" onClick={handleBulkMarkAsRead}>
                  <Check className="h-4 w-4 mr-2" />
                  {t('markRead')}
                </Button>
                <Button variant="outline" size="sm" onClick={handleBulkDelete} className="text-red-600 hover:text-red-700">
                  <Trash2 className="h-4 w-4 mr-2" />
                  {t('common:delete')}
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Notifications List */}
      {error && (
        <Card className="mb-6">
          <CardContent className="p-4">
            <div className="text-red-600 text-center">
              <p>
                {t('errorLoading')}: {error}
              </p>
              <Button variant="outline" size="sm" onClick={refreshNotifications} className="mt-2">
                {t('common:retry')}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {filteredNotifications.length === 0 ? (
        <Card>
          <CardContent className="p-8 text-center">
            <Bell className="h-12 w-12 mx-auto mb-4 text-muted-foreground" />
            <h3 className="text-lg font-medium text-foreground mb-2">{t('noneFound')}</h3>
            <p className="text-muted-foreground">{searchQuery ? t('adjustFilters') : t('upToDate')}</p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {/* Select All + vaciar de verdad */}
          <div className="flex items-center justify-between gap-3 px-4">
            <div className="flex items-center space-x-2">
              <Checkbox
                checked={selectedNotifications.length === notifications.length}
                onCheckedChange={handleSelectAll}
              />
              {/* 🔴 Dice "de esta página" a propósito: el checkbox marca SÓLO las que
                  están cargadas (20), no todas. Antes decía "Seleccionar todo" y mentía —
                  se borraban 20, la lista se rellenaba y parecía que nada pasaba. */}
              <label className="text-sm text-muted-foreground">{t('selectPage')}</label>
            </div>

            <Button
              variant="ghost"
              size="sm"
              className="text-destructive hover:text-destructive"
              disabled={vaciando}
              onClick={async () => {
                // Con slug pero sin negocio resuelto todavía, borrar sin header vaciaría el buzón de TODOS los negocios.
                if (venueSlug && !venueId) return
                if (!window.confirm(t('confirmDeleteAll'))) return
                setVaciando(true)
                try {
                  await deleteAllNotifications(venueId)
                  await refreshNotifications()
                } finally {
                  setVaciando(false)
                }
              }}
            >
              <Trash2 className="mr-1.5 h-4 w-4" />
              {t('deleteAll')}
            </Button>
          </div>

          {/* Grouped Notifications */}
          {Object.entries(groupedNotifications).map(([dateGroup, groupNotifications]) => (
            <div key={dateGroup}>
              {/* Date Group Header */}
              <div className="px-4 py-2 bg-muted rounded-lg mb-2">
                <h3 className="text-sm font-medium text-foreground">{dateGroup}</h3>
              </div>

              {/* Notifications in Group */}
              <div className="space-y-2">
                {groupNotifications.map(notification => (
                  <Card
                    key={notification.id}
                    className={`cursor-pointer transition-all hover:shadow-md ${
                      !notification.isRead ? 'border-l-4 border-l-blue-500 bg-blue-50/50' : ''
                    }`}
                    onClick={() => handleNotificationClick(notification)}
                  >
                    <CardContent className="p-4">
                      <div className="flex items-start space-x-3">
                        {/* Selection Checkbox */}
                        <Checkbox
                          checked={selectedNotifications.includes(notification.id)}
                          onCheckedChange={checked => handleSelectNotification(notification.id, checked as boolean)}
                          onClick={e => e.stopPropagation()}
                        />

                        {/* Notification Content */}
                        <div className="flex-1 min-w-0">
                          <div className="flex flex-wrap items-center justify-between gap-2 mb-2 sm:flex-nowrap">
                            <h4 className={`font-medium ${!notification.isRead ? 'text-foreground' : 'text-foreground'}`}>
                              {notification.title}
                            </h4>
                            <div className="flex items-center space-x-2">
                              <Badge variant="outline" className={getNotificationPriorityColor(notification.priority)}>
                                {t(`priorities.${notification.priority}`)}
                              </Badge>
                              <Badge variant="secondary">{etiquetaDelTipo(notification.type)}</Badge>
                            </div>
                          </div>

                          <p className={`text-sm mb-3 ${!notification.isRead ? 'text-foreground' : 'text-muted-foreground'}`}>
                            {notification.message}
                          </p>

                          <div className="flex items-center justify-between">
                            <span className="text-xs text-muted-foreground">{formatNotificationTime(notification.createdAt)}</span>

                            <div className="flex items-center space-x-2">
                              {notification.actionLabel && (
                                <span className="text-xs text-blue-600 font-medium">{notification.actionLabel}</span>
                              )}
                              {!notification.isRead && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={e => {
                                    e.stopPropagation()
                                    markAsRead(notification.id)
                                  }}
                                >
                                  <Check className="h-3 w-3" />
                                </Button>
                              )}
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={e => {
                                  e.stopPropagation()
                                  deleteNotification(notification.id)
                                }}
                                className="text-red-600 hover:text-red-700"
                              >
                                <Trash2 className="h-3 w-3" />
                              </Button>
                            </div>
                          </div>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Settings Dialog */}
      <Dialog open={showSettings} onOpenChange={setShowSettings}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('settingsTitle', { defaultValue: 'Notification Settings' })}</DialogTitle>
            <DialogDescription>{t('settingsDesc', { defaultValue: 'Configure your notification preferences here.' })}</DialogDescription>
          </DialogHeader>

          <div className="py-4">
            <p className="text-sm text-muted-foreground">
              {t('settingsSoon', { defaultValue: 'Notification preferences will be available in the next update.' })}
            </p>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setShowSettings(false)}>
              {t('common:close')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

export default NotificationsPage
