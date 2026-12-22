import type { TFunction } from 'i18next'
import { getIntlLocale } from '@/utils/i18n-locale'

type T = TFunction<'creditPacks'>

/** «A, B y C» o «A, B o C», con las reglas de cada idioma («Hatha e Iyengar», «Hatha u Ola»). */
export const enLista = (lang: string | undefined, type: 'conjunction' | 'disjunction', partes: string[]) =>
  new Intl.ListFormat(getIntlLocale(lang), { type }).format(partes)

/** Las clases de un renglón, siempre por nombre: hasta tres completas; de cuatro en adelante, «Ashtanga, Hatha y 4 más». */
const nombreJunto = (t: T, lang: string | undefined, nombres: string[]) => {
  const orden = [...nombres].sort((a, b) => a.localeCompare(b, getIntlLocale(lang)))
  return orden.length <= 3
    ? enLista(lang, 'disjunction', orden)
    : enLista(lang, 'conjunction', [...orden.slice(0, 2), t('contents.more', { n: orden.length - 2 })])
}

/**
 * hz:cf6cbc51:D5: qué trae un paquete, en una frase: «8 en Ashtanga, Hatha y 4 más» o «8 de Hatha, 8 de Yin, 8 de Vinyasa…» (los tres
 * primeros renglones, en su orden). Un Ilimitado dice «sin límite»: su 99,999 nunca se enseña.
 */
export const contenidoDelPaquete = (
  t: T,
  lang: string | undefined,
  renglones: { nombres: string[]; quantity?: number; unlimited?: boolean }[],
) =>
  renglones
    .slice(0, 3)
    .map(({ nombres, quantity, unlimited }) =>
      t(unlimited ? 'contents.unlimited' : nombres.length > 1 ? 'contents.shared' : 'contents.one', {
        cantidad: quantity,
        clases: nombreJunto(t, lang, nombres),
      }),
    )
    .join(', ') + (renglones.length > 3 ? '…' : '')
