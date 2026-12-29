import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { AlertTriangle, HandCoins, Info, Landmark, Percent, Receipt, TrendingDown } from 'lucide-react'

import { Actualizando, AvisoDeCarga } from '@/components/AvisoDeCarga'
import { falloDeCarga } from '@/lib/falloDeCarga'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { AccountingErrorState } from '@/components/accounting/AccountingErrorState'
import { mensajeDelMes } from '@/components/accounting/errorDelReporte'
import { FeatureGate } from '@/components/billing/FeatureGate'
import { useAccess } from '@/hooks/use-access'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useTierFeatureAccess } from '@/hooks/use-tier-feature-access'
import { useGuardandoCoeficiente, useIsrProvisional, useProfitCoefficient, useSetProfitCoefficient } from '@/hooks/useIsr'
import { avisoDeTarjetasDelIsr } from './avisoTarjetasIsr'
import { useSalesRetention, useSetSalesRetention } from '@/hooks/useSalesRetention'
import { useFiscalLoss, useSetFiscalLoss } from '@/hooks/useFiscalLoss'
import { useToast } from '@/hooks/use-toast'
import { useLecturasViejas } from '@/lib/lecturaVieja'
import { guardadoSinConfirmar } from '@/lib/sinRespuestaClara'
import { codigoSinNumero, isrKeys, periodoSinCoeficiente, type IsrProvisionalResponse, type IsrRegime } from '@/services/fiscal/isr.service'
import { mesFiscal } from '@/lib/diasDeNegocio'
import { textoDelServidor } from '@/utils/apiError'
import { Currency } from '@/utils/currency'
import { cn } from '@/lib/utils'

const SAMPLE: IsrProvisionalResponse = {
  needsFiscalSetup: false, organizationId: null, rfc: 'TESC900101AAA', period: mesFiscal(), regime: 'RESICO',
  venueIds: ['v1'], ingresosMesCents: 4500000, ingresosAcumCents: 27000000, deduccionesAcumCents: 0, costoVentasAcumCents: 0, deduccionInversionesAcumCents: 0, perdidasFiscalesAplicadaCents: 0, utilidadFiscalCents: 0,
  tasaResico: 0.011, isrCausadoCents: 49500, pagosProvisionalesPreviosCents: 0, retencionesIsrCents: 0, isrAPagarCents: 49500,
  excedeTopeResico: false, zeroActivity: false, computedAt16Percent: true, rfcSpansMultipleOrgs: false, isEstimate: true,
}

