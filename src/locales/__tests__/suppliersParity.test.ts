/**
 * D61: con el panel en inglés, «Inventory › Suppliers» enseñaba «key 'create (en)' returned an object instead of string.» en el
 * botón. `en/suppliers.json` tenía dos `create` (el texto y, más abajo, los avisos de éxito/error); el segundo tapaba al primero.
 * El español los llama `createMessages`/`updateMessages`, que es lo que pide el código. fr no se agrega (se dejó de soportar el 28-sep-2026).
 */
import { describe, expect, it } from 'vitest'
import es from '@/locales/es/suppliers.json'
import en from '@/locales/en/suppliers.json'

const leaves = (value: unknown, prefix = ''): string[] =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? Object.entries(value as Record<string, unknown>).flatMap(([key, child]) => leaves(child, prefix ? `${prefix}.${key}` : key))
    : [prefix]

describe('suppliers translations', () => {
  it('es y en tienen exactamente las mismas llaves', () => {
    expect(leaves(en).sort()).toEqual(leaves(es).sort())
  })

  it.each(['create', 'edit'] as const)('«%s» es un texto en los dos idiomas (el botón y el título lo piden con t())', llave => {
    expect(typeof en[llave]).toBe('string')
    expect(typeof es[llave]).toBe('string')
  })

  it('los avisos de guardado que pide SupplierDialog existen en los dos idiomas', () => {
    for (const idioma of [es, en])
      for (const llave of ['createMessages.success', 'createMessages.error', 'updateMessages.success', 'updateMessages.error'])
        expect(typeof llave.split('.').reduce((n: any, k) => n?.[k], idioma)).toBe('string')
  })
})
