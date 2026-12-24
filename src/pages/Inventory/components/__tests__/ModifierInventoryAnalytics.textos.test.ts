import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

/** Una clave que no existe no falla: sale el respaldo en inglés («Last 30 days», «Attention») en un panel en español (hz:76b83345:D6). */
const leer = (p: string) => fs.readFileSync(path.join(process.cwd(), p), 'utf8').replace(/^\uFEFF/, '')
const busca = (o: any, clave: string) => clave.split('.').reduce((x, k) => x?.[k], o)

describe('Inventario › «Modificadores»: ningún texto cae al respaldo en inglés', () => {
  const claves = [...leer('src/pages/Inventory/components/ModifierInventoryAnalytics.tsx').matchAll(/\b(t|tCommon)\(\s*'([^']+)'/g)]

  it.each(['es', 'en'])('todas sus claves existen en %s', idioma => {
    const textos = { t: JSON.parse(leer(`src/locales/${idioma}/inventory.json`)), tCommon: JSON.parse(leer(`src/locales/${idioma}/common.json`)) }
    expect(claves.length).toBeGreaterThan(20)
    expect(claves.filter(([, de, clave]) => typeof busca(textos[de as 't' | 'tCommon'], clave) !== 'string').map(m => m[2])).toEqual([])
  })
})
