/**
 * El corte que se abre desde «Turnos» dice su faltante firmado y, debajo, lo que llegó a esa caja después de firmarlo: sin eso, un
 * faltante que ya se corrigió se leía como si siguiera (hz:57ef22f9).
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ sessions: [] as unknown[], trasCorregir: [] as unknown[], falla: false, pedidos: [] as unknown[] }))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string, o?: Record<string, unknown>) => (o && 'amount' in o ? `${k}|${o.amount}` : k) }),
}))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/utils/datetime', () => ({ useVenueDateTime: () => ({ formatDateTime: (s: string) => s }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: () => {} }) }))
vi.mock('@/api', () => ({
  default: {
    post: async () => ((h.sessions = h.trasCorregir), { data: {} }),
    get: (url: string, config?: { params?: Record<string, unknown> }) => {
      h.pedidos.push({ url, params: config?.params })
      return h.falla ? Promise.reject(new Error('Network Error')) : Promise.resolve({ data: { sessions: h.sessions } })
    },
  },
}))

import { CorrectCashCountDialog } from './CorrectCashCountDialog'
import { ShiftCashDrawerCard, type ShiftCashDrawer } from './ShiftCashDrawerCard'

const CERRADA: ShiftCashDrawer = {
  sessionId: 'c1',
  status: 'CLOSED',
  deviceName: 'Caja 1',
  openedByName: 'Cajera',
  closedByName: 'Cajera',
  openedAt: '2026-12-30T15:00:00.000Z',
  closedAt: '2026-12-31T01:00:00.000Z',
  startingAmount: 500,
  expectedAmount: 24500,
  counted: true,
  actualAmount: 6500,
  overShort: -18000,
}
const CORREGIDO = {
  id: 'c1',
  llegoDespues: [
    {
      eventoId: 'm1',
      tipo: 'PAY_OUT',
      monto: -18000,
      hora: '2026-12-31T16:00:00.000Z',
      horaDeRegistro: '2026-12-31T16:00:00.000Z',
      llave: null,
      aparato: null,
    },
  ],
  llegoDespuesSiguiente: null,
  totalLlegoDespues: -18000,
  diferenciaConLoQueLlego: 0,
}

function pintar(drawer: ShiftCashDrawer, conVentana = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <ShiftCashDrawerCard drawer={drawer} />
      {conVentana && (
        <CorrectCashCountDialog
          open
          onOpenChange={() => {}}
          venueId="v1"
          shiftId="s1"
          countedCash={6500}
          cashDifference={-18000}
          expectedAmount={24500}
          correctionCount={0}
        />
      )}
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  h.sessions = []
  h.falla = false
  h.pedidos = []
})

describe('ShiftCashDrawerCard', () => {
  it('🔴 un corte con faltante que se corrigió después: dice qué llegó y cómo queda, y lo firmado no cambia', async () => {
    h.sessions = [CORREGIDO]
    pintar(CERRADA)
    expect(await screen.findByText('drawer.after.title')).toBeInTheDocument()
    expect(screen.getByTestId('con-lo-que-llego')).toHaveTextContent('drawer.after.withBalanced|$0.00')
    expect(h.pedidos).toEqual([
      { url: '/api/v1/dashboard/venues/v1/cash-drawer/sessions', params: { page: 1, pageSize: 1, sesionId: 'c1' } },
    ])
    expect(screen.getByText('drawer.short $18,000.00')).toBeInTheDocument()
    expect(screen.getByText('$24,500.00')).toBeInTheDocument()
  })

  it('🔴 al corregir el conteo, «Con lo que llegó después» se vuelve a leer: no se queda con la diferencia de antes', async () => {
    h.sessions = [CORREGIDO]
    h.trasCorregir = [{ ...CORREGIDO, diferenciaConLoQueLlego: 500 }]
    pintar(CERRADA, true)
    expect(await screen.findByTestId('con-lo-que-llego')).toHaveTextContent('drawer.after.withBalanced|$0.00')
    fireEvent.change(screen.getByLabelText('detail.correctCount.amount'), { target: { value: '7000' } })
    fireEvent.change(screen.getByLabelText('detail.correctCount.reason'), { target: { value: 'Conté mal' } })
    fireEvent.click(screen.getByRole('button', { name: 'detail.correctCount.save' }))
    await waitFor(() => expect(screen.getByTestId('con-lo-que-llego')).toHaveTextContent('drawer.after.withOver|$500.00'))
  })

  it('si no llegó nada después, la tarjeta se ve como siempre', async () => {
    h.sessions = [{ id: 'c1' }]
    pintar(CERRADA)
    await waitFor(() => expect(h.pedidos).toHaveLength(1))
    expect(screen.queryByText('drawer.after.title')).not.toBeInTheDocument()
  })

  it('🔴 un servidor anterior ignora el id y manda el corte más reciente: no se le pone a éste lo de otro', async () => {
    h.sessions = [{ ...CORREGIDO, id: 'otro' }]
    pintar(CERRADA)
    await waitFor(() => expect(h.pedidos).toHaveLength(1))
    expect(screen.queryByText('drawer.after.title')).not.toBeInTheDocument()
  })

  it('con la caja abierta no se pide: todavía no hay corte', () => {
    pintar({ ...CERRADA, status: 'OPEN', counted: false, actualAmount: null, overShort: null })
    expect(h.pedidos).toEqual([])
  })

  it('🔴 si no se pudo leer, lo dice y deja reintentar; lo firmado sigue a la vista', async () => {
    h.falla = true
    pintar(CERRADA)
    expect(await screen.findByText('loadFailure.empty', {}, { timeout: 4000 })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'retry' })).toBeInTheDocument()
    expect(screen.getByText('drawer.short $18,000.00')).toBeInTheDocument()
  })
})
