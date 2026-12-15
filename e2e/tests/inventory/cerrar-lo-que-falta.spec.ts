/**
 * hz:5e629f81:D1 · «Cerrar lo que falta» en la ficha de una orden de compra (respuestas fingidas: prueba el navegador, no el
 * SERVIDOR). La obligatoria de `testing-and-git.md`, «escribir y VER el resultado»: cerrar y ver, SIN recargar, que la ficha dice
 * «Recibida» y «pediste 10 (1 cerrado)», y que su factura pasó de «Entrega parcial» a «Cuadra» (Codex r4 #7).
 */
import { test, expect, type Route } from '@playwright/test'
import { setupApiMocks } from '../../fixtures/api-mocks'
import { createMockVenue, StaffRole } from '../../fixtures/mock-data'

const VENUE = createMockVenue({
  id: 'venue-alpha',
  slug: 'venue-alpha',
  name: 'Panadería Alpha',
  permissions: ['inventory:read', 'inventory:create', 'inventory:update', 'menu:read'],
})
const ok = (route: Route, data: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify({ success: true, data }) })

const renglon = (id: string, name: string, extra: Record<string, unknown>) => ({
  id,
  purchaseOrderId: 'po-1',
  rawMaterialId: `rm-${id}`,
  productId: null,
  unit: 'KILOGRAM',
  presentationName: null,
  receivedNotes: null,
  quantityOrderedOriginal: null,
  rawMaterial: { id: `rm-${id}`, name, sku: id.toUpperCase(), unit: 'KILOGRAM' },
  ...extra,
})
const ordenParcial = {
  id: 'po-1',
  venueId: VENUE.id,
  supplierId: 'sup-1',
  orderNumber: 'OC-0042',
  status: 'PARTIAL',
  orderDate: '2026-12-10T12:00:00.000Z',
  createdById: 'staff-1',
  createdAt: '2026-12-10T12:00:00.000Z',
  updatedAt: '2026-12-14T10:00:00.000Z',
  subtotal: '440',
  taxRate: 0.16,
  taxAmount: '70.4',
  commissionRate: 0,
  commission: '0',
  total: '510.4',
  supplier: { id: 'sup-1', name: 'Harinas del Centro' },
  items: [
    renglon('harina', 'Harina', { quantityOrdered: '10', quantityReceived: '9', unitPrice: '34', total: '340', receiveStatus: 'RECEIVED' }),
    renglon('azucar', 'Azúcar', { quantityOrdered: '5', quantityReceived: '0', unitPrice: '20', total: '100', receiveStatus: 'PENDING' }),
  ],
}
const ordenCerrada = {
  ...ordenParcial,
  status: 'RECEIVED',
  updatedAt: '2026-12-14T10:05:00.000Z',
  subtotal: '306',
  taxAmount: '48.96',
  total: '354.96',
  items: [
    { ...ordenParcial.items[0], quantityOrdered: '9', quantityOrderedOriginal: '10', total: '306' },
    { ...ordenParcial.items[1], quantityOrdered: '0', quantityOrderedOriginal: '5', total: '0', receiveStatus: 'NOT_PROCESSED' },
  ],
}
// La factura del proveedor (CFDI) ya ligada: cobra lo que llegó ($354.96). Antes del cierre, la orden decía $510.40.
const factura = (cerrada: boolean) => ({
  id: 'inv-1',
  purchaseOrderId: 'po-1',
  supplier: { id: 'sup-1', name: 'Harinas del Centro' },
  purchaseOrder: { id: 'po-1', orderNumber: 'OC-0042', status: cerrada ? 'RECEIVED' : 'PARTIAL' },
  inventoryPreparedAt: null,
  inventoryReceivedAt: null,
  uuid: '6f2b1c9e-0000-4000-8000-000000000042',
  serie: 'A',
  folio: '981',
  emisorRfc: 'HCE010101AB1',
  emisorNombre: 'Harinas del Centro',
  fechaEmision: '2026-12-12T12:00:00.000Z',
  subtotalCents: 30600,
  ivaCents: 4896,
  totalCents: 35496,
  xmlUrl: null,
  matchStatus: cerrada ? 'MATCHED' : 'PARTIAL',
  matchNotes: cerrada ? null : { accumulatedInvoicedCents: 35496, orderTotalCents: 51040 },
  createdAt: '2026-12-12T12:00:00.000Z',
  _count: { lines: 0 },
  lines: [],
})

