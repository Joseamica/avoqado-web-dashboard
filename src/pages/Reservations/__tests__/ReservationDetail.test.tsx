import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createInstance } from 'i18next'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom'

import { BreadcrumbProvider } from '@/context/BreadcrumbContext'
import { Currency } from '@/utils/currency'
import type { Reservation, ReservationStatus } from '@/types/reservation'
import reservationsEn from '@/locales/en/reservations.json'
import reservationsEs from '@/locales/es/reservations.json'

const mockNavigate = vi.fn()

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual('react-router-dom')
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  }
})

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, params?: unknown) => {
      if (params && typeof params === 'object') {
        const p = params as Record<string, unknown>
        if (typeof p.code === 'string') return `${key}:${p.code}`
        // Los textos de «Sí llegó» llevan variables (nombre, clase, hora, cuántas): se ven en la salida para poder afirmarlas.
        const vars = Object.fromEntries(Object.entries(p).filter(([k]) => k !== 'defaultValue'))
        if (/^(undo(NoShow|CheckIn)|detail\.unpaidOrder)/.test(key) && Object.keys(vars).length > 0) return `${key}:${JSON.stringify(vars)}`
      }
      return key
    },
    i18n: { language: 'en' },
  }),
}))

vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({
    venueId: 'test-venue',
    fullBasePath: '/venues/test',
    slug: 'test',
  }),
}))

const zona = vi.hoisted(() => ({ valor: 'America/Mexico_City' }))
vi.mock('@/utils/datetime', () => ({
  useVenueDateTime: () => ({
    formatDate: (d: string) => d?.split('T')[0] || d,
    formatTime: (d: string) => d?.split('T')[1]?.substring(0, 5) || d,
    venueTimezone: zona.valor,
  }),
}))

const toast = vi.hoisted(() => vi.fn())
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))

// «Sí llegó» y «Marcar resuelto» sólo con reservations:update (molde de PassVisitsList).
const access = vi.hoisted(() => ({ allowed: ['reservations:read', 'reservations:update'] as string[] }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: (p: string) => access.allowed.includes(p) }) }))

let mockReservation: Reservation | null = null

const svc = vi.hoisted(() => ({
  getReservation: vi.fn(),
  previewUndoNoShow: vi.fn(),
  undoNoShow: vi.fn(),
  resolveNoShowCorrection: vi.fn(),
  reschedule: vi.fn(),
  getAvailability: vi.fn(async (): Promise<unknown> => ({ date: '', slots: [] })),
  rescheduleClass: vi.fn(),
  checkIn: vi.fn(),
  undoCheckIn: vi.fn(),
  confirmReservation: vi.fn(),
  complete: vi.fn(),
  cancelReservation: vi.fn(),
  markNoShow: vi.fn(),
}))
vi.mock('@/services/reservation.service', () => ({ default: svc, reservationService: svc }))
const clases = vi.hoisted(() => ({ getClassSessions: vi.fn() }))
vi.mock('@/services/classSession.service', () => ({ default: clases }))

import ReservationDetail from '../ReservationDetail'

function createTestReservation(status: ReservationStatus): Reservation {
  return {
    id: 'res-test-1',
    venueId: 'test-venue',
    confirmationCode: 'RES-TEST01',
    cancelSecret: 'secret',
    status,
    channel: 'DASHBOARD',
    startsAt: '2026-03-15T14:00:00.000Z',
    endsAt: '2026-03-15T15:00:00.000Z',
    duration: 60,
    customerId: null,
    customer: null,
    guestName: 'Test Guest',
    guestPhone: '+5215551234567',
    guestEmail: 'test@guest.com',
    partySize: 2,
    tableId: null,
    table: null,
    productId: null,
    product: null,
    classSessionId: null,
    assignedStaffId: null,
    assignedStaff: null,
    createdById: null,
    createdBy: null,
    depositAmount: null,
    depositStatus: null,
    confirmedAt: status !== 'PENDING' ? '2026-03-15T10:00:00.000Z' : null,
    checkedInAt: ['CHECKED_IN', 'COMPLETED'].includes(status) ? '2026-03-15T14:05:00.000Z' : null,
    completedAt: status === 'COMPLETED' ? '2026-03-15T15:00:00.000Z' : null,
    cancelledAt: status === 'CANCELLED' ? '2026-03-15T13:00:00.000Z' : null,
    noShowAt: status === 'NO_SHOW' ? '2026-03-15T14:30:00.000Z' : null,
    cancelledBy: null,
    cancellationReason: null,
    specialRequests: null,
    internalNotes: null,
    tags: [],
    statusLog: [{ status, at: '2026-03-15T10:00:00.000Z', by: null }],
    createdAt: '2026-03-15T09:00:00.000Z',
    updatedAt: '2026-03-15T10:00:00.000Z',
  }
}

const renderDetail = async (extra?: ReactNode, qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })) => {
  const utils = render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/venues/test/reservations/res-test-1']}>
        <BreadcrumbProvider>
          <Routes>
            <Route path="/venues/:slug/reservations/:reservationId" element={<ReservationDetail />} />
          </Routes>
          {extra}
        </BreadcrumbProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  await screen.findByText(/^detail\.title/)
  return { qc, ...utils }
}

beforeEach(() => {
  svc.getReservation.mockImplementation(async () => mockReservation)
  access.allowed = ['reservations:read', 'reservations:update', 'reservations:cancel']
})

// D681 (sólo texto): el depósito por adelantado sin pagar de una reserva que sigue activa se llama «Esperando pago», sin hora. El
// SERVIDOR no manda hasta cuándo y no se cambia: el lugar lo suelta el aviso de Stripe cuando vence la liga. Si la reserva ya se
// canceló, no llegó o terminó, nadie espera ese pago: la etiqueta de antes («Pendiente») (Codex texto #6).
describe('ReservationDetail — D681: depósito sin pagar', () => {
  it.each(['PENDING', 'CONFIRMED', 'CHECKED_IN'] as ReservationStatus[])('reserva %s activa: «Esperando pago», sin hora', async status => {
    mockReservation = { ...createTestReservation(status), depositAmount: 325, depositStatus: 'PENDING' }
    await renderDetail()
    expect(screen.getByText('detail.deposit.waiting')).toBeDefined()
    expect(screen.queryByText('depositStatus.PENDING')).toBeNull()
  })

  it.each(['CANCELLED', 'NO_SHOW', 'COMPLETED'] as ReservationStatus[])('🔴 reserva %s: la etiqueta de antes', async status => {
    mockReservation = { ...createTestReservation(status), depositAmount: 325, depositStatus: 'PENDING' }
    await renderDetail()
    expect(screen.getByText('depositStatus.PENDING')).toBeDefined()
    expect(screen.queryByText('detail.deposit.waiting')).toBeNull()
  })

  it('los textos', () => {
    expect(reservationsEs.detail.deposit.waiting).toBe('Esperando pago')
    expect(reservationsEn.detail.deposit.waiting).toBe('Awaiting payment')
    expect(reservationsEs.depositStatus.PENDING).toBe('Pendiente')
    expect(reservationsEn.depositStatus.PENDING).toBe('Pending')
  })
})

// hz:ea4f509b:D2 (dirección A): la devolución pedida al cancelar la termina el SERVIDOR; el panel dice que va en proceso, o por qué falló.
describe('ReservationDetail — devolución del depósito', () => {
  const cancelada = (extra: Partial<Reservation>) =>
    ({ ...createTestReservation('CANCELLED'), depositAmount: 300, depositStatus: 'PAID', ...extra }) as Reservation

  it('en proceso: «Pagado» y la devolución «en proceso», nunca sólo el pago', async () => {
    mockReservation = cancelada({ refundStatus: 'PENDING' })
    await renderDetail()
    expect(screen.getByText('depositStatus.PAID')).toBeDefined()
    expect(screen.getByText('detail.deposit.refundInProgress')).toBeDefined()
  })

  it('🔴 falló: lo dice con su motivo', async () => {
    mockReservation = cancelada({ refundStatus: 'FAILED', refundFailedReason: 'El negocio no tiene una cuenta de Stripe activa' })
    await renderDetail()
    expect(screen.getByText('detail.deposit.refundFailed')).toBeDefined()
    expect(screen.getByText('El negocio no tiene una cuenta de Stripe activa')).toBeDefined()
  })

  it('devuelta o sin devolución pedida: ninguna fila de devolución', async () => {
    mockReservation = cancelada({ depositStatus: 'REFUNDED', refundStatus: 'SUCCEEDED' })
    await renderDetail()
    expect(screen.getByText('depositStatus.REFUNDED')).toBeDefined()
    expect(screen.queryByText('detail.deposit.refund')).toBeNull()
  })

  // Codex r8 A#7: «En proceso: se termina sola» lo termina el SERVIDOR mientras la ficha sigue abierta; la ficha se vuelve a leer sola
  // hasta que deja de estar en proceso (antes se quedaba en «En proceso» hasta recargar).
  it('🔴 en proceso: la ficha se vuelve a leer sola; ya devuelta, deja de releer', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      mockReservation = cancelada({ refundStatus: 'PENDING' })
      await renderDetail()
      const alAbrir = svc.getReservation.mock.calls.length

      mockReservation = cancelada({ depositStatus: 'REFUNDED', refundStatus: 'SUCCEEDED' })
      await act(() => vi.advanceTimersByTimeAsync(31_000))
      await waitFor(() => expect(screen.getByText('depositStatus.REFUNDED')).toBeDefined())
      const lecturas = svc.getReservation.mock.calls.length
      expect(lecturas).toBeGreaterThan(alAbrir)

      await act(() => vi.advanceTimersByTimeAsync(120_000))
      expect(svc.getReservation).toHaveBeenCalledTimes(lecturas)
    } finally {
      vi.useRealTimers()
    }
  })

  // hz:0e9fdf20:D1: RECEPCIÓN pide el anticipo por teléfono y espera en la ficha; seguía en «Falta que lo pague» con el cliente ya pagado.
  const conAnticipo = (extra: Partial<Reservation> = {}): Reservation => ({
    ...createTestReservation('CONFIRMED'),
    depositAmount: 300,
    depositRequestedAt: '2026-03-10T10:00:00.000Z',
    depositStatus: 'PENDING',
    ...extra,
  })

  it.each(['PENDING', 'CONFIRMED'] as const)(
    '🔴 anticipo pedido, cita %s: la ficha se entera sola del pago y deja de releer',
    async status => {
      vi.useFakeTimers({ shouldAdvanceTime: true })
      try {
        mockReservation = conAnticipo({ status })
        await renderDetail()
        expect(screen.getByText('detail.prepayment.unpaid')).toBeDefined()

        mockReservation = conAnticipo({ status, depositStatus: 'PAID', depositPaidAt: '2026-03-10T10:05:00.000Z' })
        await act(() => vi.advanceTimersByTimeAsync(31_000))
        await waitFor(() => expect(screen.getByText(/detail\.prepayment\.paidUpcoming/)).toBeDefined())
        const lecturas = svc.getReservation.mock.calls.length
        await act(() => vi.advanceTimersByTimeAsync(120_000))
        expect(svc.getReservation).toHaveBeenCalledTimes(lecturas)
      } finally {
        vi.useRealTimers()
      }
    },
  )

  it.each([
    ['ya nadie lo puede pagar (cancelada)', { status: 'CANCELLED' }],
    ['es el depósito de una reserva en línea', { depositRequestedAt: null }],
  ] as [string, Partial<Reservation>][])('sin pagar, pero %s: no se relee sola', async (_caso, extra) => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      mockReservation = conAnticipo(extra)
      await renderDetail()
      const lecturas = svc.getReservation.mock.calls.length
      await act(() => vi.advanceTimersByTimeAsync(120_000))
      expect(svc.getReservation).toHaveBeenCalledTimes(lecturas)
    } finally {
      vi.useRealTimers()
    }
  })

  // Codex r9 #3 (A#7): la cancelación ya trae «en proceso». Aunque la relectura de después falle (red mala), la ficha enseña lo que
  // contestó «Cancelar» y se sigue releyendo cada 30 s hasta que la devolución termina (antes se quedaba en «Pagado» sin consultar).
  it('🔴 cancelar con depósito: arranca la consulta con la respuesta de cancelar, aunque falle la relectura', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      mockReservation = { ...createTestReservation('CONFIRMED'), depositAmount: 300, depositStatus: 'PAID' } as Reservation
      svc.cancelReservation.mockResolvedValueOnce(cancelada({ refundStatus: 'PENDING' }))
      await renderDetail()
      svc.getReservation.mockRejectedValue({ message: 'Network Error' })

      fireEvent.click(screen.getByText('actions.cancel'))
      const dialogo = await screen.findByRole('alertdialog')
      fireEvent.click(within(dialogo).getByRole('button', { name: 'detail.cancel.confirm' }))

      await waitFor(() => expect(screen.getByText('detail.deposit.refundInProgress')).toBeDefined())
      svc.getReservation.mockReset()
      mockReservation = cancelada({ depositStatus: 'REFUNDED', refundStatus: 'SUCCEEDED' })
      svc.getReservation.mockImplementation(async () => mockReservation)
      await act(() => vi.advanceTimersByTimeAsync(31_000))
      await waitFor(() => expect(screen.getByText('depositStatus.REFUNDED')).toBeDefined())
    } finally {
      vi.useRealTimers()
    }
  })

  // Codex r10 #3: la respuesta de cancelar sólo aporta cómo quedó el depósito; no pisa el «Historial» (sus nombres no vienen ahí).
  it('🔴 la respuesta de cancelar no borra los nombres del historial aunque falle la relectura', async () => {
    const log = [{ status: 'CONFIRMED', at: '2026-12-10T15:00:00.000Z', by: 'u1', byName: 'Ana Recepción' }]
    mockReservation = { ...createTestReservation('CONFIRMED'), depositAmount: 300, depositStatus: 'PAID', statusLog: log } as Reservation
    svc.cancelReservation.mockResolvedValueOnce(
      cancelada({
        refundStatus: 'PENDING',
        statusLog: [
          { ...log[0], byName: undefined },
          { status: 'CANCELLED', at: log[0].at, by: 'u1' },
        ],
      } as any),
    )
    await renderDetail()
    expect(screen.getByText(/Ana Recepción/)).toBeDefined()
    svc.getReservation.mockRejectedValue({ message: 'Network Error' })

    fireEvent.click(screen.getByText('actions.cancel'))
    const dialogo = await screen.findByRole('alertdialog')
    fireEvent.click(within(dialogo).getByRole('button', { name: 'detail.cancel.confirm' }))

    await waitFor(() => expect(screen.getByText('detail.deposit.refundInProgress')).toBeDefined())
    expect(screen.getByText(/Ana Recepción/)).toBeDefined()
    // Codex r11 #4: el «Historial» ya dice que se canceló, aunque la relectura falle (antes seguía diciendo sólo «Confirmada»).
    const historial = screen.getByText('detail.timeline').parentElement as HTMLElement
    expect(within(historial).getByText('status.CANCELLED')).toBeDefined()
  })

  it.each([
    ['en proceso', () => cancelada({ refundStatus: 'PENDING' }), 'detail.deposit.refundInProgress'],
    ['anticipo sin pagar', () => conAnticipo(), 'detail.prepayment.unpaid'],
  ])('🔴 %s y la consulta contesta 403: deja de consultar y lo dice', async (_caso, reserva, loUltimo) => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      mockReservation = reserva()
      await renderDetail()
      svc.getReservation.mockReset()
      svc.getReservation.mockRejectedValue({ response: { status: 403, data: { message: 'Sin permiso' } } })

      await act(() => vi.advanceTimersByTimeAsync(31_000))
      await waitFor(() => expect(screen.getByText('loadFailure.forbidden')).toBeDefined())
      const llamadas = svc.getReservation.mock.calls.length
      await act(() => vi.advanceTimersByTimeAsync(120_000))
      expect(svc.getReservation).toHaveBeenCalledTimes(llamadas)
      // Lo último que se supo sigue a la vista.
      expect(screen.getByText(loUltimo)).toBeDefined()
    } finally {
      vi.useRealTimers()
    }
  })

  it('los textos', () => {
    expect(reservationsEs.detail.deposit.refundInProgress).toBe('En proceso: se termina sola')
    expect(reservationsEs.depositStatus.FORFEITED).toBe('Retenido')
    expect(reservationsEn.detail.deposit.refundFailed).toBe('Could not refund')
  })
})

