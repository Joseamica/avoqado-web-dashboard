import { expect, it } from 'vitest'
import type { PurchaseOrder } from '@/services/purchaseOrder.service'
import { csvDeLaOrden } from './csvDeLaOrden'

// hz:5e629f81:D1 · El CSV de la ficha y el de la lista: el importe del renglón es el que guardó el SERVIDOR (`item.total`), no
// cantidad × precio (tras cerrar lo que falta descuadraba un centavo), y la columna «Cantidad cerrada» dice cuánto se cerró.
it('lee el importe de item.total y agrega la cantidad cerrada', () => {
  const items = [
    {
      quantityOrdered: '9',
      quantityOrderedOriginal: '10',
      unitPrice: '34.005',
      total: '306.05',
      rawMaterial: { name: 'Harina', sku: 'HA' },
    },
    { quantityOrdered: 2, quantityOrderedOriginal: null, unitPrice: '5', total: '10', rawMaterial: { name: 'Sal', sku: null } },
  ] as unknown as PurchaseOrder['items']
  const csv = csvDeLaOrden({ subtotal: '316.05', taxAmount: '50.57', total: '366.62' }, items, 'Cantidad cerrada')
  expect(csv.split('\n')).toEqual([
    'Item,SKU,Quantity,Cantidad cerrada,Unit Price,Total',
    'Harina,HA,9,1,34.005,306.05',
    'Sal,N/A,2,0,5,10',
    '',
    'Subtotal,,,,,316.05',
    'Tax,,,,,50.57',
    'Total,,,,,366.62',
  ])
})

// hz:e255fb63:D1 · Sin «Ver costos» el archivo trae los mismos renglones, sin ningún importe (ni «null»).
it('sin ver costos sale lo pedido y ningún importe', () => {
  const items = [
    { quantityOrdered: '9', quantityOrderedOriginal: '10', unitPrice: null, total: null, rawMaterial: { name: 'Harina', sku: 'HA' } },
  ] as unknown as PurchaseOrder['items']
  const orden = { subtotal: null, taxAmount: null, total: null } as unknown as PurchaseOrder
  expect(csvDeLaOrden(orden, items, 'Cantidad cerrada', false)).toBe('Item,SKU,Quantity,Cantidad cerrada\nHarina,HA,9,1')
})
