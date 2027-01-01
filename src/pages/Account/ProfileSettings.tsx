import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { PageTitleWithInfo } from '@/components/PageTitleWithInfo'
import { useAuth } from '@/context/AuthContext'
import { useQuery } from '@tanstack/react-query'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useRoleConfig } from '@/hooks/use-role-config'
import { User, Mail, Shield, Calendar } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useVenueDateTime } from '@/utils/datetime'
import googleCalendarService from '@/services/googleCalendar.service'
import { getSupportStatus } from '@/services/supportWhatsapp.service'
import { EditarMisDatos } from './components/EditarMisDatos'
import { GoogleCalendarConnectionCard } from '@/pages/GoogleCalendar/components/GoogleCalendarConnectionCard'

export default function ProfileSettings() {
  const { t } = useTranslation(['account', 'common'])
  const { t: tGcal } = useTranslation('googleCalendar')
  const { venueId, fullBasePath } = useCurrentVenue()
  const { user } = useAuth()
  // El botón del soporte por WhatsApp sólo sale con el soporte prendido (misma consulta y llave que SupportWhatsappCard).
  const supportStatus = useQuery({
    queryKey: ['support-whatsapp', user?.id],
    queryFn: ({ signal }) => getSupportStatus(user!.id, signal),
    enabled: !!user?.id,
    retry: 1,
    staleTime: 30000,
    refetchOnWindowFocus: false,
  })
  const { formatDate, formatDateTime } = useVenueDateTime()

  const currentVenue = user?.venues?.find((v: any) => v.id === venueId)
  // Su puesto en ESTA sucursal (`user.role` es el más alto de todas), como lo llama «Roles y permisos». Quien no puede ver los puestos
  // usa el nombre que trae la sesión.
  const { configs, getDisplayName } = useRoleConfig()
  const rol = user?.role === 'SUPERADMIN' ? user.role : (currentVenue?.role ?? user?.role)
  const deLaSesion = configs.length === 0 && currentVenue?.role === rol ? currentVenue?.roleDisplayName : null
  const puesto = rol && (deLaSesion || getDisplayName(rol))

  const { data: gcalConnectionsData, isLoading: gcalLoading } = useQuery({
    queryKey: ['google-calendar', 'connections', venueId],
    queryFn: () => googleCalendarService.listConnections(venueId),
  })
  const personalGoogleCalendarConnection =
    gcalConnectionsData?.connections?.find(c => c.scope === 'STAFF_PERSONAL' && c.staffId === user?.id && c.status !== 'DISCONNECTED') ??
    null

  return (
    <div className="p-6" data-tour="settings-profile-page">
      <div className="mb-6">
        <PageTitleWithInfo
          title={
            <>
              <User className="h-6 w-6" />
              <span>{t('title')}</span>
            </>
          }
          className="text-2xl font-semibold flex items-center gap-2"
          tooltip={t('info.page', {
            defaultValue: 'Administra tus datos de cuenta, perfil y credenciales.',
          })}
        />
        <p className="text-muted-foreground mt-2">{t('subtitle')}</p>
      </div>

      {supportStatus.data?.enabled && (
        <div className="mb-6">
          <Button variant="outline" asChild>
            <Link
              to="/support/whatsapp"
              state={{ returnPath: `${fullBasePath}/settings/profile` }}
              data-tour="settings-profile-support-whatsapp"
            >
              {t('supportWhatsapp.open')}
            </Link>
          </Button>
        </div>
      )}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-1">
          <Card className="border-input">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Shield className="h-5 w-5" />
                {t('accountInfo.title')}
              </CardTitle>
              <CardDescription>{t('accountInfo.description')}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center gap-3">
                <Mail className="h-4 w-4 shrink-0 text-muted-foreground" />
                <div className="min-w-0">
                  <p className="text-sm font-medium">{t('accountInfo.email')}</p>
                  <p className="text-sm text-muted-foreground wrap-anywhere">{user?.email}</p>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <User className="h-4 w-4 text-muted-foreground" />
                <div>
                  <p className="text-sm font-medium">{t('accountInfo.role')}</p>
                  <Badge variant="secondary">{puesto}</Badge>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <Calendar className="h-4 w-4 text-muted-foreground" />
                <div>
                  <p className="text-sm font-medium">{t('accountInfo.memberSince')}</p>
                  <p className="text-sm text-muted-foreground">{user?.createdAt ? formatDate(user.createdAt) : 'N/A'}</p>
                </div>
              </div>
              {user?.lastLogin && (
                <div className="flex items-center gap-3">
                  <Calendar className="h-4 w-4 text-muted-foreground" />
                  <div>
                    <p className="text-sm font-medium">{t('accountInfo.lastLogin')}</p>
                    <p className="text-sm text-muted-foreground">{formatDateTime(user.lastLogin)}</p>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="lg:col-span-2">
          <EditarMisDatos venueId={venueId} />
        </div>
      </div>

      <div className="mt-6 space-y-3">
        <div>
          <h2 className="text-lg font-semibold">{tGcal('personal.title')}</h2>
          <p className="text-sm text-muted-foreground">{tGcal('personal.description')}</p>
        </div>
        <GoogleCalendarConnectionCard
          variant="personal"
          connection={personalGoogleCalendarConnection}
          isLoading={gcalLoading}
          requiredPermission="calendar:connect_self"
        />
      </div>
    </div>
  )
}
