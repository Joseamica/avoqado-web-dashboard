import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { Boxes, Landmark, Plus, RefreshCw } from 'lucide-react'

import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Badge } from '@/components/ui/badge'
import { FullScreenModal } from '@/components/ui/full-screen-modal'
import { NoCerrarMientras } from '@/components/ui/no-cerrar-mientras'
import { AccountingErrorState } from '@/components/accounting/AccountingErrorState'
import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { falloDeCarga } from '@/lib/falloDeCarga'
import { FeatureGate } from '@/components/billing/FeatureGate'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useTierFeatureAccess } from '@/hooks/use-tier-feature-access'
import {
  useAssetTypes,
  useDisposeFixedAsset,
  useFixedAssets,
  useRegisterFixedAsset,
  useRunDepreciation,
  useUpdateFixedAsset,
} from '@/hooks/useFixedAssets'
import { useToast } from '@/hooks/use-toast'
import type { AssetTypeDef, FixedAssetView } from '@/services/fiscal/fixedAsset.service'
import { hoyFiscal, mesFiscal } from '@/lib/diasDeNegocio'
import { Currency } from '@/utils/currency'

const SAMPLE_TYPES: AssetTypeDef[] = [
  { key: 'EQUIPO_COMPUTO', label: 'Equipo de cómputo', annualRate: 0.3, satRef: 'LISR 34-VII', satAccountGroup: '156', moiCapCents: null },
  { key: 'EQUIPO_TRANSPORTE', label: 'Equipo de transporte', annualRate: 0.25, satRef: 'LISR 34-VI', satAccountGroup: '154', moiCapCents: 175_000_00 },
  { key: 'MOBILIARIO_OFICINA', label: 'Mobiliario y equipo de oficina', annualRate: 0.1, satRef: 'LISR 34-III', satAccountGroup: '155', moiCapCents: null },
]
const SAMPLE_ASSETS: FixedAssetView[] = [
  {
    id: 's1', organizationId: 'o', rfc: 'TESC900101AAA', venueId: 'v', description: 'Laptop del mostrador', assetType: 'EQUIPO_COMPUTO',
    assetTypeLabel: 'Equipo de cómputo', moiCents: 30_000_00, depreciableBaseCents: 30_000_00, annualRate: 0.3, acquisitionDate: '2026-03-15',
    inServiceDate: '2026-03-15', salvageValueCents: 0, status: 'ACTIVE', sourceExpenseId: null, createdAt: '2026-03-15T18:00:00Z',
  },
]

const parsePesos = (v: string): number | undefined => {
  if (v === '') return undefined
  const n = parseFloat(v)
  return Number.isNaN(n) ? undefined : n
}

