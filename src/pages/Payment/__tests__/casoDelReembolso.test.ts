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
      for (const source of ['POS', 'OTHER', null]) expect(casoDelReembolso({ method, source })).toBe('POR_FUERA')
    }
  })

  it('🔴 la tarjeta de Pedidos en línea sí se devuelve desde Pedidos en línea: sin aviso', () => {
    expect(casoDelReembolso(enLinea('STRIPE_CONNECT', { idempotencyKey: 'online-order:o1:capture' }))).toBeUndefined()
    expect(casoDelReembolso(enLinea('STRIPE_CONNECT', { idempotencyKey: 'pi_123' }))).toBe('STRIPE')
  })

  it('🔴 lo que no se cobró en Avoqado se avisa SIEMPRE, sin adivinar por su nombre: «Clip» sin clave del SAT, «Tarjeta (terminal externa)», transferencia…', () => {
    for (const source of ['POS', 'TPV', 'OTHER', null])
      for (const method of ['OTHER', 'BANK_TRANSFER', 'DIGITAL_WALLET', 'CRYPTOCURRENCY'])
        expect(casoDelReembolso({ method, source }), `${method} ${source}`).toBe('POR_FUERA')
  })

  it('🔴 un cobro en línea guardado como efectivo (OXXO de antes) avisa: su dinero no está en la caja', () => {
    expect(casoDelReembolso(enLinea('STRIPE_CONNECT', { method: 'CASH' }))).toBe('STRIPE')
    expect(casoDelReembolso(enLinea('STRIPE_CONNECT', { method: 'CASH', tenderSystemKind: 'RESERVATION_PREPAYMENT' }))).toBeUndefined()
  })

  it('sin aviso: el efectivo (y el vale que el negocio cuenta como efectivo) sale de la caja, venga de donde venga', () => {
    expect(casoDelReembolso({ method: 'CASH', source: 'TPV' })).toBeUndefined()
    expect(casoDelReembolso({ method: 'CASH', source: 'WEB', ecommerceMerchant: null })).toBeUndefined()
    expect(casoDelReembolso({ method: 'OTHER', source: 'POS', tenderCountsAsCash: true })).toBeUndefined()
  })

  it('sin aviso: lo que lleva Avoqado (tarjeta de regalo, saldo a favor, anticipo de una reserva)', () => {
    for (const tenderSystemKind of ['GIFT_CARD', 'STORE_CREDIT', 'RESERVATION_PREPAYMENT'])
      expect(casoDelReembolso({ method: 'OTHER', source: 'OTHER', tenderSystemKind })).toBeUndefined()
  })

  it('🔴 el crédito de un cambio SÍ avisa: el SERVIDOR lo devuelve como pagó la compra original, y nadie manda ese dinero', () => {
    expect(casoDelReembolso({ method: 'OTHER', source: 'POS', tenderSystemKind: 'EXCHANGE_CREDIT' })).toBe('CREDITO_DE_CAMBIO')
  })

  it('app de reparto: su propio aviso, porque lo que ajusta la app se puede anotar solo; en efectivo sale de la caja', () => {
    expect(casoDelReembolso({ method: 'OTHER', source: 'DELIVERY_PLATFORM' })).toBe('APP_DE_REPARTO')
    expect(casoDelReembolso({ method: 'CASH', source: 'DELIVERY_PLATFORM' })).toBeUndefined()
  })
})
