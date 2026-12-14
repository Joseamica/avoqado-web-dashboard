import { describe, expect, it } from 'vitest'

import { renglonesAMandar } from '../renglonesAMandar'

const tres = [
  { itemId: 'a', quantity: 5 },
  { itemId: 'b', quantity: 0 },
  { itemId: 'c', quantity: 2.5 },
]

describe('renglonesAMandar (hz:35560d5d:D3)', () => {
  it('al recibir, un insumo en 0 no se manda y los demás sí', () => {
    expect(renglonesAMandar('receive', tres)).toEqual([tres[0], tres[2]])
  })

  it('al cerrar diferencia, un insumo en 0 tampoco se manda', () => {
    expect(renglonesAMandar('variance', tres)).toEqual([tres[0], tres[2]])
  })

  it('todo en 0 no deja nada que mandar', () => {
    expect(renglonesAMandar('receive', [{ itemId: 'a', quantity: 0 }])).toEqual([])
  })

  it('al despachar no se quita ningún renglón (el servidor exige cada cantidad > 0)', () => {
    expect(renglonesAMandar('dispatch', tres)).toEqual(tres)
  })
})
