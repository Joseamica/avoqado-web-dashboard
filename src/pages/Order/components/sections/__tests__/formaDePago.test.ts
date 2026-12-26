/** El detalle de la venta busca `methods.<código en minúsculas>`; sin su texto, el dueño leía «BANK_TRANSFER» (hz:0dc01bdd:D9). */
import { describe, expect, it } from 'vitest'
import en from '@/locales/en/payment.json'
import es from '@/locales/es/payment.json'
import fr from '@/locales/fr/payment.json'

// Las del enum `PaymentMethod` del SERVIDOR.
const FORMAS = ['CASH', 'CREDIT_CARD', 'DEBIT_CARD', 'DIGITAL_WALLET', 'BANK_TRANSFER', 'CRYPTOCURRENCY', 'OTHER']

describe('forma de pago en el detalle de la venta', () => {
  it.each([
    ['es', es],
    ['en', en],
    ['fr', fr],
  ])('%s: cada forma de pago tiene su nombre', (_idioma, textos) => {
    const nombres = textos.methods as Record<string, string>
    expect(FORMAS.filter(f => !nombres[f.toLowerCase()])).toEqual([])
  })
})
