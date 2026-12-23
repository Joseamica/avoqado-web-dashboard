/**
 * E2E — hz:c222f6db:D1 · Clientes › «Importar» con un Excel de verdad. Las obligatorias del repo (testing-and-git.md):
 *   1. escribir y VER el resultado: lo importado sale en la lista de Clientes SIN recargar;
 *   3. lo que no entra se distingue: con error y por revisar se ven aparte, y nada dudoso entra sin su palomita.
 * Más: con cada respuesta a 3 s se ve que está trabajando y un doble clic manda una sola tanda. Respuestas fingidas; locale E2E: inglés.
 */
import { expect, test, type Page } from '@playwright/test'
import ExcelJS from 'exceljs'

import { setupApiMocks } from '../../fixtures/api-mocks'
import { StaffRole, createMockVenue } from '../../fixtures/mock-data'

test.setTimeout(60_000)
test.use({ viewport: { width: 1280, height: 900 } })

const VENUE = createMockVenue({
  id: 'venue-alpha',
  name: 'Estudio Centro',
  slug: 'venue-alpha',
  permissions: ['home:read', 'customers:read', 'customers:create', 'creditPacks:read', 'creditPacks:sell', 'creditPacks:update'],
})

const cliente = (id: string, firstName: string, lastName: string) => ({
  id,
  venueId: 'venue-alpha',
  firstName,
  lastName,
  email: null,
  phone: '+525500000000',
  customerGroup: null,
  totalSpent: 0,
  visitCount: 0,
  loyaltyPoints: 0,
  lastVisit: null,
  pendingOrderCount: 0,
  pendingBalance: 0,
  createdAt: '2026-12-22T18:00:00.000Z',
})

async function excel(): Promise<Buffer> {
  const libro = new ExcelJS.Workbook()
  const hoja = libro.addWorksheet('Clientes')
  hoja.addRow(['Nombre(s) *', 'Apellidos *', 'Teléfono *\n(10 dígitos)', 'Paquete\n(elige de la lista)', 'Fecha de compra\n(día/mes/año)', 'Clases que le quedan'])
  hoja.addRow(['Ana', 'López', '5511111111', '8 CLASES', '15/12/2026', 5])
  hoja.addRow(['Bea', 'Ruiz', '5522222222', '8 CLASES', '15/12/2026', 3])
  hoja.addRow(['Carla', 'Paz', '5533333333', '9 CLASES', '15/12/2026', 3])
  return Buffer.from(await libro.xlsx.writeBuffer())
}

async function abrir(page: Page, demora = 0) {
  const guardadas = [cliente('c0', 'Zoe', 'Previa')]
  const tandas: { fila: number; aceptados: string[] }[][] = []
  await setupApiMocks(page, { userRole: StaffRole.OWNER, venues: [VENUE] })
  const responder = async (route: Parameters<Parameters<Page['route']>[1]>[0], json: unknown) => {
    if (demora) await new Promise(r => setTimeout(r, demora))
    await route.fulfill({ json })
  }
  await page.route(/\/api\/v1\/.*\/venues\/venue-alpha\/customers(\?.*)?$/, route =>
    responder(route, { data: guardadas, meta: { totalCount: guardadas.length, pageSize: 20, currentPage: 1, totalPages: 1, hasNextPage: false, hasPrevPage: false } }),
  )
  await page.route(/\/venues\/venue-alpha\/customer-groups/, route => route.fulfill({ json: { data: [], meta: { totalCount: 0 } } }))
  await page.route('**/venues/venue-alpha/customers/import/preview', async route => {
    const { rows } = route.request().postDataJSON() as { rows: { fila: number; nombre: string; apellidos: string; telefono: string; quedan: string }[] }
    const base = (r: (typeof rows)[number]) => ({
      fila: r.fila,
      persona: `+52${r.telefono}`,
      nombre: `${r.nombre} ${r.apellidos}`,
      clienta: 'NUEVA',
      paquete: { nombre: '8 CLASES', compradoEl: '2026-12-15', venceEl: '2027-01-14', desdeLaPrimera: false, quedan: Number(r.quedan), de: 8, ilimitado: false },
      avisos: [] as unknown[],
      huella: `h${r.fila}`,
    })
    await responder(route, {
      rows: [
        { ...base(rows[0]), estado: 'LISTA' },
        { ...base(rows[1]), estado: 'POR_REVISAR', avisos: [{ codigo: 'YA_TIENE_PAQUETE', texto: 'Ya tiene 8 CLASES, vence el 02/01/2027' }] },
        { ...base(rows[2]), estado: 'ERROR', paquete: null, error: 'No existe el paquete «9 CLASES»' },
      ],
    })
  })
  await page.route('**/venues/venue-alpha/customers/import', async route => {
    const { rows } = route.request().postDataJSON() as { rows: { fila: number; nombre: string; apellidos: string; aceptados: string[] }[] }
    tandas.push(rows)
    rows.forEach(r => guardadas.push(cliente(`c${r.fila}`, r.nombre, r.apellidos)))
    await responder(route, { rows: rows.map(r => ({ fila: r.fila, resultado: 'IMPORTADA' })) })
  })
  await page.goto('/venues/venue-alpha/customers')
  await expect(page.getByText('Zoe Previa')).toBeVisible()
  await page.getByRole('button', { name: 'Import', exact: true }).click()
  await page.getByLabel('Upload your file').setInputFiles({
    name: 'clientes.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: await excel(),
  })
  return { tandas }
}

test('se importa lo listo y lo aceptado, y la lista de Clientes lo enseña sin recargar', async ({ page }) => {
  const { tandas } = await abrir(page)
  await expect(page.getByText('No existe el paquete «9 CLASES»')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Import 1' })).toBeVisible()

  await page.getByRole('button', { name: /To review/ }).click()
  await page.getByRole('checkbox', { name: 'Accept Bea Ruiz' }).click()
  await page.getByRole('button', { name: 'Import 2' }).click()

  await expect(page.getByText('2 imported')).toBeVisible()
  await expect(page.getByText('Carla Paz')).toBeVisible()
  expect(tandas).toHaveLength(1)
  expect(tandas[0].map(r => [r.fila, r.aceptados])).toEqual([
    [2, []],
    [3, ['YA_TIENE_PAQUETE']],
  ])

  await page.getByRole('button', { name: 'Close', exact: true }).click()
  // 🔴 Ésta es la prueba, no el aviso: la lista cambió sola.
  await expect(page.getByText('Ana López')).toBeVisible()
  await expect(page.getByText('Bea Ruiz')).toBeVisible()
})

test('con la red lenta se ve que está trabajando y el doble clic manda una sola tanda', async ({ page }) => {
  const { tandas } = await abrir(page, 3000)
  await expect(page.getByRole('button', { name: 'Reviewing…' })).toBeDisabled()
  await page.getByRole('button', { name: 'Import 1' }).dblclick()
  await expect(page.getByText('Saving… 0 of 1')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Close', exact: true })).toBeDisabled()
  await expect(page.getByText('1 imported')).toBeVisible()
  expect(tandas).toHaveLength(1)
})
