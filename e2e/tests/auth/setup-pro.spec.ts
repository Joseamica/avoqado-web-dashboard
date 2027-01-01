import { expect, test } from '@playwright/test'

test.use({ isMobile: true, hasTouch: true })

test('alta corta en móvil · Pro sin tarjeta con respuesta lenta y doble toque', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 677 })
  await page.addInitScript(() => localStorage.setItem('lang', 'es'))
  const monthly = {
    quoteToken: 'pro-mensual',
    precioCents: 92684,
    netCents: 79900,
    firstChargeCents: 0,
    trialEndsAt: new Date(Date.now() + 30 * 86_400_000).toISOString(),
  }
  const annual = { ...monthly, quoteToken: 'pro-anual', precioCents: 903640, netCents: 779000 }
  const activation = {
    status: 'ACTIVE',
    alreadyActive: false,
    tier: 'PRO',
    interval: 'annual',
    sinTarjeta: true,
    tarjetaQueCobrara: null,
    trialEndsAt: monthly.trialEndsAt,
    nextChargeAt: monthly.trialEndsAt,
    firstChargeCents: 0,
  }
  const requests: unknown[] = []
  let activated = false
  await page.route('**/api/v1/**', route => route.fulfill({ json: {} }))
  await page.route('**/api/v1/dashboard/auth/status*', route =>
    route.fulfill({
      json: {
        authenticated: true,
        allVenues: [],
        user: {
          id: 'staff-001',
          role: 'OWNER',
          email: 'owner@example.com',
          emailVerified: true,
          organizationId: 'org-001',
          venues: [],
          allVenues: [],
          setupCompleted: false,
          wizardVersion: 2,
        },
      },
    }),
  )
  await page.route('**/org-001/progress*', route =>
    route.fulfill({
      json: {
        featureFlags: { shortOnboarding: true },
        progress: {
          legal: { consentRequired: false },
          v2SetupData: { step2: { businessName: 'Local' }, step3: { businessType: 'SALON' } },
          planActivation: activated ? activation : { status: 'NONE' },
          venueId: 'venue-001',
          planQuote: {
            currency: 'MXN',
            ivaIncluded: true,
            trialDays: 30,
            tiers: {},
            oferta: {
              versionNumber: 1,
              free: { displayName: 'Gratis' },
              planes: {
                PRO: { displayName: 'Pro', onSale: true, requiresCard: false, trialDays: 30, monthly, annual },
                PREMIUM: { displayName: 'Premium', onSale: false, requiresCard: true, trialDays: 0, monthly: null, annual: null },
              },
            },
          },
        },
      },
    }),
  )
  await page.route('**/v2/tarjeta-de-la-prueba', route => route.fulfill({ json: { tarjeta: null } }))
  await page.route('**/v2/activate-plan', async route => {
    requests.push(route.request().postDataJSON())
    await new Promise(resolve => setTimeout(resolve, 3000))
    activated = true
    await route.fulfill({ json: { data: activation } })
  })
  await page.goto('/setup')
  await page.addStyleTag({ content: '.tsqd-parent-container { display: none !important; }' })
  const start = page.getByRole('button', { name: 'Empezar mis 30 días gratis' })
  await expect(start).toBeEnabled()
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  for (const button of [
    start,
    page.getByRole('button', { name: 'Ver todos los planes y precios' }),
    page.locator('[data-tour="setup-offer-whatsapp"]'),
  ]) {
    await expect(button).toBeInViewport({ ratio: 1 })
    expect((await button.boundingBox())?.height).toBeGreaterThanOrEqual(44)
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await expect(page.getByText(/Sin tarjeta/)).toBeVisible()
  await expect(page.getByText(/9,036.40/)).toContainText('por un año completo')
  expect(requests).toHaveLength(0)
  await start.dblclick()
  await expect(page.getByText('Activando tu prueba…')).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const enter = page.getByRole('button', { name: 'Entrar a Avoqado' })
  await expect(enter).toBeVisible()
  expect(requests).toEqual([
    {
      tier: 'PRO',
      interval: 'annual',
      payNow: false,
      language: 'es',
      offer: { kind: 'STANDARD_SIN_TARJETA', quoteToken: annual.quoteToken, expectedFirstChargeCents: 0 },
    },
  ])
  await page.reload()
  await expect(enter).toBeVisible()
  expect(requests).toHaveLength(1)
})
