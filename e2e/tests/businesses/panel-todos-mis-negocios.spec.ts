/**
 * E2E — «Todos mis negocios»: el dueño de varias sucursales entra a su panel, abre una, vuelve y recarga; en el teléfono, con la red
 * lenta y con el SERVIDOR caído. Y quien no lo tiene (una sola sucursal, marca blanca) sigue entrando igual que siempre.
 */
import { test, expect, type Page } from '@playwright/test'
import { setupApiMocks } from '../../fixtures/api-mocks'
import { StaffRole, createMockVenue, type MockSessionVenue } from '../../fixtures/mock-data'

test.setTimeout(45_000)
test.use({ viewport: { width: 1280, height: 900 } })

// Viernes 15 de enero de 2027, 4:02 p. m. en Ciudad de México.
const AHORA = '2027-01-15T22:02:00Z'
const CIFRAS = '**/api/v1/dashboard/my-businesses/overview*'

// ─── Los negocios ───────────────────────────────────────────────

const venue = (slug: string, name: string, org: string, orgName: string, extra: Partial<MockSessionVenue> = {}) =>
  createMockVenue({ id: `v-${slug}`, slug, name, organizationId: org, organization: { id: org, name: orgName }, ...extra })

const CUATRO_NEGOCIOS = [
  venue('centro', 'Centro', 'norte', 'Negocio Norte'),
  venue('jardin', 'Jardín', 'norte', 'Negocio Norte'),
  venue('puerto', 'Puerto', 'sur', 'Negocio Sur'),
  venue('estacion', 'Estación', 'oriente', 'Negocio Oriente'),
  // Un nombre largo: el que se saldría de la pantalla del teléfono.
  venue('mirador', 'Mirador de la Montaña Alta', 'poniente', 'Negocio Poniente de Servicios Integrales'),
]
const VENTAS = [20_000, 10_000, 18_250, 9_000, 1_000]

const negociosDe = (venues: MockSessionVenue[]) => [...new Map(venues.map(v => [v.organizationId, v.organization])).values()]

const cifras = (netSales: number) => ({
  netSales,
  grossSales: netSales,
  discounts: 0,
  refunds: 0,
  unpaid: 0,
  transactions: 10,
  averageSale: netSales / 10,
  collected: netSales,
})

/** Lo que contesta el SERVIDOR. Ayer se vendió el doble: así se nota de qué día son las cifras que se ven. */
function panel(venues: MockSessionVenue[], url: string) {
  const ayer = new URL(url).searchParams.get('period') === 'yesterday'
  const vendio = (i: number) => VENTAS[i] * (ayer ? 2 : 1)
  const total = venues.reduce((suma, _, i) => suma + vendio(i), 0)
  const dia = ayer ? '2027-01-14' : '2027-01-15'
  const comparado = ayer ? '2027-01-07' : '2027-01-08'
  return {
    asOf: AHORA,
    period: {
      kind: ayer ? 'yesterday' : 'today',
      from: dia,
      to: dia,
      untilSameTime: !ayer,
      compareFrom: comparado,
      compareTo: comparado,
      compareMode: 'same_weekday',
      timezone: 'America/Mexico_City',
    },
    totals: [{ currency: 'MXN', current: cifras(total), compare: cifras(40_000) }],
    series: [{ unit: 'hour', currency: 'MXN', points: [{ key: '13', current: total, compare: 40_000 }] }],
    organizations: negociosDe(venues),
    venues: venues.map((v, i) => ({
      venueId: v.id,
      slug: v.slug,
      name: v.name,
      organizationId: v.organizationId,
      currency: v.currency,
      timezone: v.timezone,
      state: 'open',
      current: cifras(vendio(i)),
      compare: cifras(8_000),
      lastSaleAt: '2027-01-15T21:58:00Z',
    })),
    venueOptions: venues.map(v => ({
      venueId: v.id,
      name: v.name,
      organizationName: negociosDe(venues).find(n => n.id === v.organizationId)!.name,
      closed: false,
    })),
    venuesTotal: venues.length,
    truncated: false,
    incomplete: [],
    ...(!ayer && {
      alerts: { items: [{ type: 'NO_SALES', venueId: venues[0].id, since: '2027-01-15T19:00:00Z', expected: 9 }], total: 1 },
    }),
    topProducts: [
      { organizationId: venues[0].organizationId, name: 'Paleta de limón', venues: 1, quantity: 61, revenue: 2_440, currency: 'MXN' },
    ],
  }
}

