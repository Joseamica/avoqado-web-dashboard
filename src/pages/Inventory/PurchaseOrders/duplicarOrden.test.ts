import { expect, it } from 'vitest'
import type { PurchaseOrder } from '@/services/purchaseOrder.service'
import { datosParaDuplicar } from './duplicarOrden'

it('«Duplicar» copia la presentación de cada renglón, la comisión y la dirección de envío (D49)', () => {
  const po = {
    supplierId: 'p1',
    supplier: { id: 'p1' },
    taxRate: 0.16,
    commissionRate: 0.05,
    notes: 'n',
    shippingAddressType: 'CUSTOM',
    shippingAddress: 'Calle 1',
    shippingCity: 'CDMX',
    shippingState: 'CDMX',
    shippingZipCode: '01000',
    items: [
      { rawMaterial: { id: 'i1' }, product: null, quantityOrdered: 2, unit: 'LITER', unitPrice: 180, presentationName: 'Caja de 12' },
    ],
  } as unknown as PurchaseOrder
  const datos = datosParaDuplicar(po)
  expect(datos.commissionRate).toBe(0.05)
  expect(datos.items[0]).toMatchObject({ rawMaterialId: 'i1', quantityOrdered: 2, presentationName: 'Caja de 12' })
  expect(datos).toMatchObject({ shippingAddressType: 'CUSTOM', shippingAddress: 'Calle 1', shippingZipCode: '01000' })
})