describe('ReservationDetail — Action Buttons by Status', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('PENDING: shows Confirm and Cancel; hides Check-in, Complete', async () => {
    mockReservation = createTestReservation('PENDING')
    await renderDetail()

    expect(screen.getByText('actions.confirm')).toBeDefined()
    expect(screen.getByText('actions.cancel')).toBeDefined()
    expect(screen.getByText('actions.reschedule')).toBeDefined()
    expect(screen.queryByText('actions.checkIn')).toBeNull()
    expect(screen.queryByText('actions.complete')).toBeNull()
  })

  it('CONFIRMED: shows Check-in, Cancel, Reschedule, No-Show; hides Confirm', async () => {
    mockReservation = createTestReservation('CONFIRMED')
    await renderDetail()

    expect(screen.getByText('actions.checkIn')).toBeDefined()
    expect(screen.getByText('actions.cancel')).toBeDefined()
    expect(screen.getByText('actions.reschedule')).toBeDefined()
    expect(screen.getByText('actions.markNoShow')).toBeDefined()
    expect(screen.queryByText('actions.confirm')).toBeNull()
  })

  it('CHECKED_IN: shows Complete; hides Confirm, Check-in', async () => {
    mockReservation = createTestReservation('CHECKED_IN')
    await renderDetail()

    expect(screen.getByText('actions.complete')).toBeDefined()
    expect(screen.queryByText('actions.confirm')).toBeNull()
    expect(screen.queryByText('actions.checkIn')).toBeNull()
    // Cancel and Reschedule should also be hidden for CHECKED_IN
    expect(screen.queryByText('actions.cancel')).toBeNull()
    expect(screen.queryByText('actions.reschedule')).toBeNull()
  })

  it('COMPLETED: no action buttons', async () => {
    mockReservation = createTestReservation('COMPLETED')
    await renderDetail()

    expect(screen.queryByText('actions.confirm')).toBeNull()
    expect(screen.queryByText('actions.checkIn')).toBeNull()
    expect(screen.queryByText('actions.complete')).toBeNull()
    expect(screen.queryByText('actions.cancel')).toBeNull()
    expect(screen.queryByText('actions.reschedule')).toBeNull()
    expect(screen.queryByText('actions.markNoShow')).toBeNull()
  })

  it('CANCELLED: no action buttons', async () => {
    mockReservation = createTestReservation('CANCELLED')
    await renderDetail()

    expect(screen.queryByText('actions.confirm')).toBeNull()
    expect(screen.queryByText('actions.checkIn')).toBeNull()
    expect(screen.queryByText('actions.complete')).toBeNull()
    expect(screen.queryByText('actions.cancel')).toBeNull()
  })

  it('NO_SHOW: ningún botón de las otras transiciones; con reservations:update sólo aparece «Sí llegó»', async () => {
    mockReservation = createTestReservation('NO_SHOW')
    await renderDetail()

    expect(screen.queryByText('actions.confirm')).toBeNull()
    expect(screen.queryByText('actions.checkIn')).toBeNull()
    expect(screen.queryByText('actions.complete')).toBeNull()
    expect(screen.queryByText('actions.cancel')).toBeNull()
    expect(screen.queryByText('actions.reschedule')).toBeNull()
    expect(screen.queryByText('actions.markNoShow')).toBeNull()
    expect(screen.getByRole('button', { name: 'undoNoShow.button' })).toBeInTheDocument()
  })

  // hz:0e9fdf20:D10: cada botón pide el permiso que el SERVIDOR exige; con «cancelar» quitado, tocarlo sólo daba un error.
  const BOTONES = ['confirm', 'checkIn', 'complete', 'reschedule', 'markNoShow', 'cancel'].map(a => `actions.${a}`)
  it.each([
    ['PENDING', ['reservations:update'], ['actions.confirm', 'actions.reschedule']],
    ['PENDING', ['reservations:cancel'], ['actions.cancel']],
    ['PENDING', [], []],
    ['CONFIRMED', ['reservations:update'], ['actions.checkIn', 'actions.reschedule', 'actions.markNoShow']],
    ['CONFIRMED', ['reservations:cancel'], ['actions.cancel']],
    ['CONFIRMED', [], []],
    ['CHECKED_IN', ['reservations:cancel'], []],
  ] as const)('🔴 %s con %j sólo enseña %j', async (status, permisos, esperados) => {
    access.allowed = ['reservations:read', ...permisos]
    mockReservation = createTestReservation(status)
    await renderDetail()

    expect(BOTONES.filter(b => screen.queryByText(b))).toEqual(esperados)
  })

  it('NO_SHOW sin reservations:update: no hay «Sí llegó»', async () => {
    access.allowed = ['reservations:read']
    mockReservation = createTestReservation('NO_SHOW')
    await renderDetail()

    expect(screen.queryByRole('button', { name: 'undoNoShow.button' })).toBeNull()
  })

  it.each(['PENDING', 'CONFIRMED', 'CHECKED_IN', 'COMPLETED', 'CANCELLED'] as const)('%s: «Sí llegó» no aparece', async status => {
    mockReservation = createTestReservation(status)
    await renderDetail()

    expect(screen.queryByRole('button', { name: 'undoNoShow.button' })).toBeNull()
  })
})

// Regression — multi-service appointments (Square pattern) must list EVERY
// booked service, not just the lead one. This is the exact bug from prod:
// a booking of "Baby Boomer + Manicure/Pedicure/Spa (Gel semipermanente)"
// showed only the modifier because the 2nd service lived in productIds[] and
// was never rendered. See avoqado-server reservation.dashboard.service
// `attachServices`.
// hz:ea4f509b:D2 (dirección del founder, 7-dic): el panel actúa sobre la reserva que enseña. Si ya cambió de clase (otra pestaña, la
// clienta desde su liga, el MCP), el SERVIDOR contesta 409 RESERVATION_CHANGED sin tocar nada: se avisa y el panel va a la vigente.
describe('ReservationDetail — la reserva cambió mientras tanto', () => {
  const CAMBIADA = {
    response: {
      status: 409,
      data: {
        code: 'RESERVATION_CHANGED',
        message: 'La reserva cambió: ahora es Yoga sáb 10 de oct, 10:00 (RES-NUEVA). Revisa y vuelve a intentarlo.',
        details: { reservationId: 'res-nueva', confirmationCode: 'RES-NUEVA', status: 'CONFIRMED' },
      },
    },
  }

  beforeEach(() => {
    toast.mockClear()
    mockNavigate.mockClear()
    mockReservation = createTestReservation('CONFIRMED')
  })

  it('Check-in: avisa con el texto del servidor, vuelve a leer y se va a la reserva vigente', async () => {
    svc.checkIn.mockRejectedValueOnce(CAMBIADA)
    await renderDetail()
    const leidas = svc.getReservation.mock.calls.length
    fireEvent.click(screen.getByText('actions.checkIn'))
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: CAMBIADA.response.data.message, variant: 'destructive' })),
    )
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/venues/test/reservations/res-nueva', { replace: true }))
    await waitFor(() => expect(svc.getReservation.mock.calls.length).toBeGreaterThan(leidas))
  })

  it('Cancelar: no cancela la vigente; cierra el diálogo y se va a la reserva vigente', async () => {
    svc.cancelReservation.mockRejectedValueOnce(CAMBIADA)
    await renderDetail()
    fireEvent.click(screen.getByText('actions.cancel'))
    const dialogo = await screen.findByRole('alertdialog')
    fireEvent.click(within(dialogo).getByRole('button', { name: 'detail.cancel.confirm' }))
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/venues/test/reservations/res-nueva', { replace: true }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(svc.cancelReservation).toHaveBeenCalledTimes(1)
  })

  it('ya la completó otra persona: lo dice sin error y vuelve a leer, sin moverse', async () => {
    svc.checkIn.mockRejectedValueOnce({
      response: {
        status: 400,
        data: {
          code: 'RESERVATION_INVALID_TRANSITION',
          message: 'No se puede cambiar de COMPLETED a CHECKED_IN',
          details: { status: 'COMPLETED' },
        },
      },
    })
    await renderDetail()
    const leidas = svc.getReservation.mock.calls.length
    fireEvent.click(screen.getByText('actions.checkIn'))
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: 'toasts.alreadyChanged' }))
    await waitFor(() => expect(svc.getReservation.mock.calls.length).toBeGreaterThan(leidas))
    expect(mockNavigate).not.toHaveBeenCalled()
  })

  it('otro error (no RESERVATION_CHANGED) sigue como hoy: sólo el aviso, sin moverse', async () => {
    svc.checkIn.mockRejectedValueOnce({ response: { status: 409, data: { code: 'OTRA_COSA', message: 'No se puede' } } })
    await renderDetail()
    fireEvent.click(screen.getByText('actions.checkIn'))
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'No se puede' })))
    expect(mockNavigate).not.toHaveBeenCalled()
  })
})

describe('ReservationDetail — Services breakdown', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('lists ALL booked services with their nested modifiers (multi-service)', async () => {
    mockReservation = {
      ...createTestReservation('CONFIRMED'),
      productId: 'svc-baby-boomer',
      product: { id: 'svc-baby-boomer', name: 'Baby Boomer', price: 150 },
      productIds: ['svc-baby-boomer', 'svc-mani-pedi-spa'],
      services: [
        { id: 'svc-baby-boomer', name: 'Baby Boomer', price: 150, duration: 25 },
        { id: 'svc-mani-pedi-spa', name: 'Manicure + Pedicure + Spa', price: 800, duration: 70 },
      ],
      modifiers: [
        {
          id: 'mod-gel',
          productId: 'svc-mani-pedi-spa',
          name: 'Gel semipermanente',
          quantity: 1,
          price: 220,
          createdAt: '2026-03-15T09:00:00.000Z',
        },
      ],
    }
    await renderDetail()

    // BOTH services render (the old bug dropped the second one)
    expect(screen.getByText('Baby Boomer')).toBeDefined()
    expect(screen.getByText('Manicure + Pedicure + Spa')).toBeDefined()
    // The modifier still renders, tagged to its service
    expect(screen.getByText(/Gel semipermanente/)).toBeDefined()
    // Services section header is shown
    expect(screen.getByText('detail.sections.services')).toBeDefined()
  })

  it('falls back to the single product for legacy single-service rows', async () => {
    mockReservation = {
      ...createTestReservation('CONFIRMED'),
      productId: 'svc-legacy',
      product: { id: 'svc-legacy', name: 'Corte de cabello', price: 200 },
      // no `services` / `productIds` — legacy shape
    }
    await renderDetail()

    expect(screen.getByText('Corte de cabello')).toBeDefined()
    expect(screen.getByText('detail.sections.services')).toBeDefined()
  })

  // D27: el SERVIDOR manda el precio como Decimal de Prisma, que en JSON llega como TEXTO ("250.00").
  // Antes el renglón decía «250» (String#toLocaleString ignora el formato); debe decir lo mismo que «Crear cita».
  it('el precio que llega como texto se ve con «$» y centavos, igual que en «Crear cita»', async () => {
    mockReservation = {
      ...createTestReservation('CONFIRMED'),
      productId: 'svc-corte',
      product: { id: 'svc-corte', name: 'Corte de cabello', price: '250.00' as unknown as number },
      services: [{ id: 'svc-corte', name: 'Corte de cabello', price: '250.00' as unknown as number, duration: 30 }],
      modifiers: [
        {
          id: 'mod-lavado',
          productId: 'svc-corte',
          name: 'Lavado',
          quantity: 2,
          price: '35.50' as unknown as number,
          createdAt: '2026-03-15T09:00:00.000Z',
        },
      ],
    }
    await renderDetail()

    expect(screen.getByText(Currency(250))).toBeInTheDocument()
    expect(screen.getByText(`+${Currency(71)}`)).toBeInTheDocument()
    expect(screen.queryByText('250.00')).toBeNull()
  })
})