const HOY = '$58,250'
const AYER = '$116,500'

// ─── Quién entra ────────────────────────────────────────────────

/** `entry` es lo que decide el SERVIDOR: a qué panel entra, o `null` si a su sucursal. */
async function sesion(page: Page, venues: MockSessionVenue[], entry: object | null) {
  await page.clock.setFixedTime(AHORA)
  await page.addInitScript(() => localStorage.setItem('lang', 'es'))
  // Nada sale a la red de verdad: ni mapas, ni fuentes, ni los avisos en vivo.
  await page.route(
    url => url.hostname !== 'localhost',
    route => route.abort(),
  )
  await page.routeWebSocket(/socket\.io/, () => {})
  await setupApiMocks(page, {
    userRole: StaffRole.OWNER,
    venues,
    userOverrides: { businessPanel: { entry, organizations: negociosDe(venues) } },
  })
  // El recorrido de bienvenida de una sucursal taparía sus botones.
  await page.route('**/api/v1/dashboard/venues/*/onboarding-state', route =>
    route.fulfill({ json: { success: true, data: { 'platform-welcome-completed': true } } }),
  )
  const contesta = (alcance: MockSessionVenue[], url: string) => ({ json: { success: true, data: panel(alcance, url) } })
  await page.route(CIFRAS, route => route.fulfill(contesta(venues, route.request().url())))
  await page.route('**/api/v1/dashboard/organizations/*/panel*', route => {
    const url = route.request().url()
    const org = new URL(url).pathname.split('/').at(-2)
    return route.fulfill(
      contesta(
        venues.filter(v => v.organizationId === org),
        url,
      ),
    )
  })
}
const duenoDeCuatro = (page: Page) => sesion(page, CUATRO_NEGOCIOS, { kind: 'ALL' })

// ─── Lo que ve ──────────────────────────────────────────────────

const titulo = (page: Page, nombre = 'Todos mis negocios') => page.getByRole('heading', { level: 1, name: nombre })
const rendimiento = (page: Page) => page.getByRole('region', { name: 'Rendimiento' })
const negocios = (page: Page) => page.getByRole('region', { name: 'Tus negocios' })
const selector = (page: Page) => page.locator('[data-tour="business-switcher"]')
const buscador = (page: Page) => page.getByPlaceholder('Buscar negocio o sucursal…')
const fecha = (page: Page) => page.locator('[data-tour="panel-fecha"]')

/** Pone «Ayer» y despliega un negocio: lo que tiene que seguir así al volver. */
async function dejaElPanelASuGusto(page: Page) {
  await fecha(page).getByRole('button').click()
  await page.getByRole('button', { name: 'Ayer', exact: true }).click()
  await expect(rendimiento(page)).toContainText(AYER)
  await negocios(page).getByRole('button', { name: 'Negocio Norte' }).click()
  await expect(negocios(page).getByRole('link', { name: 'Jardín' })).toBeVisible()
}
async function sigueASuGusto(page: Page) {
  await expect(titulo(page)).toBeVisible()
  await expect(fecha(page)).toContainText('14 ene')
  await expect(rendimiento(page)).toContainText(AYER)
  await expect(negocios(page).getByRole('link', { name: 'Jardín' })).toBeVisible()
}

/** Lo que mide de más a lo ancho: la página y su contenido, que se desplaza por su cuenta. */
const desborde = (page: Page) =>
  page.evaluate(() =>
    [document.documentElement, document.body, document.querySelector('main')!].map(caja => caja.scrollWidth - caja.clientWidth),
  )

