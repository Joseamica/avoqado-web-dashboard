/** hz:06682717:D1 · Historial de ventas: una cancelada no dice que se debe, ni en la lista ni en la ficha que ya estaba abierta al cancelarla. */
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, configure, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  estado: 'CONFIRMED',
  avisos: {} as Record<string, Array<(e?: unknown) => void>>,
  /** Prendido, la ficha no contesta: queda aquí su plazo y con qué se vence. */
  colgada: false,
  /** Lo que contesta la ficha en vez de la venta: un 404, un 500… */
  falla: 0,
  enEspera: [] as Array<{ plazo?: number; repetible?: boolean; vencer: (e?: object) => void; llega: () => void }>,
  t: (key: string, o?: { defaultValue?: string; when?: string }) =>
    key === 'drawer.stale' ? `No pudimos actualizar esta venta. Última actualización: ${o?.when}.` : (o?.defaultValue ?? key),
}))
vi.mock('@/api', () => {
  const venta = () => ({
    id: 'o1',
    orderNumber: '101',
    status: m.estado,
    paymentStatus: 'PENDING',
    payLater: true,
    remainingBalance: 69,
    total: 69,
    subtotal: 69,
    type: 'DINE_IN',
    source: 'TPV',
    createdAt: '2026-12-01T18:00:00.000Z',
    payments: [],
    items: [{ id: 'i1', productName: 'Café', quantity: 1, unitPrice: 69, total: 69 }],
    orderCustomers: [{ customerId: 'c1', isPrimary: true, customer: { id: 'c1', firstName: 'Ana', lastName: 'López' } }],
  })
  const get = async (url: string, config?: { timeout?: number; repetible?: boolean }) => {
    if (url.endsWith('/orders')) return { data: { data: [venta()], meta: { total: 1, page: 1, totalPages: 1 } } }
    if (url.endsWith('/orders/o1') && m.colgada)
      return new Promise((si, no) => {
        const deAntes = { data: venta() } // lo que el SERVIDOR leyó al salir la petición, no al contestar
        m.enEspera.push({
          llega: () => si(deAntes),
          plazo: config?.timeout,
          repetible: config?.repetible,
          vencer: (e = { code: 'ECONNABORTED' }) => no(Object.assign(new Error('sin respuesta'), e)),
        })
      })
    if (url.endsWith('/orders/o1') && m.falla) throw Object.assign(new Error('falla'), { response: { status: m.falla } })
    if (url.endsWith('/orders/o1')) return { data: venta() }
    if (url.endsWith('/orders/o2'))
      return { data: { ...venta(), id: 'o2', items: [{ id: 'i2', productName: 'Té', quantity: 1, unitPrice: 69, total: 69 }] } }
    if (url.endsWith('/orders/summary')) return { data: { data: { groups: [], filteredGroups: [], total: 0, filteredTotal: 0 } } }
    return new Promise(() => {})
  }
  return { default: { get } }
})
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true, canAny: () => true, getDataScope: () => 'venue' }) }))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'v1', venue: { id: 'v1', timezone: 'America/Mexico_City' }, fullBasePath: '/venues/demo' }),
}))
vi.mock('@/context/SocketContext', () => {
  const socket = { on: (e: string, fn: () => void) => void (m.avisos[e] ??= []).push(fn), off: () => {} }
  return { useSocket: () => ({ socket, isConnected: true, joinVenueRoom: () => {}, leaveVenueRoom: () => {} }) }
})
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { role: 'OWNER' }, checkFeatureAccess: () => true }) }))
vi.mock('@/context/BreadcrumbContext', () => {
  const nada = () => {}
  return { useBreadcrumb: () => ({ setCustomSegment: nada, clearCustomSegment: nada }) }
})
vi.mock('@/hooks/use-tier-feature-access', () => ({
  useTierFeatureAccess: () => ({ hasAccess: false }),
  useVenueTier: () => ({ hasFeatureAccess: () => false }),
}))
vi.mock('@/components/PageTitleWithInfo', () => ({ PageTitleWithInfo: () => null }))
vi.mock('@/components/date-range-picker', () => ({ DateRangePicker: () => null }))
vi.mock('@/components/AddToAIButton', () => ({ AddToAIButton: () => null, default: () => null }))
vi.mock('@/components/PermissionGate', () => ({ PermissionGate: () => null }))
vi.mock('@/components/billing/FeatureGate', () => ({ FeatureGate: ({ children }: { children: ReactNode }) => <>{children}</> }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: m.t, i18n: { language: 'es' } }),
  Trans: () => null,
  initReactI18next: { type: '3rdParty', init: () => undefined },
}))

