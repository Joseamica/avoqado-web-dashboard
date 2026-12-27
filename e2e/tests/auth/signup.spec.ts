import { test, expect, type Page } from '@playwright/test'

const emailCodePath = '**/api/v1/dashboard/auth/email-code'

/** The account and session appear only after the server accepts the code. */
async function setupSignupMocks(page: Page) {
  let isVerified = false

  // Catch-all first (lowest priority in LIFO)
  await page.route('**/api/v1/**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({}),
    }),
  )

  await page.route(emailCodePath + '/request', route => route.fulfill({ json: { challengeId: 'challenge-synthetic' } }))
  await page.route(emailCodePath + '/verify', route => {
    isVerified = true
    return route.fulfill({ json: { success: true, businessCreated: route.request().postDataJSON().signup != null } })
  })

  // Existing email verification route for accounts created by the previous flow.
  await page.route('**/api/v1/onboarding/verify-email', (route) => {
    if (route.request().method() === 'POST') {
      isVerified = true
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, message: 'Email verified' }),
      })
    }
    return route.continue()
  })

  // Email status check
  await page.route('**/api/v1/onboarding/email-status*', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ verified: isVerified, exists: true }),
    }),
  )

  // Resend verification
  await page.route('**/api/v1/onboarding/resend-verification', (route) => {
    if (route.request().method() === 'POST') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, message: 'Code resent' }),
      })
    }
    return route.continue()
  })

  // Auth status → dynamic: starts unauthenticated, becomes authenticated after verify
  await page.route('**/api/v1/dashboard/auth/status', (route) => {
    if (isVerified) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          authenticated: true,
          user: {
            id: 'staff-001',
            email: 'test@example.com',
            firstName: '',
            lastName: '',
            role: 'OWNER',
            photoUrl: null,
            emailVerified: true,
            organizationId: 'org-001',
            venues: [],
            allVenues: [],
            setupCompleted: false,
            wizardVersion: 2,
          },
          allVenues: [],
        }),
      })
    }
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ authenticated: false, user: null }),
    })
  })
}

/** Close TanStack Query DevTools if open (it overlaps the form in dev mode) */
async function closeTanStackDevTools(page: Page) {
  const closeBtn = page.locator('button[aria-label="Close tanstack query devtools"]')
  if (await closeBtn.isVisible({ timeout: 2_000 }).catch(() => false)) {
    await closeBtn.click()
    await page.waitForTimeout(300)
  }
}

/** Navigate to signup and ensure the form is ready */
async function gotoSignup(page: Page) {
  await page.goto('/signup')
  await page.locator('#email').waitFor({ state: 'visible', timeout: 10_000 })
  await closeTanStackDevTools(page)
}

/**
 * El alta exige el consentimiento legal: `SignupWizard.onSubmit` corta ANTES del POST
 * si el checkbox no está marcado. Sin esto, una prueba que cree estar ejercitando la
 * respuesta del servidor en realidad nunca la pide.
 */
async function aceptarConsentimiento(page: Page) {
  // Por `data-tour` y no por id: el wizard le pasa `id="signupConsent"`, así que el
  // default del componente (`legal-consent`) no existe en esta pantalla.
  await page.locator('[data-tour="legal-consent"]').click()
}

// ─── Tests: Signup Page (/signup) ────────────────────────────────

