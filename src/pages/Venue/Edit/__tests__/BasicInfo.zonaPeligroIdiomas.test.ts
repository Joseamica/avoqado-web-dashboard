import { describe, expect, it } from 'vitest'
import en from '@/locales/en/venue.json'
import es from '@/locales/es/venue.json'
import source from '../BasicInfo.tsx?raw'

// En inglés esta pantalla enseñaba llaves sin traducir («edit.dangerZone.suspend») y textos fijos en español.
const keys = [...new Set([...source.matchAll(/'(?:venue:)?(edit\.[\w.]+)'/g)].map(m => m[1]))]
const lookup = (bundle: unknown, key: string) => key.split('.').reduce<any>((node, part) => node?.[part], bundle)

describe('BasicInfo en cualquier idioma', () => {
  it('no deja textos en español fijos en el código', () => {
    const code = source.replace(/\{?\/\*[\s\S]*?\*\/\}?|(?<!:)\/\/.*$/gm, '')
    expect(code.split('\n').filter(line => /[áéíóúñ¿¡]/i.test(line))).toEqual([])
  })

  it.each([
    ['en', en],
    ['es', es],
  ])('%s tiene todos los textos', (_lng, bundle) => {
    expect(keys.length).toBeGreaterThan(10)
    // Los plurales viven como <llave>_one / <llave>_other
    expect(keys.filter(key => !(lookup(bundle, key) ?? lookup(bundle, `${key}_other`)))).toEqual([])
  })
})
