/**
 * Reportes › «Historial de cocina» (hz:nube0000:na45839e): se llega por el menú, el buscador no pierde el foco, los filtros no se mueven
 * al cargar, cada estado se ve distinto, la comanda no se parte en renglones, las «i» abren al tocarlas y sin `reports:read` no hay
 * renglón, página ni petición.
 * El idioma de las pruebas es inglés (`en/reports.json`). Playwright empata rutas en orden inverso: la del reporte va DESPUÉS de setupApiMocks.
 */
import { test, expect, type Page, type Route } from '@playwright/test'
import { setupApiMocks } from '../../fixtures/api-mocks'
import { StaffRole, createMockVenue } from '../../fixtures/mock-data'

test.setTimeout(45_000)
test.use({ viewport: { width: 1280, height: 900 } })

const PAGINA = '/venues/venue-alpha/reports/kitchen-history'
const VACIO_PERIODO = 'No tickets reached the kitchen display in this period.'
const VACIO_BUSQUEDA = 'No tickets match that search in this period.'
const CUALQUIER_VACIO = /No tickets (reached|match)|not using the kitchen display/

const comanda = {
  id: 'k1',
  orderId: 'o1',
  folio: 'A-1',
  cuenta: 'Mesa 12',
  sePidioEn: null,
  tipo: 'DINE_IN',
  estacion: 'Cocina',
  entro: '2026-12-20T20:00:00.000Z',
  estado: 'LISTA',
  lista: '2026-12-20T20:12:00.000Z',
  segundos: 720,
  deGolpe: false,
  productos: ['Hamburguesa con queso y tocino', 'Ensalada de la casa con aderezo aparte', 'Agua fresca grande'].map((nombre, i) => ({
    id: `p${i}`,
    nombre,
    cantidad: 2,
    cancelados: 0,
    modificadores: [],
    notas: null,
    tiempo: null,
    empezo: null,
    lista: '2026-12-20T20:12:00.000Z',
    segundos: 720,
  })),
}

const enPapel = { ...comanda, id: 'k4', cuenta: 'Mesa 5', estado: 'EN_PAPEL', lista: null, segundos: null }

function reporte(rows: unknown[], estaciones: unknown[]) {
  return {
    from: '2026-12-14T10:00:00.000Z',
    to: '2026-12-21T09:59:59.999Z',
    conPantalla: true,
    estaciones,
    resumen: {
      comandas: rows.length,
      listas: rows.length,
      canceladas: 0,
      enCocina: 0,
      enPapel: rows.filter(r => (r as typeof comanda).estado === 'EN_PAPEL').length,
      sinMarcar: 0,
      deGolpe: 0,
      tiempoTipico: rows.length ? { segundos: 720, de: rows.length } : null,
    },
    rows,
    pagination: { page: 1, pageSize: 50, total: rows.length, totalPages: 1 },
  }
}

const DOS_ESTACIONES = [
  { id: 's1', name: 'Cocina' },
  { id: 's2', name: 'Barra' },
]
const responder = (route: Route, rows: unknown[], estaciones: unknown[] = [{ id: 's1', name: 'Cocina' }]) =>
  route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ success: true, data: reporte(rows, estaciones) }),
  })

/** Sesión + la ruta del reporte. Devuelve las URL que se pidieron. */
async function preparar(
  page: Page,
  contestar: (route: Route, q: string | null) => unknown,
  permisos?: string[],
  planState?: { planTier: 'GRATIS'; grandfathered: false },
) {
  const venue = createMockVenue({ id: 'venue-alpha', slug: 'venue-alpha', ...(permisos ? { permissions: permisos } : {}) })
  await setupApiMocks(page, { userRole: permisos ? StaffRole.MANAGER : StaffRole.OWNER, venues: [venue], planState })
  // El recorrido de bienvenida del Inicio tapa el menú: se da por visto.
  await page.route('**/api/v1/dashboard/venues/*/onboarding-state', route =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ success: true, data: { 'platform-welcome-completed': true } }),
    }),
  )
  const pedidas: URL[] = []
  await page.route('**/reports/venues/*/kitchen-history**', route => {
    const url = new URL(route.request().url())
    pedidas.push(url)
    return contestar(route, url.searchParams.get('q'))
  })
  return pedidas
}

