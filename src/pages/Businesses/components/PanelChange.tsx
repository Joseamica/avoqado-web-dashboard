import { useTranslation } from 'react-i18next'
import { TrendBadge } from '@/components/home/TrendBadge'
import { cambioDeCifra } from '@/lib/cambioDeCifra'
import type { PanelDeNegocios } from '@/services/businessPanel.service'
import type { FormatosDelPanel } from '../formatosDelPanel'

/** La insignia del cambio contra el otro periodo, igual en todo el panel. Sin cifra de hoy no hay flecha. */
export function PanelChange({
  actual,
  anterior,
  neutral,
  oculta = false,
}: {
  actual: number | undefined
  anterior: number | undefined
  neutral?: boolean
  oculta?: boolean
}) {
  const { t } = useTranslation('businesses')
  return (
    <TrendBadge
      value={cambioDeCifra(actual, anterior)}
      sinDato={oculta || actual === undefined}
      neutral={neutral}
      flecha={{ sube: t('change.up'), baja: t('change.down') }}
      nuevoLabel={t('change.new')}
      sinCambioLabel={t('change.same')}
      ndLabel={t('nd')}
      tooltipLabel={t('change.noCompare')}
    />
  )
}

/** Las sucursales de esa moneda que no se leyeron: el total no las trae y tiene que decirlo. */
export function PanelMissing({ panel, currency, f }: { panel: PanelDeNegocios; currency: string; f: FormatosDelPanel }) {
  const { t } = useTranslation('businesses')
  const faltan = panel.venues.filter(v => v.currency === currency && panel.incomplete.includes(v.venueId))
  if (!faltan.length) return null
  return (
    <span className="text-sm font-medium text-destructive">
      {faltan.length > 3
        ? t('performance.missingMany', { count: faltan.length })
        : t('performance.missing', { count: faltan.length, nombres: f.lista(faltan.map(v => v.name)) })}
    </span>
  )
}
