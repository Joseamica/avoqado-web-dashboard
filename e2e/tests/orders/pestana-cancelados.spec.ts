/**
 * hz:e9a77248:D4 y :A (2-dic): la pestaña «Cancelados» de Ventas › Pedidos siempre decía 0 y salía vacía aunque el negocio tuviera
 * cuentas canceladas. El SERVIDOR deja fuera CANCELLED cuando no se le piden estados (buildOrdersWhereClause, 4-feb) y la
 * pestaña filtraba en el navegador lo que ya había llegado.
 *
 * Los simulacros contestan COMO el SERVIDOR: sin `statuses` no hay canceladas; con `statuses=CANCELLED`, sólo canceladas.
 * Así la prueba falla si la pestaña deja de pedirlas.
 *
 * hz:e9a77248:A: la dirección de Pedidos (`?tab=cancelled&from=…&to=…&withVoids=1`) y el filtro «Con productos cancelados». El
 * simulacro también contesta como el SERVIDOR: con `withVoids=1` trae las cuentas con anulaciones (incluida una ABIERTA, PENDING),
 * sin canceladas, y su resumen dice `withVoids: true`; un SERVIDOR viejo ignora el parámetro y no manda esa marca.
 */
import { expect, test, type Page, type Route } from '@playwright/test'

import { setupApiMocks } from '../../fixtures/api-mocks'
import { VENUE_ALPHA } from '../../fixtures/mock-data'

test.setTimeout(60_000)
test.use({ viewport: { width: 1280, height: 900 } })

const BASE = '/api/v1/dashboard/venues/venue-alpha/orders'
const json = (route: Route, data: unknown, meta?: unknown) =>
  route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, data, ...(meta ? { meta } : {}) }) })

const orden = (id: string, orderNumber: string, status: string, total: number) => ({
  id,
  orderNumber,
  status,
  total,
  subtotal: total,
  tipAmount: 0,
  type: 'DINE_IN',
  paymentStatus: status === 'COMPLETED' ? 'PAID' : 'PENDING',
  createdAt: '2026-12-01T18:00:00.000Z',
  updatedAt: '2026-12-01T18:00:00.000Z',
  items: [],
  payments: [],
  actions: [],
})

// La tabla enseña los últimos 6 caracteres del número: «ORD-1001» sale como «#D-1001».
const COMPLETADAS = [
  orden('o1', 'ORD-1001', 'COMPLETED', 150),
  orden('o2', 'ORD-1002', 'COMPLETED', 200),
  orden('o3', 'ORD-1003', 'COMPLETED', 100),
]
const CANCELADAS = [orden('c1', 'ORD-2001', 'CANCELLED', 120), orden('c2', 'ORD-2002', 'CANCELLED', 180)]
// Con «Con productos cancelados» el SERVIDOR trae también las cuentas abiertas (PENDING) y deja fuera las canceladas.
const CON_ANULADOS = [orden('a1', 'ORD-3001', 'PENDING', 90), orden('a2', 'ORD-3002', 'COMPLETED', 60)]
const SIN_FILTRAR = orden('v1', 'ORD-4001', 'COMPLETED', 70)
const TODAS = [...COMPLETADAS, ...CANCELADAS, ...CON_ANULADOS]

const DESDE = '2026-11-02T06:00:00.000Z'
const HASTA = '2026-12-02T05:59:59.999Z'

interface Peticion {
  tipo: 'listado' | 'resumen'
  statuses: string | null
  withVoids: string | null
  startDate: string | null
  endDate: string | null
}

function grupos(filas: ReturnType<typeof orden>[]) {
  const porEstado = new Map<string, { status: string; count: number; total: number; tipAmount: number }>()
  for (const o of filas) {
    const g = porEstado.get(o.status) ?? { status: o.status, count: 0, total: 0, tipAmount: 0 }
    g.count += 1
    g.total += o.total
    porEstado.set(o.status, g)
  }
  return [...porEstado.values()]
}

