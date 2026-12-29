import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { AlertTriangle, Info, Landmark, Receipt } from 'lucide-react'

import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Actualizando, AvisoDeCarga } from '@/components/AvisoDeCarga'
import { AccountingErrorState } from '@/components/accounting/AccountingErrorState'
import { mensajeDelMes } from '@/components/accounting/errorDelReporte'
import { AvisoIvaPorTasa, IvaPorTasa } from '@/components/accounting/IvaPorTasa'
import { FeatureGate } from '@/components/billing/FeatureGate'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useTierFeatureAccess } from '@/hooks/use-tier-feature-access'
import { falloDeCarga } from '@/lib/falloDeCarga'
import { useIvaCashflow } from '@/hooks/useIvaCashflow'
import { useDiot } from '@/hooks/useExpenses'
import { useLecturasViejas } from '@/lib/lecturaVieja'
import { ivaCashflowKeys, type IvaCashflowResponse } from '@/services/fiscal/ivaFlujo.service'
import { expenseKeys, type DiotResponse, type DiotRow } from '@/services/fiscal/expense.service'
import { mesFiscal } from '@/lib/diasDeNegocio'
import { Currency } from '@/utils/currency'

const SAMPLE: IvaCashflowResponse = {
  needsFiscalSetup: false, organizationId: null, rfc: 'TESC900101AAA', period: mesFiscal(),
  venueIds: ['v1'], baseGravableCents: 1116380, ivaTrasladadoCobradoCents: 178620, ivaAmparadoPorCfdiCents: 0, cfdiCount: 0,
  acreditablePagadoCents: 64000, retencionesCents: null, ivaRetenidoTercerosCents: 0, saldoAFavorAplicadoCents: null,
  ivaAPagarPreliminarCents: 114620, saldoAFavorDelPeriodoCents: 0,
  computedAt16Percent: true, acreditableDisponible: true, diotDisponible: true, incompletoPorFaltaDeGastos: false,
  rfcSpansMultipleOrgs: false, zeroActivity: false, diot: { disponible: true, motivo: '' },
}

const SAMPLE_DIOT: DiotResponse = {
  needsFiscalSetup: false, organizationId: null, rfc: 'TESC900101AAA', period: mesFiscal(),
  rows: [
    { proveedorRfc: 'CACO850101AB1', proveedorNombre: 'Café del Centro SA', tipoTercero: 'NACIONAL', tipoTerceroCodigo: '04', base16Cents: 300000, iva16Cents: 48000, base8Cents: 0, iva8Cents: 0, base0Cents: 0, exentoCents: 0, ivaRetenidoCents: 0, ivaAcreditableCents: 48000, comprobantes: 2 },
    { proveedorRfc: 'PEPJ800101XY9', proveedorNombre: 'Servicios Pérez', tipoTercero: 'NACIONAL', tipoTerceroCodigo: '04', base16Cents: 100000, iva16Cents: 16000, base8Cents: 0, iva8Cents: 0, base0Cents: 0, exentoCents: 0, ivaRetenidoCents: 10667, ivaAcreditableCents: 16000, comprobantes: 1 },
  ],
  totals: { proveedores: 2, comprobantes: 3, base16Cents: 400000, iva16Cents: 64000, base8Cents: 0, iva8Cents: 0, base0Cents: 0, exentoCents: 0, ivaRetenidoCents: 10667, ivaAcreditableCents: 64000 },
  cuadraConIvaFlujo: true,
}

/** «$1,000.00 al 8 % · $500.00 al 0 %»: cuánto se compró a cada tasa, sin IVA. Sólo las que tienen algo. */
function CompradoPorTasa({ de }: { de: Pick<DiotRow, 'base16Cents' | 'base8Cents' | 'base0Cents' | 'exentoCents'> }) {
  const { t } = useTranslation('reports')
  const partes = [
    ['16', de.base16Cents],
    ['8', de.base8Cents],
    ['0', de.base0Cents],
    ['exento', de.exentoCents],
  ] as const
  return (
    <div className="text-[10px] tabular-nums text-muted-foreground">
      {partes
        .filter(([, cents]) => cents)
        // Con espacios que no se parten: «$50.00 al 0 %» no queda en dos renglones.
        .map(([tasa, cents]) => t(`cashBasisVat.diotCompra.${tasa}`, { importe: Currency(cents, true) }).replace(/ /g, '\u00a0'))
        .join(' · ')}
    </div>
  )
}

