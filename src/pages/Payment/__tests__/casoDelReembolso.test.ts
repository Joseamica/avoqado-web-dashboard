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

  it('tarjeta: sólo la que cobró nuestra terminal se devuelve en ella, como en el SERVIDOR', () => {
    for (const method of ['CREDIT_CARD', 'DEBIT_CARD', 'CARD']) {
      expect(casoDelReembolso({ method, source: 'TPV' })).toBe('TERMINAL_AVOQADO')
      for (const source of ['POS', 'OTHER', null]) expect(casoDelReembolso({ method, source })).toBe('OTRA_TERMINAL')
    }
  })

  it('🔴 la tarjeta de Pedidos en línea sí se devuelve desde Pedidos en línea: sin aviso', () => {
    expect(casoDelReembolso(enLinea('STRIPE_CONNECT', { idempotencyKey: 'online-order:o1:capture' }))).toBeUndefined()
    expect(casoDelReembolso(enLinea('STRIPE_CONNECT', { idempotencyKey: 'pi_123' }))).toBe('STRIPE')
  })

  it('🔴 la tarjeta que cobró OTRA terminal y se anotó en el POS llega como «Otro»: también lleva aviso', () => {
    const otra = { method: 'OTHER', source: 'POS' }
    expect(casoDelReembolso({ ...otra, externalSource: 'Tarjeta (terminal externa)' })).toBe('OTRA_TERMINAL')
    for (const tenderSatFormaPago of ['04', '28'])
      expect(casoDelReembolso({ ...otra, externalSource: 'Terminal del banco', tenderSatFormaPago })).toBe('OTRA_TERMINAL')
    // Aunque se anotara desde nuestra terminal: no la cobró ella.
    expect(casoDelReembolso({ ...otra, source: 'TPV', tenderSatFormaPago: '04' })).toBe('OTRA_TERMINAL')
  })

  it('no son esa tarjeta: el pedido de una app de reparto, los medios de sistema, una tarjeta de regalo ni otra forma del SAT', () => {
    const otro = { method: 'OTHER', source: 'POS', tenderSatFormaPago: '04' }
    expect(casoDelReembolso({ ...otro, source: 'DELIVERY_PLATFORM' })).toBeUndefined()
    expect(casoDelReembolso({ ...otro, tenderSystemKind: 'GIFT_CARD' })).toBeUndefined()
    expect(casoDelReembolso({ method: 'OTHER', source: 'POS', externalSource: 'Tarjeta de regalo' })).toBeUndefined()
    expect(casoDelReembolso({ ...otro, tenderSatFormaPago: '03', externalSource: 'Transferencia' })).toBeUndefined()
  })

  it('el efectivo sale de la caja, venga de donde venga', () => {
    expect(casoDelReembolso({ method: 'CASH', source: 'WEB', ecommerceMerchant: null })).toBeUndefined()
  })

  it('lo demás queda como siempre', () => {
    for (const method of ['CASH', 'BANK_TRANSFER', 'DIGITAL_WALLET', 'CRYPTOCURRENCY', 'OTHER', null, undefined])
      expect(casoDelReembolso({ method, source: 'TPV' }), String(method)).toBeUndefined()
    // El anticipo de una reservación aplicado a su cuenta y lo pagado con saldo a favor.
    expect(casoDelReembolso({ method: 'OTHER', source: 'OTHER', tenderSystemKind: 'RESERVATION_PREPAYMENT' })).toBeUndefined()
    expect(casoDelReembolso({ method: 'OTHER', source: 'POS', tenderSystemKind: 'STORE_CREDIT' })).toBeUndefined()
  })
})
