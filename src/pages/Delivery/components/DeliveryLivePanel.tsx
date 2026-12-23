import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, ArrowRight, Loader2, Settings2 } from 'lucide-react'

import { AvisoDeCarga, BotonReintentar } from '@/components/AvisoDeCarga'
import { LeyendaDelCorte } from '@/components/LeyendaDelCorte'
import { falloDeCarga } from '@/lib/falloDeCarga'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Switch } from '@/components/ui/switch'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { useAccess } from '@/hooks/use-access'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useVenueDateTime } from '@/utils/datetime'
import { Currency } from '@/utils/currency'
import { useToast } from '@/hooks/use-toast'
import { getDeliverySummary, pauseChannel, updateChannel } from '@/services/delivery.service'
import { ChannelSettingsDialog } from './ChannelSettingsDialog'
import { RappiStoreActions } from './RappiConnectionSection'
import { providerLabel } from '../providerLabels'
import type { DeliveryChannelLink, DeliveryChannelStatus } from '@/types/delivery'

interface DeliveryLivePanelProps {
  venueId: string
  channels: DeliveryChannelLink[]
}

const STATUS_VARIANT: Record<DeliveryChannelStatus, 'default' | 'secondary' | 'outline'> = {
  ACTIVE: 'default',
  PAUSED: 'secondary',
  PENDING: 'outline',
  DISABLED: 'outline',
}

const STATUS_LABEL_KEY: Record<DeliveryChannelStatus, string> = {
  ACTIVE: 'live.statusActive',
  PAUSED: 'live.statusPaused',
  PENDING: 'live.statusPending',
  DISABLED: 'live.statusDisabled',
}

/**
 * LIVE state: ≥1 `DeliveryChannelLink` ACTIVE. Per design spec §5.3: (a) today's stats strip per
 * channel, (b) one card per linked channel with pause/resume control, (c) a link into the
 * existing Orders view — reusing that table, NOT rebuilding it (Orders has no `source` filter
 * param yet, so this links plainly to `/orders`; wiring a real filter is a fast-follow — see
 * task-6 report).
 */
