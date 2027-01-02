/**
 * E2E de «Encargos», de punta a punta y sin backend: prenderlo en Configuración → cotizar → mandar → aprobar por el cliente → moverlo hasta «Listo» y regresarlo.
 * Y su dinero: abonar → corregir → entregar debiendo → cobrar; y cancelar regresando una parte.
 * Un SERVIDOR chico con estado contesta por `page.route()`: lo que se ve en cada paso sólo puede salir de haberlo guardado y vuelto a leer.
 * Las rutas se registran DESPUÉS de setupApiMocks (LIFO).
 */
import { expect, test, type Page, type Route } from '@playwright/test'

import { setupApiMocks } from '../../fixtures/api-mocks'
import { VENUE_ALPHA } from '../../fixtures/mock-data'
import { fichaConDinero } from '../../../src/pages/WorkOrders/__fixtures__/fichaConDinero'
import type {
  AjustesInput,
  AjustesVista,
  ColumnaDelTablero,
  CrearInput,
  FichaVista,
  ListaVista,
  MovimientoVista,
  Plantilla,
} from '../../../src/types/workOrder'

test.setTimeout(90_000)

const VENUE = {
  ...VENUE_ALPHA,
  permissions: [
    ...VENUE_ALPHA.permissions,
    'work-orders:read',
    'work-orders:manage',
    'work-orders:view-costs',
    'work-orders:configure',
    'work-orders:collect',
    'work-orders:refund',
    'work-orders:credit',
    'customers:read',
  ],
}
const PRO_PLAN = { hasPlan: true, state: 'active', planTier: 'PRO', grandfathered: false } as const
const CLIENTE = { id: 'c1', firstName: 'Cliente', lastName: 'Uno', email: 'uno@example.test', phone: '+525500000001', active: true }
const LIGA = 'https://pay.example.test/encargo/abc'
const PLANTILLA: Plantilla = {
  key: 'general',
  itemNoun: 'pieza',
  fields: [{ label: 'Medidas', visibleToCustomer: true }],
  stages: ['Por empezar', 'En proceso'],
}