test.describe('Panel de todos mis negocios', () => {
  test('al iniciar sesión, el dueño de 4 negocios cae en su panel y no pasa por ninguna sucursal', async ({ page }) => {
    await duenoDeCuatro(page)
    // Todavía no entra: su sesión existe hasta que escribe su contraseña.
    let adentro = false
    await page.route('**/api/v1/dashboard/auth/status', route =>
      adentro ? route.fallback() : route.fulfill({ json: { authenticated: false, user: null } }),
    )
    await page.route('**/api/v1/dashboard/auth/login', route => {
      adentro = true
      return route.fulfill({ json: { message: 'Login successful', staff: { id: 'user-test-001', email: 'duena@example.com' } } })
    })
    const visitadas: string[] = []
    page.on('framenavigated', marco => marco === page.mainFrame() && visitadas.push(new URL(marco.url()).pathname))

    await page.goto('/login')
    await page.locator('#email').fill('duena@example.com')
    await page.locator('#password').fill('Secreta123')
    await page.locator('button[type="submit"]').click()

    await expect(titulo(page)).toBeVisible()
    await expect(page).toHaveURL('/my-businesses')
    await expect(selector(page)).toContainText('4 negocios · 5 sucursales')
    await expect(rendimiento(page)).toContainText(HOY)
    for (const { name } of negociosDe(CUATRO_NEGOCIOS)) await expect(negocios(page).getByRole('button', { name })).toBeVisible()
    expect(visitadas.filter(ruta => ruta.includes('/venues/'))).toEqual([])
  })

  test('con una sucursal guardada de la última vez, abrir la app la lleva a su panel y no a esa sucursal', async ({ page }) => {
    await duenoDeCuatro(page)
    await page.addInitScript(() => localStorage.setItem('avoqado_current_venue_slug', 'puerto'))
    await page.goto('/')
    await expect(rendimiento(page)).toContainText(HOY)
    await expect(page).toHaveURL('/my-businesses')
  })

  test('abre una sucursal, vuelve por el selector y al recargar sigue en su panel', async ({ page }) => {
    await duenoDeCuatro(page)
    const sesiones: unknown[] = []
    await page.route('**/api/v1/dashboard/auth/switch-venue', route => {
      sesiones.push(route.request().postDataJSON())
      return route.fulfill({ json: { success: true } })
    })
    await page.goto('/')
    await negocios(page).getByRole('button', { name: 'Negocio Sur' }).click()
    await negocios(page).getByRole('link', { name: 'Puerto' }).click()

    await expect(page).toHaveURL('/venues/puerto/home')
    await expect(selector(page)).toContainText('Puerto')
    // Los avisos en vivo también cambian de sucursal.
    await expect.poll(() => sesiones).toEqual([{ venueId: 'v-puerto' }])

    await selector(page).click()
    await page.getByRole('option', { name: 'Todos mis negocios' }).click()
    await expect(page).toHaveURL('/my-businesses')
    await expect(rendimiento(page)).toContainText(HOY)

    // Ya tiene una «última sucursal» guardada: recargar no la manda a ella.
    await page.reload()
    await expect(rendimiento(page)).toContainText(HOY)
    await expect(page).toHaveURL('/my-businesses')
  })

  test('«atrás» desde una sucursal regresa al panel como lo dejó, y recargar también', async ({ page }) => {
    await duenoDeCuatro(page)
    await page.goto('/my-businesses')
    await dejaElPanelASuGusto(page)
    await negocios(page).getByRole('link', { name: 'Jardín' }).click()
    await expect(page).toHaveURL('/venues/jardin/home')
    await expect(selector(page)).toContainText('Jardín')

    await page.goBack()
    await sigueASuGusto(page)
    await page.reload()
    await sigueASuGusto(page)
  })

  test('con la red lenta, el selector ya busca y abre una sucursal aunque las cifras no hayan llegado', async ({ page }) => {
    await duenoDeCuatro(page)
    let llega = () => {}
    const espera = new Promise<void>(suelta => (llega = suelta))
    // Cada respuesta tarda 3 s; las cifras y el cambio de sesión, hasta que la prueba lo dice: ninguno de los dos la detiene.
    await page.route('**/api/v1/**', async route => {
      await new Promise(sigue => setTimeout(sigue, 3_000))
      await route.fallback()
    })
    for (const lenta of [CIFRAS, '**/api/v1/dashboard/auth/switch-venue']) {
      await page.route(lenta, async route => {
        await espera
        await route.fallback()
      })
    }
    await page.goto('/my-businesses')

    await expect(titulo(page)).toBeVisible()
    await expect(page.getByLabel('Cargando resumen')).toBeVisible()
    await selector(page).click()
    await buscador(page).pressSequentially('estacion')
    await expect(buscador(page)).toHaveValue('estacion')
    await expect(buscador(page)).toBeFocused()
    await expect(page.getByRole('option')).toHaveCount(1)
    // Enter abre la marcada, y la lista la marca un instante después de filtrar.
    await expect(page.getByRole('option', { selected: true })).toHaveText('EstaciónNegocio Oriente')
    await buscador(page).press('Enter')
    await expect(page).toHaveURL('/venues/estacion/home')

    await page.goBack()
    await expect(page.getByLabel('Cargando resumen')).toBeVisible()
    llega()
    await expect(rendimiento(page)).toContainText(HOY)
  })

  test('si el SERVIDOR falla lo dice sin inventar ceros, y «Reintentar» trae las cifras', async ({ page }) => {
    await duenoDeCuatro(page)
    let caido = true
    await page.route(CIFRAS, route => (caido ? route.fulfill({ status: 500, json: { message: 'Error interno' } }) : route.fallback()))
    await page.goto('/my-businesses')

    const aviso = page.getByRole('alert').filter({ hasText: 'No se pudo cargar' })
    await expect(aviso).toBeVisible()
    await expect(rendimiento(page)).toHaveCount(0)
    await expect(page.getByRole('main')).not.toContainText('$0')

    caido = false
    await aviso.getByRole('button', { name: 'Reintentar' }).click()
    await expect(rendimiento(page)).toContainText(HOY)
    await expect(aviso).toHaveCount(0)
  })

  test('el dueño de un solo negocio con dos sucursales: su liga guardada del panel viejo abre «Todas mis sucursales»', async ({ page }) => {
    await sesion(page, CUATRO_NEGOCIOS.slice(0, 2), { kind: 'ORGANIZATION', organizationId: 'norte' })
    await page.goto('/organizations/norte/analytics')
    await expect(titulo(page, 'Todas mis sucursales')).toBeVisible()
    await expect(page).toHaveURL('/organizations/norte')
    await expect(rendimiento(page)).toContainText('$30,000')
  })

  test('con un segundo negocio que todavía no vende: entra al que sí, con su nombre, y el selector trae los dos', async ({ page }) => {
    await sesion(page, CUATRO_NEGOCIOS.slice(0, 3), { kind: 'ORGANIZATION', organizationId: 'norte' })
    await page.goto('/')
    await expect(page).toHaveURL('/organizations/norte')
    await expect(titulo(page, 'Negocio Norte')).toBeVisible()

    await selector(page).click()
    await expect(page.getByRole('option', { name: 'Todas mis sucursales' })).toHaveCount(0)
    await page.getByRole('option', { name: /Negocio Sur/ }).click()
    await expect(page).toHaveURL('/organizations/sur')
    await expect(titulo(page, 'Negocio Sur')).toBeVisible()
  })

  test('sin ninguna sucursal abierta, «Ver todas las notificaciones» de la campana abre las de la última que usó', async ({ page }) => {
    await duenoDeCuatro(page)
    await page.addInitScript(() => localStorage.setItem('avoqado_current_venue_slug', 'puerto'))
    await page.goto('/my-businesses')
    await expect(rendimiento(page)).toContainText(HOY)
    await page.getByRole('button', { name: /^Notificaciones/ }).click()
    await page.getByRole('button', { name: 'Ver todas las notificaciones' }).click()
    await expect(page).toHaveURL('/venues/puerto/notifications')
  })
})

