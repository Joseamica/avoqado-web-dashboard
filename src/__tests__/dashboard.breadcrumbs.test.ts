import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { getDecodedPathSegments } from '@/lib/document-title'

/**
 * La miga de pan traduce cada segmento de la URL con `routeKeyMap` (src/dashboard.tsx).
 * Un segmento SIN entrada no falla: cae a un fallback que humaniza el slug de la URL. Como
 * los slugs estan en ingles, el usuario en espanol termina leyendo "Modifier groups",
 * "Purchase orders" o "Suppliers" dentro de un dashboard en espanol.
 *
 * Ya se parcheo tres veces a mano (promociones, tarjeta digital, y el resto del catalogo).
 * Estos tests existen para que no haya una cuarta: avisan en cuanto alguien agrega una ruta
 * nueva sin traducir, en vez de que se descubra mirando la pantalla meses despues.
 */

const raiz = process.cwd()
const leer = (p: string) => fs.readFileSync(path.join(raiz, p), 'utf8')

function segmentosMapeados(): Set<string> {
  const src = leer('src/dashboard.tsx')
  const bloque = src.slice(src.indexOf('const routeKeyMap'))
  const cuerpo = bloque.slice(0, bloque.indexOf('\n}'))
  const claves = [...cuerpo.matchAll(/^ {2}('?[\w-]+'?)\s*:/gm)].map(m => m[1].replace(/'/g, ''))
  return new Set(claves)
}

function segmentosDeRutas(): Set<string> {
  const rutas = leer('src/routes/venueRoutes.tsx')
  const segs = new Set<string>()
  for (const [, p] of rutas.matchAll(/path:\s*'([^']+)'/g)) {
    for (const parte of p.split('/')) {
      if (parte && !parte.startsWith(':') && parte !== '*') segs.add(parte.toLowerCase())
    }
  }
  return segs
}

/**
 * Deuda congelada: segmentos que hoy siguen sin traducir. Son pantallas internas y
 * segmentos tecnicos que no se leen como seccion.
 * Se puede QUITAR de esta lista (mapeando el segmento), nunca AGREGAR: si un segmento nuevo
 * necesita entrar aqui, lo correcto es traducirlo.
 */
const DEUDA_CONOCIDA = new Set([
  '1',
  '2',
  '3',
  '4',
  '5',
  'venues',
  'wl',
  'kyc-required',
  'config',
  'local',
  'google',
  'area-tickets',
  'beneficiarios',
  'chat',
  'dispersiones',
  'external-settlements',
    'movimientos',
  'pricing',
  'routing-rules',
  'spei',
    'tokens',
  'virtual-terminal',
])

describe('miga de pan · traduccion de las rutas', () => {
  it('la ruta canonica /devices usa el nombre visible traducido de Dispositivos', () => {
    const src = leer('src/dashboard.tsx')
    expect(src).toMatch(/^ {2}devices:\s*'sidebar:routes\.tpv',/m)
  })

  it('🔴 «Exportaciones» no es liga: /exports no existe (sólo /exports/:runId) y daba 404', () => {
    expect(leer('src/dashboard.tsx')).toMatch(/SEGMENTOS_SIN_PAGINA = new Set\(\[[^\]]*'exports'/)
    expect(leer('src/routes/venueRoutes.tsx')).not.toMatch(/path:\s*'exports'/)
  })

  it('🔴 un negocio con acento sale con su nombre: la dirección del navegador llega codificada', () => {
    // Codificada no coincidía con la sucursal y la miga decía «Caf%c3%a9 lomas».
    expect(getDecodedPathSegments('/venues/caf%C3%A9-lomas/home')).toEqual(['venues', 'café-lomas', 'home'])
    expect(leer('src/dashboard.tsx')).toContain('getDecodedPathSegments(location.pathname)')
  })

  it('«orders» dentro de Dispositivos son los pedidos de terminales, no el historial de ventas (hz:7ec64f51:D14)', () => {
    expect(leer('src/dashboard.tsx')).toMatch(/lowerSegment === 'orders' && pathSegments\[index - 1\]\?\.toLowerCase\(\) === 'devices'/)
    for (const [idioma, nombre] of [
      ['es', 'Pedidos'],
      ['en', 'Orders'],
    ])
      expect(JSON.parse(leer(`src/locales/${idioma}/tpv.json`).replace(/^\uFEFF/, '')).tabs.orders).toBe(nombre)
  })

  it('«payment-methods» en Reportes es «Formas de pago»; en Facturación sigue siendo la tarjeta del plan (hz:52f90cc6:D10)', () => {
    expect(leer('src/dashboard.tsx')).toMatch(
      /lowerSegment === 'payment-methods' && pathSegments\[index - 1\]\?\.toLowerCase\(\) === 'reports'\) \{\s+return t\('sidebar:reportsMenu\.paymentMethods'\)/,
    )
    const { reportsMenu, routes } = JSON.parse(leer('src/locales/es/sidebar.json').replace(/^\uFEFF/, ''))
    expect([reportsMenu.paymentMethods, routes.paymentMethods]).toEqual(['Formas de pago', 'Métodos de pago'])
  })

  it('🔴 la sección del menú se llama como en el menú lateral: una estética veía «Creador de Menú» (hz:76b83345:D5)', () => {
    expect(leer('src/components/Sidebar/app-sidebar.tsx')).toMatch(/title: term\('menu'\),\s+url: '#menu'/)
    expect(leer('src/dashboard.tsx')).toMatch(/if \(lowerSegment === 'menumaker'\) return term\('menu'\)/)
    // El título de la pestaña (Combos, Servicios, Opciones, Paquetes) usa el texto fijo: igual que en inglés, sin la palabra de un restaurante.
    expect(JSON.parse(leer('src/locales/es/sidebar.json').replace(/^\uFEFF/, '')).routes.menumaker).toBe('Productos')
  })

  it('🔴 las pantallas de marca blanca se llaman como en su menú lateral, no «Managers» ni «Sales» (hz:e07ccfdd:D1)', () => {
    const mapeados = segmentosMapeados()
    const sinNombre = ['venues', 'managers', 'sales', 'stock', 'stores', 'promoters', 'tpv-config'].filter(s => !mapeados.has(s))
    expect(sinNombre).toEqual([])
  })

  it('no hay rutas nuevas sin traducir', () => {
    const mapeados = segmentosMapeados()
    const nuevos = [...segmentosDeRutas()].filter(s => !mapeados.has(s) && !DEUDA_CONOCIDA.has(s)).sort()

    expect(
      nuevos,
      `Estas rutas nuevas saldrian en INGLES en la miga de pan (se muestra el slug de la URL):\n` +
        nuevos.map(s => `  - ${s}  ->  "${s.replace(/[-_]+/g, ' ').replace(/^./, c => c.toUpperCase())}"`).join('\n') +
        `\n\nAgrega cada una a routeKeyMap en src/dashboard.tsx con su clave de i18n.`,
    ).toEqual([])
  })

  // es y en: el francés no se soporta desde el 28-sep-2026 (founder) — no se agregan claves fr nuevas.
  it('toda clave del mapa existe en los idiomas soportados', () => {
    const src = leer('src/dashboard.tsx')
    const bloque = src.slice(src.indexOf('const routeKeyMap'))
    const cuerpo = bloque.slice(0, bloque.indexOf('\n}'))
    const refs = [...cuerpo.matchAll(/'([\w]+):([\w.]+)'/g)].map(m => ({ ns: m[1], clave: m[2] }))
    expect(refs.length).toBeGreaterThan(20)

    const faltantes: string[] = []
    for (const idioma of ['es', 'en']) {
      for (const { ns, clave } of refs) {
        const archivo = path.join(raiz, `src/locales/${idioma}/${ns}.json`)
        if (!fs.existsSync(archivo)) {
          faltantes.push(`${idioma}/${ns}.json (no existe)`)
          continue
        }
        // 🔴 `\uFEFF` como ESCAPE, no como carácter literal. Escrito literal el BOM es
        // invisible en el editor —parece un espacio raro— y el linter lo rechaza con
        // "Irregular whitespace not allowed", un error que no dice qué carácter es ni
        // dónde empieza. Los .json de i18n llevan BOM y hay que quitarlo para poder
        // parsearlos.
        const json = JSON.parse(fs.readFileSync(archivo, 'utf8').replace(/^\uFEFF/, ''))
        const valor = clave.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown>)?.[k], json)
        if (typeof valor !== 'string' || !valor.trim()) faltantes.push(`${idioma}: ${ns}.${clave}`)
      }
    }
    expect(faltantes, `Claves de i18n usadas por la miga de pan que no existen:\n  ${faltantes.join('\n  ')}`).toEqual([])
  })
})

describe('ruta de arriba · pantallas de la organización', () => {
  it.each(['src/pages/Organization/OrganizationLayout.tsx', 'src/pages/organizations/WLOrganizationLayout.tsx'])(
    '%s: «Ventas › Detalle», no «Sales › Detail» (hz:62da8f7d:D1)',
    archivo => {
      const mapa = leer(archivo).split('const routeMap')[1].split('\n    }')[0]
      expect(mapa).toContain("sales: t('sidebar:playtelecom.sales')")
      expect(mapa).toContain("detail: t('sidebar:routes.detail')")
    },
  )
})
