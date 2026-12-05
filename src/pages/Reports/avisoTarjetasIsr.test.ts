import i18next from 'i18next'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import en from '@/locales/en/reports.json'
import es from '@/locales/es/reports.json'
import { avisoDeTarjetasDelIsr } from './avisoTarjetasIsr'

const AVISO_DEL_SERVER =
  'El ISR estimado no incluye $1,500.00 de tarjetas de regalo cobradas en el periodo y sí incluye $300.00 pagado con saldo de tarjetas; tu contador debe ajustarlo con el reporte de tarjetas.'
const BASE = {
  regime: 'RESICO' as const,
  avisoTarjetasDeRegalo: AVISO_DEL_SERVER,
  tarjetasCobradasNoIncluidasCents: 150000,
  pagadoConSaldoIncluidoCents: 30000,
}

// i18next REAL con los recursos REALES de `reports` (Codex r1 #3/#4): una llave o un {{marcador}} mal escrito tiene que fallar aquí.
describe('avisoDeTarjetasDelIsr (el aviso de tarjetas de regalo del ISR por idioma)', () => {
  const t = (k: string, o?: Record<string, unknown>) => i18next.getFixedT(null, 'reports')(k, o) as string

  beforeAll(async () => {
    await i18next.init({
      lng: 'en',
      fallbackLng: 'en',
      resources: { en: { reports: en }, es: { reports: es } },
      interpolation: { escapeValue: false },
    })
  })
  afterAll(async () => {
    await i18next.changeLanguage('es')
  })

  it('en inglés, el aviso de tarjetas del ISR usa su llave local con las cifras (RESICO: el periodo)', () => {
    expect(avisoDeTarjetasDelIsr(BASE, t)).toBe(
      'The estimated income tax does not include $1,500.00 of gift cards sold in the period and does include $300.00 paid with gift card balance; your accountant should adjust it using the gift cards report.',
    )
  })

  it('en inglés, régimen general: «lo que va del ejercicio»', () => {
    expect(avisoDeTarjetasDelIsr({ ...BASE, regime: 'GENERAL' }, t)).toBe(
      'The estimated income tax does not include $1,500.00 of gift cards sold so far this fiscal year and does include $300.00 paid with gift card balance; your accountant should adjust it using the gift cards report.',
    )
  })

  it('en inglés, importes negativos se dicen como devueltos y en positivo (nunca «−$300.00 cobradas»)', () => {
    const aviso = avisoDeTarjetasDelIsr({ ...BASE, tarjetasCobradasNoIncluidasCents: -30000, pagadoConSaldoIncluidoCents: -5000 }, t)
    expect(aviso).toBe(
      'The estimated income tax does not deduct $300.00 of gift cards refunded in the period and does subtract $50.00 of refunds on what was paid with gift card balance; your accountant should adjust it using the gift cards report.',
    )
    expect(aviso).not.toMatch(/-\$|−\$/)
  })

  it('en inglés, un importe en cero se dice igual que el server: «no incluye $0.00»', () => {
    expect(avisoDeTarjetasDelIsr({ ...BASE, tarjetasCobradasNoIncluidasCents: 0 }, t)).toContain(
      'does not include $0.00 of gift cards sold',
    )
  })

  it('en inglés, sin las cifras (un server viejo) o sin aviso: el texto del server / nada, nunca una llave', () => {
    expect(avisoDeTarjetasDelIsr({ regime: 'RESICO', avisoTarjetasDeRegalo: AVISO_DEL_SERVER }, t)).toBe(AVISO_DEL_SERVER)
    expect(avisoDeTarjetasDelIsr({ ...BASE, avisoTarjetasDeRegalo: undefined }, t)).toBeUndefined()
  })

  it('en español, el texto del server como hoy (aunque vengan las cifras)', async () => {
    await i18next.changeLanguage('es')
    try {
      expect(avisoDeTarjetasDelIsr(BASE, t)).toBe(AVISO_DEL_SERVER)
    } finally {
      await i18next.changeLanguage('en')
    }
  })

  // hz:7dc9092c:D18: el server pega al de tarjetas el de devoluciones a saldo (S8b) y el del costo de lo vendido (D18), y manda su cifra.
  const COSTO_DEL_SERVER =
    'El ISR estimado no resta el costo de lo vendido ($1,011.74 en lo que va del ejercicio): como persona física deduces tus compras de mercancía e insumos cuando las pagas, así que sólo cuentan las que están pagadas y deducibles en tu Buzón de CFDIs.'
  const SALDO_DEL_SERVER =
    'El ISR estimado resta $80.00 de devoluciones que se dieron como saldo a favor en lo que va del ejercicio; si tributas por flujo de efectivo, tu contador puede restarlas hasta que tu cliente gaste ese saldo.'
  const COSTO_EN =
    'The estimated income tax does not subtract the cost of goods sold ($1,011.74 so far this fiscal year): as an individual you deduct your merchandise and supply purchases when you pay them, so only purchases that are paid and deductible in your CFDI mailbox count.'

  it('🔴 en inglés, sólo el costo de lo vendido (sin tarjetas): su aviso con la cifra, y nunca «$0.00 de tarjetas» (full-testing #509, H1)', () => {
    const aviso = avisoDeTarjetasDelIsr(
      {
        regime: 'GENERAL',
        avisoTarjetasDeRegalo: COSTO_DEL_SERVER,
        tarjetasCobradasNoIncluidasCents: 0,
        pagadoConSaldoIncluidoCents: 0,
        costoDeVentasNoRestadoCents: 101174,
      },
      t,
    )
    expect(aviso).toBe(COSTO_EN)
    expect(aviso).not.toMatch(/gift card/)
  })

  it('🔴 en inglés, tarjetas + saldo a favor + costo: los tres, en el orden del server', () => {
    const aviso = avisoDeTarjetasDelIsr(
      {
        ...BASE,
        regime: 'GENERAL',
        avisoTarjetasDeRegalo: `${AVISO_DEL_SERVER} ${SALDO_DEL_SERVER} ${COSTO_DEL_SERVER}`,
        devueltoASaldoAvisadoCents: 8000,
        costoDeVentasNoRestadoCents: 101174,
      },
      t,
    )
    expect(aviso).toBe(
      'The estimated income tax does not include $1,500.00 of gift cards sold so far this fiscal year and does include $300.00 paid with gift card balance; your accountant should adjust it using the gift cards report. ' +
        'The estimated income tax subtracts $80.00 of refunds given as store credit so far this fiscal year; if you file on a cash basis, your accountant can subtract them only once your customer spends that credit. ' +
        COSTO_EN,
    )
  })

  it('en inglés, un server sin esas cifras y sin tarjetas: su texto, antes que un aviso de tarjetas en $0.00', () => {
    const delServer = {
      regime: 'GENERAL' as const,
      avisoTarjetasDeRegalo: SALDO_DEL_SERVER,
      tarjetasCobradasNoIncluidasCents: 0,
      pagadoConSaldoIncluidoCents: 0,
    }
    expect(avisoDeTarjetasDelIsr(delServer, t)).toBe(SALDO_DEL_SERVER)
  })

  it('el es de los avisos de saldo a favor y de costo dice lo mismo que el server', () => {
    const lleno = (plantilla: string, amount: string) => plantilla.replace('{{amount}}', amount)
    expect(lleno(es.isr.giftCardsNotice.storeCredit, '$80.00')).toBe(SALDO_DEL_SERVER)
    expect(lleno(es.isr.giftCardsNotice.costOfGoods, '$1,011.74')).toBe(COSTO_DEL_SERVER)
  })

  it('es y en tienen las mismas llaves del aviso, y el es dice lo mismo que el server', () => {
    const hojas = (o: Record<string, unknown>) => Object.keys(o).sort()
    expect(hojas(es.isr.giftCardsNotice)).toEqual(hojas(en.isr.giftCardsNotice))
    const lleno = (plantilla: string, v: Record<string, string>) => plantilla.replace(/{{(\w+)}}/g, (_, k: string) => v[k] ?? `{{${k}}}`)
    const g = es.isr.giftCardsNotice
    const cobradas = lleno(g.soldNotIncluded, { amount: '$1,500.00', when: g.whenPeriod })
    const saldo = lleno(g.balanceIncluded, { amount: '$300.00' })
    expect(lleno(g.main, { sold: cobradas, balance: saldo })).toBe(AVISO_DEL_SERVER)
  })
})