/** Lo que hace el SERVIDOR con un solo encargo de una pieza. */
function servidor() {
  let ajustes: AjustesVista = {
    configured: false,
    enabled: false,
    hasLive: false,
    version: 0,
    preset: 'general',
    itemNoun: PLANTILLA.itemNoun,
    depositPercent: 50,
    markupPercent: 30,
    validityDays: 7,
    ivaTratamiento: 'IVA_16',
    terms: null,
    howToPay: null,
    contactPhone: null,
    satProductKey: null,
    satUnitKey: null,
    fields: [],
    stages: [],
    presets: [PLANTILLA],
  }
  let ficha: FichaVista | null = null
  const hechas: string[] = []

  const vigente = (f: FichaVista) => (f.agreed ?? f.pending ?? f.draft)!
  const columnaDe = (f: FichaVista) => (f.status === 'QUOTED' ? 'quoted' : f.items[0].ready ? 'ready' : f.items[0].stageId)
  const comun = (f: FichaVista) => ({
    folio: f.folio,
    customerName: f.customer.name,
    title: vigente(f).pieces[0].title,
    pieces: 1,
    promisedOn: f.promisedOn,
    promisedTime: f.promisedTime,
    changePending: false,
    when: null,
  })
  const columna = (key: string, name: string | null): ColumnaDelTablero => {
    const cards =
      ficha && columnaDe(ficha) === key
        ? [{ ...comun(ficha), workOrderId: ficha.id, itemId: key === 'quoted' ? null : 'i1', stageName: null }]
        : []
    return { key, name, total: cards.length, cards }
  }
  const lista = (): ListaVista => ({
    items: ficha
      ? [
          {
            ...comun(ficha),
            id: ficha.id,
            status: ficha.status,
            ready: Number(columnaDe(ficha) === 'ready'),
            total: vigente(ficha).total,
            createdAt: ficha.createdAt,
          },
        ]
      : [],
    total: Number(!!ficha),
    page: 1,
    pageSize: 20,
    counts: { today: 0, tomorrow: 0, overdue: 0 },
  })
  const crear = ({ customerId, draft }: CrearInput): FichaVista => {
    const [pieza] = draft.pieces
    const lines = pieza.lines.map(l => ({ satProductKey: null, satUnitKey: null, ...l, amount: l.quantity * l.unitPrice }))
    const total = lines.reduce((suma, l) => suma + l.amount, 0)
    return {
      id: 'e1',
      folio: 'E-0001',
      status: 'QUOTED',
      version: 1,
      createdAt: new Date().toISOString(),
      customer: { id: customerId, name: 'Cliente Uno', phone: CLIENTE.phone },
      seller: null,
      ivaTratamiento: draft.ivaTratamiento,
      promisedOn: draft.promisedOn,
      promisedTime: draft.promisedTime,
      link: null,
      agreed: null,
      pending: null,
      draft: {
        ...draft,
        number: 1,
        state: 'DRAFT',
        expired: false,
        total,
        sentAt: null,
        acceptedAt: null,
        acceptedVia: null,
        acceptedByName: null,
        pieces: [{ itemId: 'i1', title: pieza.title, fields: [], photoIds: [], lines, total }],
      },
      items: [],
      photos: [],
      cancelledAt: null,
      cancelReason: null,
    }
  }

  return {
    hechas,
    contestar(que: string, body: unknown): unknown {
      if (body) hechas.push(que)
      if (que === 'GET settings') return { available: true, ...ajustes, hasLive: !!ficha }
      if (que === 'PUT settings') {
        const { enabled, fields, stages } = body as AjustesInput
        ajustes = {
          ...ajustes,
          enabled,
          configured: true,
          version: ajustes.version + 1,
          fields: fields.map((f, i) => ({ ...f, key: f.key ?? `dato${i}` })),
          stages: stages.map(({ name }, position) => ({ id: `s${position + 1}`, name, position, pieces: 0 })),
        }
        return { available: true, ...ajustes }
      }
      if (que === 'GET cash-registers') return { open: [], usesCash: false }
      if (que === 'GET ') return lista()
      if (que === 'GET board')
        return {
          columns: [columna('quoted', null), ...ajustes.stages.map(e => columna(e.id, e.name)), columna('ready', null)],
          pageSize: 25,
        }
      if (que === 'GET e1/history') return { events: [], total: 0 }
      if (que === 'POST ') return (ficha = crear(body as CrearInput))

      if (!ficha) throw new Error(`Todavía no hay encargo: «${que}»`)
      const ahora = new Date().toISOString()
      const version = ficha.version + 1
      if (que === 'GET e1') return ficha
      if (que === 'POST e1/send')
        return (ficha = { ...ficha, version, link: LIGA, pending: { ...ficha.draft!, state: 'SENT', sentAt: ahora }, draft: null })
      if (que === 'POST e1/approve')
        return (ficha = {
          ...ficha,
          version,
          status: 'ACCEPTED',
          agreed: { ...ficha.pending!, state: 'ACCEPTED', acceptedAt: ahora, acceptedVia: 'STAFF' },
          pending: null,
          items: [{ id: 'i1', title: vigente(ficha).pieces[0].title, stageId: ajustes.stages[0].id, ready: false }],
        })
      if (que === 'POST e1/items/i1/move') {
        const { to } = body as { to: string }
        const [pieza] = ficha.items
        return (ficha = { ...ficha, items: [to === 'ready' ? { ...pieza, ready: true } : { ...pieza, stageId: to, ready: false }] })
      }
      throw new Error(`El e2e no esperaba «${que}»`)
    },
  }
}

async function preparar(page: Page) {
  const srv = servidor()
  await setupApiMocks(page, { venues: [VENUE], planState: PRO_PLAN })
  await page.addInitScript(() => {
    window.localStorage.setItem('lang', 'es')
    // El panel de TanStack Query DevTools tapa la parte baja de la página.
    document.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style')
      style.textContent = '.tsqd-parent-container{display:none!important}'
      document.head.appendChild(style)
    })
  })
  await page.route('**/api/v1/dashboard/venues/venue-alpha/customers?*', (route: Route) =>
    route.fulfill({
      json: {
        data: [CLIENTE],
        meta: { totalCount: 1, currentPage: 1, pageSize: 20, totalPages: 1, hasNextPage: false, hasPrevPage: false },
      },
    }),
  )
  await page.route(/\/api\/v1\/dashboard\/venues\/venue-alpha\/work-orders(\/|\?|$)/, (route: Route) => {
    const pedido = route.request()
    const que = new URL(pedido.url()).pathname.split('/work-orders')[1].replace(/^\//, '')
    return route.fulfill({ json: srv.contestar(`${pedido.method()} ${que}`, pedido.method() === 'GET' ? null : pedido.postDataJSON()) })
  })
  return srv
}

