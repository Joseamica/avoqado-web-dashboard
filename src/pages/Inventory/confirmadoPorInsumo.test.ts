import { describe, expect, it } from 'vitest'

import { confirmadoPorInsumo } from './confirmadoPorInsumo'

const renglon = (r: Record<string, unknown> = {}) => ({
  rawMaterialId: 'huevo',
  quantityOrdered: '50',
  quantityReceived: '0',
  unit: 'KILOGRAM',
  presentationFactor: null,
  receiveStatus: 'PENDING',
  rawMaterial: { id: 'huevo', name: 'Huevo', unit: 'KILOGRAM' },
  ...r,
})
const de = (...items: ReturnType<typeof renglon>[]) => confirmadoPorInsumo([{ items }] as any).get('huevo')

describe('«Confirmado» de Ingredientes, en la unidad del insumo (hz:5e629f81:D3)', () => {
  it('50 cajas de 22 kg son 1,100 kg, no 50', () => {
    expect(de(renglon({ presentationName: 'Caja', presentationFactor: '22' }))).toBe(1100)
  })

  it('suma cajas y kilos de varias órdenes (el caso visto el 15-dic: 3,322.12 kg, no 1,201)', () => {
    const caja = (cajas: string, kilos: string) => renglon({ quantityOrdered: cajas, presentationName: 'Caja', presentationFactor: kilos })
    const ordenes = [{ items: [caja('50', '22'), renglon({ quantityOrdered: '1100' })] }, { items: [caja('50', '22'), caja('1', '22.12')] }]
    expect(confirmadoPorInsumo(ordenes as any).get('huevo')).toBe(3322.12)
  })

  it('un renglón en gramos de un insumo en kilos se convierte', () => {
    expect(de(renglon({ quantityOrdered: '2500', unit: 'GRAM' }))).toBe(2.5)
  })

  it('sólo cuenta lo que falta por llegar, en cajas', () => {
    expect(de(renglon({ quantityReceived: '20', presentationFactor: '22' }))).toBe(660)
  })

  it('lo que llegó de más en un renglón no le resta a otro', () => {
    expect(de(renglon({ quantityOrdered: '10', quantityReceived: '12' }), renglon({ quantityOrdered: '5' }))).toBe(5)
  })

  it.each(['DAMAGED', 'NOT_PROCESSED'])('un renglón %s ya no viene en camino', receiveStatus => {
    expect(de(renglon({ receiveStatus }), renglon({ quantityOrdered: '5' }))).toBe(5)
  })

  it('la mercancía de reventa no entra: esta pantalla es de insumos', () => {
    expect(confirmadoPorInsumo([{ items: [renglon({ rawMaterialId: null, productId: 'p1' })] }] as any).size).toBe(0)
  })

  // Codex r1 #3: redondear en cada suma daba 24.68; y el filtro por rango compara el número que se ve (2 decimales).
  it('redondea una sola vez, al total que se ve: 20 cajas de 1.2344 kg en 20 renglones son 24.69', () => {
    expect(de(...Array.from({ length: 20 }, () => renglon({ quantityOrdered: '1', presentationFactor: '1.2344' })))).toBe(24.69)
    expect(de(renglon({ quantityOrdered: '1', presentationFactor: '21.904' }))).toBe(21.9)
  })

  it('horas de un insumo en minutos se convierten, como en el SERVIDOR (Codex r1 #2)', () => {
    expect(de(renglon({ quantityOrdered: '2', unit: 'HOUR', rawMaterial: { id: 'huevo', name: 'Renta', unit: 'MINUTE' } }))).toBe(120)
  })
})