async function setup(page: Page, opciones: { servidorViejo?: boolean; compuertaDelResumen?: Promise<void> } = {}) {
  await page.addInitScript(() => window.localStorage.setItem('lang', 'es'))
  await page.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style')
      style.textContent = '.tsqd-parent-container{display:none!important}'
      document.head.appendChild(style)
    })
  })
  await setupApiMocks(page, { venues: [VENUE_ALPHA] })
  const pedidas: string[] = []
  const peticiones: Peticion[] = []
  await page.route(`**${BASE}**`, async route => {
    const url = new URL(route.request().url())
    const statuses = url.searchParams.get('statuses')
    const soloCanceladas = statuses === 'CANCELLED'
    // Un SERVIDOR viejo ignora `withVoids`: contesta la lista de siempre y sin la marca.
    const conAnulados = !opciones.servidorViejo && url.searchParams.get('withVoids') === '1'
    const filas = conAnulados ? (soloCanceladas ? [] : CON_ANULADOS) : soloCanceladas ? CANCELADAS : statuses ? [] : COMPLETADAS
    const registro = (tipo: Peticion['tipo']) =>
      peticiones.push({
        tipo,
        statuses,
        withVoids: url.searchParams.get('withVoids'),
        startDate: url.searchParams.get('startDate'),
        endDate: url.searchParams.get('endDate'),
      })
    if (url.pathname.endsWith('/orders/filter-options')) {
      return json(route, { statuses: ['COMPLETED'], types: ['DINE_IN'], hasFastSales: false, tables: [], waiters: [] })
    }
    if (url.pathname.endsWith('/orders/summary')) {
      registro('resumen')
      // Un resumen pedido CON el filtro espera la compuerta (que la prueba suelta cuando quiere), no un reloj.
      if (opciones.compuertaDelResumen && url.searchParams.get('withVoids')) await opciones.compuertaDelResumen
      const g = grupos(filas)
      return json(route, {
        groups: g,
        filteredGroups: g,
        total: filas.length,
        filteredTotal: filas.length,
        ...(conAnulados ? { withVoids: true } : {}),
      })
    }
    if (url.pathname.endsWith('/orders')) {
      registro('listado')
      pedidas.push(statuses ?? '')
      // La lista que un SERVIDOR viejo manda sin filtrar trae una cuenta propia, para reconocerla si se llegara a pintar.
      const suyas = opciones.servidorViejo && url.searchParams.get('withVoids') === '1' ? [SIN_FILTRAR, ...filas] : filas
      return json(route, suyas, { total: suyas.length, totalPages: 1, page: 1 })
    }
    // El detalle de una cuenta (el cajón): el cuerpo es la cuenta tal cual, sin envoltura.
    const detalle = url.pathname.match(/\/orders\/([^/]+)$/)
    if (detalle) {
      const cuenta = TODAS.find(o => o.id === detalle[1])
      return cuenta
        ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(cuenta) })
        : route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ message: 'No encontrada' }) })
    }
    return route.fallback()
  })
  return { pedidas, peticiones }
}

/** Ruta y parámetros de la dirección, ya decodificados. */
function direccion(page: Page) {
  const url = new URL(page.url())
  return { ruta: url.pathname, params: Object.fromEntries(url.searchParams) as Record<string, string> }
}

/**
 * «Estado» está en la barra o, si no cabe, dentro de «Más filtros» (FilterPillBar): abre ese menú si lo hay. Se espera SU menú (el que
 * nombra su botón), no «el único diálogo»: justo después de elegir un atajo de fechas, el selector todavía se está cerrando (≈170 ms de
 * animación) y hay dos. Y ese menú tiene que seguir abierto cuando el selector termina de cerrarse (hz:117e7d39:D6: antes le robaba el foco).
 */
