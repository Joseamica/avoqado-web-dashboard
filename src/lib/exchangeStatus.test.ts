/**
 * hz:433063d4:D18 · Una compra de paquete que no conserva su dinero deja el cambio «en revisión»: el motivo debe leerse, no salir en crudo.
 */
import i18next from 'i18next'
import { beforeAll, describe, expect, it } from 'vitest'

import paymentEn from '@/locales/en/payment.json'
import paymentEs from '@/locales/es/payment.json'

import { exchangeReviewReasonLabel } from './exchangeStatus'

describe('exchangeReviewReasonLabel · PACK_MONEY_RESERVED', () => {
  beforeAll(async () => {
    await i18next.init({
      lng: 'es',
      resources: { es: { payment: paymentEs }, en: { payment: paymentEn } },
      interpolation: { escapeValue: false },
    })
  })

  it('en español dice que el paquete del folio no conserva su dinero', () => {
    expect(exchangeReviewReasonLabel('PACK_MONEY_RESERVED', i18next.getFixedT('es', 'payment'))).toBe(
      'El paquete del folio no conserva su dinero: revísalo en el folio',
    )
  })

  it('en inglés lo traduce', () => {
    expect(exchangeReviewReasonLabel('PACK_MONEY_RESERVED', i18next.getFixedT('en', 'payment'))).toBe(
      "The order's pack no longer holds its money: check it on the order",
    )
  })

  it('un motivo que no conoce sale tal cual', () => {
    expect(exchangeReviewReasonLabel('OTRO_MOTIVO', i18next.getFixedT('es', 'payment'))).toBe('OTRO_MOTIVO')
  })
})