// D4 — «Sí llegó»: deshacer un «No asistió» con una confirmación que dice exactamente qué se revierte, y el pendiente que
// una persona tiene que resolver (con «Marcar resuelto»). Los renglones y los textos de pendientes son del plan.
describe('ReservationDetail — «Sí llegó» (deshacer un No Show)', () => {
  const PLAN_LIMPIO = { creditToReconsume: 0, clearFee: false, restoreDeposit: false, pending: [] as string[] }
  const noShow = () => ({ ...createTestReservation('NO_SHOW'), classSessionId: 'sess-1', product: { id: 'p1', name: 'Yoga', price: null } })
  const corregida = (correction: Partial<NonNullable<Reservation['noShowCorrection']>> = {}): Reservation => ({
    ...createTestReservation('CHECKED_IN'),
    classSessionId: 'sess-1',
    product: { id: 'p1', name: 'Yoga', price: null },
    noShowCorrection: {
      pending: ['CLASS_UNPAID'],
      resolvedAt: null,
      source: 'DASHBOARD',
      createdAt: '2026-03-15T14:40:00.000Z',
      ...correction,
    },
  })
  const tocarSiLlego = async () => {
    fireEvent.click(screen.getByRole('button', { name: 'undoNoShow.button' }))
    return screen.findByRole('alertdialog')
  }

  beforeEach(() => {
    vi.clearAllMocks()
    svc.previewUndoNoShow.mockResolvedValue({ plan: PLAN_LIMPIO })
  })

  it('pide la vista previa y la confirmación enseña SÓLO los renglones que aplican (clase y multa, no depósito)', async () => {
    mockReservation = noShow()
    svc.previewUndoNoShow.mockResolvedValue({ plan: { creditToReconsume: 1, clearFee: true, restoreDeposit: false, pending: [] } })
    await renderDetail()

    const dialogo = await tocarSiLlego()

    expect(svc.previewUndoNoShow).toHaveBeenCalledWith('test-venue', 'res-test-1')
    expect(within(dialogo).getByText('undoNoShow.title:{"name":"Test Guest","className":"Yoga","time":"14:00"}')).toBeInTheDocument()
    expect(within(dialogo).getByText('undoNoShow.rows.credit:{"count":1}')).toBeInTheDocument()
    expect(within(dialogo).getByText('undoNoShow.rows.fee')).toBeInTheDocument()
    expect(within(dialogo).getByText('undoNoShow.rows.log')).toBeInTheDocument()
    expect(within(dialogo).queryByText('undoNoShow.rows.deposit')).toBeNull()
    // Sin pendientes en el plan: no se asusta a nadie con una sección de pendientes.
    expect(within(dialogo).queryByText('undoNoShow.pendingIntro')).toBeNull()
    expect(svc.undoNoShow).not.toHaveBeenCalled()
  })

  it('cuando el plan trae pendientes, la confirmación los dice con su texto (y el depósito sí aparece si aplica)', async () => {
    mockReservation = noShow()
    svc.previewUndoNoShow.mockResolvedValue({
      plan: { creditToReconsume: 0, clearFee: false, restoreDeposit: true, pending: ['CLASS_UNPAID'] },
    })
    await renderDetail()

    const dialogo = await tocarSiLlego()

    expect(within(dialogo).getByText('undoNoShow.rows.deposit')).toBeInTheDocument()
    expect(within(dialogo).queryByText(/undoNoShow\.rows\.credit/)).toBeNull()
    expect(within(dialogo).queryByText('undoNoShow.rows.fee')).toBeNull()
    expect(within(dialogo).getByText('undoNoShow.pendingIntro')).toBeInTheDocument()
    expect(within(dialogo).getByText('undoNoShow.pending.CLASS_UNPAID')).toBeInTheDocument()
  })

  it('con monto de multa, monto de depósito y nombre del paquete, los renglones los dicen (formato de dinero del repo)', async () => {
    mockReservation = noShow()
    svc.previewUndoNoShow.mockResolvedValue({
      plan: {
        creditToReconsume: 1,
        clearFee: true,
        restoreDeposit: true,
        pending: [],
        feeAmount: 50,
        depositAmount: 100,
        packName: 'Paquete 5 clases',
      },
    })
    await renderDetail()

    const dialogo = await tocarSiLlego()

    expect(within(dialogo).getByText('undoNoShow.rows.creditPack:{"count":1,"packName":"Paquete 5 clases"}')).toBeInTheDocument()
    expect(within(dialogo).getByText(`undoNoShow.rows.feeAmount:{"amount":"${Currency(50)}"}`)).toBeInTheDocument()
    expect(within(dialogo).getByText(`undoNoShow.rows.depositAmount:{"amount":"${Currency(100)}"}`)).toBeInTheDocument()
    // Los renglones genéricos no se repiten cuando ya hay uno con el dato.
    expect(within(dialogo).queryByText(/^undoNoShow\.rows\.credit:/)).toBeNull()
    expect(within(dialogo).queryByText('undoNoShow.rows.fee')).toBeNull()
    expect(within(dialogo).queryByText('undoNoShow.rows.deposit')).toBeNull()
  })

  it('con los datos en null (o un plan viejo que no trae las llaves) los renglones quedan genéricos', async () => {
    mockReservation = noShow()
    svc.previewUndoNoShow.mockResolvedValue({
      plan: {
        creditToReconsume: 2,
        clearFee: true,
        restoreDeposit: true,
        pending: [],
        feeAmount: null,
        depositAmount: null,
        packName: null,
      },
    })
    await renderDetail()

    const dialogo = await tocarSiLlego()

    expect(within(dialogo).getByText('undoNoShow.rows.credit:{"count":2}')).toBeInTheDocument()
    expect(within(dialogo).getByText('undoNoShow.rows.fee')).toBeInTheDocument()
    expect(within(dialogo).getByText('undoNoShow.rows.deposit')).toBeInTheDocument()
  })

  it('«Cancelar» cierra sin escribir nada', async () => {
    mockReservation = noShow()
    await renderDetail()
    const dialogo = await tocarSiLlego()

    fireEvent.click(within(dialogo).getByRole('button', { name: 'cancel' }))

    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(svc.undoNoShow).not.toHaveBeenCalled()
  })

  it('«Sí, llegó» deshace, avisa «Llegada corregida», refresca las listas y deja el pendiente a la vista', async () => {
    mockReservation = noShow()
    svc.previewUndoNoShow.mockResolvedValue({ plan: { ...PLAN_LIMPIO, pending: ['CLASS_UNPAID'] } })
    svc.undoNoShow.mockImplementation(async () => {
      mockReservation = corregida()
      return {
        outcome: 'UNDONE',
        reservation: mockReservation,
        plan: PLAN_LIMPIO,
        correction: { id: 'c1', pending: ['CLASS_UNPAID'], resolvedAt: null },
      }
    })
    const { qc } = await renderDetail()
    const invalidar = vi.spyOn(qc, 'invalidateQueries')
    const dialogo = await tocarSiLlego()

    fireEvent.click(within(dialogo).getByRole('button', { name: 'undoNoShow.confirm' }))

    await waitFor(() => expect(svc.undoNoShow).toHaveBeenCalledWith('test-venue', 'res-test-1'))
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'undoNoShow.success' })))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    for (const queryKey of [
      ['reservation', 'test-venue', 'res-test-1'],
      ['reservations', 'test-venue'],
      ['class-session', 'test-venue', 'sess-1'],
      ['class-sessions', 'test-venue'],
      ['reservation-calendar', 'test-venue'],
    ]) {
      expect(invalidar).toHaveBeenCalledWith({ queryKey })
    }
    // La reserva se vuelve a leer: ya no es un No Show y el aviso del pendiente queda visible.
    expect(await screen.findByRole('button', { name: 'undoNoShow.resolve' })).toBeInTheDocument()
    expect(screen.getByText('undoNoShow.pending.CLASS_UNPAID')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'undoNoShow.button' })).toBeNull()
  })

  it('tras deshacer con un pendiente abierto, el aviso de éxito lleva el texto del pendiente (desde la lista la fila desaparece)', async () => {
    mockReservation = noShow()
    svc.undoNoShow.mockResolvedValue({
      outcome: 'UNDONE',
      reservation: noShow(),
      plan: PLAN_LIMPIO,
      correction: { id: 'c1', pending: ['CLASS_UNPAID', 'FEE_CAPTURED'], resolvedAt: null },
    })
    await renderDetail()
    const dialogo = await tocarSiLlego()

    fireEvent.click(within(dialogo).getByRole('button', { name: 'undoNoShow.confirm' }))

    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith({
        title: 'undoNoShow.success',
        description: 'undoNoShow.pending.CLASS_UNPAID · undoNoShow.pending.FEE_CAPTURED',
      }),
    )
  })

  it('tras deshacer SIN pendientes (o con la corrección ya resuelta), el aviso de éxito no lleva descripción', async () => {
    mockReservation = noShow()
    svc.undoNoShow.mockResolvedValue({
      outcome: 'UNDONE',
      reservation: noShow(),
      plan: PLAN_LIMPIO,
      correction: { id: 'c1', pending: ['CLASS_UNPAID'], resolvedAt: '2026-03-15T15:00:00.000Z' },
    })
    await renderDetail()
    const dialogo = await tocarSiLlego()

    fireEvent.click(within(dialogo).getByRole('button', { name: 'undoNoShow.confirm' }))

    await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: 'undoNoShow.success', description: undefined }))
  })

  // hz:ea4f509b:D2 (Codex r2 #5): su lugar ya lo tenía otra persona; la corrección no se lo regresa y lo dice.
  it('si otra persona ya tenía su lugar, el aviso de éxito lo dice', async () => {
    mockReservation = noShow()
    svc.undoNoShow.mockResolvedValue({
      outcome: 'UNDONE',
      reservation: noShow(),
      plan: PLAN_LIMPIO,
      correction: { id: 'c1', pending: [], resolvedAt: null },
      lugaresQuitados: ['0-1'],
    })
    await renderDetail()
    const dialogo = await tocarSiLlego()

    fireEvent.click(within(dialogo).getByRole('button', { name: 'undoNoShow.confirm' }))

    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith({ title: 'undoNoShow.success', description: 'undoNoShow.spotsTaken:{"count":1}' }),
    )
  })

  it('si otra persona ya la había corregido (ALREADY_UNDONE) lo dice y no anuncia un éxito nuevo', async () => {
    mockReservation = noShow()
    svc.undoNoShow.mockResolvedValue({
      outcome: 'ALREADY_UNDONE',
      reservation: noShow(),
      plan: PLAN_LIMPIO,
      correction: { id: 'c1', pending: [], resolvedAt: null },
    })
    await renderDetail()
    const dialogo = await tocarSiLlego()

    fireEvent.click(within(dialogo).getByRole('button', { name: 'undoNoShow.confirm' }))

    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'undoNoShow.alreadyUndone' })))
    expect(toast).not.toHaveBeenCalledWith(expect.objectContaining({ title: 'undoNoShow.success' }))
  })

  it('si el servidor rechaza el deshacer (409 NOT_APPLICABLE), sale el texto traducido —no el crudo del servidor—, el diálogo se cierra y se refresca', async () => {
    mockReservation = noShow()
    svc.undoNoShow.mockRejectedValue({
      response: { status: 409, data: { code: 'NO_SHOW_UNDO_NOT_APPLICABLE', message: 'La reservacion cambio mientras se corregia' } },
    })
    const { qc } = await renderDetail()
    const invalidar = vi.spyOn(qc, 'invalidateQueries')
    const dialogo = await tocarSiLlego()

    fireEvent.click(within(dialogo).getByRole('button', { name: 'undoNoShow.confirm' }))

    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'undoNoShow.notApplicable', variant: 'destructive' })),
    )
    expect(toast).not.toHaveBeenCalledWith(expect.objectContaining({ description: 'La reservacion cambio mientras se corregia' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(invalidar).toHaveBeenCalledWith({ queryKey: ['reservation', 'test-venue', 'res-test-1'] })
  })

  it('un código que el panel no conoce sí muestra el mensaje del servidor (último recurso)', async () => {
    mockReservation = noShow()
    svc.undoNoShow.mockRejectedValue({ response: { status: 409, data: { code: 'ALGO_NUEVO', message: 'Mensaje crudo del servidor' } } })
    await renderDetail()
    const dialogo = await tocarSiLlego()

    fireEvent.click(within(dialogo).getByRole('button', { name: 'undoNoShow.confirm' }))

    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'Mensaje crudo del servidor', variant: 'destructive' })),
    )
  })

  it('una reserva de un pase (409 PASS_BOOKING en la vista previa) no abre la confirmación: dice que se corrige desde su app', async () => {
    mockReservation = noShow()
    svc.previewUndoNoShow.mockRejectedValue({
      response: {
        status: 409,
        data: { code: 'NO_SHOW_UNDO_PASS_BOOKING', message: 'Esta reserva vino de un pase (TotalPass/Wellhub); corrígela desde su app' },
      },
    })
    await renderDetail()

    fireEvent.click(screen.getByRole('button', { name: 'undoNoShow.button' }))

    expect(await screen.findByText('undoNoShow.passBooking')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'undoNoShow.confirm' })).toBeNull()
    expect(svc.undoNoShow).not.toHaveBeenCalled()
  })

  // hz:05efe1a4:D3: una reserva sin clase es una cita; con clase, las llaves de siempre (las pruebas de alrededor).
  it('en una cita, el renglón del paquete y el pendiente usan sus textos de cita', async () => {
    mockReservation = { ...noShow(), classSessionId: null }
    svc.previewUndoNoShow.mockResolvedValue({ plan: { ...PLAN_LIMPIO, creditToReconsume: 1, pending: ['CREDIT_NOT_RECONSUMED'] } })
    await renderDetail()
    const dialogo = await tocarSiLlego()
    expect(within(dialogo).getByText('undoNoShow.rows.credit:{"count":1,"context":"cita"}')).toBeInTheDocument()

    const t = createInstance()
    await t.init({
      lng: 'es',
      ns: ['reservations'],
      defaultNS: 'reservations',
      resources: { es: { reservations: reservationsEs }, en: { reservations: reservationsEn } },
    })
    const textos = (lng: string) => {
      const f = t.getFixedT(lng)
      return [
        f('undoNoShow.rows.credit', { count: 1, context: 'cita' }),
        f('undoNoShow.rows.credit', { count: 2, context: 'cita' }),
        f('undoNoShow.rows.creditPack', { count: 2, packName: 'Faciales', context: 'cita' }),
        f('undoNoShow.pending.CREDIT_NOT_RECONSUMED', { context: 'cita' }),
        // Lo que no habla de clase no tiene variante: sale el de siempre.
        f('undoNoShow.pending.FEE_CAPTURED', { context: 'cita' }) === f('undoNoShow.pending.FEE_CAPTURED'),
      ]
    }
    expect(textos('es')).toEqual([
      'Cita: se le vuelve a descontar 1 crédito de su paquete.',
      'Cita: se le vuelven a descontar 2 créditos de su paquete.',
      'Cita: se le vuelven a descontar 2 de “Faciales”.',
      'No había crédito que descontar: cóbrala o regálala',
      true,
    ])
    expect(textos('en')).toEqual([
      'Appointment: 1 credit is charged again to their pack.',
      'Appointment: 2 credits are charged again to their pack.',
      'Appointment: 2 charged again to “Faciales”.',
      'There was no credit left to charge: charge it or gift it',
      true,
    ])
  })

  it('si la vista previa dice que ya no aplica (409 NOT_APPLICABLE: otra persona la corrigió), se avisa y la pantalla se vuelve a leer', async () => {
    mockReservation = noShow()
    svc.previewUndoNoShow.mockRejectedValue({
      response: { status: 409, data: { code: 'NO_SHOW_UNDO_NOT_APPLICABLE', message: 'Esta reservacion ya se corrigio una vez' } },
    })
    const { qc } = await renderDetail()
    const invalidar = vi.spyOn(qc, 'invalidateQueries')

    fireEvent.click(screen.getByRole('button', { name: 'undoNoShow.button' }))

    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'undoNoShow.notApplicable', variant: 'destructive' })),
    )
    expect(invalidar).toHaveBeenCalledWith({ queryKey: ['reservation', 'test-venue', 'res-test-1'] })
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  it('con una corrección SIN resolver muestra la franja con sus pendientes y «Marcar resuelto»; al resolver desaparece', async () => {
    mockReservation = corregida({ pending: ['CREDIT_NOT_RECONSUMED', 'FEE_CAPTURED'] })
    svc.resolveNoShowCorrection.mockImplementation(async () => {
      mockReservation = corregida({ pending: ['CREDIT_NOT_RECONSUMED', 'FEE_CAPTURED'], resolvedAt: '2026-03-15T15:00:00.000Z' })
      return { resolvedAt: '2026-03-15T15:00:00.000Z' }
    })
    const { qc } = await renderDetail()
    const invalidar = vi.spyOn(qc, 'invalidateQueries')

    expect(screen.getByText('undoNoShow.pending.CREDIT_NOT_RECONSUMED')).toBeInTheDocument()
    expect(screen.getByText('undoNoShow.pending.FEE_CAPTURED')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'undoNoShow.resolve' }))

    await waitFor(() => expect(svc.resolveNoShowCorrection).toHaveBeenCalledWith('test-venue', 'res-test-1'))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'undoNoShow.resolve' })).toBeNull())
    expect(screen.queryByText('undoNoShow.pending.FEE_CAPTURED')).toBeNull()
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'undoNoShow.resolved' }))
    expect(invalidar).toHaveBeenCalledWith({ queryKey: ['reservation', 'test-venue', 'res-test-1'] })
  })

  it('sin reservations:update la franja se ve (es información) pero «Marcar resuelto» no', async () => {
    access.allowed = ['reservations:read']
    mockReservation = corregida()
    await renderDetail()

    expect(screen.getByText('undoNoShow.pending.CLASS_UNPAID')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'undoNoShow.resolve' })).toBeNull()
  })

  it('una corrección limpia (sin pendientes) o ya resuelta no pone franja: sólo la notita «corregido»', async () => {
    mockReservation = corregida({ pending: [] })
    const limpia = await renderDetail()
    expect(screen.queryByRole('button', { name: 'undoNoShow.resolve' })).toBeNull()
    expect(screen.getByText(/^undoNoShow\.correctedNote/)).toBeInTheDocument()
    limpia.unmount()

    mockReservation = corregida({ pending: ['CLASS_UNPAID'], resolvedAt: '2026-03-15T15:00:00.000Z' })
    await renderDetail()
    expect(screen.queryByRole('button', { name: 'undoNoShow.resolve' })).toBeNull()
    expect(screen.queryByText('undoNoShow.pending.CLASS_UNPAID')).toBeNull()
  })

  it('la notita dice quién corrigió: por la persona, por el kiosco (sin nombre y source KIOSK) o sin «por» si no hay a quién nombrar', async () => {
    mockReservation = corregida({ pending: [], actorName: 'Ana' })
    const conPersona = await renderDetail()
    expect(screen.getByText('undoNoShow.correctedNote:{"date":"2026-03-15","time":"14:40","actor":"Ana"}')).toBeInTheDocument()
    conPersona.unmount()

    mockReservation = corregida({ pending: [], actorName: null, source: 'KIOSK' })
    const conKiosco = await renderDetail()
    expect(screen.getByText('undoNoShow.correctedNote:{"date":"2026-03-15","time":"14:40","actor":"undoNoShow.kiosk"}')).toBeInTheDocument()
    conKiosco.unmount()

    mockReservation = corregida({ pending: [], actorName: null, source: 'DASHBOARD' })
    await renderDetail()
    expect(screen.getByText('undoNoShow.correctedNoteNoActor:{"date":"2026-03-15","time":"14:40"}')).toBeInTheDocument()
  })

  it('una reserva que nunca se corrigió no muestra franja ni notita', async () => {
    mockReservation = createTestReservation('CONFIRMED')
    await renderDetail()

    expect(screen.queryByRole('button', { name: 'undoNoShow.resolve' })).toBeNull()
    expect(screen.queryByText(/^undoNoShow\.correctedNote/)).toBeNull()
  })

  // Doble clic (full-testing, 28-oct): el `isPending` de React llega después del segundo clic, así que `disabled` no alcanza.
  // `fireEvent.click` seguidos = el segundo clic sale antes de que React vuelva a pintar. Cada prueba también comprueba que
  // el candado se SUELTA al terminar (si no, el botón quedaría muerto tras un error).
  describe('doble clic: una sola petición', () => {
    const diferida = () => {
      let rechazar!: (error: unknown) => void
      const promesa = new Promise<never>((_resolver, reject) => {
        rechazar = reject
      })
      return { promesa, rechazar }
    }
    const ERROR_CUALQUIERA = { response: { status: 500, data: { code: 'ALGO_NUEVO', message: 'Mensaje del servidor' } } }

    it('«Sí llegó» (vista previa): dos clics seguidos piden UNA vista previa; al terminar se puede volver a pedir', async () => {
      mockReservation = noShow()
      const primera = diferida()
      svc.previewUndoNoShow.mockReturnValueOnce(primera.promesa)
      await renderDetail()
      const boton = screen.getByRole('button', { name: 'undoNoShow.button' })

      fireEvent.click(boton)
      fireEvent.click(boton)
      await waitFor(() => expect(svc.previewUndoNoShow).toHaveBeenCalledTimes(1))
      primera.rechazar(ERROR_CUALQUIERA)
      await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive' })))
      expect(svc.previewUndoNoShow).toHaveBeenCalledTimes(1)

      await waitFor(() => expect(screen.getByRole('button', { name: 'undoNoShow.button' })).toBeEnabled())
      await tocarSiLlego()
      expect(svc.previewUndoNoShow).toHaveBeenCalledTimes(2)
    })

    it('«Sí, llegó» (aplicar): dos clics seguidos deshacen UNA vez; al terminar se puede volver a intentar', async () => {
      mockReservation = noShow()
      const primera = diferida()
      svc.undoNoShow.mockReturnValueOnce(primera.promesa)
      await renderDetail()
      const dialogo = await tocarSiLlego()
      const confirmar = within(dialogo).getByRole('button', { name: 'undoNoShow.confirm' })

      fireEvent.click(confirmar)
      fireEvent.click(confirmar)
      await waitFor(() => expect(svc.undoNoShow).toHaveBeenCalledTimes(1))
      primera.rechazar(ERROR_CUALQUIERA)
      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
      expect(svc.undoNoShow).toHaveBeenCalledTimes(1)

      // El `isPending` vuelve a React un instante después de cerrar el diálogo: se espera el botón habilitado, no el candado.
      await waitFor(() => expect(screen.getByRole('button', { name: 'undoNoShow.button' })).toBeEnabled())
      const otraVez = await tocarSiLlego()
      fireEvent.click(within(otraVez).getByRole('button', { name: 'undoNoShow.confirm' }))
      await waitFor(() => expect(svc.undoNoShow).toHaveBeenCalledTimes(2))
    })

    it('«Marcar resuelto»: dos clics seguidos resuelven UNA vez; al terminar se puede volver a intentar', async () => {
      mockReservation = corregida()
      const primera = diferida()
      svc.resolveNoShowCorrection.mockReturnValueOnce(primera.promesa)
      await renderDetail()
      const boton = screen.getByRole('button', { name: 'undoNoShow.resolve' })

      fireEvent.click(boton)
      fireEvent.click(boton)
      await waitFor(() => expect(svc.resolveNoShowCorrection).toHaveBeenCalledTimes(1))
      primera.rechazar(ERROR_CUALQUIERA)
      await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive' })))
      expect(svc.resolveNoShowCorrection).toHaveBeenCalledTimes(1)

      await waitFor(() => expect(screen.getByRole('button', { name: 'undoNoShow.resolve' })).toBeEnabled())
      fireEvent.click(screen.getByRole('button', { name: 'undoNoShow.resolve' }))
      await waitFor(() => expect(svc.resolveNoShowCorrection).toHaveBeenCalledTimes(2))
    })
  })
})

