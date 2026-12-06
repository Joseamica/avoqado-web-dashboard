/**
 * Redondeo de efectivo (27-nov): la caja del SERVIDOR (`toView`) suma en `cashSales` lo que entró al cajón (venta + redondeo) y
 * manda `cashRounding` aparte. La pantalla enseña «Ventas en efectivo» = cashSales − cashRounding (la venta exacta) y «Redondeo de
 * efectivo» en su renglón; así fondo + ventas + redondeo ± movimientos = esperado. Sin el campo, como siempre.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ open: null as unknown, sessions: [] as unknown[] }))

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/utils/datetime', () => ({ useVenueDateTime: () => ({ formatDateTime: (s: string) => s }) }))
vi.mock('@/api', () => ({
  default: {
    get: (url: string) =>
      Promise.resolve({
        data: url.endsWith('/cash-drawer/status')
          ? { open: h.open, anomalies: [] }
          : { sessions: h.sessions, pagination: { page: 1, pageSize: 10, total: h.sessions.length, totalPages: 1 } },
      }),
  },
}))

import { CashDrawerSection } from './CashDrawerSection'

const caja = (over: Record<string, unknown> = {}) => ({
  id: 's1',
  status: 'OPEN',
  deviceName: 'Caja 1',
  openedByName: 'Cajera',
  openedAt: '2026-11-27T15:00:00.000Z',
  closedByName: null,
  closedAt: null,
  startingAmount: 500,
  cashSales: 40,
  payIns: 0,
  payOuts: 0,
  expectedAmount: 540,
  counted: false,
  actualAmount: null,
  overShort: null,
  closingNote: null,
  ...over,
})

function pintar() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <CashDrawerSection />
    </QueryClientProvider>,
  )
}

/** El valor que acompaña a una etiqueta de la caja de ahora (`<dt>` → `<dd>`). */
const valorDe = (etiqueta: string) => screen.getByText(etiqueta).nextElementSibling?.textContent

beforeEach(() => {
  h.open = null
  h.sessions = []
})

describe('CashDrawerSection · redondeo de efectivo', () => {
  it('🔴 caja abierta con cashSales 40.00 y cashRounding 0.08: «Ventas en efectivo $39.92» y «Redondeo de efectivo $0.08» aparte', async () => {
    h.open = caja({ cashRounding: 0.08 })
    pintar()
    await screen.findByText('drawer.cashRounding')
    expect(valorDe('drawer.cashSales')).toBe('$39.92')
    expect(valorDe('drawer.cashRounding')).toBe('+$0.08')
    expect(valorDe('drawer.expected')).toBe('$540.00')
  })

  it('sin el campo (servidor viejo, o conteo ciego) queda como hoy: ventas = cashSales y sin renglón de redondeo', async () => {
    h.open = caja()
    pintar()
    await screen.findByText('drawer.cashSales')
    expect(valorDe('drawer.cashSales')).toBe('$40.00')
    expect(screen.queryByText('drawer.cashRounding')).not.toBeInTheDocument()
  })

  it('en el historial: las ventas exactas y la columna de redondeo sólo si alguna caja lo tuvo', async () => {
    h.sessions = [caja({ id: 'a', status: 'CLOSED', cashRounding: -0.42, cashSales: 39.5 })]
    const { unmount } = pintar()
    const tabla = await screen.findByRole('table')
    expect(within(tabla).getByText('drawer.cashRounding')).toBeInTheDocument()
    expect(within(tabla).getByText('$39.92')).toBeInTheDocument()
    expect(within(tabla).getByText('−$0.42')).toBeInTheDocument()
    unmount()

    h.sessions = [caja({ id: 'b', status: 'CLOSED', cashRounding: 0 })]
    pintar()
    const otra = await screen.findByRole('table')
    expect(within(otra).queryByText('drawer.cashRounding')).not.toBeInTheDocument()
  })
})

/** hz:38821b26:D8: el SERVIDOR ya devolvía `closingNote` y la tabla no la pintaba; el dueño no veía ninguna nota de cierre. */
describe('CashDrawerSection · nota del cierre', () => {
  it('🔴 una caja cerrada con nota la enseña en el historial, completa', async () => {
    const nota = 'Faltó cambio · Contó $3,344.50 · Fondo para mañana: $2,000.00 · Para retirar: $1,344.50'
    h.sessions = [caja({ id: 'a', status: 'CLOSED', closedAt: '2026-11-28T03:00:00.000Z', closingNote: nota })]
    pintar()
    const tabla = await screen.findByRole('table')
    expect(within(tabla).getByText('drawer.closingNote')).toBeInTheDocument()
    expect(within(tabla).getByText(nota)).toBeInTheDocument()
    // El renglón de la nota abarca exactamente las columnas de la tabla (una de más agrega una columna vacía).
    expect((within(tabla).getByText(nota).closest('td') as HTMLTableCellElement).colSpan).toBe(tabla.querySelectorAll('thead th').length)
  })

  it('con la columna de redondeo, la nota abarca también esa columna', async () => {
    h.sessions = [caja({ id: 'a', status: 'CLOSED', cashRounding: 0.08, closingNote: 'nota' })]
    pintar()
    const tabla = await screen.findByRole('table')
    expect((within(tabla).getByText('nota').closest('td') as HTMLTableCellElement).colSpan).toBe(tabla.querySelectorAll('thead th').length)
  })

  it('sin nota (o sólo espacios) no agrega nada', async () => {
    h.sessions = [caja({ id: 'a', status: 'CLOSED' }), caja({ id: 'b', status: 'CLOSED', closingNote: '   ' })]
    pintar()
    const tabla = await screen.findByRole('table')
    expect(within(tabla).queryByText('drawer.closingNote')).not.toBeInTheDocument()
  })
})