async function abrirMasFiltros(page: Page) {
  const mas = page.getByRole('button', { name: 'Más filtros' })
  if (await mas.isVisible()) {
    await mas.click()
    await expect(mas).toHaveAttribute('aria-expanded', 'true')
    const menu = page.locator(`[id="${await mas.getAttribute('aria-controls')}"]`)
    await expect(menu).toBeVisible()
    await expect(page.getByRole('dialog')).toHaveCount(1)
    await expect(menu).toBeVisible()
  }
}

test('«Cancelados» cuenta y enseña las cuentas canceladas; «Todos» no cambia', async ({ page }) => {
  const { pedidas } = await setup(page)
  await page.goto('/venues/venue-alpha/orders')

  // El número de la pestaña sale del resumen de canceladas, antes de tocarla.
  const pestana = page.getByRole('button', { name: /^Cancelados/ }).first()
  await expect(pestana).toHaveText(/^Cancelados\s*2$/)
  await expect(page.getByText('#D-1001')).toBeVisible()
  await expect(page.getByText('#D-2001')).toHaveCount(0)

  await pestana.click()
  // 🔴 la prueba: la lista cambia sin recargar y trae las canceladas que el SERVIDOR sólo manda si se le piden.
  await expect(page.getByText('#D-2001')).toBeVisible()
  await expect(page.getByText('#D-2002')).toBeVisible()
  await expect(page.getByText('#D-1001')).toHaveCount(0)
  expect(pedidas).toContain('CANCELLED')
  // En «Cancelados» manda la pestaña: el filtro de «Estado» no se ofrece (no haría nada), ni en la barra ni en «Más filtros».
  await abrirMasFiltros(page)
  await expect(page.getByRole('button', { name: /^Estado/ })).toHaveCount(0)
  await page.keyboard.press('Escape')

  // «Todos» sigue sin canceladas.
  await page
    .getByRole('button', { name: /^Todos/ })
    .first()
    .click()
  await expect(page.getByText('#D-1001')).toBeVisible()
  await expect(page.getByText('#D-2001')).toHaveCount(0)
  await abrirMasFiltros(page)
  await expect(page.getByRole('button', { name: /^Estado/ }).first()).toBeVisible()
})

// ─── hz:e9a77248:A · la dirección de Pedidos y «Con productos cancelados» ──────────────────────────────────────────────────────

const PILDORA = /^Con productos cancelados/

/** Una píldora inactiva está en la barra o, si no cabe, dentro de «Más filtros»: la abre de donde esté. */
async function abrirPildora(page: Page, nombre: RegExp) {
  const enLaBarra = page.getByRole('button', { name: nombre }).first()
  if (await enLaBarra.isVisible()) {
    await enLaBarra.click()
    return
  }
  await abrirMasFiltros(page)
  await page.getByRole('button', { name: nombre }).first().click()
}

async function prenderConAnulados(page: Page) {
  await abrirPildora(page, PILDORA)
  await page.getByRole('checkbox', { name: 'Con productos cancelados' }).click()
  await page.getByRole('button', { name: 'Aplicar' }).click()
}

/** Cuántas píldoras «Con productos cancelados» se ofrecen: en la barra (`:visible` deja fuera la copia con la que la barra mide su
 *  ancho) o dentro de «Más filtros». */
async function pildorasDeAnulados(page: Page) {
  const enLaBarra = await page.locator('[data-filter-pill]:visible').filter({ hasText: 'Con productos cancelados' }).count()
  await abrirMasFiltros(page)
  const enElMenu = await page.getByRole('dialog').getByRole('button', { name: PILDORA }).count()
  await page.keyboard.press('Escape')
  return enLaBarra + enElMenu
}

/** Una fila de la tabla, por su etiqueta `tr` y no por rol: el cajón de una cuenta es un diálogo modal que marca la lista como
 *  `aria-hidden` (getByRole no la vería) y su ruta de navegación también dice «#D-2001» (un `getByText` saldría doble). */
const fila = (page: Page, texto: string) => page.locator('tr').filter({ hasText: texto })

