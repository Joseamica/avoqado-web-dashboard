/**
 * hz:ddfcd1d0:D4 · «Registrar producción» en Insumos (respuestas fingidas: prueba el navegador, no el SERVIDOR).
 * Las tres obligatorias de `testing-and-git.md`: registrar y VER la lista cambiar sin recargar, el buscador conserva el foco,
 * y los estados que no son el camino feliz (respuesta perdida ⇒ aviso con «Confirmar ahora», que reenvía la misma clave).
 */
import { test, expect, type Page, type Route } from '@playwright/test'
import { setupApiMocks } from '../../fixtures/api-mocks'
import { createMockVenue, StaffRole } from '../../fixtures/mock-data'

const VENUE = createMockVenue({
  id: 'venue-alpha',
  slug: 'venue-alpha',
  name: 'Panadería Alpha',
  permissions: ['inventory:read', 'inventory:create', 'inventory:update', 'inventory:adjust', 'menu:read'],
})
const ok = (route: Route, data: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify({ success: true, data }) })

function insumo(id: string, name: string, stock: number) {
  return {
    id,
    venueId: VENUE.id,
    name,
    sku: id.toUpperCase(),
    category: 'OTHER',
    unit: 'PIECE',
    currentStock: stock,
    minimumStock: 0,
    reorderPoint: 0,
    costPerUnit: 0,
    avgCostPerUnit: 0,
    perishable: false,
    notifyOnLowStock: false,
    producedInHouse: true,
    active: true,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    recipeLines: [],
    _count: { recipeLines: 1 },
  }
}

async function setup(page: Page, opts: { perderRespuestas?: number } = {}) {
  const state = {
    stock: { 'c-concha': -2, 'c-bolillo': 0 } as Record<string, number>,
    claves: [] as string[],
    aplicadas: new Set<string>(),
  }
  await page.addInitScript(() => {
    localStorage.setItem('lang', 'es')
    // El panel de TanStack del modo desarrollo tapa los botones (igual que en product-wizard-simple.spec.ts).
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
  // Sin esto, el recorrido de bienvenida de inventario se abre solo y tapa los botones.
  await page.route(ruta(/\/onboarding-state$/), r =>
    ok(r, { 'inventory-checklist': { dismissed: true, collapsed: true, steps: {} }, 'inventory-welcome-auto-launched': true }),
  )
  const lista = () => [
    insumo('c-concha', 'Concha horneada', state.stock['c-concha']),
    insumo('c-bolillo', 'Bolillo horneado', state.stock['c-bolillo']),
  ]
  await page.route(ruta(/\/inventory\/raw-materials$/), r => ok(r, lista()))
  await page.route(ruta(/\/inventory\/purchase-orders$/), r => ok(r, []))
  await page.route(ruta(/\/inventory\/production\/raw-materials$/), r => {
    const search = new URL(r.request().url()).searchParams.get('search') ?? ''
    const items = lista()
      .filter(i => i.name.toLowerCase().includes(search.toLowerCase()))
      .map(i => ({ id: i.id, name: i.name, sku: i.sku, unit: i.unit, currentStock: String(i.currentStock) }))
    return ok(r, { items, total: items.length, hasMore: false, nextOffset: null })
  })
  await page.route(ruta(/\/inventory\/production$/), r => {
    const body = r.request().postDataJSON() as { idempotencyKey: string; items: { rawMaterialId: string; quantity: number }[] }
    state.claves.push(body.idempotencyKey)
    const replay = state.aplicadas.has(body.idempotencyKey)
    if (!replay) {
      state.aplicadas.add(body.idempotencyKey)
      for (const i of body.items) state.stock[i.rawMaterialId] += i.quantity
    }
    // Se aplica, pero la respuesta se pierde (el caso que obliga a la clave). Son dos: `src/api.ts` repite solo una vez el POST
    // que trae clave, y también esa respuesta se pierde.
    if (state.claves.length <= (opts.perderRespuestas ?? 0)) return r.abort('connectionreset')
    return ok(r, { runId: 'run-1', replayed: replay }, replay ? 200 : 201)
  })
  await page.goto('/venues/venue-alpha/inventory/raw-materials')
  await expect(page.getByText('Concha horneada').first()).toBeVisible({ timeout: 20_000 })
  return state
}

const fila = (page: Page, nombre: string) => page.getByRole('row').filter({ hasText: nombre })

test('registra 40 conchas y la lista de insumos cambia sin recargar; el buscador conserva el foco', async ({ page }) => {
  const state = await setup(page)
  await page.locator('[data-tour="production-register-btn"]').click()
  const buscador = page.locator('[data-tour="production-dialog-search"]')
  await buscador.fill('conc')
  await expect(buscador).toBeFocused()
  await expect(buscador).toHaveValue('conc')
  await page.getByLabel('Cantidad de Concha horneada').fill('40')
  await expect(page.getByText('SKU C-CONCHA')).toBeVisible()
  // Venía en −2: el resumen dice cuánto queda (Codex código r1 #10).
  await expect(page.locator('[data-tour="production-dialog-summary"]')).toContainText('Concha horneada: 40 pzas (quedarán cerca de 38 pzas)')
  await page.locator('[data-tour="production-dialog-submit"]').click()
  await expect(page.getByText('Producción registrada').first()).toBeVisible()
  // 🔴 la prueba es la fila, no el aviso:
  await expect(fila(page, 'Concha horneada')).toContainText('38')
  expect(state.claves).toHaveLength(1)
})

test('respuesta perdida: aviso «no se confirmó» y «Confirmar ahora» reenvía la MISMA clave sin sumar dos veces', async ({ page }) => {
  const state = await setup(page, { perderRespuestas: 2 })
  await page.locator('[data-tour="production-register-btn"]').click()
  await page.getByLabel('Cantidad de Concha horneada').fill('40')
  await page.locator('[data-tour="production-dialog-submit"]').click()
  // En duda, el diálogo se cierra y el aviso queda en la página (dentro del diálogo también sale, mientras está abierto).
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const aviso = page.locator('[data-tour="production-in-doubt"]')
  await expect(aviso).toContainText('no se confirmó')
  // Recargar la página no lo pierde.
  await page.reload()
  await expect(aviso).toContainText('no se confirmó')
  await page.getByRole('button', { name: 'Confirmar ahora' }).click()
  await expect(page.getByText('Esta producción ya estaba registrada; no se sumó otra vez.').first()).toBeVisible()
  await expect(aviso).toHaveCount(0)
  expect(new Set(state.claves).size).toBe(1)
  expect(state.stock['c-concha']).toBe(38)
  await expect(fila(page, 'Concha horneada')).toContainText('38')
})
