import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { DateTime } from 'luxon'
import {
  ArrowRight,
  Banknote,
  Boxes,
  Calculator,
  FileCheck2,
  HandCoins,
  Landmark,
  Percent,
  PiggyBank,
  Receipt,
  Scissors,
  Wallet,
} from 'lucide-react'

import { MetricCard } from '@/components/ui/metric-card'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { AccountingErrorState } from '@/components/accounting/AccountingErrorState'
import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { falloDeCarga } from '@/lib/falloDeCarga'
import { mensajeDelReporte } from '@/components/accounting/errorDelReporte'
import { IvaPorTasa, tasasPresentes } from '@/components/accounting/IvaPorTasa'
import { DateRangePicker } from '@/components/date-range-picker'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useBusinessSummary } from '@/hooks/useAccounting'
import { Currency } from '@/utils/currency'
import { getLast7Days } from '@/utils/datetime'
import { cn } from '@/lib/utils'

/** JS Date (picker) → YYYY-MM-DD en la zona del local, igual que las fronteras del backend. */
const toYmd = (d: Date, tz: string): string => DateTime.fromJSDate(d).setZone(tz).toFormat('yyyy-MM-dd')

/** Barra de proporción simple (dos segmentos) con tokens semánticos. */
function SplitBar({ pct, leftClass, rightClass }: { pct: number; leftClass: string; rightClass: string }) {
  const clamped = Math.max(0, Math.min(100, pct))
  return (
    <div className="flex h-2 w-full overflow-hidden rounded-full bg-muted">
      <div className={cn('h-full', leftClass)} style={{ width: `${clamped}%` }} />
      <div className={cn('h-full', rightClass)} style={{ width: `${100 - clamped}%` }} />
    </div>
  )
}

/**
 * Resumen del negocio — portada de Contabilidad (Capa A, read-model).
 * Reúne en una vista: ingreso del periodo, facturación (CFDIs timbrados), cómo se
 * cobró (efectivo vs banco), comisiones y el estado de la conciliación bancaria.
 * Incluido para todos los venues (ruta + sidebar gateados por `accounting:read`).
 */