/** La píldora activa (las activas siempre están en la barra). */
const pildoraActiva = (page: Page) =>
  page.locator('[data-filter-pill-active="true"]:visible').filter({ hasText: 'Con productos cancelados' })

test('«Con productos cancelados» desde la dirección: listado y resumen lo piden con esas fechas, enseña la cuenta abierta y al quitarlo se apaga', async ({
  page,
}) => {
  // El resumen con el filtro queda detenido en una compuerta que la prueba suelta: mientras no confirme `withVoids: true`, las
  // filas (que se piden junto con él) no se enseñan y «Exportar» está apagado (sin depender de cuánto tarde la máquina).
  let soltarResumen!: () => void
  const compuertaDelResumen = new Promise<void>(resolver => {
    soltarResumen = resolver
  })
  const { peticiones } = await setup(page, { compuertaDelResumen })
  await page.goto(`/venues/venue-alpha/orders?withVoids=1&from=${DESDE}&to=${HASTA}`)

  // El resumen ya se pidió (y está detenido): lo que sigue se afirma con la confirmación pendiente de verdad.
  await expect.poll(() => peticiones.some(p => p.tipo === 'resumen' && p.statuses === null && p.withVoids === '1')).toBe(true)
  const exportar = page.locator('[data-tour="orders-export-btn"]')
  await expect(exportar).toBeDisabled()
  await expect.poll(() => peticiones.some(p => p.tipo === 'listado' && p.withVoids === '1')).toBe(true)
  await page.waitForTimeout(500) // las filas ya contestaron: si se fueran a adelantar, aquí se verían
  await expect(page.locator('tr').filter({ hasText: '#D-' })).toHaveCount(0)
  soltarResumen()

  // Ya confirmado: aparece la lista con el filtro, la cuenta ABIERTA se lee «Pendiente» y «Exportar» vuelve.
  await expect(page.getByText('#D-3001')).toBeVisible()
  await expect(page.getByRole('row').filter({ hasText: '#D-3001' })).toContainText('Pendiente')
  await expect(page.getByText('#D-3002')).toBeVisible()
  await expect(page.getByText('#D-1001')).toHaveCount(0)
  await expect(exportar).toBeEnabled()
  const conFiltro = peticiones.filter(p => p.statuses === null)
  expect(conFiltro.length).toBeGreaterThanOrEqual(2) // el listado y el resumen general
  for (const p of conFiltro) {
    expect(p.withVoids).toBe('1')
    expect(p.startDate).toBe(DESDE)
    expect(p.endDate).toBe(HASTA)
  }
  // «Todos» cuenta la cuenta abierta junto a la completada (2), sin romperse con el estado PENDING.
  await expect(page.getByRole('button', { name: /^Todos/ }).first()).toHaveText(/^Todos\s*2$/)

  // La píldora está activa (las activas siempre se ven en la barra).
  await expect(pildoraActiva(page)).toBeVisible()

  // Quitarla: se piden otra vez las listas SIN `withVoids` y con las mismas fechas, y la dirección ya no lo trae (conserva el rango).
  const antes = peticiones.length
  await page.getByRole('button', { name: 'Clear Con productos cancelados filter', exact: true }).click()
  await expect(page.getByText('#D-1001')).toBeVisible()
  await expect(page.getByText('#D-3001')).toHaveCount(0)
  const despues = peticiones.slice(antes)
  expect(despues.length).toBeGreaterThan(0)
  for (const p of despues) {
    expect(p.withVoids).toBeNull()
    expect(p.startDate).toBe(DESDE)
    expect(p.endDate).toBe(HASTA)
  }
  await expect.poll(() => direccion(page).params).toEqual({ from: DESDE, to: HASTA })
})

