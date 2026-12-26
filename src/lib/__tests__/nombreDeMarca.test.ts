/**
 * hz:8c329ffe:D3 · La marca de la tarjeta se lee como la dice una persona en cualquier pantalla del panel. Con las traducciones
 * reales y el `t` de OTRA pantalla (`payment`): no hace falta haber abierto Cortes de caja.
 */
import { describe, expect, it } from 'vitest'
import i18n from '@/i18n'
import { nombreDeMarca } from '../nombreDeMarca'

const t = i18n.getFixedT('es', 'payment')

describe('nombreDeMarca', () => {
  it.each([
    ['AMERICAN_EXPRESS', 'American Express'],
    ['OTHER', 'Otra'],
    ['visa', 'Visa'],
    ['DINERS_CLUB', 'DINERS CLUB'], // sin nombre guardado: sale sin guiones de código
    ['', ''],
    [null, ''],
    [undefined, ''],
  ])('%s se lee «%s»', (marca, nombre) => {
    expect(nombreDeMarca(marca, t)).toBe(nombre)
  })
})
