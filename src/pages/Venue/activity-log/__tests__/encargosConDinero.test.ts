// El dinero de un encargo en la bitácora: el título dice cuánto, con la frase de su historial, y el detalle se lee en pesos y sin códigos.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import i18n from '@/i18n'
import { accionesQueSeLlaman, actionLabel, actionTone, datosDe, detalleDelMovimiento, tituloDe } from '../formatActivity'

const t = (k: string, o?: Record<string, unknown>) => i18n.t(k, { ns: 'organization', ...o }) as string
const titulo = (action: string, data?: unknown) => tituloDe({ action: `WORK_ORDER_${action}`, data }, t)
const nombre = (action: string) => actionLabel(`WORK_ORDER_${action}`, t)
/** «dia(2027-01-12)»: se leyó como día de calendario (`formatCalendarDate`), que no pasa por la zona; «hora(…)» sí pasaría. */
const leer = (log: { action: string; entity: string; data: object }) =>
  detalleDelMovimiento(
    log,
    t,
    undefined,
    iso => `hora(${iso})`,
    iso => `dia(${iso})`,
  ).map(r => `${r.label}: ${r.value}`)
const detalle = (action: string, data: object) => leer({ action: `WORK_ORDER_${action}`, entity: 'WorkOrder', data })

describe('bitácora: el dinero de un encargo', () => {
  const antes = i18n.language
  beforeAll(() => i18n.changeLanguage('es'))
  afterAll(() => i18n.changeLanguage(antes))

  it.each([
    ['PAYMENT_ADDED', { amount: 500, method: 'CASH' }, 'Se anotó un abono de $500.00'],
    ['REFUNDED', { amount: 100 }, 'Se le regresaron $100.00 al cliente'],
    ['PAYMENT_CORRECTED', { before: 1000, after: 100 }, 'Se corrigió un abono: $1,000.00 → $100.00'],
    ['STILL_OWED', { amount: 100 }, 'Todavía se deben los $100.00 que se regresaron'],
    ['DELIVERED', { amount: 3000, dueOn: '2027-01-12' }, 'Se entregó el encargo debiendo $3,000.00'],
    ['FORGIVEN', { amount: 300, reason: 'Buen cliente' }, 'Se perdonaron $300.00. Motivo: Buen cliente'],
    ['CANCELLED', { keep: 200 }, 'Se canceló el encargo y el negocio se quedó con $200.00'],
    ['RECEIVED_BEFORE_SET', { before: null, after: 200 }, 'Cambió lo recibido antes de usar Avoqado: $0.00 → $200.00'],
    ['SENT_TO_TERMINAL', { amount: 700 }, 'Se mandó a la terminal por $700.00'],
  ])('%s: el título dice cuánto', (accion, data, texto) => {
    expect(titulo(accion, { folio: 'E-0142', ...data })).toBe(texto)
  })

  it.each([
    ['PAYMENT_ADDED', {}],
    ['PAYMENT_ADDED', { amount: 0 }],
    ['PAYMENT_CORRECTED', { before: 1000 }],
    ['DELIVERED', {}],
    ['CANCELLED', { keep: 0 }],
    ['DELIVERY_UNDONE', {}],
    ['TERMINAL_REMOVED', {}],
    ['INVOICED_OUTSIDE', {}],
    ['CREATED', { amount: 500 }],
  ])('%s con %o: sin el importe que diría, el nombre de la acción y nunca «$0.00»', (accion, data) => {
    expect(titulo(accion, { folio: 'E-0142', ...data })).toBe(nombre(accion))
  })

  it('sin datos, o en otra acción que también trae importe, el título es el de siempre', () => {
    expect(titulo('PAYMENT_ADDED', null)).toBe(nombre('PAYMENT_ADDED'))
    expect(titulo('PAYMENT_ADDED')).toBe('Abono anotado en un encargo')
    expect(tituloDe({ action: 'PAYMENT_REFUNDED', data: { amount: 500 } }, t)).toBe(actionLabel('PAYMENT_REFUNDED', t))
  })

  it('el detalle: en pesos, la forma de pago con su nombre, la caja y el día en que quedó de pagar', () => {
    expect(detalle('PAYMENT_ADDED', { folio: 'E-0142', amount: 500, method: 'BANK_TRANSFER', register: 'Mostrador' })).toEqual([
      'Folio: E-0142',
      'Monto: $500.00',
      'Método: Transferencia bancaria',
      'Caja: Mostrador',
    ])
    expect(detalle('DELIVERED', { amount: 3000, dueOn: '2027-01-12' })).toEqual(['Monto: $3,000.00', 'Queda de pagar el: dia(2027-01-12)'])
    expect(detalle('CANCELLED', { keep: 200 })).toEqual(['Se quedó el negocio: $200.00'])
    expect(detalle('RECEIVED_BEFORE_SET', { before: null, after: 200 })).toEqual(['Antes: —', 'Después: $200.00'])
  })

  it('también los días de un cambio de entrega', () => {
    const cambio = { before: { promisedOn: '2027-01-31', promisedTime: '17:00' }, after: { promisedOn: '2027-02-01', promisedTime: null } }
    expect(detalle('DATE_CHANGED', cambio)).toEqual([
      'Antes: Entrega: dia(2027-01-31) · Hora de entrega: 17:00',
      'Después: Entrega: dia(2027-02-01) · Hora de entrega: —',
    ])
  })

  it('lo que no es dinero, y los importes de otras acciones, salen como siempre', () => {
    expect(detalle('QUOTE_SENT', { quoteNumber: 2 })).toEqual(['Versión: 2'])
    expect(datosDe({ action: 'PAYMENT_REFUNDED', data: { amount: 500 } }, t)).toEqual({ amount: 500 })
  })

  it('el buscador la encuentra por lo que se lee en su renglón, por su nombre, y nunca por una cifra que no conoce', () => {
    const acciones = ['WORK_ORDER_PAYMENT_ADDED', 'WORK_ORDER_FORGIVEN', 'WORK_ORDER_CREATED', 'PAYMENT_REFUNDED']
    const busca = (texto: string) => accionesQueSeLlaman(texto, acciones, t)
    expect(busca('anotó un abono')).toBe('WORK_ORDER_PAYMENT_ADDED')
    expect(busca('SE PERDONARON')).toBe('WORK_ORDER_FORGIVEN')
    expect(busca('abono anotado')).toBe('WORK_ORDER_PAYMENT_ADDED')
    expect(busca('encargo creado')).toBe('WORK_ORDER_CREATED')
    for (const cifra of ['1', '0.00', '$', '{{']) expect(busca(cifra)).toBeUndefined()
  })

  it('perdonar y corregir un abono resaltan, como lo que un dueño viene a revisar', () => {
    expect(actionTone('WORK_ORDER_FORGIVEN')).toBe('attention')
    expect(actionTone('WORK_ORDER_PAYMENT_CORRECTED')).toBe('attention')
    expect(actionTone('WORK_ORDER_PAYMENT_ADDED')).toBe('positive')
    expect(actionTone('TIME_ENTRY_BREAK_CORRECTED')).toBe('neutral')
  })
})