test('SERVIDOR viejo (su resumen no trae la marca): nunca enseña lo que mandó sin filtrar, avisa, sin píldora y la dirección ya no lo trae', async ({
  page,
}) => {
  const { peticiones } = await setup(page, { servidorViejo: true })
  // Anota si en algún momento se pintó la cuenta que sólo viene en la lista pedida con el filtro (y que él mandó sin filtrar).
  await page.addInitScript(() => {
    new MutationObserver(() => {
      if (document.body?.textContent?.includes('#D-4001')) (window as any).__sinFiltrar = true
    }).observe(document, { childList: true, subtree: true, characterData: true })
  })
  await page.goto(`/venues/venue-alpha/orders?withVoids=1&from=${DESDE}&to=${HASTA}`)

  await expect(page.getByText('Este filtro todavía no está disponible').first()).toBeVisible()
  // Sin el filtro, la lista de siempre (no una lista sin filtrar presentada como filtrada).
  await expect(page.getByText('#D-1001')).toBeVisible()
  expect(await page.evaluate(() => (window as any).__sinFiltrar)).toBeUndefined()
  expect(await pildorasDeAnulados(page)).toBe(0)
  // Se quitó de la dirección y se conservó el rango.
  await expect.poll(() => direccion(page).params).toEqual({ from: DESDE, to: HASTA })
  expect(peticiones.filter(p => p.tipo === 'listado').every(p => p.startDate === DESDE && p.endDate === HASTA)).toBe(true)
})

test('lo hecho a mano (fechas, filtro, pestaña) queda en la dirección, también al abrir una cuenta, al recargar y al cerrarla', async ({
  page,
}) => {
  await setup(page)
  await page.goto('/venues/venue-alpha/orders')
  await expect(page.getByText('#D-1001')).toBeVisible()
  // Sin tocar nada, la dirección queda limpia (sólo lo que difiere del default).
  expect(direccion(page).params).toEqual({})

  // Fechas a mano: un atajo del selector.
  await page.locator('button', { hasText: '–' }).first().click()
  await page.getByRole('button', { name: 'Últimos 7 días' }).click()
  await expect.poll(() => direccion(page).params.from).toBeTruthy()
  const { from, to } = direccion(page).params
  expect(to).toBeTruthy()

  // El filtro, y luego la pestaña «Cancelados» (ahí el filtro se oculta, pero la dirección lo guarda para cuando se regrese).
  await prenderConAnulados(page)
  await expect(page.getByText('#D-3001')).toBeVisible()
  await expect.poll(() => direccion(page).params.withVoids).toBe('1')
  await page
    .getByRole('button', { name: /^Cancelados/ })
    .first()
    .click()
  await expect(page.getByText('#D-2001')).toBeVisible()
  const vigente = { tab: 'cancelled', from, to, withVoids: '1' }
  await expect.poll(() => direccion(page).params).toEqual(vigente)

  // Abrir una cuenta: la dirección conserva todo.
  await page.getByText('#D-2001').click()
  await expect.poll(() => direccion(page).ruta).toBe('/venues/venue-alpha/orders/c1')
  expect(direccion(page).params).toEqual(vigente)

  // Recargar con la cuenta abierta: sigue en «Cancelados», con las fechas y con el filtro guardado.
  await page.reload()
  await expect(fila(page, '#D-2001')).toBeVisible()
  await expect(fila(page, '#D-2002')).toBeVisible()
  await expect(fila(page, '#D-1001')).toHaveCount(0)
  expect(direccion(page).params).toEqual(vigente)

  // Cerrarla con ✕: vuelve a la lista con los mismos parámetros.
  await page.locator('[data-print-hide] button').first().click()
  await expect.poll(() => direccion(page).ruta).toBe('/venues/venue-alpha/orders')
  expect(direccion(page).params).toEqual(vigente)
  await expect(fila(page, '#D-2001')).toBeVisible()
})