import Orders from '../Orders'

vi.setConfig({ testTimeout: 30_000 })
configure({ asyncUtilTimeout: 8_000 })

const abrir = (ruta: string) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 1 } } })}>
      <MemoryRouter initialEntries={[ruta]}>
        <Link to="/venues/demo/orders/o1">ir a o1</Link>
        <Link to="/venues/demo/orders/o2">ir a o2</Link>
        <Routes>
          <Route path="/venues/demo/orders/:orderId?" element={<Orders />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
const renglon = async () => within((await screen.findByText('Ana López')).closest('tr') as HTMLElement)

beforeEach(() => {
  m.estado = 'CONFIRMED'
  m.avisos = {}
  m.colgada = false
  m.falla = 0
  m.enEspera = []
})
/** El aviso de la ficha: no se pudo actualizar, y de cuándo es lo que se ve. */
const VIEJA = /^No pudimos actualizar esta venta\. Última actualización: \d+ \w+, \d\d:\d\d\.$/
/** Lo que dice la ficha cuando se debe: su etiqueta y el renglón de Pagos. */
const deuda = (ficha: HTMLElement) =>
  within(ficha).queryAllByText(/^(payLater\.badge|Por cobrar|drawer\.payments\.pendingBalance|Pendiente de cobrar)$/)
const avisar = () => act(() => m.avisos.order_updated.forEach(fn => fn({ venueId: 'v1' })))
const abrirFicha = async () => {
  abrir('/venues/demo/orders/o1')
  const ficha = await screen.findByRole('dialog')
  await waitFor(() => expect(deuda(ficha)).toHaveLength(2))
  return ficha
}
const quedoCancelada = (ficha: HTMLElement) =>
  waitFor(() => {
    expect(within(ficha).getByText('CANCELLED')).toBeInTheDocument()
    expect(within(ficha).getByText(/^(drawer\.payments\.noPayments|Sin pagos)$/)).toBeInTheDocument()
    expect(deuda(ficha)).toHaveLength(0)
  })

it('la lista: «Pagar después» dice «Por cobrar»', async () => {
  abrir('/venues/demo/orders')
  expect((await renglon()).getByText(/^(payLater\.badge|Por cobrar)$/)).toBeInTheDocument()
})

it('🔴 la lista: cancelada, no', async () => {
  m.estado = 'CANCELLED'
  abrir('/venues/demo/orders')
  expect((await renglon()).queryByText(/^(payLater\.badge|Por cobrar)$/)).toBeNull()
})

it('🔴 la cancelan desde otra computadora con la ficha abierta: deja de decir que se debe (Codex r1 · 1)', async () => {
  const ficha = await abrirFicha()
  m.estado = 'CANCELLED'
  avisar()
  await quedoCancelada(ficha)
})

it('🔴 la lectura de la ficha se queda colgada: a los 30 s se vence y se lee otra vez lo que se avisó mientras tanto (Codex r2 · 1)', async () => {
  const ficha = await abrirFicha()
  m.colgada = true
  avisar()
  await waitFor(() => expect(m.enEspera).toHaveLength(1))
  // Sin `repetible: false`, `src/api.ts` la repetía tras un corte con otros 30 s completos: 53 s sin aviso (Codex r4 · 1).
  expect(m.enEspera[0]).toMatchObject({ plazo: 30_000, repetible: false })
  m.estado = 'CANCELLED'
  avisar()
  await new Promise(r => setTimeout(r, 2_200)) // el aviso se junta 2 s: ya pidió su otra vuelta
  m.colgada = false
  act(() => m.enEspera[0].vencer())
  await quedoCancelada(ficha)
})

it('🔴 si no se pudo releer, la ficha lo dice: puede estar desactualizada, con «Reintentar» (Codex r2 · 1)', async () => {
  const ficha = await abrirFicha()
  m.colgada = true
  avisar()
  await waitFor(() => expect(m.enEspera).toHaveLength(1))
  act(() => m.enEspera[0].vencer())
  expect(await within(ficha).findByText(VIEJA)).toBeInTheDocument()
  expect(m.enEspera).toHaveLength(1) // vencida no se repite sola
  m.colgada = false
  m.estado = 'CANCELLED'
  act(() => within(ficha).getByRole('button', { name: 'retry' }).click())
  await quedoCancelada(ficha)
  expect(within(ficha).queryByText(VIEJA)).toBeNull()
})

it('🔴 el aviso se queda mientras se lee otra vez: con otra lectura en fila también colgada, sigue ahí (Codex r3 · 1)', async () => {
  const ficha = await abrirFicha()
  m.colgada = true
  avisar()
  await waitFor(() => expect(m.enEspera).toHaveLength(1))
  avisar()
  await new Promise(r => setTimeout(r, 2_200))
  act(() => m.enEspera[0].vencer())
  await waitFor(() => expect(m.enEspera).toHaveLength(2)) // la que esperaba ya salió
  expect(within(ficha).getByText(VIEJA)).toBeInTheDocument()
  expect(within(ficha).getByRole('button', { name: 'retry' })).toBeDisabled()
})

it('🔴 ya abierta, un error del SERVIDOR se dice al primer intento: repetirlo con el SERVIDOR lento tardaba 49 s (Codex r3 · 1)', async () => {
  const ficha = await abrirFicha()
  m.colgada = true
  avisar()
  await waitFor(() => expect(m.enEspera).toHaveLength(1))
  act(() => m.enEspera[0].vencer({ response: { status: 500 } }))
  expect(await within(ficha).findByText(VIEJA, {}, { timeout: 500 })).toBeInTheDocument()
})

it('🔴 vuelve el internet: el aviso sigue hasta que llega el dato nuevo, no sólo hasta que se empieza a leer (Codex r4 · 2)', async () => {
  const ficha = await abrirFicha()
  try {
    onlineManager.setOnline(false)
    avisar()
    expect(await within(ficha).findByText(VIEJA)).toBeInTheDocument()
    m.colgada = true
    act(() => onlineManager.setOnline(true))
    await waitFor(() => expect(m.enEspera).toHaveLength(1))
    expect(within(ficha).getByText(VIEJA)).toBeInTheDocument()
    m.colgada = false
    m.estado = 'CANCELLED'
    act(() => m.enEspera[0].vencer())
    await waitFor(() => expect(within(ficha).getByRole('button', { name: 'retry' })).toBeEnabled())
    act(() => within(ficha).getByRole('button', { name: 'retry' }).click())
    await quedoCancelada(ficha)
    expect(within(ficha).queryByText(VIEJA)).toBeNull()
  } finally {
    onlineManager.setOnline(true)
  }
})

it('🔴 mientras se relee, la ficha lo dice: ni un minuto con lecturas lentas en fila se ve la deuda sin decir nada (Codex r5 · 1)', async () => {
  const ficha = await abrirFicha()
  expect(within(ficha).queryByText('updating')).toBeNull()
  m.colgada = true
  avisar() // otra venta: esta lectura sale antes de la cancelación
  await waitFor(() => expect(m.enEspera).toHaveLength(1))
  expect(await within(ficha).findByText('updating', {}, { timeout: 1_200 })).toBeInTheDocument()
  m.estado = 'CANCELLED'
  avisar()
  await new Promise(r => setTimeout(r, 2_200))
  act(() => m.enEspera[0].llega()) // contesta bien, con la deuda de antes
  await waitFor(() => expect(m.enEspera).toHaveLength(2))
  expect(deuda(ficha)).toHaveLength(2)
  expect(await within(ficha).findByText('updating', {}, { timeout: 1_200 })).toBeInTheDocument()
  act(() => m.enEspera[1].llega())
  await quedoCancelada(ficha)
  expect(within(ficha).queryByText('updating')).toBeNull()
})

it('🔴 el aviso no se va al bajar: quien está leyendo «Pagos» en una venta larga también lo ve (Codex r6 · 1)', async () => {
  const ficha = await abrirFicha()
  m.falla = 500
  avisar()
  const aviso = await within(ficha).findByText(VIEJA)
  const loQueSeRecorre = within(ficha).getByRole('heading', { level: 1 }).closest('.overflow-y-auto') as HTMLElement
  expect(within(loQueSeRecorre).getAllByText('Café')).not.toHaveLength(0)
  expect(loQueSeRecorre).not.toContainElement(aviso)
})

it('🔴 la borran con la ficha abierta: dice que ya no existe, sin un «Reintentar» que nunca va a servir', async () => {
  const ficha = await abrirFicha()
  m.falla = 404
  avisar()
  expect(await within(ficha).findByText('loadFailure.notFound')).toBeInTheDocument()
  expect(within(ficha).queryByRole('button', { name: 'retry' })).toBeNull()
})

it('🔴 el aviso de una venta no pasa a otra que se leyó en el mismo milisegundo (Codex r5 · 2)', async () => {
  const reloj = vi.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000)
  try {
    abrir('/venues/demo/orders/o2')
    await screen.findByText('Té')
    act(() => screen.getByText('ir a o1').click())
    await screen.findByText('Café')
    m.falla = 500
    avisar()
    expect(await screen.findByText(VIEJA)).toHaveTextContent(/: 15 ene, 02:00\.$/) // hora del negocio, no la de UTC
    act(() => screen.getByText('ir a o2').click())
    expect(await screen.findByText('Té')).toBeInTheDocument()
    expect(screen.queryByText(VIEJA)).toBeNull()
  } finally {
    reloj.mockRestore()
  }
})

