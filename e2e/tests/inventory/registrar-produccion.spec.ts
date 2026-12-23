/**
 * hz:ddfcd1d0:D4 · «Registrar producción» en Insumos (respuestas fingidas: prueba el navegador, no el SERVIDOR).
 * Las tres obligatorias de `testing-and-git.md`: registrar y VER la lista cambiar sin recargar, el buscador conserva el foco,
 * y los estados que no son el camino feliz. Dirección A (founder, 7-dic): respuesta perdida ⇒ el formulario se queda y el mismo
 * «Registrar» reenvía la misma clave; otra producción que la pantalla no vio ⇒ «¿Es otra tanda?»; y «Deshacer» en el historial.
 * El SERVIDOR fingido imita sus reglas: repetición por clave antes que el conflicto, y conflicto por la última producción vista.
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

type Corrida = { runId: string; createdAt: string; undoneAt: string | null; items: { rawMaterialId: string; quantity: number }[] }

/** `sinPermiso`: los POST (1, 2, 3…) que el SERVIDOR rechaza con 403 en `checkPermission`, antes de mirar la clave. */
async function setup(page: Page, opts: { perderRespuestas?: number; sinPermiso?: number[] } = {}) {
  const state = {
    stock: { 'c-concha': -2, 'c-bolillo': 0 } as Record<string, number>,
    ultima: { 'c-concha': null, 'c-bolillo': null } as Record<string, string | null>,
    claves: [] as string[],
    posts: 0,
    aplicadas: new Map<string, string>(),
    corridas: [] as Corrida[],
  }
  const nombres: Record<string, string> = { 'c-concha': 'Concha horneada', 'c-bolillo': 'Bolillo horneado' }
  /** Otra pestaña (u otra persona) registra sin que esta pantalla lo vea. */
  const registrar = (rawMaterialId: string, quantity: number) => {
    const runId = `run-${state.corridas.length + 1}`
    state.corridas.unshift({ runId, createdAt: new Date().toISOString(), undoneAt: null, items: [{ rawMaterialId, quantity }] })
    state.stock[rawMaterialId] += quantity
    state.ultima[rawMaterialId] = runId
    return runId
  }
  const describir = (c: Corrida, rawMaterialId: string) => ({
    runId: c.runId,
    quantity: String(c.items.find(i => i.rawMaterialId === rawMaterialId)?.quantity ?? ''),
    createdAt: c.createdAt,
    createdByName: 'Ana López',
    undoneAt: c.undoneAt,
  })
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
      .map(i => {
        const ultima = state.corridas.find(c => c.runId === state.ultima[i.id])
        return {
          id: i.id,
          name: i.name,
          sku: i.sku,
          unit: i.unit,
          currentStock: String(i.currentStock),
          lastProduction: ultima ? describir(ultima, i.id) : null,
        }
      })
    return ok(r, { items, total: items.length, hasMore: false, nextOffset: null })
  })
  await page.route(ruta(/\/inventory\/production\/runs$/), r => {
    const items = state.corridas.map(c => ({
      runId: c.runId,
      createdAt: c.createdAt,
      createdByName: 'Ana López',
      undoneAt: c.undoneAt,
      undoneByName: c.undoneAt ? 'Ana López' : null,
      items: c.items.map(i => ({
        rawMaterialId: i.rawMaterialId,
        name: nombres[i.rawMaterialId],
        unit: 'PIECE',
        quantity: String(i.quantity),
      })),
    }))
    return ok(r, { items, total: items.length, hasMore: false, nextOffset: null })
  })
  await page.route(ruta(/\/inventory\/production\/[^/]+\/undo$/), r => {
    const runId = new URL(r.request().url()).pathname.split('/').at(-2)
    const c = state.corridas.find(x => x.runId === runId)!
    const ya = !!c.undoneAt
    if (!ya) {
      c.undoneAt = new Date().toISOString()
      for (const i of c.items) state.stock[i.rawMaterialId] -= i.quantity
    }
    // Como el SERVIDOR: siempre trae lo que se quitó (o, si ya estaba deshecha, el comprobante de la primera vez).
    const items = c.items.map(i => ({
      rawMaterialId: i.rawMaterialId,
      name: nombres[i.rawMaterialId],
      unit: 'PIECE',
      quantity: i.quantity,
    }))
    return ok(r, { runId, alreadyUndone: ya, undoneAt: c.undoneAt, items })
  })
  await page.route(ruta(/\/inventory\/production$/), r => {
    const body = r.request().postDataJSON() as {
      idempotencyKey: string
      items: { rawMaterialId: string; quantity: number; lastSeenProductionRunId: string | null }[]
    }
    state.posts++
    if (opts.sinPermiso?.includes(state.posts))
      return r.fulfill({
        status: 403,
        contentType: 'application/json',
        body: JSON.stringify({ message: 'No tienes permiso para ajustar el inventario.', code: 'FORBIDDEN' }),
      })
    state.claves.push(body.idempotencyKey)
    let runId = state.aplicadas.get(body.idempotencyKey)
    const replay = !!runId
    if (!runId) {
      const found = body.items
        .filter(i => state.ultima[i.rawMaterialId] !== i.lastSeenProductionRunId)
        .map(i => {
          const ultima = state.corridas.find(c => c.runId === state.ultima[i.rawMaterialId])!
          return {
            rawMaterialId: i.rawMaterialId,
            name: nombres[i.rawMaterialId],
            unit: 'PIECE',
            lastProductionRunId: ultima.runId,
            unseen: [describir(ultima, i.rawMaterialId)],
            moreUnseen: false,
          }
        })
      if (found.length > 0) {
        return r.fulfill({
          status: 409,
          contentType: 'application/json',
          body: JSON.stringify({ message: 'Ya se registró una producción…', code: 'PRODUCTION_NEWER_EXISTS', details: { found } }),
        })
      }
      // Una corrida con todos los renglones.
      runId = `run-${state.corridas.length + 1}`
      state.corridas.unshift({ runId, createdAt: new Date().toISOString(), undoneAt: null, items: body.items })
      for (const i of body.items) {
        state.stock[i.rawMaterialId] += i.quantity
        state.ultima[i.rawMaterialId] = runId
      }
      state.aplicadas.set(body.idempotencyKey, runId)
    }
    // Se aplica, pero la respuesta se pierde (el caso que obliga a la clave). Son dos: `src/api.ts` repite solo una vez el POST
    // que trae clave, y también esa respuesta se pierde.
    if (state.claves.length <= (opts.perderRespuestas ?? 0)) return r.abort('connectionreset')
    const items = body.items.map(i => ({
      rawMaterialId: i.rawMaterialId,
      quantity: String(i.quantity),
      newStock: String(state.stock[i.rawMaterialId]),
    }))
    return ok(r, { runId, replayed: replay, items }, replay ? 200 : 201)
  })
  await page.goto('/venues/venue-alpha/inventory/raw-materials')
  await expect(page.getByText('Concha horneada').first()).toBeVisible({ timeout: 20_000 })
  return { state, registrar }
}

