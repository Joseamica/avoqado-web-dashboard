/**
 * «Métodos de pago» con dos y con tres tarjetas: nada se sale de su cuadro ni de la sección, y el bote de basura de cada una se puede
 * tocar. En una laptop, «Establecer como Predeterminado» empujaba el bote debajo de la tarjeta de junto (hz:e5b93316:D6). jsdom no
 * acomoda nada: esto sólo se ve en un navegador.
 */
import { expect, test } from '@playwright/test'
import { setupApiMocks } from '../../fixtures/api-mocks'
import { StaffRole, createMockVenue } from '../../fixtures/mock-data'

test.setTimeout(45_000)

const VENUE = createMockVenue({
  id: 'venue-alpha',
  slug: 'venue-alpha',
  permissions: ['home:read', 'settings:read', 'billing:read', 'billing:payment-methods:read', 'billing:payment-methods:manage'],
})
const TARJETAS = [
  { id: 'pm1', isDefault: false, card: { brand: 'mastercard', last4: '5454', exp_month: 2, exp_year: 2031 } },
  { id: 'pm2', isDefault: true, card: { brand: 'amex', last4: '0005', exp_month: 1, exp_year: 2030 } },
  { id: 'pm3', isDefault: false, card: { brand: 'visa', last4: '4242', exp_month: 3, exp_year: 2032 } },
]

for (const lang of ['es', 'en'])
  for (const cuantas of [2, 3])
    test(`${cuantas} tarjetas (${lang}): cada una cabe en su cuadro y se puede eliminar`, async ({ page }) => {
      await page.addInitScript(l => localStorage.setItem('lang', l), lang)
      await setupApiMocks(page, { userRole: StaffRole.OWNER, venues: [VENUE] })
      await page.route('**/api/v1/dashboard/venues/*/payment-methods', route =>
        route.fulfill({ json: { data: TARJETAS.slice(0, cuantas) } }),
      )
      await page.goto('/venues/venue-alpha/settings/billing/payment-methods')
      const seccion = page.locator('[data-payment-methods-section]')
      const tarjetas = seccion.locator('[data-slot="card"]')
      await expect(tarjetas).toHaveCount(cuantas)
      await page.addStyleTag({ content: '.tsqd-parent-container { display: none !important; }' })
      // Con los dos menús abiertos, en la laptop van de dos en dos; en la tablet acostada y en el celular, una por renglón.
      for (const [width, porRenglon] of [
        [1280, 2],
        [1024, 1],
        [390, 1],
        [360, 1],
      ]) {
        await page.setViewportSize({ width, height: 800 })
        // La sección y cada tarjeta, por lo que les sobra a la derecha.
        await expect
          .poll(() => seccion.or(tarjetas).evaluateAll(els => els.map(el => el.scrollWidth - el.clientWidth)), { message: `a ${width} px` })
          .toEqual(Array(cuantas + 1).fill(0))
        const arribas = await tarjetas.evaluateAll(els => els.map(el => el.getBoundingClientRect().top))
        expect(arribas.filter(y => y === arribas[0])).toHaveLength(porRenglon)
        for (const bote of await tarjetas.getByRole('button', { name: /^(Eliminar|Remove)$/ }).all())
          await bote.click({ trial: true, timeout: 5_000 })
      }
    })
