import { describe, expect, it } from 'vitest'
import { funcionesALaVista, loQueAgrega, type PlanConFunciones } from '../funcionesDeLaTarjeta'

const plan = (id: string, rango: number, features: string[]): PlanConFunciones => ({ id, nombre: id, rango, features })
const GRATIS = plan('Gratis', 0, [])
const BASICO = plan('Básico', 1, ['LOYALTY_PROGRAM', 'RESERVATIONS'])
const PRO = plan('Pro', 2, ['ADVANCED_REPORTS', 'LOYALTY_PROGRAM', 'RESERVATIONS'])

describe('loQueAgrega', () => {
  it('hereda del plan más cercano que trae completo y sólo nombra lo nuevo', () => {
    expect(loQueAgrega(BASICO, [GRATIS, BASICO, PRO])).toEqual({ hereda: 'Gratis', codes: ['LOYALTY_PROGRAM', 'RESERVATIONS'] })
    expect(loQueAgrega(PRO, [GRATIS, BASICO, PRO])).toEqual({ hereda: 'Básico', codes: ['ADVANCED_REPORTS'] })
  })

  it('🔴 si al de abajo le quitaría una función, no promete «Todo lo de…»: baja al siguiente', () => {
    const sinReservas = plan('Pro', 2, ['ADVANCED_REPORTS', 'LOYALTY_PROGRAM', 'CFDI'])
    expect(loQueAgrega(sinReservas, [GRATIS, BASICO, sinReservas]).hereda).toBe('Gratis')
    expect(loQueAgrega(sinReservas, [BASICO, sinReservas])).toEqual({ hereda: null, codes: sinReservas.features })
  })

  it('un plan que trae lo mismo que otro (Pro Especial y Pro) no dice que hereda de él sin agregar nada', () => {
    const especial = plan('Pro Especial', 3, PRO.features)
    expect(loQueAgrega(especial, [GRATIS, BASICO, PRO, especial]).hereda).toBe('Básico')
  })
})

describe('funcionesALaVista', () => {
  it('cinco a la vista, primero las destacadas del giro, y el resto contado', () => {
    const codes = ['A', 'B', 'C', 'D', 'E', 'F', 'G']
    expect(funcionesALaVista(codes, ['G', 'NO_LA_TRAE', 'C'])).toEqual({ visibles: ['G', 'C', 'A', 'B', 'D'], resto: 2 })
  })

  it('con una de más la nombra en vez de «y 1 función más»', () => {
    expect(funcionesALaVista(['A', 'B', 'C', 'D', 'E', 'F'], [])).toEqual({ visibles: ['A', 'B', 'C', 'D', 'E', 'F'], resto: 0 })
  })

  it('lo que aún no se lanza no se nombra, pero cuenta', () => {
    expect(funcionesALaVista(['CUSTOMER_DISPLAY_PROMOS', 'CFDI'], ['CUSTOMER_DISPLAY_PROMOS'])).toEqual({ visibles: ['CFDI'], resto: 1 })
  })
})
