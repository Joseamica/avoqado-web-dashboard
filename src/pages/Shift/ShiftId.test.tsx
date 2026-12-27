// Full-testing v2 · FAIL #2 (R3): un turno de sólo tarjetas de regalo tiene 0 órdenes de venta. El API ya decía
// `stats.totalOrders: 0`, pero el respaldo `stats.totalOrders || orders.length` lo tomaba como «no vino» y pintaba «1 Órdenes».
// 0 es un número válido: sólo se cae a la lista cuando el server no lo manda.
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  turno: {} as Record<string, unknown>,
  dialogo: null as null | Record<string, unknown>,
  avisos: [] as Array<Record<string, unknown>>,
  socket: {} as Record<string, (e: Record<string, unknown>) => void>,
  permisos: [] as string[],
  niega: false,
  /** La lectura del turno se queda en camino (red lenta): nunca contesta. */
  enCamino: false,
  lecturas: 0,
}))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string, o?: { item?: string }) => (o?.item ? `${k} ${o.item}` : k), i18n: { language: 'es' } }),
}))
vi.mock('@/api', () => ({
  default: {
    get: () => {
      m.lecturas++
      if (m.enCamino) return new Promise(() => {})
      return m.niega
        ? Promise.reject(Object.assign(new Error('Forbidden'), { response: { status: 403 } }))
        : Promise.resolve({ data: m.turno })
    },
  },
}))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: (p: string) => m.permisos.includes(p) }) }))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'v1', venue: { timezone: 'America/Mexico_City' } }),
}))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: (p: Record<string, unknown>) => (m.avisos.push(p), { dismiss: () => {} }) }) }))
vi.mock('@/context/BreadcrumbContext', () => ({ useBreadcrumb: () => ({ setCustomSegment: () => {}, clearCustomSegment: () => {} }) }))
vi.mock('@/hooks/use-shift-socket-events', () => ({
  useShiftSocketEvents: (_v: string, cb: Record<string, (e: Record<string, unknown>) => void>) => {
    m.socket = cb
  },
}))
vi.mock('@/hooks/use-payment-socket-events', () => ({ usePaymentSocketEvents: () => {} }))
vi.mock('./components/CashReconciliationSummary', () => ({
  CashReconciliationSummary: (p: { onCorrect?: () => void }) => <button data-testid="abrir-corregir" onClick={p.onCorrect} />,
}))
vi.mock('./components/CorrectCashCountDialog', () => ({
  CorrectCashCountDialog: (p: Record<string, unknown>) => {
    m.dialogo = p
    return null
  },
}))
vi.mock('./components/ShiftCashDrawerCard', () => ({ ShiftCashDrawerCard: () => null }))

import ShiftId from './ShiftId'

