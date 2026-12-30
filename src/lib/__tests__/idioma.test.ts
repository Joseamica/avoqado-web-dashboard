// hz:18da2479:D1: el panel bajaba los textos de los tres idiomas y todo el superadmin antes de pintar nada (2 MB: 12 s en blanco a 1.6 Mbps).
import { readdirSync, readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const pendientes: Array<() => void> = []
let falla = false
vi.mock('@/lib/idioma', () => ({
  detectarIdioma: () => 'es',
  bajarTextos: (idioma: string) =>
    new Promise((resolve, reject) => {
      const listo = () =>
        falla ? reject(new Error('Failed to fetch dynamically imported module')) : resolve({ common: { hola: `hola en ${idioma}` } })
      // Los de arranque llegan solos; los que se piden después, cuando la prueba lo dice.
      if (pendientes.length || arrancado) pendientes.push(listo)
      else listo()
    }),
}))
let arrancado = false

const nuevo = async () => {
  vi.resetModules()
  const { default: i18n } = await import('@/i18n')
  arrancado = true
  for (const idioma of ['en', 'fr']) i18n.removeResourceBundle(idioma, 'translation')
  return i18n
}

beforeEach(() => {
  arrancado = false
  falla = false
  pendientes.length = 0
})
afterEach(() => localStorage.clear())

describe('cambiar de idioma con sus textos sin bajar', () => {
  it('no cambia hasta que llegan: la pantalla nunca enseña claves', async () => {
    const i18n = await nuevo()
    const cambio = i18n.changeLanguage('en')
    expect(i18n.language).toBe('es')
    expect(i18n.t('hola')).toBe('hola en es')

    pendientes.forEach(listo => listo())
    await cambio
    expect(i18n.language).toBe('en')
    expect(i18n.t('hola')).toBe('hola en en')
  })

  it('gana el último que se pidió, aunque el primero llegue después', async () => {
    const i18n = await nuevo()
    const lento = i18n.changeLanguage('en')
    await i18n.changeLanguage('es')
    pendientes.forEach(listo => listo())
    await lento
    expect(i18n.language).toBe('es')
  })

  it('si no bajan, se queda en el que estaba y lo dice', async () => {
    const i18n = await nuevo()
    falla = true
    const cambio = i18n.changeLanguage('en')
    pendientes.forEach(listo => listo())
    await expect(cambio).rejects.toThrow('Failed to fetch')
    expect(i18n.language).toBe('es')
    expect(i18n.t('hola')).toBe('hola en es')
  })
})

describe('los textos de un idioma ya vienen completos (`scripts/textos-por-idioma.ts`)', () => {
  type Hojas = Record<string, unknown>
  const hojas = (o: unknown, clave = ''): Hojas =>
    o && typeof o === 'object' && !Array.isArray(o)
      ? Object.assign({}, ...Object.entries(o).map(([k, v]) => hojas(v, clave ? `${clave}.${k}` : k)))
      : { [clave]: o }
  const escritos = (idioma: string): Hojas =>
    Object.assign(
      {},
      ...readdirSync(`src/locales/${idioma}`)
        .filter(archivo => archivo.endsWith('.json'))
        .map(archivo =>
          hojas(JSON.parse(readFileSync(`src/locales/${idioma}/${archivo}`, 'utf8').replace(/^\uFEFF/, '')), archivo.slice(0, -5)),
        ),
    )

  it('en español está todo lo escrito, y lo que falta sale en inglés, como antes', async () => {
    const es = escritos('es')
    const en = escritos('en')
    const bajado = hojas((await import('virtual:textos/es')).default)
    expect(bajado).toMatchObject(es)

    const faltaban = Object.keys(en).filter(clave => !(clave in es))
    expect(faltaban.filter(clave => bajado[clave] !== en[clave])).toEqual([])
    expect(bajado['superadmin.profitAnalytics.title']).toBe(en['superadmin.profitAnalytics.title'])
  })
})

describe('lo que se baja al abrir', () => {
  it('ninguna pantalla se importa directo en la lista de rutas: viajaría en el arranque de todos', () => {
    expect(readFileSync('src/routes/lazyComponents.ts', 'utf8')).not.toMatch(/^(export \{|import .*@\/pages)/m)
  })

  it('`index.html` enseña el logo sin esperar a nadie: ni al panel ni a las letras de Google', () => {
    const html = readFileSync('index.html', 'utf8')
    expect(html).toMatch(/<div id="root">\s*<div class="arranque">\s*<svg/)
    for (const hoja of html.match(/<link[^>]+rel="stylesheet"[^>]*>/g) ?? []) expect(hoja).toContain('media="print"')
  })
})