// Acotado al menú lateral: la miga de pan lleva el mismo texto.
const menu = (page: Page) => page.locator('[data-sidebar="sidebar"]')
const renglonDelMenu = (page: Page) => menu(page).getByRole('link', { name: 'Kitchen history' })

/** En desarrollo, las herramientas de TanStack Query tapan la esquina del menú. */
async function abrir(page: Page, url: string) {
  await page.goto(url)
  await page.addStyleTag({ content: '.tsqd-parent-container, .tsqd-open-btn-container { display: none !important }' })
}

async function irPorElMenu(page: Page) {
  await abrir(page, '/venues/venue-alpha/home')
  await page.getByRole('button', { name: 'Reports', exact: true }).click()
  await renglonDelMenu(page).click()
  await expect(page).toHaveURL(new RegExp(`${PAGINA}$`))
}

async function entrarPorElMenu(page: Page) {
  await irPorElMenu(page)
  await expect(page.getByRole('heading', { name: 'Kitchen history' })).toBeVisible()
}

const buscador = (page: Page) => page.getByRole('searchbox', { name: 'Search by table, name or order number' })
/** Si la tipografía llega a media prueba, cambia lo que mide el texto y parecería que los filtros se movieron. */
const tipografiaLista = (page: Page) => page.evaluate(() => document.fonts.ready.then(() => {}))
/** Ni la página ni la caja de la tabla (que esconde el desborde tras su propio desplazamiento) quedan más anchas que su espacio. */
async function sinDesborde(page: Page) {
  const sobra = (el: Element) => el.scrollWidth - el.clientWidth
  // La página se desplaza dentro de <main>: `html` nunca crece porque `body` y `#root` recortan lo que sobra.
  await expect.poll(() => page.locator('main').evaluate(sobra)).toBeLessThanOrEqual(0)
  await expect.poll(() => page.getByRole('table').locator('..').evaluate(sobra)).toBeLessThanOrEqual(0)
}

test('1 — el buscador conserva foco y texto, pide una sola vez y no dice «no hay» antes de saberlo', async ({ page }) => {
  let soltar!: () => void
  const retenida = new Promise<void>(r => (soltar = r))
  const pedidas = await preparar(page, async (route, q) => {
    if (q) await retenida
    return responder(route, q ? [comanda] : [])
  })
  await entrarPorElMenu(page)
  await expect(page.getByText(VACIO_PERIODO)).toBeVisible()

  await buscador(page).pressSequentially('Mesa 12', { delay: 40 })
  await expect.poll(() => pedidas.some(u => u.searchParams.has('q'))).toBe(true)
  await expect(page.getByText(CUALQUIER_VACIO)).toHaveCount(0)
  await expect(page.locator('.animate-pulse').first()).toBeVisible()
  soltar()
  await expect(page.getByRole('button', { name: 'See the items of Mesa 12' })).toBeVisible()

  await expect(buscador(page)).toBeFocused()
  await expect(buscador(page)).toHaveValue('Mesa 12')
  expect(pedidas.map(u => u.searchParams.get('q')).filter(q => q !== null)).toEqual(['Mesa 12'])
})