// Cada abono deja dos renglones: «Se anotó un abono de…» y éste, que también deja «Registrar pago manual». Su clave trae puntos.
describe('bitácora: un pago anotado a mano', () => {
  const PAGO = { action: 'payment.manual.create', entity: 'Payment' }
  const CEROS = { tipAmount: '0.00', taxAmount: '0.00', discountAmount: '0.00' }
  const ABONO = {
    ...{ orderId: 'cm0000000000000000000000b', shadowOrder: false, amount: '500.00', ...CEROS },
    ...{ method: 'CASH', source: 'OTHER', externalSource: null, waiterId: null, reason: null },
  }
  const leido = (data: object) => leer({ ...PAGO, data })
  const antes = i18n.language
  afterAll(() => i18n.changeLanguage(antes))

  it('en español: su nombre, lo que se escribió y nada que sólo le sirva al sistema', async () => {
    await i18n.changeLanguage('es')
    expect(tituloDe(PAGO, t)).toBe('Pago manual anotado')
    expect(accionesQueSeLlaman('pago manual', [PAGO.action, 'PAYMENT_REFUNDED'], t)).toBe(PAGO.action)
    expect(leido(ABONO)).toEqual(['Monto: 500.00', 'Método: Efectivo', 'Origen: Otro'])
    expect(leido({ ...ABONO, source: 'WEB' })).toContain('Origen: Web')
    expect(
      leido({
        ...ABONO,
        ...{ shadowOrder: true, tipAmount: '50.00', taxAmount: '80.00', discountAmount: '20.00', externalSource: 'Otra app' },
        ...{ waiterId: 'cm0000000000000000000000a', reason: 'Pagó por fuera', sesionDeValesCerrada: true },
      }),
    ).toEqual([
      'Monto: 500.00',
      'Propina: 50.00',
      'IVA: 80.00',
      'Descuento: 20.00',
      'Método: Efectivo',
      'Origen: Otro',
      'Proveedor externo: Otra app',
      'Motivo: Pagó por fuera',
    ])
  })

  it('y en inglés', async () => {
    await i18n.changeLanguage('en')
    expect(tituloDe(PAGO, t)).toBe('Manual payment recorded')
    expect(leido({ ...ABONO, taxAmount: '80.00', discountAmount: '20.00', externalSource: 'Otra app' })).toEqual([
      'Amount: 500.00',
      'Tax: 80.00',
      'Discount: 20.00',
      'Method: Cash',
      'Source: Other',
      'External provider: Otra app',
    ])
  })
})
