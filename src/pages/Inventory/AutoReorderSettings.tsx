import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { useToast } from '@/hooks/use-toast'
import { useVerCostos } from '@/hooks/use-ver-costos'
import { NoVeCostos } from '@/pages/Inventory/components/NoVeCostos'
import { useNavigate } from 'react-router-dom'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useAccess } from '@/hooks/use-access'
import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { FeatureGate } from '@/components/billing/FeatureGate'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { CampoNumero } from './PurchaseOrders/components/CampoNumero'
import { Button } from '@/components/ui/button'
import { LoadingButton } from '@/components/ui/loading-button'
import { Badge } from '@/components/ui/badge'
import {
  getAutoReorderSettings,
  updateAutoReorderSettings,
  runAutoReorderNow,
  type AutoReorderConfig,
  type AutoReorderSettingsResponse,
  type ReorderUrgency,
} from '@/services/inventory.service'
import { isPendingAutoReorder, type PurchaseOrder } from '@/services/purchaseOrder.service'
import { useCandado } from '@/lib/llaveDeEnvio'
import { esRespuestaDudosa } from '@/lib/respuestaDudosa'
import { Currency } from '@/utils/currency'

const URGENCIES: ReorderUrgency[] = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']

/** Lo capturado que todavía no es lo guardado. */
const sinGuardar = (cambios: Partial<AutoReorderConfig>, guardado?: AutoReorderConfig): Partial<AutoReorderConfig> =>
  Object.fromEntries(Object.entries(cambios).filter(([k, v]) => (guardado?.[k as keyof AutoReorderConfig] ?? null) !== (v ?? null)))

