import { esIdiomaEspanol } from '@/pages/GiftCards/giftCardText'
import type { IsrProvisionalResponse } from '@/services/fiscal/isr.service'
import { Currency } from '@/utils/currency'

type Traducir = (clave: string, opciones?: Record<string, unknown>) => string

/**
 * El aviso de tarjetas de regalo del ISR (ruling B4) en el idioma del panel. El server lo arma en español (`avisoDeTarjetas`,
 * `isr.service.ts`) y manda con él las dos cifras: en español se enseña tal cual; en otro idioma se arma aquí con las llaves
 * `isr.giftCardsNotice.*` de `reports` y las MISMAS reglas del server (un importe negativo se dice como devuelto y en positivo; el cero,
 * como «no incluye $0.00»; RESICO habla del periodo y el régimen general, del ejercicio). Sin las cifras (un server viejo) o sin aviso,
 * el texto del server: el server decide si hay aviso. Desde D18 lleva también los avisos de saldo a favor y de costo de lo vendido,
 * con su cifra (`devueltoASaldoAvisadoCents`, `costoDeVentasNoRestadoCents`). `t` es el de `useTranslation('reports')`.
 */
export function avisoDeTarjetasDelIsr(
  d: Pick<
    IsrProvisionalResponse,
    | 'regime'
    | 'avisoTarjetasDeRegalo'
    | 'tarjetasCobradasNoIncluidasCents'
    | 'pagadoConSaldoIncluidoCents'
    | 'devueltoASaldoAvisadoCents'
    | 'costoDeVentasNoRestadoCents'
  >,
  t: Traducir,
): string | undefined {
  const delServidor = d.avisoTarjetasDeRegalo
  const cobradas = d.tarjetasCobradasNoIncluidasCents
  const saldo = d.pagadoConSaldoIncluidoCents
  if (!delServidor || esIdiomaEspanol() || typeof cobradas !== 'number' || typeof saldo !== 'number') return delServidor
  const partes: string[] = []
  // Como el server: el de tarjetas sólo si alguna de sus dos cifras no es 0 (si no, el texto trae sólo los otros avisos).
  if (cobradas !== 0 || saldo !== 0) {
    const cuando = t(d.regime === 'RESICO' ? 'isr.giftCardsNotice.whenPeriod' : 'isr.giftCardsNotice.whenYear')
    const sold =
      cobradas < 0
        ? t('isr.giftCardsNotice.refundedNotDeducted', { amount: Currency(-cobradas, true), when: cuando })
        : t('isr.giftCardsNotice.soldNotIncluded', { amount: Currency(cobradas, true), when: cuando })
    const balance =
      saldo < 0
        ? t('isr.giftCardsNotice.balanceRefunded', { amount: Currency(-saldo, true) })
        : t('isr.giftCardsNotice.balanceIncluded', { amount: Currency(saldo, true) })
    partes.push(t('isr.giftCardsNotice.main', { sold, balance }))
  }
  // hz:7dc9092c:D18: los que el server pega detrás, en el mismo orden, con su cifra.
  if (typeof d.devueltoASaldoAvisadoCents === 'number')
    partes.push(t('isr.giftCardsNotice.storeCredit', { amount: Currency(d.devueltoASaldoAvisadoCents, true) }))
  if (typeof d.costoDeVentasNoRestadoCents === 'number')
    partes.push(t('isr.giftCardsNotice.costOfGoods', { amount: Currency(d.costoDeVentasNoRestadoCents, true) }))
  // Un server de antes de esas cifras con sólo esos avisos: su texto (en español), nunca un aviso de tarjetas en $0.00.
  return partes.length > 0 ? partes.join(' ') : delServidor
}
