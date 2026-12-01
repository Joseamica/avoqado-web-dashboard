import { useMutation, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Info } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { BotonReintentar } from '@/components/AvisoDeCarga'
import { Badge } from '@/components/ui/badge'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { useAccess } from '@/hooks/use-access'
import { useToast } from '@/hooks/use-toast'
import { getRoleHierarchyLevel, ROLE_HIERARCHY } from '@/lib/permissions/roleHierarchy'
import { tpvSettingsService, type TpvSettings, type TpvSettingsUpdate } from '@/services/tpv-settings.service'
import { StaffRole } from '@/types'
import { textoDelServidor } from '@/utils/apiError'
import { useVenueDateTime } from '@/utils/datetime'
import { resultadoIncierto } from '../customer-display/errores'
import { clavesDeLaPantalla, usePasosDelCobro } from '../customer-display/queries'
import type { DeviceListInput } from '../deviceListPresentation'
import { bloqueoNecesitaActualizar, SCREEN_LOCK_MINUTES, SCREEN_LOCK_SOURCES, type ScreenLockLastChange } from '../screenLock'

/**
 * Pestaña «Seguridad» de la ficha de un POS de ANDROID o de WINDOWS: el bloqueo de pantalla con PIN (hz:5e806e4b).
 * Lee y guarda por la ruta de ajustes del aparato (misma caché que `TpvSettingsForm` y los pasos del cobro). Cada cambio
 * se guarda al tocarlo, sólo con su llave. El SERVIDOR decide el permiso (403) y la sucursal (409); aquí sólo se refleja.
 * QA en navegador (1-dic), a propósito: un cajero sin permiso de dispositivos ve «Acceso denegado» al abrir la ficha del
 * aparato; el gerente ve esta sección en sólo lectura.
 */
