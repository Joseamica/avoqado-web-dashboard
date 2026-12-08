import { describe, expect, it } from 'vitest'
import { conSigno } from '@/lib/redondeoDeEfectivo'
import { conLoQueLlego, fechaDeLaUrl, juntarPaginas, sesionDeLaUrl, tipoDelMovimiento } from './cajaDespuesDelCorte'

describe('hz:de3ca3e4:D1 · lo que llegó después de firmar el corte', () => {
  it('🔴 firmó con sobrante de $80 y llegó una venta de +$80: «Con lo que llegó después» cuadra en $0.00', () => {
    expect(conLoQueLlego(0)).toEqual({ clave: 'balanced', monto: 0 })
  })

  it('el signo es el del corte: positivo = sobrante, negativo = faltante, siempre en valor absoluto', () => {
    expect(conLoQueLlego(30.5)).toEqual({ clave: 'over', monto: 30.5 })
    expect(conLoQueLlego(-12.25)).toEqual({ clave: 'short', monto: 12.25 })
  })

  it('sin conteo (null) no se dice nada; los restos de punto flotante no inventan un sobrante', () => {
    expect(conLoQueLlego(null)).toBeNull()
    expect(conLoQueLlego(undefined)).toBeNull()
    expect(conLoQueLlego(0.1 + 0.2 - 0.3)).toEqual({ clave: 'balanced', monto: 0 })
  })

  it('el importe va con su signo: la venta suma y el retiro o la devolución restan', () => {
    expect(conSigno(80)).toBe('+$80.00')
    expect(conSigno(-80)).toBe('−$80.00')
  })

  it('tipo del movimiento: la devolución se reconoce por su llave aunque viaje como salida', () => {
    expect(tipoDelMovimiento({ tipo: 'PAY_OUT', llave: 'srv-refund:p1' })).toBe('refund')
    expect(tipoDelMovimiento({ tipo: 'PAY_OUT', llave: 'local-1' })).toBe('payOut')
    expect(tipoDelMovimiento({ tipo: 'CASH_SALE', llave: 'srv-cash-sale:p2' })).toBe('sale')
    expect(tipoDelMovimiento({ tipo: 'PAY_IN', llave: null })).toBe('payIn')
    expect(tipoDelMovimiento({ tipo: 'OPENING', llave: null })).toBe('other')
  })
})

describe('hz:de3ca3e4:D1 · listas con cursor', () => {
  it('junta las páginas en orden y no repite un renglón que llegó en dos páginas', () => {
    const p1 = [{ k: 'a' }, { k: 'b' }]
    const p2 = [{ k: 'b' }, { k: 'c' }]
    expect(juntarPaginas([p1, p2], x => x.k).map(x => x.k)).toEqual(['a', 'b', 'c'])
    expect(juntarPaginas([], (x: { k: string }) => x.k)).toEqual([])
  })

  it('?fecha= sólo acepta AAAA-MM-DD; lo demás deja que el servidor elija «hoy»', () => {
    expect(fechaDeLaUrl('2026-12-07')).toBe('2026-12-07')
    expect(fechaDeLaUrl('7/12/2026')).toBeUndefined()
    expect(fechaDeLaUrl('')).toBeUndefined()
    expect(fechaDeLaUrl(null)).toBeUndefined()
  })
})

describe('hz:de3ca3e4:D1 · ?sesion= del aviso «llegó después»', () => {
  it('acepta un id del servidor (cuid) tal cual', () => {
    expect(sesionDeLaUrl('cm4x9k2a10001abcdeff12345')).toBe('cm4x9k2a10001abcdeff12345')
  })

  it('lo vacío, lo que no tiene forma de id o lo demasiado largo se ignora: la pantalla carga normal', () => {
    expect(sesionDeLaUrl(null)).toBeUndefined()
    expect(sesionDeLaUrl('')).toBeUndefined()
    expect(sesionDeLaUrl('../otra')).toBeUndefined()
    expect(sesionDeLaUrl('a b')).toBeUndefined()
    expect(sesionDeLaUrl('x'.repeat(65))).toBeUndefined()
  })
})