/** La página no se recorre de lado: lo que no cabe se desplaza dentro del tablero. */
const cabe = (page: Page) => expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)

for (const ancho of [1280, 375]) {
  test(`de prenderlo a «Listo», a ${ancho} px`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: ancho === 375 ? 740 : 900 })
    const srv = await preparar(page)
    const enTelefono = ancho === 375

    // 1. Configuración: apagado todavía no se crea; se prende y se guarda.
    await page.goto('/venues/venue-alpha/settings/work-orders')
    await expect(page.getByRole('switch', { name: 'Usar Encargos en esta sucursal' })).toBeVisible({ timeout: 45_000 })
    await page.getByRole('switch', { name: 'Usar Encargos en esta sucursal' }).click()
    await page.getByRole('button', { name: 'Guardar', exact: true }).click()
    await expect(page.getByText('Ajustes guardados').first()).toBeVisible()

    // 2. Cotizar el primero.
    await page.goto('/venues/venue-alpha/work-orders')
    await expect(page.getByText('Aún no tienes encargos')).toBeVisible()
    await cabe(page)
    await page.getByRole('button', { name: 'Nuevo encargo' }).first().click()
    await page.getByRole('button', { name: /Cliente Uno/ }).click()
    await page.getByLabel('¿Qué es?').fill('Mesa de centro')
    await page.getByLabel('Concepto').first().fill('Hechura')
    await page.getByLabel('Precio', { exact: true }).fill('1000')
    await page.getByRole('button', { name: 'Guardar y mandar' }).click()

    // 3. Se guardó y se mandó: abre su ficha con la liga lista para pasársela al cliente.
    await expect(page).toHaveURL(/\/work-orders\/e1$/)
    await expect(page.getByRole('link', { name: 'Abrir WhatsApp' })).toBeVisible()
    await page.keyboard.press('Escape')

    // 4. El cliente dijo que sí.
    await page.getByRole('button', { name: 'Aprobar por el cliente' }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: 'Aprobar por el cliente' }).click()
    await expect(page.getByRole('alertdialog')).toBeHidden()

    // 5. La lista lo tiene, y el tablero en su primera etapa.
    await page.goto('/venues/venue-alpha/work-orders')
    await expect(page.getByRole('listitem').filter({ hasText: 'E-0001' })).toContainText('Aprobado')
    await expect(page.getByText('Mostrando 1 de 1')).toBeVisible()
    await cabe(page)
    await page.getByRole('tab', { name: 'Tablero' }).click()
    await expect(page).toHaveURL(/#tablero$/)

    const mover = async (de: string, a: string) => {
      if (enTelefono) {
        await page.getByRole('combobox', { name: 'Etapa' }).click()
        await page.getByRole('option', { name: new RegExp(`^${de}\\s*1$`) }).click()
      }
      const columna = page.getByRole('region', { name: de })
      await expect(columna).toContainText('Mesa de centro')
      await cabe(page)
      await columna.getByRole('button', { name: 'Mover a: Mesa de centro' }).click()
      await page.getByRole('menuitem', { name: a }).click()
      await expect(page.getByText(`«Mesa de centro» pasó a «${a}»`).first()).toBeVisible()
      await expect(columna).toContainText('Nada por aquí')
    }
    await mover('Por empezar', 'En proceso')
    await mover('En proceso', 'Listo')

    // 6. Quedó guardado, no sólo pintado.
    await page.goto('/venues/venue-alpha/work-orders#lista')
    await page.reload()
    await expect(page.getByRole('listitem').filter({ hasText: 'E-0001' })).toContainText('Listo')

    // 7. Hay que corregirle algo: regresa desde su ficha.
    await page.getByRole('link', { name: 'E-0001' }).click()
    const avance = page.getByRole('region', { name: 'Avance' })
    await avance.getByRole('button', { name: 'Mover a: Mesa de centro' }).click()
    await page.getByRole('menuitem', { name: 'En proceso' }).click()
    await expect(avance).toContainText('0 de 1 en «Listo»')
    await cabe(page)
    expect(srv.hechas).toEqual([
      'PUT settings',
      'POST ',
      'POST e1/send',
      'POST e1/approve',
      'POST e1/items/i1/move',
      'POST e1/items/i1/move',
      'POST e1/items/i1/move',
    ])
  })
}

