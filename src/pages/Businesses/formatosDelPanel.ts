// Cómo dice sus cifras y sus horas el panel de varios negocios. Las horas van siempre en la zona de la sucursal, nunca en la del navegador.
import { useMemo } from 'react'
import type { TFunction } from 'i18next'
import { DateTime } from 'luxon'
import { useTranslation } from 'react-i18next'
import { fechaDelNegocio } from '@/components/fechasDelSelector'
import { HORA_DE_CORTE } from '@/lib/diasDeNegocio'
import { fmtPesos } from '@/lib/fmtPesos'
import { DEFAULT_TIMEZONE, findTimezone } from '@/lib/timezones'
import type { Cifras, Cubeta, PanelDeNegocios, RenglonDeSucursal } from '@/services/businessPanel.service'
import { fechaEnSuIdioma, getIntlLocale } from '@/utils/i18n-locale'
import { ventasDe } from './panelData'

/** La zona con más sucursales; si empatan, la primera. Sólo mientras el SERVIDOR no ha dicho con cuál calcula (`period.timezone`). */
export function zonaDeLaMayoria(venues: { timezone: string }[]): string {
  const cuantas = new Map<string, number>()
  for (const v of venues) cuantas.set(v.timezone, (cuantas.get(v.timezone) ?? 0) + 1)
  return [...cuantas].sort((a, b) => b[1] - a[1])[0]?.[0] ?? DEFAULT_TIMEZONE
}

