/**
 * hz:5e629f81:D4 · Surtir a una tienda en cajas, con área, importe y remisión (respuestas fingidas: prueba el navegador, no el SERVIDOR).
 * La obligatoria de `testing-and-git.md`: escribir y VER el resultado sin recargar, en el detalle y en la lista.
 */
import { test, expect, type Page, type Route } from '@playwright/test'
import { setupApiMocks } from '../../fixtures/api-mocks'
import { createMockVenue, StaffRole } from '../../fixtures/mock-data'

const permissions = ['inventory:read', 'inventory:update', 'inventory-transfers:read', 'inventory-transfers:request', 'inventory-transfers:dispatch']
const ALMACEN = createMockVenue({ id: 'venue-almacen', slug: 'venue-almacen', name: 'Almacén', permissions })
const TIENDA = createMockVenue({ id: 'venue-tienda', slug: 'venue-tienda', name: 'Tienda Centro', permissions })
const ok = (route: Route, data: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify({ success: true, data }) })

async function setup(page: Page) {
  const envios: Array<{ url: string; cuerpo: any }> = []
  let traslado: any = null
  await page.addInitScript(() => {
    localStorage.setItem('lang', 'es')
    document.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style')
      style.textContent = '.tsqd-parent-container { display: none !important; }'
      document.head.appendChild(style)
    })
  })
  await setupApiMocks(page, {
    userRole: StaffRole.OWNER,
    venues: [ALMACEN, TIENDA],
    planState: { hasPlan: true, state: 'active', planTier: 'PREMIUM', grandfathered: false },
  })
  const ruta = (re: RegExp) => (url: URL) => url.pathname.startsWith('/api/v1/dashboard/venues/') && re.test(url.pathname)
  // Sin esto, el recorrido de bienvenida de inventario se abre solo y tapa los botones.
  await page.route(ruta(/\/onboarding-state$/), r =>
    ok(r, { 'inventory-checklist': { dismissed: true, collapsed: true, steps: {} }, 'inventory-welcome-auto-launched': true }),
  )
  const insumo = (id: string) => ({ id, name: 'Huevo', sku: id.toUpperCase(), unit: 'KILOGRAM', currentStock: 200, active: true })
  await page.route(ruta(/venue-almacen\/inventory\/raw-materials$/), r => ok(r, [insumo('huevo-a')]))
  await page.route(ruta(/venue-tienda\/inventory\/raw-materials$/), r => ok(r, [insumo('huevo-t')]))
  await page.route(ruta(/\/raw-materials\/huevo-a\/presentations$/), r =>
    ok(r, [{ id: 'p1', name: 'caja', factorToBase: '21.96', transferPrice: '600.00', isPurchase: false, isDefaultOut: true }]),
  )
  const lugar = (v: typeof ALMACEN, operationalRole: string) => ({ id: v.id, name: v.name, operationalRole })
  await page.route(ruta(/\/inter-venue-transfers$/), r => {
    if (r.request().method() === 'GET') {
      const items = traslado ? [{ ...traslado, _count: { items: 1, receipts: 0 } }] : []
      return ok(r, { items, pagination: { page: 1, pageSize: 100, total: items.length, totalPages: 1 } })
    }
    const cuerpo = r.request().postDataJSON()
    envios.push({ url: 'alta', cuerpo })
    const [item] = cuerpo.items
    traslado = {
      id: 't1', version: 1, number: 'TR-E2E-0001', mode: 'PUSH', status: 'APPROVED', organizationId: ALMACEN.organizationId,
      sourceVenueId: ALMACEN.id, destinationVenueId: TIENDA.id, sourceVenue: lugar(ALMACEN, 'CEDIS'), destinationVenue: lugar(TIENDA, 'STORE'),
      externalReference: null, notes: null, requestedByStaffId: 's1', requestedAt: '2026-12-15T10:00:00.000Z', createdAt: '2026-12-15T10:00:00.000Z',
      approvedByStaffId: null, approvedAt: null, rejectedAt: null, rejectionReason: null, cancelledAt: null, cancellationReason: null,
      dispatchedAt: null, completedAt: null, fiscalUuid: null, fiscalReference: null, receipts: [], varianceResolutions: [],
      totalAmount: '1800.00',
      items: [
        {
          id: 'i1', unit: 'KILOGRAM', quantityRequested: '65.88', quantityDispatched: '0', quantityReceived: '0', quantityVarianceResolved: '0',
          presentationName: item.presentationName, presentationFactor: '21.96', presentationQuantityRequested: String(item.presentationQuantity),
          presentationQuantityDispatched: null, presentationQuantityReceived: null, presentationQuantityPending: null,
          unitPrice: '600.00', amount: '1800.00', destinationArea: item.destinationArea, dispatchShortfallReason: null, notes: null, allocations: [],
          sourceRawMaterial: { ...insumo('huevo-a'), name: `Huevo · caja · ${item.destinationArea}`, storageLocation: 'A1-P2' },
          destinationRawMaterial: { ...insumo('huevo-t'), name: `Huevo · caja · ${item.destinationArea}` },
        },
      ],
    }
    return ok(r, traslado, 201)
  })
  await page.route(ruta(/\/inter-venue-transfers\/destination-areas$/), r => ok(r, ['Cocina']))
  await page.route(ruta(/\/inter-venue-transfers\/t1$/), r => ok(r, traslado))
  await page.route(ruta(/\/inter-venue-transfers\/t1\/dispatch$/), r => {
    const cuerpo = r.request().postDataJSON()
    envios.push({ url: 'despacho', cuerpo })
    const salieron = cuerpo.items[0].presentationQuantity
    const base = String(Math.round(salieron * 21.96 * 1000) / 1000)
    traslado = {
      ...traslado, status: 'IN_TRANSIT', version: 2, dispatchedAt: '2026-12-15T11:00:00.000Z', totalAmount: (salieron * 600).toFixed(2),
      items: [{
        ...traslado.items[0], quantityDispatched: base, presentationQuantityDispatched: String(salieron), presentationQuantityPending: String(salieron),
        amount: (salieron * 600).toFixed(2), dispatchShortfallReason: cuerpo.items[0].shortfallReason ?? null,
      }],
    }
    return ok(r, traslado)
  })
  await page.route(ruta(/\/inter-venue-transfers\/t1\/remission$/), r =>
    r.fulfill({ status: 200, contentType: 'application/pdf', body: '%PDF-1.4 remision' }),
  )
  return { envios }
}