test('con el filtro prendido, el número de «Cancelados» y su lista no llevan `withVoids` (la pestaña lo suspende) y no hay píldora; al volver a «Todos» el filtro regresa', async ({
  page,
}) => {
  const { peticiones } = await setup(page)
  await page.goto('/venues/venue-alpha/orders?withVoids=1')
  await expect(page.getByText('#D-3001')).toBeVisible()
  expect(await pildorasDeAnulados(page)).toBe(1)

  // 🔴 El número sale de un resumen que NUNCA lleva el filtro: con el filtro prendido en «Todos» ya dice 2, las que enseña al tocarla.
  const pestana = page.getByRole('button', { name: /^Cancelados/ }).first()
  await expect(pestana).toHaveText(/^Cancelados\s*2$/)
  const resumenDeCanceladas = peticiones.filter(p => p.tipo === 'resumen' && p.statuses === 'CANCELLED')
  expect(resumenDeCanceladas.length).toBeGreaterThan(0)
  for (const p of resumenDeCanceladas) expect(p.withVoids).toBeNull()

  const antes = peticiones.length
  await pestana.click()
  // Las cuentas canceladas salen completas (el SERVIDOR deja las canceladas fuera si se le pide el filtro) y son tantas como decía la pestaña.
  await expect(page.getByText('#D-2001')).toBeVisible()
  await expect(page.getByText('#D-2002')).toBeVisible()
  await expect(page.getByRole('row').filter({ hasText: /#D-200\d/ })).toHaveCount(2)
  await expect(pestana).toHaveText(/^Cancelados\s*2$/)
  expect(
    peticiones
      .slice(antes)
      .filter(p => p.statuses === 'CANCELLED')
      .map(p => p.tipo),
  ).toContain('listado')
  // Ninguna petición de canceladas (número, tarjetas o lista) lleva el filtro, en ninguna pestaña.
  for (const p of peticiones.filter(p => p.statuses === 'CANCELLED')) expect(p.withVoids).toBeNull()
  // Y en «Cancelados» tampoco el resumen general: la pestaña suspende el filtro en TODO lo que pide (Codex A r1 #3).
  for (const p of peticiones.slice(antes)) expect(p.withVoids).toBeNull()
  expect(await pildorasDeAnulados(page)).toBe(0)
  expect(direccion(page).params).toEqual({ tab: 'cancelled', withVoids: '1' })

  // Al volver a «Todos», el filtro está como se dejó.
  await page
    .getByRole('button', { name: /^Todos/ })
    .first()
    .click()
  await expect(page.getByText('#D-3001')).toBeVisible()
  await expect(pildoraActiva(page)).toBeVisible()
  expect(direccion(page).params).toEqual({ withVoids: '1' })
})

test('`?tab=cancelled&from&to` abre en «Cancelados» con esas fechas; abrir una cuenta y cerrarla con ✕ deja la misma dirección', async ({
  page,
}) => {
  const { peticiones } = await setup(page)
  await page.goto(`/venues/venue-alpha/orders?tab=cancelled&from=${DESDE}&to=${HASTA}`)

  await expect(page.getByText('#D-2001')).toBeVisible()
  await expect(page.getByText('#D-2002')).toBeVisible()
  await expect(page.getByText('#D-1001')).toHaveCount(0)
  expect(peticiones.filter(p => p.statuses === 'CANCELLED' && p.tipo === 'listado').length).toBeGreaterThan(0)
  expect(peticiones.every(p => p.startDate === DESDE && p.endDate === HASTA)).toBe(true)

  const vigente = { tab: 'cancelled', from: DESDE, to: HASTA }
  await page.getByText('#D-2001').click()
  await expect.poll(() => direccion(page).ruta).toBe('/venues/venue-alpha/orders/c1')
  expect(direccion(page).params).toEqual(vigente)

  await page.locator('[data-print-hide] button').first().click()
  await expect.poll(() => direccion(page).ruta).toBe('/venues/venue-alpha/orders')
  expect(direccion(page).params).toEqual(vigente)
  await expect(fila(page, '#D-2001')).toBeVisible()
})
