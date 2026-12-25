// El estado de un plan de hoy (fecha, aviso y botones): lo pintan la fila de hoy (PlanRow) y «Tu plan» con planes libres.
import { useTranslation } from 'react-i18next'
import { AlertCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useVenueDateTime } from '@/utils/datetime'
import { getIntlLocale } from '@/utils/i18n-locale'
import { useNombresDelPlan } from '@/hooks/usePlanOffer'
import { describirPrueba } from './describirPrueba'
import { basicNotice } from './planActions'
import type { PlanRowProps } from './PlanRow'

export type EstadoDelPlanDeHoyProps = Pick<
  PlanRowProps,
  'origin' | 'planState' | 'grandfathered' | 'canManage' | 'canCard' | 'busy' | 'onCancel' | 'onReactivate' | 'onUpdatePayment'
> & {
  /** Sólo con planes libres: ahí no hay «Tu selección», así que el monto de la prueba y «Poner mi tarjeta» van aquí. */
  onPonerTarjeta?: () => void
  /** Ya se le pidió a Stripe su página: el botón lo dice mientras espera. */
  abriendoTarjeta?: boolean
}

export function EstadoDelPlanDeHoy(props: EstadoDelPlanDeHoyProps) {
  const { t, i18n } = useTranslation('billing')
  const { formatDate } = useVenueDateTime()
  const { origin, planState, grandfathered, canManage, busy } = props
  const money = (value: number) => new Intl.NumberFormat(getIntlLocale(i18n.language), { style: 'currency', currency: 'MXN' }).format(value)
  const tierName = useNombresDelPlan(planState?.cotizacion)
  const pro = tierName('PRO')
  const originTier = origin.tier ? tierName(origin.tier) : ''
  const until = origin.cancelAt ?? origin.currentPeriodEnd
  const untilText = until ? formatDate(until) : null
  const suspended = origin.kind === 'CLASSIC' && planState?.state === 'suspended'
  const pagoPendiente = origin.kind === 'CLASSIC' && planState?.state === 'past_due'
  const graciaHasta = pagoPendiente && planState?.gracePeriodEndsAt ? formatDate(planState.gracePeriodEndsAt) : null
  // Canceló debiendo (founder, 21-dic): Stripe ya no lo intenta y conserva el plan hasta su gracia. No se le pide la tarjeta «para no
  // perderlo» (hz:126035cb:D22); si cambia de opinión, lo que lo regresa es pagar.
  const canceloDebiendo = (suspended || pagoPendiente) && !!origin.cancelAt
  const pruebaTerminada = planState?.cotizacion?.estadoDeLaPrueba?.estado === 'TERMINADA'
  // Una cancelación o un pago pendiente se dicen en este mismo renglón: entonces no se habla de la prueba ni se pide la tarjeta.
  const prueba =
    props.onPonerTarjeta && !origin.cancelAt && !suspended && !pagoPendiente ? planState?.cotizacion?.estadoDeLaPrueba : undefined
  const textoDeLaPrueba = prueba ? describirPrueba(prueba, { t, formatDate, money }) : null
  // Nunca «Poner mi tarjeta» sin decir cuánto se cobrará: sin el monto de Stripe se queda «Actualizar método de pago».
  const sinTarjeta = prueba?.estado === 'SIN_TARJETA'
  const ponerTarjeta = sinTarjeta && textoDeLaPrueba ? props.onPonerTarjeta : undefined
  // D5: con un cupón vigente, lo que paga, hasta cuándo y el precio después — nunca sólo el precio de lista.
  // Con el plan ya cancelado no hay otro cobro: el descuento no se nombra.
  const descuento = origin.kind === 'CLASSIC' && !origin.cancelAt ? origin.discount : null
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
    textoDeLaPrueba ??
    (basic?.kind === 'TRIAL_ENDS_FREE'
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
                : null)

  return (
    <>
      {grandfathered ? (
        <p className="text-sm text-muted-foreground" data-tour="plan-status">
          {t('plan.row.founder')}
        </p>
      ) : origin.kind === 'NONE' ? null : (
        <div className="flex flex-wrap items-center gap-3 text-sm" data-tour="plan-status">
          {canceloDebiendo ? (
            <p className="text-muted-foreground">
              {graciaHasta
                ? t('plan.row.owesCancelled', { tier: originTier, date: graciaHasta })
                : t('plan.row.owesCancelledNoDate', { tier: originTier })}
            </p>
          ) : suspended ? (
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
          ) : origin.unpaidRenewal && origin.currentPeriodEnd ? (
            <p role="alert" className="flex items-center gap-2 text-destructive">
              <AlertCircle className="h-4 w-4" />
              {t('hybrid.unpaidRenewal', { date: formatDate(origin.currentPeriodEnd) })}
            </p>
          ) : (
            <>
              {statusText && (
                <p className="text-muted-foreground">
                  {statusText}
                  {sinTarjeta && ` ${t('plan.selection.trialNoCardThenFree')}`}
                </p>
              )}
              {discountText && (
                <p className="text-muted-foreground" data-tour="plan-discount">
                  {discountText}
                </p>
              )}
            </>
          )}
          {ponerTarjeta && (
            <Button size="sm" disabled={!canManage || !props.canCard || busy} onClick={ponerTarjeta} data-tour="plan-add-card">
              {t(props.abriendoTarjeta ? 'plan.selection.addCardOpening' : 'plan.selection.addCard')}
            </Button>
          )}
          {/* Debiendo no hay «Reanudar»: lo que regresa el plan es pagar. Cancelar sí: Stripe deja de intentar el cobro. */}
          {origin.kind === 'CLASSIC' &&
            !canceloDebiendo &&
            (origin.cancelAt ? (
              <Button size="sm" disabled={!canManage || busy} onClick={props.onReactivate} data-tour="plan-reactivate">
                {basic?.kind === 'TRIAL_ENDS_FREE' ? t('plan.basic.stayPro', { pro }) : t('plan.row.resume')}
              </Button>
            ) : (
              <Button size="sm" variant="outline" disabled={!canManage || busy} onClick={props.onCancel} data-tour="plan-cancel">
                {t('currentPlan.actions.cancel')}
              </Button>
            ))}
          {origin.kind === 'CLASSIC' && !ponerTarjeta && (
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
          {ponerTarjeta && (
            <p className="w-full text-xs text-muted-foreground" data-tour="plan-portal-note">
              {t('plan.selection.portalNote')}
            </p>
          )}
        </div>
      )}
      {/* hz:a3cf9914:D31: apagado se explica, con las dos casillas que pide (Codex r5 #5: también si faltan las dos). */}
      {origin.kind === 'CLASSIC' && !props.canCard && (
        <p className="text-xs text-muted-foreground" data-tour="plan-card-permission">
          {t('plan.selection.cardPermission')}
        </p>
      )}
    </>
  )
}
