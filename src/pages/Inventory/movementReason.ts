import type { TFunction } from 'i18next'

// Textos de motivo que guarda el servidor o una persona → llave corta del historial. Lo que no está aquí se muestra tal cual.
const REASON_KEYS: Record<string, string> = {
  'Stock inicial - Seed data': 'initialStock',
  'Stock inicial - Demo venue': 'initialStock',
  'Stock inicial': 'initialStock',
  'Initial stock': 'initialStock',
  'Stock Received': 'received',
  'Damaged Goods': 'damaged',
  'Lost Inventory': 'loss',
  'Theft / Stolen': 'theft',
  'Manual adjustment from Inventory Summary': 'manualAdjustment',
  'Physical Count': 'recount',
  adjustment: 'adjustment',
  PURCHASE: 'received',
  RECEIVED: 'received',
  COUNT: 'recount',
  LOSS: 'loss',
  USAGE: 'usage',
  SALE: 'sale',
  RETURN: 'return',
  TRANSFER: 'transfer',
  TRANSFER_IN: 'transfer',
  TRANSFER_OUT: 'transfer',
  WASTE: 'waste',
  SPOILAGE: 'spoilage',
  'Customer Return': 'return',
  'Supplier Return': 'return',
  'Returned to supplier': 'return',
  'Return to supplier': 'return',
  theft: 'theft',
  expired: 'expired',
  damaged: 'damaged',
  lost: 'lost',
  returned: 'return',
  'Saldo inicial (asistente de producto)': 'openingWizard',
  'Saldo inicial (producto con variantes)': 'openingVariants',
  'Saldo inicial (datos de demostración)': 'openingDemo',
  'Saldo inicial (importación de menú)': 'openingMenuImport',
  'Ajuste de existencias (asistente de producto)': 'wizardAdjustment',
  'Compra a proveedor': 'supplierPurchase',
  Producción: 'production',
  'Producción deshecha': 'productionUndone',
  'Venta de vales cancelada': 'ticketsCancelled',
  'Venta de vale por área': 'areaTicketSale',
  'Venta de orden con vales por área': 'areaOrderSale',
  'Vale por área externo cancelado — merma confirmada': 'externalTicketWaste',
  'Reversa de vale por área externo cancelado': 'externalTicketReversal',
  'Devolución: regresa al inventario': 'refundRestock',
  'Cambio de producto: regresa al inventario': 'exchangeRestock',
}

// Pedazos fijos que el servidor mete dentro de un motivo: el grupo `word` de un patrón se traduce con esta lista.
const WORDS: Record<string, string> = {
  retenido: 'held',
  caducado: 'expired',
  'Marcado como dañado en la entrega': 'damaged',
  'Marcado como no tramitado': 'notProcessed',
  'Reversión a pendiente': 'backToPending',
  'Ajuste de recepción': 'receiptAdjustment',
  'inicio de sincronización': 'syncStart',
  'diferencia resuelta con el número de Shopify': 'shopifyNumber',
  'pedido en línea': 'onlineOrder',
  'pedido cancelado': 'orderCancelled',
  'pedido surtido': 'orderFulfilled',
  'reembolso en línea': 'onlineRefund',
  'cambio de inventario en Shopify': 'stockChange',
  cuadre: 'reconcile',
  'nivel vigente al confirmar un conteo': 'countConfirmed',
}

const WORD = `(?<word>${Object.keys(WORDS).join('|')})`
const LOT_STATUS = '(?<word>retenido|caducado)'
const re = (source: string) => new RegExp(`^${source}$`)