export default function AutoReorderSettings() {
  const { t } = useTranslation('inventory')
  const { toast } = useToast()
  const navigate = useNavigate()
  const { venueId, fullBasePath } = useCurrentVenue()
  const qc = useQueryClient()
  // D56: guardar y ejecutar piden `inventory:update` en el SERVIDOR; sin él la configuración sólo se ve.
  const { can } = useAccess()
  const veCostos = useVerCostos()
  const puedeEditar = can('inventory:update')
  const settingsKey = ['autoReorderSettings', venueId]

  const settingsQuery = useQuery({
    queryKey: settingsKey,
    queryFn: () => getAutoReorderSettings(venueId!),
    enabled: !!venueId && veCostos,
  })
  const { data, isLoading } = settingsQuery

  const [changes, setChanges] = useState<Partial<AutoReorderConfig>>({})
  const config = { ...data?.config, ...changes }
  // D56: pendiente es lo que difiere de lo guardado.
  const hasChanges = Object.keys(sinGuardar(changes, data?.config)).length > 0

  // D43: un tope que no se pudo leer (NaN) no se guarda; vacío es «Sin tope». Cero o negativo los rechaza el SERVIDOR.
  const topeLegible = config.dailyCapMxn == null || config.dailyCapMxn > 0

  // False only when the backend explicitly reports no delivery address (default true while loading).
  const hasDeliveryAddress = data?.hasDeliveryAddress !== false

  // D56: un doble clic llega antes de que el botón se apague.
  const guardarUnaVez = useCandado()
  const ejecutarUnaVez = useCandado()

  const releer = () => {
    void qc.invalidateQueries({ queryKey: settingsKey })
    void qc.invalidateQueries({
      queryKey: ['purchase-order', venueId],
      predicate: ({ queryKey }) => isPendingAutoReorder(qc.getQueryData<{ data: PurchaseOrder }>(queryKey)?.data),
    })
  }

  const saveMut = useMutation({
    mutationFn: (submitted: Partial<AutoReorderConfig>) => updateAutoReorderSettings(venueId!, submitted),
    networkMode: 'always',
    retry: false,
    onSuccess: () => releer(),
    onError: (err: any) => {
      // D56: sin respuesta o con un 5xx el cambio pudo quedar. No se afirma que falló ni se adivina cuál quedó: lo mandado se
      // tira, lo leído antes deja de valer (hasta releer no hay botones, ni «Ejecutar ahora») y se ve lo guardado.
      if (isAxiosError(err) && esRespuestaDudosa(err)) {
        setChanges({})
        void qc.resetQueries({ queryKey: settingsKey })
        releer()
        toast({ title: t('autoReorder.saveUnconfirmed'), variant: 'destructive' })
        return
      }
      toast({ title: err?.response?.data?.message ?? t('autoReorder.saveError'), variant: 'destructive' })
    },
  })

  const runMut = useMutation({
    mutationFn: () => runAutoReorderNow(venueId!),
    networkMode: 'always',
    retry: false,
    // La lista «Esto se re-ordenaría hoy» ya no vale: lo recién pedido sale como pedido.
    onSettled: () => releer(),
    onSuccess: r => {
      void qc.invalidateQueries({ queryKey: ['purchase-orders', venueId] })
      // D46: lo que no se pidió porque el pedido a su proveedor queda bajo su mínimo se dice, para que no se dé por pedido.
      // Y lo que dejó fuera el tope del día (Codex r3 #2: con orden mínima el pedido entra completo o no entra, y antes no se decía).
      const bajoElMinimo = r.result.skippedBajoElMinimo ?? 0
      const fueraDelTope = r.result.skippedCap ?? 0
      const avisos = [
        bajoElMinimo > 0 && t('autoReorder.runNowBelowMinimum', { count: bajoElMinimo }),
        fueraDelTope > 0 && t('autoReorder.runNowOverCap', { count: fueraDelTope }),
      ].filter(Boolean)
      toast({
        title: t('autoReorder.runNowDone', { count: r.result.ordersCreated }),
        description: avisos.length ? avisos.join(' ') : undefined,
      })
    },
    onError: error => {
      const response = isAxiosError<{ code?: string; message?: string }>(error) ? error.response?.data : undefined
      // D56: sin respuesta o con un 5xx la corrida pudo quedar. No se afirma que falló: se relee la lista.
      if (isAxiosError(error) && esRespuestaDudosa(error)) {
        void qc.invalidateQueries({ queryKey: ['purchase-orders', venueId] })
        toast({ title: t('autoReorder.runNowUnconfirmed'), variant: 'destructive' })
        return
      }
      const fallback = error instanceof Error && error.message === 'Offline' ? 'autoReorder.runNowError' : 'autoReorder.runNowFailed'
      const title = response?.code === 'AUTO_REORDER_BUSY' ? t('autoReorder.runNowBusy') : (response?.message ?? t(fallback))
      toast({ title, variant: 'destructive' })
    },
  })

  if (!veCostos) return <NoVeCostos />

  if (data === undefined) {
    return (
      <FeatureGate feature="AUTO_REORDER">
        <div className="mx-auto max-w-2xl space-y-6 p-4">
          <AvisoDeCarga query={settingsQuery} hayDatos={false} />
          {isLoading && <Skeleton className="h-64 w-full rounded-2xl" />}
        </div>
      </FeatureGate>
    )
  }

  return (
    <FeatureGate feature="AUTO_REORDER">
      <div className="mx-auto max-w-2xl space-y-6 p-4">
        <AvisoDeCarga query={settingsQuery} hayDatos />
        <div>
          <h2 className="text-xl font-semibold text-foreground">{t('autoReorder.title')}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{t('autoReorder.subtitle')}</p>
        </div>

        {data && !hasDeliveryAddress && (
          <div className="flex items-start justify-between gap-4 rounded-2xl border border-amber-400/40 bg-amber-400/10 p-4">
            <div>
              <p className="text-sm font-medium text-foreground">{t('autoReorder.noAddressTitle')}</p>
              <p className="mt-1 text-xs text-muted-foreground">{t('autoReorder.noAddressHelp')}</p>
            </div>
            <Button variant="outline" className="shrink-0 cursor-pointer" onClick={() => navigate(`${fullBasePath}/settings`)}>
              {t('autoReorder.addAddress')}
            </Button>
          </div>
        )}

        <fieldset disabled={saveMut.isPending || !puedeEditar} className="min-w-0 space-y-4 rounded-2xl border border-input bg-card p-6">
          <label className="flex items-start justify-between gap-4">
            <span>
              <span className="block text-sm font-medium text-foreground">{t('autoReorder.enable')}</span>
              <span className="mt-1 block text-xs text-muted-foreground">{t('autoReorder.enableHelp')}</span>
            </span>
            <Switch
              data-tour="auto-reorder-toggle"
              checked={config.enabled}
              onCheckedChange={enabled => setChanges(prev => ({ ...prev, enabled }))}
              disabled={!puedeEditar || !hasDeliveryAddress}
            />
          </label>

          <div>
            <label className="block text-sm font-medium text-foreground">{t('autoReorder.dailyCap')}</label>
            {/* D43: «1,500» ya no se vuelve «Sin tope» ni 1.5 en silencio; lo que no se puede leer no se guarda. */}
            <CampoNumero
              vacioEsNulo
              error={
                topeLegible
                  ? undefined
                  : t(Number.isFinite(config.dailyCapMxn) ? 'autoReorder.dailyCapPositive' : 'purchaseOrders:validation.unreadableNumber')
              }
              maxDecimales={2}
              className="mt-1 h-12 text-base"
              value={config.dailyCapMxn}
              onChange={dailyCapMxn => setChanges(prev => ({ ...prev, dailyCapMxn }))}
            />
            <p className="mt-1 text-xs text-muted-foreground">{t('autoReorder.dailyCapHelp')}</p>
          </div>

          <div>
            <label className="block text-sm font-medium text-foreground">{t('autoReorder.minUrgency')}</label>
            <div className="mt-2 flex gap-2">
              {URGENCIES.map(u => (
                <Button
                  key={u}
                  type="button"
                  variant={config.minUrgency === u ? 'default' : 'outline'}
                  className="cursor-pointer rounded-full"
                  onClick={() => setChanges(prev => ({ ...prev, minUrgency: u }))}
                >
                  {t(`autoReorder.urgency.${u}`)}
                </Button>
              ))}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">{t('autoReorder.minUrgencyHelp')}</p>
          </div>

          {puedeEditar && (
            <div className="flex gap-3 pt-2">
              <Button
                className="cursor-pointer"
                disabled={saveMut.isPending || !hasChanges || !topeLegible}
                onClick={() =>
                  void guardarUnaVez(() =>
                    saveMut.mutateAsync(changes, {
                      onSuccess: saved => {
                        qc.setQueryData<AutoReorderSettingsResponse>(
                          settingsKey,
                          current => current && { ...current, config: saved.config },
                        )
                        setChanges({})
                        toast({ title: t('autoReorder.saved') })
                      },
                    }),
                  ).catch(() => undefined)
                }
              >
                {saveMut.isPending ? t('common:saving') : t('autoReorder.save')}
              </Button>
              <LoadingButton
                variant="outline"
                className="cursor-pointer"
                isLoading={runMut.isPending}
                disabled={!config.enabled || hasChanges}
                onClick={() => void ejecutarUnaVez(() => runMut.mutateAsync()).catch(() => undefined)}
              >
                {runMut.isPending ? t('autoReorder.running') : t('autoReorder.runNow')}
              </LoadingButton>
            </div>
          )}
          {/* La corrida usa lo GUARDADO: con cambios a medias se ejecutaría con el tope de antes. */}
          {hasChanges && config.enabled && <p className="text-xs text-muted-foreground">{t('autoReorder.runNowSaveFirst')}</p>}
        </fieldset>

        <div className="rounded-2xl border border-input bg-card p-6">
          <h3 className="text-sm font-semibold text-foreground">{t('autoReorder.previewTitle')}</h3>
          {data.config?.enabled === false && !!data.preview?.items.length && (
            <p className="mt-1 text-xs text-muted-foreground">{t('autoReorder.previewDisabled')}</p>
          )}
          {isLoading ? null : !data?.preview.items.length ? (
            <p className="mt-2 text-sm text-muted-foreground">{t('autoReorder.previewEmpty')}</p>
          ) : (
            <ul className="mt-3 space-y-2">
              {data.preview.items.map((it, i) => (
                <li key={i} className="text-sm">
                  <div className="flex items-center justify-between">
                    <span className="text-foreground">{it.name}</span>
                    <span className="flex items-center gap-2 text-muted-foreground">
                      <Badge variant="outline">{t(`autoReorder.urgency.${it.urgency}`)}</Badge>
                      {/* Espacios que no se parten: en celular «— · 30» queda en un renglón. */}
                      {it.supplier ?? '—'}
                      {'\u00a0·\u00a0'}
                      {it.suggestedQuantity}
                    </span>
                  </div>
                  {it.belowSupplierMinimum && (
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {t('autoReorder.belowSupplierMinimum', {
                        supplier: it.belowSupplierMinimum.supplier,
                        missing: Currency(it.belowSupplierMinimum.missing),
                      })}
                    </p>
                  )}
                  {it.skippedReason && it.skippedReason !== 'BELOW_MINIMUM' && (
                    <p className="mt-0.5 text-xs text-muted-foreground">{t(`autoReorder.skipped.${it.skippedReason}`)}</p>
                  )}
                </li>
              ))}
            </ul>
          )}
          {!!data.preview?.items && data.preview.totalSuggestions > data.preview.items.length && (
            <p className="mt-3 text-xs text-muted-foreground">
              {t('autoReorder.previewMore', { count: data.preview.totalSuggestions - data.preview.items.length })}
            </p>
          )}
        </div>
      </div>
    </FeatureGate>
  )
}
