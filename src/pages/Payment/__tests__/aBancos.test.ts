import { describe, expect, it } from 'vitest'
import { aBancos, type CobroParaBanco } from '../aBancos'

const cobro = (extra: Record<string, unknown> = {}) =>
  ({
    amount: '100',
    tipAmount: '10',
    method: 'CREDIT_CARD',
    status: 'COMPLETED',
    fundsFlow: 'AVOQADO_PROCESSED',
    merchantAccountId: 'ma1',
    transactionCost: { venueChargeAmount: '2.5', venueFixedFee: '0.5' },
    ...extra,
  }) as unknown as CobroParaBanco
const sinCosto = { transactionCost: null }

describe('aBancos (hz:15ec4b14:D5): la misma regla que «Llega a tu banco» del Resumen de ventas', () => {
  it.each([
    ['tarjeta en la terminal: total menos comisión', {}, 107],
    ['reembolso de tarjeta: resta', { amount: '-100', tipAmount: '-10', type: 'REFUND', ...sinCosto }, -110],
    ['reembolso con su comisión devuelta', { amount: '-100', tipAmount: '-10', transactionCost: { venueChargeAmount: '-3', venueFixedFee: '0' } }, -107],
    ['en línea sin costo: descuenta la comisión del propio cobro', { merchantAccountId: null, ecommerceMerchantId: 'em1', feeAmount: '4', ...sinCosto }, 106],
    ['en línea viejo, sin sello', { fundsFlow: null, merchantAccountId: null, ecommerceMerchantId: 'em1', feeAmount: '4', ...sinCosto }, 106],
    ['tarjeta vieja, sin sello, con su afiliación', { fundsFlow: null }, 107],
    ['tarjeta vieja sin costo: su `feeAmount` no se cobró', { fundsFlow: null, feeAmount: '4', ...sinCosto }, 110],
    // Nada de esto llega al banco por Avoqado.
    ['efectivo', { method: 'CASH', fundsFlow: 'CASH_DRAWER', merchantAccountId: null, ...sinCosto }, 0],
    ['efectivo viejo que la terminal guardó con su afiliación', { method: 'CASH', fundsFlow: null, ...sinCosto }, 0],
    ['vale que cuenta como efectivo, sin sello', { method: 'OTHER', fundsFlow: null, tenderCountsAsCash: true, tenderTypeId: 't1', ...sinCosto }, 0],
    ['transferencia registrada a mano', { method: 'BANK_TRANSFER', fundsFlow: 'EXTERNAL_RECORDED', ...sinCosto }, 0],
    ['forma de pago propia, sin sello', { method: 'OTHER', fundsFlow: null, tenderTypeId: 't1', ...sinCosto }, 0],
    ['tarjeta de otra terminal: sin afiliación ni sello', { fundsFlow: null, merchantAccountId: null, ...sinCosto }, 0],
    ['QR viejo', { fundsFlow: undefined, merchantAccountId: null, source: 'QR_LEGACY', feeAmount: '0', ...sinCosto }, 0],
    ['tarjeta que no se cobró', { status: 'FAILED', ...sinCosto }, 0],
    // Como `feesCents` del SERVIDOR: sin esto, dos cobros de $35 decían $68.25 aquí y $68.24 en el Resumen.
    ['la comisión se redondea al centavo en cada cobro', { transactionCost: { venueChargeAmount: '0.875', venueFixedFee: '0' } }, 109.12],
    ['y la que se devuelve, igual', { amount: '-100', tipAmount: '-10', transactionCost: { venueChargeAmount: '-0.875', venueFixedFee: '0' } }, -109.12],
  ])('%s', (_caso, extra, esperado) => {
    expect(aBancos(cobro(extra))).toBeCloseTo(esperado, 6)
  })
})