const fila = (page: Page, nombre: string) => page.getByRole('row').filter({ hasText: nombre })
const abrir = (page: Page) => page.locator('[data-tour="production-register-btn"]').click()
const tocarRegistrar = (page: Page) => page.locator('[data-tour="production-dialog-submit"]').click()

test('registra 40 conchas y la lista de insumos cambia sin recargar; el buscador conserva el foco', async ({ page }) => {
  const { state } = await setup(page)
  await abrir(page)
  const buscador = page.locator('[data-tour="production-dialog-search"]')
  await buscador.fill('conc')
  await expect(buscador).toBeFocused()
  await expect(buscador).toHaveValue('conc')
  await page.getByLabel('Cantidad de Concha horneada').fill('40')
  await expect(page.getByText('SKU C-CONCHA')).toBeVisible()
  // Venía en −2: el resumen dice cuánto queda (Codex código r1 #10).
  await expect(page.locator('[data-tour="production-dialog-summary"]')).toContainText(
    'Concha horneada: 40 pzas (quedarán cerca de 38 pzas)',
  )
  await tocarRegistrar(page)
  await expect(page.getByText('Producción registrada').first()).toBeVisible()
  // 🔴 la prueba es la fila, no el aviso:
  await expect(fila(page, 'Concha horneada')).toContainText('38')
  expect(state.claves).toHaveLength(1)
  // Y al volver a abrir, la última producción está junto al campo.
  await abrir(page)
  await expect(page.getByText(/Última producción: 40 pzas/)).toBeVisible()
})