export function DeliveryLivePanel({ venueId, channels }: DeliveryLivePanelProps) {
  const { t } = useTranslation('delivery')
  const { can } = useAccess()
  // Pause/resume is `delivery-channels:manage` (OWNER/ADMIN — MANAGER reaches this panel via `:read`
  // but the backend 403s the pause). Without it the Switch renders disabled: the ACTIVE/PAUSED badge
  // still reads the status, but the control can't be operated (no dead 403 button).
  const canManage = can('delivery-channels:manage')
  const { fullBasePath } = useCurrentVenue()
  const { formatDateTime } = useVenueDateTime()
  const { toast } = useToast()
  const queryClient = useQueryClient()
  // Se guarda el canal ENTERO, no el id: el modal necesita su `config` actual para pintar el
  // horario y el margen que ya tiene. Guardar sólo el id obligaría a buscarlo de nuevo.
  // Se guarda el id, no el canal: el diálogo debe ver el canal VIGENTE de la lista (si otra persona cambió su impresión
  // desde Impresoras → Delivery, una copia tomada al abrir mostraría lo viejo y lo guardaría encima; Codex c1 #2).
  const [ajustesDeId, setAjustesDeId] = useState<string | null>(null)
  const ajustesDe = ajustesDeId ? (channels.find(c => c.id === ajustesDeId) ?? null) : null

  const summaryQuery = useQuery({
    queryKey: ['deliverySummary', venueId],
    queryFn: () => getDeliverySummary(venueId),
    enabled: !!venueId,
    staleTime: 60_000,
  })
  const { data: summary, isLoading: summaryLoading } = summaryQuery

  const pauseMutation = useMutation({
    mutationFn: ({ linkId, paused }: { linkId: string; paused: boolean }) => pauseChannel(venueId, linkId, paused),
    onSuccess: (_data, variables) => {
      // Matches useDeliveryStatus's exact queryKey so the channel cards + LIVE/PENDING gate refresh.
      queryClient.invalidateQueries({ queryKey: ['deliveryChannels', venueId] })
      toast({ title: variables.paused ? t('live.pauseToastSuccess') : t('live.resumeToastSuccess') })
    },
    onError: (err: any) => {
      toast({
        title: t('live.pauseToastError'),
        description: err?.response?.data?.message ?? err?.message ?? '',
        variant: 'destructive',
      })
    },
  })

  const modeMutation = useMutation({
    mutationFn: ({ linkId, orderAcceptanceMode }: { linkId: string; orderAcceptanceMode: 'AUTO' | 'MANUAL' }) =>
      updateChannel(venueId, linkId, { orderAcceptanceMode }),
    onSuccess: () => {
      // Same queryKey as pauseMutation — keeps the card's displayed mode in sync with the server.
      queryClient.invalidateQueries({ queryKey: ['deliveryChannels', venueId] })
      toast({ title: t('live.modeToastSuccess') })
    },
    onError: (err: any) => {
      toast({
        title: t('live.modeToastError'),
        description: err?.response?.data?.message ?? err?.message ?? '',
        variant: 'destructive',
      })
    },
  })

  return (
    <div className="space-y-6">
      {/* (a) Today's stats strip, per channel */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('live.statsTitle')}</CardTitle>
          {/* hz:117e7d39:D6: «Hoy» de delivery es el día de negocio del SERVIDOR (de 4:00 a. m. a 4:00 a. m.) */}
          <LeyendaDelCorte />
        </CardHeader>
        <CardContent>
          {summary !== undefined && <AvisoDeCarga query={summaryQuery} hayDatos />}
          {summaryLoading ? (
            <div className="flex items-center justify-center py-6">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : summary === undefined && falloDeCarga(summaryQuery) ? (
            // Distinguish a failed fetch from a genuine "no orders yet" — otherwise a transient
            // summary error would masquerade as zero delivery activity (Minor #1, task-6 review).
            <div className="flex flex-wrap items-center gap-3">
              <p className="text-sm text-destructive">{t('live.statsError')}</p>
              <BotonReintentar query={summaryQuery} />
            </div>
          ) : !summary?.channels.length ? (
            <p className="text-sm text-muted-foreground">{t('live.statsEmpty')}</p>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {summary.channels.map(row => (
                <div key={row.channel} className="rounded-xl border border-input p-4">
                  <p className="text-sm font-medium text-muted-foreground">{providerLabel(row.channel)}</p>
                  <p className="mt-1 text-2xl font-bold tabular-nums">{Currency(row.totalPesos)}</p>
                  <p className="text-xs text-muted-foreground">
                    {row.orders} {t('live.ordersLabel')}
                  </p>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* (b) One card per linked channel, with pause/resume control */}
      <div>
        <h3 className="mb-3 text-base font-semibold">{t('live.channelsTitle')}</h3>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {channels.map(channel => {
            const isTogglable = channel.status === 'ACTIVE' || channel.status === 'PAUSED'
            const isMutatingThis = pauseMutation.isPending && pauseMutation.variables?.linkId === channel.id
            // D11 (27-oct): la tienda se cerró desde el portal del proveedor (nota D4 del SERVIDOR). Sin esto sólo se leía
            // «Pausado», sin el porqué ni que «Reanudar» la vuelve a abrir allá.
            const desde = channel.config?.cerradaEnElProveedor?.desde
            const cerradaDesde = isTogglable && typeof desde === 'string' ? desde : null
            const aviso = { proveedor: providerLabel(channel.provider), fecha: cerradaDesde ? formatDateTime(cerradaDesde) : '' }
            return (
              <Card key={channel.id}>
                <CardContent className="space-y-3 p-5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-medium">{providerLabel(channel.provider)}</p>
                      {/* Rappi fase 3: con varias tiendas, cada tarjeta dice cuál es (pausar, ajustes y desconectar son por tienda). */}
                      {channel.provider === 'RAPPI' && (
                        <p className="truncate text-xs text-muted-foreground">{channel.externalAccountId || channel.externalLocationId}</p>
                      )}
                    </div>
                    <Badge variant={STATUS_VARIANT[channel.status]}>{t(STATUS_LABEL_KEY[channel.status])}</Badge>
                  </div>

                  {cerradaDesde && (
                    <p className="text-xs text-muted-foreground" role="status">
                      {channel.status === 'PAUSED' ? t('live.closedByProviderPaused', aviso) : t('live.closedByProviderActive', aviso)}
                    </p>
                  )}

                  <div className="space-y-1 text-xs text-muted-foreground">
                    <p>
                      {t('live.lastSync')}: {channel.lastMenuSyncAt ? formatDateTime(channel.lastMenuSyncAt) : t('live.lastSyncNever')}
                    </p>
                  </div>

                  {/* Dos señales que hasta ahora sólo vivían en el log o en la base, y que
                      son justo las que el dueño necesita ver ANTES de que le cueste dinero. */}
                  <div className="flex flex-wrap items-center gap-2">
                    {/* Un menú que nunca se logró publicar deja al proveedor vendiendo otra
                        carta —o ninguna— y nadie se entera hasta que un cliente se queja.
                        Sólo se muestra cuando hay algo que decir: un canal al día no necesita
                        una etiqueta que felicitar. */}
                    {channel.menuSyncStatus === 'NUNCA_PUBLICADO' && (
                      <Badge variant="destructive" className="gap-1 text-[11px]">
                        <AlertTriangle className="h-3 w-3" />
                        {t('live.menuNeverPublished')}
                      </Badge>
                    )}
                    {channel.menuSyncStatus === 'MANUAL' && (
                      <Badge variant="outline" className="text-[11px]">
                        {t('live.menuManual')}
                      </Badge>
                    )}

                    {/* 🔴 La tasa de inyección: el número con el que el proveedor decide
                        REVOCAR el acceso. Se pinta SÓLO fuera de lo normal — un 100% no
                        necesita adorno, y una etiqueta permanente se vuelve invisible justo
                        cuando cambia a rojo. `SIN_DATOS` no se muestra: aún no hay pedidos,
                        y un 0% ahí sería una alarma falsa. */}
                    {channel.injectionRate && (channel.injectionRate.estado === 'CRITICO' || channel.injectionRate.estado === 'ALERTA') && (
                      <Badge
                        variant={channel.injectionRate.estado === 'CRITICO' ? 'destructive' : 'secondary'}
                        className="gap-1 text-[11px]"
                        title={t('live.injectionTooltip', {
                          aceptados: channel.injectionRate.aceptados,
                          recibidos: channel.injectionRate.recibidos,
                        })}
                      >
                        <AlertTriangle className="h-3 w-3" />
                        {t('live.injectionRate', { pct: channel.injectionRate.porcentaje })}
                      </Badge>
                    )}
                  </div>

                  {/* Acceptance mode (AUTO/MANUAL) — editable via updateChannel. Gated by
                      delivery-channels:manage the same way as the pause Switch below: always
                      rendered, `disabled` (not hidden) without the permission. */}
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-muted-foreground">{t('live.modeLabel')}</span>
                    <div className="flex items-center gap-1 rounded-lg border border-input p-0.5">
                      {(['AUTO', 'MANUAL'] as const).map(mode => {
                        const isActive = channel.orderAcceptanceMode === mode
                        const isMutatingThisMode = modeMutation.isPending && modeMutation.variables?.linkId === channel.id
                        return (
                          <Button
                            key={mode}
                            type="button"
                            size="sm"
                            variant="ghost"
                            aria-pressed={isActive}
                            disabled={isMutatingThisMode || !canManage}
                            className={cn('h-6 px-2 text-[11px]', isActive && 'bg-primary text-primary-foreground hover:bg-primary/90')}
                            onClick={() => !isActive && modeMutation.mutate({ linkId: channel.id, orderAcceptanceMode: mode })}
                          >
                            {mode === 'AUTO' ? t('live.modeAuto') : t('live.modeManual')}
                          </Button>
                        )
                      })}
                    </div>
                  </div>

                  {/* Horario y margen — hasta hoy sólo se podían poner con un UPDATE en
                      Postgres. Sin horario entran pedidos de madrugada que nadie cocina (y
                      cada rechazo cuenta contra la tasa de inyección); sin margen se publica
                      el precio de mostrador y el comercio pierde en cada pedido, porque el
                      marketplace se queda ~30%. Mismo candado que el resto: se RENDERIZA
                      siempre y se deshabilita sin permiso, nunca se esconde. */}
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    data-tour="delivery-channel-settings-btn"
                    disabled={!canManage}
                    className="w-full cursor-pointer gap-1.5 text-xs"
                    onClick={() => setAjustesDeId(channel.id)}
                  >
                    <Settings2 className="h-3.5 w-3.5" />
                    {t('live.settingsAction')}
                  </Button>

                  {/* Rappi fase 3: desconectar / reconectar esta tienda, aquí mismo (la sección de arriba sólo conecta otra). */}
                  {channel.provider === 'RAPPI' && <RappiStoreActions venueId={venueId} channel={channel} />}

                  {isTogglable && (
                    <div className="flex items-center justify-between border-t border-input pt-3">
                      {/* D98: etiqueta fija que dice lo que significa ENCENDIDO. «Pausar» junto a un interruptor prendido se leía «pausa: prendida». */}
                      <span className="text-sm" id={`delivery-recibir-${channel.id}`}>
                        {t('live.receiveOrders')}
                      </span>
                      <Switch
                        aria-labelledby={`delivery-recibir-${channel.id}`}
                        checked={channel.status === 'ACTIVE'}
                        disabled={isMutatingThis || !canManage}
                        onCheckedChange={checked => pauseMutation.mutate({ linkId: channel.id, paused: !checked })}
                      />
                    </div>
                  )}
                </CardContent>
              </Card>
            )
          })}
        </div>
      </div>

      {ajustesDe && <ChannelSettingsDialog open onClose={() => setAjustesDeId(null)} venueId={venueId} channel={ajustesDe} />}

      {/* (c) Link into the EXISTING Orders view — reused, not rebuilt. */}
      <Link to={`${fullBasePath}/orders`} className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline">
        {t('live.viewOrders')}
        <ArrowRight className="h-4 w-4" />
      </Link>
    </div>
  )
}