test('2 — cargando, periodo vacío, búsqueda sin resultados y error se ven distintos', async ({ page }) => {
  let soltar!: () => void
  const retenida = new Promise<void>(r => (soltar = r))
  let falla = false
  const pedidas = await preparar(page, async route => {
    if (falla) return route.fulfill({ status: 500, contentType: 'application/json', body: '{}' })
    await retenida
    return responder(route, [])
  })
  await entrarPorElMenu(page)

  // Cargando: la petición ya salió y no se ha contestado.
  await expect.poll(() => pedidas.length).toBeGreaterThan(0)
  await expect(page.locator('.animate-pulse').first()).toBeVisible()
  await expect(page.getByText(CUALQUIER_VACIO)).toHaveCount(0)
  await expect(page.getByRole('table')).toHaveCount(0)

  soltar()
  await expect(page.getByText(VACIO_PERIODO)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Retry' })).toHaveCount(0)

  await buscador(page).fill('zzz')
  await expect(page.getByText(VACIO_BUSQUEDA)).toBeVisible()
  await expect(page.getByText(VACIO_PERIODO)).toHaveCount(0)

  falla = true
  await page.reload()
  await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible()
  await expect(page.getByText(CUALQUIER_VACIO)).toHaveCount(0)
  await expect(page.getByRole('table')).toHaveCount(0)
})

test('3 — «Mesa 12» no se parte en dos renglones y la página no se desborda', async ({ page }) => {
  // Con las cuatro, «Lista» y «Tardó» llevan su insignia con su «i» y «Cuenta», su segundo renglón: es cuando menos lugar queda.
  const sinMarcar = { ...comanda, id: 'k2', cuenta: 'Mesa 4', sePidioEn: 'Mesa 9', estado: 'SIN_MARCAR', lista: null, segundos: null }
  const deGolpe = { ...comanda, id: 'k3', cuenta: 'Mesa 7', deGolpe: true, segundos: 6120 }
  await preparar(page, route => responder(route, [comanda, sinMarcar, deGolpe, enPapel]))
  await entrarPorElMenu(page)

  const boton = page.getByRole('button', { name: 'See the items of Mesa 12' })
  for (const width of [1440, 1280, 1024, 768, 375]) {
    await page.setViewportSize({ width, height: 900 })
    await expect(boton).toBeVisible()
    await expect(page.getByText('Ordered at Mesa 9', { exact: true })).toBeVisible()
    await expect(page.getByText('1 on paper', { exact: true })).toBeVisible()
    await expect.poll(async () => (await boton.boundingBox())!.height).toBeLessThan(30)
    await sinDesborde(page)
  }
})

test('4 — sin reports:read no hay renglón en el menú, ni página, ni petición', async ({ page }) => {
  // Conserva otro reporte para que el grupo «Reports» exista y la ausencia del renglón diga algo.
  const pedidas = await preparar(page, route => responder(route, [comanda]), ['orders:read', 'tpv-reports:pay-later-aging'])

  await abrir(page, PAGINA)
  await expect(page.getByText('Access Denied')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Kitchen history' })).toHaveCount(0)

  await page.getByRole('button', { name: 'Reports', exact: true }).click()
  await expect(menu(page).getByRole('link', { name: 'Accounts Receivable' })).toBeVisible()
  await expect(renglonDelMenu(page)).toHaveCount(0)
  expect(pedidas).toEqual([])
})

test('5 — en el plan Gratis el renglón lleva la insignia Pro, la página enseña el cartel y no pide nada', async ({ page }) => {
  const gratis = { planTier: 'GRATIS', grandfathered: false } as const
  const pedidas = await preparar(page, route => responder(route, [comanda]), undefined, gratis)
  // Sin el encabezado: con el cartel, la página queda borrosa detrás y oculta a los lectores de pantalla.
  await irPorElMenu(page)

  await expect(page.getByText('This feature is part of the Pro plan. Upgrade to start using it.')).toBeVisible()
  // Sin `premiumLocked` no hay insignia; sin `gatedFeature` sale la corona de Premium. El hermano sin candado no lleva ninguna.
  const insignia = (renglon: ReturnType<Page['locator']>) => renglon.locator('[title^="Included in"]')
  await expect(insignia(renglonDelMenu(page))).toHaveAttribute('title', 'Included in the Pro Plan')
  const hermano = menu(page).getByRole('link', { name: 'Sales Summary' })
  await expect(hermano).toBeVisible()
  await expect(insignia(hermano)).toHaveCount(0)
  await page.waitForLoadState('networkidle')
  expect(pedidas).toEqual([])
})

test('7 — al elegir una estación no queda nada de las demás, y ni el buscador ni el selector se mueven', async ({ page }) => {
  let soltar!: () => void
  const retenida = new Promise<void>(r => (soltar = r))
  const deBarra = { ...comanda, id: 'k2', cuenta: 'Mesa 4', estacion: 'Barra' }
  const pedidas = await preparar(page, async route => {
    const barra = new URL(route.request().url()).searchParams.get('stationId') === 's2'
    if (barra) await retenida
    return responder(route, barra ? [deBarra] : [comanda, deBarra], DOS_ESTACIONES)
  })
  await entrarPorElMenu(page)
  const mesa12 = page.getByRole('button', { name: 'See the items of Mesa 12' })
  await expect(mesa12).toBeVisible()

  const selector = page.getByRole('combobox', { name: 'Station' })
  const lugares = async () => [await selector.boundingBox(), await buscador(page).boundingBox()]
  const antes = await lugares()
  await selector.click()
  await page.getByRole('option', { name: 'Barra' }).click()
  await expect.poll(() => pedidas.some(u => u.searchParams.get('stationId') === 's2')).toBe(true)
  await expect(page.locator('.animate-pulse').first()).toBeVisible()
  await expect(page.getByRole('table')).toHaveCount(0)
  await expect(page.getByText('across all stations')).toHaveCount(0)
  await expect(selector).toHaveText('Barra')
  expect(await lugares()).toEqual(antes)

  soltar()
  await expect(page.getByRole('button', { name: 'See the items of Mesa 4' })).toBeVisible()
  await expect(mesa12).toHaveCount(0)
  await expect(page.locator('.animate-pulse')).toHaveCount(0)
  expect(await lugares()).toEqual(antes)
})

test('8 — con la tabla llena, el selector y el buscador no se mueven mientras carga, ni con la página bajada', async ({ playwright }) => {
  // El navegador de las pruebas esconde las barras de desplazamiento. Aquí hace falta una que ocupe lugar: al irse, movía los filtros.
  const navegador = await playwright.chromium.launch({ ignoreDefaultArgs: ['--hide-scrollbars'] })
  const page = await navegador.newPage({ viewport: { width: 1920, height: 945 } })
  const llena = Array.from({ length: 50 }, (_, i) => ({ ...comanda, id: `k${i}`, cuenta: `Mesa ${i}` }))
  // Las búsquedas nunca se contestan.
  await preparar(page, (route, q) => (q ? undefined : responder(route, llena, DOS_ESTACIONES)))
  await abrir(page, PAGINA)
  await page.addStyleTag({ content: '::-webkit-scrollbar { width: 15px; height: 15px }' })

  const main = page.locator('main')
  const lugares = async () => [await page.getByRole('combobox', { name: 'Station' }).boundingBox(), await buscador(page).boundingBox()]
  for (const bajada of [0, 60]) {
    await buscador(page).fill('')
    await expect(page.getByRole('button', { name: 'See the items of Mesa 49' })).toBeVisible()
    await tipografiaLista(page)
    expect(await main.evaluate(el => (el as HTMLElement).offsetWidth - el.clientWidth)).toBe(15)
    expect(await main.evaluate((el, y) => ((el.scrollTop = y), el.scrollTop), bajada)).toBe(bajada)

    const antes = await lugares()
    await buscador(page).fill('x')
    await expect(page.locator('.animate-pulse').first()).toBeVisible()
    expect.soft(await lugares(), `con la página bajada ${bajada} px`).toEqual(antes)
  }
  await navegador.close()
})

for (const width of [1280, 390])
  test(`9 — en la primera carga, el selector aparece sin mover el buscador (${width} px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    let soltar!: () => void
    const retenida = new Promise<void>(r => (soltar = r))
    const pedidas = await preparar(page, async route => {
      await retenida
      return responder(route, [comanda], DOS_ESTACIONES)
    })
    await abrir(page, PAGINA)
    await expect.poll(() => pedidas.length).toBeGreaterThan(0)
    await expect(page.locator('.animate-pulse').first()).toBeVisible()
    await tipografiaLista(page)
    const antes = await buscador(page).boundingBox()

    soltar()
    await expect(page.getByRole('combobox', { name: 'Station' })).toBeVisible()
    expect(await buscador(page).boundingBox()).toEqual(antes)
  })

test.describe('en una pantalla táctil', () => {
  test.use({ viewport: { width: 375, height: 800 }, hasTouch: true })

  test('6 — tocar una «i» abre su explicación, y tocar fuera la cierra', async ({ page }) => {
    await preparar(page, route => responder(route, [enPapel]))
    await abrir(page, PAGINA)

    // La de una tarjeta y la de un renglón.
    for (const texto of [/^Half of the tickets/, /Nobody finished marking it/]) {
      const i = page.getByRole('button', { name: texto })
      await i.tap()
      // La descripción es la del tooltip abierto; mirar sólo el tooltip lo alcanzaría a ver mientras se cierra.
      await expect(i).toHaveAccessibleDescription(texto)
      await expect(page.getByRole('tooltip')).toBeVisible()
      await page.getByRole('heading', { name: 'Kitchen history' }).tap()
      await expect(page.getByRole('tooltip')).toHaveCount(0)
    }
  })
})
