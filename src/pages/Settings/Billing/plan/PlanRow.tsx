// src/pages/Settings/Billing/plan/PlanRow.tsx
import { useTranslation } from 'react-i18next'
import { AlertCircle } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { salesWhatsAppLink } from '@/config/plan-catalog'
import type { PlanOrigin, PlanState } from '@/services/features.service'
import type { FeatureGrid, HybridReplacementOptions } from '@/services/hybridBilling.service'
import { useVenueDateTime } from '@/utils/datetime'
import { getIntlLocale } from '@/utils/i18n-locale'
import { sinIva } from '@/lib/sinIva'
import { usePlanOffer, useNombresDelPlan } from '@/hooks/usePlanOffer'
import { basicNotice, planPillPrice, tierFeatureCount, type PlanTarget } from './planActions'

const TIERS: PlanTarget[] = ['FREE', 'PRO', 'PREMIUM']

export interface PlanRowProps {
  origin: PlanOrigin
  planState: PlanState | undefined
  grandfathered: boolean
  grid: FeatureGrid | undefined
  replacements: HybridReplacementOptions | undefined
  classicRejected: boolean
  current: PlanTarget
  selected: PlanTarget
  onSelect: (tier: PlanTarget) => void
  interval: 'monthly' | 'annual'
  onIntervalChange: (interval: 'monthly' | 'annual') => void
  canManage: boolean
  /** «Gestionar Suscripciones» y «Gestionar Métodos de Pago»: lo que pide el portal de Stripe (hz:a3cf9914:D31). */
  canCard: boolean
  busy: boolean
  onCancel: () => void
  onReactivate: () => void
  onUpdatePayment: () => void
  /** What the selection quotes at list price (spec §5): the pill shows the price the quote will carry. */
  preferList?: string[]
  /** Plan Básico: «Contratar Básico» desde Gratis (abre la compra híbrida con el Básico). */
  onBuyBasic?: () => void
  /** Plan Básico: «Terminar mi Pro al acabar el periodo» (último periodo con descuento). */
  onEndProForBasic?: () => void
}

