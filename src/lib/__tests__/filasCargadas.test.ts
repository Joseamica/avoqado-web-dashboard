import { describe, expect, it } from 'vitest'
import { filasCargadas } from '../filasCargadas'

describe('filasCargadas', () => {
  it('la fila que vuelve a venir en la página siguiente sale una vez, en su lugar', () => {
    const a = { id: 'a' }
    const b = { id: 'b' }
    expect(filasCargadas([{ data: [a, b] }, { data: [{ ...b }, { id: 'c' }] }]).map(f => f.id)).toEqual(['a', 'b', 'c'])
  })
  it('sin páginas todavía, o con una vacía: nada', () => {
    expect(filasCargadas(undefined)).toEqual([])
    expect(filasCargadas([{ data: null }, {}])).toEqual([])
  })
})
