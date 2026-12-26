// Cómo dice sus cifras y sus horas el panel de varios negocios. Las horas van siempre en la zona de la sucursal, nunca en la del navegador.
import { DateTime } from 'luxon'
import { useTranslation } from 'react-i18next'
import { fechaDelNegocio } from '@/components/fechasDelSelector'
import { HORA_DE_CORTE } from '@/lib/diasDeNegocio'
import { fmtPesos } from '@/lib/fmtPesos'
import { DEFAULT_TIMEZONE, findTimezone } from '@/lib/timezones'
import type { Cubeta, PanelDeNegocios, RenglonDeSucursal } from '@/services/businessPanel.service'
import { fechaEnSuIdioma, getIntlLocale } from '@/utils/i18n-locale'

/** La zona con más sucursales; si empatan, la primera. */
export function zonaDeLaMayoria(venues: { timezone: string }[]): string {
  const cuantas = new Map<string, number>()
  for (const v of venues) cuantas.set(v.timezone, (cuantas.get(v.timezone) ?? 0) + 1)
  return [...cuantas].sort((a, b) => b[1] - a[1])[0]?.[0] ?? DEFAULT_TIMEZONE
}

export function useFormatosDelPanel(panel: PanelDeNegocios) {
  const { t, i18n } = useTranslation('businesses')
  const idioma = i18n.language
  const enEspanol = !idioma?.startsWith('en')
  const zona = zonaDeLaMayoria(panel.venues)
  const variasZonas = new Set(panel.venues.map(v => v.timezone)).size > 1
  const conMoneda = panel.totals.length > 1 || panel.totals.some(total => total.currency !== 'MXN')
  const { period } = panel

  const instante = (iso: string, z: string) => DateTime.fromISO(iso, { zone: z })
  const fecha = (d: DateTime, es: string, en: string) => fechaEnSuIdioma(d, idioma, es, en)
  const reloj = (d: DateTime) => fecha(d, 'h:mm a', 'h:mm a')
  /** «las 4:02 p. m.», «la 1:05 p. m.»; en inglés va sola. */
  const laHora = (d: DateTime) => (enEspanol ? `${d.hour % 12 === 1 ? 'la' : 'las'} ${reloj(d)}` : reloj(d))
  const diaDeNegocio = (d: DateTime) => fechaDelNegocio(d.toJSDate(), d.zoneName!, HORA_DE_CORTE)
  const esDeHoy = (d: DateTime) => diaDeNegocio(d).hasSame(diaDeNegocio(instante(panel.asOf, d.zoneName!)), 'day')

  const anioDeHoy = instante(panel.asOf, zona).year
  /** Un día («vie 8 ene») o un tramo («24 nov – 30 nov») de días de negocio; con el año sólo si no es el de hoy. */
  const dias = (desde: string, hasta: string) => {
    const [a, b] = [DateTime.fromISO(desde), DateTime.fromISO(hasta)]
    const conAnio = a.year !== anioDeHoy || b.year !== anioDeHoy
    const corto = (d: DateTime) => fecha(d, conAnio ? 'd LLL yyyy' : 'd LLL', conAnio ? 'LLL d, yyyy' : 'LLL d')
    return desde === hasta ? `${fecha(a, 'ccc', 'ccc,')} ${corto(a)}` : `${corto(a)} – ${corto(b)}`
  }

  const hastaCuando = !period.untilSameTime
    ? null
    : variasZonas
      ? t('period.untilEachVenue')
      : t('period.until', { hora: laHora(instante(panel.asOf, zona)) })
  const elAnterior =
    period.compareMode === 'previous_period'
      ? t('period.previous', { dias: dias(period.compareFrom, period.compareTo) })
      : // «el viernes pasado» sólo se entiende desde hoy o ayer; de un día suelto de antes es «el viernes anterior».
        t(period.kind === 'custom' ? 'period.weekdayBefore' : 'period.lastWeekday', {
          dia: fecha(DateTime.fromISO(period.compareFrom), 'cccc', 'cccc'),
        })

  return {
    zona,
    /** Con su moneda si hay más de una, o si no son pesos mexicanos. */
    dinero: (n: number, moneda: string) => `${n < 0 ? '-' : ''}${fmtPesos(Math.abs(n))}${conMoneda ? ` ${moneda}` : ''}`,
    numero: (n: number) => n.toLocaleString('es-MX'),
    lista: (nombres: string[]) => new Intl.ListFormat(getIntlLocale(idioma), { type: 'conjunction' }).format(nombres),
    diaComparado: fecha(DateTime.fromISO(period.compareFrom), 'cccc', 'cccc'),
    /** «las 4:02 p. m.»; con varias zonas, de dónde es esa hora. */
    actualizado: () => {
      const hora = laHora(instante(panel.asOf, zona))
      if (!variasZonas) return hora
      // `timeZoneName` no sirve: Chrome dice «hora de Mexico City» en español.
      const lugar = findTimezone(zona)?.label.split(/ [(/]/)[0] ?? zona
      return t('period.timeIn', { hora, lugar })
    },
    /** «contra el viernes pasado, hasta las 4:02 p. m.» */
    contra: [elAnterior, hastaCuando].filter(Boolean).join(', '),
    periodo: period.kind === 'custom' ? dias(period.from, period.to) : t(`period.${period.kind}`),
    comparado: [dias(period.compareFrom, period.compareTo), hastaCuando].filter(Boolean).join(' · '),
    /** «las 11:40 a. m.», o con su día si no es de hoy. */
    desde: (iso: string, z: string) => {
      const d = instante(iso, z)
      return esDeHoy(d) ? laHora(d) : t('period.dayAt', { dia: fecha(d, 'ccc d LLL', 'ccc, LLL d'), hora: laHora(d) })
    },
    ultimaVenta: ({ lastSaleAt, timezone }: Pick<RenglonDeSucursal, 'lastSaleAt' | 'timezone'>) => {
      if (lastSaleAt === undefined) return t('nd')
      if (lastSaleAt === null) return t('table.noSales')
      const d = instante(lastSaleAt, timezone)
      const minutos = Math.max(1, Math.floor(instante(panel.asOf, timezone).diff(d, 'minutes').minutes))
      if (minutos < 60) return t('table.minutesAgo', { count: minutos })
      if (esDeHoy(d)) return reloj(d)
      return d.year === anioDeHoy ? fecha(d, 'd LLL', 'LLL d') : fecha(d, 'd LLL yyyy', 'LLL d, yyyy')
    },
    barra: (llave: string, unidad: Cubeta) => {
      if (unidad === 'hour') return fecha(DateTime.utc(2000, 1, 1, Number(llave)), 'h a', 'h a')
      const d = DateTime.fromISO(llave)
      return unidad === 'day' ? fecha(d, 'd LLL', 'LLL d') : fecha(d, 'LLL yyyy', 'LLL yyyy')
    },
  }
}

export type FormatosDelPanel = ReturnType<typeof useFormatosDelPanel>
