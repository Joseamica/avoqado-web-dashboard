import { readFileSync } from 'node:fs'
import i18next from 'i18next'
import { describe, expect, it } from 'vitest'
import en from '@/locales/en/inventory.json'
import es from '@/locales/es/inventory.json'
import { translateReason } from './movementReason'

const panel = async (lng: 'es' | 'en') => {
  const i18n = i18next.createInstance()
  await i18n.init({
    lng,
    ns: ['inventory'],
    defaultNS: 'inventory',
    resources: { es: { inventory: es }, en: { inventory: en } },
    interpolation: { escapeValue: false },
  })
  return i18n.t
}

// [lo que guarda el servidor, lo que se ve en español, lo que se ve en inglés]
const CASOS: [string, string, string][] = [
  ['Saldo inicial (asistente de producto)', 'Saldo inicial (asistente de producto)', 'Opening balance (product wizard)'],
  ['Saldo inicial (producto con variantes)', 'Saldo inicial (producto con variantes)', 'Opening balance (product with variants)'],
  ['Saldo inicial (datos de demostración)', 'Saldo inicial (datos de demostración)', 'Opening balance (demo data)'],
  ['Saldo inicial (importación de menú)', 'Saldo inicial (importación de menú)', 'Opening balance (menu import)'],
  ['Ajuste de existencias (asistente de producto)', 'Ajuste de existencias (asistente de producto)', 'Stock adjustment (product wizard)'],
  [
    'Corrección de costo: lo que había valía $2,500.00 y ahora vale $25.00',
    'Corrección de costo: lo que había valía $2,500.00 y ahora vale $25.00',
    'Cost correction: the stock on hand was worth $2,500.00 and is now worth $25.00',
  ],
  [
    'Corrección de costo: lo que salió sin existencia costó $1,206.00, no $5.00',
    'Corrección de costo: lo que salió sin existencia costó $1,206.00, no $5.00',
    'Cost correction: what went out without stock cost $1,206.00, not $5.00',
  ],
  [
    'Corrección de costo: al deshacer una producción se tomó de otro lote lo que valía $1,206.00 y se había anotado en $10.00',
    'Corrección de costo: al deshacer una producción se tomó de otro lote lo que valía $1,206.00 y se había anotado en $10.00',
    'Cost correction: undoing a production took from another lot what was worth $1,206.00 and had been recorded at $10.00',
  ],
  ['Compra a proveedor', 'Compra a proveedor', 'Purchase from supplier'],
  ['Producción', 'Producción', 'Production'],
  ['Producción deshecha', 'Producción deshecha', 'Production undone'],
  ['Venta de vales cancelada', 'Venta de vales cancelada', 'Voucher sale cancelled'],
  ['Venta de vale por área', 'Venta de vale por área', 'Area voucher sale'],
  ['Venta de orden con vales por área', 'Venta de orden con vales por área', 'Sale of an order with area vouchers'],
  [
    'Vale por área externo cancelado — merma confirmada',
    'Vale por área externo cancelado — merma confirmada',
    'External area voucher cancelled — waste confirmed',
  ],
  [
    'Reversa de vale por área externo cancelado',
    'Reversa de vale por área externo cancelado',
    'Reversal of a cancelled external area voucher',
  ],
  ['Devolución: regresa al inventario', 'Devolución: regresa al inventario', 'Refund: returned to stock'],
  ['Devolución: Torta regresa al inventario', 'Devolución: Torta regresa al inventario', 'Refund: Torta returned to stock'],
  ['Cambio de producto: regresa al inventario', 'Cambio de producto: regresa al inventario', 'Product exchange: returned to stock'],
  [
    'Cambio de producto: Torta regresa al inventario',
    'Cambio de producto: Torta regresa al inventario',
    'Product exchange: Torta returned to stock',
  ],
  ['Refund restock for Torta', 'Devolución: Torta regresa al inventario', 'Refund: Torta returned to stock'],
  ['Modifier: Queso extra', 'Modificador: Queso extra', 'Modifier: Queso extra'],
  ['Substitution: Leche de avena for Latte', 'Sustitución: Leche de avena en Latte', 'Substitution: Leche de avena for Latte'],
  ['Orden de compra OC-1 recibida (lote L-9)', 'Orden de compra OC-1 recibida (lote L-9)', 'Purchase order OC-1 received (lot L-9)'],
  ['Orden de compra OC-1 recibida (Harina)', 'Orden de compra OC-1 recibida (Harina)', 'Purchase order OC-1 received (Harina)'],
  ['Salida de traslado TR-7', 'Salida de traslado TR-7', 'Transfer TR-7 sent'],
  ['Recepción de traslado TR-7', 'Recepción de traslado TR-7', 'Transfer TR-7 received'],
  [
    'Recepción de traslado TR-7 · entran 3 al lote L-9, que está retenido: no se suman al disponible',
    'Recepción de traslado TR-7 · entran 3 al lote L-9, que está retenido: no se suman al disponible',
    'Transfer TR-7 received · 3 go into lot L-9, which is on hold: not added to available stock',
  ],
  ['Transferencia de Barra a Cocina', 'Transferencia de Barra a Cocina', 'Transfer from Barra to Cocina'],
  [
    'Devolución por venta cancelada: cliente canceló',
    'Devolución por venta cancelada: cliente canceló',
    'Return from a cancelled sale: cliente canceló',
  ],
  [
    'Devolución por venta cancelada: cliente canceló · regresan 2 al lote L-9, que está caducado: no vuelven a la venta',
    'Devolución por venta cancelada: cliente canceló · regresan 2 al lote L-9, que está caducado: no vuelven a la venta',
    'Return from a cancelled sale: cliente canceló · 2 go back to lot L-9, which is expired: not back on sale',
  ],
  [
    'Conteo de inventario #c1 (ajuste directo, sin lotes)',
    'Conteo de inventario #c1 (ajuste directo, sin lotes)',
    'Stock count #c1 (direct adjustment, no lots)',
  ],
  ['Conteo de inventario #c1 (estante 2)', 'Conteo de inventario #c1 (estante 2)', 'Stock count #c1 (estante 2)'],
  ['Conteo de inventario #c1', 'Conteo de inventario #c1', 'Stock count #c1'],
  ['Entrada manual (lote L-9)', 'Entrada manual (lote L-9)', 'Manual entry (lot L-9)'],
  ['Lote L-9 caducado', 'Lote L-9 caducado', 'Lot L-9 expired'],
  ['Lote retenido: golpeado', 'Lote retenido: golpeado', 'Lot on hold: golpeado'],
  ['Lote liberado de cuarentena: revisado', 'Lote liberado de cuarentena: revisado', 'Lot released from quarantine: revisado'],
  [
    'Marcado como dañado en la entrega — Orden OC-1 (Harina)',
    'Marcado como dañado en la entrega — Orden OC-1 (Harina)',
    'Marked as damaged on delivery — Order OC-1 (Harina)',
  ],
  [
    'Marcado como no tramitado — Orden OC-1 (Harina)',
    'Marcado como no tramitado — Orden OC-1 (Harina)',
    'Marked as not processed — Order OC-1 (Harina)',
  ],
  [
    'Reversión a pendiente — Orden OC-1 (Harina)',
    'Reversión a pendiente — Orden OC-1 (Harina)',
    'Reverted to pending — Order OC-1 (Harina)',
  ],
  ['Ajuste de recepción — Orden OC-1 (Harina)', 'Ajuste de recepción — Orden OC-1 (Harina)', 'Receiving adjustment — Order OC-1 (Harina)'],
  ['Shopify: inicio de sincronización', 'Shopify: inicio de sincronización', 'Shopify: sync started'],
  [
    'Shopify: diferencia resuelta con el número de Shopify',
    'Shopify: diferencia resuelta con el número de Shopify',
    'Shopify: difference resolved with the Shopify number',
  ],
  ['Shopify: pedido en línea', 'Shopify: pedido en línea', 'Shopify: online order'],
  ['Shopify: pedido cancelado', 'Shopify: pedido cancelado', 'Shopify: order cancelled'],
  ['Shopify: pedido surtido', 'Shopify: pedido surtido', 'Shopify: order fulfilled'],
  ['Shopify: reembolso en línea', 'Shopify: reembolso en línea', 'Shopify: online refund'],
  ['Shopify: cambio de inventario en Shopify', 'Shopify: cambio de inventario en Shopify', 'Shopify: inventory change in Shopify'],
  ['Shopify: cuadre', 'Shopify: cuadre', 'Shopify: reconciliation'],
  [
    'Shopify: nivel vigente al confirmar un conteo',
    'Shopify: nivel vigente al confirmar un conteo',
    'Shopify: level in effect when confirming a count',
  ],
]

