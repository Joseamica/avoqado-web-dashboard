import { describe, expect, it } from 'vitest'
import { correoParaMostrar, esCorreoDeRelleno } from '../correoDeRelleno'

describe('correoDeRelleno', () => {
  it('reconoce el correo de relleno sin importar mayúsculas', () => {
    expect(esCorreoDeRelleno('tpv-negocio-1-abc@internal.avoqado.io')).toBe(true)
    expect(esCorreoDeRelleno('TPV-Negocio-1-ABC@Internal.Avoqado.IO')).toBe(true)
  })

  it('no confunde un correo real ni vacíos', () => {
    expect(esCorreoDeRelleno('luis@gmail.com')).toBe(false)
    expect(esCorreoDeRelleno('ana@internal.avoqado.io')).toBe(false)
    expect(esCorreoDeRelleno('tpv-x@gmail.com')).toBe(false)
    expect(esCorreoDeRelleno(null)).toBe(false)
    expect(esCorreoDeRelleno(undefined)).toBe(false)
    expect(esCorreoDeRelleno('')).toBe(false)
  })

  it('con PIN conocido promete el PIN; sin saberlo, sólo «Sin correo»', () => {
    const r = 'tpv-negocio-1-abc@internal.avoqado.io'
    expect(correoParaMostrar(r, true)).toBe('Sin correo · entra con PIN')
    expect(correoParaMostrar(r, false)).toBe('Sin correo')
    expect(correoParaMostrar(r, null)).toBe('Sin correo')
    expect(correoParaMostrar(r)).toBe('Sin correo')
  })

  it('un correo real se queda tal cual', () => {
    expect(correoParaMostrar('luis@gmail.com', true)).toBe('luis@gmail.com')
    expect(correoParaMostrar(null)).toBe('')
  })
})