it('🔴 la PRIMERA carga no tiene plazo y se repite como siempre, también si el navegador la corta (Codex r3 · 2)', async () => {
  m.colgada = true
  abrir('/venues/demo/orders/o1')
  await waitFor(() => expect(m.enEspera).toHaveLength(1))
  expect(m.enEspera[0]).toMatchObject({ plazo: undefined, repetible: undefined })
  m.colgada = false
  act(() => m.enEspera[0].vencer())
  await waitFor(() => expect(deuda(screen.getByRole('dialog'))).toHaveLength(2), { timeout: 5_000 })
})

/** hz:06682717:D2: sin la venta en la mano, sólo un 404 dice que no existe. */
const NO_ESTA = /^(detail\.notFound|Venta no encontrada)$/
const VOLVER = /^(detail\.backToOrders|Volver a ventas)$/
const reintentar = () => act(() => screen.getByRole('button', { name: 'retry' }).click())

it('🔴 el SERVIDOR falla al abrir la ficha: dice que no se pudo cargar, no que la venta no existe', async () => {
  m.falla = 500
  abrir('/venues/demo/orders/o1')
  const ficha = await screen.findByRole('dialog')
  expect(await within(ficha).findByText('loadFailure.empty')).toBeInTheDocument()
  expect(within(ficha).queryByText(NO_ESTA)).toBeNull()
  expect(within(ficha).getByRole('button', { name: VOLVER })).toBeInTheDocument()
  m.falla = 0
  reintentar()
  await waitFor(() => expect(deuda(ficha)).toHaveLength(2))
})

