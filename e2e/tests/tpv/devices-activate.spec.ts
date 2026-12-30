/**
 * «Activar» en la lista de Dispositivos enseña el código de la terminal, sea comprada o dada de alta por superadmin.
 * Nunca pide el número de serie: la terminal ya lo trae, y tecleado mal la dejaba con uno que no es (hz:710814b0:D7).
 */

import { test, expect, Page } from '@playwright/test'

import { setupApiMocks } from '../../fixtures/api-mocks'
import { createMockVenue, StaffRole } from '../../fixtures/mock-data'

test.setTimeout(60_000)
test.use({ locale: 'es-MX' })

const VENUE_ID = 'venue-alpha'
const VENUE_SLUG = 'venue-alpha'

const capabilities = {
  requiresActivation: true,
  canManagePaymentConfiguration: true,
  canAcceptTerminalPaymentRequests: true,
  customerDisplay: { presence: 'UNKNOWN', invertibility: 'UNKNOWN', canRequestInversion: false, observedAt: null, stale: true },
  supportedRemoteCommands: [],
}

function terminal(overrides: Record<string, unknown>) {
  return {
    venueId: VENUE_ID,
    type: 'TPV_ANDROID',
    isLocked: false,
    lastHeartbeat: null,
    activatedAt: null,
    brand: 'NEXGO',
    model: 'N86',
    systemInfo: null,
    capabilities,
    todayPaymentCount: 0,
    todayPaymentTotal: 0,
    createdAt: '2026-10-08T10:00:00.000Z',
    updatedAt: '2026-10-08T10:00:00.000Z',
    ...overrides,
  }
}

async function setup(page: Page) {
  await page.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style')
      style.textContent = '.tsqd-parent-container{display:none!important}'
      document.head.appendChild(style)
    })
  })
  const venue = createMockVenue({ id: VENUE_ID, name: 'Testarudo Cafe', slug: VENUE_SLUG })
  await setupApiMocks(page, { userRole: StaffRole.OWNER, venues: [venue] })

  const devices = [
    terminal({ id: 'dev-sa', name: 'Caja 2', status: 'INACTIVE', serialNumber: 'AVQD-N860W175377' }),
    terminal({ id: 'dev-bought', name: 'Terminal comprada', status: 'PENDING_ACTIVATION', serialNumber: 'AVQD-2841548417' }),
  ]
  await page.route('**/api/v1/dashboard/venues/*/tpvs**', route =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ data: devices, meta: { total: devices.length, page: 1, pageSize: 20 } }),
    }),
  )
  await page.route('**/api/v1/dashboard/venues/*/tpv-orders**', route =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, data: [] }) }),
  )

  const codeRequests: string[] = []
  await page.route('**/api/v1/dashboard/venues/*/tpv/*/activation-code', route => {
    codeRequests.push(route.request().url())
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ activationCode: 'K7P2QX', expiresAt: '2026-10-15T10:00:00.000Z', expiresIn: 604800, venueName: 'Testarudo Cafe' }),
    })
  })
  return { codeRequests }
}

function row(page: Page, name: string) {
  return page.locator('tbody tr').filter({ hasText: name })
}

test.describe('Dispositivos — «Activar» enseña el código', () => {
  for (const { caso, nombre, id, serie } of [
    { caso: 'creada por superadmin (INACTIVE)', nombre: 'Caja 2', id: 'dev-sa', serie: 'AVQD-N860W175377' },
    { caso: 'comprada (PENDING_ACTIVATION)', nombre: 'Terminal comprada', id: 'dev-bought', serie: 'AVQD-2841548417' },
  ]) {
    test(`terminal ${caso}: pide su código y lo muestra, sin caja para la serie`, async ({ page }) => {
      await page.setViewportSize({ width: 1600, height: 900 })
      const { codeRequests } = await setup(page)
      await page.goto(`/venues/${VENUE_SLUG}/devices`)

      await row(page, nombre).getByRole('button', { name: 'Más acciones' }).click({ timeout: 15_000 })
      await page.getByRole('menuitem', { name: 'Activar' }).click()

      await expect.poll(() => codeRequests.length).toBe(1)
      expect(codeRequests[0]).toContain(`/tpv/${id}/activation-code`)
      // El diálogo abre en «Código QR»; el código escrito vive en «Código Manual».
      const dialogo = page.getByRole('dialog')
      await expect(dialogo.getByRole('tab', { name: 'Código QR' })).toBeVisible()
      await expect(dialogo.getByText(serie)).toBeVisible()
      await dialogo.getByRole('tab', { name: 'Código Manual' }).click()
      await expect(dialogo.getByText('K7P2QX')).toBeVisible()
      await expect(dialogo.getByText(serie)).toBeVisible()
      await expect(dialogo.getByRole('textbox')).toHaveCount(0)
    })
  }

  test('con internet lento, el «⋯» de esa terminal queda ocupado y no deja pedirlo dos veces', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 900 })
    await setup(page)
    let soltar = () => {}
    const llega = new Promise<void>(listo => (soltar = listo))
    await page.route('**/api/v1/dashboard/venues/*/tpv/*/activation-code', async route => {
      await llega
      await route.fallback()
    })
    await page.goto(`/venues/${VENUE_SLUG}/devices`)

    const boton = row(page, 'Terminal comprada').getByRole('button', { name: 'Más acciones' })
    await boton.click({ timeout: 15_000 })
    await page.getByRole('menuitem', { name: 'Activar' }).click()
    await expect(boton).toBeDisabled()
    await expect(row(page, 'Caja 2').getByRole('button', { name: 'Más acciones' })).toBeEnabled()

    soltar()
    await expect(page.getByRole('dialog').getByRole('tab', { name: 'Código QR' })).toBeVisible()
    // La ventana oye Escape cuando ya tiene el foco: antes, en un CI lento, la tecla se perdía y se quedaba abierta (D10).
    await expect(page.getByRole('dialog').locator(':focus')).toHaveCount(1)
    await page.keyboard.press('Escape')
    await expect(boton).toBeEnabled()
  })
})
