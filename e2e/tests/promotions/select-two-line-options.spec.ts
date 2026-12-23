/**
 * Opciones de dos renglones (nombre + detalle): el campo cerrado enseña sólo el nombre, y la lista
 * abierta cabe en un celular.
 *
 * Vive aquí y no en vitest porque jsdom no aplica CSS: los defectos («…» pegado al nombre aunque sobre
 * espacio; un nombre largo cortado por la orilla de la pantalla) y sus arreglos en `ui/select.tsx`
 * sólo se ven en un navegador.
 */
import { expect, test } from '@playwright/test'

import { setupApiMocks } from '../../fixtures/api-mocks'
import { VENUE_ALPHA } from '../../fixtures/mock-data'
import { setupPromotionMocks } from '../../fixtures/promotions-mocks'

test.setTimeout(45_000)

const LONG_NAME = 'Descuento de temporada para clientes que vuelven antes de fin de mes'

test('el campo cerrado enseña sólo el nombre; la lista, nombre y detalle', async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem('lang', 'es'))
  await setupApiMocks(page, {
    venues: [{ ...VENUE_ALPHA, permissions: [...VENUE_ALPHA.permissions, 'discounts:read', 'coupons:read', 'coupons:create'] }],
    planState: { hasPlan: true, state: 'active', planTier: 'PRO', grandfathered: false },
  })
  await setupPromotionMocks(page)
  await page.route(
    url => url.pathname.includes('/api/') && url.pathname.endsWith('/discounts'),
    route =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: [
            { id: 'd1', name: 'Bienvenida', type: 'PERCENTAGE', value: 10, active: true },
            { id: 'd2', name: LONG_NAME, type: 'FIXED_AMOUNT', value: 50, active: true },
          ],
        }),
      }),
  )
  await page.setViewportSize({ width: 375, height: 800 })
  await page.goto('/venues/venue-alpha/promotions/coupons/create')
  const field = page.getByRole('combobox', { name: 'Descuento Padre' })

  await field.click()
  const option = page.getByRole('option', { name: /Bienvenida/ })
  await expect(option).toHaveText('Bienvenida10%', { useInnerText: false })
  await expect(option.getByText('10%')).toBeVisible()
  // Un nombre que no cabe baja de renglón: se lee completo, sin salirse por la orilla.
  const longOption = (await page.getByRole('option').getByText(LONG_NAME).boundingBox())!
  expect(longOption.x).toBeGreaterThanOrEqual(0)
  expect(longOption.x + longOption.width).toBeLessThanOrEqual(375)
  await option.click()
  await expect(field).toHaveText('Bienvenida', { useInnerText: true })

  // Un nombre que no cabe sigue terminando en «…», no cortado en seco.
  await field.click()
  await page.getByRole('option', { name: new RegExp(LONG_NAME) }).click()
  await expect(field).toHaveText(LONG_NAME, { useInnerText: true })
  const name = field.getByText(LONG_NAME)
  await expect(name).toHaveCSS('text-overflow', 'ellipsis')
  expect(await name.evaluate(el => el.scrollWidth > el.clientWidth && el.clientWidth > 0)).toBe(true)
})