function FixedAssetsInner() {
  const { t } = useTranslation('reports')
  const { venue, fullBasePath } = useCurrentVenue()
  const today = () => hoyFiscal(venue?.timezone)
  const { hasAccess } = useTierFeatureAccess('CFDI')
  const { toast } = useToast()

  const [period, setPeriod] = useState(() => mesFiscal(venue?.timezone))
  const [open, setOpen] = useState(false)

  const assetsQuery = useFixedAssets({ enabled: hasAccess })
  const typesQuery = useAssetTypes({ enabled: hasAccess })
  const register = useRegisterFixedAsset()
  const update = useUpdateFixedAsset()
  const depreciate = useRunDepreciation()
  const dispose = useDisposeFixedAsset()

  // Edición: el mismo formulario del registro, precargado. null = modo registrar.
  const [editTarget, setEditTarget] = useState<FixedAssetView | null>(null)

  // Baja de activo
  const [disposeTarget, setDisposeTarget] = useState<FixedAssetView | null>(null)
  const [disposeDate, setDisposeDate] = useState(today)
  const [disposePrice, setDisposePrice] = useState<number | undefined>(undefined)

  const openDispose = (a: FixedAssetView) => {
    setDisposeTarget(a)
    setDisposeDate(today())
    setDisposePrice(undefined)
  }
  const onDispose = () => {
    if (!disposeTarget) return
    dispose.mutate(
      { assetId: disposeTarget.id, disposalDate: disposeDate, proceedsCents: disposePrice != null ? Math.round(disposePrice * 100) : null },
      {
        onSuccess: r => {
          const gl = r.gainLossCents
          toast({ title: t(gl >= 0 ? 'fixedAssets.disposedGain' : 'fixedAssets.disposedLoss', { amount: Currency(Math.abs(gl), true) }) })
          setDisposeTarget(null)
        },
        onError: () => toast({ title: t('fixedAssets.disposeError'), variant: 'destructive' }),
      },
    )
  }

  const data = hasAccess ? assetsQuery.data : { needsFiscalSetup: false, assets: SAMPLE_ASSETS }
  const types = (hasAccess ? typesQuery.data : SAMPLE_TYPES) ?? []
  const needsFiscalSetup = hasAccess && assetsQuery.data?.needsFiscalSetup

  // Formulario de registro
  const [description, setDescription] = useState('')
  const [assetType, setAssetType] = useState('')
  const [monto, setMonto] = useState<number | undefined>(undefined)
  const [ratePct, setRatePct] = useState<number | undefined>(undefined)
  const [acquisitionDate, setAcquisitionDate] = useState(today)
  const [salvage, setSalvage] = useState<number | undefined>(undefined)
  const [inpc, setInpc] = useState<number | undefined>(undefined) // factor INPC (solo en edición)

  const resetForm = () => {
    setEditTarget(null)
    setDescription('')
    setAssetType('')
    setMonto(undefined)
    setRatePct(undefined)
    setAcquisitionDate(today())
    setSalvage(undefined)
    setInpc(undefined)
  }

  const openCreate = () => {
    resetForm()
    setOpen(true)
  }

  /** Abre el formulario precargado con los datos del activo (solo activos ACTIVOS). */
  const openEdit = (a: FixedAssetView) => {
    setEditTarget(a)
    setDescription(a.description)
    setAssetType(a.assetType)
    setMonto(a.moiCents / 100)
    setRatePct(Math.round(a.annualRate * 100 * 100) / 100)
    setAcquisitionDate(a.acquisitionDate)
    setSalvage(a.salvageValueCents > 0 ? a.salvageValueCents / 100 : undefined)
    setInpc(a.inpcFactor ?? undefined)
    setOpen(true)
  }

  const onPickType = (key: string) => {
    setAssetType(key)
    const def = types.find(x => x.key === key)
    if (def) setRatePct(Math.round(def.annualRate * 100 * 100) / 100) // default del catálogo, editable
  }

  const canSubmit = description.trim() !== '' && assetType !== '' && (monto ?? 0) > 0 && acquisitionDate !== ''

  const onSubmit = () => {
    if (!canSubmit) return
    const payload = {
      description: description.trim(),
      assetType,
      moiCents: Math.round((monto ?? 0) * 100),
      annualRate: ratePct != null ? ratePct / 100 : undefined,
      acquisitionDate,
      salvageValueCents: salvage != null ? Math.round(salvage * 100) : undefined,
    }
    if (editTarget) {
      update.mutate(
        { assetId: editTarget.id, ...payload, inpcFactor: inpc ?? null },
        {
          onSuccess: () => {
            toast({ title: t('fixedAssets.updated') })
            setOpen(false)
            resetForm()
          },
          onError: () => toast({ title: t('fixedAssets.updateError'), variant: 'destructive' }),
        },
      )
      return
    }
    register.mutate(payload, {
      onSuccess: () => {
        toast({ title: t('fixedAssets.registered') })
        setOpen(false)
        resetForm()
      },
      onError: () => toast({ title: t('fixedAssets.registerError'), variant: 'destructive' }),
    })
  }

  const onDepreciate = () => {
    depreciate.mutate(period, {
      onSuccess: r =>
        toast({ title: t('fixedAssets.depreciationDone', { count: r.assetsDepreciated, total: Currency(r.totalPeriodCents, true) }) }),
      onError: () => toast({ title: t('fixedAssets.depreciationError'), variant: 'destructive' }),
    })
  }

  const assets = useMemo(() => data?.assets ?? [], [data])

  return (
    <div className="p-4 space-y-5 bg-background">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-foreground">{t('fixedAssets.title')}</h1>
          <p className="text-sm text-muted-foreground">{t('fixedAssets.subtitle')}</p>
        </div>
        <div className="flex items-end gap-2">
          <div className="space-y-1">
            <label htmlFor="fa-period" className="block text-[10px] text-muted-foreground">
              {t('trialBalance.period')}
            </label>
            <Input id="fa-period" type="month" value={period} onChange={e => setPeriod(e.target.value)} className="h-10 w-40" />
          </div>
          <Button variant="outline" size="sm" className="h-10" disabled={!hasAccess || depreciate.isPending} onClick={onDepreciate}>
            <RefreshCw className={`mr-1.5 h-4 w-4 ${depreciate.isPending ? 'animate-spin' : ''}`} />
            {t('fixedAssets.runDepreciation')}
          </Button>
          <Button size="sm" className="h-10" disabled={!hasAccess} onClick={openCreate} data-tour="fixed-asset-new">
            <Plus className="mr-1.5 h-4 w-4" />
            {t('fixedAssets.register')}
          </Button>
        </div>
      </header>

      <div className="flex items-start gap-2 rounded-lg border border-input bg-muted/40 p-3 text-foreground">
        <Boxes className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
        <p className="text-xs">{t('fixedAssets.optInHint')}</p>
      </div>

      {assetsQuery.data !== undefined && <AvisoDeCarga query={assetsQuery} hayDatos />}

      {assetsQuery.data === undefined && hasAccess && !falloDeCarga(assetsQuery) ? (
        <Skeleton className="h-64 rounded-2xl" />
      ) : assetsQuery.data === undefined && hasAccess ? (
        <AccountingErrorState error={assetsQuery.error} onRetry={() => assetsQuery.refetch()} />
      ) : needsFiscalSetup ? (
        <Card className="border-input">
          <CardContent className="flex flex-col items-center gap-3 py-10 text-center">
            <Landmark className="h-8 w-8 text-muted-foreground" />
            <p className="text-sm font-medium text-foreground">{t('chartOfAccounts.needsFiscalSetupTitle')}</p>
            <p className="max-w-md text-sm text-muted-foreground">{t('chartOfAccounts.needsFiscalSetupBody')}</p>
            <Link to={`${fullBasePath}/cfdi/configuracion`}>
              <Button size="sm" variant="outline">
                {t('chartOfAccounts.goToFiscalConfig')}
              </Button>
            </Link>
          </CardContent>
        </Card>
      ) : assets.length === 0 ? (
        <Card className="border-input">
          <CardContent className="flex flex-col items-center gap-2 py-10 text-center">
            <Boxes className="h-8 w-8 text-muted-foreground" />
            <p className="text-sm font-medium text-foreground">{t('fixedAssets.emptyTitle')}</p>
            <p className="max-w-md text-sm text-muted-foreground">{t('fixedAssets.emptyBody')}</p>
          </CardContent>
        </Card>
      ) : (
        <Card className="border-input">
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-input text-left text-xs text-muted-foreground">
                    <th className="px-4 py-2.5 font-medium">{t('fixedAssets.colDescription')}</th>
                    <th className="px-4 py-2.5 font-medium">{t('fixedAssets.colType')}</th>
                    <th className="px-4 py-2.5 text-right font-medium">{t('fixedAssets.colMoi')}</th>
                    <th className="px-4 py-2.5 text-right font-medium">{t('fixedAssets.colBase')}</th>
                    <th className="px-4 py-2.5 text-right font-medium">{t('fixedAssets.colRate')}</th>
                    <th className="px-4 py-2.5 font-medium">{t('fixedAssets.colAcquisition')}</th>
                    <th className="px-4 py-2.5 font-medium">{t('fixedAssets.colStatus')}</th>
                    <th className="px-4 py-2.5" aria-label="acciones" />
                  </tr>
                </thead>
                <tbody>
                  {assets.map(a => (
                    <tr key={a.id} className="border-b border-input/50 last:border-0">
                      <td className="px-4 py-2.5 text-foreground">{a.description}</td>
                      <td className="px-4 py-2.5 text-muted-foreground">{a.assetTypeLabel}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-foreground">{Currency(a.moiCents, true)}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-foreground">{Currency(a.depreciableBaseCents, true)}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-muted-foreground">{(a.annualRate * 100).toFixed(1)}%</td>
                      <td className="px-4 py-2.5 text-muted-foreground">{a.acquisitionDate}</td>
                      <td className="px-4 py-2.5">
                        <Badge variant={a.status === 'ACTIVE' ? 'outline' : 'secondary'} className="text-[10px]">
                          {t(`fixedAssets.status.${a.status}`, { defaultValue: a.status })}
                        </Badge>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        {a.status === 'ACTIVE' && hasAccess && (
                          <div className="flex justify-end gap-1">
                            <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => openEdit(a)} data-tour="fixed-asset-edit">
                              {t('fixedAssets.edit')}
                            </Button>
                            <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => openDispose(a)}>
                              {t('fixedAssets.dispose')}
                            </Button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      <p className="text-xs text-muted-foreground">{t('fixedAssets.disclosure')}</p>

      <FullScreenModal
        open={open}
        onClose={() => setOpen(false)}
        title={editTarget ? t('fixedAssets.edit') : t('fixedAssets.register')}
        subtitle={editTarget ? t('fixedAssets.editSubtitle') : t('fixedAssets.registerSubtitle')}
        contentClassName="bg-muted/30"
        actions={
          <Button size="sm" disabled={!canSubmit || register.isPending || update.isPending} onClick={onSubmit}>
            {register.isPending || update.isPending ? t('fixedAssets.saving') : editTarget ? t('fixedAssets.saveChanges') : t('fixedAssets.save')}
          </Button>
        }
      >
        <NoCerrarMientras guarda={register.isPending || update.isPending} />
        <div className="mx-auto max-w-xl space-y-4 p-4">
          <div className="space-y-1">
            <label htmlFor="fa-desc" className="block text-xs text-muted-foreground">
              {t('fixedAssets.colDescription')}
            </label>
            <Input
              id="fa-desc"
              value={description}
              onChange={e => setDescription(e.target.value)}
              placeholder={t('fixedAssets.descriptionPlaceholder')}
              className="h-12 text-base"
              maxLength={200}
              data-tour="fixed-asset-desc"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="fa-type" className="block text-xs text-muted-foreground">
              {t('fixedAssets.colType')}
            </label>
            <select
              id="fa-type"
              value={assetType}
              onChange={e => onPickType(e.target.value)}
              className="h-12 w-full rounded-md border border-input bg-transparent px-3 text-base text-foreground"
            >
              <option value="">{t('fixedAssets.pickType')}</option>
              {types.map(x => (
                <option key={x.key} value={x.key}>
                  {x.label} — {(x.annualRate * 100).toFixed(0)}%
                </option>
              ))}
            </select>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1">
              <label htmlFor="fa-monto" className="block text-xs text-muted-foreground">
                {t('fixedAssets.moiLabel')}
              </label>
              <Input
                id="fa-monto"
                type="number"
                inputMode="decimal"
                min={0}
                step="0.01"
                placeholder="0.00"
                value={monto ?? ''}
                onChange={e => setMonto(parsePesos(e.target.value))}
                className="h-12 text-base"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="fa-rate" className="block text-xs text-muted-foreground">
                {t('fixedAssets.rateLabel')}
              </label>
              <Input
                id="fa-rate"
                type="number"
                inputMode="decimal"
                min={0}
                max={100}
                step="0.01"
                placeholder="30"
                value={ratePct ?? ''}
                onChange={e => setRatePct(parsePesos(e.target.value))}
                className="h-12 text-base"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1">
              <label htmlFor="fa-acq" className="block text-xs text-muted-foreground">
                {t('fixedAssets.acquisitionLabel')}
              </label>
              <Input id="fa-acq" type="date" value={acquisitionDate} onChange={e => setAcquisitionDate(e.target.value)} className="h-12 text-base" />
            </div>
            <div className="space-y-1">
              <label htmlFor="fa-salvage" className="block text-xs text-muted-foreground">
                {t('fixedAssets.salvageLabel')}
              </label>
              <Input
                id="fa-salvage"
                type="number"
                inputMode="decimal"
                min={0}
                step="0.01"
                placeholder="0.00"
                value={salvage ?? ''}
                onChange={e => setSalvage(parsePesos(e.target.value))}
                className="h-12 text-base"
              />
            </div>
          </div>

          {editTarget && (
            <div className="space-y-1">
              <label htmlFor="fa-inpc" className="block text-xs text-muted-foreground">
                {t('fixedAssets.inpcLabel')}
              </label>
              <Input
                id="fa-inpc"
                type="number"
                inputMode="decimal"
                min={0}
                step="0.0001"
                placeholder="1.0000"
                value={inpc ?? ''}
                onChange={e => setInpc(parsePesos(e.target.value))}
                className="h-12 text-base"
              />
              <p className="text-xs text-muted-foreground">{t('fixedAssets.inpcHint')}</p>
            </div>
          )}

          <p className="text-xs text-muted-foreground">{t('fixedAssets.formHint')}</p>
        </div>
      </FullScreenModal>

      <FullScreenModal
        open={disposeTarget !== null}
        onClose={() => setDisposeTarget(null)}
        title={t('fixedAssets.dispose')}
        subtitle={disposeTarget?.description}
        contentClassName="bg-muted/30"
        actions={
          <Button size="sm" disabled={dispose.isPending || !disposeDate} onClick={onDispose}>
            {dispose.isPending ? t('fixedAssets.saving') : t('fixedAssets.disposeConfirm')}
          </Button>
        }
      >
        <NoCerrarMientras guarda={dispose.isPending} />
        <div className="mx-auto max-w-md space-y-4 p-4">
          <p className="text-xs text-muted-foreground">{t('fixedAssets.disposeHint')}</p>
          <div className="space-y-1">
            <label htmlFor="dispose-date" className="block text-xs text-muted-foreground">
              {t('fixedAssets.disposeDateLabel')}
            </label>
            <Input id="dispose-date" type="date" value={disposeDate} onChange={e => setDisposeDate(e.target.value)} className="h-12 text-base" />
          </div>
          <div className="space-y-1">
            <label htmlFor="dispose-price" className="block text-xs text-muted-foreground">
              {t('fixedAssets.disposePriceLabel')}
            </label>
            <Input
              id="dispose-price"
              type="number"
              inputMode="decimal"
              min={0}
              step="0.01"
              placeholder={t('fixedAssets.disposePricePlaceholder')}
              value={disposePrice ?? ''}
              onChange={e => setDisposePrice(parsePesos(e.target.value))}
              className="h-12 text-base"
            />
          </div>
        </div>
      </FullScreenModal>
    </div>
  )
}

/**
 * Activos fijos · depreciación (deducción de inversiones, Capa B fiscal). Opt-in: registrar = confirmar.
 * Gated PREMIUM (FeatureGate CFDI). La depreciación acumulada se deduce en el ISR general.
 */
export default function FixedAssets() {
  return (
    <FeatureGate feature="CFDI">
      <FixedAssetsInner />
    </FeatureGate>
  )
}