// Encargo e781ce: reagendar movía la cita ~6 h (hora sin zona leída en UTC) y lo marcado
// («Notificación push») no le avisaba a nadie.
describe('ReservationDetail — Reagendar', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    svc.getReservation.mockImplementation(async () => mockReservation)
    svc.reschedule.mockResolvedValue({})
    zona.valor = 'America/Mexico_City'
  })

  async function abrirReagendar(qc?: QueryClient) {
    const ficha = await renderDetail(undefined, qc)
    fireEvent.click(screen.getByText('actions.reschedule'))
    await screen.findAllByText('detail.reschedule.title')
    return ficha
  }

  it('manda la hora del negocio como UTC: 15:00 en CDMX = 21:00Z', async () => {
    mockReservation = createTestReservation('CONFIRMED')
    await abrirReagendar()
    const [inicio, fin] = document.querySelectorAll('input[type="datetime-local"]')
    fireEvent.change(inicio, { target: { value: '2026-11-12T15:00' } })
    fireEvent.change(fin, { target: { value: '2026-11-12T16:00' } })
    fireEvent.click(screen.getByText('detail.reschedule.confirm'))

    await waitFor(() => expect(svc.reschedule).toHaveBeenCalledTimes(1))
    expect(svc.reschedule).toHaveBeenCalledWith(
      'test-venue',
      'res-test-1',
      expect.objectContaining({
        startsAt: '2026-11-12T21:00:00.000Z',
        endsAt: '2026-11-12T22:00:00.000Z',
        notificationChannel: 'whatsapp',
      }),
    )
  })

  it('ya no ofrece «Notificación push» y, sin teléfono, viene marcado el correo y no se ofrece WhatsApp', async () => {
    mockReservation = { ...createTestReservation('CONFIRMED'), guestPhone: null }
    await abrirReagendar()
    expect(screen.queryByText('detail.reschedule.channels.push')).toBeNull()
    expect(screen.queryByText('detail.reschedule.channels.whatsapp')).toBeNull()
    expect(screen.queryByText('detail.reschedule.noContact')).toBeNull()
    const correo = document.getElementById('reschedule-channel-email')
    expect(correo?.getAttribute('data-state')).toBe('checked')
  })

  // hz:b9e7d269:D2: se podía elegir WhatsApp, salía «Reservación reagendada» y al cliente no le llegaba nada.
  it('🔴 sin teléfono ni correo sólo queda «Sin notificación», y dice por qué', async () => {
    mockReservation = { ...createTestReservation('CONFIRMED'), guestPhone: null, guestEmail: null }
    await abrirReagendar()
    expect(screen.getAllByRole('radio')).toHaveLength(1)
    expect(document.getElementById('reschedule-channel-none')?.getAttribute('data-state')).toBe('checked')
    expect(screen.getByText('detail.reschedule.noContact')).toBeDefined()
  })

  // Medido en el banco (16-nov): un doble clic mandaba dos POST y dos WhatsApp al cliente.
  it('un doble clic en «Confirmar» manda una sola petición', async () => {
    mockReservation = createTestReservation('CONFIRMED')
    let terminar: (v: unknown) => void = () => {}
    svc.reschedule.mockImplementation(() => new Promise(resolve => (terminar = resolve)))
    await abrirReagendar()
    const [inicio, fin] = document.querySelectorAll('input[type="datetime-local"]')
    fireEvent.change(inicio, { target: { value: '2026-11-12T15:00' } })
    fireEvent.change(fin, { target: { value: '2026-11-12T16:00' } })
    const confirmar = screen.getByText('detail.reschedule.confirm')
    fireEvent.click(confirmar)
    fireEvent.click(confirmar)

    await waitFor(() => expect(svc.reschedule).toHaveBeenCalledTimes(1))
    terminar({})
    await new Promise(r => setTimeout(r, 0))
    expect(svc.reschedule).toHaveBeenCalledTimes(1)
  })

  // hz:4088e050:D6: otra persona la movió con la ventana abierta y la ficha ya se releyó por detrás.
  it('🔴 manda el horario que tenía al abrir la ventana; si ya no es ése, lo dice, cierra y relee', async () => {
    const alAbrir = createTestReservation('CONFIRMED')
    mockReservation = alAbrir
    await abrirReagendar()
    const [inicio, fin] = document.querySelectorAll('input[type="datetime-local"]')
    fireEvent.change(inicio, { target: { value: '2026-11-12T15:00' } })
    fireEvent.change(fin, { target: { value: '2026-11-12T16:00' } })
    const texto = 'Ya la habían movido: ahora es lun 6 de ene, 10:15 a 11:15.'
    svc.reschedule.mockRejectedValueOnce({ response: { status: 409, data: { code: 'APPOINTMENT_TIME_CHANGED', message: texto } } })
    mockReservation = { ...alAbrir, startsAt: '2031-01-06T16:15:00.000Z', endsAt: '2031-01-06T17:15:00.000Z' }
    const antes = svc.getReservation.mock.calls.length
    act(() => void window.dispatchEvent(new Event('visibilitychange'))) // la relectura de fondo al volver a la pestaña
    await waitFor(() => expect(svc.getReservation.mock.calls.length).toBeGreaterThan(antes))
    const leidas = svc.getReservation.mock.calls.length
    fireEvent.click(screen.getByText('detail.reschedule.confirm'))

    await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: texto }))
    expect(svc.reschedule.mock.calls[0][2]).toMatchObject({ expectedStartsAt: alAbrir.startsAt, expectedEndsAt: alAbrir.endsAt })
    await waitFor(() => expect(screen.queryByText('detail.reschedule.confirm')).toBeNull())
    await waitFor(() => expect(svc.getReservation.mock.calls.length).toBeGreaterThan(leidas))
  })

  // hz:c4dc4b15:D1: la hora se escribía a ciegas y el «no está disponible» salía hasta confirmar.
  describe('avisa si la persona no está libre a la hora escrita', () => {
    const cita = {
      ...createTestReservation('CONFIRMED'),
      startsAt: '2040-01-10T16:00:00.000Z',
      endsAt: '2040-01-10T17:00:00.000Z',
      assignedStaffId: 'ana',
    }
    const libres = (...horas: string[]) => ({
      date: '',
      slots: horas.map(h => ({ startsAt: `2040-01-11T${h}:00.000Z`, endsAt: '', availableTables: [], availableStaff: [] })),
    })
    const escribir = (cual: 0 | 1, value: string) =>
      fireEvent.change(document.querySelectorAll('input[type="datetime-local"]')[cual], { target: { value } })
    const avisos = () => screen.queryAllByRole('status').map(aviso => aviso.textContent)
    const contesto = async (veces: number) => {
      await waitFor(() => expect(svc.getAvailability).toHaveBeenCalledTimes(veces))
      await act(() => new Promise(r => setTimeout(r, 0)))
    }

    it('🔴 pregunta por ESTA cita en el día escrito; la hora que no viene se avisa y no se bloquea', async () => {
      svc.getAvailability.mockResolvedValue(libres('17:00'))
      mockReservation = cita
      await abrirReagendar()
      escribir(0, '2040-01-11T12:00')
      await waitFor(() => expect(avisos()).toEqual(['form.timeNotListed']))
      expect(svc.getAvailability).toHaveBeenLastCalledWith('test-venue', { date: '2040-01-11', reservationId: 'res-test-1' })
      expect(screen.getByText('detail.reschedule.confirm').closest('button')).toBeEnabled()
      escribir(0, '2040-01-11T11:00')
      expect(avisos()).toEqual([])
    })

    it('sin haberla cambiado, sin respuesta o con error no se inventa nada', async () => {
      mockReservation = cita
      let contesta = (_: unknown) => {}
      svc.getAvailability.mockImplementationOnce(() => new Promise(r => (contesta = r)))
      await abrirReagendar()
      // Alargarla sin mover el inicio no es otra hora.
      escribir(1, '2040-01-10T11:30')
      expect(svc.getAvailability).not.toHaveBeenCalled()
      escribir(0, '2040-01-11T12:00')
      await contesto(1)
      expect(avisos()).toEqual([])
      await act(async () => contesta(libres()))
      await waitFor(() => expect(avisos()).toEqual(['form.timeNotListed']))
      svc.getAvailability.mockRejectedValue(new Error('Network Error'))
      escribir(0, '2040-01-12T12:00')
      await contesto(2)
      expect(avisos()).toEqual([])
    })

    it('🔴 la lista de la vez que se abrió antes no cuenta: ni si llega tarde ni si ahora no hay internet', async () => {
      let llegaTarde = (_: unknown) => {}
      svc.getAvailability.mockImplementationOnce(() => new Promise(r => (llegaTarde = r)))
      svc.getAvailability.mockResolvedValue(libres('18:00'))
      mockReservation = cita
      const cerrarYAbrir = async () => {
        fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
        await waitFor(() => expect(screen.queryByText('detail.reschedule.confirm')).toBeNull())
        fireEvent.click(screen.getByText('actions.reschedule'))
        await screen.findByText('detail.reschedule.confirm')
      }
      await abrirReagendar()
      escribir(0, '2040-01-11T12:00')
      await contesto(1)
      // Mientras tanto otra persona liberó las 12.
      await cerrarYAbrir()
      escribir(0, '2040-01-11T12:00')
      await contesto(2)
      await act(async () => llegaTarde(libres('17:00')))
      expect(avisos()).toEqual([])
      escribir(0, '2040-01-11T13:00')
      expect(avisos()).toEqual(['form.timeNotListed'])

      act(() => onlineManager.setOnline(false))
      try {
        await cerrarYAbrir()
        escribir(0, '2040-01-11T13:00')
        await act(() => new Promise(r => setTimeout(r, 0)))
        expect(avisos()).toEqual([])
      } finally {
        act(() => onlineManager.setOnline(true))
      }
    })

    it('🔴 al salir de la ficha y volver con otra persona, la respuesta de la anterior no cuenta', async () => {
      let llegaTarde = (_: unknown) => {}
      svc.getAvailability.mockImplementationOnce(() => new Promise(r => (llegaTarde = r)))
      svc.getAvailability.mockResolvedValue(libres('18:00'))
      mockReservation = cita
      const { qc, unmount } = await abrirReagendar()
      escribir(0, '2040-01-11T12:00')
      await contesto(1)
      unmount()
      mockReservation = { ...cita, assignedStaffId: 'beto' }
      qc.removeQueries({ queryKey: ['reservation'] })
      await abrirReagendar(qc)
      escribir(0, '2040-01-11T12:00')
      await contesto(2)
      await act(async () => llegaTarde(libres('17:00')))
      expect(avisos()).toEqual([])
    })

    it('la lista mide lo que dura hoy: si se acorta, no dice que no cabe', async () => {
      svc.getAvailability.mockResolvedValue(libres())
      mockReservation = cita
      await abrirReagendar()
      escribir(0, '2040-01-11T12:00')
      await waitFor(() => expect(avisos()).toEqual(['form.timeNotListed']))
      escribir(1, '2040-01-11T12:30')
      expect(avisos()).toEqual([])
    })

    it('sin nadie asignado no se pregunta, y una hora que ya pasó se dice así', async () => {
      mockReservation = { ...cita, assignedStaffId: null }
      const { unmount } = await abrirReagendar()
      escribir(0, '2040-01-11T12:00')
      expect(svc.getAvailability).not.toHaveBeenCalled()
      unmount()
      svc.getAvailability.mockResolvedValue(libres())
      mockReservation = cita
      await abrirReagendar()
      escribir(0, '2020-01-11T12:00')
      await waitFor(() => expect(avisos()).toEqual(['form.timePast']))
    })
  })

  // hz:4088e050:D3: alargar o acortar UNA cita. La ventana abría en blanco y había que volver a escribir las dos horas.
  describe('la duración de una cita', () => {
    const cita = { ...createTestReservation('CONFIRMED'), startsAt: '2026-11-12T16:00:00.000Z', endsAt: '2026-11-12T17:00:00.000Z' }
    const campos = () => document.querySelectorAll<HTMLInputElement>('input[type="datetime-local"]')
    const horas = () => [...campos()].map(c => c.value)
    const confirmar = () => screen.getByText('detail.reschedule.confirm').closest('button')!

    it('abre con el horario que ya tiene; sin cambiarlo no se puede confirmar', async () => {
      mockReservation = cita
      await abrirReagendar()
      expect(horas()).toEqual(['2026-11-12T10:00', '2026-11-12T11:00'])
      expect(confirmar().disabled).toBe(true)
    })

    it('🔴 cambiar sólo el fin manda cuánto va a durar', async () => {
      mockReservation = cita
      await abrirReagendar()
      fireEvent.change(campos()[1], { target: { value: '2026-11-12T11:30' } })
      fireEvent.click(confirmar())
      await waitFor(() => expect(svc.reschedule).toHaveBeenCalledTimes(1))
      expect(svc.reschedule.mock.calls[0][2]).toMatchObject({
        startsAt: '2026-11-12T16:00:00.000Z',
        endsAt: '2026-11-12T17:30:00.000Z',
        duration: 90,
      })
    })

    it('al mover el inicio el fin se mueve igual, también si el campo quedó vacío mientras se escribía', async () => {
      mockReservation = cita
      await abrirReagendar()
      fireEvent.change(campos()[1], { target: { value: '2026-11-12T11:30' } })
      fireEvent.change(campos()[0], { target: { value: '' } })
      fireEvent.change(campos()[0], { target: { value: '2026-11-13T23:00' } })
      expect(horas()).toEqual(['2026-11-13T23:00', '2026-11-14T00:30'])
    })

    it('un fin antes del inicio lo dice y no deja confirmar', async () => {
      mockReservation = cita
      await abrirReagendar()
      fireEvent.change(campos()[1], { target: { value: '2026-11-12T09:00' } })
      expect(screen.getByText('form.validation.endAfterStart')).toBeDefined()
      expect(confirmar().disabled).toBe(true)
      // Mover el inicio lo deja otra vez con lo que duraba.
      fireEvent.change(campos()[0], { target: { value: '2026-11-12T12:00' } })
      expect(horas()).toEqual(['2026-11-12T12:00', '2026-11-12T13:00'])
      expect(screen.queryByText('form.validation.endAfterStart')).toBeNull()
    })

    // Codex r1 #4: el rechazo ya dice cómo está; antes la ficha seguía enseñando la hora vieja si la relectura no llegaba.
    it('🔴 si ya la habían movido y no se puede releer, la ficha enseña el horario de hoy', async () => {
      mockReservation = cita
      await abrirReagendar()
      fireEvent.change(campos()[1], { target: { value: '2026-11-12T11:30' } })
      const details = {
        reservationId: cita.id,
        startsAt: '2026-11-12T16:15:00.000Z',
        endsAt: '2026-11-12T17:45:00.000Z',
        updatedAt: '2030-01-01T00:00:00.000Z',
      }
      svc.reschedule.mockRejectedValueOnce({
        response: { status: 409, data: { code: 'APPOINTMENT_TIME_CHANGED', message: 'Ya la habían movido', details } },
      })
      svc.getReservation.mockImplementation(() => new Promise(() => {}))
      fireEvent.click(confirmar())
      await waitFor(() => expect(screen.queryByText('detail.reschedule.confirm')).toBeNull())
      fireEvent.click(screen.getByText('actions.reschedule'))
      expect(horas()).toEqual(['2026-11-12T10:15', '2026-11-12T11:45'])
      expect(document.body.textContent).toContain('90 minutes')
    })

    // Codex r4 #6: RECEPCIÓN sale de la ficha antes de que conteste el «no»; una consulta de antes, que termina después, traía la hora vieja.
    it('🔴 una consulta que salió antes no regresa la hora que el «no» ya corrigió', async () => {
      mockReservation = cita
      const { qc, unmount } = await abrirReagendar()
      const leida = () => qc.getQueryCache().find<Reservation>({ queryKey: ['reservation'], exact: false })?.state.data
      fireEvent.change(campos()[1], { target: { value: '2026-11-12T11:30' } })
      let contesta = (_r: unknown) => {}
      svc.getReservation.mockClear()
      svc.getReservation.mockImplementation(() => new Promise(r => (contesta = r)))
      void qc.invalidateQueries({ queryKey: ['reservation'] })
      await waitFor(() => expect(svc.getReservation).toHaveBeenCalledTimes(1))
      let dicenQueNo = (_e: unknown) => {}
      svc.reschedule.mockImplementationOnce(() => new Promise((_, no) => (dicenQueNo = no)))
      fireEvent.click(confirmar())
      await waitFor(() => expect(svc.reschedule).toHaveBeenCalledTimes(1))
      unmount()
      const details = { startsAt: '2026-11-12T16:15:00.000Z', endsAt: '2026-11-12T17:45:00.000Z', updatedAt: '2030-01-01T00:00:00.000Z' }
      dicenQueNo({ response: { status: 409, data: { code: 'APPOINTMENT_TIME_CHANGED', message: 'Ya la habían movido', details } } })
      await waitFor(() => expect(leida()?.startsAt).toBe(details.startsAt))
      contesta({ ...cita })
      await new Promise(r => setTimeout(r, 20))
      expect(leida()?.startsAt).toBe(details.startsAt)
    })

    // Codex r2 #7: una «sin cita» empieza con segundos: mandaba 89 min de 10:00:45 a 11:30:00 y no coincidían.
    it('una cita que empieza con segundos manda una duración exacta y termina en el minuto que se escribió', async () => {
      mockReservation = { ...cita, startsAt: '2026-11-12T16:00:45.000Z' }
      await abrirReagendar()
      expect(horas()).toEqual(['2026-11-12T10:00', '2026-11-12T11:00'])
      expect(confirmar().disabled).toBe(true)
      fireEvent.change(campos()[1], { target: { value: '2026-11-12T11:30' } })
      expect(horas()[1]).toBe('2026-11-12T11:30')
      fireEvent.click(confirmar())
      await waitFor(() => expect(svc.reschedule).toHaveBeenCalledTimes(1))
      expect(svc.reschedule.mock.calls[0][2]).toMatchObject({
        startsAt: '2026-11-12T16:00:45.000Z',
        endsAt: '2026-11-12T17:30:45.000Z',
        duration: 90,
      })
    })

    // Codex r1 #8: de la 1:00 a la segunda 1:30 son 90 min; al mover sólo el inicio mandaba 150.
    it('la noche que se atrasa el reloj en la frontera, mover el inicio no cambia lo que dura', async () => {
      zona.valor = 'America/Tijuana'
      mockReservation = { ...cita, startsAt: '2027-11-07T08:00:00.000Z', endsAt: '2027-11-07T09:30:00.000Z' }
      await abrirReagendar()
      fireEvent.change(campos()[0], { target: { value: '2027-11-07T00:00' } })
      expect(horas()).toEqual(['2027-11-07T00:00', '2027-11-07T01:30'])
      fireEvent.click(confirmar())
      await waitFor(() => expect(svc.reschedule).toHaveBeenCalledTimes(1))
      expect(svc.reschedule.mock.calls[0][2]).toMatchObject({
        startsAt: '2027-11-07T07:00:00.000Z',
        endsAt: '2027-11-07T08:30:00.000Z',
        duration: 90,
      })
    })

    it('la noche que se atrasa el reloj en la frontera, cambiar el fin no mueve el inicio', async () => {
      zona.valor = 'America/Tijuana'
      // La segunda 1:30 de esa noche.
      mockReservation = { ...cita, startsAt: '2027-11-07T09:30:00.000Z', endsAt: '2027-11-07T10:30:00.000Z' }
      await abrirReagendar()
      fireEvent.change(campos()[1], { target: { value: '2027-11-07T03:30' } })
      fireEvent.click(confirmar())
      await waitFor(() => expect(svc.reschedule).toHaveBeenCalledTimes(1))
      expect(svc.reschedule.mock.calls[0][2]).toMatchObject({ startsAt: '2027-11-07T09:30:00.000Z', endsAt: '2027-11-07T11:30:00.000Z' })
    })
  })

  it('sin teléfono ni correo viene marcado «Sin notificación»', async () => {
    mockReservation = { ...createTestReservation('CONFIRMED'), guestPhone: null, guestEmail: null }
    await abrirReagendar()
    expect(document.getElementById('reschedule-channel-none')?.getAttribute('data-state')).toBe('checked')
  })
})

