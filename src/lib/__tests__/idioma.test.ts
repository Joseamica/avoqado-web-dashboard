// hz:18da2479:D1: el panel bajaba los textos de los tres idiomas y todo el superadmin antes de pintar nada (2 MB: 12 s en blanco a 1.6 Mbps).
import { readdirSync, readFileSync } from 'node:fs'
import i18next, { createInstance, type i18n as I18n } from 'i18next'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const pedidos: Array<{ idioma: string; llega: () => void; falla: () => void }> = []
let detectado = 'es'
vi.mock('@/lib/idioma', async importar => ({
  ...(await importar<typeof import('@/lib/idioma')>()),
  idiomaAlAbrir: () => detectado,
  bajarTextos: (idioma: string) =>
    new Promise((resolve, reject) =>
      pedidos.push({
        idioma,
        llega: () => resolve({ textos: { common: { hola: `hola en ${idioma}` } }, respaldo: { common: { falta: 'missing' } } }),
        falla: () => reject(new Error('Failed to fetch dynamically imported module')),
      }),
    ),
}))

/** Como en producción: sólo el idioma detectado. Con `MODE` de pruebas se cargarían los tres. */
const abrir = async () => {
  vi.resetModules()
  const modulo = await import('@/i18n')
  return { i18n: modulo.default, listos: modulo.textosListos }
}
const abierto = async () => {
  const { i18n, listos } = await abrir()
  pedidos.shift()!.llega()
  await listos
  return i18n
}

const guardado = () => vi.mocked(localStorage.setItem).mock.calls.slice(-1)[0]
const reload = vi.fn()
// `vi.resetModules` no alcanza a i18next: cada apertura envolvería otra vez el mismo `changeLanguage`.
const cambiarDeFabrica = i18next.changeLanguage
beforeEach(() => {
  i18next.changeLanguage = cambiarDeFabrica
  vi.mocked(localStorage.setItem).mockReset()
  vi.stubEnv('MODE', 'production')
  vi.stubGlobal('location', { ...window.location, reload })
  detectado = 'es'
  pedidos.length = 0
  reload.mockClear()
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  sessionStorage.clear()
})

describe('al abrir', () => {
  it('el idioma se decide y se guarda una vez; volver a preguntar no pisa lo que otra pestaña eligió', async () => {
    vi.resetModules()
    const { idiomaAlAbrir } = await vi.importActual<typeof import('@/lib/idioma')>('@/lib/idioma')
    const primero = idiomaAlAbrir()
    expect(guardado()).toEqual(['lang', primero])
    vi.mocked(localStorage.getItem).mockReturnValue(primero === 'es' ? 'en' : 'es')
    expect(idiomaAlAbrir()).toBe(primero)
    expect(localStorage.setItem).toHaveBeenCalledTimes(1)
    vi.mocked(localStorage.getItem).mockReset()
  })

  it('otra pestaña cambia el idioma mientras bajan los textos: ésta abre en el que pidió y no pisa lo elegido allá', async () => {
    const { i18n, listos } = await abrir()
    detectado = 'en'
    vi.mocked(localStorage.setItem).mockClear()
    pedidos.shift()!.llega()
    await listos
    expect(i18n.t('hola')).toBe('hola en es')
    expect(localStorage.setItem).not.toHaveBeenCalled()
  })

  it('si no bajan, recarga una sola vez aunque cada intento tarde más de 30 s; al abrir bien, vuelve a poder', async () => {
    for (let intento = 0; intento < 3; intento++) {
      await abrir()
      pedidos.shift()!.falla()
      await new Promise(listo => setTimeout(listo))
    }
    expect(reload).toHaveBeenCalledTimes(1)
    await abierto()
    await abrir()
    pedidos.shift()!.falla()
    await new Promise(listo => setTimeout(listo))
    expect(reload).toHaveBeenCalledTimes(2)
  })
})