export default function BusinessSummary() {
  const { t } = useTranslation('reports')
  const { venue, fullBasePath } = useCurrentVenue()
  const tz = venue?.timezone ?? 'America/Mexico_City'

  const [range, setRange] = useState<{ from: Date; to: Date }>(() => getLast7Days(tz))
  const from = toYmd(range.from, tz)
  const to = toYmd(range.to, tz)

  const query = useBusinessSummary({ from, to })
  const { data, error, refetch } = query
  // Sin leer no hay tarjetas en $0: sin internet la consulta se pausa sin marcar error, y al reintentar ya no «carga» aunque siga sin datos.
  const isLoading = data === undefined && !falloDeCarga(query)
  const isError = data === undefined && falloDeCarga(query)

  const inv = data?.invoicing
  const col = data?.collection
  const rec = data?.reconciliation
  // «Sin ventas» no es «sin movimientos» (B4b, Codex r5 R5-10): un periodo sólo con devoluciones muestra su resumen. Tampoco un
  // periodo al que sólo le regresó mercancía de ventas anteriores (costo de ventas negativo, hz:fadcb147:D30).
  const cogsCents = data?.result?.cogsCents ?? 0
  const hasZeroSales = !isLoading && !isError && data?.metrics?.salesCount === 0 && data?.metrics?.refundCount === 0 && cogsCents === 0

  return (
    <div className="p-4 space-y-5 bg-background">
      {/* Header */}
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-foreground">{t('businessSummary.title')}</h1>
          <p className="text-sm text-muted-foreground">
            {data?.venueName
              ? t('subtitleSuffix', { base: t('businessSummary.subtitle'), suffix: data.venueName })
              : t('businessSummary.subtitle')}
          </p>
        </div>
        <DateRangePicker
          initialDateFrom={range.from}
          initialDateTo={range.to}
          align="end"
          showCompare={false}
          onUpdate={({ range: r }) => r.to && setRange({ from: r.from, to: r.to })}
        />
      </header>

      {data !== undefined && <AvisoDeCarga query={query} hayDatos />}

      {/* KPI grid */}
      {isLoading ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <Skeleton key={i} className="h-24 rounded-2xl" />
          ))}
        </div>
      ) : isError ? (
        // B4b (Codex r5 R5-8): con REPORT_TOO_LARGE / REPORT_TIMEOUT, el mensaje del servidor; si no, el genérico.
        <AccountingErrorState message={mensajeDelReporte(error)} error={error} onRetry={() => refetch()} />
      ) : hasZeroSales ? (
        <Card className="border-input">
          <CardContent className="flex flex-col items-center gap-2 py-10 text-center">
            <Receipt className="h-8 w-8 text-muted-foreground" />
            <h2 className="text-sm font-medium text-foreground">{t('businessSummary.zeroTitle')}</h2>
            <p className="max-w-md text-sm text-muted-foreground">{t('businessSummary.zeroBody')}</p>
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <MetricCard
              label={t('businessSummary.netRevenue')}
              value={Currency(data?.revenue.netRevenueCents ?? 0, true)}
              icon={<Banknote className="w-4 h-4" />}
              accent="green"
              tooltip={t('businessSummary.netRevenueTip')}
            />
            <MetricCard
              label={t('incomeStatement.iva')}
              value={Currency(data?.revenue.ivaCents ?? 0, true)}
              subValue={data?.revenue ? tasasPresentes(data.revenue, t) : undefined}
              icon={<Percent className="w-4 h-4" />}
              accent="purple"
            />
            <MetricCard
              label={t('businessSummary.invoicedPct')}
              value={`${inv?.invoicedPct ?? 0}%`}
              subValue={t('businessSummary.invoicedOf', { count: inv?.stampedCount ?? 0 })}
              icon={<FileCheck2 className="w-4 h-4" />}
              accent="blue"
              tooltip={t('businessSummary.invoicedPctTip')}
            />
            <MetricCard
              label={t('businessSummary.fees')}
              value={Currency(data?.costs.processingFeesCents ?? 0, true)}
              icon={<Scissors className="w-4 h-4" />}
              accent="red"
              tooltip={t('businessSummary.feesTip')}
            />
            <MetricCard
              label={t('businessSummary.netAfterFees')}
              value={Currency(data?.result.netAfterFeesCents ?? 0, true)}
              icon={<Calculator className="w-4 h-4" />}
              accent="green"
              tooltip={t('businessSummary.netAfterFeesTip')}
            />
            {/* Costo de ventas + utilidad bruta: sólo si hubo movimiento de inventario. Negativo = regresó al inventario más de lo que
                salió en el periodo (reembolsos con «Reabastecer» de ventas anteriores, hz:fadcb147:D30): se ve y se explica. */}
            {cogsCents !== 0 && (
              <>
                <MetricCard
                  label={t('businessSummary.cogs')}
                  value={Currency(cogsCents, true)}
                  subValue={cogsCents < 0 ? t('businessSummary.cogsReturned') : undefined}
                  icon={<Boxes className="w-4 h-4" />}
                  accent="red"
                  tooltip={t('businessSummary.cogsTip')}
                />
                <MetricCard
                  label={t('businessSummary.grossProfit')}
                  value={Currency(data?.result.grossProfitCents ?? 0, true)}
                  icon={<PiggyBank className="w-4 h-4" />}
                  accent="green"
                  tooltip={t('businessSummary.grossProfitTip')}
                />
              </>
            )}
            <MetricCard
              label={t('incomeStatement.tips')}
              value={Currency(data?.tips.totalCents ?? 0, true)}
              subValue={t('incomeStatement.tipsSub')}
              icon={<HandCoins className="w-4 h-4" />}
              accent="yellow"
            />
            <MetricCard
              label={t('incomeStatement.salesCount')}
              value={data?.metrics.salesCount ?? 0}
              icon={<Receipt className="w-4 h-4" />}
              accent="blue"
            />
            <MetricCard
              label={t('incomeStatement.averageTicket')}
              value={Currency(data?.metrics.averageTicketCents ?? 0, true)}
              icon={<Calculator className="w-4 h-4" />}
              accent="orange"
            />
          </div>
          <IvaPorTasa desglose={data?.revenue ?? {}} />
        </>
      )}

      {/* Panels: facturación + cobro */}
      {!isLoading && !isError && !hasZeroSales && (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {/* Facturación */}
          <Card className="border-input">
            <CardContent className="py-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-medium text-foreground">{t('businessSummary.invoicingTitle')}</h2>
                <Link
                  to={`${fullBasePath}/cfdi`}
                  className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
                >
                  {t('businessSummary.goToInvoicing')} <ArrowRight className="w-3 h-3" />
                </Link>
              </div>
              <SplitBar pct={inv?.invoicedPct ?? 0} leftClass="bg-emerald-500" rightClass="bg-muted-foreground/30" />
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div>
                  <p className="text-xs text-muted-foreground">{t('businessSummary.invoiced')}</p>
                  <p className="font-medium text-foreground tabular-nums">{Currency(inv?.invoicedApproxCents ?? 0, true)}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">{t('businessSummary.uninvoiced')}</p>
                  <p className="font-medium text-foreground tabular-nums">{Currency(inv?.uninvoicedApproxCents ?? 0, true)}</p>
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                {t('businessSummary.cfdiBreakdown', { nominative: inv?.nominativeCount ?? 0, global: inv?.globalCount ?? 0 })}
              </p>
            </CardContent>
          </Card>

          {/* Cobro: efectivo vs banco */}
          <Card className="border-input">
            <CardContent className="py-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-medium text-foreground">{t('businessSummary.collectionTitle')}</h2>
                <Link
                  to={`${fullBasePath}/contabilidad/bancos`}
                  className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
                >
                  {t('businessSummary.goToBanks')} <ArrowRight className="w-3 h-3" />
                </Link>
              </div>
              <SplitBar pct={col?.cashPct ?? 0} leftClass="bg-amber-500" rightClass="bg-blue-500" />
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div className="flex items-center gap-2">
                  <Wallet className="w-4 h-4 text-amber-500 dark:text-amber-400" />
                  <div>
                    <p className="text-xs text-muted-foreground">{t('businessSummary.cash')}</p>
                    <p className="font-medium text-foreground tabular-nums">{Currency(col?.cashCents ?? 0, true)}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Landmark className="w-4 h-4 text-blue-500 dark:text-blue-400" />
                  <div>
                    <p className="text-xs text-muted-foreground">{t('businessSummary.electronic')}</p>
                    <p className="font-medium text-foreground tabular-nums">{Currency(col?.electronicCents ?? 0, true)}</p>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Conciliación strip */}
      {!isLoading && !isError && !hasZeroSales && (
        <Link to={`${fullBasePath}/contabilidad/conciliacion`} className="block">
          <Card className="border-input transition-colors hover:bg-muted/40">
            <CardContent className="flex items-center justify-between py-3">
              <div className="flex items-center gap-3">
                <Landmark className="w-4 h-4 text-muted-foreground" />
                <div>
                  <p className="text-sm font-medium text-foreground">{t('businessSummary.reconciliationTitle')}</p>
                  <p className="text-xs text-muted-foreground">
                    {t('businessSummary.reconciliationSub', {
                      statements: rec?.statements ?? 0,
                      matched: rec?.matchedCount ?? 0,
                      total: rec?.lineCount ?? 0,
                    })}
                  </p>
                </div>
              </div>
              <ArrowRight className="w-4 h-4 text-muted-foreground" />
            </CardContent>
          </Card>
        </Link>
      )}

      {/* Disclosure */}
      {!isError && !hasZeroSales && (
        <Card className="border-input">
          <CardContent className="py-3 space-y-1 text-xs text-muted-foreground">
            <p>{t('businessSummary.disclosureRevenue')}</p>
            <p>{t('businessSummary.disclosureInvoiced')}</p>
            <p>{t('businessSummary.disclosureResult')}</p>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
