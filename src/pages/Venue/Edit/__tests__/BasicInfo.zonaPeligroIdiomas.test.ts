import { describe, expect, it } from 'vitest'
import en from '@/locales/en/venue.json'
import es from '@/locales/es/venue.json'
import source from '../BasicInfo.tsx?raw'

// En inglés la «Zona de peligro» salía con llaves sin traducir («edit.dangerZone.suspend»).
const keys = [...new Set(source.match(/edit\.(dangerZone|suspendDialog|deleteDialog|toast)\.\w+/g))]
const lookup = (bundle: unknown, key: string) => key.split('.').reduce<any>((node, part) => node?.[part], bundle)

describe('BasicInfo: Zona de peligro, sus ventanas y avisos', () => {
  it.each([
    ['en', en],
    ['es', es],
  ])('%s tiene todos los textos', (_lng, bundle) => {
    expect(keys.length).toBeGreaterThan(10)
    // Los plurales viven como <llave>_one / <llave>_other
    expect(keys.filter(key => !(lookup(bundle, key) ?? lookup(bundle, `${key}_other`)))).toEqual([])
  })
})
