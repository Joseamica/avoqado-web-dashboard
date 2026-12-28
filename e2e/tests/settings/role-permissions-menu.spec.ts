import { test, expect } from '@playwright/test'
import { setupApiMocks } from '../../fixtures/api-mocks'

// hz:28afb55e:D1: el nombre más largo estiraba el menú de categorías y las etiquetas ON / OFF / Parcial quedaban fuera del recuadro.
// jsdom no mide anchos, por eso va en el navegador.
const conjunto = {
  id: 'ps-1',
  venueId: 'venue-alpha',
  name: 'Equipo nocturno',
  description: null,
  permissions: ['orders:read'],
  color: null,
  createdBy: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  _count: { staffVenues: 2 },
}
const puesto = { role: 'WAITER', permissions: ['orders:read'], deniedPermissions: [], isCustom: true, staffCount: 1 }

for (const [editor, renglon] of [
  ['conjunto', /Equipo nocturno/],
  ['puesto', /Mesero|WAITER/],
] as const) {
  for (const width of [800, 1440]) {
    test(`editor de ${editor} a ${width} px: cada categoría enseña su etiqueta entera`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 })
      await page.addInitScript(() => localStorage.setItem('lang', 'es'))
      await setupApiMocks(page)
      await page.route('**/api/v1/dashboard/venues/*/role-permissions', r => r.fulfill({ json: { success: true, data: [puesto] } }))
      await page.route('**/api/v1/dashboard/venues/*/role-permissions/WAITER', r => r.fulfill({ json: { success: true, data: puesto } }))
      await page.route('**/api/v1/dashboard/venues/*/permission-sets', r => r.fulfill({ json: { success: true, data: [conjunto] } }))
      await page.route('**/api/v1/dashboard/role-permissions/hierarchy', r =>
        r.fulfill({ json: { success: true, data: { dependenciasDelEditor: {} } } }),
      )
      await page.goto('/venues/venue-alpha/settings/role-permissions')
      await page.getByRole('button', { name: renglon }).first().click()

      const menu = page.locator('nav').filter({ hasText: 'Cajón de efectivo' }).last()
      await expect(menu.getByRole('button').first()).toBeVisible()
      const fuera = await menu.evaluate(nav => {
        const derecha = nav.closest('[data-radix-scroll-area-viewport]')!.getBoundingClientRect().right
        const filas = [...nav.querySelectorAll('button')]
        return { filas: filas.length, fuera: filas.filter(f => f.lastElementChild!.getBoundingClientRect().right > derecha).length }
      })
      expect(fuera.filas).toBeGreaterThan(20)
      expect(fuera.fuera).toBe(0)
    })
  }
}
