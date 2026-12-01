import { expect, test, type Page } from '@playwright/test'
import { setupApiMocks } from '../../fixtures/api-mocks'
import { createMockVenue, StaffRole } from '../../fixtures/mock-data'

// Filtro «Aparato» de Pagos (30-nov-2026): el dueño elige una terminal y la lista Y las tarjetas de arriba piden sólo esa.

const sinDevtools = (page: Page) => page.addStyleTag({ content: '.tsqd-parent-container{display:none!important}' })

/** La tarjeta de resumen con esa etiqueta (el número y la etiqueta viven en la misma caja). */
const tarjeta = (page: Page, etiqueta: string) => page.locator('.bg-card').filter({ has: page.getByText(etiqueta, { exact: true }) })

const pago = (id: string, device: { id: string; name: string | null } | null) => ({
  id,
  venueId: 'venue-alpha',
  orderId: null,
  amount: 100,
  tipAmount: 0,
  method: 'CASH',
  status: 'COMPLETED',
  type: 'REGULAR',
  source: 'TPV',
  createdAt: '2026-11-30T18:00:00.000Z',
  processedBy: null,
  device,
})

test('elegir una terminal filtra la lista y el resumen, y la columna dice el aparato de cada cobro', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('lang', 'es'))
  await setupApiMocks(page, {
    userRole: StaffRole.OWNER,
    venues: [createMockVenue({ id: 'venue-alpha', slug: 'venue-alpha', permissions: ['payments:read'] })],
  })
  const listas: URL[] = []
  const resumenes: URL[] = []
  await page.route(/\/api\/v1\/dashboard\/venues\/venue-alpha\/payments\?/, r => {
    const url = new URL(r.request().url())
    listas.push(url)
    const filtrado = url.searchParams.get('deviceIds') === 't1'
    const data = filtrado ? [pago('p1', { id: 't1', name: 'Caja 1' })] : [pago('p1', { id: 't1', name: 'Caja 1' }), pago('p2', null)]
    return r.fulfill({ json: { data, meta: { total: data.length, totalPages: 1, page: 1 } } })
  })
  await page.route(/\/api\/v1\/dashboard\/venues\/venue-alpha\/payments\/summary/, r => {
    const url = new URL(r.request().url())
    resumenes.push(url)
    // Sin filtro: 7 cobros (5 completados + 2 reembolsos). Con «Caja 1»: 3 completados por $450 + $50 de propina.
    // Montos distintos en cada tarjeta para que una tarjeta equivocada no pase.
    const g =
      url.searchParams.get('deviceIds') === 't1'
        ? [{ status: 'COMPLETED', type: 'REGULAR', count: 3, amount: 450, tipAmount: 50 }]
        : [
            { status: 'COMPLETED', type: 'REGULAR', count: 5, amount: 1250, tipAmount: 125 },
            { status: 'COMPLETED', type: 'REFUND', count: 2, amount: -100, tipAmount: 0 },
          ]
    const n = g.reduce((a, x) => a + x.count, 0)
    return r.fulfill({ json: { success: true, data: { groups: g, filteredGroups: g, total: n, filteredTotal: n } } })
  })
  await page.route(/\/api\/v1\/dashboard\/venues\/venue-alpha\/payments\/filter-options/, r =>
    r.fulfill({
      json: {
        success: true,
        data: {
          merchantAccounts: [],
          methods: ['CASH'],
          sources: ['TPV'],
          waiters: [],
          cardBrands: [],
          devices: [
            { id: 't1', name: 'Caja 1' },
            { id: 't9', name: null },
          ],
        },
      },
    }),
  )

  await page.goto('/venues/venue-alpha/payments')
  await sinDevtools(page)
  // La columna: el cobro de la terminal dice su nombre; el que no tiene aparato, una raya.
  await expect(page.getByRole('columnheader', { name: 'Aparato' })).toBeVisible()
  await expect(page.getByRole('cell', { name: 'Caja 1' })).toBeVisible()
  await expect(page.getByRole('cell', { name: '—', exact: true })).toBeVisible()
  // Antes de filtrar: 7 cobros, $1,275.00 cobrado (1,250 + 125 − 100) y $1,150.00 de ventas netas.
  await expect(tarjeta(page, 'Transacciones')).toContainText('7')
  await expect(tarjeta(page, 'Total Cobrado')).toContainText('$1,275.00')
  await expect(tarjeta(page, 'Ventas Netas')).toContainText('$1,150.00')

  // El dueño abre «Más filtros» → «Aparato» (la píldora vive ahí hasta que se usa).
  await page.getByRole('button', { name: 'Más filtros' }).click()
  await page.getByText('Aparato', { exact: true }).last().click()
  await expect(page.getByText('Aparato trasladado')).toBeVisible()
  await expect(page.getByText('Sin aparato (en línea o panel)')).toBeVisible()
  await page.getByRole('checkbox', { name: 'Caja 1' }).click()
  await page.getByRole('button', { name: 'Aplicar' }).click()

  // Lista Y resumen piden sólo esa terminal; la tabla se queda con su cobro.
  await expect.poll(() => listas.some(u => u.searchParams.get('deviceIds') === 't1')).toBe(true)
  await expect.poll(() => resumenes.some(u => u.searchParams.get('deviceIds') === 't1')).toBe(true)
  await expect(page.getByRole('cell', { name: '—', exact: true })).toHaveCount(0)
  // Las tarjetas y las pestañas dicen lo de ese aparato, no lo de todos.
  await expect(tarjeta(page, 'Transacciones')).toContainText('3')
  await expect(tarjeta(page, 'Total Cobrado')).toContainText('$500.00')
  await expect(tarjeta(page, 'Ventas Netas')).toContainText('$450.00')
  await expect(page.getByRole('button', { name: /^Completadas\s*3$/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /^Reembolsadas\s*0$/ })).toBeVisible()
})