describe('translateReason', () => {
  it.each(CASOS)('%s', async (guardado, enEspanol, enIngles) => {
    expect(translateReason(await panel('es'), guardado, 1)).toBe(enEspanol)
    expect(translateReason(await panel('en'), guardado, 1)).toBe(enIngles)
  })

  it('una venta: en el historial, una palabra; en los movimientos de un ingrediente, de qué platillo fue', async () => {
    const [es, en] = [await panel('es'), await panel('en')]
    expect(translateReason(es, 'Sold 4x Tacos al Pastor', 1)).toBe('vendido')
    expect(translateReason(es, 'Sold 4x Tacos al Pastor', -0.6, true)).toBe('Venta: 4 × Tacos al Pastor')
    expect(translateReason(es, 'Sold 0.5x Arrachera', -0.5, true)).toBe('Venta: 0.5 × Arrachera')
    expect(translateReason(en, 'Sold 4x Tacos al Pastor', -0.6, true)).toBe('Sale: 4 × Tacos al Pastor')
  })

  it.each([
    'pages/Inventory/components/StockMovementsDialog',
    'pages/Inventory/components/InventoryMovementsDialog',
    'components/inventory/RecentMovementsSection',
  ])('%s no pinta el motivo crudo que guarda el servidor', archivo => {
    expect(readFileSync(`src/${archivo}.tsx`, 'utf8')).not.toMatch(/>\{movement\.reason\}</)
  })

  it('lo que escribió una persona se muestra tal cual', async () => {
    const t = await panel('en')
    expect(translateReason(t, 'se cayó la charola', 1)).toBe('se cayó la charola')
  })
})
