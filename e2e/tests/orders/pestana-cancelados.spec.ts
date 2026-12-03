/**
 * hz:e9a77248:D4 (2-dic): la pestaña «Cancelados» de Ventas › Pedidos siempre decía 0 y salía vacía aunque el negocio tuviera
 * cuentas canceladas. El SERVIDOR deja fuera CANCELLED cuando no se le piden estados (buildOrdersWhereClause, 4-feb) y la
 * pestaña filtraba en el navegador lo que ya había llegado.
 *
 * Los simulacros contestan COMO el SERVIDOR: sin `statuses` no hay canceladas; con `statuses=CANCELLED`, sólo canceladas.
 * Así la prueba falla si la pestaña deja de pedirlas.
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
  paymentStatus: status === 'CANCELLED' ? 'PENDING' : 'PAID',
  createdAt: '2026-12-01T18:00:00.000Z',
  updatedAt: '2026-12-01T18:00:00.000Z',
  items: [],
  payments: [],
})

// La tabla enseña los últimos 6 caracteres del número: «ORD-1001» sale como «#D-1001».
const COMPLETADAS = [orden('o1', 'ORD-1001', 'COMPLETED', 150), orden('o2', 'ORD-1002', 'COMPLETED', 200), orden('o3', 'ORD-1003', 'COMPLETED', 100)]
const CANCELADAS = [orden('c1', 'ORD-2001', 'CANCELLED', 120), orden('c2', 'ORD-2002', 'CANCELLED', 180)]

async function setup(page: Page) {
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
  await page.route(`**${BASE}**`, async route => {
    const url = new URL(route.request().url())
    const statuses = url.searchParams.get('statuses')
    const soloCanceladas = statuses === 'CANCELLED'
    if (url.pathname.endsWith('/orders/filter-options')) {
      return json(route, { statuses: ['COMPLETED'], types: ['DINE_IN'], hasFastSales: false, tables: [], waiters: [] })
    }
    if (url.pathname.endsWith('/orders/summary')) {
      const filas = soloCanceladas ? CANCELADAS : statuses ? [] : COMPLETADAS
      const grupos = filas.length
        ? [{ status: filas[0].status, count: filas.length, total: filas.reduce((s, o) => s + o.total, 0), tipAmount: 0 }]
        : []
      return json(route, { groups: grupos, filteredGroups: grupos, total: filas.length, filteredTotal: filas.length })
    }
    if (url.pathname.endsWith('/orders')) {
      pedidas.push(statuses ?? '')
      const filas = soloCanceladas ? CANCELADAS : statuses ? [] : COMPLETADAS
      return json(route, filas, { total: filas.length, totalPages: 1, page: 1 })
    }
    return route.fallback()
  })
  return pedidas
}

/** «Estado» está en la barra o, si no cabe, dentro de «Más filtros» (FilterPillBar): abre ese menú si lo hay. */
async function abrirMasFiltros(page: Page) {
  const mas = page.getByRole('button', { name: 'Más filtros' })
  if (await mas.isVisible()) {
    await mas.click()
    await expect(page.getByRole('dialog')).toBeVisible()
  }
}

test('«Cancelados» cuenta y enseña las cuentas canceladas; «Todos» no cambia', async ({ page }) => {
  const pedidas = await setup(page)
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
  await page.getByRole('button', { name: /^Todos/ }).first().click()
  await expect(page.getByText('#D-1001')).toBeVisible()
  await expect(page.getByText('#D-2001')).toHaveCount(0)
  await abrirMasFiltros(page)
  await expect(page.getByRole('button', { name: /^Estado/ }).first()).toBeVisible()
})
