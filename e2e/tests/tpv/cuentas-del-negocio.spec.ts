/**
 * Columna «Cuentas» de Dispositivos (superadmin): una terminal SIN cuentas propias cobra con las del negocio
 * (`terminal.tpv.controller.ts` del SERVIDOR), y la lista lo dice en vez de «Sin asignar» (1-dic-2026).
 */

import { test, expect, Page } from '@playwright/test'

import { setupApiMocks } from '../../fixtures/api-mocks'
import { createMockVenue, StaffRole } from '../../fixtures/mock-data'

test.setTimeout(60_000)
test.use({ locale: 'es-MX' })

const VENUE_ID = 'venue-alpha'
const VENUE_SLUG = 'venue-alpha'
const SCREENSHOT_DIR = process.env.E2E_SCREENSHOT_DIR

const cuenta = (id: string, displayName: string) => ({
  id,
  displayName,
  externalMerchantId: '990',
  active: true,
  provider: { id: 'prov-angelpay', code: 'ANGELPAY', name: 'AngelPay' },
  angelpayUserAccount: { venueId: VENUE_ID },
})
const DEL_NEGOCIO = cuenta('ma-negocio', 'Cafetería Centro')
const PROPIA = cuenta('ma-propia', 'Barra')

async function setup(page: Page, opts: { propias?: string[]; config: 'principal' | 'ninguna' | 'falla' }) {
  await page.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style')
      style.textContent = '.tsqd-parent-container{display:none!important}'
      document.head.appendChild(style)
    })
  })
  const venue = createMockVenue({ id: VENUE_ID, name: 'Cafetería Centro', slug: VENUE_SLUG })
  await setupApiMocks(page, { userRole: StaffRole.SUPERADMIN, venues: [venue] })

  const terminal = {
    id: 'dev-1',
    venueId: VENUE_ID,
    name: 'Caja 1',
    type: 'TPV_ANDROID',
    status: 'ACTIVE',
    serialNumber: 'AVQD-N860W000001',
    brand: 'NEXGO',
    model: 'N86',
    lastHeartbeat: new Date().toISOString(),
    activatedAt: '2026-10-08T10:05:00.000Z',
    isLocked: false,
    customerDisplayInverted: false,
    customerDisplayRequest: null,
    capabilities: {
      requiresActivation: true,
      canManagePaymentConfiguration: true,
      canAcceptTerminalPaymentRequests: true,
      customerDisplay: { presence: 'UNSUPPORTED', invertibility: 'UNSUPPORTED', canRequestInversion: false, observedAt: null, stale: true },
      supportedRemoteCommands: [],
    },
    createdAt: '2026-10-08T10:00:00.000Z',
    updatedAt: '2026-10-08T10:00:00.000Z',
  }
  const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) })

  await page.route('**/api/v1/dashboard/venues/*/tpvs**', route =>
    route.fulfill(json({ data: [terminal], meta: { total: 1, page: 1, pageSize: 20 } })),
  )
  await page.route('**/api/v1/dashboard/venues/*/tpv-orders**', route => route.fulfill(json({ success: true, data: [] })))
  await page.route('**/api/v1/dashboard/superadmin/terminals?**', route =>
    route.fulfill(json({ success: true, data: [{ ...terminal, assignedMerchantIds: opts.propias ?? [] }] })),
  )
  await page.route('**/api/v1/dashboard/superadmin/merchant-accounts**', route =>
    route.fulfill(json({ success: true, data: [DEL_NEGOCIO, PROPIA] })),
  )
  await page.route('**/api/v1/dashboard/superadmin/venue-pricing/config/*', route => {
    if (opts.config === 'falla') return route.fulfill(json({ message: 'boom' }, 500))
    // Así contesta el SERVIDOR cuando el negocio no tiene configuración de pagos: 200 con `data: null`.
    if (opts.config === 'ninguna') return route.fulfill(json({ success: true, data: null }))
    return route.fulfill(
      json({ success: true, data: { id: 'cfg-1', venueId: VENUE_ID, primaryAccountId: DEL_NEGOCIO.id, primaryAccount: DEL_NEGOCIO } }),
    )
  })
  await page.setViewportSize({ width: 1600, height: 900 })
  await page.goto(`/venues/${VENUE_SLUG}/devices`)
  const fila = page.getByRole('row').filter({ hasText: 'Caja 1' })
  await expect(fila).toBeVisible({ timeout: 15_000 })
  return fila
}

test.describe('Columna «Cuentas» (superadmin)', () => {
  test('sin cuentas propias muestra la cuenta del negocio con la que cobra, no «Sin asignar»', async ({ page }) => {
    const fila = await setup(page, { config: 'principal' })

    await expect(fila.getByText('Cafetería', { exact: true })).toBeVisible()
    await expect(fila.getByText('del negocio')).toBeVisible()
    await expect(fila.getByText('Sin asignar')).toHaveCount(0)
    if (SCREENSHOT_DIR) await page.screenshot({ path: `${SCREENSHOT_DIR}/cuentas-del-negocio.png` })
  })

  test('con una cuenta propia muestra sólo la suya', async ({ page }) => {
    const fila = await setup(page, { propias: [PROPIA.id], config: 'principal' })

    await expect(fila.getByText('Barra', { exact: true })).toBeVisible()
    await expect(fila.getByText('del negocio')).toHaveCount(0)
    await expect(fila.getByText('Cafetería', { exact: true })).toHaveCount(0)
  })

  test('sin propias y sin cuentas del negocio sí dice «Sin asignar»', async ({ page }) => {
    const fila = await setup(page, { config: 'ninguna' })

    await expect(fila.getByText('Sin asignar')).toBeVisible()
    await expect(fila.getByText('del negocio')).toHaveCount(0)
  })

  test('si las cuentas del negocio no cargan, no afirma «Sin asignar»', async ({ page }) => {
    const fila = await setup(page, { config: 'falla' })

    await expect(page.getByRole('button', { name: 'Reintentar' }).first()).toBeVisible({ timeout: 20_000 })
    await expect(fila.getByText('Sin asignar')).toHaveCount(0)
    await expect(fila.getByText('del negocio')).toHaveCount(0)
  })
})
