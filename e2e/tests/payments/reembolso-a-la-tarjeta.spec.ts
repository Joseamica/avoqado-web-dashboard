import { expect, test, type Page } from '@playwright/test'
import { setupApiMocks } from '../../fixtures/api-mocks'
import { createMockVenue, StaffRole } from '../../fixtures/mock-data'

/**
 * hz:866db0a4:D5 · Reembolsar un cobro de liga de Stripe desde Pagos: a la tarjeta, en camino y regresado por el banco. Respuestas fingidas con
 * la forma del contrato. Se afirma lo que vive la persona: reembolsó y el detalle y la lista cambiaron sin recargar.
 */
const PAGOS = '/api/v1/dashboard/venues/venue-alpha/payments'
const ahora = () => new Date().toISOString()

const cobro = {
  id: 'pago1',
  venueId: 'venue-alpha',
  orderId: null,
  amount: 1200,
  tipAmount: 0,
  method: 'CREDIT_CARD',
  status: 'COMPLETED',
  type: 'REGULAR',
  source: 'PAYMENT_LINK',
  createdAt: '2026-12-25T18:00:00.000Z',
  processedBy: null,
  last4: '1234',
  ecommerceMerchant: { provider: { code: 'STRIPE_CONNECT' } },
}
const reembolso = { ...cobro, id: 'reembolso1', type: 'REFUND', amount: -500, saleAmount: -500, createdAt: '2026-12-25T19:00:00.000Z' }
const aTarjeta = (status: string, reversal: Record<string, unknown> | null = null) => ({
  id: 'cr1',
  status,
  amount: '500.00',
  reason: 'OTHER',
  note: null,
  stripeRefundId: null,
  refundPaymentId: null,
  feeRefunded: null,
  createdAt: ahora(),
  reversal: reversal && {
    failureReason: null,
    detectedAt: ahora(),
    resolvedMethod: null,
    resolvedAt: null,
    resolvedNote: null,
    ...reversal,
  },
})

async function preparar(page: Page, inicial: ReturnType<typeof aTarjeta>[] = []) {
  const s = { tarjeta: inicial, anotados: [] as (typeof reembolso)[], envios: [] as { url: string; body: any }[], queda: 'RECORDED' }
  await page.addInitScript(() => localStorage.setItem('lang', 'es'))
  await setupApiMocks(page, {
    userRole: StaffRole.OWNER,
    venues: [createMockVenue({ id: 'venue-alpha', slug: 'venue-alpha', permissions: ['payments:read', 'payments:refund'] })],
  })
  await page.route(new RegExp(`${PAGOS}\\?`), r => {
    const data = [...s.anotados, cobro]
    return r.fulfill({ json: { data, meta: { total: data.length, totalPages: 1, page: 1 } } })
  })
  await page.route(new RegExp(`${PAGOS}/pago1$`), r =>
    r.fulfill({ json: { ...cobro, cardRefund: { available: true, last4: '1234', refunds: s.tarjeta } } }),
  )
  await page.route(new RegExp(`${PAGOS}/pago1/receipts$`), r => r.fulfill({ json: [] }))
  await page.route(new RegExp(`${PAGOS}/pago1/refunds$`), r => r.fulfill({ json: { success: true, data: s.anotados } }))
  // El panel de la nota de crédito (otro tema) lee la suya: sin respuesta útil no se pinta.
  await page.route(/\/refunds\/reembolso1\/credit-note$/, r => r.fulfill({ status: 404, json: { message: 'No hay' } }))
  await page.route(new RegExp(`${PAGOS}/pago1/card-refund$`), r => {
    s.envios.push({ url: r.request().url(), body: r.request().postDataJSON() })
    s.tarjeta = [aTarjeta(s.queda)]
    if (s.queda === 'RECORDED') s.anotados = [reembolso]
    return r.fulfill({
      json: { success: true, data: { status: s.queda, cardRefundStatus: s.queda, cardRefundId: 'cr1', refundId: null, replay: false } },
    })
  })
  await page.route(new RegExp(`${PAGOS}/pago1/card-refunds/cr1/resolve$`), r => {
    const body = r.request().postDataJSON()
    s.envios.push({ url: r.request().url(), body })
    s.tarjeta = [aTarjeta('RESOLVED', { resolvedMethod: body.method, resolvedAt: ahora() })]
    return r.fulfill({ json: { success: true, data: {} } })
  })
  await page.goto('/venues/venue-alpha/payments/pago1')
  await page.addStyleTag({ content: '.tsqd-parent-container{display:none!important}' })
  await expect(page.getByText('$1,200.00 pagado')).toBeVisible()
  return s
}

const cajon = (page: Page) => page.getByRole('dialog').first()
async function abrirVentana(page: Page) {
  await cajon(page).locator('button[aria-haspopup="menu"]').last().click()
  await page.getByRole('menuitem', { name: 'Emitir reembolso' }).click()
  const ventana = page.getByRole('dialog', { name: 'Emitir reembolso' })
  await expect(ventana).toBeVisible()
  return ventana
}
async function llenar(page: Page, ventana: ReturnType<Page['getByRole']>) {
  await ventana.getByRole('textbox').fill('500')
  await ventana.getByRole('combobox').click()
  await page.getByRole('option', { name: 'Otro' }).click()
}

