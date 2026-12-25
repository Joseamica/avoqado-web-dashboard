import { describe, expect, it } from 'vitest'
import { casoDelReembolso } from '../casoDelReembolso'

const enLinea = (code: string, extra = {}) => ({
  method: 'CREDIT_CARD',
  source: 'WEB',
  ecommerceMerchant: { id: 'em1', channelName: 'Web', provider: { id: 'pr1', code, name: code } },
  ...extra,
})

// hz:866db0a4:D2: «Emitir reembolso» sólo anota; a la tarjeta no le llega nada. Este caso decide qué se le dice al dueño.
describe('casoDelReembolso', () => {
  it('en línea: el proveedor con el que se cobró, sea cual sea el método', () => {
    expect(casoDelReembolso(enLinea('STRIPE_CONNECT'))).toBe('STRIPE')
    expect(casoDelReembolso(enLinea('MERCADO_PAGO'))).toBe('MERCADO_PAGO')
    expect(casoDelReembolso(enLinea('BLUMON'))).toBe('EN_LINEA')
    expect(casoDelReembolso(enLinea('MERCADO_PAGO', { method: 'DIGITAL_WALLET' }))).toBe('MERCADO_PAGO')
  })

  it('en línea aunque la cuenta de cobro ya no exista (el SERVIDOR deja `ecommerceMerchant` vacío): nunca «en la terminal donde pagó»', () => {
    expect(casoDelReembolso({ method: 'CREDIT_CARD', source: 'WEB', ecommerceMerchant: null })).toBe('EN_LINEA')
  })

  it('tarjeta en terminal: de Avoqado con cuenta comercial, otra sin ella', () => {
    const cuenta = { id: 'ma1', displayName: 'Cuenta A' }
    for (const method of ['CREDIT_CARD', 'DEBIT_CARD', 'CARD']) {
      expect(casoDelReembolso({ method, source: 'TPV', merchantAccount: cuenta })).toBe('TERMINAL_AVOQADO')
      expect(casoDelReembolso({ method, source: 'POS', merchantAccount: null })).toBe('OTRA_TERMINAL')
    }
  })

  it('🔴 la tarjeta de Pedidos en línea sí se devuelve desde Pedidos en línea: sin aviso', () => {
    expect(casoDelReembolso(enLinea('STRIPE_CONNECT', { idempotencyKey: 'online-order:o1:capture' }))).toBeUndefined()
    expect(casoDelReembolso(enLinea('STRIPE_CONNECT', { idempotencyKey: 'pi_123' }))).toBe('STRIPE')
  })

  it('lo demás queda como siempre', () => {
    for (const method of ['CASH', 'BANK_TRANSFER', 'DIGITAL_WALLET', 'CRYPTOCURRENCY', 'OTHER', null, undefined])
      expect(casoDelReembolso({ method, source: 'POS', merchantAccount: { id: 'ma1' } }), String(method)).toBeUndefined()
    // El anticipo de una reservación aplicado a su cuenta y lo pagado con saldo a favor.
    expect(casoDelReembolso({ method: 'OTHER', source: 'OTHER', tenderSystemKind: 'RESERVATION_PREPAYMENT' })).toBeUndefined()
    expect(casoDelReembolso({ method: 'OTHER', source: 'POS', tenderSystemKind: 'STORE_CREDIT' })).toBeUndefined()
  })
})