// El peor caso de la ventana: teléfono chico, con el teclado abierto, cuatro abonos y el motivo al final.
test('cancelar con cuatro abonos, en 375 × 667: se devuelve uno, se vuelve con el motivo y el botón siempre se alcanza', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 })
  await preparar(page)
  const { conDosAbonos } = fichaConDinero
  const [, enEfectivo] = conDosAbonos.money.movements
  const cuatro = [1, 2, 3, 4].map(n => ({ ...enEfectivo, id: `p${n}`, amount: n * 100, refundable: n * 100 }))
  let ficha: FichaVista = { ...conDosAbonos, money: { ...conDosAbonos.money, received: 1000, movements: cuatro } }
  const mandado: unknown[] = []
  await page.route(/\/api\/v1\/dashboard\/venues\/venue-alpha\/work-orders\/w1/, route => {
    const pedido = route.request()
    const que = pedido.url().split('/w1')[1]
    if (que.startsWith('/history')) return route.fulfill({ json: { events: [], total: 0 } })
    if (pedido.method() === 'POST') {
      const cuerpo = pedido.postDataJSON()
      mandado.push([que, cuerpo.amount ?? cuerpo.keep, cuerpo.reason])
      const { money } = ficha
      ficha =
        que === '/cancel'
          ? { ...ficha, version: ficha.version + 1, status: 'CANCELLED', cancelReason: cuerpo.reason, actions: [] }
          : { ...ficha, money: { ...money!, received: 700, movements: money!.movements.filter(m => m.id !== 'p3') } }
    }
    return route.fulfill({ json: ficha })
  })
  await page.goto('/venues/venue-alpha/work-orders/w1')
  await page.getByRole('button', { name: 'Más acciones', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Cancelar encargo' }).click()

  const ventana = page.getByRole('alertdialog')
  const motivo = ventana.getByLabel('¿Por qué se cancela?')
  await motivo.click()
  // Al tocarlo sube el teclado: la página mide igual y lo que se ve baja a 376.
  await page.evaluate(() => {
    Object.defineProperty(window.visualViewport!, 'height', { configurable: true, get: () => 376 })
    window.visualViewport!.dispatchEvent(new Event('resize'))
  })
  const cancelar = ventana.getByRole('button', { name: /^Cancelar y quedarme/ })
  const abajo = async (que: typeof motivo) => {
    const caja = (await que.boundingBox())!
    return caja.y + caja.height
  }
  await expect.poll(() => abajo(cancelar)).toBeLessThanOrEqual(376)
  await expect.poll(async () => (await cancelar.boundingBox())!.y - (await abajo(motivo))).toBeGreaterThanOrEqual(0)
  await cancelar.click()
  await expect(ventana.getByText('Escribe por qué se cancela.')).toBeInViewport({ ratio: 1 })
  await motivo.fill('Ya no lo quiso')
  expect((await ventana.boundingBox())!.y).toBeGreaterThanOrEqual(0)
  // Los abonos se alcanzan desplazando el cuerpo.
  const tercero = ventana.getByRole('button', { name: /^Devolver: Efectivo, \$300\.00/ })
  await tercero.click()

  await expect(page.getByRole('alertdialog', { name: 'Le regreso dinero' })).toBeVisible()
  await ventana.getByRole('button', { name: 'Todo: $300.00' }).click()
  await ventana.getByRole('radio', { name: 'Transferencia Bancaria' }).click()
  await ventana.locator('[data-tour$="-confirm"]').click()
  await expect(motivo).toHaveValue('Ya no lo quiso')
  await expect(tercero).toHaveCount(0)
  await expect(ventana).toContainText('Se queda el negocio: $700.00')
  await cancelar.click()
  await expect(ventana).toHaveCount(0)
  await expect(page.getByText('Motivo: Ya no lo quiso')).toBeVisible()
  await cabe(page)
  expect(mandado).toEqual([
    ['/payments/p3/refund', 300, undefined],
    ['/cancel', 700, 'Ya no lo quiso'],
  ])
})

