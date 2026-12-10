/**
 * D3 (hz:b269897f:D8): el paso del IVA del recorrido ya no manda a activar «Añadir impuesto» (ese control ya no existe en la
 * orden): el IVA sale de cada artículo y es estimado. El texto por omisión del recorrido es el mismo que el de es.
 */
import fs from 'node:fs'
import path from 'node:path'
import { expect, it } from 'vitest'
import en from '@/locales/en/purchaseOrders.json'
import es from '@/locales/es/purchaseOrders.json'

const ES =
  'El IVA sale de cada artículo (16 %, Tasa 0 % o Exento) y es estimado: el real es el de la factura del proveedor. El total es lo que vas a pagar.'

it('el paso del IVA dice de dónde sale el IVA, en es, en y en el texto por omisión del recorrido', () => {
  expect(es.tourPurchaseOrder.step5.description).toBe(ES)
  expect(en.tourPurchaseOrder.step5.description).not.toMatch(/Add tax/i)
  expect(en.tourPurchaseOrder.step5.description).toMatch(/each item/)
  const hook = fs.readFileSync(path.resolve(__dirname, 'usePurchaseOrderTour.ts'), 'utf8')
  expect(hook).toContain(`'${ES}'`)
  expect(hook).not.toMatch(/Añadir impuesto/)
})
