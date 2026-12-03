/**
 * Los centavos de un importe, con la regla de la PANTALLA (hz:5fad4f26:D1, auditoría r2).
 *
 * `Currency` redondea con Intl; `toFixed` y `Math.round(x * 100)` redondean el número en binario y dan otro centavo en importes
 * como 1.005 (100 g a $10.05/kg). Lo que se exporta y lo que se suma tiene que decir lo mismo que lo que se ve.
 */
import { describe, expect, it } from 'vitest'
import { Currency } from '../currency'
import { centavosVisibles, importeVisible } from '../importeVisible'

/** Sólo los dígitos de un importe ya formateado: «$1,234.57» → «123457». */
const digitos = (texto: string) => texto.replace(/\D/g, '')

const IMPORTES = [0, 1, 1.004, 1.005, 2.675, 0.125, 10.045, 8.345, 1234.565, 0.1 + 0.2, 999999.995, 1000000.005, 129.5, 35]

describe('importeVisible / centavosVisibles', () => {
  it.each(IMPORTES)('%s lleva los mismos centavos que enseña Currency', importe => {
    expect(digitos(importeVisible(importe))).toBe(digitos(Currency(importe, false, 'es')))
    expect(String(centavosVisibles(importe))).toBe(String(Number(digitos(Currency(importe, false, 'es')))))
  })

  it('🔴 1.005 se ve $1.01: así se exporta y así se suma (toFixed y Math.round daban 1.00)', () => {
    expect(Currency(1.005, false, 'es')).toContain('1.01')
    expect(importeVisible(1.005)).toBe('1.01')
    expect(centavosVisibles(1.005)).toBe(101)
    expect((1.005).toFixed(2)).toBe('1.00')
    expect(Math.round(1.005 * 100)).toBe(100)
  })

  it('sin símbolo ni separadores de miles, siempre con dos decimales', () => {
    expect(importeVisible(1234567.5)).toBe('1234567.50')
    expect(importeVisible(900)).toBe('900.00')
  })
})
