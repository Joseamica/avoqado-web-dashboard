import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import en from '@/locales/en/payment.json'
import es from '@/locales/es/payment.json'
import fr from '@/locales/fr/payment.json'

// hz:ce881108:D2: la ventana salía en español con el panel en inglés. Cada frase que pide tiene que estar en los tres idiomas.
const fuente = ['ManualPaymentDialog.tsx', 'ExternalSourceCombobox.tsx']
  .map(f => readFileSync(join(process.cwd(), 'src/components/ManualPaymentDialog', f), 'utf8'))
  .join('\n')
const claves = [...new Set([...fuente.matchAll(/t\('(manualPayment\.[\w.]+)'/g)].map(m => m[1]))]
const leer = (json: object, clave: string) => clave.split('.').reduce<any>((o, k) => o?.[k], json)

describe('Registrar pago manual: textos', () => {
  it('encuentra las frases de la ventana', () => expect(claves.length).toBeGreaterThan(50))

  it.each([
    ['es', es],
    ['en', en],
    ['fr', fr],
  ])('todas existen en %s', (_idioma, json) => {
    expect(claves.filter(c => typeof leer(json, c) !== 'string')).toEqual([])
  })
})
