import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Gift } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { GlassCard } from '@/components/ui/glass-card'
import { Switch } from '@/components/ui/switch'
import { useAccess } from '@/hooks/use-access'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { planTierQueryKey, useTierFeatureAccess } from '@/hooks/use-tier-feature-access'
import { useToast } from '@/hooks/use-toast'
import { useCandado } from '@/lib/llaveDeEnvio'
import loyaltyService, { type LoGanado } from '@/services/loyalty.service'

type Interruptor = 'pointsActive' | 'stampsActive'

/**
 * Lo ganado se respeta (founder, 25-dic, hz:39ee10e9:D2): el negocio que perdió la lealtad ve aquí lo que sus clientes todavía pueden usar
 * y lo apaga. Va FUERA del cartel del plan a propósito. Con el plan, o si nadie tiene nada por usar, no se pinta.
 */
export function LoGanadoCard() {
  const { t } = useTranslation('loyalty')
  const { venueId } = useCurrentVenue()
  const { hasAccess } = useTierFeatureAccess('LOYALTY_PROGRAM')
  const { can } = useAccess()
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const conCandado = useCandado()
  const clave = ['loyalty-config', venueId, 'lo-ganado']

  const { data, isError, isFetching, refetch } = useQuery({
    queryKey: clave,
    queryFn: () => loyaltyService.getLoGanado(venueId!),
    enabled: !!venueId && !hasAccess,
    retry: false,
  })
  // El plan volvió a media acción: aquí no se afirma si quedó o no (los premios ya siguen al programa; los puntos, a lo guardado). Se quita la
  // tarjeta, se vuelven a pedir el plan y los ajustes, y ahí se ve la verdad. True = ya se avisó (auditorías r4 #2 y r5).
  const volvioElPlan = (real: LoGanado) => {
    if (!real.planIncludesLoyalty) return false
    void queryClient.invalidateQueries({ queryKey: planTierQueryKey(venueId) })
    void queryClient.invalidateQueries({ queryKey: ['loyalty-config', venueId] })
    toast({ title: t('earned.toasts.planBack'), description: t('earned.toasts.planBackHint') })
    return true
  }
  const avisarListo = (cambio: Partial<Pick<LoGanado, Interruptor>>) =>
    toast({ title: t((cambio.pointsActive ?? cambio.stampsActive) ? 'earned.toasts.on' : 'earned.toasts.off') })
  const guardar = useMutation({
    mutationFn: (cambio: Partial<Pick<LoGanado, Interruptor>>) => loyaltyService.updateLoGanado(venueId!, cambio),
    onSuccess: (guardado, cambio) => {
      queryClient.setQueryData(clave, guardado)
      if (!volvioElPlan(guardado)) avisarListo(cambio)
    },
    // Pudo guardarse y fallar sólo la respuesta: se vuelve a leer y se dice cómo quedó de verdad. Si tampoco se puede leer, no se afirma
    // nada y abajo sale «No pudimos leer…», nunca el interruptor de antes.
    onError: async (error: any, cambio) => {
      const { data: real, isError: sinLeer } = await refetch()
      if (sinLeer || !real || volvioElPlan(real)) return
      // Un 4xx es un «no» del servidor: nunca se cuenta como guardado aunque lo leído coincida.
      const rechazado = error.response?.status >= 400 && error.response.status < 500
      if (!rechazado && (Object.keys(cambio) as Interruptor[]).every(k => real[k] === cambio[k])) return avisarListo(cambio)
      toast({ title: t('earned.toasts.error'), description: error.response?.data?.message, variant: 'destructive' })
    },
  })

  if (hasAccess) return null
  if (isError) {
    return (
      <GlassCard className="mb-6 flex items-center justify-between gap-4 p-5" data-testid="lo-ganado-error">
        <p className="text-sm text-muted-foreground" role="alert">
          {t('earned.loadError')}
        </p>
        <Button variant="outline" size="sm" disabled={isFetching} onClick={() => void refetch()}>
          {t('earned.retry')}
        </Button>
      </GlassCard>
    )
  }
  if (!data || data.planIncludesLoyalty) return null
  const filas = [
    { campo: 'pointsActive' as Interruptor, texto: 'points', cuantos: data.customersWithPoints },
    { campo: 'stampsActive' as Interruptor, texto: 'rewards', cuantos: data.pendingRewards },
  ].filter(f => f.cuantos > 0)
  if (filas.length === 0) return null

  return (
    <GlassCard className="mb-6 p-5" data-testid="lo-ganado">
      <div className="flex items-start gap-3">
        <div className="rounded-xl bg-linear-to-br from-green-500/20 to-green-500/5 p-2.5">
          <Gift className="h-5 w-5 text-green-600 dark:text-green-400" />
        </div>
        <div className="min-w-0">
          <h3 className="text-sm font-semibold">{t('earned.title')}</h3>
          <p className="text-xs text-muted-foreground">{t('earned.description')}</p>
        </div>
      </div>
      <div className="mt-4 divide-y divide-border">
        {filas.map(({ campo, texto, cuantos }) => {
          const enviando = guardar.isPending && guardar.variables?.[campo] !== undefined
          const prendido = enviando ? !!guardar.variables?.[campo] : data[campo]
          return (
            <div key={campo} className="flex items-center justify-between gap-4 py-3">
              <div className="min-w-0">
                <p className="text-sm font-medium" id={`lo-ganado-${campo}`}>
                  {t(`earned.${texto}.label`)}
                </p>
                <p className="text-xs text-muted-foreground" role="status">
                  {enviando
                    ? t('settings.saving')
                    : `${t(`earned.${texto}.count`, { count: cuantos })} ${t(prendido ? 'earned.onHint' : 'earned.offHint')}`}
                </p>
              </div>
              <Switch
                checked={prendido}
                disabled={guardar.isPending || !can('loyalty:update')}
                aria-labelledby={`lo-ganado-${campo}`}
                onCheckedChange={valor => void conCandado(() => guardar.mutateAsync({ [campo]: valor }).catch(() => undefined))}
              />
            </div>
          )
        })}
      </div>
    </GlassCard>
  )
}