/** `deOtroDia`: las cifras son de un día de negocio que ya terminó, y tienen que decirlo. */
function formatosDelPanel(panel: PanelDeNegocios, deOtroDia: boolean, t: TFunction<'businesses'>, idioma: string) {
  const enEspanol = !idioma?.startsWith('en')
  const zona = panel.period.timezone
  const variasZonas = panel.venues.some(v => v.timezone !== zona)
  const conMoneda = panel.totals.length > 1 || panel.totals.some(total => total.currency !== 'MXN')
  const { period } = panel
  const deHoy = period.kind === 'today' && !deOtroDia

  const instante = (iso: string, z: string) => DateTime.fromISO(iso, { zone: z })
  const fecha = (d: DateTime, es: string, en: string) => fechaEnSuIdioma(d, idioma, es, en)
  const reloj = (d: DateTime) => fecha(d, 'h:mm a', 'h:mm a')
  /** «las 4:02 p. m.», «la 1:05 p. m.»; en inglés va sola. */
  const laHora = (d: DateTime) => (enEspanol ? `${d.hour % 12 === 1 ? 'la' : 'las'} ${reloj(d)}` : reloj(d))
  const diaDeNegocio = (d: DateTime) => fechaDelNegocio(d.toJSDate(), d.zoneName!, HORA_DE_CORTE).toISODate()!
  // Una vez por zona: con 500 sucursales se pregunta en cada renglón.
  const diaDeLasCifras = new Map<string, string>()
  const esDeHoy = (d: DateTime) => {
    const z = d.zoneName!
    if (!diaDeLasCifras.has(z)) diaDeLasCifras.set(z, diaDeNegocio(instante(panel.asOf, z)))
    return diaDeNegocio(d) === diaDeLasCifras.get(z)
  }
  /** «el vie 15 ene a las 11:50 p. m.» */
  const conSuDia = (d: DateTime, hora: string) => t('period.dayAt', { dia: fecha(d, 'ccc d LLL', 'ccc, LLL d'), hora })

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
      : // «el viernes pasado» sólo se entiende desde hoy; desde ayer o un día de antes es «el viernes anterior».
        t(deHoy ? 'period.lastWeekday' : 'period.weekdayBefore', {
          dia: fecha(DateTime.fromISO(period.compareFrom), 'cccc', 'cccc'),
        })

  const dinero = (n: number, moneda: string) => `${n < 0 ? '-' : ''}${fmtPesos(Math.abs(n))}${conMoneda ? ` ${moneda}` : ''}`

  return {
    zona,
    /** Son las de hoy, y se pueden decir como de hoy. */
    deHoy,
    /** Con su moneda si hay más de una, o si no son pesos mexicanos. */
    dinero,
    /** Sin ventas no hay promedio: «—», como en el Inicio. */
    ventaMedia: (c: Cifras, moneda: string) => (ventasDe(c) ? dinero(c.averageSale, moneda) : '—'),
    numero: (n: number) => n.toLocaleString('es-MX'),
    lista: (nombres: string[]) => new Intl.ListFormat(getIntlLocale(idioma), { type: 'conjunction' }).format(nombres),
    /** «12 de junio», de un día de negocio. */
    diaDelMes: (dia: string) => fecha(DateTime.fromISO(dia), "d 'de' LLLL", 'LLLL d'),
    diaComparado: fecha(DateTime.fromISO(period.compareFrom), 'cccc', 'cccc'),
    /** «Actualizado a las 4:02 p. m.», con su día si ya pasó; con varias zonas, de dónde es esa hora. */
    actualizado: () => {
      const d = instante(panel.asOf, zona)
      // `timeZoneName` no sirve: Chrome dice «hora de Mexico City» en español.
      const lugar = findTimezone(zona)?.label.split(/ [(/]/)[0] ?? zona
      const hora = variasZonas ? t('period.timeIn', { hora: laHora(d), lugar }) : laHora(d)
      return deOtroDia ? t('header.updatedOn', { cuando: conSuDia(d, hora) }) : t('header.updated', { hora })
    },
    /** «contra el viernes pasado, hasta las 4:02 p. m.» */
    contra: [elAnterior, hastaCuando].filter(Boolean).join(', '),
    /** «Hoy», «Ayer» o las fechas; unas cifras de anoche ya no son «Hoy». */
    periodo: period.kind === 'custom' || deOtroDia ? dias(period.from, period.to) : t(`period.${period.kind}`),
    comparado: [dias(period.compareFrom, period.compareTo), hastaCuando].filter(Boolean).join(' · '),
    /** «las 11:40 a. m.», o con su día si no es de hoy o las cifras ya no lo son. */
    desde: (iso: string, z: string) => {
      const d = instante(iso, z)
      return esDeHoy(d) && !deOtroDia ? laHora(d) : conSuDia(d, laHora(d))
    },
    /** `null`: no se pudo leer. */
    ultimaVenta: ({ lastSaleAt, timezone }: Pick<RenglonDeSucursal, 'lastSaleAt' | 'timezone'>): string | null => {
      if (lastSaleAt === undefined) return null
      if (lastSaleAt === null) return t('table.noSales')
      const d = instante(lastSaleAt, timezone)
      const minutos = Math.max(1, Math.floor((Date.parse(panel.asOf) - d.toMillis()) / 60_000))
      if (minutos < 60 && !deOtroDia) return t('table.minutesAgo', { count: minutos })
      // La de la 1 de la mañana es del día de negocio anterior, pero sigue siendo de hoy: «26 dic» el mismo 26 no dice nada.
      if ((esDeHoy(d) || d.hasSame(instante(panel.asOf, timezone), 'day')) && !deOtroDia) return reloj(d)
      return d.year === anioDeHoy ? fecha(d, 'd LLL', 'LLL d') : fecha(d, 'd LLL yyyy', 'LLL d, yyyy')
    },
    barra: (llave: string, unidad: Cubeta) => {
      if (unidad === 'hour') return fecha(DateTime.utc(2000, 1, 1, Number(llave)), 'h a', 'h a')
      const d = DateTime.fromISO(llave)
      return unidad === 'day' ? fecha(d, 'd LLL', 'LLL d') : fecha(d, 'LLL yyyy', 'LLL yyyy')
    },
  }
}

export type FormatosDelPanel = ReturnType<typeof formatosDelPanel>

/** Los mismos mientras no cambien las cifras: teclear en el buscador no repinta lo demás. */
export function useFormatosDelPanel(panel: PanelDeNegocios, deOtroDia: boolean): FormatosDelPanel {
  const { t, i18n } = useTranslation('businesses')
  return useMemo(() => formatosDelPanel(panel, deOtroDia, t, i18n.language), [panel, deOtroDia, t, i18n.language])
}
