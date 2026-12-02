import i18next from 'i18next'
import { describe, expect, it } from 'vitest'
import es from '@/locales/es/playtelecom.json'
import en from '@/locales/en/playtelecom.json'

// hz:0b19f986:D6 — «Subir ventas fuera de TPV» decía «9 creada» y «Crear 6 venta»: sus plurales usaban la terminación
// `_plural` de i18next v3 y la app usa la v4 (`_one`/`_other`). La prueba de la pantalla no lo veía porque su traductor
// cae al defaultValue; ésta usa los JSON reales.
async function traductor(lng: 'es' | 'en') {
  const i18n = i18next.createInstance()
  await i18n.init({ lng, resources: { [lng]: { playtelecom: lng === 'es' ? es : en } }, ns: ['playtelecom'], defaultNS: 'playtelecom' })
  return i18n.t.bind(i18n)
}

describe('plurales de «Subir ventas fuera de TPV»', () => {
  it.each([
    ['manualSales.createdSummary', 9, '9 creadas'],
    ['manualSales.createdSummary', 1, '1 creada'],
    ['manualSales.omittedSummary', 2, '2 omitidas'],
    ['manualSales.createButton', 6, 'Crear 6 ventas'],
    ['manualSales.createButton', 1, 'Crear 1 venta'],
    ['manualSales.rejectedCount', 3, '3 rechazadas'],
    ['manualSales.rejectedSummary', 2, 'de ellas, 2 rechazadas'],
    ['manualSales.notCreatedCount', 2, '2 no se crearon'],
    ['manualSales.notCreatedCount', 1, '1 no se creó'],
  ] as const)('es: %s con %i → «%s»', async (key, count, esperado) => {
    const t = await traductor('es')
    expect(t(key, { count })).toBe(esperado)
  })

  it.each([
    ['manualSales.createButton', 6, 'Create 6 sales'],
    ['manualSales.notCreatedCount', 2, '2 not created'],
  ] as const)('en: %s con %i → «%s»', async (key, count, esperado) => {
    const t = await traductor('en')
    expect(t(key, { count })).toBe(esperado)
  })

  it('ninguna llave de manualSales usa la terminación vieja `_plural`', () => {
    for (const fuente of [es, en]) {
      const llaves = Object.keys((fuente as { manualSales: Record<string, unknown> }).manualSales)
      expect(llaves.filter(k => k.endsWith('_plural'))).toEqual([])
    }
  })
})
