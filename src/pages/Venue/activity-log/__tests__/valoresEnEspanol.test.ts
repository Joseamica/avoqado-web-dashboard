import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import i18n from '@/i18n'
import { datosDe, detailValueOf, toDetailRows } from '../formatActivity'
import ventasEn from '@/locales/en/orders.json'
import ventasEs from '@/locales/es/orders.json'

// hz:bbceb700:D11 — los nombres de los datos ya se leían en español (D8), pero los valores salían en código:
// «Unidad: KILOGRAM», «Motivo: DROPPED», «Hecho sin internet: true».
const renglones = (entidad: string, data: Record<string, unknown>) => {
  const t = i18n.getFixedT(i18n.language, 'organization') as unknown as (k: string, o?: Record<string, unknown>) => string
  return toDetailRows(
    data,
    key => {
      const full = `activityLog.detailKeys.${key}`
      const texto = t(full, { context: entidad })
      return texto === full ? null : texto
    },
    word => t(`activityLog.words.${word}`),
    detailValueOf(t, entidad),
  )
}
const filas = (entidad: string, data: Record<string, unknown>) => Object.fromEntries(renglones(entidad, data).map(r => [r.key, r.value]))

const ID = 'cmx9tv3rs004uwaplusmb9w42'

describe('bitácora: los valores se leen sin códigos', () => {
  const antes = i18n.language
  beforeAll(() => i18n.changeLanguage('es'))
  afterAll(() => i18n.changeLanguage(antes))

  it.each([
    ['es', 'Listo'],
    ['en', 'Ready'],
  ])('una pieza movida a «Listo» o de regreso, con la palabra de la ficha (%s)', (idioma, listo) => {
    const t = i18n.getFixedT(idioma, 'organization') as unknown as (k: string) => string
    const de = (data: object, action = 'WORK_ORDER_PIECE_MOVED') => datosDe({ action, data }, t)
    expect(de({ piece: 'Mesa', from: 'En taller', to: null })).toEqual({ piece: 'Mesa', from: 'En taller', to: listo })
    expect(de({ piece: 'Mesa', from: null, to: 'En taller' })).toEqual({ piece: 'Mesa', from: listo, to: 'En taller' })
    expect(de({ from: null, to: null }, 'ORDER_MOVED')).toEqual({ from: null, to: null })
  })

  it('corte de caja cerrado', () => {
    expect(
      filas('Shift', { source: 'NONE', outcome: 'NOT_REQUESTED', action: 'SKIPPED', expectedSource: 'CAJON', isOfflineReplay: 'true' }),
    ).toEqual({
      source: 'Sin conteo',
      outcome: 'No se pidió contar',
      action: 'No se contó',
      expectedSource: 'La caja',
      isOfflineReplay: 'Sí',
    })
  })

  it('merma: unidad y motivo con las mismas palabras que la pantalla de Mermas', () => {
    expect(
      filas('InventoryWasteReport', {
        unit: 'KILOGRAM',
        reasonCode: 'DROPPED',
        itemType: 'RAW_MATERIAL',
        costState: 'KNOWN',
        source: 'POS',
      }),
    ).toEqual({
      unit: 'Kilogramo',
      reasonCode: 'Se cayó / derramó',
      itemType: 'Insumo',
      costState: 'Conocido',
      source: 'Punto de venta',
    })
  })

  it('reembolso: forma de pago y motivo', () => {
    expect(filas('Payment', { originalMethod: 'CASH', reason: 'RETURNED_GOODS' })).toEqual({
      originalMethod: 'Efectivo',
      reason: 'Productos devueltos',
    })
  })

  it('el mismo código dice lo que toca en cada entidad', () => {
    expect(filas('Reservation', { status: 'NO_SHOW', method: 'STAFF' })).toEqual({
      status: 'No se presentó',
      method: 'Llegada marcada a mano',
    })
    expect(filas('TerminalPaymentRequest', { status: 'UNKNOWN' }).status).toBe('Resultado sin confirmar')
    expect(filas('Table', { previousStatus: 'OCCUPIED' }).previousStatus).toBe('Ocupada')
    expect(filas('Venue', { previousStatus: 'ACTIVE' }).previousStatus).toBe('Activa')
  })

  it('una lista de productos se lee por renglón y sin ids internos', () => {
    expect(
      filas('Order', {
        ingredients: [
          { unit: 'KILOGRAM', quantity: 1, ingredient: 'Pollo', rawMaterialId: ID },
          { unit: 'PIECE', quantity: 2, ingredient: 'Bolillo', rawMaterialId: ID },
        ],
      }).ingredients,
    ).toBe('Unidad: Kilogramo · Cantidad: 1 · Ingrediente: Pollo; Unidad: Pieza · Cantidad: 2 · Ingrediente: Bolillo')
  })

  it('cocina: cada producto dice cómo estaba y cómo quedó', () => {
    const items = [{ id: ID, before: { PREPARING: 1, READY: 0 }, after: { PREPARING: 0, READY: 1 }, orderItemId: ID }]
    expect(filas('KdsOrder', { items }).items).toBe('Antes (En preparación: 1 · Listos: 0) · Después (En preparación: 0 · Listos: 1)')
  })

  // hz:2eb4740a:D3 — el SERVIDOR anota qué cambió en un descuento o un cupón; estos datos salían con su nombre de programa.
  it.each([
    [
      'es',
      'Se aplica a: Productos Específicos; Usos totales máximos: 5 → —; Usos máximos: — → 50; Usos máximos por cliente: — → 1; ' +
        'Requiere aprobación: Sí; Se pone solo en la tienda en línea: No; Grupo de clientes: Frecuentes; Cantidad a comprar: 1 → 2; ' +
        'Cantidad a recibir: 1 → 2; Descuento en productos recibidos: 100 % → 50 %; Comprar de productos: 0 → 1 (+1); ' +
        'Recibir de productos: 2 → 1 (−1); Se pone solo en la caja: Sí; Acumulable: Sí; Aplicar antes de impuestos: No',
    ],
    [
      'en',
      'Applies to: Specific Products; Maximum total uses: 5 → —; Maximum uses: — → 50; Maximum uses per customer: — → 1; ' +
        'Requires approval: Yes; Applies by itself in the online store: No; Customer group: Frecuentes; Buy quantity: 1 → 2; ' +
        'Get quantity: 1 → 2; Discount on get items: 100 % → 50 %; Buy from products: 0 → 1 (+1); ' +
        'Get from products: 2 → 1 (−1); Applies by itself at the register: Yes; Stackable: Yes; Apply before tax: No',
    ],
  ])('un descuento cambiado dice qué cambió, sin nombres de programa (%s)', async (idioma, leido) => {
    await i18n.changeLanguage(idioma)
    const cambio = {
      scope: 'ITEM',
      maxTotalUses: '5 → —',
      maxUses: '— → 50',
      maxUsesPerCustomer: '— → 1',
      requiresApproval: true,
      isAutomatic: false,
      customerGroup: 'Frecuentes',
      buyQuantity: '1 → 2',
      getQuantity: '1 → 2',
      getDiscountPercent: '100 % → 50 %',
      buyItemIds: '0 → 1 (+1)',
      getItemIds: '2 → 1 (−1)',
      autoApplyInPos: true,
      isStackable: true,
      applyBeforeTax: false,
    }
    const changes = Object.entries(cambio).map(([campo, valor]) => ({ [campo]: valor }))
    expect(filas('Discount', { changes }).changes).toBe(leido)
    for (const scope of ['ORDER', 'ITEM', 'CATEGORY', 'MODIFIER', 'MODIFIER_GROUP', 'CUSTOMER_GROUP', 'QUANTITY'])
      expect(filas('Discount', { scope }).scope).not.toBe(scope)
    await i18n.changeLanguage('es')
  })

  // hz:2eb4740a:D1 — `DISCOUNT_DELETED` guarda cómo era el descuento, con las llaves en el orden en que las devuelve Postgres.
  it.each([
    [
      'es',
      'Nombre: Martes | Monto máximo (MXN): 200 | Tipo: Porcentaje | Se aplica a: Orden Completa | Valor: 10 | ' +
        'Razón de cortesía: Cliente frecuente | Requiere aprobación: Sí',
      ['Porcentaje', 'Monto Fijo', 'Cortesía'],
    ],
    [
      'en',
      'Name: Martes | Maximum amount (MXN): 200 | Type: Percentage | Applies to: Entire Order | Value: 10 | ' +
        'Comp reason: Cliente frecuente | Requires approval: Yes',
      ['Percentage', 'Fixed Amount', 'Comped'],
    ],
  ])('un descuento borrado dice cómo era, sin nombres de programa (%s)', async (idioma, leido, tipos) => {
    await i18n.changeLanguage(idioma)
    const borrado = {
      name: 'Martes',
      tope: 200,
      type: 'PERCENTAGE',
      scope: 'ORDER',
      value: 10,
      compReason: 'Cliente frecuente',
      requiresApproval: true,
    }
    expect(
      renglones('Discount', borrado)
        .map(r => `${r.label}: ${r.value}`)
        .join(' | '),
    ).toBe(leido)
    expect(['PERCENTAGE', 'FIXED_AMOUNT', 'COMP'].map(type => filas('Discount', { type }).type)).toEqual(tipos)
    await i18n.changeLanguage('es')
  })

  // Como lo guarda la base: ordena las llaves por su largo, y «hoy» (cómo está ahora en el panel) queda antes que el descuento mismo.
  it('un descuento automático sin comprobar dice de qué aparato vino y, por renglón, qué descuento, cuánto y por qué (hz:3d4be3d8:D3)', () => {
    const leer = () =>
      Object.fromEntries(
        renglones('Order', {
          source: 'AVOQADO_ANDROID',
          enLaCola: true,
          renglones: [
            {
              hoy: { name: 'Hora nueva', value: 15, active: false },
              name: 'Hora feliz',
              pesos: 10,
              value: 20,
              itemId: ID,
              motivo: 'HORA',
              addedAt: '2026-12-28T22:10:00.000Z',
              emitidaEn: '2026-12-28T12:00:00.000Z',
              discountId: ID,
            },
            { pesos: 0, itemId: ID, motivo: 'FIRMA' },
          ],
          orderNumber: '15',
        }).map(r => [r.label, r.value]),
      )
    expect(leer()).toEqual({
      Origen: 'Avoqado Android',
      Folio: '15',
      'Hecho sin internet': 'Sí',
      Descuentos:
        'Nombre: Hora feliz · Descuento (MXN): 10 · Valor: 20 · Motivo: Fuera de su fecha, día u hora · ' +
        'Agregado el: 2026-12-28T22:10:00.000Z · Descuento enviado a la caja el: 2026-12-28T12:00:00.000Z · ' +
        'En el panel (Nombre: Hora nueva · Valor: 15 · Activo: No); ' +
        'Descuento (MXN): 0 · Motivo: La caja mandó un descuento que Avoqado no reconoce: la venta se guardó sin él',
    })
  })

  it.each(['HORA', 'PRODUCTO_NO_PARTICIPA', 'DESCUENTO_CAMBIO', 'DESCUENTO_BORRADO', 'FIRMA'])('el motivo %s se lee en los dos idiomas', async motivo => {
    for (const idioma of ['es', 'en']) {
      await i18n.changeLanguage(idioma)
      expect(filas('Order', { motivo }).motivo, idioma).not.toBe(motivo)
    }
    await i18n.changeLanguage('es')
  })

  it('de dónde vino una venta se lee como en su detalle, en los dos idiomas; lo que la bitácora ya nombraba no cambia', async () => {
    const origen = (source: string) => filas('Order', { source }).source
    for (const [idioma, venta] of [
      ['es', ventasEs],
      ['en', ventasEn],
    ] as const) {
      await i18n.changeLanguage(idioma)
      const { TPV: _tpv, KIOSK: _kiosk, POS: _pos, ...sinNombrar } = venta.drawer.sources
      expect(Object.fromEntries(Object.keys(sinNombrar).map(s => [s, origen(s)])), idioma).toEqual(sinNombrar)
    }
    await i18n.changeLanguage('es')
    expect(['TPV', 'KIOSK', 'POS'].map(origen)).toEqual(['Terminal', 'Kiosco', 'Punto de venta'])
  })

  it('una lista que sólo trae ids dice cuántos son', () => {
    expect(filas('Order', { items: [{ id: ID }, { id: ID }] }).items).toBe('2')
  })

  it('lo que no conoce se enseña como viene', () => {
    expect(filas('Order', { unit: 'LINGOTE', source: 'constructor', reasonCode: 'toString' })).toEqual({
      unit: 'LINGOTE',
      source: 'constructor',
      reasonCode: 'toString',
    })
  })

  // Lo que el SERVIDOR escribió en 45 días y salía con su nombre de programa bajo el título («InventoryWasteReport»).
  it('cada cosa tiene nombre en los dos idiomas', () => {
    const cosas = `KdsOrderItem KdsOrder TerminalPaymentRequest TerminalAttemptResolution ProductGroup InventoryWasteReport
      TpvShiftOperation payment-activation kyc OnlineOrder OnlineOrderingSettings CelularDeCampo PlatformCharge StaffPosition Exchange
      ProviderEventLog CreditPack GiftCard GiftCardSettings PrivacyNoticeVersion ReceiptLayout AggregatorCapacityRule InventoryMovement
      TerminalPaymentAttemptLink VenueIvaPorProducto`.split(/\s+/)
    for (const idioma of ['es', 'en'])
      expect(cosas.filter(c => !i18n.exists(`organization:activityLog.entities.${c}`, { lng: idioma, fallbackLng: [] }))).toEqual([])
  })

  it('en inglés también', async () => {
    await i18n.changeLanguage('en')
    expect(filas('InventoryWasteReport', { unit: 'KILOGRAM', reasonCode: 'DROPPED', costState: 'NONE' })).toEqual({
      unit: 'Kilogram',
      reasonCode: 'Dropped/Spilled',
      costState: 'No cost',
    })
    await i18n.changeLanguage('es')
  })
})
