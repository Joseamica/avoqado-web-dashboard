import type { DateTime } from 'luxon'
import { es as localeEs, fr as localeFr, enUS as localeEn } from 'date-fns/locale'

export function getIntlLocale(lang?: string): 'es-MX' | 'en-US' | 'fr-FR' {
  if (!lang) return 'es-MX'
  if (lang.startsWith('fr')) return 'fr-FR'
  if (lang.startsWith('en')) return 'en-US'
  return 'es-MX'
}

/** La fecha en el idioma del panel. En español se ve igual que siempre; antes en inglés salía «22 de dic.» (hz:14c40593:D9). */
export function fechaEnSuIdioma(dt: DateTime, lang: string | undefined, formatoEs: string, formatoEn: string): string {
  return lang?.startsWith('en') ? dt.toFormat(formatoEn, { locale: 'en' }) : dt.toFormat(formatoEs, { locale: 'es' })
}

export function getDateFnsLocale(lang?: string) {
  if (!lang) return localeEs
  if (lang.startsWith('fr')) return localeFr
  if (lang.startsWith('en')) return localeEn
  return localeEs
}
