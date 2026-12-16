import { describe, expect, it } from 'vitest'

import { aCentesimas, confirmadoPorInsumo } from './confirmadoPorInsumo'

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

  // Codex r1 #3 y r2: redondear en cada suma daba 24.68; 0.435 salía 0.43; y 4 g que faltan siguen «En Tránsito».
  it('redondea una sola vez, al final, y lo que se pinta es la centésima correcta', () => {
    const total = de(...Array.from({ length: 20 }, () => renglon({ quantityOrdered: '1', presentationFactor: '1.2344' })))!
    expect(total).toBe(24.688)
    expect(aCentesimas(total)).toBe(24.69)
    expect(aCentesimas(de(renglon({ quantityOrdered: '3', presentationFactor: '0.145' }))!)).toBe(0.44)
    expect(de(renglon({ quantityOrdered: '1.004', quantityReceived: '1' }))).toBe(0.004)
  })

  it('horas de un insumo en minutos se convierten, como en el SERVIDOR (Codex r1 #2)', () => {
    expect(de(renglon({ quantityOrdered: '2', unit: 'HOUR', rawMaterial: { id: 'huevo', name: 'Renta', unit: 'MINUTE' } }))).toBe(120)
  })
})
