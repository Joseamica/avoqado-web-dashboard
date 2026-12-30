import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { Loader2, LogOut, MonitorSmartphone, User } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/context/AuthContext'
import { useToast } from '@/hooks/use-toast'
import { EditarMisDatos } from '@/pages/Account/components/EditarMisDatos'
import * as authService from '@/services/auth.service'
import type { SessionVenue } from '@/types'

/** Su cuenta sirve en la caja y la terminal; aquí no entra. Dice qué hacer, y deja salir, ir a otra sucursal o volver a preguntar. */
export function SinPanel({ venue }: { venue: SessionVenue }) {
  const { t } = useTranslation('superadmin')
  const { user, logout, getVenueBasePath, getVenueDefaultPage } = useAuth()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { toast } = useToast()
  const [preguntando, setPreguntando] = useState(false)
  const [misDatos, setMisDatos] = useState(false)

  const preguntarOtraVez = async () => {
    setPreguntando(true)
    try {
      const estado = await queryClient.fetchQuery({
        queryKey: authService.AUTH_STATUS_QUERY_KEY,
        queryFn: () => authService.getAuthStatus({ timeout: 20_000 }),
        staleTime: 0,
      })
      if (estado.user?.sinPanel?.some(v => v.id === venue.id)) toast({ title: t('routeProtection.sinPanel.todaviaNo') })
    } catch {
      toast({ title: t('routeProtection.sinPanel.sinRespuesta'), variant: 'destructive' })
    } finally {
      setPreguntando(false)
    }
  }

  return (
    <main className="flex flex-col justify-center items-center p-6 min-h-screen text-center bg-background">
      <div className="p-8 w-full max-w-md rounded-lg shadow-lg bg-card">
        <MonitorSmartphone className="mx-auto mb-4 w-10 h-10 text-muted-foreground" aria-hidden />
        <h1 className="mb-4 text-2xl font-semibold text-foreground">{t('routeProtection.sinPanel.titulo')}</h1>
        <p className="mb-3 text-muted-foreground">{t('routeProtection.sinPanel.caja', { venue: venue.name })}</p>
        <p className="mb-6 text-muted-foreground">{t('routeProtection.sinPanel.pide')}</p>
        <div className="flex flex-col gap-2">
          {user?.venues.slice(0, 3).map(v => (
            <Button key={v.id} onClick={() => navigate(`${getVenueBasePath(v)}/${getVenueDefaultPage(v)}`, { replace: true })}>
              {t('routeProtection.sinPanel.irA', { venue: v.name })}
            </Button>
          ))}
          <Button variant="outline" onClick={preguntarOtraVez} disabled={preguntando}>
            {preguntando && <Loader2 className="animate-spin" />}
            {t('routeProtection.sinPanel.yaMeLoActivaron')}
          </Button>
          <Button variant="outline" onClick={() => setMisDatos(v => !v)} aria-expanded={misDatos}>
            <User />
            {t('routeProtection.sinPanel.misDatos')}
          </Button>
          <Button variant="ghost" onClick={() => logout()}>
            <LogOut />
            {t('routeProtection.logout')}
          </Button>
        </div>
      </div>
      {misDatos && (
        <div className="mt-6 w-full max-w-md text-left">
          <EditarMisDatos venueId={venue.id} />
        </div>
      )}
    </main>
  )
}
