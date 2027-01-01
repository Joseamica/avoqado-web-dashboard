/** El dueño escribe el mensaje de bienvenida de referidos y la lista cambia sin recargar (hz:5f9d6fb6:D3). */
import { test, expect } from '@playwright/test'
import { setupApiMocks } from '../../fixtures/api-mocks'
import { StaffRole, createMockVenue } from '../../fixtures/mock-data'

const BIENVENIDA = 'referrals-message-welcomeMessageTemplate'

test('lo que se escribe se guarda y se ve en la lista; un toque afuera no lo borra', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('TanstackQueryDevtools.open', 'false'))
  await setupApiMocks(page, {
    userRole: StaffRole.ADMIN,
    venues: [
      createMockVenue({
        id: 'venue-alpha',
        name: 'Estética Alpha',
        slug: 'venue-alpha',
        permissions: ['home:read', 'customers:read', 'referral:read', 'referral:configure'],
      }),
    ],
  })
  const config: Record<string, unknown> = { id: 'rpc-1', active: true, activatedAt: '2026-05-01T10:00:00.000Z', tierRewards: [] }
  const guardados: unknown[] = []
  await page.route('**/api/v1/dashboard/venues/*/referrals/config', route => {
    if (route.request().method() === 'PATCH') {
      guardados.push(route.request().postDataJSON())
      Object.assign(config, route.request().postDataJSON())
      return route.fulfill({ json: { ok: true } })
    }
    return route.fulfill({ json: config })
  })

  await page.goto('/venues/venue-alpha/referrals')
  await page.getByTestId(`${BIENVENIDA}-edit-btn`).click()
  const caja = page.locator('#referralMessage')
  await caja.fill('Hola {{nombre}}, llega 10 minutos antes.')
  await expect(page.getByTestId('referrals-message-preview')).toHaveText('Hola Ana, llega 10 minutos antes.')
  await page.mouse.click(5, 700)
  await expect(caja).toHaveValue('Hola {{nombre}}, llega 10 minutos antes.')

  await page
    .getByRole('dialog')
    .getByRole('button', { name: /^(Guardar|Save)$/ })
    .click()
  await expect(caja).toBeHidden()
  await expect(page.getByTestId(BIENVENIDA)).toHaveText('Hola {{nombre}}, llega 10 minutos antes.')
  expect(guardados).toEqual([{ welcomeMessageTemplate: 'Hola {{nombre}}, llega 10 minutos antes.' }])
})

test('quien sólo puede ver el programa lee los mensajes pero no los edita', async ({ page }) => {
  await setupApiMocks(page, {
    userRole: StaffRole.VIEWER,
    venues: [
      createMockVenue({
        id: 'venue-alpha',
        name: 'Estética Alpha',
        slug: 'venue-alpha',
        permissions: ['home:read', 'customers:read', 'referral:read'],
      }),
    ],
  })
  await page.route('**/api/v1/dashboard/venues/*/referrals/config', route =>
    route.fulfill({
      json: { id: 'rpc-1', active: true, activatedAt: '2026-05-01T10:00:00.000Z', tierRewards: [], welcomeMessageTemplate: 'Hola' },
    }),
  )
  await page.goto('/venues/venue-alpha/referrals')
  await expect(page.getByTestId(BIENVENIDA)).toHaveText('Hola')
  await expect(page.getByTestId(`${BIENVENIDA}-edit-btn`)).toHaveCount(0)
})
