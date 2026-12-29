import api from '@/api'
import { Switch } from '@/components/ui/switch'
import { useAccess } from '@/hooks/use-access'
import { useToast } from '@/hooks/use-toast'
import { guardadoSinConfirmar } from '@/lib/sinRespuestaClara'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Landmark, Loader2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

interface CorteQueCuadraSettingProps {
  venueId: string
  storedSetting: boolean
  /** `dataUpdatedAt` de la lectura de la sucursal: cada lectura nueva del servidor vuelve a pintar lo guardado (Codex r6 #10). */
  syncedAt?: number
}

/**
 * hz:80ad6cb1:D1 «Corte que cuadra con el banco».
 *
 * Prendido, el corte de caja de las cajas de Android y Windows sale en tres partes: Efectivo, lo que deposita Avoqado y otras formas de
 * pago con su nombre. Así la tarjeta que la cajera registra a mano no se suma a la que cobró la terminal.
 *
 * 🔴 Es el switch CANÓNICO del venue: escribe `VenueSettings.corteQueCuadraEnabled` en el server y el POS sólo lee el corte que le
 * manda. Core, todos los planes (sin `useTierFeatureAccess`). Nace APAGADO: ningún corte cambia hasta que el dueño lo prende.
 */
export function CorteQueCuadraSetting({ venueId, storedSetting, syncedAt }: CorteQueCuadraSettingProps) {
  const { t } = useTranslation('venue')
  const { can } = useAccess()
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const [enabled, setEnabled] = useState(storedSetting)

  // Por cada lectura del servidor, no sólo cuando cambia el valor: si otro administrador lo cambió, aquí se ve lo guardado (r6 #10).
  useEffect(() => {
    setEnabled(storedSetting)
  }, [storedSetting, syncedAt])

  const canUpdate = can('venues:update')

  const toggle = useMutation({
    networkMode: 'always', // sin red falla y lo dice; no se queda girando para aplicarse solo al volver
    mutationFn: async (next: boolean) => {
      await api.put(`/api/v1/dashboard/venues/${venueId}/settings`, {
        corteQueCuadraEnabled: next,
      })
      return next
    },
    onSuccess: next => {
      toast({
        title: t(next ? 'edit.corteQueCuadra.enabledTitle' : 'edit.corteQueCuadra.disabledTitle'),
        description: t('edit.corteQueCuadra.saved'),
      })
      // 🔴 Lo que dice el switch lo decide la lectura del servidor, nunca esta respuesta (Codex r7 #6: una respuesta atrasada lo
      // volvía a prender después de que otro administrador lo apagó). Releer ya no borra lo escrito en Ajustes: el formulario sólo
      // se reinicia si cambió uno de sus campos (r7 #5).
    },
    onError: (error: any) => {
      // El switch regresa a lo último que se leyó del servidor, no a como estaba antes del toque: una lectura pudo llegar mientras tanto
      // y la de abajo puede fallar (Codex r9 #5).
      setEnabled(storedSetting)
      // Sin respuesta (red caída o respuesta perdida) no se sabe si se guardó: no se dice «no se guardó» (Codex r8 #6).
      if (guardadoSinConfirmar(error)) {
        toast({
          title: t('edit.corteQueCuadra.unconfirmedTitle'),
          description: error?.response?.data?.message || t('edit.corteQueCuadra.unconfirmedDescription'),
          variant: 'destructive',
        })
        return
      }
      const status = error.response.status
      const fallback = status === 403 ? t('edit.corteQueCuadra.permissionError') : t('edit.corteQueCuadra.saveError')
      toast({
        title: t('edit.corteQueCuadra.errorTitle'),
        description: error.response.data?.message || fallback,
        variant: 'destructive',
      })
    },
    // Con éxito o con error, el switch lo decide una lectura nueva del servidor (Codex r8 #6: un error atrasado ya no pisa lo guardado).
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['get-venue-data', venueId] }),
  })

  const handleCheckedChange = (next: boolean) => {
    if (!canUpdate || toggle.isPending) return

    setEnabled(next)
    toggle.mutate(next)
  }

  return (
    <div data-tour="corte-que-cuadra-setting" className="rounded-xl border border-border/50 bg-card shadow-sm">
      <div className="flex flex-row items-start justify-between gap-4 p-4">
        <div className="flex min-w-0 gap-3">
          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Landmark className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="min-w-0 space-y-0.5">
            <p className="text-base font-medium text-foreground">{t('edit.corteQueCuadra.title')}</p>
            <p className="text-sm leading-relaxed text-muted-foreground">{t('edit.corteQueCuadra.description')}</p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2 pt-1">
          {toggle.isPending && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
          <Switch
            checked={enabled}
            onCheckedChange={handleCheckedChange}
            disabled={!canUpdate || toggle.isPending}
            aria-label={t('edit.corteQueCuadra.switchLabel')}
          />
        </div>
      </div>

      {!canUpdate && (
        <p className="mx-4 mb-4 border-t border-border pt-3 text-xs text-muted-foreground">{t('edit.corteQueCuadra.readOnly')}</p>
      )}
    </div>
  )
}