for (const [aparato, viewport] of [
  ['computadora', { width: 1280, height: 800 }],
  ['teléfono de 360 px', { width: 360, height: 640 }],
] as const) {
  test.describe(aparato, () => {
    test.use({ viewport })

    test('reembolsar a la tarjeta: el detalle y la lista cambian sin recargar', async ({ page }) => {
      const s = await preparar(page)
      const ventana = await abrirVentana(page)
      const aSuTarjeta = ventana.getByRole('radio', { name: /^A su tarjeta •••• 1234/ })
      await expect(aSuTarjeta).toBeChecked()
      await expect(ventana.getByText('Aquí sólo se anota el reembolso', { exact: false })).toHaveCount(0)

      // «Sólo anotarlo» trae el aviso de siempre; se elige tocando el texto y también con las flechas del teclado.
      await ventana.getByText('Sólo anotarlo: ya se lo devolví de otra forma').click()
      await expect(ventana.getByText('Aquí sólo se anota el reembolso', { exact: false })).toBeVisible()
      await page.keyboard.down('ArrowUp')
      await expect(aSuTarjeta).toBeChecked()
      await page.keyboard.up('ArrowUp')

      await llenar(page, ventana)
      const boton = ventana.getByRole('button', { name: 'Reembolsar $500.00' })
      await expect(boton).toBeInViewport({ ratio: 1 })
      // Nada se sale por los lados.
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
      expect(await ventana.evaluate(v => v.scrollWidth <= v.clientWidth)).toBe(true)
      await page.screenshot({ path: test.info().outputPath('ventana.png') })
      await boton.click()

      await expect(ventana).not.toBeVisible()
      await expect(page.getByText('Reembolsado a la tarjeta', { exact: true }).first()).toBeVisible()
      await expect(cajon(page).getByText('$500.00 reembolsado')).toBeVisible()
      expect(s.envios).toHaveLength(1)
      expect(s.envios[0].body).toMatchObject({ amount: 50000, reason: 'OTHER', devolucionesVistas: [] })
      // 🔴 Lo que lee la lista de Pagos, detrás del detalle, ya trae el reembolso.
      await expect(page.locator('tbody tr')).toHaveCount(2)
    })

    test('ya lo había reembolsado en Stripe: se dice y pasa a «Sólo anotarlo» sin volver a escribir', async ({ page }) => {
      await preparar(page)
      const texto =
        'Ya le reembolsaste $500.00 desde tu cuenta de Stripe y falta anotarlo aquí. Elige «Sólo anotarlo»; no salió dinero otra vez.'
      await page.route(new RegExp(`${PAGOS}/pago1/card-refund$`), r =>
        r.fulfill({ status: 409, json: { success: false, code: 'EXTERNAL_REFUND_DETECTED', message: texto } }),
      )
      const ventana = await abrirVentana(page)
      await llenar(page, ventana)
      await ventana.getByRole('button', { name: 'Reembolsar $500.00' }).click()
      const aviso = ventana.getByRole('alert')
      await expect(aviso).toContainText(texto)
      await page.screenshot({ path: test.info().outputPath('ya-en-stripe.png') })
      await expect(aviso.getByRole('button', { name: 'Sólo anotarlo' })).toBeInViewport({ ratio: 1 })
      await expect(ventana.getByRole('button', { name: 'Reembolsar $500.00' })).toBeInViewport({ ratio: 1 })
      await aviso.getByRole('button', { name: 'Sólo anotarlo' }).click()
      await expect(aviso).toHaveCount(0)
      await expect(ventana.getByRole('radio', { name: /^Sólo anotarlo/ })).toBeChecked()
      await expect(ventana.getByRole('button', { name: 'Anotar reembolso de $500.00' })).toBeEnabled()
    })

    test('en camino no deja hacer otro, y al terminar se actualiza solo', async ({ page }) => {
      const s = await preparar(page, [aTarjeta('PENDING')])
      const aviso = page.getByRole('status').filter({ hasText: 'Reembolso en camino: $500.00' })
      await expect(aviso).toContainText('No se lo des por otro lado: le llegaría dos veces.')
      await page.screenshot({ path: test.info().outputPath('en-camino.png') })
      await cajon(page).locator('button[aria-haspopup="menu"]').last().click()
      const emitir = page.getByRole('menuitem', { name: 'Emitir reembolso' })
      await expect(emitir).toBeDisabled()
      s.tarjeta = [aTarjeta('RECORDED')]
      s.anotados = [reembolso]
      // Con el menú abierto lo de atrás no cuenta por su papel: se busca por texto.
      await expect(page.getByText('$500.00 reembolsado')).toBeVisible()
      await expect(page.getByText('Reembolso en camino: $500.00')).toHaveCount(0)
      await expect(emitir).toBeEnabled()
    })

    test('el banco lo regresó: se registra por transferencia antes de darle el dinero', async ({ page }) => {
      const s = await preparar(page, [aTarjeta('REVERSED', {})])
      const aviso = page.getByRole('alert').filter({ hasText: 'El banco regresó el reembolso de $500.00' })
      await expect(aviso.getByRole('button', { name: 'Ya lo hice en mi Stripe' })).toBeInViewport({ ratio: 1 })
      await page.screenshot({ path: test.info().outputPath('regresado.png') })
      await aviso.getByRole('button', { name: 'Transferencia' }).click()
      await expect(aviso).toContainText('Antes de transferirle: ¿registras que le devuelves $500.00 por transferencia? No se puede deshacer.')
      await aviso.getByRole('button', { name: 'Sí, registrar' }).click()
      await expect(page.getByText('Registrado: ahora sí, transfiérele $500.00 al cliente', { exact: true })).toBeVisible()
      await expect(page.getByText('El banco regresó el reembolso de $500.00 y se lo devolviste por transferencia.')).toBeVisible()
      await expect(aviso).toHaveCount(0)
      expect(s.envios.map(e => e.body)).toEqual([{ method: 'BANK_TRANSFER' }])
    })
  })
}