test('respuesta perdida: el formulario se queda y «Registrar» otra vez manda la MISMA clave sin sumar dos veces', async ({ page }) => {
  const { state } = await setup(page, { perderRespuestas: 2 })
  await abrir(page)
  await page.getByLabel('Cantidad de Concha horneada').fill('40')
  await tocarRegistrar(page)
  await expect(page.getByText('No sabemos si se registró. Toca «Registrar» otra vez: no se suma dos veces.').first()).toBeVisible()
  await expect(page.getByLabel('Cantidad de Concha horneada')).toHaveValue('40')
  await tocarRegistrar(page)
  await expect(page.getByText('Esta producción ya estaba registrada; no se sumó otra vez.').first()).toBeVisible()
  expect(new Set(state.claves).size).toBe(1)
  expect(state.stock['c-concha']).toBe(38)
  await expect(fila(page, 'Concha horneada')).toContainText('38')
})

test('Codex confirmación #1: respuesta perdida y luego un 403 (antes de mirar la clave): con permiso, la MISMA clave dice «ya estaba»', async ({
  page,
}) => {
  const { state } = await setup(page, { perderRespuestas: 2, sinPermiso: [3] })
  await abrir(page)
  await page.getByLabel('Cantidad de Concha horneada').fill('40')
  await tocarRegistrar(page)
  await expect(page.getByText('No sabemos si se registró. Toca «Registrar» otra vez: no se suma dos veces.').first()).toBeVisible()
  await tocarRegistrar(page)
  await expect(page.getByText('No tienes permiso para ajustar el inventario.').first()).toBeVisible()
  await expect(page.getByLabel('Cantidad de Concha horneada')).toHaveValue('40')
  // El DUEÑO le regresa el permiso y el PANADERO vuelve a tocar «Registrar».
  await tocarRegistrar(page)
  await expect(page.getByText('Esta producción ya estaba registrada; no se sumó otra vez.').first()).toBeVisible()
  expect(new Set(state.claves).size).toBe(1)
  expect(state.stock['c-concha']).toBe(38)
})

test('otra pestaña ya registró: pregunta «¿Es otra tanda?»; «No» no suma y «Sí» suma una vez', async ({ page }) => {
  const { state, registrar } = await setup(page)
  await abrir(page)
  await page.getByLabel('Cantidad de Concha horneada').fill('40')
  registrar('c-concha', 40) // la otra pestaña, sin que esta pantalla lo vea
  await tocarRegistrar(page)
  const pregunta = page.getByRole('alertdialog')
  await expect(pregunta).toContainText('¿Es otra tanda?')
  await expect(pregunta).toContainText('Concha horneada: 40 pzas')
  await pregunta.getByRole('button', { name: 'No', exact: true }).click()
  await expect(page.getByText('No se registró nada.').first()).toBeVisible()
  expect(state.stock['c-concha']).toBe(38)

  await tocarRegistrar(page)
  await page.getByRole('alertdialog').getByRole('button', { name: 'Sí, registrar otra' }).click()
  await expect(page.getByText('Producción registrada').first()).toBeVisible()
  expect(state.stock['c-concha']).toBe(78)
  await expect(fila(page, 'Concha horneada')).toContainText('78')
})

test('«Deshacer» en el historial: confirma, quita lo producido y la lista cambia sin recargar', async ({ page }) => {
  const { state, registrar } = await setup(page)
  registrar('c-concha', 40)
  await abrir(page)
  const historial = page.getByTestId('production-runs')
  await expect(historial).toContainText('Concha horneada: 40 pzas')
  await historial.getByRole('button', { name: 'Deshacer' }).click()
  const confirmar = page.getByRole('alertdialog')
  await expect(confirmar).toContainText('puede quedar en negativo')
  await confirmar.getByRole('button', { name: 'Sí, deshacer' }).click()
  await expect(page.getByText('Producción deshecha').first()).toBeVisible()
  await expect(historial).toContainText('Deshecha por Ana López')
  await expect(historial.getByRole('button', { name: 'Deshacer' })).toHaveCount(0)
  expect(state.stock['c-concha']).toBe(-2)
  await page.getByRole('button', { name: 'Cerrar', exact: true }).click()
  await expect(fila(page, 'Concha horneada')).toContainText('-2')
})
