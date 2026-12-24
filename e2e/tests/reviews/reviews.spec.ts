/**
 * «Reseñas» (hz:6297cec3:D3): la lista y los números llegan del SERVIDOR por páginas. El buscador no pierde el foco, lo borrado se va
 * sin recargar, y cargando, periodo vacío, sin coincidencias y error se ven distintos.
 * El idioma de las pruebas es inglés. Playwright empata rutas en orden inverso: la de reseñas va DESPUÉS de setupApiMocks.
 */
import { test, expect, type Page } from '@playwright/test'
import { setupApiMocks } from '../../fixtures/api-mocks'
import { StaffRole, createMockVenue } from '../../fixtures/mock-data'

test.setTimeout(45_000)
test.use({ viewport: { width: 1280, height: 900 } })

const VACIO_PERIODO = 'No reviews in this period'
const SIN_COINCIDENCIAS = 'No reviews match your filters'

const resena = (i: number) => ({
  id: `r${i}`,
  source: 'AVOQADO',
  overallRating: 5,
  customerName: `Clienta ${i}`,
  comment: `Comentario ${i}`,
  createdAt: '2026-12-20T18:00:00.000Z',
  responseText: null,
})

/** Sesión + un SERVIDOR con `estado.total` reseñas; al buscar, sólo casa «Clienta 7». Devuelve las URL que se pidieron. */
async function preparar(page: Page, estado: { total: number; falla?: boolean; espera?: Promise<void> }) {
  const venue = createMockVenue({ id: 'venue-alpha', slug: 'venue-alpha', timezone: 'America/Tijuana' })
  await setupApiMocks(page, { userRole: StaffRole.SUPERADMIN, venues: [venue] })
  const pedidas: URL[] = []
  await page.route('**/dashboard/venues/*/reviews?*', async route => {
    const url = new URL(route.request().url())
    pedidas.push(url)
    if (estado.falla) return route.fulfill({ status: 500, contentType: 'application/json', body: '{}' })
    await estado.espera
    const busca = url.searchParams.get('search')
    const numeros = Array.from({ length: estado.total }, (_, i) => i).filter(i => !busca || `clienta ${i}` === busca.toLowerCase())
    const pageNumber = Number(url.searchParams.get('page'))
    const cuantas = numeros.length
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        reviews: numeros.slice((pageNumber - 1) * 20, pageNumber * 20).map(resena),
        pagination: { page: pageNumber, pageSize: 20, total: cuantas, totalPages: Math.max(1, Math.ceil(cuantas / 20)) },
        stats: {
          totalInRange: estado.total,
          averageRating: cuantas ? 5 : 0,
          ratingCounts: { 1: 0, 2: 0, 3: 0, 4: 0, 5: cuantas },
          sentiment: { positive: cuantas, neutral: 0, negative: 0 },
          trend: 0,
        },
      }),
    })
  })
  await page.route('**/dashboard/venues/*/reviews/*', route => {
    estado.total -= 1
    return route.fulfill({ status: 204, body: '' })
  })
  return pedidas
}

async function abrir(page: Page) {
  await page.goto('/venues/venue-alpha/reviews')
  // En desarrollo, las herramientas de TanStack Query tapan una esquina.
  await page.addStyleTag({ content: '.tsqd-parent-container, .tsqd-open-btn-container { display: none !important }' })
}

const buscador = (page: Page) => page.getByPlaceholder('Search in review comments...')

test('1 — enseña las 115 del periodo, por páginas, y pide días completos del negocio', async ({ page }) => {
  const pedidas = await preparar(page, { total: 115 })
  await abrir(page)
  await expect(page.getByText('Based on 115 review(s)')).toBeVisible()
  await expect(page.getByText('In the selected period')).toBeVisible()
  await expect(page.getByText('Page 1 of 6')).toBeVisible()
  await page.getByRole('button', { name: 'Next' }).click()
  await expect(page.getByText('Clienta 20', { exact: true })).toBeVisible()

  const horaEnTijuana = (instante: string) =>
    new Date(instante).toLocaleTimeString('en-GB', { timeZone: 'America/Tijuana', hour: '2-digit', minute: '2-digit', second: '2-digit' })
  expect(horaEnTijuana(pedidas[0].searchParams.get('fromDate')!)).toBe('00:00:00')
  expect(horaEnTijuana(pedidas[0].searchParams.get('toDate')!)).toBe('23:59:59')
})

test('2 — el buscador conserva foco y texto, y pide una sola vez', async ({ page }) => {
  const pedidas = await preparar(page, { total: 115 })
  await abrir(page)
  await expect(page.getByText('Clienta 0', { exact: true })).toBeVisible()
  await buscador(page).pressSequentially('Clienta 7', { delay: 40 })
  await expect(page.getByText('1 / 115')).toBeVisible()
  await expect(page.getByText('Clienta 7', { exact: true })).toBeVisible()
  await expect(buscador(page)).toBeFocused()
  await expect(buscador(page)).toHaveValue('Clienta 7')
  expect(pedidas.map(u => u.searchParams.get('search')).filter(Boolean)).toEqual(['Clienta 7'])
})

test('3 — al borrar la única de la última página, la lista y el total cambian sin recargar', async ({ page }) => {
  await preparar(page, { total: 21 })
  await abrir(page)
  await page.getByRole('button', { name: 'Next' }).click()
  await expect(page.getByText('Clienta 20', { exact: true })).toBeVisible()
  await page.locator('main button:has(svg.lucide-trash-2, svg.lucide-trash2)').click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click()
  await expect(page.getByText('Based on 20 review(s)')).toBeVisible()
  await expect(page.getByText('Clienta 0', { exact: true })).toBeVisible()
  await expect(page.getByText('Clienta 20', { exact: true })).toHaveCount(0)
})

test('4 — cargando, periodo vacío, sin coincidencias y error se ven distintos', async ({ page }) => {
  let soltar!: () => void
  const estado: Parameters<typeof preparar>[1] = { total: 0, espera: new Promise<void>(r => (soltar = r)) }
  await preparar(page, estado)
  await abrir(page)
  await expect(page.getByText('Loading reviews...')).toBeVisible()
  await expect(page.getByText(VACIO_PERIODO)).toHaveCount(0)
  soltar()
  await expect(page.getByText(VACIO_PERIODO)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Retry' })).toHaveCount(0)

  estado.total = 5
  await page.reload()
  await expect(page.getByText('Clienta 0', { exact: true })).toBeVisible()
  await buscador(page).fill('zzz')
  await expect(page.getByText(SIN_COINCIDENCIAS)).toBeVisible()
  await expect(page.getByText(VACIO_PERIODO)).toHaveCount(0)

  estado.falla = true
  await page.reload()
  await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible()
  await expect(page.getByText(/No reviews/)).toHaveCount(0)
})
