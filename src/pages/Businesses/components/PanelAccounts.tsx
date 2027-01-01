import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { SummaryQueryBoundary } from '@/components/SummaryQueryBoundary'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { fmtPesos } from '@/lib/fmtPesos'
import { cn } from '@/lib/utils'
import type { PanelDeNegocios } from '@/services/businessPanel.service'
import type { FormatosDelPanel } from '../formatosDelPanel'

const DE_ENTRADA = 8

/** A qué cuenta entró lo cobrado en el periodo. Con un SERVIDOR anterior no viene el dato y no hay tarjeta. */
export function PanelAccounts({
  panel,
  f,
  onRetry,
  reintentando,
}: {
  panel: PanelDeNegocios
  f: FormatosDelPanel
  onRetry: () => void
  reintentando: boolean
}) {
  const { t } = useTranslation('businesses')
  const [todas, setTodas] = useState(false)
  // «Ver las 14» desaparece al tocarlo: el foco pasa a la primera cuenta nueva.
  const primeraNueva = useRef<HTMLLIElement>(null)
  useEffect(() => {
    if (todas) primeraNueva.current?.focus()
  }, [todas])

  const datos = panel.accounts
  if (datos === undefined) return null

  const cuentas = datos?.accounts ?? []
  const mayor = Math.max(0, ...cuentas.map(c => c.collected))
  // De `venueOptions`: una cerrada que no sale en `venues` puede traer dinero en una cuenta.
  const donde = cuentas.map(c =>
    c.venueIds.length > 1
      ? t('table.venues', { count: c.venueIds.length })
      : panel.venueOptions.find(v => v.venueId === c.venueIds[0])?.name,
  )
  /** La razón social si viene; con el nombre repetido, la sucursal, y si también coincide, la afiliación. */
  const detalle = (i: number) => {
    const { name, legalName, affiliation } = cuentas[i]
    const tocayas = cuentas.flatMap((otra, j) => (j !== i && otra.name === name ? [j] : []))
    return [
      legalName,
      tocayas.length > 0 && donde[i],
      affiliation && tocayas.some(j => donde[j] === donde[i]) && t('accounts.affiliation', { numero: affiliation }),
    ]
      .filter(Boolean)
      .join(' · ')
  }
  const aparte = datos
    ? [
        { llave: 'cash', importe: datos.cash, ayuda: '' },
        { llave: 'online', importe: datos.online, ayuda: t('accounts.onlineHelp') },
        { llave: 'other', importe: datos.other, ayuda: t('accounts.otherHelp') },
      ].filter(r => r.importe !== 0)
    : []
  const foraneas = datos?.foreign ?? []
  const renglon = (nombre: string, ayuda: string, importe: string) => (
    <div className="flex justify-between gap-3">
      <div className="min-w-0">
        <p className="font-semibold wrap-break-word">{nombre}</p>
        {ayuda && <p className="text-xs text-muted-foreground wrap-break-word">{ayuda}</p>}
      </div>
      <span className="shrink-0 font-semibold tabular-nums">{importe}</span>
    </div>
  )

  return (
    <Card role="region" aria-labelledby="panel-cuentas" className="rounded-2xl border-input p-4 md:p-5">
      <div className="mb-3">
        <h2 id="panel-cuentas" className="font-semibold">
          {t(f.deHoy ? 'accounts.titleToday' : 'accounts.title')}
        </h2>
        {!f.deHoy && <p className="text-xs text-muted-foreground">{f.periodo}</p>}
        <p className="text-xs text-muted-foreground">{t('accounts.note')}</p>
      </div>
      <SummaryQueryBoundary
        isError={!datos}
        message={t('accounts.unread')}
        retryLabel={t(reintentando ? 'retrying' : 'retry')}
        onRetry={onRetry}
        isRetrying={reintentando}
      >
        {!cuentas.length && !aparte.length && !foraneas.length ? (
          <p className="text-sm text-muted-foreground">{t(f.deHoy ? 'accounts.empty' : 'accounts.emptyPast')}</p>
        ) : (
          <>
            {cuentas.length > 0 && (
              <ul className="divide-y divide-border text-sm">
                {cuentas.slice(0, todas ? undefined : DE_ENTRADA).map((c, i) => (
                  <li
                    key={c.id}
                    ref={i === DE_ENTRADA ? primeraNueva : undefined}
                    tabIndex={i === DE_ENTRADA ? -1 : undefined}
                    className="py-3 first:pt-0 last:pb-0"
                  >
                    {renglon(c.name, detalle(i), f.dinero(c.collected, 'MXN'))}
                    {c.collected > 0 && (
                      <div aria-hidden className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
                        <div className="h-full rounded-full bg-primary" style={{ width: `${(c.collected / mayor) * 100}%` }} />
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {!todas && cuentas.length > DE_ENTRADA && (
              <Button variant="outline" className="mt-3 h-10 w-full rounded-full" onClick={() => setTodas(true)}>
                {t('accounts.seeAll', { count: cuentas.length })}
              </Button>
            )}
            {(aparte.length > 0 || foraneas.length > 0) && (
              <ul
                aria-label={t('accounts.rest')}
                className={cn('divide-y divide-border text-sm', cuentas.length > 0 && 'mt-3 border-t border-foreground pt-3')}
              >
                {aparte.map(r => (
                  <li key={r.llave} className="py-3 first:pt-0 last:pb-0">
                    {renglon(t(`accounts.${r.llave}`), r.ayuda, f.dinero(r.importe, 'MXN'))}
                  </li>
                ))}
                {foraneas.map(x => (
                  <li key={x.currency} className="py-3 first:pt-0 last:pb-0">
                    {/* Su clave siempre, aunque las sucursales sean todas en pesos. */}
                    {renglon(t('accounts.foreign'), '', `${x.collected < 0 ? '-' : ''}${fmtPesos(Math.abs(x.collected))} ${x.currency}`)}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </SummaryQueryBoundary>
    </Card>
  )
}
