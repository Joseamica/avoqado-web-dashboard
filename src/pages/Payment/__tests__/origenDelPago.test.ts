/**
 * hz:828283a6:D1 · el detalle de un pago de Uber o Rappi decía «Fuente del pedido: DELIVERY_PLATFORM» y el filtro de la lista,
 * «sources.DELIVERY_PLATFORM»: faltaba su nombre. Todo origen que manda el SERVIDOR lleva el suyo en los tres idiomas.
 */
import { describe, it, expect } from 'vitest'
import es from '@/locales/es/payment.json'
import en from '@/locales/en/payment.json'
import fr from '@/locales/fr/payment.json'

/** `PaymentSource` del SERVIDOR (`prisma/schema.prisma`). */
const ORIGENES = ['TPV', 'DASHBOARD_TEST', 'QR', 'WEB', 'APP', 'PHONE', 'POS', 'SDK', 'OTHER', 'DELIVERY_PLATFORM']

describe('origen del pago', () => {
  it.each(Object.entries({ es, en, fr }))('%s: todos los orígenes tienen nombre', (_idioma, textos) => {
    const nombres = textos.sources as Record<string, string>
    expect(ORIGENES.filter(o => !nombres[o])).toEqual([])
  })
})
