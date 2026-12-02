import { describe, expect, it } from 'vitest'
import { motivoPinInvalido, soloDigitosDePin } from '@/utils/pin'

describe('soloDigitosDePin', () => {
  it('quita lo que no es dígito', () => {
    expect(soloDigitosDePin('12a3b4')).toBe('1234')
    expect(soloDigitosDePin('12-34')).toBe('1234')
  })

  it('no corta dígitos: más de 10 se queda para que la validación lo rechace (cortar guardaba otro PIN)', () => {
    expect(soloDigitosDePin('12345678901')).toBe('12345678901')
    expect(soloDigitosDePin('1234-567890')).toBe('1234567890')
  })
})

describe('motivoPinInvalido', () => {
  it('rechaza exactamente 8 dígitos con el mismo copy del SERVIDOR', () => {
    expect(motivoPinInvalido('12345678')).toBe(
      'Un PIN de 8 números no sirve: la terminal lo usa para el acceso de soporte. Usa 4 a 7, 9 o 10.',
    )
  })

  it('acepta 4 a 7, 9 y 10 dígitos', () => {
    for (const pin of ['1234', '12345', '123456', '1234567', '123456789', '1234567890']) {
      expect(motivoPinInvalido(pin)).toBeNull()
    }
  })

  it('rechaza fuera de rango o con no-dígitos con el copy de formato', () => {
    for (const pin of ['', '123', '12345678901', '12a45']) {
      expect(motivoPinInvalido(pin)).toBe('El PIN debe tener entre 4 y 10 dígitos')
    }
  })

  it('usa los textos traducidos que le pasen', () => {
    expect(motivoPinInvalido('123', { formato: 'F' })).toBe('F')
    expect(motivoPinInvalido('12345678', { ocho: 'O' })).toBe('O')
  })
})