const vistaPrevia = {
  version: ordenParcial.updatedAt,
  itemIds: ['azucar', 'harina'],
  renglones: [
    {
      id: 'harina',
      nombre: 'Harina',
      unidad: 'kg',
      tipo: 'pendiente',
      receiveStatus: 'RECEIVED',
      pedido: 10,
      recibido: 9,
      cerrado: 1,
      original: 10,
      importeAntes: 340,
      importeDespues: 306,
    },
    {
      id: 'azucar',
      nombre: 'Azúcar',
      unidad: 'kg',
      tipo: 'pendiente',
      receiveStatus: 'NOT_PROCESSED',
      pedido: 5,
      recibido: 0,
      cerrado: 5,
      original: 5,
      importeAntes: 100,
      importeDespues: 0,
    },
  ],
  totalAntes: 510.4,
  totalDespues: 354.96,
  subtotalDespues: 306,
  impuestoDespues: 48.96,
}

test('cerrar lo que falta: la ficha dice «Recibida» y «pediste 10 (1 cerrado)» sin recargar', async ({ page }) => {
  const estado = { cerrada: false, lecturas: 0, facturas: 0, cierres: [] as Record<string, unknown>[] }
  await page.addInitScript(() => {
    localStorage.setItem('lang', 'es')
    // El panel de TanStack del modo desarrollo tapa los botones (igual que en registrar-produccion.spec.ts).
    document.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style')
      style.textContent = '.tsqd-parent-container { display: none !important; }'
      document.head.appendChild(style)
    })
  })
  await setupApiMocks(page, {
    userRole: StaffRole.OWNER,
    venues: [VENUE],
    planState: { hasPlan: true, state: 'active', planTier: 'PREMIUM', grandfathered: false },
  })
  const ruta = (re: RegExp) => (url: URL) => url.pathname.startsWith('/api/v1/dashboard/venues/') && re.test(url.pathname)
  await page.route(ruta(/\/onboarding-state$/), r =>
    ok(r, { 'inventory-checklist': { dismissed: true, collapsed: true, steps: {} }, 'inventory-welcome-auto-launched': true }),
  )
  await page.route(ruta(/\/inventory\/purchase-orders\/po-1$/), r => {
    estado.lecturas++
    return ok(r, estado.cerrada ? ordenCerrada : ordenParcial)
  })
  await page.route(ruta(/\/inventory\/purchase-orders\/po-1\/invoices$/), r => {
    estado.facturas++
    return ok(r, [factura(estado.cerrada)])
  })
  await page.route(ruta(/\/inventory\/purchase-orders\/po-1\/close-remaining$/), r => {
    const cuerpo = r.request().postDataJSON() as Record<string, unknown>
    if (cuerpo.dryRun) return ok(r, { vistaPrevia })
    estado.cierres.push(cuerpo)
    estado.cerrada = true
    return ok(r, ordenCerrada)
  })

  await page.goto('/venues/venue-alpha/inventory/purchase-orders/po-1')
  await expect(page.getByText('Recibida Parcialmente')).toBeVisible()
  await expect(page.getByText('Harina', { exact: true }).first()).toBeVisible()
  await expect(page.getByText('Entrega parcial', { exact: true })).toBeVisible()
  const lecturasAntes = estado.lecturas
  const facturasAntes = estado.facturas

  // El «…» de la orden va junto a «Guardar» (el primer menú de la página es el del usuario).
  await page.getByRole('button', { name: 'Guardar' }).locator('xpath=following-sibling::button[@aria-haspopup="menu"]').click()
  await page.getByRole('menuitem', { name: 'Cerrar lo que falta' }).click()
  const ventana = page.getByRole('dialog')
  await expect(ventana.getByText('Total de la orden: $510.40 → $354.96')).toBeVisible()
  await expect(ventana.getByText('Harina · llegaron 9 de 10 kg · se cierra 1 kg · −$34.00')).toBeVisible()
  await ventana.getByRole('button', { name: 'Cerrar lo que falta' }).click()

  await expect(page.getByText('Listo: la orden quedó en $354.96.', { exact: true })).toBeVisible()
  await expect(ventana).toBeHidden()
  // 🔴 la prueba es la ficha, no el aviso: sin recargar ya dice lo que guardó el SERVIDOR.
  await expect(page.getByText('Recibida', { exact: true })).toBeVisible()
  await expect(page.getByText('pediste 10 (1 cerrado)')).toBeVisible()
  await expect(page.getByText('pediste 5 (5 cerrado)')).toBeVisible()
  await expect(page.getByText('Cuadra', { exact: true })).toBeVisible()
  await expect(page.getByText('Entrega parcial', { exact: true })).toBeHidden()
  expect(estado.lecturas).toBeGreaterThan(lecturasAntes)
  expect(estado.facturas).toBeGreaterThan(facturasAntes)
  expect(estado.cierres).toHaveLength(1)
  expect(estado.cierres[0]).toMatchObject({ itemIds: ['azucar', 'harina'], version: ordenParcial.updatedAt })
})