test.setTimeout(60_000)

test('arma 3 cajas para un área, salen 2, y el detalle y la lista cambian sin recargar', async ({ page }) => {
  const { envios } = await setup(page)
  await page.goto(`/venues/${ALMACEN.slug}/inventory/inter-venue-transfers`)
  await expect(page.getByText('No hay traslados que coincidan con los filtros.')).toBeVisible()

  await page.locator('[data-tour="inter-venue-transfer-create"]').click()
  const ventana = page.getByRole('dialog')
  const elegir = async (selector: ReturnType<Page['locator']>, opcion: string | RegExp) => {
    await selector.click()
    await page.getByRole('option', { name: opcion }).click()
  }
  await elegir(ventana.getByRole('combobox').nth(0), /Envío del origen/)
  await elegir(ventana.getByRole('combobox').nth(1), 'Tienda Centro')
  const renglon = ventana.locator('[data-tour="inter-venue-transfer-item-1"]')
  await elegir(renglon.getByRole('combobox').nth(0), /Huevo/)
  // El mismo insumo de la tienda queda puesto solo.
  await expect(renglon.getByRole('combobox').nth(1)).toContainText('Huevo')
  await elegir(renglon.locator('[data-tour="inter-venue-transfer-item-1-presentation"]'), /^caja/)
  await renglon.getByLabel('Cantidad (caja)').fill('3')
  await expect(renglon.getByText('= 65.88 kg')).toBeVisible()
  await renglon.locator('[data-tour="inter-venue-transfer-item-1-area"]').fill('Cocina')
  await page.locator('[data-tour="inter-venue-transfer-submit"]').click()

  await expect(page.getByText('TR-E2E-0001').first()).toBeVisible()
  expect(envios[0].cuerpo.items[0]).toMatchObject({
    presentationName: 'caja', presentationQuantity: 3, presentationFactor: 21.96, presentationPrice: 600, destinationArea: 'Cocina',
  })
  expect(envios[0].cuerpo.items[0]).not.toHaveProperty('quantity')
  await expect(page.getByRole('button', { name: 'Descargar remisión' })).toHaveCount(0)

  await page.getByRole('button', { name: 'Despachar' }).click()
  const despacho = page.getByRole('dialog')
  await expect(despacho.getByText('Ubicación: A1-P2')).toBeVisible()
  await despacho.getByLabel('Cantidad (caja)').fill('2')
  await despacho.getByLabel(/Motivo/).fill('Sólo había dos')
  await despacho.getByRole('button', { name: 'Confirmar' }).click()

  // Sin recargar: el detalle dice lo que salió y ya hay remisión.
  await expect(page.getByText('2 caja', { exact: true })).toBeVisible()
  await expect(page.getByText('$1,200.00').first()).toBeVisible()
  expect(envios[1].cuerpo.items).toEqual([{ itemId: 'i1', presentationQuantity: 2, shortfallReason: 'Sólo había dos' }])
  const descarga = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Descargar remisión' }).click()
  expect((await descarga).suggestedFilename()).toBe('remision-TR-E2E-0001.pdf')

  // Y la lista, que se leyó vacía, ya lo trae en tránsito.
  await page.goBack()
  await expect(page.getByRole('row', { name: /TR-E2E-0001/ })).toContainText('En tránsito')
})