test.describe('Con la computadora en otra zona horaria', () => {
  test.use({ timezoneId: 'Asia/Tokyo' })

  test('las fechas y las horas son las del negocio: allá ya es sábado 16 y en sus sucursales sigue siendo viernes 15', async ({ page }) => {
    await duenoDeCuatro(page)
    await page.goto('/my-businesses')
    await expect(rendimiento(page)).toContainText(HOY)
    expect(await page.evaluate(() => new Date().getDate())).toBe(16)

    await expect(fecha(page)).toContainText('15 ene')
    await expect(page.getByText(/Actualizado a las 4:02 p\.\sm\./)).toBeVisible()
    await expect(page.locator('[data-tour="panel-avisos"]')).toContainText(/después de la 1:00 p\.\sm\. El viernes pasado/)

    await fecha(page).getByRole('button').click()
    await page.getByRole('button', { name: 'Ayer', exact: true }).click()
    await expect(fecha(page)).toContainText('14 ene')

    // El día que toca en el calendario es el que se pide: uno solo, con la ventana abierta por si faltan más.
    const dia = (n: number) => page.locator('button[name="day"]:not(.day-outside)').filter({ hasText: new RegExp(`^${n}$`) })
    const pide = async (n: number) => {
      const pedido = page.waitForRequest(r => r.url().includes('period=custom'))
      await dia(n).click()
      const { from, to } = Object.fromEntries(new URL((await pedido).url()).searchParams)
      return { from, to }
    }
    await fecha(page).getByRole('button').click()
    expect(await pide(14)).toEqual({ from: '2027-01-14', to: '2027-01-14' })
    await expect(page).toHaveURL('/my-businesses?from=2027-01-14&to=2027-01-14')

    // El segundo toque, aunque sea hacia atrás, arma las fechas y cierra.
    expect(await pide(10)).toEqual({ from: '2027-01-10', to: '2027-01-14' })
    await expect(dia(10)).toHaveCount(0)
    await expect(fecha(page)).toContainText('10 ene – 14 ene')
    await expect(page).toHaveURL('/my-businesses?from=2027-01-10&to=2027-01-14')
  })
})

