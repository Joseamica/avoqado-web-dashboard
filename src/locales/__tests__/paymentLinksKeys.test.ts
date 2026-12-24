/** Cada `t('…')` de Ligas de pago sin texto de respaldo existe en es y en: si falta, el dueño lee la llave cruda (hz:a71fa74a:D13). */
import { describe, expect, it } from 'vitest'

import en from '../en/paymentLinks.json'
import es from '../es/paymentLinks.json'

const pantallas = import.meta.glob<string>(['../../pages/PaymentLinks/**/*.tsx', '!**/*.test.tsx'], {
  query: '?raw',
  import: 'default',
  eager: true,
})
const llaves = Object.values(pantallas)
  .filter(codigo => codigo.includes("useTranslation('paymentLinks')"))
  .flatMap(codigo => [...codigo.matchAll(/\bt\(\s*'([\w.]+)'(?!\s*,\s*\{\s*defaultValue|\s*,\s*\{\s*ns:)/g)].map(m => m[1]))

const existe = (textos: object, llave: string) => {
  const padre = llave
    .split('.')
    .slice(0, -1)
    .reduce<any>((nodo, parte) => nodo?.[parte], textos)
  const hoja = llave.split('.').at(-1)!
  return typeof (padre?.[hoja] ?? padre?.[`${hoja}_other`]) === 'string'
}

describe.each([
  ['es', es],
  ['en', en],
])('Ligas de pago en %s', (_, textos) => {
  it('tiene todas las llaves que pide la pantalla', () => {
    expect(llaves.length).toBeGreaterThan(100)
    expect([...new Set(llaves)].filter(llave => !existe(textos, llave))).toEqual([])
  })
})