function pintar() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/venues/demo/shifts/s1']}>
        <Routes>
          <Route path="/venues/:slug/shifts/:shiftId" element={<ShiftId />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

/** El número de la caja «Órdenes» de la barra de arriba (va justo antes de su etiqueta). */
async function ordenesDeLaBarra() {
  const etiqueta = await screen.findByText('detail.stats.orders')
  return etiqueta.previousElementSibling?.textContent
}

describe('ShiftId · barra de arriba', () => {
  it('🔴 un turno de sólo tarjetas: el API dice 0 órdenes y se pinta 0, aunque la lista traiga la cuenta de tarjetas', async () => {
    m.turno = {
      id: 's1',
      turnId: 7,
      status: 'CLOSED',
      totalSales: 0,
      totalTips: 0,
      stats: { totalPayments: 1, totalOrders: 0, totalProducts: 0, avgOrderValue: 0 },
      payments: [],
      // Un server anterior al arreglo mandaba la cuenta de tarjetas en la lista: el conteo del server manda.
      orders: [
        { id: 'o1', orderNumber: 'GC-1', total: 800, subtotal: 800, items: [], itemsCount: 1, createdAt: '2026-10-19T15:00:00.000Z' },
      ],
      topProducts: [],
      staffBreakdown: [],
      paymentMethodBreakdown: [],
      cardBrandBreakdown: [],
    }
    pintar()
    expect(await ordenesDeLaBarra()).toBe('0')
  })

  it('sin `stats.totalOrders` (server viejo) se cuenta la lista', async () => {
    m.turno = {
      id: 's1',
      turnId: 7,
      status: 'CLOSED',
      totalSales: 150,
      totalTips: 0,
      stats: {},
      payments: [],
      orders: [
        { id: 'o1', orderNumber: 'A-1', total: 150, subtotal: 150, items: [], itemsCount: 1, createdAt: '2026-10-19T15:00:00.000Z' },
      ],
      topProducts: [],
      staffBreakdown: [],
      paymentMethodBreakdown: [],
      cardBrandBreakdown: [],
    }
    pintar()
    expect(await ordenesDeLaBarra()).toBe('1')
  })
})

describe('ShiftId · con qué se nombra el corte', () => {
  it('🔴 el API no manda número de corte: se nombra por su apertura, nunca «#» vacío ni «#undefined»', async () => {
    m.turno = {
      id: 's1',
      status: 'CLOSED',
      startTime: '2026-12-02T14:00:00.000Z',
      totalSales: 0,
      totalTips: 0,
      orders: [],
      payments: [],
    }
    m.permisos = ['shifts:delete']
    const { container } = pintar()
    await screen.findByText('detail.stats.orders')
    expect(container.textContent).not.toMatch(/#(undefined)?/)
    // Encabezado y pie, a la hora del negocio (14:00 UTC = 08:00 en México).
    expect(screen.getAllByText(/^detail\.turnId: 2 dic.*08:00/)).toHaveLength(2)
    fireEvent.click(container.querySelector('button.text-destructive')!)
    expect(await screen.findByText(/^superadmin\.delete\.description detail\.turnId 2 dic.*08:00/)).toBeInTheDocument()
  })
})

describe('ShiftId · «Corregir conteo»', () => {
  it('🔴 la ventana recibe el número de correcciones del SERVIDOR, no el largo de la lista (que omite filas mal formadas)', async () => {
    m.dialogo = null
    m.turno = {
      id: 's1',
      turnId: 7,
      status: 'CLOSED',
      totalSales: 0,
      totalTips: 0,
      stats: {},
      payments: [],
      orders: [],
      topProducts: [],
      staffBreakdown: [],
      paymentMethodBreakdown: [],
      cardBrandBreakdown: [],
      cashDeclared: 20000,
      cashDifference: 18000,
      cashDrawer: { expectedAmount: 2000 },
      countCorrection: { allowed: true, blockedReason: null, correctionCount: 4 },
      countCorrections: [{ id: 'c1', createdAt: '2026-11-10T15:00:00.000Z', staffName: 'Ana', countedBefore: 1, reason: 'x' }],
    }
    pintar()
    fireEvent.click(await screen.findByTestId('abrir-corregir'))
    expect(m.dialogo).toMatchObject({ countedCash: 20000, cashDifference: 18000, expectedAmount: 2000, correctionCount: 4 })
  })
})

// hz:6ce9b604:D1: el aviso de cierre no trae importes (llega a todos los conectados); el panel dice sólo quién cerró, y
// sólo si el SERVIDOR le entrega el turno al recargarlo (él revisa «Ver turnos»): el permiso guardado en el panel no decide.
describe('ShiftId · aviso en vivo de turno cerrado', () => {
  const abierto = {
    id: 's1',
    turnId: 7,
    status: 'OPEN',
    startTime: '2026-12-02T14:00:00.000Z',
    totalSales: 0,
    totalTips: 0,
    orders: [],
    payments: [],
  }
  const cierre = { shiftId: 's1', staffName: 'Cajera Uno', status: 'CLOSED' }

  async function abrirDetalle(permisos: string[]) {
    m.turno = abierto
    m.avisos = []
    m.niega = false
    m.enCamino = false
    m.permisos = permisos
    pintar()
    await screen.findByText('detail.stats.orders')
  }

  it('🔴 «Turno cerrado» con el nombre AL INSTANTE, sin esperar al turno, y nunca una cifra (ni la que mande un SERVIDOR anterior)', async () => {
    await abrirDetalle([]) // el permiso guardado en el panel (aquí, aún sin cargar) no decide
    const antes = m.lecturas
    m.enCamino = true // red lenta: la recarga del turno no contesta
    m.socket.onShiftClosed({ ...cierre, totalSales: 4800 })
    expect(m.avisos).toEqual([{ title: 'notifications.shiftClosed', description: 'Cajera Uno' }])
    await waitFor(() => expect(m.lecturas).toBeGreaterThan(antes)) // y el turno se vuelve a pedir, aparte
  })

  it('el SERVIDOR ya no entrega el turno (le quitaron «Ver turnos» con la pantalla abierta): el recuadro sigue sin cifras', async () => {
    await abrirDetalle(['shifts:read'])
    m.niega = true
    m.socket.onShiftClosed({ ...cierre, totalSales: 4800 })
    // Límite aceptado (opción A): sale el nombre hasta que cambie de pantalla o recargue. Lo que NUNCA sale es una cifra.
    expect(m.avisos).toEqual([{ title: 'notifications.shiftClosed', description: 'Cajera Uno' }])
  })

  it('el cierre de OTRO turno no pinta nada en este detalle ni vuelve a pedirlo', async () => {
    await abrirDetalle(['shifts:read'])
    const antes = m.lecturas
    m.socket.onShiftClosed({ ...cierre, shiftId: 'otro' })
    await waitFor(() => expect(m.avisos).toEqual([]))
    expect(m.lecturas).toBe(antes)
  })
})