test.describe('El acomodo de los cuadros', () => {
  const sinVentas = (cuantas: number) => ({
    total: cuantas,
    items: Array.from({ length: cuantas }, (_, i) => ({
      type: 'NO_SALES',
      venueId: CUATRO_NEGOCIOS[i].id,
      since: '2027-01-15T19:00:00Z',
      expected: 9,
    })),
  })
  const TODOS = { kind: 'ALL' }
  const CASOS: [string, MockSessionVenue[], object, number | null][] = [
    ['con más avisos de los que mide «Rendimiento»', CUATRO_NEGOCIOS, TODOS, 5],
    ['«Todo en orden»', CUATRO_NEGOCIOS, TODOS, 0],
    ['«Todo en orden» en el panel de un negocio', CUATRO_NEGOCIOS.slice(0, 2), { kind: 'ORGANIZATION', organizationId: 'norte' }, 0],
    ['«Ayer», sin el cuadro de avisos', CUATRO_NEGOCIOS, TODOS, null],
  ]
  for (const [caso, venues, entry, avisos] of CASOS) {
    test(caso, async ({ page }) => {
      await sesion(page, venues, entry)
      if (avisos !== null) {
        await page.route(/\/(my-businesses\/overview|organizations\/[^/]+\/panel)(\?|$)/, route =>
          route.fulfill({ json: { success: true, data: { ...panel(venues, route.request().url()), alerts: sinVentas(avisos) } } }),
        )
      }
      await page.goto('/')
      await expect(rendimiento(page)).toBeVisible()
      if (avisos === null) {
        await fecha(page).getByRole('button').click()
        await page.getByRole('button', { name: 'Ayer', exact: true }).click()
        await expect(rendimiento(page)).toContainText(AYER)
      }

      const cuadros = [
        rendimiento(page),
        ...(avisos === null ? [] : [page.getByRole('region', { name: 'Necesita tu atención' })]),
        page.getByRole('region', { name: /^Tus (negocios|sucursales)$/ }),
        page.getByRole('region', { name: /^Productos y servicios más vendidos/ }),
      ]
      /** Dónde empieza y dónde acaba cada cuadro. */
      const medir = () =>
        Promise.all(
          cuadros.map(async c => {
            const { x, y, width, height } = (await c.boundingBox())!
            return { x: Math.round(x), arriba: Math.round(y), abajo: Math.round(y + height), ancho: Math.round(width) }
          }),
        )

      // En la computadora, dos columnas: cada cuadro va pegado al de arriba (16 px), mida lo que mida la otra columna.
      await page.setViewportSize({ width: 1440, height: 1000 })
      const grande = await medir()
      const [numero, tabla, productos] = [grande[0], grande.at(-2)!, grande.at(-1)!]
      expect(tabla).toMatchObject({ x: numero.x, arriba: numero.abajo + 16 })
      expect(productos.x).toBe(numero.x + numero.ancho + 16)
      const primero = avisos === null ? productos : grande[1]
      expect(primero).toMatchObject({ x: productos.x, arriba: numero.arriba })
      if (avisos !== null) {
        expect(productos.arriba).toBe(primero.abajo + 16)
        expect(primero.abajo > numero.abajo).toBe(avisos === 5)
        // Mide lo que su contenido más el margen: no se estira al alto de «Rendimiento».
        const sobra = await cuadros[1].evaluate(c => c.getBoundingClientRect().bottom - c.lastElementChild!.getBoundingClientRect().bottom)
        expect(sobra).toBeLessThan(24)
      }

      // En la tableta y el teléfono, uno abajo del otro: número, avisos, negocios y productos.
      for (const width of [900, 390]) {
        await page.setViewportSize({ width, height: 900 })
        const chico = await medir()
        chico.slice(1).forEach((c, i) => expect(c).toMatchObject({ x: chico[0].x, arriba: chico[i].abajo + 16 }))
      }
    })
  }
})