function Row({ label, cents, hint, strong, badge }: { label: string; cents?: number | null; hint?: string; strong?: boolean; badge?: string }) {
  return (
    <div className="flex items-start justify-between gap-3 py-1">
      <div className="min-w-0">
        <span className={strong ? 'text-sm font-semibold text-foreground' : 'text-sm text-muted-foreground'}>{label}</span>
        {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
      </div>
      <span className={`shrink-0 tabular-nums ${strong ? 'text-base font-semibold text-foreground' : 'text-sm text-foreground'}`}>{Currency(cents ?? 0, true)}</span>
    </div>
  )
}

/** «2026-01» → «enero de 2026» en el idioma del panel. */
const nombreDelMes = (periodo: string, idioma: string) =>
  new Date(`${periodo}-15T12:00:00Z`).toLocaleDateString(idioma, { month: 'long', year: 'numeric', timeZone: 'UTC' })

/** Input clearable → `undefined` al vaciar / valor no numérico (nunca NaN en el value). */
const parsePesos = (v: string): number | undefined => {
  if (v === '') return undefined
  const n = parseFloat(v)
  return Number.isNaN(n) ? undefined : n
}
const enPesos = (cents: number | undefined) => (cents ? cents / 100 : '')
const enCentavos = (v: string) => Math.round((parsePesos(v) ?? 0) * 100)

/** Lo que se avisa si un guardado de estas tarjetas falla. Si se perdió la respuesta no se sabe si entró, y así se dice. */
const avisoDeFallo = (error: unknown, texto: (cual: 'saveError' | 'unconfirmed') => string) => ({
  title: texto(guardadoSinConfirmar(error) ? 'unconfirmed' : 'saveError'),
  description: textoDelServidor(error),
  variant: 'destructive' as const,
})

/**
 * Captura manual de la retención en ventas del periodo (ISR/IVA que clientes MORALES nos retuvieron).
 * En pesos en la UI; se envía en centavos. Reduce el ISR a pagar y el IVA en flujo. Requiere accounting:manage.
 */
export function RetencionCard({ period, enabled, sociedad }: { period: string; enabled: boolean; sociedad?: boolean }) {
  const { t, i18n } = useTranslation('reports')
  const { toast } = useToast()
  const query = useSalesRetention(period, { enabled })
  // El aviso dice de qué mes: puede llegar cuando ya se abrió otro.
  const mes = nombreDelMes(period, i18n.language)
  const mutation = useSetSalesRetention(period, error => {
    if (error) return void toast(avisoDeFallo(error, cual => t(`isr.retencion.${cual}`, { mes })))
    setTocado({})
    toast({ title: t('isr.retencion.saved', { mes }) })
  })
  // Sólo lo que la persona tocó: es lo único que se manda, y el SERVIDOR conserva lo demás. Así una lectura de antes no borra lo que otra
  // sucursal del mismo RFC acaba de guardar.
  const [tocado, setTocado] = useState<{ isr?: string; iva?: string; note?: string }>({})
  const lecturaLista = query.data !== undefined
  // Ya capturada y sin tocar nada: así el segundo clic, si llega cuando ya se guardó, no manda otro.
  const nadaQueGuardar = !!query.data?.hasEntry && Object.keys(tocado).length === 0

  const onSave = () => {
    const { isr, iva, note } = tocado
    mutation.mutate({
      ...(isr !== undefined && { isrRetenidoCents: enCentavos(isr) }),
      ...(iva !== undefined && { ivaRetenidoCents: enCentavos(iva) }),
      ...(note !== undefined && { note: note.trim() || null }),
    })
  }

  return (
    <Card className="border-input">
      <CardContent className="py-4 space-y-3">
        <div className="flex items-center gap-2">
          <HandCoins className="h-4 w-4 text-muted-foreground" />
          <h2 className="text-sm font-semibold text-foreground">{t('isr.retencion.title')}</h2>
        </div>
        <p className="text-xs text-muted-foreground">{t(sociedad ? 'isr.retencion.descriptionSociedad' : 'isr.retencion.description')}</p>
        <Actualizando query={query} />
        <AvisoDeCarga query={query} hayDatos={query.data !== undefined} />

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <label htmlFor="ret-isr" className="block text-xs text-muted-foreground">{t('isr.retencion.isrLabel')}</label>
            <Input
              id="ret-isr"
              type="number"
              inputMode="decimal"
              min={0}
              step="0.01"
              placeholder="0.00"
              disabled={!enabled || !lecturaLista || mutation.isPending}
              value={tocado.isr ?? enPesos(query.data?.isrRetenidoCents)}
              onChange={e => setTocado({ ...tocado, isr: e.target.value })}
              className="h-10"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="ret-iva" className="block text-xs text-muted-foreground">{t('isr.retencion.ivaLabel')}</label>
            <Input
              id="ret-iva"
              type="number"
              inputMode="decimal"
              min={0}
              step="0.01"
              placeholder="0.00"
              disabled={!enabled || !lecturaLista || mutation.isPending}
              value={tocado.iva ?? enPesos(query.data?.ivaRetenidoCents)}
              onChange={e => setTocado({ ...tocado, iva: e.target.value })}
              className="h-10"
            />
          </div>
        </div>

        <div className="space-y-1">
          <label htmlFor="ret-note" className="block text-xs text-muted-foreground">{t('isr.retencion.noteLabel')}</label>
          <Input
            id="ret-note"
            type="text"
            maxLength={300}
            placeholder={t('isr.retencion.notePlaceholder')}
            disabled={!enabled || !lecturaLista || mutation.isPending}
            value={tocado.note ?? query.data?.note ?? ''}
            onChange={e => setTocado({ ...tocado, note: e.target.value })}
            className="h-10"
          />
        </div>

        <div className="flex items-center justify-between gap-3 pt-1">
          <p className="text-xs text-muted-foreground">
            {lecturaLista && (query.data?.hasEntry ? t('isr.retencion.captured') : t('isr.retencion.notCaptured'))}
          </p>
          <Button size="sm" onClick={onSave} disabled={!enabled || !lecturaLista || nadaQueGuardar || mutation.isPending} data-tour="isr-retencion-save">
            {mutation.isPending ? t('isr.retencion.saving') : t('isr.retencion.save')}
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

/**
 * Captura del SALDO de pérdidas fiscales de ejercicios anteriores pendiente de amortizar. Solo régimen
 * GENERAL: el ISR lo resta a la utilidad (topado). En pesos; se envía en centavos. Requiere accounting:manage.
 */
export function PerdidasCard({ enabled }: { enabled: boolean }) {
  const { t } = useTranslation('reports')
  const { toast } = useToast()
  const query = useFiscalLoss({ enabled })
  const mutation = useSetFiscalLoss(error => {
    if (error) return void toast(avisoDeFallo(error, cual => t(`isr.perdidas.${cual}`)))
    setTocado({})
    toast({ title: t('isr.perdidas.saved') })
  })
  // Sólo lo que la persona tocó, igual que en `RetencionCard`.
  const [tocado, setTocado] = useState<{ saldo?: string; note?: string }>({})
  const lecturaLista = query.data !== undefined
  const nadaQueGuardar = !!query.data?.hasEntry && Object.keys(tocado).length === 0

  const onSave = () => {
    const { saldo, note } = tocado
    mutation.mutate({
      ...(saldo !== undefined && { pendingCents: enCentavos(saldo) }),
      ...(note !== undefined && { note: note.trim() || null }),
    })
  }

  return (
    <Card className="border-input">
      <CardContent className="py-4 space-y-3">
        <div className="flex items-center gap-2">
          <TrendingDown className="h-4 w-4 text-muted-foreground" />
          <h2 className="text-sm font-semibold text-foreground">{t('isr.perdidas.title')}</h2>
        </div>
        <p className="text-xs text-muted-foreground">{t('isr.perdidas.description')}</p>
        <AvisoDeCarga query={query} hayDatos={lecturaLista} />
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <label htmlFor="loss-saldo" className="block text-xs text-muted-foreground">
              {t('isr.perdidas.saldoLabel')}
            </label>
            <Input
              id="loss-saldo"
              type="number"
              inputMode="decimal"
              min={0}
              step="0.01"
              placeholder="0.00"
              disabled={!enabled || !lecturaLista || mutation.isPending}
              value={tocado.saldo ?? enPesos(query.data?.pendingCents)}
              onChange={e => setTocado({ ...tocado, saldo: e.target.value })}
              className="h-10"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="loss-note" className="block text-xs text-muted-foreground">
              {t('isr.perdidas.noteLabel')}
            </label>
            <Input
              id="loss-note"
              type="text"
              maxLength={300}
              placeholder={t('isr.perdidas.notePlaceholder')}
              disabled={!enabled || !lecturaLista || mutation.isPending}
              value={tocado.note ?? query.data?.note ?? ''}
              onChange={e => setTocado({ ...tocado, note: e.target.value })}
              className="h-10"
            />
          </div>
        </div>
        <div className="flex items-center justify-between gap-3 pt-1">
          <p className="text-xs text-muted-foreground">
            {lecturaLista && (query.data?.hasEntry ? t('isr.perdidas.captured') : t('isr.perdidas.notCaptured'))}
          </p>
          <Button size="sm" onClick={onSave} disabled={!enabled || !lecturaLista || nadaQueGuardar || mutation.isPending}>
            {mutation.isPending ? t('isr.perdidas.saving') : t('isr.perdidas.save')}
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

/**
 * hz:7dc9092c:D18 (D18b) · coeficiente de utilidad de una SOCIEDAD (RFC de 12) y la PTU pagada en el ejercicio, «desde» `period`: aplica
 * a ese mes y a los siguientes hasta que se capture otro. Lo que se ve es lo que se guarda (se hidrata con lo vigente). Sólo quien tiene
 * accounting:manage lo cambia; los demás lo ven (Codex código r1 #7). Lo que la persona está escribiendo no se pisa con una recarga.
 */
export function CoeficienteCard({ period, enabled }: { period: string; enabled: boolean }) {
  const { t, i18n } = useTranslation('reports')
  const { toast } = useToast()
  const query = useProfitCoefficient(period, { enabled })
  // El aviso dice de qué mes: puede llegar cuando ya se abrió otro.
  const mes = nombreDelMes(period, i18n.language)
  const mutation = useSetProfitCoefficient(error => {
    if (error) return void toast(avisoDeFallo(error, cual => t(`isr.coeficiente.${cual}`, { mes })))
    editado.current = { coef: false, ptu: false }
    toast({ title: t('isr.coeficiente.saved', { mes }) })
  })
  // Otra tarjeta (otro mes, ya desmontada) puede seguir guardando: su envío también cuenta (Codex código r3 #2).
  const guardandoEnOtra = useGuardandoCoeficiente()
  const guardando = mutation.isPending || guardandoEnOtra
  const puedeCambiar = useAccess().can('accounting:manage')
  const [coef, setCoef] = useState<number | undefined>(undefined)
  const [ptu, setPtu] = useState<number | undefined>(undefined)
  // Borrador por campo: una recarga no pisa lo que se está escribiendo (Codex código r1 #8), pero el campo que nadie tocó sigue
  // a lo guardado, y la PTU sólo se manda si se tocó: así no se borra la que otro acaba de guardar (Codex código r2 #2).
  const editado = useRef({ coef: false, ptu: false })
  // Candado síncrono: el `isPending` de la mutación llega tarde y un doble clic mandaba dos PUT (full-testing D18b, F2).
  const enVuelo = useRef(false)
  const lecturaLista = query.data !== undefined
  const enVarias = !!query.data?.rfcEnVariasOrganizaciones
  const editable = enabled && lecturaLista && puedeCambiar && !enVarias
  // Pesos con hasta 2 decimales y sin signo, ANTES de pasarlos a centavos (Codex código r2 #10).
  const ptuValida = ptu === undefined || /^\d+(\.\d{1,2})?$/.test(String(ptu))
  const nadaQueGuardar =
    !!query.data?.capturadoEnEsteMes && coef === query.data.coeficiente && Math.round((ptu ?? 0) * 100) === query.data.ptuPagadaCents

  useEffect(() => {
    const d = query.data
    if (!editado.current.coef) setCoef(d?.coeficiente ?? undefined)
    if (!editado.current.ptu) setPtu(d?.ptuPagadaCents ? d.ptuPagadaCents / 100 : undefined)
  }, [query.data])

  const onSave = () => {
    if (coef === undefined || !ptuValida || enVuelo.current || guardando) return
    enVuelo.current = true
    mutation.mutate(
      { period, coeficiente: coef, ...(editado.current.ptu ? { ptuPagadaCents: Math.round((ptu ?? 0) * 100) } : {}) },
      {
        onSettled: () => {
          enVuelo.current = false
        },
      },
    )
  }

  const d = query.data
  return (
    <Card className="border-input" data-tour="isr-coeficiente">
      <CardContent className="py-4 space-y-3">
        <div className="flex items-center gap-2">
          <Percent className="h-4 w-4 text-muted-foreground" />
          <h2 className="text-sm font-semibold text-foreground">{t('isr.coeficiente.title')}</h2>
        </div>
        <p className="text-xs text-muted-foreground">{t('isr.coeficiente.description')}</p>
        <AvisoDeCarga query={query} hayDatos={lecturaLista} />
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <label htmlFor="isr-coef" className="block text-xs text-muted-foreground">
              {t('isr.coeficiente.coefLabel')}
            </label>
            <Input
              id="isr-coef"
              type="number"
              inputMode="decimal"
              min={0}
              max={9999.9999}
              step="0.0001"
              placeholder="0.0000"
              disabled={!editable}
              value={coef ?? ''}
              onChange={e => {
                editado.current.coef = true
                setCoef(parsePesos(e.target.value))
              }}
              className="h-10"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="isr-ptu" className="block text-xs text-muted-foreground">
              {t('isr.coeficiente.ptuLabel')}
            </label>
            <Input
              id="isr-ptu"
              type="number"
              inputMode="decimal"
              min={0}
              step="0.01"
              placeholder="0.00"
              disabled={!editable}
              value={ptu ?? ''}
              aria-invalid={!ptuValida}
              onChange={e => {
                editado.current.ptu = true
                setPtu(parsePesos(e.target.value))
              }}
              className="h-10"
            />
          </div>
        </div>
        <div className="flex items-center justify-between gap-3 pt-1">
          <p className="text-xs text-muted-foreground">
            {lecturaLista &&
              (d?.coeficiente != null && d.desde
                ? t('isr.coeficiente.vigente', { coef: d.coeficiente.toFixed(4), mes: nombreDelMes(d.desde, i18n.language) })
                : t('isr.coeficiente.sinCapturar'))}
            {lecturaLista && !puedeCambiar && <span className="block">{t('isr.coeficiente.soloLectura')}</span>}
            {!ptuValida && <span className="block text-destructive">{t('isr.coeficiente.ptuInvalida')}</span>}
          </p>
          {puedeCambiar && (
            <Button size="sm" onClick={onSave} disabled={!editable || coef === undefined || !ptuValida || nadaQueGuardar || guardando}>
              {guardando ? t('isr.coeficiente.saving') : t('isr.coeficiente.save', { mes })}
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  )
}

function IsrInner() {
  const { t, i18n } = useTranslation('reports')
  const { venue, fullBasePath } = useCurrentVenue()
  const { hasAccess } = useTierFeatureAccess('CFDI')
  const [period, setPeriod] = useState(() => mesFiscal(venue?.timezone))
  const [regime, setRegime] = useState<IsrRegime>('RESICO')

  const query = useIsrProvisional(period, regime, { enabled: hasAccess })
  const isrViejo = useLecturasViejas(isrKeys.all)
  const data = hasAccess ? query.data : SAMPLE
  const avisoTarjetas = data ? avisoDeTarjetasDelIsr(data, t) : undefined
  const needsFiscalSetup = hasAccess && query.data?.needsFiscalSetup
  // D18b: a la sociedad le falta un dato (el coeficiente de enero) o su RFC está en varias organizaciones: no hay número que enseñar,
  // ni siquiera el de la caché.
  const sinNumero = hasAccess ? codigoSinNumero(query.error) : null
  const mesSinCoeficiente = periodoSinCoeficiente(query.error) ?? `${period.slice(0, 4)}-01`
  const sociedad = regime === 'GENERAL' && !!data?.personaMoral
  // La sociedad acredita la retención ACUMULADA del ejercicio; `retencionesIsrCents` es la del mes (Codex código r2 #8).
  const retencionAcreditada = sociedad ? (data?.retencionesIsrAcumCents ?? data?.retencionesIsrCents) : data?.retencionesIsrCents


  return (
    <div className="p-4 space-y-5 bg-background">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-foreground">{t('isr.title')}</h1>
          <p className="text-sm text-muted-foreground">
            {data?.rfc
              ? t('subtitleSuffix', { base: t('isr.subtitle'), suffix: t('chartOfAccounts.rfcLabel', { rfc: data.rfc }) })
              : t('isr.subtitle')}
          </p>
        </div>
        <div className="space-y-1">
          <label htmlFor="isr-period" className="block text-[10px] text-muted-foreground">{t('trialBalance.period')}</label>
          <Input id="isr-period" type="month" value={period} onChange={e => setPeriod(e.target.value)} className="h-10 w-44" />
        </div>
      </header>

      {/* Selector de régimen — pills */}
      <div className="inline-flex rounded-full border border-input bg-muted/60 p-1">
        {(['RESICO', 'GENERAL'] as IsrRegime[]).map(r => (
          <button
            key={r}
            onClick={() => setRegime(r)}
            className={cn(
              'rounded-full px-4 py-1.5 text-sm font-medium transition-colors',
              regime === r ? 'bg-foreground text-background' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {t(`isr.regime.${r}`)}
          </button>
        ))}
      </div>

      <Actualizando query={isrViejo} />
      {query.data !== undefined && !sinNumero && <AvisoDeCarga query={query} hayDatos />}

      {sinNumero ? (
        <>
          <div
            className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/5 p-3 text-amber-700 dark:text-amber-400"
            data-tour="isr-sin-numero"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="space-y-1">
              <p className="text-sm font-semibold">
                {t(sinNumero === 'FALTA_COEFICIENTE_DE_UTILIDAD' ? 'isr.faltaCoeficiente.title' : 'isr.rfcVariasOrgs.title')}
              </p>
              <p className="text-xs font-medium">
                {sinNumero === 'FALTA_COEFICIENTE_DE_UTILIDAD'
                  ? t('isr.faltaCoeficiente.body', { mes: nombreDelMes(mesSinCoeficiente, i18n.language) })
                  : t('isr.rfcVariasOrgs.body')}
              </p>
            </div>
          </div>
          {sinNumero === 'FALTA_COEFICIENTE_DE_UTILIDAD' && <CoeficienteCard key={mesSinCoeficiente} period={mesSinCoeficiente} enabled={!!hasAccess} />}
        </>
      ) : query.data === undefined && hasAccess && !falloDeCarga(query) ? (
        <Skeleton className="h-72 rounded-2xl" />
      ) : query.data === undefined && hasAccess ? (
        // B4b (fallo 2 de la ronda 7; Codex r6 R6-2): pantalla de un mes, igual que el IVA. Con REPORT_TOO_LARGE / REPORT_TIMEOUT no hay
        // «rango más corto» que elegir: su propio texto. M-B: salvo una VENTA que pasa un tope, cuyo mensaje nombra el folio. Cualquier
        // otro error, el genérico.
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
          <div className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/5 p-3 text-amber-700 dark:text-amber-400">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <p className="text-xs font-medium">{t('isr.preliminarBanner')}</p>
          </div>

          {/* «No se causa ISR» sólo si de verdad no hay ISR causado: con ventas de meses anteriores el acumulado sí causa, aunque este
              mes no vendiera (Codex código r1 #12 y r2 #9). */}
          {data?.zeroActivity && !(data.isrCausadoCents > 0) && (
            <div className="flex items-start gap-2 rounded-lg border border-input bg-muted/40 p-3 text-foreground">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
              <p className="text-xs font-medium">{t('isr.zeroBody')}</p>
            </div>
          )}

          {/* Tarjetas de regalo (ruling B4): aviso informativo con las cifras que el estimado deja fuera o incluye. Texto del server en español;
              con el panel en otro idioma se arma con las mismas cifras y las llaves locales de `reports`. */}
          {avisoTarjetas && (
            <div className="flex items-start gap-2 rounded-lg border border-input bg-muted/40 p-3 text-foreground" data-tour="isr-gift-cards-notice">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
              <p className="text-xs font-medium">{avisoTarjetas}</p>
            </div>
          )}

          {regime === 'RESICO' && data?.excedeTopeResico && (
            <div className="flex items-start gap-2 rounded-lg border border-red-500/40 bg-red-500/5 p-3 text-red-700 dark:text-red-400">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <p className="text-xs font-medium">{t('isr.excedeTope')}</p>
            </div>
          )}

          <Card className="border-input">
            <CardContent className="py-4 space-y-3">
              <div className="flex items-center gap-2">
                <Receipt className="h-4 w-4 text-muted-foreground" />
                <h2 className="text-sm font-semibold text-foreground">{t(`isr.regime.${regime}`)}</h2>
              </div>

              {regime === 'RESICO' ? (
                <>
                  <Row label={t('isr.ingresosMes')} cents={data?.ingresosMesCents} hint={t('isr.ingresosMesHint')} />
                  <div className="flex items-center justify-between py-1 text-sm">
                    <span className="text-muted-foreground">{t('isr.tasaAplicada')}</span>
                    <span className="font-medium tabular-nums text-foreground">{((data?.tasaResico ?? 0) * 100).toFixed(2)}%</span>
                  </div>
                </>
              ) : sociedad ? (
                <>
                  <Row label={t('isr.ingresosAcum')} cents={data?.ingresosAcumCents} />
                  <div className="flex items-start justify-between gap-3 py-1">
                    <div className="min-w-0">
                      <span className="text-sm text-muted-foreground">{t('isr.coeficienteRow')}</span>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {data?.coeficienteDeUtilidad === 0
                          ? t('isr.coeficienteCero')
                          : t('isr.coeficienteDesdeHint', {
                              mes: data?.coeficienteDesde ? nombreDelMes(data.coeficienteDesde, i18n.language) : '',
                            })}
                      </p>
                    </div>
                    <span className="shrink-0 text-sm tabular-nums text-foreground">{(data?.coeficienteDeUtilidad ?? 0).toFixed(4)}</span>
                  </div>
                  {(data?.ptuAplicadaCents ?? 0) > 0 && (
                    <Row label={t('isr.ptuAplicada')} cents={data?.ptuAplicadaCents} hint={t('isr.ptuAplicadaHint')} />
                  )}
                  {(data?.perdidasFiscalesAplicadaCents ?? 0) > 0 && (
                    <Row label={t('isr.perdidasAnteriores')} cents={data?.perdidasFiscalesAplicadaCents} hint={t('isr.perdidasHint')} />
                  )}
                  <Row label={t('isr.utilidadFiscal')} cents={data?.utilidadFiscalCents} hint={t('isr.utilidadSociedadHint')} strong />
                  <Row label={t('isr.isrCausadoSociedad')} cents={data?.isrCausadoCents} />
                  <Row
                    label={t('isr.pagosPreviosSociedad')}
                    cents={data?.pagosProvisionalesPreviosCents}
                    hint={t('isr.pagosPreviosSociedadHint')}
                  />
                </>
              ) : (
                <>
                  <Row label={t('isr.ingresosAcum')} cents={data?.ingresosAcumCents} />
                  <Row label={t('isr.deduccionesAcum')} cents={data?.deduccionesAcumCents} hint={t('isr.deduccionesHint')} />
                  {/* Sin «Costo de ventas»: la persona física deduce la compra pagada (D18) y el servidor lo manda en 0; el aviso dice cuánto costo hubo. */}
                  {(data?.deduccionInversionesAcumCents ?? 0) > 0 && (
                    <Row label={t('isr.deduccionInversiones')} cents={data?.deduccionInversionesAcumCents} hint={t('isr.deduccionInversionesHint')} />
                  )}
                  {(data?.perdidasFiscalesAplicadaCents ?? 0) > 0 && (
                    <Row label={t('isr.perdidasAnteriores')} cents={data?.perdidasFiscalesAplicadaCents} hint={t('isr.perdidasHint')} />
                  )}
                  <Row label={t('isr.utilidadFiscal')} cents={data?.utilidadFiscalCents} strong />
                  <Row label={t('isr.isrCausadoAcum')} cents={data?.isrCausadoCents} />
                  <Row label={t('isr.pagosPrevios')} cents={data?.pagosProvisionalesPreviosCents} hint={t('isr.pagosPreviosHint')} />
                </>
              )}

              {(retencionAcreditada ?? 0) > 0 && (
                <Row
                  label={t('isr.retencionesIsr')}
                  cents={retencionAcreditada}
                  hint={t(sociedad ? 'isr.retencionesIsrSociedadHint' : 'isr.retencionesIsrHint')}
                />
              )}

              <div className="mt-2 rounded-lg bg-muted/40 px-3 py-2">
                <div className="text-xs text-muted-foreground">{t('isr.isrAPagar')}</div>
                <div className="mt-0.5 text-2xl font-semibold tabular-nums text-foreground">{Currency(data?.isrAPagarCents ?? 0, true)}</div>
              </div>
            </CardContent>
          </Card>

          {/* Su llave no puede ser la del coeficiente: con dos iguales, React dejaba en pantalla la tarjeta del mes anterior. */}
          <RetencionCard key={`retencion-${period}`} period={period} enabled={!!hasAccess} sociedad={sociedad} />
          {sociedad && <CoeficienteCard key={period} period={period} enabled={!!hasAccess} />}
          {regime === 'GENERAL' && <PerdidasCard enabled={!!hasAccess} />}
        </>
      )}

      <Card className="border-input">
        <CardContent className="py-3 space-y-1 text-xs text-muted-foreground">
          <p>{t('isr.disclosureEstimate')}</p>
          <p>{t('isr.disclosureRegime')}</p>
          <p>{t('isr.disclosureTariff')}</p>
        </CardContent>
      </Card>
    </div>
  )
}

/**
 * ISR · Pago provisional — estimación del ISR del periodo. RESICO (tasa por tramo) o GENERAL: persona física, utilidad × tarifa
 * art-96; sociedad (D18b), ingresos × coeficiente de utilidad − PTU − pérdidas, al 30 %. Gated PREMIUM (FeatureGate CFDI). Es
 * estimación; lo valida el contador.
 */
export default function Isr() {
  return (
    <FeatureGate feature="CFDI">
      <IsrInner />
    </FeatureGate>
  )
}
