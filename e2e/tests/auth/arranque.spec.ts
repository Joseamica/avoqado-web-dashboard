// Con internet malo: el logo sale antes que cualquier archivo, y si una pantalla no baja hay cómo volver a intentar (hz:18da2479:D1).
import { expect, test } from '@playwright/test'

test('el logo se ve aunque no haya bajado ni un archivo, y en una pantalla bajita se alcanza «Volver a cargar»', async ({ page }) => {
  test.setTimeout(60_000)
  await page.setViewportSize({ width: 320, height: 180 })
  await page.route('**/*.js*', () => new Promise(() => {}))
  await page.route('**/src/**', () => new Promise(() => {}))
  await page.goto('/signup?lang=es', { waitUntil: 'commit' })
  await expect(page.locator('.arranque svg')).toBeInViewport({ timeout: 5_000 })

  const volver = page.getByText('Volver a cargar')
  await expect(volver).toBeHidden()
  await expect(volver).toBeVisible({ timeout: 20_000 })
  await volver.scrollIntoViewIfNeeded()
  await expect(volver).toBeInViewport({ ratio: 1 })
})

test('si el formulario del registro no baja, «Reintentar» lo abre', async ({ page }) => {
  let falla = true
  await page.route(/\/SignupWizard[-.][^/]*$/, route => (falla ? route.fulfill({ status: 404, body: '' }) : route.continue()))
  await page.route('**/api/v1/**', route => route.fulfill({ json: { authenticated: false, user: null } }))
  await page.goto('/signup?lang=es')

  const reintentar = page.getByRole('button', { name: 'Reintentar' })
  await expect(reintentar).toBeVisible({ timeout: 30_000 })
  await expect(page.getByText('Unexpected Application Error')).toHaveCount(0)
  falla = false
  await reintentar.click()
  await expect(page.locator('#email')).toBeVisible({ timeout: 30_000 })
})