test.describe('Signup Page', () => {
  test.beforeEach(async ({ page }) => {
    await setupSignupMocks(page)
  })

  test('renders email and submit button without a password', async ({ page }) => {
    await gotoSignup(page)
    await expect(page.locator('#email')).toBeVisible()
    await expect(page.locator('#password')).toHaveCount(0)
    await expect(page.locator('button[type="submit"]')).toBeVisible()
    await expect(page.getByRole('link', { name: /inicia sesión|sign in/i })).toBeVisible()
  })

  test('shows validation error when submitting empty form', async ({ page }) => {
    await gotoSignup(page)
    await page.locator('button[type="submit"]').click()
    await expect(page.locator('#signup-email-error')).toBeVisible()
  })

  test('shows consent error and sends no code before acceptance', async ({ page }) => {
    let requests = 0
    page.on('request', request => {
      if (request.url().endsWith('/email-code/request')) requests++
    })
    await gotoSignup(page)
    await page.fill('#email', 'test@example.com')
    await page.locator('button[type="submit"]').click()
    await expect(page.locator('#signup-consent-error')).toBeVisible()
    expect(requests).toBe(0)
  })

  test('waits for the code and preserves ad attribution when it verifies', async ({ page }) => {
    const requests: Record<string, unknown>[] = []
    page.on('request', request => {
      if (request.url().includes('/auth/email-code/')) requests.push(request.postDataJSON())
    })
    const ad = 'cafeteria_estados_v7'
    await page.goto('/signup?utm_campaign=mx_registro_giros_t01&utm_content=' + ad)
    await closeTanStackDevTools(page)
    await page.fill('#email', 'New@Test.com')
    await aceptarConsentimiento(page)
    await page.locator('button[type="submit"]').click()
    await expect(page.locator('#email-code')).toBeVisible()
    await expect(page).toHaveURL(/\/signup[?]/)
    expect(requests).toEqual([{ email: 'new@test.com', intent: 'signup' }])
    await expect(page.locator('#email-code')).toHaveAttribute('autocomplete', 'one-time-code')
    await page.locator('#email-code').fill('01 2345')
    await page.locator('button[type="submit"]').click()
    await expect(page).toHaveURL(/\/setup/)
    expect(requests[1]).toEqual({
      email: 'new@test.com',
      challengeId: 'challenge-synthetic',
      signupReceipt: expect.stringMatching(/^[a-f0-9]{32}$/),
      code: '012345',
      signup: {
        legalVersion: expect.any(String),
        utm: { utm_campaign: 'mx_registro_giros_t01', utm_content: ad },
      },
    })
  })

  test('in an Instagram browser can resume after reload, then correct the email', async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(navigator, 'userAgent', { get: () => 'Instagram 350.0' }))
    await page.setViewportSize({ width: 320, height: 680 })
    await gotoSignup(page)
    await expect(page.locator('[data-tour="signup-google"]')).toHaveCount(0)
    await page.fill('#email', 'test@example.com')
    await aceptarConsentimiento(page)
    await page.locator('button[type="submit"]').click()
    await expect(page.locator('#email-code')).toBeFocused()
    await page.locator('#email-code').fill('012345')
    await page.reload()
    await expect(page.locator('#email-code')).toHaveValue('')
    await expect(page.getByText('test@example.com')).toBeVisible()
    await expect(page).toHaveURL(/\/signup$/)
    await page.getByRole('button', { name: /cambiar correo|change email/i }).click()
    await expect(page.locator('#email')).toBeFocused()
    await expect(page.locator('#email')).toHaveValue('test@example.com')
  })

  test('suggests the original sign-in method only after confirming the code', async ({ page }) => {
    await page.route(emailCodePath + '/verify', route => route.fulfill({ status: 400, json: { code: 'USE_SIGN_IN' } }))
    await gotoSignup(page)
    await page.fill('#email', 'existing@example.com')
    await aceptarConsentimiento(page)
    await page.locator('button[type="submit"]').click()
    await page.locator('#email-code').fill('012345')
    await page.locator('button[type="submit"]').click()
    await expect(page.locator('#email-code-error')).toContainText(/mismo método|same method/i)
    await expect(page.getByRole('link', { name: /iniciar sesión|sign in/i })).toHaveAttribute('href', '/login')
    await expect(page).toHaveURL(/\/signup$/)
  })

  test('on delivery failure the email stays editable and the request can be retried', async ({ page }) => {
    await page.route(emailCodePath + '/request', route => route.fulfill({ status: 503, json: { code: 'OTP_SEND_FAILED' } }))
    await gotoSignup(page)
    await page.fill('#email', 'test@example.com')
    await aceptarConsentimiento(page)
    await page.locator('button[type="submit"]').click()
    await expect(page.getByRole('alert')).toContainText(/no pudimos enviar|couldn.t send/i)
    await expect(page.locator('#email')).toBeEditable()
    await expect(page).toHaveURL(/\/signup$/)
  })

  test('login by code preserves the ad and offer on the link to signup', async ({ page }) => {
    const params = '?oferta=promo&utm_campaign=mx_registro_giros_t01&utm_content=salon_cita_v9'
    await page.route(emailCodePath + '/verify', route => route.fulfill({ status: 400, json: { code: 'SIGN_UP_FIRST' } }))
    await page.goto('/login' + params)
    await closeTanStackDevTools(page)
    await page.locator('[data-tour="login-email-code-toggle"]').click()
    await page.fill('#email', 'test@example.com')
    await page.locator('button[type="submit"]').click()
    await page.locator('#email-code').fill('012345')
    await page.locator('button[type="submit"]').click()
    await expect(page.locator('[data-tour="email-code-form"] a')).toHaveAttribute('href', '/signup' + params)
  })

  test('a returning owner can enter with a code from login and resume setup', async ({ page }) => {
    await page.goto('/login')
    await closeTanStackDevTools(page)
    await expect(page.locator('#password')).toBeVisible()
    await page.getByRole('button', { name: /entrar con código|sign in with a code/i }).click()
    await expect(page.locator('#password')).toHaveCount(0)
    await page.fill('#email', 'test@example.com')
    await page.locator('button[type="submit"]').click()
    await page.locator('#email-code').fill('012345')
    await page.locator('button[type="submit"]').click()
    await expect(page).toHaveURL(/\/setup/)
  })

  test('"Sign in" link navigates to /login', async ({ page }) => {
    await gotoSignup(page)

    const signInLink = page.getByRole('link', { name: /inicia sesión|sign in/i })
    await expect(signInLink).toHaveAttribute('href', '/login')
  })

  test('language switcher is visible', async ({ page }) => {
    await gotoSignup(page)

    const langButton = page.getByRole('button', { name: /español|english/i }).first()
    await expect(langButton).toBeVisible()
  })

  test('theme toggle is visible', async ({ page }) => {
    await gotoSignup(page)

    const themeButton = page.getByRole('button', { name: /cambiar tema|toggle theme/i })
    await expect(themeButton).toBeVisible()
  })
})

// ─── Tests: Email Verification (/auth/verify-email) ─────────────
// Keep legacy verification for older accounts.

test.describe('Email Verification Page (direct navigation)', () => {
  test.beforeEach(async ({ page }) => {
    await setupSignupMocks(page)
  })

  test('shows email address and verification form', async ({ page }) => {
    // Navigate directly with email query param
    await page.goto('/auth/verify-email?email=verify%40example.com')
    await closeTanStackDevTools(page)

    // Should show the email somewhere on the page
    await expect(page.getByText('verify@example.com').first()).toBeVisible({ timeout: 10_000 })
  })

  test('shows resend verification button', async ({ page }) => {
    await page.goto('/auth/verify-email?email=verify%40example.com')
    await closeTanStackDevTools(page)

    await expect(
      page.getByRole('button', { name: /reenviar|resend/i }),
    ).toBeVisible({ timeout: 10_000 })
  })

  test('shows back to login option', async ({ page }) => {
    await page.goto('/auth/verify-email?email=verify%40example.com')
    await closeTanStackDevTools(page)

    // Could be a button or link
    await expect(
      page.getByText(/volver.*login|back.*login|iniciar sesión/i),
    ).toBeVisible({ timeout: 10_000 })
  })
})
