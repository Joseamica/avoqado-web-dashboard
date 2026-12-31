import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import type { CotizacionVista, FichaVista, PiezaVista, TasaDeEncargo } from '@/types/workOrder'
import { Currency } from '@/utils/currency'
import { useVenueDateTime } from '@/utils/datetime'
import { gananciaDe } from '../cotizador/calculo'
import { useDias } from '../useDias'

/** Las que hay: lo aprobado, lo mandado que falta aprobar y el borrador. En ese orden, que es el de sus números. */
export function Cotizaciones({ ficha: { agreed, pending, draft } }: { ficha: FichaVista }) {
  const { t } = useTranslation('workOrders')
  return (
    <>
      {agreed && <Cotizacion version={agreed} titulo={t('detail.versions.agreed')} />}
      {pending && <Cotizacion version={pending} titulo={t(`detail.versions.${pending.expired ? 'pendingExpired' : 'pending'}`)} />}
      {draft && <Cotizacion version={draft} titulo={t('detail.versions.draft')} />}
    </>
  )
}

function Cotizacion({ version: v, titulo }: { version: CotizacionVista; titulo: string }) {
  const { t } = useTranslation('workOrders')
  const { formatDate } = useVenueDateTime()
  const { dia, entrega } = useDias()
  const id = useId()
  // Quién de aquí la aprobó lo dice el historial: la cotización sólo trae el nombre que escribió el cliente.
  const cuando = v.acceptedAt
    ? t(v.acceptedVia === 'LINK' ? 'detail.versions.approvedByLink' : 'detail.versions.approvedByStaff', {
        name: v.acceptedByName,
        date: formatDate(v.acceptedAt),
      })
    : v.sentAt && t('detail.versions.sentOn', { date: formatDate(v.sentAt) })
  const datos: [string, string][] = [
    [t('detail.versions.deposit'), Currency(v.depositAmount)],
    [t('detail.delivery.title'), entrega(v)],
    // Aprobada ya no vence.
    ...(v.acceptedAt ? [] : [[t(`detail.versions.${v.expired ? 'expiredOn' : 'validUntil'}`), dia(v.validUntil)] as [string, string]]),
    [t('detail.versions.tax'), t(`settings.quote.taxOptions.${v.ivaTratamiento}`)],
  ]
  return (
    <section aria-labelledby={id} className="flex flex-col gap-5 rounded-2xl border border-input bg-card p-4 md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
        <div className="min-w-0">
          <h2 id={id} className="text-base font-semibold">
            {titulo}
          </h2>
          <p className="text-sm text-muted-foreground">{t('detail.versions.number', { n: v.number })}</p>
          {cuando && <p className="text-sm text-muted-foreground">{cuando}</p>}
        </div>
        <p className="text-2xl font-semibold tabular-nums">
          <span className="sr-only">{t('detail.versions.total')} </span>
          <span>{Currency(v.total)}</span>
        </p>
      </div>

      <dl className="grid grid-cols-2 gap-x-6 gap-y-4 text-sm sm:grid-cols-4">
        {datos.map(([dato, valor]) => (
          <div key={dato} className="min-w-0">
            <dt className="text-muted-foreground">{dato}</dt>
            <dd className="font-medium first-letter:uppercase">{valor}</dd>
          </div>
        ))}
      </dl>

      <ul className="flex flex-col divide-y divide-border border-y border-border">
        {v.pieces.map(p => (
          <Pieza key={p.itemId} pieza={p} tasa={v.ivaTratamiento} />
        ))}
      </ul>

      {v.terms && (
        <div className="text-sm">
          <h3 className="text-muted-foreground">{t('detail.versions.terms')}</h3>
          <p className="whitespace-pre-line break-words">{v.terms}</p>
        </div>
      )}
    </section>
  )
}

const RENGLON = 'flex items-baseline justify-between gap-4'

function Pieza({ pieza: p, tasa }: { pieza: PiezaVista; tasa: TasaDeEncargo }) {
  const { t } = useTranslation('workOrders')
  const costs = p.costs?.lines.length ? p.costs : null
  const ganancia = costs && gananciaDe(p.total, costs, tasa)
  return (
    <li className="flex flex-col gap-3 py-4 text-sm">
      <div className={RENGLON}>
        <h3 className="min-w-0 break-words font-medium">{p.title}</h3>
        <span className="font-medium tabular-nums">{Currency(p.total)}</span>
      </div>

      {p.fields.length > 0 && (
        <div className="flex flex-col gap-1">
          {p.fields.map(f => (
            <div key={f.key} className="flex flex-wrap gap-x-2 break-words">
              <span className="text-muted-foreground">{f.label}:</span>
              <span className="min-w-0 break-words">{f.value}</span>
              {!f.visibleToCustomer && <span className="text-muted-foreground">({t('detail.versions.private')})</span>}
            </div>
          ))}
        </div>
      )}

      <ul className="flex flex-col gap-1">
        {p.lines.map((l, i) => (
          <li key={i} className={RENGLON}>
            <span className="min-w-0 break-words">
              <span>{l.concept}</span>
              {l.quantity !== 1 && (
                <span className="text-muted-foreground">
                  {' '}
                  · {l.quantity} × {Currency(l.unitPrice)}
                </span>
              )}
            </span>
            <span className="tabular-nums">{Currency(l.amount)}</span>
          </li>
        ))}
      </ul>

      {costs && ganancia && (
        <div className="flex flex-col gap-1 rounded-lg bg-muted/50 p-3">
          <h4 className="font-medium">{t('quote.costs.title')}</h4>
          <p className="text-muted-foreground">{t('quote.costs.hint')}</p>
          <ul className="flex flex-col gap-1">
            {costs.lines.map((c, i) => (
              <li key={i} className="flex flex-wrap justify-between gap-x-4 break-words">
                <span className="min-w-0 break-words">{c.concept}</span>
                <span className="text-muted-foreground tabular-nums">
                  {t('detail.versions.costLine', { quantity: c.quantity, unit: c.unit, price: Currency(c.unitCost) })}
                  {c.extraPercent > 0 && <> · {t('detail.versions.costExtra', { percent: c.extraPercent })}</>}
                </span>
              </li>
            ))}
          </ul>
          <p className={ganancia.pesos < 0 ? 'text-destructive' : undefined}>
            {ganancia.pesos < 0
              ? t('quote.costs.loss', { amount: Currency(-ganancia.pesos) })
              : t(ganancia.porcentaje === null ? 'quote.costs.profitOnly' : 'quote.costs.profit', {
                  amount: Currency(ganancia.pesos),
                  percent: ganancia.porcentaje,
                })}
          </p>
        </div>
      )}
    </li>
  )
}
