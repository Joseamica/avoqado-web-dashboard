/**
 * D15 (5-nov-2026): al fallar el alta de un cliente, el aviso salía titulado «common.error». 43 pantallas llaman
 * `tCommon('common.error')` (y otras `common.*`) y esa llave no existía en `common.json`: i18next enseña la llave tal cual.
 * Toda llave `common.*` que el código pide por el espacio común tiene que existir en español y en inglés.
 */
import fs from 'node:fs'
import path from 'node:path'
import i18next from 'i18next'
import { describe, expect, it } from 'vitest'

const SRC = path.resolve(__dirname, '../..')
const archivos = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    const ruta = path.join(dir, e.name)
    if (e.isDirectory()) return e.name === '__tests__' || e.name === 'locales' ? [] : archivos(ruta)
    return /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [ruta] : []
  })

const pedidas = new Set<string>()
for (const archivo of archivos(SRC)) {
  for (const m of fs.readFileSync(archivo, 'utf8').matchAll(/tCommon\(\s*'common\.([A-Za-z_]+)'/g)) pedidas.add(m[1])
}

describe.each(['es', 'en'])('common.json en %s', idioma => {
  const comun = JSON.parse(fs.readFileSync(path.join(SRC, 'locales', idioma, 'common.json'), 'utf8')).common ?? {}

  it('tiene todas las llaves common.* que pide el código', () => {
    expect(pedidas.size).toBeGreaterThan(0)
    expect([...pedidas].filter(llave => typeof comun[llave] !== 'string')).toEqual([])
  })
})

// D6 (16-nov, full-testing de asistencia verificada): la página de permiso negado salía en inglés («Access Denied») con el panel en
// español. Los guardias de ruta piden `routeProtection.*` por el espacio por defecto (common.json) y esas llaves sólo vivían en
// superadmin.json: i18next caía al texto en inglés del código o enseñaba la llave cruda.
const GUARDIAS = ['PermissionProtectedRoute.tsx', 'AdminProtectedRoute.tsx', 'ManagerProtectedRoute.tsx']
const deLosGuardias = new Set<string>()
for (const g of GUARDIAS) {
  for (const m of fs.readFileSync(path.join(SRC, 'routes', g), 'utf8').matchAll(/t\(\s*'routeProtection\.([A-Za-z_]+)'/g))
    deLosGuardias.add(m[1])
}
describe.each(['es', 'en'])('routeProtection en common.json (%s)', idioma => {
  const llaves = JSON.parse(fs.readFileSync(path.join(SRC, 'locales', idioma, 'common.json'), 'utf8')).routeProtection ?? {}
  it('tiene todas las llaves que piden los guardias de ruta', () => {
    expect(deLosGuardias.size).toBeGreaterThan(2)
    expect([...deLosGuardias].filter(llave => typeof llaves[llave] !== 'string')).toEqual([])
  })
})

// hz:78a44aa6:D1 y hz:19aedcbb:D1: «Detalles del Nuevo Proveedor» decía «email» y «phone», y unas 30 pantallas más pedían
// `common:…` que no existía: i18next enseña el nombre de la llave (o el texto de respaldo, en un solo idioma).
const conPrefijo = new Set<string>()
for (const archivo of archivos(SRC)) {
  for (const m of fs.readFileSync(archivo, 'utf8').matchAll(/\bt[A-Za-z]*\(\s*['"`]common:([A-Za-z0-9_.-]+)['"`]/g)) conPrefijo.add(m[1])
}
describe.each(['es', 'en'])('llaves common:… que pide el panel (%s)', idioma => {
  const comun = JSON.parse(fs.readFileSync(path.join(SRC, 'locales', idioma, 'common.json'), 'utf8'))
  // El buscador de i18next, que entiende igual `error.retry` escrito como una sola llave o anidado.
  const i18n = i18next.createInstance()
  const listo = i18n.init({ lng: idioma, resources: { [idioma]: { common: comun } } })
  const esTexto = (llave: string) => typeof i18n.getResource(idioma, 'common', llave) === 'string'

  it('existen todas', async () => {
    await listo
    expect(conPrefijo.size).toBeGreaterThan(20)
    const faltan = [...conPrefijo].filter(llave => !esTexto(llave) && !(esTexto(`${llave}_one`) && esTexto(`${llave}_other`)))
    expect(faltan).toEqual([])
  })
})

// hz:e8c8a280:D7: cinco ventanas de Inventario enseñaban un botón «cancel»: pedían `cancel` a inventory.json y no existía.
const deInventario = new Set<string>()
for (const archivo of archivos(path.join(SRC, 'pages/Inventory'))) {
  const codigo = fs.readFileSync(archivo, 'utf8')
  if (!/\{ t \} = useTranslation\('inventory'\)/.test(codigo)) continue
  for (const m of codigo.matchAll(/\bt\(\s*'([A-Za-z_]+)'\s*\)/g)) deInventario.add(m[1])
}

describe.each(['es', 'en'])('inventory.json en %s', idioma => {
  it('tiene las llaves sueltas que piden las pantallas de Inventario (cancel, save…)', () => {
    const inventario = JSON.parse(fs.readFileSync(path.join(SRC, 'locales', idioma, 'inventory.json'), 'utf8'))
    expect(deInventario).toContain('cancel')
    expect([...deInventario].filter(llave => typeof inventario[llave] !== 'string')).toEqual([])
  })
})
