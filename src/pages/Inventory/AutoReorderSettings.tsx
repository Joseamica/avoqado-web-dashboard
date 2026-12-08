import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useToast } from '@/hooks/use-toast'
import { useNavigate } from 'react-router-dom'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { FeatureGate } from '@/components/billing/FeatureGate'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { CampoNumero } from './PurchaseOrders/components/CampoNumero'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  getAutoReorderSettings,
  updateAutoReorderSettings,
  runAutoReorderNow,
  type AutoReorderConfig,
  type AutoReorderSettingsResponse,
  type ReorderUrgency,
} from '@/services/inventory.service'

const URGENCIES: ReorderUrgency[] = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']

export default function AutoReorderSettings() {
  const { t } = useTranslation('inventory')
  const { toast } = useToast()
  const navigate = useNavigate()
  const { venueId, fullBasePath } = useCurrentVenue()
  const qc = useQueryClient()
  const settingsKey = ['autoReorderSettings', venueId]
  const saveKey = ['saveAutoReorderSettings', venueId]

  const settingsQuery = useQuery({
    queryKey: settingsKey,
    queryFn: () => getAutoReorderSettings(venueId!),
    enabled: !!venueId,
  })
  const { data, isLoading } = settingsQuery

  const [enabled, setEnabled] = useState<boolean | undefined>(undefined)
  const [cap, setCap] = useState<number | null | undefined>(undefined)
  const [minUrgency, setMinUrgency] = useState<ReorderUrgency | undefined>(undefined)

  const config: AutoReorderConfig = useMemo(
    () => ({
      enabled: enabled ?? data?.config.enabled ?? false,
      dailyCapMxn: cap !== undefined ? cap : (data?.config.dailyCapMxn ?? null),
      minUrgency: minUrgency ?? data?.config.minUrgency ?? 'LOW',
    }),
    [enabled, cap, minUrgency, data],
  )

  // D43: un tope que no se pudo leer (NaN) o negativo no se guarda; vacío es «Sin tope».
  const topeLegible = config.dailyCapMxn == null || (Number.isFinite(config.dailyCapMxn) && config.dailyCapMxn >= 0)

  // False only when the backend explicitly reports no delivery address (default true while loading).
  const hasDeliveryAddress = data?.hasDeliveryAddress !== false

  const saveMut = useMutation({
    mutationKey: saveKey,
    mutationFn: (submitted: AutoReorderConfig) => updateAutoReorderSettings(venueId!, submitted),
    networkMode: 'always',
    retry: false,
    onSuccess: (saved, submitted) => {
      // El orden de los intentos en la caché sobrevive a salir y volver a esta pantalla.
      const latest = qc.getMutationCache().findAll({ mutationKey: saveKey, exact: true }).pop()
      if (latest?.state.variables === submitted) {
        qc.setQueryData<AutoReorderSettingsResponse>(settingsKey, current => current && { ...current, config: saved.config })
        toast({ title: t('autoReorder.saved') })
      }
      void qc.invalidateQueries({ queryKey: settingsKey })
    },
    onError: (err: any) => {
      toast({ title: err?.response?.data?.message ?? t('autoReorder.saveError'), variant: 'destructive' })
    },
  })

  const runMut = useMutation({
    mutationFn: () => runAutoReorderNow(venueId!),
    networkMode: 'always',
    retry: false,
    onSuccess: r => toast({ title: t('autoReorder.runNowDone', { orders: r.result.ordersCreated, emails: r.result.emailsSent }) }),
    onError: (err: any) => {
      toast({ title: err?.response?.data?.message ?? t('autoReorder.runNowError'), variant: 'destructive' })
    },
  })

  // Sin la lectura, guardar apagaría el reabasto y borraría el tope diario y la urgencia: el SERVIDOR reemplaza la configuración.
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

        <fieldset disabled={saveMut.isPending} className="min-w-0 space-y-4 rounded-2xl border border-input bg-card p-6">
          <label className="flex items-start justify-between gap-4">
            <span>
              <span className="block text-sm font-medium text-foreground">{t('autoReorder.enable')}</span>
              <span className="mt-1 block text-xs text-muted-foreground">{t('autoReorder.enableHelp')}</span>
            </span>
            <Switch data-tour="auto-reorder-toggle" checked={config.enabled} onCheckedChange={setEnabled} disabled={!hasDeliveryAddress} />
          </label>

          <div>
            <label className="block text-sm font-medium text-foreground">{t('autoReorder.dailyCap')}</label>
            {/* D43: «1,500» ya no se vuelve «Sin tope» ni 1.5 en silencio; lo que no se puede leer no se guarda. */}
            <CampoNumero
              vacioEsNulo
              error={!topeLegible ? t('purchaseOrders:validation.unreadableNumber') : undefined}
              maxDecimales={2}
              className="mt-1 h-12 text-base"
              value={config.dailyCapMxn}
              onChange={setCap}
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
                  onClick={() => setMinUrgency(u)}
                >
                  {t(`autoReorder.urgency.${u}`)}
                </Button>
              ))}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">{t('autoReorder.minUrgencyHelp')}</p>
          </div>

          <div className="flex gap-3 pt-2">
            <Button
              className="cursor-pointer"
              disabled={saveMut.isPending || !topeLegible}
              onClick={() =>
                saveMut.mutate(
                  { ...config },
                  {
                    onSuccess: () => {
                      setEnabled(undefined)
                      setCap(undefined)
                      setMinUrgency(undefined)
                    },
                  },
                )
              }
            >
              {t('autoReorder.save')}
            </Button>
            <Button
              variant="outline"
              className="cursor-pointer"
              disabled={runMut.isPending || !config.enabled}
              onClick={() => runMut.mutate()}
            >
              {t('autoReorder.runNow')}
            </Button>
          </div>
        </fieldset>

        <div className="rounded-2xl border border-input bg-card p-6">
          <h3 className="text-sm font-semibold text-foreground">{t('autoReorder.previewTitle')}</h3>
          {isLoading ? null : !data?.preview.items.length ? (
            <p className="mt-2 text-sm text-muted-foreground">{t('autoReorder.previewEmpty')}</p>
          ) : (
            <ul className="mt-3 space-y-2">
              {data.preview.items.map((it, i) => (
                <li key={i} className="flex items-center justify-between text-sm">
                  <span className="text-foreground">{it.name}</span>
                  <span className="flex items-center gap-2 text-muted-foreground">
                    <Badge variant="outline">{t(`autoReorder.urgency.${it.urgency}`)}</Badge>
                    {it.supplier ?? '—'} · {it.suggestedQuantity}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </FeatureGate>
  )
}