describe('cambiar de idioma con sus textos sin bajar', () => {
  it('no cambia hasta que llegan: la pantalla nunca enseña claves, aunque del inglés ya esté el respaldo', async () => {
    const i18n = await abierto()
    expect(i18n.t('falta')).toBe('missing')
    const cambio = i18n.changeLanguage('en')
    expect(i18n.t('hola')).toBe('hola en es')

    pedidos.shift()!.llega()
    await cambio
    expect(i18n.t('hola')).toBe('hola en en')
    expect(guardado()).toEqual(['lang', 'en'])
  })

  it('gana el último que se pidió, aunque el primero llegue después', async () => {
    const i18n = await abierto()
    const lento = i18n.changeLanguage('en')
    await i18n.changeLanguage('es')
    pedidos.shift()!.llega()
    await lento
    expect(i18n.language).toBe('es')
  })

  it('si no bajan, se queda en el que estaba, no lo guarda y se puede volver a pedir', async () => {
    const i18n = await abierto()
    const cambio = i18n.changeLanguage('en')
    pedidos.shift()!.falla()
    await expect(cambio).rejects.toThrow('Failed to fetch')
    expect(i18n.t('hola')).toBe('hola en es')
    expect(guardado()).toEqual(['lang', 'es'])

    const otro = i18n.changeLanguage('en')
    pedidos.shift()!.llega()
    await otro
    expect(i18n.language).toBe('en')
  })

  it('cambia aunque el navegador no deje guardar la preferencia', async () => {
    const i18n = await abierto()
    vi.mocked(localStorage.setItem).mockImplementation(() => {
      throw new Error('lleno')
    })
    const cambio = i18n.changeLanguage('en')
    pedidos.shift()!.llega()
    await cambio
    expect(i18n.language).toBe('en')
  })
})

describe('cada idioma dice lo mismo que cuando bajaban los tres (`scripts/textos-por-idioma.ts`)', () => {
  type Hojas = Record<string, unknown>
  const claves = (o: unknown, clave = ''): string[] =>
    o && typeof o === 'object' && !Array.isArray(o)
      ? Object.entries(o).flatMap(([k, v]) => claves(v, clave ? `${clave}.${k}` : k))
      : [clave]
  const escritos = (idioma: string): Record<string, Hojas> =>
    Object.fromEntries(
      readdirSync(`src/locales/${idioma}`)
        .filter(archivo => archivo.endsWith('.json'))
        .map(archivo => [
          archivo.slice(0, -5),
          JSON.parse(readFileSync(`src/locales/${idioma}/${archivo}`, 'utf8').replace(/^\uFEFF/, '')),
        ]),
    )
  const con = async (lng: string, resources: Record<string, Record<string, Hojas>>): Promise<I18n> => {
    const i18n = createInstance()
    await i18n.init({ lng, resources, fallbackLng: 'en', supportedLngs: ['en', 'es', 'fr'], interpolation: { escapeValue: false } })
    return i18n
  }

  it.each([
    ['es', () => import('virtual:textos/es')],
    ['en', () => import('virtual:textos/en')],
    ['fr', () => import('virtual:textos/fr')],
  ])(
    '%s: todas las claves, con 0, 1, 2 y un millón',
    async (idioma, bajar) => {
      const todos = { es: escritos('es'), en: escritos('en'), fr: escritos('fr') }
      const { textos, respaldo } = (await bajar()).default
      const antes = await con(idioma, todos)
      const ahora = await con(idioma, { en: respaldo, [idioma]: textos })

      const distintos: string[] = []
      let vistas = 0
      for (const espacio of new Set([...Object.keys(todos.en), ...Object.keys(todos[idioma as 'es'])])) {
        const todas = [...claves(todos.en[espacio] ?? {}), ...claves(todos[idioma as 'es'][espacio] ?? {})]
        const raices = todas.map(clave => clave.replace(/_(zero|one|two|few|many|other)$/, ''))
        for (const clave of new Set([...todas, ...raices]))
          for (const count of [undefined, 0, 1, 2, 1_000_000]) {
            vistas++
            const opciones = { ns: espacio, count, returnObjects: true }
            if (JSON.stringify(antes.t(clave, opciones)) !== JSON.stringify(ahora.t(clave, opciones)))
              distintos.push(`${espacio}:${clave} (${count})`)
          }
      }
      expect(distintos).toEqual([])
      expect(vistas).toBeGreaterThan(50_000)
    },
    60_000,
  )
})

describe('lo que se baja al abrir', () => {
  it('ninguna pantalla se importa directo en la lista de rutas: viajaría en el arranque de todos', () => {
    expect(readFileSync('src/routes/lazyComponents.ts', 'utf8')).not.toMatch(/^(export \{|import .*@\/pages)/m)
  })

  it('`index.html` enseña el logo sin esperar a nadie: ni al panel ni a las letras de Google', () => {
    const html = readFileSync('index.html', 'utf8')
    expect(html).toMatch(/<div id="root">\s*<div class="arranque">\s*<svg/)
    for (const hoja of html.match(/<link[^>]+rel="stylesheet"[^>]*>/g) ?? []) expect(hoja).toContain('media="print"')
    expect(html.slice(0, html.indexOf('class="arranque"'))).not.toContain('<script src=')
  })

  it('«Volver a cargar» conserva lo que va después del `#`: ahí viaja la clave de la liga de documentos', () => {
    const html = readFileSync('index.html', 'utf8')
    for (const boton of html.match(/<a href=""[^>]*>/g) ?? ['']) expect(boton).toContain('location.reload(); return false')
  })
})
