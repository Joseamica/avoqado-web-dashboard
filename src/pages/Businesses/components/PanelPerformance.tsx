import { memo, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import { InfoTip } from '@/components/InfoTip'
import { Card } from '@/components/ui/card'
import { cn } from '@/lib/utils'
import type { Cifras, PanelDeNegocios } from '@/services/businessPanel.service'
import type { FormatosDelPanel } from '../formatosDelPanel'
import { faltanDe, ventasDe } from '../panelData'
import { PanelChange, PanelMissing } from './PanelChange'
import { PanelChart } from './PanelChart'

const TELEFONO = '(max-width: 767px)'
const alCambiarDeAncho = (avisar: () => void) => {
  const consulta = window.matchMedia(TELEFONO)
  consulta.addEventListener('change', avisar)
  return () => consulta.removeEventListener('change', avisar)
}

function DeUnaMoneda({ total, panel, f }: { total: PanelDeNegocios['totals'][number]; panel: PanelDeNegocios; f: FormatosDelPanel }) {
  const { t } = useTranslation('businesses')
  const enTelefono = useSyncExternalStore(alCambiarDeAncho, () => window.matchMedia(TELEFONO).matches)
  const { currency, current, compare } = total
  const serie = panel.series.find(s => s.currency === currency)
  // Por mes, dos periodos que no se alinean llegan sin par en ningún punto (el total comparado sí llega).
  const comparada = !serie || serie.points.some(p => p.compare !== null)
  // Con ventas y reembolsos que se anulan las barras también miden cero, y sí hubo ventas.
  const sinVentas = [current, compare].every(c => !c?.grossSales && !c?.refunds)
  const falta = faltanDe(panel, currency).length > 0
  const cifra = (de: (c: Cifras) => string) => (current ? de(current) : t('nd'))
  const cambio = (de: (c: Cifras) => number, neutral = false) => (
    <PanelChange actual={current ? de(current) : undefined} anterior={compare ? de(compare) : undefined} neutral={neutral} oculta={falta} />
  )
  const detalle = [
    { nombre: t('performance.grossSales'), valor: cifra(c => f.dinero(c.grossSales, currency)), cambio: cambio(c => c.grossSales) },
    {
      nombre: t('performance.transactions'),
      valor: cifra(c => f.numero(c.transactions)),
      cambio: cambio(c => c.transactions),
      enTelefono: true,
    },
    {
      nombre: t('performance.averageSale'),
      valor: cifra(c => f.ventaMedia(c, currency)),
      cambio: !!current && ventasDe(current) > 0 && cambio(c => c.averageSale),
      enTelefono: true,
    },
    { nombre: t('performance.refunds'), valor: cifra(c => f.dinero(c.refunds, currency)), cambio: cambio(c => c.refunds, true) },
  ]

  // En el teléfono (mockup de la fase 1), el número y dos cifras, sin barras ni insignias: los avisos caben en la primera pantalla.
  return (
    <div className="space-y-3 md:space-y-5 [&+&]:border-t [&+&]:border-border [&+&]:pt-5">
      <div className="grid gap-6 md:grid-cols-[minmax(200px,auto)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col items-start gap-1 md:gap-2">
          <p className="text-sm text-muted-foreground">
            {t('performance.netSales')}
            <span className="md:hidden"> · {f.periodo}</span>
          </p>
          <p className="text-4xl font-bold tracking-tight tabular-nums">{cifra(c => f.dinero(c.netSales, currency))}</p>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 md:flex-col md:items-start md:gap-2">
            {cambio(c => c.netSales)}
            <PanelMissing panel={panel} currency={currency} f={f} />
            {!!current?.unpaid && (
              <div data-testid="sin-cobrar" className="flex items-center gap-1.5 text-sm [&_button]:-m-3 [&_button]:p-3">
                <span>{t('performance.unpaid', { monto: f.dinero(current.unpaid, currency) })}</span>
                {panel.period.untilSameTime && <InfoTip text={t('performance.unpaidHelp')} />}
              </div>
            )}
          </div>
          <div className="mt-auto hidden space-y-2 pt-3 text-sm md:block">
            <div className="flex items-center gap-2">
              <span className="h-3 w-3 shrink-0 rounded-sm bg-primary" />
              <span className="inline-block first-letter:uppercase">{f.periodo}</span>
            </div>
            {comparada && (
              <div className="flex items-center gap-2">
                <span className="h-3 w-3 shrink-0 rounded-sm bg-primary/30" />
                <span className="inline-block text-muted-foreground first-letter:uppercase">{f.comparado}</span>
              </div>
            )}
          </div>
        </div>
        {serie && !enTelefono && (
          <div className="min-w-0">
            <PanelChart serie={serie} f={f} comparada={comparada} enCero={t(sinVentas ? 'performance.noSales' : 'performance.netZero')} />
          </div>
        )}
      </div>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-4 border-t border-border pt-3 md:grid-cols-4 md:pt-5">
        {detalle.map(d => (
          <div key={d.nombre} className={cn('min-w-0 flex-col items-start md:flex md:gap-1.5', d.enTelefono ? 'flex' : 'hidden')}>
            <dt className="text-sm text-muted-foreground">{d.nombre}</dt>
            <dd className="text-xl font-bold tracking-tight tabular-nums">{d.valor}</dd>
            <dd className="max-md:hidden">{d.cambio}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

/** Con `memo`: teclear en el buscador no repinta la gráfica. */
export const PanelPerformance = memo(function PanelPerformance({ panel, f }: { panel: PanelDeNegocios; f: FormatosDelPanel }) {
  const { t } = useTranslation('businesses')
  return (
    <Card role="region" aria-labelledby="panel-rendimiento" className="space-y-5 rounded-2xl border-input p-4 md:p-5">
      <h2 id="panel-rendimiento" className="font-semibold max-md:sr-only">
        {t('performance.title')}
      </h2>
      {panel.totals.map(total => (
        <DeUnaMoneda key={total.currency} total={total} panel={panel} f={f} />
      ))}
    </Card>
  )
})