// hz:ea4f509b:D2: «Reagendar» en una reserva de CLASE usaba el reagendado de citas (cambiaba la hora y la dejaba en la clase vieja).
// Ahora abre «Cambiar a otra clase»: otra clase del mismo servicio y, con mapa, sus lugares. El SERVIDOR cancela la de ahora y crea
// la nueva en un paso; el panel se va a la nueva.
describe('ReservationDetail — Reagendar una CLASE', () => {
  const mapa = {
    rows: 1,
    cols: 3,
    iconType: 'reformer',
    showInstructor: false,
    spots: [
      { id: '0-0', row: 0, col: 0, label: '1', enabled: true },
      { id: '0-1', row: 0, col: 1, label: '2', enabled: true },
      { id: '0-2', row: 0, col: 2, label: '', enabled: false },
    ],
  }
  const sesion = (id: string, startsAt: string, reservations: Array<{ id: string; partySize: number; spotIds: string[] }> = []) => ({
    id,
    productId: 'p-yoga',
    startsAt,
    endsAt: startsAt.replace('T15', 'T16'),
    capacity: 10,
    available: 10 - reservations.length,
    status: 'SCHEDULED',
    assignedStaff: null,
    reservations,
  })

  beforeEach(() => {
    vi.clearAllMocks()
    svc.getReservation.mockImplementation(async () => mockReservation)
    svc.rescheduleClass.mockResolvedValue({ id: 'res-nueva' })
    clases.getClassSessions.mockResolvedValue([
      sesion('sess-1', '2099-01-01T15:00:00.000Z'),
      sesion('sess-2', '2099-01-02T15:00:00.000Z', [{ id: 'otra', partySize: 1, spotIds: ['0-0'] }]),
      sesion('sess-3', '2099-01-03T15:00:00.000Z'),
    ])
    mockReservation = {
      ...createTestReservation('CONFIRMED'),
      partySize: 1,
      classSessionId: 'sess-1',
      productId: 'p-yoga',
      product: { id: 'p-yoga', name: 'Yoga', price: null, layoutConfig: mapa as any },
      spotIds: ['0-0'],
    }
  })

  async function abrir() {
    await renderDetail()
    fireEvent.click(screen.getByText('actions.reschedule'))
    await screen.findAllByText('detail.changeClass.title')
    return screen.findAllByRole('radio')
  }

  it('abre «Cambiar a otra clase», no el reagendado de citas, y no ofrece la clase actual', async () => {
    const filas = await abrir()
    expect(screen.queryByText('detail.reschedule.title')).toBeNull()
    expect(filas).toHaveLength(2)
    expect(clases.getClassSessions).toHaveBeenCalledWith(
      'test-venue',
      expect.objectContaining({ productId: 'p-yoga', status: 'SCHEDULED' }),
    )
  })

  it('con su lugar libre en la otra clase, viene marcado y se manda con la clase nueva', async () => {
    await abrir()
    fireEvent.click(screen.getByRole('radio', { name: /2099-01-03/ }))
    expect(screen.getByRole('button', { name: '1' }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(screen.getByText('detail.changeClass.confirm'))

    await waitFor(() => expect(svc.rescheduleClass).toHaveBeenCalledTimes(1))
    expect(svc.rescheduleClass).toHaveBeenCalledWith('test-venue', 'res-test-1', {
      classSessionId: 'sess-3',
      spotIds: ['0-0'],
      expectedStartsAt: expect.any(String),
      changeKey: expect.any(String),
    })
    expect(svc.reschedule).not.toHaveBeenCalled()
    // La de ahora quedó cancelada: el panel abre la reserva nueva.
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/venues/test/reservations/res-nueva', { replace: true }))
  })

  it('si su lugar ya está ocupado ahí, sale apagado y hay que elegir otro antes de confirmar', async () => {
    await abrir()
    fireEvent.click(screen.getByRole('radio', { name: /2099-01-02/ }))
    expect((screen.getByRole('button', { name: '1' }) as HTMLButtonElement).disabled).toBe(true)
    const confirmar = screen.getByText('detail.changeClass.confirm').closest('button') as HTMLButtonElement
    expect(confirmar.disabled).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: '2' }))
    expect(confirmar.disabled).toBe(false)
    fireEvent.click(confirmar)
    await waitFor(() =>
      expect(svc.rescheduleClass).toHaveBeenCalledWith('test-venue', 'res-test-1', {
        classSessionId: 'sess-2',
        spotIds: ['0-1'],
        expectedStartsAt: expect.any(String),
        changeKey: expect.any(String),
      }),
    )
  })

  // Codex r1 #5: otra persona tomó el lugar marcado; el SERVIDOR lo rechazó y la lista se volvió a leer.
  it('🔴 el lugar marcado que otro tomó deja de contar: hay que elegir otro antes de confirmar', async () => {
    await abrir()
    fireEvent.click(screen.getByRole('radio', { name: /2099-01-03/ }))
    clases.getClassSessions.mockResolvedValue([
      sesion('sess-1', '2099-01-01T15:00:00.000Z'),
      sesion('sess-2', '2099-01-02T15:00:00.000Z', [{ id: 'otra', partySize: 1, spotIds: ['0-0'] }]),
      sesion('sess-3', '2099-01-03T15:00:00.000Z', [{ id: 'gana', partySize: 1, spotIds: ['0-0'] }]),
    ])
    svc.rescheduleClass.mockRejectedValueOnce({ response: { data: { message: 'Los lugares 0-0 ya estan reservados' } } })
    fireEvent.click(screen.getByText('detail.changeClass.confirm'))

    const uno = await waitFor(() => {
      const b = screen.getByRole('button', { name: '1' }) as HTMLButtonElement
      expect(b.disabled).toBe(true)
      return b
    })
    expect(uno.getAttribute('aria-pressed')).toBe('false')
    const confirmar = screen.getByText('detail.changeClass.confirm').closest('button') as HTMLButtonElement
    expect(confirmar.disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: '2' }))
    expect(confirmar.disabled).toBe(false)
  })

  it('🔴 con mapa, una clase sin lugares libres sale «Sin cupo» aunque su cupo numérico diga que hay', async () => {
    clases.getClassSessions.mockResolvedValue([
      sesion('sess-1', '2099-01-01T15:00:00.000Z'),
      sesion('sess-4', '2099-01-04T15:00:00.000Z', [
        { id: 'a', partySize: 1, spotIds: ['0-0'] },
        { id: 'b', partySize: 1, spotIds: ['0-1'] },
      ]),
    ])
    await abrir()
    const fila = screen.getByRole('radio', { name: /2099-01-04/ }) as HTMLButtonElement
    expect(fila.disabled).toBe(true)
    expect(fila.textContent).toContain('detail.changeClass.full')
  })

  // Codex r2 #8: el lugar marcado sigue libre, pero otra persona llenó el cupo de la clase con otro lugar.
  it('🔴 si la clase marcada se llenó, «Sin cupo» y el botón se apaga aunque el lugar marcado siga libre', async () => {
    await abrir()
    fireEvent.click(screen.getByRole('radio', { name: /2099-01-03/ }))
    clases.getClassSessions.mockResolvedValue([
      sesion('sess-1', '2099-01-01T15:00:00.000Z'),
      { ...sesion('sess-3', '2099-01-03T15:00:00.000Z', [{ id: 'llena', partySize: 1, spotIds: ['0-1'] }]), available: 0 },
    ])
    svc.rescheduleClass.mockRejectedValueOnce({ response: { data: { message: 'No hay cupo en el nuevo horario.' } } })
    fireEvent.click(screen.getByText('detail.changeClass.confirm'))

    await waitFor(() => expect(screen.getByRole('radio', { name: /2099-01-03/ }).textContent).toContain('detail.changeClass.full'))
    const confirmar = screen.getByText('detail.changeClass.confirm').closest('button') as HTMLButtonElement
    expect(confirmar.disabled).toBe(true)
  })

  // Codex r2 #7: el dueño prendió el mapa con el diálogo abierto; el SERVIDOR pide lugar y el diálogo vuelve a leer la reserva.
  it('🔴 si el mapa se prendió mientras tanto, tras el aviso aparece el mapa y pide elegir lugar', async () => {
    mockReservation = { ...mockReservation!, spotIds: [], product: { id: 'p-yoga', name: 'Yoga', price: null, layoutConfig: null } }
    await abrir()
    fireEvent.click(screen.getByRole('radio', { name: /2099-01-03/ }))
    expect(screen.queryByText('detail.changeClass.pickSpots')).toBeNull()
    mockReservation = { ...mockReservation!, product: { id: 'p-yoga', name: 'Yoga', price: null, layoutConfig: mapa as any } }
    svc.rescheduleClass.mockRejectedValueOnce({
      response: { data: { code: 'SPOT_SELECTION_REQUIRED', message: 'Elige 1 lugar en la nueva clase.' } },
    })
    fireEvent.click(screen.getByText('detail.changeClass.confirm'))

    await screen.findByText('detail.changeClass.pickSpots')
    const confirmar = screen.getByText('detail.changeClass.confirm').closest('button') as HTMLButtonElement
    expect(confirmar.disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: '2' }))
    expect(confirmar.disabled).toBe(false)
  })

  // Otro ya la cambió de clase (su reserva de ahora es otra): el diálogo de antes no sirve; el panel se va a la nueva.
  it('si otro ya la cambió (RESERVATION_CHANGED), cierra el diálogo y abre la reserva nueva', async () => {
    await abrir()
    fireEvent.click(screen.getByRole('radio', { name: /2099-01-03/ }))
    svc.rescheduleClass.mockRejectedValueOnce({
      response: {
        data: {
          code: 'RESERVATION_CHANGED',
          message: 'Esta reserva ya se cambió a otra clase: abre la reserva nueva.',
          details: { reservationId: 'res-otra' },
        },
      },
    })
    fireEvent.click(screen.getByText('detail.changeClass.confirm'))

    await waitFor(() => expect(screen.queryAllByText('detail.changeClass.title')).toHaveLength(0))
    expect(mockNavigate).toHaveBeenCalledWith('/venues/test/reservations/res-otra', { replace: true })
  })

  // hz:ea4f509b:D2 (r13): sin respuesta (o 5xx, 429, plazo vencido) hay UN solo envío. La ventana se cierra, la ficha se vuelve a leer
  // SIN lo de antes en pantalla (nada de «Confirmada» con sus botones mientras llega) y sale un aviso que no afirma nada.
  it.each([
    ['sin red', { message: 'Network Error' }],
    ['429', { response: { status: 429, data: { message: 'Demasiadas solicitudes' } } }],
  ])('🔴 %s: la ventana se cierra, la ficha se relee sin datos viejos y dice «No supimos si el cambio quedó»', async (_, error) => {
    await abrir()
    fireEvent.click(screen.getByRole('radio', { name: /2099-01-03/ }))
    svc.rescheduleClass.mockRejectedValue(error)
    let releer!: (r: Reservation) => void
    svc.getReservation.mockImplementation(() => new Promise<Reservation>(res => (releer = res)))
    fireEvent.click(screen.getByText('detail.changeClass.confirm'))

    await screen.findByText('detail.unknownOutcome')
    expect(screen.queryAllByText('detail.changeClass.title')).toHaveLength(0)
    expect(svc.rescheduleClass).toHaveBeenCalledTimes(1)
    // Mientras llega la lectura nueva, nada de lo de antes: ni su estado ni sus botones.
    expect(screen.queryByText('actions.reschedule')).toBeNull()
    expect(screen.queryByText('actions.cancel')).toBeNull()
    expect(screen.queryByText('RES-TEST01')).toBeNull()

    await act(async () => releer({ ...mockReservation!, status: 'CANCELLED', changedToReservationId: 'res-nueva' }))
    await screen.findByText('detail.changeClass.changedBanner')
    expect(screen.getByText('detail.unknownOutcome')).toBeTruthy()
    expect(screen.queryByText('actions.reschedule')).toBeNull()
    expect(mockNavigate).not.toHaveBeenCalled()
  })

  it('🔴 si no quedó, la ficha releída deja volver a cambiarla y abrir la ventana quita el aviso', async () => {
    await abrir()
    fireEvent.click(screen.getByRole('radio', { name: /2099-01-03/ }))
    svc.rescheduleClass.mockRejectedValue({ message: 'Network Error' })
    fireEvent.click(screen.getByText('detail.changeClass.confirm'))

    await screen.findByText('detail.unknownOutcome')
    fireEvent.click(await screen.findByText('actions.reschedule'))
    expect(screen.queryByText('detail.unknownOutcome')).toBeNull()
  })

  // Codex r12 #4: el aviso es de ESA ficha. Otra reserva no lo hereda ni se lo quita una respuesta que llega tarde.
  it('🔴 el aviso es de la ficha donde pasó: en otra reserva no sale', async () => {
    svc.getReservation.mockImplementation(async (_v: string, id: string) =>
      id === 'res-test-2' ? { ...mockReservation!, id, confirmationCode: 'RES-OTRA' } : mockReservation,
    )
    await renderDetail(<Link to="/venues/test/reservations/res-test-2">ir-a-otra</Link>)
    fireEvent.click(screen.getByText('actions.reschedule'))
    fireEvent.click((await screen.findAllByRole('radio'))[1])
    svc.rescheduleClass.mockRejectedValue({ message: 'Network Error' })
    fireEvent.click(screen.getByText('detail.changeClass.confirm'))
    await screen.findByText('detail.unknownOutcome')

    fireEvent.click(screen.getByText('ir-a-otra'))
    await screen.findAllByText('RES-OTRA')
    expect(screen.queryByText('detail.unknownOutcome')).toBeNull()
  })

  // Codex r13 #3: RECEPCIÓN sale con Atrás y vuelve a la MISMA reserva antes de que venza el envío. La ventana ya no existe, pero el
  // aviso y la lectura desde cero no dependen de ella: la ficha nueva de esa reserva avisa y no enseña la de antes.
  it('🔴 salir y volver a la misma reserva antes de la duda: la ficha nueva avisa y no enseña la de antes', async () => {
    svc.getReservation.mockImplementation(async (_v: string, id: string) =>
      id === 'res-test-2' ? { ...mockReservation!, id, confirmationCode: 'RES-OTRA' } : mockReservation,
    )
    await renderDetail(
      <>
        <Link to="/venues/test/reservations/res-test-2">ir-a-otra</Link>
        <Link to="/venues/test/reservations/res-test-1">volver</Link>
      </>,
    )
    fireEvent.click(screen.getByText('actions.reschedule'))
    fireEvent.click((await screen.findAllByRole('radio'))[1])
    let fallar!: (e: unknown) => void
    svc.rescheduleClass.mockImplementation(() => new Promise((_, rej) => (fallar = rej)))
    fireEvent.click(screen.getByText('detail.changeClass.confirm'))
    await waitFor(() => expect(svc.rescheduleClass).toHaveBeenCalledTimes(1))

    fireEvent.click(screen.getByText('ir-a-otra'))
    await screen.findAllByText('RES-OTRA')
    fireEvent.click(screen.getByText('volver'))
    await screen.findAllByText('RES-TEST01')
    svc.getReservation.mockImplementation(() => new Promise<Reservation>(() => undefined))
    await act(async () => fallar({ message: 'Network Error' }))

    await screen.findByText('detail.unknownOutcome')
    expect(screen.queryByText('actions.reschedule')).toBeNull()
    expect(screen.queryByText('RES-TEST01')).toBeNull()
  })

  // Codex r14 #2: RECEPCIÓN manda el cambio, sale con Atrás, vuelve a la misma reserva y la cancela («Reservación cancelada», con la
  // devolución en proceso). Si DESPUÉS el cambio viejo se queda sin respuesta, ya no hay duda que avisar: la ficha confirmada no se
  // borra (el cambio ya no puede pasar sobre una reserva cancelada).
  it('🔴 una duda vieja del cambio no pisa la cancelación que el SERVIDOR ya confirmó después', async () => {
    mockReservation = { ...mockReservation!, depositAmount: 300, depositStatus: 'PAID' } as Reservation
    svc.getReservation.mockImplementation(async (_v: string, id: string) =>
      id === 'res-test-2' ? { ...mockReservation!, id, confirmationCode: 'RES-OTRA' } : mockReservation,
    )
    await renderDetail(
      <>
        <Link to="/venues/test/reservations/res-test-2">ir-a-otra</Link>
        <Link to="/venues/test/reservations/res-test-1">volver</Link>
      </>,
    )
    fireEvent.click(screen.getByText('actions.reschedule'))
    fireEvent.click((await screen.findAllByRole('radio'))[1])
    let fallar!: (e: unknown) => void
    svc.rescheduleClass.mockImplementation(() => new Promise((_, rej) => (fallar = rej)))
    fireEvent.click(screen.getByText('detail.changeClass.confirm'))
    await waitFor(() => expect(svc.rescheduleClass).toHaveBeenCalledTimes(1))
    fireEvent.click(screen.getByText('ir-a-otra'))
    await screen.findAllByText('RES-OTRA')
    fireEvent.click(screen.getByText('volver'))
    await screen.findAllByText('RES-TEST01')

    const cancelada = { ...mockReservation!, status: 'CANCELLED', refundStatus: 'PENDING' } as Reservation
    svc.cancelReservation.mockResolvedValueOnce(cancelada)
    fireEvent.click(screen.getByText('actions.cancel'))
    mockReservation = cancelada
    const dialogo = await screen.findByRole('alertdialog')
    fireEvent.click(within(dialogo).getByRole('button', { name: 'detail.cancel.confirm' }))
    await screen.findByText('detail.deposit.refundInProgress')

    svc.getReservation.mockRejectedValue({ message: 'Network Error' })
    const lecturas = svc.getReservation.mock.calls.length
    await act(async () => fallar({ message: 'Network Error' }))
    // Lo que haga la duda ya pasó: se volvió a pedir la reserva (y falló).
    await waitFor(() => expect(svc.getReservation.mock.calls.length).toBeGreaterThan(lecturas))
    await act(async () => new Promise(r => setTimeout(r, 50)))

    expect(screen.queryByText('detail.unknownOutcome')).toBeNull()
    expect(screen.getByText('detail.deposit.refundInProgress')).toBeDefined()
  })

  // Codex r15 #2: con la ventana de «Cambiar de clase» todavía abierta, la ficha de debajo se relee (p. ej. al volver a la pestaña) y ya
  // dice «Esta reserva se cambió a otra clase.». Si DESPUÉS el envío se queda sin respuesta, el segundo aviso de la duda tampoco la borra.
  it('🔴 con la ventana abierta, la duda no pisa una ficha que ya leyó el cambio después del envío', async () => {
    const { qc } = await renderDetail()
    fireEvent.click(screen.getByText('actions.reschedule'))
    await screen.findAllByText('detail.changeClass.title')
    fireEvent.click((await screen.findAllByRole('radio'))[1])
    let fallar!: (e: unknown) => void
    svc.rescheduleClass.mockImplementation(() => new Promise((_, rej) => (fallar = rej)))
    fireEvent.click(screen.getByText('detail.changeClass.confirm'))
    await waitFor(() => expect(svc.rescheduleClass).toHaveBeenCalledTimes(1))

    mockReservation = { ...mockReservation!, status: 'CANCELLED', changedToReservationId: 'res-nueva' }
    await act(() => qc.refetchQueries({ queryKey: ['reservation'], type: 'active' }))
    await screen.findByText('detail.changeClass.changedBanner')

    svc.getReservation.mockRejectedValue({ message: 'Network Error' })
    const lecturas = svc.getReservation.mock.calls.length
    await act(async () => fallar({ message: 'Network Error' }))
    await waitFor(() => expect(svc.getReservation.mock.calls.length).toBeGreaterThan(lecturas))
    await act(async () => new Promise(r => setTimeout(r, 50)))

    expect(screen.queryByText('detail.unknownOutcome')).toBeNull()
    expect(screen.getByText('detail.changeClass.changedBanner')).toBeDefined()
    expect(screen.queryByText('detail.changeClass.title')).toBeNull()
  })

  it('una reserva que se cambió de clase dice a cuál y lleva a la nueva', async () => {
    mockReservation = { ...mockReservation!, status: 'CANCELLED', changedToReservationId: 'res-nueva' }
    await renderDetail()

    await screen.findByText('detail.changeClass.changedBanner')
    expect(screen.getByRole('link', { name: 'detail.changeClass.changedOpen' }).getAttribute('href')).toBe(
      '/venues/test/reservations/res-nueva',
    )
  })

  it('una cancelada sin cambio de clase no enseña el aviso', async () => {
    mockReservation = { ...mockReservation!, status: 'CANCELLED', changedToReservationId: null }
    await renderDetail()
    await screen.findAllByText('RES-TEST01')
    expect(screen.queryByText('detail.changeClass.changedBanner')).toBeNull()
  })

  it('sin mapa no pide lugares y manda sólo la clase', async () => {
    mockReservation = { ...mockReservation!, product: { id: 'p-yoga', name: 'Yoga', price: null, layoutConfig: null } }
    await abrir()
    fireEvent.click(screen.getByRole('radio', { name: /2099-01-03/ }))
    expect(screen.queryByText('detail.changeClass.pickSpots')).toBeNull()
    fireEvent.click(screen.getByText('detail.changeClass.confirm'))
    await waitFor(() =>
      expect(svc.rescheduleClass).toHaveBeenCalledWith('test-venue', 'res-test-1', {
        classSessionId: 'sess-3',
        spotIds: undefined,
        expectedStartsAt: expect.any(String),
        changeKey: expect.any(String),
      }),
    )
  })
})