// Motivos que el SERVIDOR arma con datos en medio: cada grupo es una variable de `history.reasons.<llave>`.
// El orden importa: la forma larga va antes que la corta.
const PATTERNS: [string, RegExp][] = [
  ['costCorrection', re('Corrección de costo: lo que había valía (?<before>\\S+) y ahora vale (?<after>\\S+)')],
  ['costCorrectionShortfall', re('Corrección de costo: lo que salió sin existencia costó (?<real>\\S+), no (?<before>\\S+)')],
  [
    'costCorrectionUndo',
    re(
      'Corrección de costo: al deshacer una producción se tomó de otro lote lo que valía (?<real>\\S+) y se había anotado en (?<before>\\S+)',
    ),
  ],
  ['refundRestockOf', re('Devolución: (?<product>.+) regresa al inventario')],
  ['refundRestockOf', re('Refund restock for (?<product>.+)')], // renglones viejos, de cuando se escribía en inglés
  ['exchangeRestockOf', re('Cambio de producto: (?<product>.+) regresa al inventario')],
  ['modifier', re('Modifier: (?<name>.+)')],
  ['substitution', re('Substitution: (?<by>.+) for (?<name>.+)')],
  ['poBatch', re('Orden de compra (?<order>\\S+) recibida \\(lote (?<lot>.+)\\)')],
  ['poReceived', re('Orden de compra (?<order>\\S+) recibida \\((?<detail>.+)\\)')],
  ['poStatus', re(`${WORD} — Orden (?<order>\\S+) \\((?<detail>.+)\\)`)],
  ['transferOut', re('Salida de traslado (?<number>\\S+)')],
  [
    'transferInHeld',
    re(`Recepción de traslado (?<number>\\S+) · entran (?<qty>\\S+) al lote (?<lot>.+), que está ${LOT_STATUS}: no se suman al disponible`),
  ],
  ['transferIn', re('Recepción de traslado (?<number>\\S+)')],
  ['locationTransfer', re('Transferencia de (?<from>.+?) a (?<to>.+)')],
  [
    'saleCancelledHeld',
    re(
      `Devolución por venta cancelada: (?<note>.+) · regresan (?<qty>\\S+) al lote (?<lot>.+), que está ${LOT_STATUS}: no vuelven a la venta`,
    ),
  ],
  ['saleCancelled', re('Devolución por venta cancelada: (?<note>.+)')],
  ['countDirect', re('Conteo de inventario #(?<id>\\S+) \\(ajuste directo, sin lotes\\)')],
  ['countNote', re('Conteo de inventario #(?<id>\\S+) \\((?<note>.+)\\)')],
  ['count', re('Conteo de inventario #(?<id>\\S+)')],
  ['manualEntry', re('Entrada manual \\(lote (?<lot>.+)\\)')],
  ['lotExpired', re('Lote (?<lot>\\S+) caducado')],
  ['lotHeld', re('Lote retenido: (?<note>.+)')],
  ['lotReleased', re('Lote liberado de cuarentena: (?<note>.+)')],
  ['shopify', re(`Shopify: ${WORD}`)],
]

/** Al cambiar el costo de un ingrediente, lo que hay se corrige con un movimiento de 0 unidades que lleva la diferencia en pesos (hz:bda06625:D1). */
export const isCostCorrection = (m: { quantity: number; reason?: string | null }): boolean =>
  Number(m.quantity) === 0 && !!m.reason?.startsWith('Corrección de costo:')

/** La de lo que se vendió sin existencia: no cambia lo que hay, cambia el costo de ventas (hz:77bc0e80:D41). */
export const isShortfallCorrection = (m: { quantity: number; reason?: string | null }): boolean =>
  isCostCorrection(m) && !!m.reason?.startsWith('Corrección de costo: lo que salió sin existencia')

/**
 * El motivo de un movimiento en el idioma del panel. Lo que escribió una persona se muestra tal cual.
 * `conProducto`: la venta dice de qué fue («Venta: 4 × Tacos al Pastor»), para los movimientos de UN ingrediente.
 */
export function translateReason(t: TFunction, reason: string, quantity: number, conProducto = false): string {
  // Las ventas llegan como «Sold 2x …» (0.5x si se vende por peso): en el historial se resumen en una palabra.
  const venta = reason.match(/^sold\s+(?<qty>\d+(?:\.\d+)?)x\s+(?<product>.+)/i)?.groups
  if (venta) return conProducto ? t('history.reasons.soldOf', venta) : t('history.reasons.sold', { count: quantity })
  const lower = reason.toLowerCase()
  const key = REASON_KEYS[reason] ?? Object.entries(REASON_KEYS).find(([text]) => text.toLowerCase() === lower)?.[1]
  if (key) return t(`history.reasons.${key}`)
  for (const [form, pattern] of PATTERNS) {
    const groups = reason.match(pattern)?.groups
    if (!groups) continue
    const values = groups.word ? { ...groups, word: t(`history.reasonWords.${WORDS[groups.word]}`) } : groups
    return t(`history.reasons.${form}`, values)
  }
  return reason
}