type ConDinero = FichaVista & Required<Pick<FichaVista, 'money' | 'actions'>>
/** El dinero de un encargo sin pagarse completo: lo que hace el SERVIDOR con cada petición, y el cuerpo con que llegó. */
async function conSuDinero(page: Page, inicial: ConDinero) {
  let ficha = structuredClone(inicial)
  const hechas: [que: string, cuerpo: Record<string, unknown>][] = []
  const orderId = 'o1'
  const mover = (kind: MovimientoVista['kind'], amount: number, mas: Partial<MovimientoVista> = {}, original?: MovimientoVista) => {
    const { money } = ficha
    const entra = kind === 'PAYMENT' ? amount : -amount
    const remaining = money.remaining - entra
    const nuevo: MovimientoVista = {
      id: `m${money.movements.length + 1}`,
      ...{ kind, amount, tip: 0, method: 'CASH', at: new Date().toISOString(), by: 'Ana', register: null, orderId },
      ...{ manual: kind === 'PAYMENT', correction: false, of: original?.id ?? null, enteredAmount: amount, reopened: kind === 'REFUND' },
      ...{ refundable: kind === 'PAYMENT' ? amount : 0, refundWays: kind === 'PAYMENT' ? ['CASH', 'BANK_TRANSFER'] : [] },
      ...{ correctable: kind === 'PAYMENT' && !original, stillOwedAvailable: false },
      ...mas,
    }
    ficha = {
      ...ficha,
      actions: remaining
        ? ficha.status === 'DELIVERED'
          ? ['COLLECT', 'UNDO_DELIVERY']
          : ['COLLECT', 'DELIVER_OWING', 'CANCEL_WITH_MONEY']
        : [],
      money: {
        ...money,
        ...{ received: money.received + entra, remaining, depositMissing: 0 },
        accounts: [
          {
            orderId,
            folio: ficha.folio,
            additional: false,
            state: remaining ? 'OPEN' : 'PAID',
            total: money.agreed,
            remaining,
            saleOn: null,
          },
        ],
        movements: [
          nuevo,
          ...money.movements.map(m => (m === original && kind === 'REFUND' ? { ...m, refundable: m.refundable - amount } : m)),
        ],
      },
    }
  }
  const hacer = (que: string, c: Record<string, unknown>) => {
    const original = ficha.money.movements.find(m => que.startsWith(`/payments/${m.id}/`))
    const cambia = (mas: Partial<ConDinero>) => (ficha = { ...ficha, version: ficha.version + 1, ...mas })
    if (que === '/payments') return mover('PAYMENT', c.amount as number)
    if (original && que.endsWith('/correct')) {
      mover('PAYMENT', (c.actualAmount as number) - original.enteredAmount, { correction: true }, original)
      const movements = ficha.money.movements.map(m => (m.id === original.id ? { ...m, enteredAmount: c.actualAmount as number } : m))
      return (ficha = { ...ficha, money: { ...ficha.money, movements } })
    }
    if (original && que.endsWith('/refund')) return mover('REFUND', c.amount as number, {}, original)
    if (que === '/deliver')
      return cambia({
        ...{ status: 'DELIVERED', actions: ['COLLECT', 'UNDO_DELIVERY'] },
        money: { ...ficha.money, deliveredAt: new Date().toISOString(), dueOn: c.dueOn as string },
      })
    if (que === '/cancel')
      return cambia({ status: 'CANCELLED', cancelReason: c.reason as string, actions: [], money: { ...ficha.money, remaining: 0 } })
    throw new Error(`El e2e no esperaba «${que}»`)
  }
  await page.route(/\/api\/v1\/dashboard\/venues\/venue-alpha\/work-orders\/w1/, route => {
    const pedido = route.request()
    const que = new URL(pedido.url()).pathname.split('/w1')[1]
    if (que === '/history') return route.fulfill({ json: { events: [], total: 0 } })
    if (pedido.method() === 'POST') {
      const cuerpo = pedido.postDataJSON()
      hechas.push([que, cuerpo])
      hacer(que, cuerpo)
    }
    return route.fulfill({ json: ficha })
  })
  return hechas
}

