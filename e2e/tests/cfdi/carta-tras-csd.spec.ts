/**
 * E2E — hz:b0c28cec:D6 (3-dic-2026). Facturapi liga la Carta Manifiesto ya firmada al emisor cuando éste tiene CSD. El dueño firmaba
 * la carta, subía su CSD y la tarjeta seguía diciendo «Carta Manifiesto pendiente» hasta recargar la página. Escribir y VER el
 * resultado (testing-and-git.md): subir el CSD cambia la tarjeta a «Carta Manifiesto firmada» sin recargar, también con la red lenta.
 * Respuestas fingidas: prueban el navegador, no el servidor.
 */
import { expect, test, type Page } from '@playwright/test'
import { setupApiMocks } from '../../fixtures/api-mocks'
import { createMockVenue, StaffRole } from '../../fixtures/mock-data'

test.setTimeout(60_000)
test.use({ viewport: { width: 1280, height: 900 } })

const venueId = 'c111111111111111111111111'
const emisorId = 'c777777777777777777777001'
const SLUG = 'carta-test'

const emisor = (csdStatus: 'NONE' | 'ACTIVE') => ({
  id: emisorId,
  venueId,
  rfc: 'EKU9003173C9',
  legalName: 'ESCUELA KEMPER URGATE',
  regimenFiscal: '601',
  lugarExpedicion: '42501',
  provider: 'FACTURAPI',
  providerOrgId: 'org_1',
  csdStatus,
  csdExpiresAt: csdStatus === 'ACTIVE' ? '2027-11-01T04:22:37.000Z' : null,
  csdLastCheckedAt: null,
  serie: 'A',
  defaultUsoCfdi: 'G03',
  globalPeriodicity: 'MENSUAL',
  invoiceCashSales: false,
  includeCashInAccounting: false,
  isnRate: 0,
  createdAt: '2026-12-03T01:07:26.000Z',
  updatedAt: '2026-12-03T01:07:26.000Z',
})

async function subirCsdYVerLaCarta(page: Page, demoraMs: number) {
  const esperar = () => new Promise(r => setTimeout(r, demoraMs))
  await page.addInitScript(() => {
    localStorage.setItem('lang', 'es')
    localStorage.setItem('vite-ui-theme', 'light')
  })
  await setupApiMocks(page, {
    userRole: StaffRole.OWNER,
    venues: [
      createMockVenue({ id: venueId, slug: SLUG, name: 'Café de prueba', permissions: ['home:read', 'cfdi:view', 'cfdi:configure'] }),
    ],
  })

  // Facturapi: con la carta firmada pero sin CSD, el paso sigue pendiente; con CSD, ya no.
  let conCsd = false
  let preguntasDeEstado = 0
  const json = (body: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
  await page.route(new RegExp(`/api/v1/dashboard/venues/${venueId}/fiscal/config(\\?.*)?$`), async route => {
    await esperar()
    return route.fulfill(json({ emisores: [emisor(conCsd ? 'ACTIVE' : 'NONE')], merchantConfigs: [] }))
  })
  await page.route(new RegExp(`/api/v1/dashboard/venues/${venueId}/fiscal/emisores/${emisorId}/provider-status$`), async route => {
    preguntasDeEstado += 1
    const pendiente = !conCsd
    await esperar()
    return route.fulfill(json({ provisioned: true, isProductionReady: !pendiente, pendingSteps: pendiente ? ['manifiesto'] : [] }))
  })
  await page.route(new RegExp(`/api/v1/dashboard/venues/${venueId}/fiscal/emisores/${emisorId}/csd$`), async route => {
    await esperar()
    conCsd = true
    return route.fulfill(json(emisor('ACTIVE')))
  })

  await page.goto(`/venues/${SLUG}/cfdi/configuracion`)
  await expect(page.getByText('Carta Manifiesto pendiente')).toBeVisible({ timeout: 20_000 })
  const antes = preguntasDeEstado

  await page.getByRole('button', { name: 'Subir CSD' }).first().click()
  const dialogo = page.getByRole('dialog')
  const archivo = (name: string) => ({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(name) })
  await dialogo.locator('input[type=file][accept=".cer"]').setInputFiles(archivo('csd.cer'))
  await dialogo.locator('input[type=file][accept=".key"]').setInputFiles(archivo('csd.key'))
  await dialogo.locator('input[type=password]').fill('12345678a')
  const inicio = Date.now()
  await dialogo.getByRole('button', { name: 'Subir CSD' }).click()

  // 🔴 la prueba es esto, no el aviso: la tarjeta deja de decir «pendiente» sin recargar.
  await expect(page.getByText('Carta Manifiesto firmada')).toBeVisible({ timeout: 15_000 + 3 * demoraMs })
  await expect(page.getByText('Carta Manifiesto pendiente')).toHaveCount(0)
  expect(preguntasDeEstado).toBeGreaterThan(antes)
  return Date.now() - inicio
}

test('el dueño sube su CSD y «Carta Manifiesto pendiente» cambia a «firmada» sin recargar', async ({ page }) => {
  await subirCsdYVerLaCarta(page, 0)
})

test('con la red lenta (3 s por respuesta) también cambia sola', async ({ page }) => {
  const ms = await subirCsdYVerLaCarta(page, 3_000)
  test.info().annotations.push({ type: 'espera', description: `${ms} ms del clic en «Subir CSD» a «firmada»` })
  console.log(`[D6 red lenta] ${ms} ms del clic en «Subir CSD» a «Carta Manifiesto firmada»`)
})