/** "Tu plan": three choices with what each one costs today, and the status of the one obligation behind it (spec §4.2). */
export function PlanRow(props: PlanRowProps) {
  const { t, i18n } = useTranslation('billing')
  const { formatDate } = useVenueDateTime()
  const { origin, planState, grandfathered, current, selected, canManage, busy } = props
  const money = (value: number) => new Intl.NumberFormat(getIntlLocale(i18n.language), { style: 'currency', currency: 'MXN' }).format(value)
  const oferta = usePlanOffer()
  const tierName = useNombresDelPlan(planState?.cotizacion)
  const pro = tierName('PRO')
  const originTier = origin.tier ? tierName(origin.tier) : ''
  const until = origin.cancelAt ?? origin.currentPeriodEnd
  const untilText = until ? formatDate(until) : null
  // D4 + D6 (5-nov-2026): sólo `suspended` está sin acceso. `past_due` lo CONSERVA (gracia de cobranza o en espera del
  // 4.º intento de Stripe): decir ahí «el acceso está en pausa» era falso.
  const suspended = origin.kind === 'CLASSIC' && planState?.state === 'suspended'
  const pagoPendiente = origin.kind === 'CLASSIC' && planState?.state === 'past_due'
  const graciaHasta = pagoPendiente && planState?.gracePeriodEndsAt ? formatDate(planState.gracePeriodEndsAt) : null
  // Mensual/Anual only matters to the classic checkout: a paid plan picked while on Gratis.
  const quedarseConLaPrueba = origin.kind === 'COMP' && !!origin.firstChargeAt && selected === current
  // B2: con la prueba ya terminada en Stripe (la baja no llegó), «Tu plan» compra como desde Gratis: también elige mensual o anual.
  const cotizacion = planState?.cotizacion
  const pruebaTerminada = cotizacion?.estadoDeLaPrueba?.estado === 'TERMINADA'
  const showInterval =
    (origin.kind === 'NONE' || quedarseConLaPrueba || pruebaTerminada) && !grandfathered && !props.classicRejected && selected !== 'FREE'
  const priceInput = {
    origin,
    grandfathered,
    grid: props.grid,
    replacements: props.replacements,
    classicRejected: props.classicRejected,
    interval: props.interval,
    preferList: props.preferList,
    cotizacion,
    oferta,
  }
  // D5: con un cupón vigente, lo que paga, hasta cuándo y el precio después — nunca sólo el precio de lista.
  const descuento = origin.kind === 'CLASSIC' ? origin.discount : null
  const discountText =
    descuento && origin.price
      ? descuento.duration === 'repeating' && descuento.endsAt
        ? t('plan.row.discountUntil', {
            price: money(descuento.gross),
            date: formatDate(descuento.endsAt),
            list: money(origin.price.gross),
          })
        : descuento.duration === 'forever'
          ? t('plan.row.discountForever', { price: money(descuento.gross) })
          : t('plan.row.discountOnce', { price: money(descuento.gross), list: money(origin.price.gross) })
      : null
  const basic = basicNotice(planState, origin)
  const statusText =
    basic?.kind === 'TRIAL_ENDS_FREE'
      ? basic.date
        ? t('plan.basic.trialEnds', { date: formatDate(basic.date) })
        : t('plan.basic.trialEndsNoDate')
      : origin.kind === 'COMP'
        ? untilText
          ? t('plan.row.comp', { tier: originTier, date: untilText })
          : t('plan.row.compNoDate', { tier: originTier })
        : origin.cancelAt
          ? t(origin.kind === 'CONTRACT' ? 'plan.row.endsContract' : 'plan.row.endsClassic', { tier: originTier, date: untilText })
          : origin.faltaTarjeta && (planState?.trialEndsAt ?? until)
            ? // B2: una prueba SIN tarjeta no «se renueva»: Stripe la cancela si nadie pone la tarjeta.
              t('plan.row.trialNoCard', { date: formatDate(planState?.trialEndsAt ?? until), tier: originTier })
            : pruebaTerminada
              ? // B2 (b2-r6 #4): Stripe ya terminó la prueba (la baja no llegó): ni «se renueva» ni «primer cobro».
                null
              : untilText
                ? // D3 full-testing WARN 3: en prueba con tarjeta, esa fecha es el PRIMER cobro, no una renovación.
                  planState?.state === 'trial'
                  ? t('plan.row.firstChargeOn', { date: untilText })
                  : t('currentPlan.renewsOn', { date: untilText })
                : null

  return (
    <section className="space-y-3" data-tour="plan-row">
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-sm text-muted-foreground">{t('plan.row.label')}</span>
        <div role="radiogroup" aria-label={t('plan.chooseAria')} className="flex flex-wrap gap-2">
          {TIERS.map(tier => {
            const price = planPillPrice(tier, priceInput)
            const isSelected = selected === tier
            // Con un contrato del Básico, «Gratis» ES el Básico: su nombre y su precio + IVA, nunca «Gratis $0».
            const comoBasico = tier === 'FREE' && basic?.kind === 'CURRENT'
            return (
              <button
                key={tier}
                type="button"
                role="radio"
                aria-checked={isSelected}
                // A purchase on its way keeps the plan it was reviewed with (D6, 5-nov).
                disabled={grandfathered || !canManage || busy || suspended}
                onClick={() => props.onSelect(tier)}
                data-tour={`plan-option-${tier.toLowerCase()}`}
                className={cn(
                  'flex flex-wrap items-center gap-2 rounded-xl border border-input bg-card px-4 py-2.5 text-left text-sm transition-colors',
                  isSelected ? 'border-foreground ring-1 ring-foreground' : 'hover:bg-muted/50',
                  'disabled:cursor-not-allowed disabled:opacity-60',
                )}
              >
                <span
                  aria-hidden
                  className={cn('h-3.5 w-3.5 rounded-full border', isSelected ? 'border-[5px] border-foreground' : 'border-input')}
                />
                {comoBasico ? (
                  <>
                    <span className="font-semibold">{basic.name}</span>
                    {basic.price != null && (
                      <>
                        <span className="whitespace-nowrap tabular-nums">
                          {money(basic.price)}
                          {t('plan.perMonth')}
                        </span>
                        <span className="whitespace-nowrap text-xs text-muted-foreground">{t('plan.plusIva')}</span>
                      </>
                    )}
                  </>
                ) : (
                  <>
                    <span className="font-semibold">{tierName(tier)}</span>
                    {price.fueraDeVenta ? (
                      // B2 (revisiones 2 y 3): no se puede comprar hoy (fuera de venta, u otro plan durante la prueba): ni su precio
                      // ni el del catálogo.
                      <span className="whitespace-nowrap text-xs text-muted-foreground">
                        {t(price.duranteLaPrueba ? 'plan.notDuringTrial' : 'plan.notOnSale')}
                      </span>
                    ) : price.sinMonto ? null : (
                      // B4: sin la oferta del SERVIDOR (cargando o sin dato) no hay monto: ni $0.00 ni el de hoy.
                      <>
                        <span className="whitespace-nowrap tabular-nums">
                          {money(price.ivaAparte ? sinIva(price.amount) : price.amount)}
                          {tier !== 'FREE' && (price.per === 'year' ? t('plan.perYear') : t('plan.perMonth'))}
                        </span>
                        {tier !== 'FREE' && (
                          <span className="whitespace-nowrap text-xs text-muted-foreground">
                            {t(price.ivaAparte ? 'plan.plusIva' : 'plan.ivaIncluded')}
                          </span>
                        )}
                      </>
                    )}
                  </>
                )}
                {props.grid && !comoBasico && (
                  <span className="text-xs text-muted-foreground">
                    {t('plan.row.features', { count: tierFeatureCount(props.grid.entries, tier) })}
                  </span>
                )}
                {current === tier && <Badge variant="soft">{t('plan.row.current')}</Badge>}
              </button>
            )
          })}
        </div>
        {showInterval && (
          <div className="flex rounded-lg border border-input p-0.5 text-sm" role="group" data-tour="plan-interval">
            {(['monthly', 'annual'] as const).map(value => (
              <button
                key={value}
                type="button"
                aria-pressed={props.interval === value}
                disabled={busy}
                onClick={() => props.onIntervalChange(value)}
                className={cn(
                  'rounded-md px-3 py-1 disabled:cursor-not-allowed disabled:opacity-60',
                  props.interval === value && 'bg-foreground text-background',
                )}
              >
                {t(`plan.billing.${value}`)}
              </button>
            ))}
          </div>
        )}
        <a
          className="ml-auto text-sm underline"
          href={salesWhatsAppLink('Hola, quiero el plan Enterprise de Avoqado para varias sucursales.')}
          target="_blank"
          rel="noreferrer"
          data-tour="plan-enterprise"
        >
          {t('plan.row.enterprise')}
        </a>
      </div>

      {grandfathered ? (
        <p className="text-sm text-muted-foreground" data-tour="plan-status">
          {t('plan.row.founder')}
        </p>
      ) : origin.kind === 'NONE' ? null : (
        <div className="flex flex-wrap items-center gap-3 text-sm" data-tour="plan-status">
          {suspended ? (
            <p role="alert" className="flex items-center gap-2 text-destructive">
              <AlertCircle className="h-4 w-4" />
              {t('plan.row.paymentPending')}
            </p>
          ) : pagoPendiente ? (
            <p role="alert" className="flex items-center gap-2 text-destructive">
              <AlertCircle className="h-4 w-4" />
              {graciaHasta ? t('plan.row.paymentPendingUntil', { date: graciaHasta }) : t('plan.row.paymentPendingNoDate')}
            </p>
          ) : origin.kind === 'CONTRACT' && origin.paymentIssue ? (
            <p role="alert" className="flex items-center gap-2 text-destructive">
              <AlertCircle className="h-4 w-4" />
              {t('hybrid.fundingIssue')}
            </p>
          ) : (
            <>
              {statusText && <p className="text-muted-foreground">{statusText}</p>}
              {discountText && (
                <p className="text-muted-foreground" data-tour="plan-discount">
                  {discountText}
                </p>
              )}
            </>
          )}
          {/* Debiendo no hay «Reanudar»: lo que regresa el plan es pagar. Cancelar sí: Stripe deja de intentar el cobro. */}
          {origin.kind === 'CLASSIC' &&
            !((suspended || pagoPendiente) && origin.cancelAt) &&
            (origin.cancelAt ? (
              <Button size="sm" disabled={!canManage || busy} onClick={props.onReactivate} data-tour="plan-reactivate">
                {basic?.kind === 'TRIAL_ENDS_FREE' ? t('plan.basic.stayPro', { pro }) : t('plan.row.resume')}
              </Button>
            ) : (
              <Button size="sm" variant="outline" disabled={!canManage || busy} onClick={props.onCancel} data-tour="plan-cancel">
                {t('currentPlan.actions.cancel')}
              </Button>
            ))}
          {origin.kind === 'CLASSIC' && (
            <Button
              size="sm"
              variant="outline"
              disabled={!canManage || !props.canCard || busy}
              onClick={props.onUpdatePayment}
              data-tour="plan-update-payment"
            >
              {t('currentPlan.actions.updatePayment')}
            </Button>
          )}
          {origin.kind === 'CONTRACT' && !origin.cancelAt && (
            <Button size="sm" variant="outline" disabled={!canManage || busy} onClick={props.onCancel} data-tour="plan-cancel">
              {t('hybrid.cancelContract')}
            </Button>
          )}
        </div>
      )}
      {/* hz:a3cf9914:D31: apagado se explica, con las dos casillas que pide (Codex r5 #5: también si faltan las dos). */}
      {origin.kind === 'CLASSIC' && !props.canCard && (
        <p className="text-xs text-muted-foreground" data-tour="plan-card-permission">
          {t('plan.selection.cardPermission')}
        </p>
      )}

      {basic && basic.kind !== 'TRIAL_ENDS_FREE' && !grandfathered && (
        <div className="flex flex-wrap items-center gap-3 text-sm" data-tour="plan-basic">
          {basic.kind === 'CURRENT' && (
            <>
              <p className="font-medium">
                {basic.price != null
                  ? t('plan.basic.current', { name: basic.name, price: money(basic.price) })
                  : t('plan.basic.currentNoPrice', { name: basic.name })}
              </p>
              {!basic.active && <p className="text-muted-foreground">{t('plan.basic.inactive', { name: basic.name })}</p>}
              <Button size="sm" disabled={!canManage || busy} onClick={() => props.onSelect('PRO')} data-tour="plan-basic-upgrade">
                {t('plan.basic.upgrade', { pro })}
              </Button>
            </>
          )}
          {basic.kind === 'BUY' && (
            <>
              <p className="text-muted-foreground">{t('plan.basic.buyCopy', { price: money(basic.price) })}</p>
              <Button size="sm" disabled={!canManage || busy || !props.onBuyBasic} onClick={props.onBuyBasic} data-tour="plan-basic-buy">
                {t('plan.basic.buy')}
              </Button>
            </>
          )}
          {basic.kind === 'AFTER_PRO' && <p className="text-muted-foreground">{t('plan.basic.afterPro', { price: money(basic.price) })}</p>}
          {basic.kind === 'CAN_END_PRO' && (
            <>
              <p className="font-medium">{t('plan.basic.preferBasic')}</p>
              <p className="text-muted-foreground">{t('plan.basic.preferBasicCopy', { price: money(basic.price), pro })}</p>
              <Button
                size="sm"
                variant="outline"
                disabled={!canManage || busy || !props.onEndProForBasic}
                onClick={props.onEndProForBasic}
                data-tour="plan-basic-end-pro"
              >
                {t('plan.basic.endPro', { pro })}
              </Button>
              <p className="w-full text-muted-foreground">{t('plan.basic.endProSeats')}</p>
            </>
          )}
          {basic.kind === 'DISCOUNT_CONTINUES' && (
            <p className="text-muted-foreground">
              {basic.date ? t('plan.basic.discountUntil', { date: formatDate(basic.date) }) : t('plan.basic.discountNoDate')}
            </p>
          )}
          {!canManage && ['CURRENT', 'BUY', 'CAN_END_PRO'].includes(basic.kind) && (
            <p className="w-full text-muted-foreground">{t('hybrid.permission')}</p>
          )}
        </div>
      )}
    </section>
  )
}
