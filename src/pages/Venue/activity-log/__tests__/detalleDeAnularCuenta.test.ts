import i18next from 'i18next'
import { describe, expect, it } from 'vitest'
import es from '@/locales/es/organization.json'
import en from '@/locales/en/organization.json'
import reservationsEs from '@/locales/es/reservations.json'
import reservationsEn from '@/locales/en/reservations.json'
import { actionTone, detailValueKey, detailValueOf, toDetailRows } from '../formatActivity'

type Bitacora = {
  activityLog: {
    actions: Record<string, string>
    detailKeys: Record<string, string>
    detailValues: Record<string, Record<string, string>>
  }
}

// hz:nube0000:na9a2722 (encargo 2095be): al anular una cuenta, el detalle de la bitácora decía «Desde · cancelOrder» y pintaba un
// JSON con ids (`orderDiscountIds`, `porDescuento`). El SERVIDOR (`orderCancelGuard.ts`) escribe:
//   ORDER_CANCEL_LOYALTY_RETURNED       { camino, orderDiscountIds, pointsRefunded, stampRewardsReturned, filasQuitadas,
//                                         clientasConPremio, usosDevueltos }
//   ORDER_CANCEL_DISCOUNT_USES_RETURNED { camino, usosDevueltos, porDescuento }
// y `camino` es uno de: cancelOrder, abandonedOrdersCleanup, cancelAreaTicketCheckout, returnGiftBalance, updateOrder, deleteOrder,
// voidItems (y mesa, mostrador, reapertura en DESCUENTO_SOBRE_TOPE).
const CAMINOS = [
  'cancelOrder',
  'abandonedOrdersCleanup',
  'cancelAreaTicketCheckout',
  'returnGiftBalance',
  'updateOrder',
  'deleteOrder',
  'voidItems',
  'mesa',
  'mostrador',
  'reapertura',
]
const ID_1 = 'cmhvejgq300ad2gtxbrawgh7w'
const ID_2 = 'cmtdlxl300aakna2agcago6qk'

function filas(bundle: unknown, data: Record<string, unknown>) {
  const b = (bundle as Bitacora).activityLog
  return toDetailRows(
    data,
    key => b.detailKeys[key] ?? null,
    w => ({ yes: 'Sí', no: 'No', empty: '—' })[w],
    (key, value) => b.detailValues[key]?.[detailValueKey(value)] ?? null,
  )
}