/** Una fila monto. `pending` muestra el placeholder honesto (— sin datos). */
function Row({ label, cents, hint, strong, pending, badge }: { label: string; cents?: number | null; hint?: string; strong?: boolean; pending?: boolean; badge?: string }) {
  return (
    <div className="flex items-start justify-between gap-3 py-1">
      <div className="min-w-0">
        <div className="flex items-center gap-1.5">
          <span className={strong ? 'text-sm font-semibold text-foreground' : 'text-sm text-muted-foreground'}>{label}</span>
          {badge && <Badge variant="outline" className="h-4 px-1.5 text-[10px]">{badge}</Badge>}
        </div>
        {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
      </div>
      <span className={`shrink-0 tabular-nums ${pending ? 'text-muted-foreground' : strong ? 'text-base font-semibold text-foreground' : 'text-sm text-foreground'}`}>
        {pending ? '—' : Currency(cents ?? 0, true)}
      </span>
    </div>
  )
}

function CashBasisVatInner() {
  const { t } = useTranslation('reports')
  const { venue, fullBasePath } = useCurrentVenue()
  const { hasAccess } = useTierFeatureAccess('CFDI')
  const [period, setPeriod] = useState(() => mesFiscal(venue?.timezone))

  const query = useIvaCashflow(period, { enabled: hasAccess })
  const diotQuery = useDiot(period, { enabled: hasAccess })
  // Tras guardar un gasto o una retención, lo que se ve es de antes hasta que llega lo nuevo: se dice.
  const ivaVieja = useLecturasViejas(ivaCashflowKeys.all)
  const diotVieja = useLecturasViejas(expenseKeys.all)
  const data = hasAccess ? query.data : SAMPLE
  const diot = hasAccess ? diotQuery.data : SAMPLE_DIOT
  const needsFiscalSetup = hasAccess && query.data?.needsFiscalSetup
  const hayNoAcreditable = (diot?.totals.ivaNoAcreditableCents ?? 0) > 0

  return (
    <div className="p-4 space-y-5 bg-background">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-foreground">{t('cashBasisVat.title')}</h1>
          <p className="text-sm text-muted-foreground">
            {data?.rfc
              ? t('subtitleSuffix', { base: t('cashBasisVat.subtitle'), suffix: t('chartOfAccounts.rfcLabel', { rfc: data.rfc }) })
              : t('cashBasisVat.subtitle')}
          </p>
        </div>
        <div className="space-y-1">
          <label htmlFor="vat-period" className="block text-[10px] text-muted-foreground">{t('trialBalance.period')}</label>
          <Input id="vat-period" type="month" value={period} onChange={e => setPeriod(e.target.value)} className="h-10 w-44" />
        </div>
      </header>

      <Actualizando query={ivaVieja.vieja ? ivaVieja : diotVieja} />
      {query.data !== undefined && <AvisoDeCarga query={query} hayDatos />}
      {query.data === undefined && hasAccess && !falloDeCarga(query) ? (
        <Skeleton className="h-80 rounded-2xl" />
      ) : query.data === undefined && falloDeCarga(query) && hasAccess ? (
        // B4b (Codex r5 R5-8): en un mes no hay «rango más corto» que elegir; con REPORT_TOO_LARGE / REPORT_TIMEOUT la pantalla usa su
        // propio texto, aunque el servidor mande el del reporte. M-B: salvo una VENTA que pasa un tope, cuyo mensaje nombra el folio.
        // Cualquier otro error, el genérico.
        <AccountingErrorState
          message={mensajeDelMes(query.error, t('accountingError.mesNoCalculado'))}
          error={query.error}
          onRetry={() => query.refetch()}
        />
      ) : needsFiscalSetup ? (
        <Card className="border-input">
          <CardContent className="flex flex-col items-center gap-3 py-10 text-center">
            <Landmark className="w-8 h-8 text-muted-foreground" />
            <p className="text-sm font-medium text-foreground">{t('chartOfAccounts.needsFiscalSetupTitle')}</p>
            <p className="max-w-md text-sm text-muted-foreground">{t('chartOfAccounts.needsFiscalSetupBody')}</p>
            <Link to={`${fullBasePath}/cfdi/configuracion`}>
              <Button size="sm" variant="outline">{t('chartOfAccounts.goToFiscalConfig')}</Button>
            </Link>
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Banner PRELIMINAR — prominente, no en letra chica */}
          <div className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/5 p-3 text-amber-700 dark:text-amber-400">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <p className="text-xs font-medium">{t('cashBasisVat.preliminarBanner')}</p>
          </div>

          {data?.zeroActivity && (
            <div className="flex items-start gap-2 rounded-lg border border-input bg-muted/40 p-3 text-foreground">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
              <p className="text-xs font-medium">{t('cashBasisVat.zeroBody')}</p>
            </div>
          )}

          {data?.rfcSpansMultipleOrgs && (
            <div className="flex items-start gap-2 rounded-lg border border-input bg-muted/40 p-3 text-xs text-muted-foreground">
              <Info className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{t('cashBasisVat.multiOrg')}</span>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* IVA en flujo de efectivo */}
            <Card className="border-input">
              <CardContent className="py-4 space-y-3">
                <div className="flex items-center gap-2">
                  <Receipt className="h-4 w-4 text-muted-foreground" />
                  <h2 className="text-sm font-semibold text-foreground">{t('cashBasisVat.cardTitle')}</h2>
                </div>

                {/* Headline */}
                <div className="rounded-lg bg-muted/40 px-3 py-2">
                  <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    {t('cashBasisVat.ivaTrasladado')}
                    {/* «Aproximado» sólo con un número > 0; ausente = no se sabe, y no se afirma nada (nunca «exacto»). */}
                    {(data?.movimientosConIvaAproximado ?? 0) > 0 && (
                      <Badge variant="outline" className="h-4 px-1.5 text-[10px]">
                        {t('ivaPorTasa.aproximadoBadge')}
                      </Badge>
                    )}
                  </div>
                  <div className="mt-0.5 text-2xl font-semibold tabular-nums text-foreground">{Currency(data?.ivaTrasladadoCobradoCents ?? 0, true)}</div>
                  <p className="text-xs text-muted-foreground">{t('cashBasisVat.baseGravable')}: {Currency(data?.baseGravableCents ?? 0, true)}</p>
                </div>

                <Row
                  label={t('cashBasisVat.ivaAcreditable')}
                  cents={data?.acreditablePagadoCents}
                  hint={[
                    t('cashBasisVat.ivaAcreditableHint'),
                    data?.retenidoMesAnteriorCents &&
                      t('cashBasisVat.retenidoMesAnterior', { importe: Currency(data.retenidoMesAnteriorCents, true) }),
                    data?.retenidoPorAcreditarCents &&
                      t('cashBasisVat.retenidoPorAcreditar', { importe: Currency(data.retenidoPorAcreditarCents, true) }),
                    (data?.retenidoMesAnteriorCents || data?.retenidoPorAcreditarCents) && t('cashBasisVat.libroYDiot'),
                  ]
                    .filter(Boolean)
                    .join(' ')}
                />
                {(data?.ivaRetenidoTercerosCents ?? 0) > 0 && (
                  <Row label={t('cashBasisVat.ivaRetenidoTerceros')} cents={data?.ivaRetenidoTercerosCents} hint={t('cashBasisVat.ivaRetenidoTercerosHint')} />
                )}
                <Row
                  label={t('cashBasisVat.retenciones')}
                  cents={data?.retencionesCents}
                  pending={data?.retencionesCents == null}
                  badge={data?.retencionesCents == null ? t('cashBasisVat.sinCapturar') : undefined}
                  hint={t('cashBasisVat.retencionesHint')}
                />

                <Row label={t('cashBasisVat.ivaAPagar')} cents={data?.ivaAPagarPreliminarCents} strong hint={t('cashBasisVat.ivaAPagarHint')} />
                {(data?.saldoAFavorDelPeriodoCents ?? 0) > 0 && (
                  <Row label={t('cashBasisVat.saldoAFavor')} cents={data?.saldoAFavorDelPeriodoCents} />
                )}

                <div className="border-t border-input pt-2">
                  <Row label={t('cashBasisVat.cfdiContraste')} cents={data?.ivaAmparadoPorCfdiCents} hint={t('cashBasisVat.cfdiContrasteHint')} />
                </div>
              </CardContent>
            </Card>

            {/* DIOT — IVA pagado a proveedores por tercero y tasa */}
            <Card className="border-input">
              <CardContent className="py-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-foreground">{t('cashBasisVat.diotTitle')}</h2>
                  {diot && diot.rows.length > 0 && (
                    <span className="text-xs text-muted-foreground">{t('cashBasisVat.diotProviders', { count: diot.totals.proveedores })}</span>
                  )}
                </div>
                {hasAccess && diotQuery.data === undefined && falloDeCarga(diotQuery) ? (
                  <AvisoDeCarga query={diotQuery} hayDatos={false} />
                ) : hasAccess && diotQuery.isLoading ? (
                  <Skeleton className="h-24 rounded-lg" />
                ) : !diot || diot.rows.length === 0 ? (
                  <>
                    {hasAccess && <AvisoDeCarga query={diotQuery} hayDatos />}
                    <div className="flex flex-col items-center gap-2 py-6 text-center">
                      <Landmark className="h-7 w-7 text-muted-foreground" />
                      <p className="max-w-xs text-sm text-muted-foreground">{t('cashBasisVat.diotEmpty')}</p>
                    </div>
                  </>
                ) : (
                  <>
                    {hasAccess && <AvisoDeCarga query={diotQuery} hayDatos />}
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="text-left text-muted-foreground">
                            <th className="py-1 pr-1 sm:pr-2 font-normal">{t('cashBasisVat.diotProvider')}</th>
                            <th className="py-1 px-1 sm:px-2 text-center font-normal">{t('cashBasisVat.diotTipo')}</th>
                            <th className="py-1 pl-1 sm:pl-2 text-right font-normal">{t('cashBasisVat.diotIvaAcred')}</th>
                            {hayNoAcreditable && <th className="py-1 pl-1 sm:pl-2 text-right font-normal">{t('cashBasisVat.diotIvaNoAcred')}</th>}
                          </tr>
                        </thead>
                        <tbody>
                          {diot.rows.map(r => (
                            <tr key={`${r.proveedorRfc}-${r.tipoTercero}`} className="border-t border-input/40">
                              <td className="py-1 pr-1 sm:pr-2">
                                <div className="text-foreground">{r.proveedorNombre}</div>
                                <div className="font-mono text-[10px] text-muted-foreground">{r.proveedorRfc}</div>
                                <CompradoPorTasa de={r} />
                              </td>
                              <td className="py-1 px-1 sm:px-2 text-center text-muted-foreground">{r.tipoTerceroCodigo}</td>
                              <td className="py-1 pl-1 sm:pl-2 text-right tabular-nums text-foreground">{Currency(r.ivaAcreditableCents, true)}</td>
                              {hayNoAcreditable && (
                                <td className="py-1 pl-1 sm:pl-2 text-right tabular-nums text-foreground">{Currency(r.ivaNoAcreditableCents ?? 0, true)}</td>
                              )}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <div className="flex items-center justify-between gap-3 border-t border-input pt-2 text-xs">
                      <span className="text-muted-foreground">{t('cashBasisVat.diotComprado')}</span>
                      <div className="text-right"><CompradoPorTasa de={diot.totals} /></div>
                    </div>
                    {!!diot.totals.comprobantesSinTasa && (
                      <p className="text-[11px] text-amber-600 dark:text-amber-400">
                        {t('cashBasisVat.diotSinTasa', { count: diot.totals.comprobantesSinTasa })}
                      </p>
                    )}
                    <div className="flex items-center justify-between text-sm">
                      <span className="font-medium text-foreground">{t('cashBasisVat.diotTotal')}</span>
                      <span className="font-semibold tabular-nums text-foreground">{Currency(diot.totals.ivaAcreditableCents, true)}</span>
                    </div>
                    {hayNoAcreditable && (
                      <Row label={t('cashBasisVat.diotTotalNoAcred')} cents={diot.totals.ivaNoAcreditableCents} hint={t('cashBasisVat.diotNoAcredHint')} />
                    )}
                    {!diot.cuadraConIvaFlujo && (
                      <p className="text-[11px] text-amber-600 dark:text-amber-400">{t('cashBasisVat.diotMismatch')}</p>
                    )}
                  </>
                )}
              </CardContent>
            </Card>
          </div>

          {/* B4b: el IVA de cada tasa (oculto sólo con 16 % puro y sin aproximados) y la línea fija, que sale siempre. */}
          <IvaPorTasa
            desglose={{
              taxByRate: data?.ivaTrasladadoPorTasaCents,
              tasa0BaseCents: data?.tasa0BaseCents,
              exentoBaseCents: data?.exentoBaseCents,
              noObjetoBaseCents: data?.noObjetoBaseCents,
              movimientosConIvaAproximado: data?.movimientosConIvaAproximado,
            }}
          />
          <AvisoIvaPorTasa />
        </>
      )}

      <Card className="border-input">
        <CardContent className="py-3 space-y-1 text-xs text-muted-foreground">
          <p>{t('cashBasisVat.disclosureCashBasis')}</p>
          <p>{t('cashBasisVat.disclosureNotInvoiced')}</p>
          <p>{t('cashBasisVat.disclosureSaldoFavor')}</p>
        </CardContent>
      </Card>
    </div>
  )
}

/**
 * IVA en flujo de efectivo · DIOT — resumen HONESTO del IVA trasladado cobrado del contribuyente.
 * Gated PREMIUM (FeatureGate CFDI). Lo que nadie ha capturado sale como «—», nunca como $0.00.
 */
export default function CashBasisVat() {
  return (
    <FeatureGate feature="CFDI">
      <CashBasisVatInner />
    </FeatureGate>
  )
}