test.describe('En un teléfono de 390 px', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  test('nada se sale de la pantalla', async ({ page }) => {
    await duenoDeCuatro(page)
    await page.goto('/my-businesses')
    await expect(page.locator('[data-tour="panel-avisos"]')).toContainText('No nos ha llegado ninguna venta')
    expect(await desborde(page)).toEqual([0, 0, 0])

    await negocios(page)
      .getByRole('button', { name: /^Negocio Poniente/ })
      .click()
    await expect(negocios(page).getByRole('link', { name: 'Mirador de la Montaña Alta' })).toBeVisible()
    expect(await desborde(page)).toEqual([0, 0, 0])

    await page.getByRole('tab', { name: 'Todas en una lista' }).click()
    await expect(negocios(page).getByRole('searchbox', { name: 'Buscar sucursal' })).toBeVisible()
    expect(await desborde(page)).toEqual([0, 0, 0])
  })

  test('tocar mañana en el calendario dice por qué no, a la vista y sin marcar ese día', async ({ page }) => {
    // Lo que deja ver Safari con sus barras: la ventana de las fechas no cabe entera.
    await page.setViewportSize({ width: 390, height: 664 })
    await duenoDeCuatro(page)
    await page.goto('/my-businesses')
    await fecha(page).getByRole('button').tap()
    const dia = (n: number) => page.locator('button[name="day"]:not(.day-outside)').filter({ hasText: new RegExp(`^${n}$`) })
    await dia(16).tap()
    await expect(page.getByRole('dialog').getByRole('alert')).toBeInViewport({ ratio: 1 })
    await expect(page.getByRole('alert')).toHaveText('Ese día todavía no llega. Elige hoy o una fecha anterior.')
    await expect(dia(16)).not.toHaveAttribute('aria-selected', 'true')

    // El último día del mes también se alcanza, y al tocar uno que sí vale el aviso se quita.
    await dia(31).tap()
    await dia(8).tap()
    await expect(page.getByRole('alert')).toHaveCount(0)
    await expect(fecha(page)).toContainText('8 ene')
  })

  test('el menú del negocio se quita de encima al tocar un renglón, y marca en cuál está', async ({ page }) => {
    await duenoDeCuatro(page)
    await page.goto('/organizations/norte')
    await expect(titulo(page, 'Negocio Norte')).toBeVisible()
    const menu = page.locator('[data-sidebar="sidebar"][data-mobile="true"]')
    await expect(menu).not.toBeInViewport()
    await page.getByRole('main').getByRole('button', { name: 'Mostrar u ocultar el menú' }).click()
    await expect(menu.locator('[data-active="true"]')).toHaveText(['Inicio'])

    await menu.getByRole('link', { name: 'Ajustes' }).click()
    await expect(page).toHaveURL('/organizations/norte/settings')
    await expect(menu).not.toBeInViewport()
    await expect(menu.locator('[data-active="true"]')).toHaveText(['Ajustes'])
  })
})