for (const ancho of [1280, 375]) {
  test.describe(`el dinero, a ${ancho} px`, () => {
    test.use({ viewport: { width: ancho, height: ancho === 375 ? 740 : 900 } })
    /** Sin ella, un reintento lo anotaría dos veces. */
    const moneyKey = expect.any(String)
    const ventana = (page: Page) => page.getByRole('alertdialog')
    const dinero = (page: Page) => page.getByRole('region', { name: 'Dinero' })
    /** Del encabezado o, si no cabe, de «Más acciones». */
    const tocar = async (page: Page, que: string) => {
      const suelto = page.getByRole('button', { name: que, exact: true })
      const mas = page.getByRole('button', { name: 'Más acciones', exact: true })
      await expect(suelto.or(mas).first()).toBeVisible({ timeout: 45_000 })
      if (await suelto.isVisible()) return suelto.click()
      await mas.click()
      await page.getByRole('menuitem', { name: que }).click()
    }
    const confirmar = async (page: Page, que: string) => {
      await ventana(page).getByRole('button', { name: que, exact: true }).click()
      await expect(ventana(page)).toHaveCount(0)
      await cabe(page)
    }

    test('abonar → corregir → entregar debiendo → cobrar', async ({ page }) => {
      await preparar(page)
      const hechas = await conSuDinero(page, fichaConDinero.sinCuenta)
      await page.goto('/venues/venue-alpha/work-orders/w1')

      await tocar(page, 'Anotar abono')
      await ventana(page).getByLabel('¿Cuánto recibiste?').fill('300')
      await ventana(page).getByRole('radio', { name: 'Efectivo' }).click()
      await confirmar(page, 'Anotar abono')
      await expect(dinero(page)).toContainText('Recibido$300.00')
      await expect(dinero(page)).toContainText('Falta$700.00')

      // Eran $500.
      await dinero(page)
        .getByRole('button', { name: /^Más acciones: Efectivo, \$300\.00/ })
        .click()
      await page.getByRole('menuitem', { name: 'Lo anoté mal' }).click()
      await ventana(page).getByLabel('¿Cuánto entró de verdad?').fill('500')
      await confirmar(page, 'Corregir')
      await expect(dinero(page)).toContainText('Recibido$500.00')
      await expect(dinero(page).getByRole('listitem').first()).toContainText('Corrección · Efectivo$200.00')

      await tocar(page, 'Entregar')
      const dueOn = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10)
      await ventana(page).getByLabel('¿Qué día te lo paga?').fill(dueOn)
      await confirmar(page, 'Entregar debiendo $500.00')
      await expect(dinero(page)).toContainText(/Debe \$500\.00 · vence el \d/)

      await tocar(page, 'Anotar abono')
      await ventana(page).getByRole('button', { name: 'Falta $500.00' }).click()
      await ventana(page).getByRole('radio', { name: 'Transferencia Bancaria' }).click()
      await confirmar(page, 'Anotar y dejar pagado')
      await expect(dinero(page)).toContainText('Recibido$1,000.00')
      await expect(dinero(page)).toContainText('Pagado completo')
      await expect(dinero(page)).not.toContainText('Debe')
      expect(hechas).toEqual([
        ['/payments', { moneyKey, amount: 300, method: 'CASH', expectedRemaining: 1000 }],
        ['/payments/m1/correct', { moneyKey, seenAmount: 300, actualAmount: 500 }],
        ['/deliver', { expectedVersion: fichaConDinero.sinCuenta.version, expectedRemaining: 500, dueOn }],
        ['/payments', { moneyKey, amount: 500, method: 'BANK_TRANSFER', expectedRemaining: 500 }],
      ])
    })

    test('cancelar regresando una parte', async ({ page }) => {
      await preparar(page)
      const hechas = await conSuDinero(page, fichaConDinero.conDosAbonos)
      await page.goto('/venues/venue-alpha/work-orders/w1')
      await tocar(page, 'Cancelar encargo')
      await expect(ventana(page)).toContainText('Recibiste $500.00')
      await ventana(page)
        .getByRole('button', { name: /^Devolver: Efectivo, \$300\.00/ })
        .click()
      await ventana(page).getByLabel('¿Cuánto le regresas?').fill('100')
      await ventana(page).getByRole('radio', { name: 'Efectivo' }).click()
      await ventana(page).getByRole('button', { name: 'Le regreso $100.00' }).click()

      await expect(ventana(page)).toContainText('Se queda el negocio: $400.00')
      await ventana(page).getByLabel('¿Por qué se cancela?').fill('Ya no lo quiso')
      await confirmar(page, 'Cancelar y quedarme con $400.00')
      await expect(page.getByText('Motivo: Ya no lo quiso')).toBeVisible()
      await expect(dinero(page)).not.toContainText(/Falta|Debe/)
      expect(hechas).toEqual([
        ['/payments/p1/refund', { moneyKey, seenRefundable: 300, amount: 100, how: 'CASH' }],
        ['/cancel', { expectedVersion: fichaConDinero.conDosAbonos.version, keep: 400, reason: 'Ya no lo quiso' }],
      ])
    })
  })
}
