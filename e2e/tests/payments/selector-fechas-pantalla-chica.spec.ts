import { expect, test, type Page } from '@playwright/test'
import { setupApiMocks } from '../../fixtures/api-mocks'
import { createMockVenue, StaffRole } from '../../fixtures/mock-data'

// Un negocio, 14-dic-2026: en su laptop (Windows, ~1366×657 de página) el selector de fechas de Transacciones salía cortado por arriba,
// sin el mes ni los días, y la rueda no lo movía: no podía elegir fechas. El selector mide ~670 px y no tenía tope ni scroll.

test.use({ viewport: { width: 1366, height: 657 } })

const sinDevtools = (page: Page) => page.addStyleTag({ content: '.tsqd-parent-container{display:none!important}' })

test('en una laptop el selector de fechas cabe en la pantalla, se baja por dentro y «Aplicar» siempre se ve', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('lang', 'es'))
  await setupApiMocks(page, {
    userRole: StaffRole.OWNER,
    venues: [createMockVenue({ id: 'venue-alpha', slug: 'venue-alpha', permissions: ['payments:read'] })],
  })
  await page.route(/\/api\/v1\/dashboard\/venues\/venue-alpha\/payments\?/, r => r.fulfill({ json: { data: [], meta: { total: 0, totalPages: 1, page: 1 } } }))
  await page.route(/\/api\/v1\/dashboard\/venues\/venue-alpha\/payments\/summary/, r =>
    r.fulfill({ json: { success: true, data: { groups: [], filteredGroups: [], total: 0, filteredTotal: 0 } } }),
  )
  await page.route(/\/api\/v1\/dashboard\/venues\/venue-alpha\/payments\/filter-options/, r =>
    r.fulfill({ json: { success: true, data: { merchantAccounts: [], methods: [], sources: [], waiters: [], cardBrands: [], devices: [] } } }),
  )

  await page.goto('/venues/venue-alpha/payments')
  await sinDevtools(page)
  await page.locator('button', { hasText: '–' }).first().click()

  const caja = page.locator('[data-radix-popper-content-wrapper] > *').first()
  await expect(caja).toBeVisible()
  // La caja entera dentro de la pantalla (antes empezaba en y = −336).
  const r = (await caja.boundingBox())!
  expect(r.y).toBeGreaterThanOrEqual(0)
  expect(r.y + r.height).toBeLessThanOrEqual(657)
  // El mes y «Aplicar» se ven al abrir.
  await expect(caja.locator('[id^="react-day-picker"]').first()).toBeInViewport({ ratio: 1 })
  const aplicar = caja.getByRole('button', { name: 'Aplicar' })
  await expect(aplicar).toBeInViewport({ ratio: 1 })

  // La rueda baja por dentro hasta el último atajo, y «Aplicar» sigue a la vista.
  await page.mouse.move(r.x + r.width / 2, r.y + 80)
  await page.mouse.wheel(0, 800)
  await expect.poll(() => caja.evaluate(el => el.scrollTop)).toBeGreaterThan(0)
  const todo = caja.getByRole('button', { name: 'Todo el tiempo' })
  await expect(todo).toBeInViewport({ ratio: 1 })
  await expect(aplicar).toBeInViewport({ ratio: 1 })
  // Un atajo se aplica y cierra el selector solo (así es desde antes).
  await todo.click()
  await expect(caja).toBeHidden()
})