test.describe('Quien no tiene panel no nota nada', () => {
  /** Nadie le pidió las cifras de varias sucursales. */
  const pedidos = (page: Page) => {
    const urls: string[] = []
    page.on('request', r => /my-businesses\/overview|organizations\/[^/]+\/panel/.test(r.url()) && urls.push(r.url()))
    return urls
  }

  test('el dueño de una sola sucursal entra a ella, con el selector de siempre', async ({ page }) => {
    const cifrasPedidas = pedidos(page)
    await sesion(page, [CUATRO_NEGOCIOS[0]], null)
    await page.goto('/')
    await expect(page).toHaveURL('/venues/centro/home')

    await page.getByRole('button', { name: 'Centro', exact: false }).first().click()
    await expect(page.getByPlaceholder('Buscar sucursales...')).toBeVisible()
    await expect(page.getByRole('option')).toHaveCount(1)
    await page.keyboard.press('Escape')

    await expect(selector(page)).toHaveCount(0)
    await expect(page.getByText('Todos mis negocios')).toHaveCount(0)
    // Ni escribiendo la dirección.
    await page.goto('/my-businesses')
    await expect(page).toHaveURL('/venues/centro/home')
    expect(cifrasPedidas).toEqual([])
  })

  test('marca blanca: entra a su sucursal y a su organización en /wl/, sin el panel ni su selector', async ({ page }) => {
    const cifrasPedidas = pedidos(page)
    const modules = [{ module: { id: 'mod-wl', code: 'WHITE_LABEL_DASHBOARD', name: 'White Label Dashboard' }, enabled: true }]
    const sucursales = CUATRO_NEGOCIOS.slice(0, 2).map(v => ({ ...v, modules }))
    await sesion(page, sucursales, null)
    await page.route('**/api/v1/organizations/*/venues', route => route.fulfill({ json: sucursales }))
    await page.goto('/')
    await expect(page).toHaveURL('/wl/venues/centro/home')
    await expect(selector(page)).toHaveCount(0)

    await page.goto('/wl/organizations/norte')
    await expect(page.getByRole('heading', { name: 'Visión Global' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Ubicación de TPVs' })).toBeVisible()
    await expect(page).toHaveURL('/wl/organizations/norte')
    await expect(selector(page)).toHaveCount(0)
    await expect(page.getByText('Todos mis negocios')).toHaveCount(0)
    expect(cifrasPedidas).toEqual([])
  })
})