describe('bitácora: el detalle de anular una cuenta se lee sin códigos ni ids (na9a2722)', () => {
  for (const [lng, bundle] of [
    ['es', es],
    ['en', en],
  ] as const) {
    it(`${lng}: cada camino tiene su nombre`, () => {
      const b = (bundle as unknown as Bitacora).activityLog
      for (const c of CAMINOS) expect(b.detailValues.camino[c], c).toEqual(expect.stringMatching(/\S/))
    })

    it(`${lng}: lealtad devuelta al cancelar, sin ids ni nombres crudos de campo`, () => {
      const rows = filas(bundle, {
        camino: 'cancelOrder',
        orderDiscountIds: [ID_1, ID_2],
        pointsRefunded: 50,
        stampRewardsReturned: [ID_1],
        filasQuitadas: 2,
        clientasConPremio: [ID_2],
        usosDevueltos: 0,
      })
      for (const r of rows) {
        expect(r.label, r.key).not.toBe(r.key)
        expect(r.value, r.key).not.toMatch(/cmhvejgq|cmtdlxl|cancelOrder|[[{]/)
      }
    })
  }

  it('en español se lee como lo dice el POS', () => {
    const rows = filas(es, { camino: 'cancelOrder', usosDevueltos: 2, porDescuento: { [ID_1]: 2 } })
    expect(rows.map(r => [r.label, r.value])).toEqual([
      ['Desde', 'Cancelar la cuenta en el POS'],
      ['Usos devueltos', '2'],
      ['Descuentos', '1'],
    ])
  })

  // Con un i18next de verdad: con `returnObjects`, i18next vuelve a traducir cada texto del mapa y un «:» en la llave lo
  // partía (salía «Desde · cola» en el banco, 20-nov). Un `t` de mentira no lo ve.
  it('las pantallas leen el mapa del idioma: también un valor con «:» (payCashOrder:cola)', async () => {
    const i18n = i18next.createInstance()
    await i18n.init({ lng: 'es', ns: ['organization'], defaultNS: 'organization', resources: { es: { organization: es } } })
    const t = i18n.t.bind(i18n) as unknown as (key: string, opts?: Record<string, unknown>) => unknown
    const valueOf = detailValueOf(t)
    expect(valueOf('camino', 'cancelOrder')).toBe('Cancelar la cuenta en el POS')
    expect(valueOf('canal', 'payCashOrder:cola')).toBe('Efectivo cobrado sin internet')
    expect(valueOf('canal', 'payCashOrder:registro')).toBe('Efectivo en el POS')
    expect(valueOf('camino', 'caminoNuevo')).toBeNull()
    expect(detailValueOf(ruta => ruta)('camino', 'cancelOrder')).toBeNull()
  })

  it('un camino que el DASHBOARD todavía no conoce sale como viene, no vacío', () => {
    expect(filas(es, { camino: 'caminoNuevo' })[0].value).toBe('caminoNuevo')
  })
})

// Las entidades de las acciones nuevas (encargo 2095be): sin texto, «Sobre qué» decía `LoyaltyPromotion` o `MercadoPagoWebhookEvent`.
describe('bitácora: «Sobre qué» de las acciones nuevas tiene nombre', () => {
  const ENTIDADES = [
    'HybridCampaign',
    'KioskQrKey',
    'LoyaltyPromotion',
    'CheckoutSession',
    'MercadoPagoWebhookEvent',
    'OrganizationPaymentConfig',
    'OrganizationPricingStructure',
    'SupportDataAcceptance',
    'SupportDataUnlock',
    'SupportWhatsappLink',
  ]
  for (const [lng, bundle] of [
    ['es', es],
    ['en', en],
  ] as const) {
    it(lng, () => {
      const entities = (bundle as unknown as { activityLog: { entities: Record<string, string> } }).activityLog.entities
      for (const e of ENTIDADES) expect(entities[e], e).toEqual(expect.stringMatching(/\S/))
    })
  }
})

describe('bitácora: lo que el dueño debe revisar (descuento sobre el tope, mesas sin internet) se resalta', () => {
  for (const a of [
    'DESCUENTO_SOBRE_TOPE',
    'DESCUENTO_SIN_APROBACION_SIN_RED',
    'MESA_SIN_RED_EN_CUENTA_APARTE',
    'RONDA_TARDIA_EN_CUENTA_APARTE',
  ]) {
    it(`${a} → atención`, () => expect(actionTone(a)).toBe('attention'))
  }
})

// hz:0e9fdf20:D1: el panel contesta «¿Qué pasó en la caja?» y la bitácora decía `answer · CHARGED_ALL`, `cancelledOrderId · cmh…`.
describe('bitácora: lo que se contestó de un anticipo se lee en llano', () => {
  it.each([
    ['es', es, reservationsEs, ['Respuesta', 'Su cuenta', 'No se pudo abrir', 'Cuenta cancelada', 'Cuenta que se desligó']],
    ['en', en, reservationsEn, ['Answer', 'Their check', 'Could not be opened', 'Cancelled check', 'Unlinked check']],
  ] as const)('%s', (_idioma, bundle, reservas, [respuesta, suCuenta, noSeAbrio, cancelada, desligada]) => {
    const { notCharged, remainder, all, noShow } = reservas.detail.depositQuestion
    const leidas = Object.entries({
      NOT_CHARGED: notCharged.label,
      CHARGED_REMAINDER: remainder.label,
      CHARGED_ALL: all.label,
      NO_SHOW: noShow.label,
    })
    for (const [answer, boton] of leidas) expect(filas(bundle, { answer })).toEqual([{ key: 'answer', label: respuesta, value: boton }])

    const rows = filas(bundle, { orderError: 'ORDER_CREATION_FAILED', cancelledOrderId: ID_1, cancelledOrderNumber: 'A-15' })
    expect(rows.map(r => [r.label, r.value])).toEqual([
      [suCuenta, noSeAbrio],
      [cancelada, 'A-15'],
    ])
    // «Deshacer llegada» con su venta ya cerrada: la venta se queda y se desliga de la reserva.
    const suelta = filas(bundle, { releasedOrderId: ID_1, releasedOrderNumber: 'A-16' })
    expect(suelta).toEqual([{ key: 'releasedOrderNumber', label: desligada, value: 'A-16' }])
  })

  it('un id sólo se calla si su folio va al lado', () => {
    const valores = (data: Record<string, unknown>) => filas({ activityLog: { detailKeys: {}, detailValues: {} } }, data).map(r => r.value)
    expect(valores({ cancelledOrderId: ID_1 })).toEqual([ID_1])
    expect(valores({ cancelledOrderId: ID_1, cancelledOrderNumber: null })).toEqual([ID_1, '—'])
    expect(valores({ orderId: 'A-15', orderNumber: 'A-15' })).toEqual(['A-15', 'A-15'])
  })
})
