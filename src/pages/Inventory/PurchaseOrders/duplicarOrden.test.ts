import { expect, it } from 'vitest'
import type { PurchaseOrder } from '@/services/purchaseOrder.service'
import { datosParaDuplicar, puedeEditarRenglones } from './duplicarOrden'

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

it('«Duplicar» lleva el IVA de compra vigente de cada artículo, también el de un insumo inactivo (D8)', () => {
  const po = {
    items: [
      { rawMaterial: { id: 'i1', isActive: false, ivaCompra: 'IVA_0' }, product: null, quantityOrdered: 1, unit: 'KILOGRAM', unitPrice: 10 },
      { rawMaterial: null, product: { id: 'p1', ivaCompraTraducido: 'EXENTO' }, quantityOrdered: 1, unit: 'UNIT', unitPrice: 10 },
    ],
  } as unknown as PurchaseOrder
  const { items } = datosParaDuplicar(po)
  expect(items[0].rawMaterial).toMatchObject({ ivaCompra: 'IVA_0' })
  expect(items[1].product).toMatchObject({ ivaCompraTraducido: 'EXENTO' })
})

it.each([
  ['DRAFT', true],
  ['REJECTED', true],
  ['SENT', false], // «Editar tarifas» sí admite enviada; editar renglones no
  ['CONFIRMED', false],
  ['RECEIVED', false],
  ['CANCELLED', false],
])('puedeEditarRenglones: %s → %s', (status, esperado) => {
  expect(puedeEditarRenglones({ status } as Pick<PurchaseOrder, 'status'>)).toBe(esperado)
})
