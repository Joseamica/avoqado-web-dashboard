/**
 * hz:16b4e757:D3 · «Redimir» un paquete, y el panel abierto en dos pestañas: la que no se enteró no descuenta otra vez. Todos los órdenes
 * posibles, con envíos perdidos: `src/pages/CreditPacks/__tests__/intentoDeCredito.dosPestanas.test.ts`.
 */
import { expect, test, type Page } from '@playwright/test'
import { setupApiMocks } from '../../fixtures/api-mocks'
import { createMockVenue } from '../../fixtures/mock-data'

const VENUE = createMockVenue({
  id: 'venue-alpha',
  name: 'Venue Alpha',
  slug: 'venue-alpha',
  permissions: ['menu:read', 'creditPacks:read', 'creditPacks:redeem', 'creditPacks:update'],
})

/** `s` es la base, la misma para las dos pestañas. Como el SERVIDOR: si lo que se vio ya no es lo que hay, no mueve nada. */
async function abrir(page: Page, s: { quedan: number }) {
  await setupApiMocks(page, { venues: [VENUE] })
  await page.route(/\/credit-packs\/purchases(\?|$)/, r => {
    const producto = { id: 'p1', name: 'Yoga', type: 'CLASS' }
    const compra = {
      id: 'c1',
      venueId: 'venue-alpha',
      customerId: 'cu1',
      customer: { id: 'cu1', firstName: 'Ana', lastName: 'López' },
      creditPackId: 'pk1',
      creditPack: { name: '5 clases' },
      purchasedAt: '2026-12-01T18:00:00.000Z',
      status: 'ACTIVE',
      amountPaid: 500,
      itemBalances: [{ id: 'b1', productId: 'p1', product: producto, originalQuantity: 5, remainingQuantity: s.quedan }],
      createdAt: '2026-12-01T18:00:00.000Z',
    }
    return r.fulfill({ json: { purchases: [compra], total: 1, page: 1, limit: 20, totalPages: 1 } })
  })
  await page.route(/\/credit-packs\/balances\/b1\/redeem$/, r => {
    const { quantity, expectedRemaining } = r.request().postDataJSON()
    if (expectedRemaining !== s.quedan) {
      const message = `Este saldo cambió mientras lo veías: ahora quedan ${s.quedan}. No se movió nada; revísalo antes de volver a intentarlo.`
      return r.fulfill({ status: 409, json: { message, code: 'CREDIT_BALANCE_CHANGED', details: { remaining: s.quedan } } })
    }
    s.quedan -= quantity
    return r.fulfill({ json: { success: true } })
  })
  await page.goto('/venues/venue-alpha/menumaker/credit-packs#purchases')
  await page.addStyleTag({ content: '.tsqd-parent-container{display:none!important}' })
  await page
    .getByRole('row', { name: /Ana López/ })
    .getByRole('button')
    .first()
    .click()
  await page.getByRole('button', { name: /^(Redimir|Redeem)$/ }).click()
  await expect(ventana(page).getByText(/^5 (de|of) 5/)).toBeVisible()
}
const ventana = (page: Page) => page.getByRole('dialog')
const redimir = (page: Page) =>
  ventana(page)
    .getByRole('button', { name: /^(Redimir|Redeem)$/ })
    .click()

test('un canje se ve en la lista sin recargar; la otra pestaña, con el número viejo, no descuenta otro', async ({ page, context }) => {
  const s = { quedan: 5 }
  const otra = await context.newPage()
  await abrir(otra, s)
  await abrir(page, s)
  await redimir(page)
  await expect(ventana(page)).toBeHidden()
  await expect(page.getByText(/^4 (de|of) 5/)).toBeVisible()

  await redimir(otra)
  await expect(otra.getByText(/ahora quedan 4/).first()).toBeVisible()
  await expect(ventana(otra).getByText(/^4 (de|of) 5/)).toBeVisible()
  expect(s.quedan).toBe(4)

  // Con el 4 a la vista, tocar otra vez sí es otro canje.
  await redimir(otra)
  await expect(ventana(otra)).toBeHidden()
  expect(s.quedan).toBe(3)
})