it('🔴 sin internet al abrir la ficha: lo mismo, y al volver la red carga sola', async () => {
  onlineManager.setOnline(false)
  try {
    abrir('/venues/demo/orders/o1')
    const ficha = await screen.findByRole('dialog')
    expect(await within(ficha).findByText('loadFailure.empty')).toBeInTheDocument()
    expect(within(ficha).queryByText(NO_ESTA)).toBeNull()
    act(() => onlineManager.setOnline(true))
    await waitFor(() => expect(deuda(ficha)).toHaveLength(2))
  } finally {
    onlineManager.setOnline(true)
  }
})

it('la venta de verdad no existe (404): «Venta no encontrada», sin «Reintentar»', async () => {
  m.falla = 404
  abrir('/venues/demo/orders/o1')
  const ficha = await screen.findByRole('dialog')
  expect(await within(ficha).findByText(NO_ESTA)).toBeInTheDocument()
  expect(within(ficha).queryByRole('button', { name: 'retry' })).toBeNull()
  expect(within(ficha).getByRole('button', { name: VOLVER })).toBeInTheDocument()
})

it('🔴 la ventana «Productos» de la lista: si no cargó, no dice «Sin productos»', async () => {
  m.falla = 500
  abrir('/venues/demo/orders')
  const productos = await screen.findByRole('button', { name: /productsCount|producto/i })
  act(() => productos.click())
  const ventana = await screen.findByRole('dialog')
  expect(await within(ventana).findByText('loadFailure.empty')).toBeInTheDocument()
  expect(within(ventana).queryByText('productsDialog.empty')).toBeNull()
  m.falla = 0
  reintentar()
  expect(await within(ventana).findByText('Café')).toBeInTheDocument()
})