// D5 (16-nov, full-testing de asistencia verificada): dos clics seguidos en «Check-in» mandaban dos POST (y dos avisos). El botón se
// deshabilitaba con `isPending`, que llega un render tarde. Dos `.click()` en el MISMO act es el doble clic de verdad.
describe('ReservationDetail — D5: un doble clic manda UNA petición', () => {
  beforeEach(() => vi.clearAllMocks())
  it.each([
    ['CONFIRMED', 'actions.checkIn', 'checkIn'],
    ['PENDING', 'actions.confirm', 'confirmReservation'],
    ['CHECKED_IN', 'actions.complete', 'complete'],
  ] as const)('%s: dos clics en «%s» ⇒ una sola llamada', async (status, boton, metodo) => {
    mockReservation = createTestReservation(status)
    let soltar: () => void = () => {}
    svc[metodo].mockImplementation(() => new Promise<void>(r => (soltar = r)))
    await renderDetail()
    const b = screen.getByRole('button', { name: boton })
    act(() => {
      b.click()
      b.click()
    })
    await waitFor(() => expect(svc[metodo]).toHaveBeenCalled())
    await act(() => new Promise(r => setTimeout(r, 30)))
    expect(svc[metodo]).toHaveBeenCalledTimes(1)
    // Cuando la primera termina, el botón vuelve a servir (el candado se suelta).
    await act(async () => soltar())
    await waitFor(() => expect(screen.getByRole('button', { name: boton })).not.toBeDisabled())
  })
})

