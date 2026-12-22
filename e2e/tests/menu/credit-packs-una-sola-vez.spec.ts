/**
 * hz:16b4e757:D3 · «Redimir» un paquete con el panel abierto en dos pestañas. La que no se enteró no descuenta otra vez: el SERVIDOR ya sabe que se
 * lo acaban de descontar y la ventana pregunta «¿Es otro?». Los demás casos: `CreditPackScreens.unaSolaVez.test.tsx`.
 */
import { expect, test, type Page } from '@playwright/test'
import { setupApiMocks } from '../../fixtures/api-mocks'
import { createMockVenue } from '../../fixtures/mock-data'

test.use({ locale: 'es-MX' })

const VENUE = createMockVenue({
  id: 'venue-alpha',
  name: 'Venue Alpha',
  slug: 'venue-alpha',
  permissions: ['menu:read', 'creditPacks:read', 'creditPacks:redeem', 'creditPacks:update'],
})

type Base = { quedan: number; ultimo: string | null }

/** `s` es la base, la misma para las dos pestañas. Como el SERVIDOR: si ya hay un canje que esta ventana no ha enseñado, no mueve nada. */
async function abrir(page: Page, s: Base) {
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
    const { quantity, lastSeenTransactionId } = r.request().postDataJSON()
    if (s.ultimo && s.ultimo !== lastSeenTransactionId) {
      const details = {
        lastTransactionId: s.ultimo,
        quantity: -1,
        createdAt: '2026-12-22T15:55:00.000Z',
        createdByName: 'Lupita',
        remaining: s.quedan,
      }
      return r.fulfill({ status: 409, json: { message: 'Lupita ya descontó 1 de Yoga', code: 'CREDIT_LOOKS_REPEATED', details } })
    }
    s.quedan -= quantity
    s.ultimo = `canje-${s.quedan}`
    return r.fulfill({ json: { id: s.ultimo } })
  })
  await page.goto('/venues/venue-alpha/menumaker/credit-packs#purchases')
  await page.addStyleTag({ content: '.tsqd-parent-container{display:none!important}' })
  await page
    .getByRole('row', { name: /Ana López/ })
    .getByRole('button')
    .first()
    .click()
}
const ventana = (page: Page) => page.getByRole('dialog')
const pregunta = (page: Page) => page.getByRole('alertdialog')
const tocarRedimir = async (page: Page) => {
  await page.getByRole('button', { name: 'Redimir', exact: true }).click()
  await expect(ventana(page)).toBeVisible()
}
const redimir = (page: Page) => ventana(page).getByRole('button', { name: 'Redimir', exact: true }).click()
const contestar = async (page: Page, boton: string) => {
  await expect(pregunta(page)).toContainText(/Lupita ya descontó 1 de Yoga a las 9:55 a\.m\. Quedan \d\./)
  await page.waitForTimeout(600) // el segundo clic de un doble clic no contesta la pregunta
  await pregunta(page).getByRole('button', { name: boton }).click()
  await expect(pregunta(page)).toBeHidden()
  await expect(ventana(page)).toBeHidden()
}

test('un canje se ve en la lista sin recargar; la otra pestaña, que no se enteró, pregunta antes de descontar otro', async ({
  page,
  context,
}) => {
  const s: Base = { quedan: 5, ultimo: null }
  const otra = await context.newPage()
  await abrir(otra, s)
  await tocarRedimir(otra)
  await abrir(page, s)
  await tocarRedimir(page)
  await redimir(page)
  await expect(ventana(page)).toBeHidden()
  await expect(page.getByText(/^4 de 5/)).toBeVisible()

  await redimir(otra)
  await contestar(otra, 'No, ya quedó')
  await expect(otra.getByText(/^4 de 5/)).toBeVisible()
  expect(s.quedan).toBe(4)

  // La hija, o la segunda clase del día: es otro de verdad.
  await tocarRedimir(otra)
  await redimir(otra)
  await contestar(otra, 'Sí, redimir otro')
  await expect(otra.getByText(/^3 de 5/)).toBeVisible()
  expect(s.quedan).toBe(3)
})
