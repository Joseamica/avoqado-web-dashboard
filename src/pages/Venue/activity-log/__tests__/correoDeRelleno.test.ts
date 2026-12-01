import { describe, expect, it } from 'vitest'
import { formatDetailValue, toDetailRows } from '../formatActivity'

const palabra = (w: 'yes' | 'no' | 'empty') => w

describe('bitácora: el correo de relleno no se enseña', () => {
  const relleno = 'tpv-un-negocio-1764500000000-ab12cd@internal.avoqado.io'
  it('un valor de relleno sale como «Sin correo»', () => {
    expect(formatDetailValue(relleno, palabra)).toBe('Sin correo')
  })
  it('también dentro de una lista y en las filas del detalle', () => {
    expect(formatDetailValue([relleno, 'a@b.com'], palabra)).toBe('Sin correo, a@b.com')
    const rows = toDetailRows({ email: relleno, before: { email: relleno } }, k => k, palabra)
    expect(JSON.stringify(rows)).not.toContain('internal.avoqado.io')
  })
  it('un correo real se queda igual', () => {
    expect(formatDetailValue('luis@gmail.com', palabra)).toBe('luis@gmail.com')
  })
})