export function ScreenLockSection({
  tpvId,
  device,
  lastChange,
}: {
  tpvId: string
  device: DeviceListInput
  /** El renglón más nuevo de la bitácora (lo manda la ficha del aparato); `null`/ausente = no se dice nada. */
  lastChange?: ScreenLockLastChange | null
}) {
  const { t } = useTranslation('tpv')
  const { formatDateTime } = useVenueDateTime()
  const { role } = useAccess()
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const clave = clavesDeLaPantalla.pasos(tpvId)
  // La misma lectura de los ajustes del aparato que usan los pasos del cobro (`['tpvSettings', id]`).
  const ajustes = usePasosDelCobro(tpvId, true)
  const puedeCambiar = role != null && getRoleHierarchyLevel(role) >= ROLE_HIERARCHY[StaffRole.ADMIN]

  const guardar = useMutation({
    mutationFn: (cambio: TpvSettingsUpdate) => tpvSettingsService.updateSettings(tpvId, cambio),
    onMutate: async cambio => {
      await queryClient.cancelQueries({ queryKey: clave })
      const antes = queryClient.getQueryData<TpvSettings>(clave)
      if (antes) queryClient.setQueryData<TpvSettings>(clave, { ...antes, ...cambio })
      return { antes }
    },
    // «Último cambio» viene de la ficha del aparato (`['tpv', venueId, tpvId]`): se relee para que no siga diciendo el anterior.
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['tpv'], predicate: q => q.queryKey[2] === tpvId }),
    onSuccess: (_respuesta, cambio) => {
      void queryClient.invalidateQueries({ queryKey: clave, exact: true })
      toast({
        title:
          cambio.screenLockMinutes !== undefined
            ? t('screenLock.savedMinutes', { minutes: t('screenLock.minutes', { count: cambio.screenLockMinutes }) })
            : t(cambio.screenLockEnabled ? 'screenLock.savedOn' : 'screenLock.savedOff'),
      })
    },
    onError: (error, _cambio, contexto) => {
      // Primero lo incierto (sin respuesta, 5xx, o el 409/429 del reintento automático): pudo guardarse. Se relee.
      if (resultadoIncierto(error)) {
        toast({ variant: 'warning', title: t('screenLock.uncertainTitle'), description: t('screenLock.uncertain') })
        return queryClient.resetQueries({ queryKey: clave, exact: true })
      }
      // Rechazo confirmado: el interruptor vuelve a lo de antes, y se relee por si otra pestaña cambió algo.
      if (contexto?.antes) queryClient.setQueryData(clave, contexto.antes)
      void queryClient.invalidateQueries({ queryKey: clave, exact: true })
      const status = (error as { response?: { status?: number } }).response?.status
      toast({
        variant: 'destructive',
        title: t('screenLock.saveError'),
        description:
          status === 409
            ? t('screenLock.movedVenue')
            : status === 403
              ? (textoDelServidor(error) ?? t('screenLock.forbidden'))
              : textoDelServidor(error),
      })
    },
  })

  const datos = ajustes.data
  // Un SERVIDOR que todavía no trae el bloqueo no manda el campo: no se ofrece un interruptor que no haría nada.
  const disponible = datos?.screenLockEnabled !== undefined
  const bloqueado = !puedeCambiar || !disponible || guardar.isPending
  const necesitaActualizar = bloqueoNecesitaActualizar(device)
  const ultimoCambio = lastChange
    ? [
        formatDateTime(lastChange.at),
        lastChange.by,
        SCREEN_LOCK_SOURCES.find(s => s === lastChange.source) && t(`screenLock.lastChangeSource.${lastChange.source}`),
      ]
        .filter(Boolean)
        .join(' · ')
    : null

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-3" data-tour="device-screen-lock">
      <section className="space-y-5 rounded-2xl border border-input bg-card p-5 lg:col-span-2">
        {ajustes.isLoading ? (
          <div className="space-y-3">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-11 w-60" />
          </div>
        ) : !datos ? (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span>{t('screenLock.loadError')}</span>
            <BotonReintentar query={ajustes} />
          </div>
        ) : (
          <>
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Label htmlFor="screen-lock-enabled" className="text-base font-semibold">
                    {t('screenLock.title')}
                  </Label>
                  {!disponible && (
                    <Badge variant="outline" className="h-5 px-1.5 text-[10px]">
                      {t('screenLock.comingSoon')}
                    </Badge>
                  )}
                </div>
                <p className="text-sm text-muted-foreground">{t('screenLock.description')}</p>
              </div>
              <Switch
                id="screen-lock-enabled"
                checked={datos.screenLockEnabled === true}
                onCheckedChange={valor => guardar.mutate({ screenLockEnabled: valor })}
                disabled={bloqueado}
                data-tour="device-screen-lock-switch"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="screen-lock-minutes" className="text-sm font-semibold">
                {t('screenLock.minutesLabel')}
              </Label>
              <Select
                value={String(datos.screenLockMinutes ?? 2)}
                onValueChange={valor => guardar.mutate({ screenLockMinutes: Number(valor) })}
                disabled={bloqueado}
              >
                <SelectTrigger id="screen-lock-minutes" className="h-11 w-60" data-tour="device-screen-lock-minutes">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SCREEN_LOCK_MINUTES.map(min => (
                    <SelectItem key={min} value={String(min)}>
                      {t('screenLock.minutes', { count: min })}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2 text-sm text-muted-foreground">
              <p>{t('screenLock.coverage')}</p>
              <p>{t('screenLock.activation')}</p>
            </div>

            {necesitaActualizar && (
              <p role="status" className="flex items-start gap-2 text-sm text-warning-foreground dark:text-warning">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                {t('screenLock.needsUpdate')}
              </p>
            )}
            {!puedeCambiar && (
              <p className="flex items-start gap-2 text-sm text-muted-foreground">
                <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                {t('screenLock.readOnly')}
              </p>
            )}
          </>
        )}
      </section>

      <div className="space-y-4">
        <section className="space-y-2 rounded-2xl border border-input bg-card p-5">
          <h3 className="text-sm font-semibold">{t('screenLock.whoTitle')}</h3>
          <p className="text-sm text-muted-foreground">{t('screenLock.whoBody')}</p>
          {ultimoCambio && <p className="text-xs text-muted-foreground">{t('screenLock.lastChange', { detail: ultimoCambio })}</p>}
        </section>
        <section className="space-y-2 rounded-2xl border border-input bg-card p-5">
          <h3 className="text-sm font-semibold">{t('screenLock.howTitle')}</h3>
          <p className="text-sm text-muted-foreground">{t('screenLock.howBody')}</p>
        </section>
      </div>
    </div>
  )
}
