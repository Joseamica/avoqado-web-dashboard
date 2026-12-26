import { useEffect } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Gift } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { GlassCard } from '@/components/ui/glass-card'
import { Switch } from '@/components/ui/switch'
import { useAccess } from '@/hooks/use-access'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useTierFeatureAccess } from '@/hooks/use-tier-feature-access'
import { useToast } from '@/hooks/use-toast'
import { useCandado } from '@/lib/llaveDeEnvio'
import loyaltyService from '@/services/loyalty.service'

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
  const conCandado = useCandado()
  const queryClient = useQueryClient()

  // La tarjeta sólo enseña lo último que dijo el servidor. Se vuelve a leer sola: lo que cambie en otra parte (otra persona, el plan, un
  // guardado que terminó tarde) se ve aquí en menos de medio minuto.
  const { data, dataUpdatedAt, isError, isFetching, refetch } = useQuery({
    queryKey: ['loyalty-config', venueId, 'lo-ganado'],
    queryFn: () => loyaltyService.getLoGanado(venueId!),
    enabled: !!venueId && !hasAccess,
    retry: false,
    refetchInterval: 30_000,
  })
  // El plan volvió con la pantalla abierta: el panel lo tiene en memoria hasta 5 minutos, así que se vuelve a leer y esta tarjeta le deja su
  // lugar a los ajustes. Sin recargar la página, que borraría lo que se estuviera escribiendo (auditoría r9 #2); y sin cortar la lectura que
  // ya va en camino, o con internet muy lento nunca acabaría (r10 #1).
  const planVolvio = !hasAccess && !!data?.planIncludesLoyalty
  useEffect(() => {
    if (planVolvio) void queryClient.invalidateQueries({ queryKey: ['venueFeatures', venueId] }, { cancelRefetch: false })
  }, [planVolvio, dataUpdatedAt, queryClient, venueId])
  // Conteste lo que conteste, se vuelve a leer y se habla de ESA lectura: es la única que se pidió después, así que ni la respuesta tardía de
  // un guardado ni una lectura de antes pueden decir cómo está (auditorías r6 #3 y r7 #2). Si no se puede leer no se afirma nada: abajo sale
  // «No pudimos leer…». Si el plan volvió tampoco hay aviso: lo dice la tarjeta y luego los ajustes.
  const alContestar = async (error: any, { campo, valor }: { campo: Interruptor; valor: boolean }) => {
    const { data: real, isError: sinLeer } = await refetch()
    if (sinLeer || !real || real.planIncludesLoyalty) return
    const estado = error?.response?.status
    if (estado >= 400 && estado < 500) {
      toast({ title: t('earned.toasts.error'), description: error.response.data?.message, variant: 'destructive' })
    } else if (!error || real[campo] === valor) toast({ title: t(real[campo] ? 'earned.toasts.on' : 'earned.toasts.off') })
    else toast({ title: t('earned.toasts.unsure'), description: t('earned.toasts.unsureHint'), variant: 'destructive' })
  }
  const guardar = useMutation({
    mutationFn: ({ campo, valor }: { campo: Interruptor; valor: boolean }) => loyaltyService.updateLoGanado(venueId!, { [campo]: valor }),
    onSuccess: (_guardado, pedido) => alContestar(null, pedido),
    onError: alContestar, // sin `onError` propio, el aviso general del panel diría «Problema de conexión» encima del nuestro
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
  if (!data) return null
  if (planVolvio) {
    return (
      <GlassCard className="mb-6 p-5">
        <p className="text-sm text-muted-foreground" role="status">
          {t('earned.planBack')}
        </p>
      </GlassCard>
    )
  }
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
          const enviando = guardar.isPending && guardar.variables?.campo === campo
          const prendido = enviando ? !!guardar.variables?.valor : data[campo]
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
                onCheckedChange={valor => void conCandado(() => guardar.mutateAsync({ campo, valor }).catch(() => undefined))}
              />
            </div>
          )
        })}
      </div>
    </GlassCard>
  )
}