// D6 (16-nov, full-testing de asistencia verificada): el historial enseñaba el id de quien hizo el cambio («— cmtwfpan…») o
// «service:kiosk». Ahora el nombre que manda el SERVIDOR (`byName`), «el kiosco» para el kiosco y nada si no hay a quién nombrar.
describe('ReservationDetail — D6: el historial dice QUIÉN', () => {
  beforeEach(() => vi.clearAllMocks())
  it('nombre de la persona, «el kiosco», y nunca un id crudo', async () => {
    mockReservation = {
      ...createTestReservation('CHECKED_IN'),
      statusLog: [
        { status: 'CONFIRMED', at: '2026-03-15T10:00:00.000Z', by: 'cmtwfpan0001cc996xpbs7a2c', byName: 'Ana P.' },
        { status: 'CHECKED_IN', at: '2026-03-15T14:05:00.000Z', by: 'service:kiosk', method: 'PHONE' },
        { status: 'CHECKED_IN', at: '2026-03-15T14:06:00.000Z', by: 'cmzzzzzzz0001cc996xpbs7a2c' },
      ] as any,
    }
    await renderDetail()
    const historial = screen.getByText('detail.timeline').parentElement!
    expect(within(historial).getByText(/— Ana P\./)).toBeDefined()
    expect(within(historial).getByText(/— undoNoShow\.kiosk/)).toBeDefined()
    expect(historial.textContent).not.toMatch(/cmtwfpan|cmzzzzzzz|service:kiosk/)
  })
})

describe('ReservationDetail — llegada con código del kiosco', () => {
  beforeEach(() => vi.clearAllMocks())
  it('encabezado e historial traducen KIOSK_CODE, nunca la clave cruda', async () => {
    mockReservation = {
      ...createTestReservation('CHECKED_IN'),
      checkInMethod: 'KIOSK_CODE',
      statusLog: [{ status: 'CHECKED_IN', at: '2026-03-15T14:05:00.000Z', by: 'service:kiosk', method: 'KIOSK_CODE' }],
    } as any
    await renderDetail()
    expect(screen.getAllByText('detail.checkInMethod.KIOSK_CODE').length).toBe(2)
  })
})

// QA r9 (WARN, red lenta): «Confirmar Cancelación» cerraba la confirmación al tocarla y no se veía nada mientras el SERVIDOR contestaba.
// Ahora la confirmación se queda abierta con el botón en gris y «Cancelando…» hasta la respuesta; si falla, sigue abierta con el aviso.
describe('ReservationDetail — Cancelar espera a la respuesta', () => {
  beforeEach(() => {
    toast.mockClear()
    mockNavigate.mockClear()
    mockReservation = createTestReservation('CONFIRMED')
  })

  it('🔴 mientras el SERVIDOR contesta: la confirmación sigue abierta, el botón en gris con «Cancelando…»; al contestar se cierra', async () => {
    let contestar!: (r: Reservation) => void
    svc.cancelReservation.mockImplementationOnce(() => new Promise<Reservation>(res => (contestar = res)))
    await renderDetail()
    fireEvent.click(screen.getByText('actions.cancel'))
    const dialogo = await screen.findByRole('alertdialog')
    fireEvent.click(within(dialogo).getByRole('button', { name: 'detail.cancel.confirm' }))

    const boton = await within(dialogo).findByRole('button', { name: 'detail.cancel.cancelling' })
    expect(boton).toBeDisabled()
    expect(screen.getByRole('alertdialog')).toBeDefined()
    fireEvent.click(boton)
    expect(svc.cancelReservation).toHaveBeenCalledTimes(1)

    await act(async () => contestar(createTestReservation('CANCELLED')))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  })

  async function confirmarCancelacion() {
    await renderDetail()
    fireEvent.click(screen.getByText('actions.cancel'))
    const dialogo = await screen.findByRole('alertdialog')
    fireEvent.click(within(dialogo).getByRole('button', { name: 'detail.cancel.confirm' }))
    return dialogo
  }

  it('🔴 si el SERVIDOR contesta que no: la confirmación sigue abierta con su mensaje y se puede volver a intentar', async () => {
    svc.cancelReservation.mockRejectedValueOnce({ response: { status: 422, data: { message: 'No se pudo cancelar.' } } })
    const dialogo = await confirmarCancelacion()

    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'No se pudo cancelar.' })))
    expect(screen.getByRole('alertdialog')).toBeDefined()
    expect(within(dialogo).getByRole('button', { name: 'detail.cancel.confirm' })).not.toBeDisabled()
    expect(svc.cancelReservation).toHaveBeenCalledTimes(1)
  })

  // hz:ea4f509b:D2 (r13): una respuesta dudosa no se reenvía sola. La confirmación se cierra, la ficha se vuelve a leer sin lo de
  // antes en pantalla y sale el aviso; nunca «Listo». Si RECEPCIÓN la repite y ya estaba cancelada, el SERVIDOR contesta «ya estaba».
  it.each([
    ['sin red', { message: 'Network Error' }],
    ['5xx', { response: { status: 503, data: {} } }],
    ['429', { response: { status: 429, data: { message: 'Demasiadas solicitudes' } } }],
  ])('🔴 %s: un solo envío, la confirmación se cierra y la ficha releída dice que no se supo', async (_, error) => {
    svc.cancelReservation.mockRejectedValue(error)
    let releer!: (r: Reservation) => void
    await confirmarCancelacion()
    svc.getReservation.mockImplementation(() => new Promise<Reservation>(res => (releer = res)))

    await screen.findByText('detail.unknownOutcome')
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(svc.cancelReservation).toHaveBeenCalledTimes(1)
    expect(toast).not.toHaveBeenCalledWith({ title: 'toasts.cancelSuccess' })
    expect(screen.queryByText('actions.cancel')).toBeNull()

    await act(async () => releer(createTestReservation('CANCELLED')))
    await screen.findAllByText('RES-TEST01')
    expect(screen.getByText('detail.unknownOutcome')).toBeTruthy()
    svc.cancelReservation.mockReset()
  })

  it('«No llegó» igual: sigue abierta en gris mientras contesta', async () => {
    let contestar!: (r: Reservation) => void
    svc.markNoShow.mockImplementationOnce(() => new Promise<Reservation>(res => (contestar = res)))
    await renderDetail()
    fireEvent.click(screen.getByText('actions.markNoShow'))
    const dialogo = await screen.findByRole('alertdialog')
    fireEvent.click(within(dialogo).getByRole('button', { name: 'actions.markNoShow' }))

    expect(await within(dialogo).findByRole('button', { name: 'detail.noShow.marking' })).toBeDisabled()
    await act(async () => contestar(createTestReservation('NO_SHOW')))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  })

  it('los textos', () => {
    // Coordinadora tras r15: el aviso no afirma nada y dice que lo de la pantalla puede tardar unos segundos en ponerse al día.
    expect(reservationsEs.detail.unknownOutcome).toBe(
      'No supimos si el cambio quedó; puede tardar unos segundos en verse. Revisa la reserva antes de repetirlo.',
    )
    expect(reservationsEn.detail.unknownOutcome).toBe(
      "We couldn't tell if the change went through; it may take a few seconds to show. Check the reservation before trying again.",
    )
    expect(reservationsEs.classSession.cancelUnknownOutcome).toBe(
      'No supimos si la clase se canceló; puede tardar unos segundos en verse. Revisa la clase antes de repetirlo.',
    )
    expect(reservationsEn.classSession.cancelUnknownOutcome).toBe(
      "We couldn't tell if the class was cancelled; it may take a few seconds to show. Check the class before trying again.",
    )
    expect(reservationsEs.detail.changeClass.saving).toBe('Guardando…')
    expect(reservationsEs.detail.cancel.cancelling).toBe('Cancelando…')
    expect(reservationsEn.detail.cancel.cancelling).toBe('Cancelling…')
    expect(reservationsEs.detail.noShow.marking).toBe('Marcando…')
    expect(reservationsEn.detail.noShow.marking).toBe('Marking…')
  })
})

