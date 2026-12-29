/**
 * Guardia estática (hz:9934d7f6:D1): ningún aviso enseña `error.message` a secas. En un fallo de axios ése es «Request failed
 * with status code 500» o «Network Error», en inglés, y tira el motivo que mandó el SERVIDOR. Usa `motivoParaAviso`.
 */
import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const src = resolve(__dirname, '../..')
const PATRON = /description:\s*(error|err|e)\??\.message\b(?!\s*[=!]==)/ // una comparación contra un código no es el aviso

describe('avisos de error: sin el mensaje crudo de axios', () => {
  it('ningún archivo de src pone `description: error.message`', () => {
    const archivos = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter(f => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f))
    expect(archivos.length).toBeGreaterThan(500)
    expect(archivos.filter(f => PATRON.test(readFileSync(resolve(src, f), 'utf8')))).toEqual([])
  })
})
