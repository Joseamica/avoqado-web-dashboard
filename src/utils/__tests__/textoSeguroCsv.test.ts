import { describe, expect, it } from 'vitest'
import { quitarEscapeCsv, textoSeguroCsv } from '../textoSeguroCsv'

describe('textoSeguroCsv / quitarEscapeCsv', () => {
  it.each(['=SUMA(A1)', '+52', '-Norte', '@x', "'-Norte", "'Ndrangheta", 'Sabritas', 'Peñafiel'])('«%s» sale y regresa exacto', texto => {
    expect(quitarEscapeCsv(textoSeguroCsv(texto))).toBe(texto)
  })

  it('🔴 un texto que ya empieza con apóstrofo lleva otro: «\'-Norte» → «\'\'-Norte» (Codex D18 r2)', () => {
    expect(textoSeguroCsv("'-Norte")).toBe("''-Norte")
  })

  it('una fórmula sale como texto y un nombre normal no cambia', () => {
    expect(textoSeguroCsv('=1+1')).toBe("'=1+1")
    expect(textoSeguroCsv('Sabritas')).toBe('Sabritas')
  })
})