// hz:nube0000:na59c6c6: una llegada marcada por error se deshace desde la ficha. El SERVIDOR cancela también su cuenta sin cobrar.
describe('ReservationDetail — Deshacer llegada', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockReservation = createTestReservation('CHECKED_IN')
    svc.undoCheckIn.mockResolvedValue({ outcome: 'UNDONE', reservation: createTestReservation('CONFIRMED'), cancelledOrder: null })
  })

  const abrir = async () => {
    await renderDetail()
    fireEvent.click(screen.getByRole('button', { name: 'undoCheckIn.button' }))
    return screen.findByRole('alertdialog')
  }
  const confirmar = async () => {
    const dialogo = await abrir()
    const boton = within(dialogo).getByRole('button', { name: 'undoCheckIn.button' })
    act(() => {
      boton.click()
      boton.click()
    })
    await waitFor(() => expect(svc.undoCheckIn).toHaveBeenCalled())
  }

  it('pregunta antes; al confirmar manda UNA petición con la llegada que enseña la ficha y dice qué cuenta se canceló', async () => {
    svc.undoCheckIn.mockResolvedValue({ outcome: 'UNDONE', reservation: {}, cancelledOrder: { id: 'o1', orderNumber: 'RES-12345678' } })
    const dialogo = await abrir()
    expect(within(dialogo).getByText('undoCheckIn.title:{"name":"Test Guest"}')).toBeDefined()
    // La hora distingue esta llegada de otra más nueva de la misma persona.
    expect(within(dialogo).getByText(/undoCheckIn\.markedAt:\{"time":"14:05","date":"2026-03-15"\}/)).toBeDefined()
    expect(svc.undoCheckIn).not.toHaveBeenCalled()

    mockReservation = createTestReservation('CONFIRMED')
    const boton = within(dialogo).getByRole('button', { name: 'undoCheckIn.button' })
    act(() => {
      boton.click()
      boton.click()
    })

    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith({
        title: 'undoCheckIn.success',
        description: 'undoCheckIn.orderCancelled:{"folio":"RES-12345678"}',
      }),
    )
    expect(svc.undoCheckIn).toHaveBeenCalledTimes(1)
    expect(svc.undoCheckIn).toHaveBeenCalledWith('test-venue', 'res-test-1', '2026-03-15T14:05:00.000Z')
    // La ficha se vuelve a leer: otra vez «Check-in».
    expect(await screen.findByText('actions.checkIn')).toBeDefined()
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  it('mientras el SERVIDOR contesta, la confirmación sigue abierta y en gris', async () => {
    let contestar!: (r: unknown) => void
    svc.undoCheckIn.mockImplementationOnce(() => new Promise(res => (contestar = res)))
    await confirmar()
    expect(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'undoCheckIn.undoing' })).toBeDisabled()
    await act(async () => contestar({ outcome: 'ALREADY_UNDONE', reservation: {}, cancelledOrder: null }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: 'undoCheckIn.alreadyUndone', description: undefined }))
  })

  it.each([
    [{ code: 'CHECK_IN_UNDO_HAS_PAYMENT', details: { orderId: 'o1' } }, 'undoCheckIn.hasPayment', true],
    [
      { code: 'CHECK_IN_UNDO_ORDER_HAS_ITEMS', details: { orderId: 'o1', orderNumber: 'RES-1' } },
      'undoCheckIn.orderChanged:{"folio":"RES-1"}',
      true,
    ],
    [{ error: 'Forbidden', required: 'orders:cancel-unpaid', message: 'crudo' }, 'undoCheckIn.needsPermission', false],
    [{ code: 'CHECK_IN_UNDO_NOT_APPLICABLE', message: 'La clase se canceló.' }, 'La clase se canceló.', false],
    // Su cuenta ya se cerró: el texto es el del SERVIDOR (no se le pide cancelar lo que ya no se cancela) y la liga lleva a ella.
    [{ code: 'CHECK_IN_UNDO_NOT_APPLICABLE', message: 'Ya se cerró.', details: { orderId: 'o1' } }, 'Ya se cerró.', true],
  ])(
    '🔴 si el SERVIDOR dice que no (%o): dice por qué, cierra y vuelve a leer; con cuenta de por medio, lleva a ella',
    async (data, texto, conLiga) => {
      svc.undoCheckIn.mockRejectedValue({ response: { status: 409, data } })
      await confirmar()
      await waitFor(() =>
        expect(toast).toHaveBeenCalledWith(
          expect.objectContaining({ title: 'undoCheckIn.failed', description: texto, variant: 'destructive' }),
        ),
      )
      const { action } = toast.mock.calls[0][0]
      if (conLiga) expect(action.props.children.props.to).toBe('/venues/test/orders/o1')
      else expect(action).toBeUndefined()
      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
      expect(svc.getReservation.mock.calls.length).toBeGreaterThan(1)
    },
  )

  it('🔴 sin respuesta: no afirma nada, cierra y relee la ficha', async () => {
    svc.undoCheckIn.mockRejectedValue({ message: 'Network Error' })
    await confirmar()
    await screen.findByText('detail.unknownOutcome')
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(toast).not.toHaveBeenCalled()
    expect(svc.undoCheckIn).toHaveBeenCalledTimes(1)
  })

  it('🔴 sin respuesta y al releer ya hay otra llegada, aunque sea del mismo minuto: lo dice, para no deshacer la verdadera', async () => {
    svc.undoCheckIn.mockRejectedValue({ message: 'Network Error' })
    const dialogo = await abrir()
    mockReservation = { ...createTestReservation('CHECKED_IN'), checkedInAt: '2026-03-15T14:05:41.000Z' }
    fireEvent.click(within(dialogo).getByRole('button', { name: 'undoCheckIn.button' }))
    await screen.findByText('undoCheckIn.anotherArrival')
    expect(screen.queryByText('detail.unknownOutcome')).toBeNull()
  })

  it('🔴 con la pregunta abierta llega otra vez: deshace la llegada que se enseñaba, no la nueva', async () => {
    const { qc } = await renderDetail()
    fireEvent.click(screen.getByRole('button', { name: 'undoCheckIn.button' }))
    const dialogo = await screen.findByRole('alertdialog')
    // Otra persona la deshizo y la clienta volvió a llegar; la ficha se relee sola con la pregunta abierta.
    mockReservation = { ...createTestReservation('CHECKED_IN'), checkedInAt: '2026-03-15T14:40:00.000Z', internalNotes: 'Volvió a llegar' }
    void qc.invalidateQueries()
    await screen.findByText('Volvió a llegar')

    fireEvent.click(within(dialogo).getByRole('button', { name: 'undoCheckIn.button' }))

    await waitFor(() => expect(svc.undoCheckIn).toHaveBeenCalledWith('test-venue', 'res-test-1', '2026-03-15T14:05:00.000Z'))
  })

  it('con anticipo pagado en línea, la pregunta dice que se conserva; sin él, no lo menciona', async () => {
    for (const [depositStatus, sale, refundStatus] of [
      ['PAID', true, null],
      // hz:0e9fdf20:D1: su devolución ya se pidió (en proceso o rechazada por el banco): ya no se conserva.
      ['PAID', false, 'PENDING'],
      ['PAID', false, 'FAILED'],
      ['PENDING', false, null],
      [null, false, null],
    ] as const) {
      mockReservation = { ...createTestReservation('CHECKED_IN'), depositAmount: 100, depositStatus, refundStatus }
      const { unmount } = await renderDetail()
      fireEvent.click(screen.getByRole('button', { name: 'undoCheckIn.button' }))
      const dialogo = await screen.findByRole('alertdialog')
      expect(within(dialogo).getByText(/undoCheckIn\.description/)).toBeDefined()
      expect(!!within(dialogo).queryByText(/undoCheckIn\.depositKept/)).toBe(sale)
      unmount()
    }
  })

  it('no sale donde el SERVIDOR siempre diría que no, ni sin permiso', async () => {
    const correccion = { pending: [], resolvedAt: null, source: 'DASHBOARD', createdAt: '2026-03-15T14:05:00.000Z' }
    for (const extra of [{ noShowCorrection: correccion }, { checkInMethod: 'PASS' }, { status: 'COMPLETED' }] as Partial<Reservation>[]) {
      mockReservation = { ...createTestReservation('CHECKED_IN'), ...extra }
      const { unmount } = await renderDetail()
      expect(screen.queryByText('undoCheckIn.button')).toBeNull()
      unmount()
    }
    access.allowed = ['reservations:read']
    mockReservation = createTestReservation('CHECKED_IN')
    await renderDetail()
    expect(screen.queryByText('undoCheckIn.button')).toBeNull()
  })

  it('los textos', () => {
    expect(reservationsEs.undoCheckIn.button).toBe('Deshacer llegada')
    // Igual que en el POS.
    expect(reservationsEs.undoCheckIn.anotherArrival).toBe('Esa llegada ya se deshizo. La de ahora es otra, más nueva: revísala.')
    expect(Object.keys(reservationsEn.undoCheckIn)).toEqual(Object.keys(reservationsEs.undoCheckIn))
    // El permiso se llama igual que en «Roles y permisos».
    expect(reservationsEs.undoCheckIn.needsPermission).toContain('«Cancelar cuentas sin cobrar»')
  })
})

// hz:97e5caff:D1: «Completar» decía «Reservación completada» y nada avisaba que su cuenta seguía sin cobrar.
describe('ReservationDetail — la cuenta de la cita sigue sin cobrar', () => {
  const cuenta = { id: 'o-1', orderNumber: 'RES-77', amountDueCents: 20050, isTableOrder: false }
  const aviso = `detail.unpaidOrder:${JSON.stringify({ amount: Currency(20050, true), folio: 'RES-77' })}`
  beforeEach(() => {
    vi.clearAllMocks()
    access.allowed = ['reservations:read', 'reservations:update', 'orders:read']
  })
  afterEach(() => {
    access.allowed = ['reservations:read', 'reservations:update']
  })

  it('🔴 al completar lo dice con su folio y lo que falta, y se queda en la ficha con «Ver cuenta»', async () => {
    mockReservation = { ...createTestReservation('CHECKED_IN'), unpaidOrder: cuenta }
    svc.complete.mockImplementation(async () => (mockReservation = { ...createTestReservation('COMPLETED'), unpaidOrder: cuenta }))
    await renderDetail()
    fireEvent.click(await screen.findByRole('button', { name: 'actions.complete' }))
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'toasts.completeSuccess', description: aviso })),
    )
    await waitFor(() => expect(screen.queryByRole('button', { name: 'actions.complete' })).toBeNull())
    expect(within(screen.getByTestId('cuenta-sin-cobrar')).getByText(aviso)).toBeDefined()
    expect(screen.getByRole('link', { name: 'undoCheckIn.viewOrder' }).getAttribute('href')).toBe('/venues/test/orders/o-1')
  })

  it('también antes de completar, para cobrarla a tiempo', async () => {
    mockReservation = { ...createTestReservation('CHECKED_IN'), unpaidOrder: cuenta }
    await renderDetail()
    expect(await screen.findByText(aviso)).toBeDefined()
  })

  it.each([
    ['ya no debe nada', null],
    ['el SERVIDOR es anterior y no lo manda', undefined],
  ])('no avisa si %s', async (_caso, unpaidOrder) => {
    mockReservation = { ...createTestReservation('CHECKED_IN'), unpaidOrder }
    svc.complete.mockImplementation(async () => (mockReservation = { ...createTestReservation('COMPLETED'), unpaidOrder }))
    await renderDetail()
    fireEvent.click(await screen.findByRole('button', { name: 'actions.complete' }))
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'toasts.completeSuccess', description: undefined })),
    )
    expect(screen.queryByTestId('cuenta-sin-cobrar')).toBeNull()
  })

  it('una reserva que no ha llegado no la enseña, y sin permiso de ver cuentas no hay liga', async () => {
    mockReservation = { ...createTestReservation('CONFIRMED'), unpaidOrder: cuenta }
    const { unmount } = await renderDetail()
    await screen.findAllByText(/RES-TEST01/)
    expect(screen.queryByTestId('cuenta-sin-cobrar')).toBeNull()
    unmount()

    access.allowed = ['reservations:read', 'reservations:update']
    mockReservation = { ...createTestReservation('COMPLETED'), unpaidOrder: cuenta }
    await renderDetail()
    expect(await screen.findByText(aviso)).toBeDefined()
    expect(screen.queryByRole('link', { name: 'undoCheckIn.viewOrder' })).toBeNull()
  })
})

// hz:db4e970e:D1: la atendió otra persona y, ya llegada, no había cómo corregirlo: la comisión se iba con la de antes.
describe('ReservationDetail — quién la atendió, ya llegada', () => {
  const ana = { assignedStaffId: 'ana', assignedStaff: { id: 'ana', firstName: 'Ana', lastName: 'Ruiz' } }
  beforeEach(() => {
    access.allowed = ['reservations:read', 'reservations:update', 'teams:read', 'menu:read']
  })
  afterEach(() => {
    access.allowed = ['reservations:read', 'reservations:update']
  })
  const cambiar = () => screen.queryByRole('button', { name: 'person.changeAttendedFor' })

  it.each(['CHECKED_IN', 'COMPLETED'] as const)('🔴 %s y su cuenta sin cobrar: se puede cambiar', async status => {
    mockReservation = { ...createTestReservation(status), ...ana, staffLocked: null }
    await renderDetail()
    await screen.findByText('Ana Ruiz')
    expect(cambiar()).not.toBeNull()
  })

  it('quien no puede ver el menú también: ya llegada, no importa quién hace el servicio', async () => {
    access.allowed = ['reservations:read', 'reservations:update', 'teams:read']
    mockReservation = { ...createTestReservation('CHECKED_IN'), ...ana, staffLocked: null }
    await renderDetail()
    await screen.findByText('Ana Ruiz')
    expect(cambiar()).not.toBeNull()
  })

  it.each(['ORDER_CLOSED', 'ORDER_SHARED'] as const)('🔴 %s: sin botón, y dice por qué', async code => {
    mockReservation = { ...createTestReservation('CHECKED_IN'), ...ana, staffLocked: { code, orderNumber: 'RES-77' } }
    await renderDetail()
    expect(await screen.findByText(`person.locked.${code}`)).toBeDefined()
    expect(cambiar()).toBeNull()
  })

  it('con un SERVIDOR anterior, de una clase o sin permiso no se ofrece', async () => {
    mockReservation = { ...createTestReservation('CHECKED_IN'), ...ana }
    const anterior = await renderDetail()
    await screen.findByText('Ana Ruiz')
    expect(cambiar()).toBeNull()
    anterior.unmount()

    mockReservation = { ...createTestReservation('CHECKED_IN'), ...ana, staffLocked: null, classSessionId: 'c1' }
    const clase = await renderDetail()
    await screen.findByText('Ana Ruiz')
    expect(cambiar()).toBeNull()
    clase.unmount()

    access.allowed = ['reservations:read']
    mockReservation = { ...createTestReservation('CHECKED_IN'), ...ana, staffLocked: { code: 'ORDER_CLOSED', orderNumber: 'RES-77' } }
    await renderDetail()
    await screen.findByText('Ana Ruiz')
    expect(cambiar()).toBeNull()
    expect(screen.queryByText('person.locked.ORDER_CLOSED')).toBeNull()
  })
})
