import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { AxiosError } from 'axios'
import { http, HttpResponse } from 'msw'
import api from '@/api'
import { reservationService } from '@/services/reservation.service'
import { server } from '@/test/setup'
import { mockStore, createMockReservation, createMockWaitlistEntry } from '@/test/mocks/handlers'

describe('Reservation Service', () => {
  const venueId = 'test-venue-id'

  beforeEach(() => {
    mockStore.reset()
  })

  // ==================== RESERVATIONS CRUD ====================

  describe('getReservations()', () => {
    it('should return paginated list', async () => {
      createMockReservation(venueId)
      createMockReservation(venueId, { guestName: 'Second Guest' })

      const response = await reservationService.getReservations(venueId)

      expect(response.data).toHaveLength(2)
      expect(response.meta).toMatchObject({
        total: 2,
        page: 1,
        pageSize: 20,
      })
    })

    it('should filter by status', async () => {
      createMockReservation(venueId, { status: 'PENDING' })
      createMockReservation(venueId, { status: 'CONFIRMED' })
      createMockReservation(venueId, { status: 'CANCELLED' })

      const response = await reservationService.getReservations(venueId, { status: 'CONFIRMED' })

      expect(response.data).toHaveLength(1)
      expect(response.data[0].status).toBe('CONFIRMED')
    })

    it('should filter by search term', async () => {
      createMockReservation(venueId, { guestName: 'Alice Johnson' })
      createMockReservation(venueId, { guestName: 'Bob Smith' })

      const response = await reservationService.getReservations(venueId, { search: 'Alice' })

      expect(response.data).toHaveLength(1)
      expect(response.data[0].guestName).toBe('Alice Johnson')
    })

    it('should filter by date range', async () => {
      createMockReservation(venueId, { startsAt: '2026-03-01T14:00:00.000Z' })
      createMockReservation(venueId, { startsAt: '2026-03-05T14:00:00.000Z' })
      createMockReservation(venueId, { startsAt: '2026-03-10T14:00:00.000Z' })

      const response = await reservationService.getReservations(venueId, {
        dateFrom: '2026-03-01',
        dateTo: '2026-03-05',
      })

      expect(response.data).toHaveLength(2)
    })

    it('should filter by channel', async () => {
      createMockReservation(venueId, { channel: 'DASHBOARD' })
      createMockReservation(venueId, { channel: 'WEB' })

      const response = await reservationService.getReservations(venueId, { channel: 'WEB' })

      expect(response.data).toHaveLength(1)
      expect(response.data[0].channel).toBe('WEB')
    })
  })

  describe('getReservation()', () => {
    it('should return a single reservation by ID', async () => {
      const created = createMockReservation(venueId, { guestName: 'Jane Doe' })

      const response = await reservationService.getReservation(venueId, created.id)

      expect(response.id).toBe(created.id)
      expect(response.guestName).toBe('Jane Doe')
    })
  })

  describe('createReservation()', () => {
    it('should create a reservation with generated confirmationCode', async () => {
      const response = await reservationService.createReservation(
        venueId,
        {
          startsAt: '2026-03-01T14:00:00.000Z',
          endsAt: '2026-03-01T15:00:00.000Z',
          duration: 60,
          partySize: 4,
          guestName: 'New Guest',
        },
        'llave-de-prueba-1',
      )

      expect(response.id).toBeDefined()
      expect(response.confirmationCode).toMatch(/^RES-/)
      expect(response.guestName).toBe('New Guest')
      expect(response.partySize).toBe(4)
    })
  })

  describe('updateReservation()', () => {
    it('should update reservation fields', async () => {
      const created = createMockReservation(venueId, { guestName: 'Original' })

      const response = await reservationService.updateReservation(venueId, created.id, {
        guestName: 'Updated Name',
        partySize: 6,
      })

      expect(response.guestName).toBe('Updated Name')
      expect(response.partySize).toBe(6)
    })
  })

  describe('cancelReservation()', () => {
    it('should cancel with a reason', async () => {
      const created = createMockReservation(venueId)

      const response = await reservationService.cancelReservation(venueId, created.id, 'Changed plans')

      expect(response.status).toBe('CANCELLED')
      expect(response.cancellationReason).toBe('Changed plans')
      expect(response.cancelledAt).toBeDefined()
    })
  })

  // ==================== STATE TRANSITIONS ====================

  describe('confirmReservation()', () => {
    it('should transition status to CONFIRMED', async () => {
      const created = createMockReservation(venueId, { status: 'PENDING' })

      const response = await reservationService.confirmReservation(venueId, created.id)

      expect(response.status).toBe('CONFIRMED')
      expect(response.confirmedAt).toBeDefined()
    })
  })

  describe('checkIn()', () => {
    it('should transition status to CHECKED_IN', async () => {
      const created = createMockReservation(venueId, { status: 'CONFIRMED' })

      const response = await reservationService.checkIn(venueId, created.id)

      expect(response.status).toBe('CHECKED_IN')
      expect(response.checkedInAt).toBeDefined()
    })
  })

  describe('complete()', () => {
    it('should transition status to COMPLETED', async () => {
      const created = createMockReservation(venueId, { status: 'CHECKED_IN' })

      const response = await reservationService.complete(venueId, created.id)

      expect(response.status).toBe('COMPLETED')
      expect(response.completedAt).toBeDefined()
    })
  })

  describe('markNoShow()', () => {
    it('should transition status to NO_SHOW', async () => {
      const created = createMockReservation(venueId, { status: 'CONFIRMED' })

      const response = await reservationService.markNoShow(venueId, created.id)

      expect(response.status).toBe('NO_SHOW')
      expect(response.noShowAt).toBeDefined()
    })
  })

  describe('reschedule()', () => {
    it('should update startsAt and endsAt', async () => {
      const created = createMockReservation(venueId)

      const newStart = '2026-04-01T18:00:00.000Z'
      const newEnd = '2026-04-01T19:30:00.000Z'
      const response = await reservationService.reschedule(venueId, created.id, {
        startsAt: newStart,
        endsAt: newEnd,
      })

      expect(response.startsAt).toBe(newStart)
      expect(response.endsAt).toBe(newEnd)
    })
  })

  // ==================== STATS / CALENDAR / AVAILABILITY ====================

  describe('getStats()', () => {
    it('should return stats with byStatus counts', async () => {
      createMockReservation(venueId, { status: 'PENDING', startsAt: '2026-03-01T10:00:00.000Z' })
      createMockReservation(venueId, { status: 'CONFIRMED', startsAt: '2026-03-01T14:00:00.000Z' })
      createMockReservation(venueId, { status: 'NO_SHOW', startsAt: '2026-03-01T16:00:00.000Z' })

      const response = await reservationService.getStats(venueId, '2026-03-01', '2026-03-01')

      expect(response.total).toBe(3)
      expect(response.byStatus.PENDING).toBe(1)
      expect(response.byStatus.CONFIRMED).toBe(1)
      expect(response.byStatus.NO_SHOW).toBe(1)
      expect(response.noShowRate).toBeCloseTo(1 / 3)
    })
  })

  describe('getCalendar()', () => {
    it('should return reservations within date range', async () => {
      createMockReservation(venueId, { startsAt: '2026-03-01T10:00:00.000Z' })
      createMockReservation(venueId, { startsAt: '2026-03-02T14:00:00.000Z' })

      const response = await reservationService.getCalendar(venueId, '2026-03-01', '2026-03-02')

      expect(response.reservations).toHaveLength(2)
    })
  })

  describe('getAvailability()', () => {
    it('should return slots for a date', async () => {
      const response = await reservationService.getAvailability(venueId, { date: '2026-03-01' })

      expect(response.date).toBe('2026-03-01')
      expect(response.slots.length).toBeGreaterThan(0)
      expect(response.slots[0]).toHaveProperty('startsAt')
      expect(response.slots[0]).toHaveProperty('availableTables')
    })
  })

  // ==================== WAITLIST ====================

  describe('getWaitlist()', () => {
    it('should return waitlist entries', async () => {
      createMockWaitlistEntry(venueId, { guestName: 'Waiting 1' })
      createMockWaitlistEntry(venueId, { guestName: 'Waiting 2' })

      const response = await reservationService.getWaitlist(venueId)

      expect(response).toHaveLength(2)
    })
  })

  describe('addToWaitlist()', () => {
    it('should add entry to waitlist', async () => {
      const response = await reservationService.addToWaitlist(venueId, {
        guestName: 'Walk-in Guest',
        partySize: 3,
        desiredStartAt: '2026-03-01T19:00:00.000Z',
      })

      expect(response.id).toBeDefined()
      expect(response.guestName).toBe('Walk-in Guest')
      expect(response.status).toBe('WAITING')
    })
  })

  describe('removeFromWaitlist()', () => {
    it('should remove entry from waitlist', async () => {
      const entry = createMockWaitlistEntry(venueId)

      await reservationService.removeFromWaitlist(venueId, entry.id)

      const remaining = await reservationService.getWaitlist(venueId)
      expect(remaining).toHaveLength(0)
    })
  })

  describe('promoteWaitlist()', () => {
    it('should promote entry with reservation link', async () => {
      const entry = createMockWaitlistEntry(venueId)
      const reservation = createMockReservation(venueId)

      const response = await reservationService.promoteWaitlist(venueId, entry.id, reservation.id)

      expect(response.status).toBe('PROMOTED')
      expect(response.promotedReservationId).toBe(reservation.id)
    })
  })

  // ==================== SETTINGS ====================

  describe('getSettings()', () => {
    it('should return default settings', async () => {
      const response = await reservationService.getSettings(venueId)

      expect(response.scheduling).toBeDefined()
      expect(response.scheduling.slotIntervalMin).toBe(15)
      expect(response.deposits).toBeDefined()
      expect(response.waitlist).toBeDefined()
    })
  })

  describe('updateSettings()', () => {
    it('should update settings', async () => {
      const response = await reservationService.updateSettings(venueId, {
        scheduling: {
          slotIntervalMin: 30,
          defaultDurationMin: 90,
          autoConfirm: true,
          maxAdvanceDays: 60,
          minNoticeMin: 120,
          noShowGraceMin: 30,
          pacingMaxPerSlot: 5,
          onlineCapacityPercent: 70,
        },
      })

      expect(response.scheduling.slotIntervalMin).toBe(30)
      expect(response.scheduling.autoConfirm).toBe(true)
    })
  })
  // ==================== D4 · «SÍ LLEGÓ» (deshacer un No asistió) ====================

  describe('deshacer un No asistió', () => {
    const base = `*/api/v1/dashboard/venues/${venueId}/reservations/res-1/no-show/undo`
    const plan = { creditToReconsume: 1, clearFee: true, restoreDeposit: false, pending: [] }

    it('previewUndoNoShow() hace GET a la ruta de la vista previa y devuelve el plan', async () => {
      server.use(http.get(base, () => HttpResponse.json({ plan })))

      const response = await reservationService.previewUndoNoShow(venueId, 'res-1')

      expect(response.plan).toEqual(plan)
    })

    it('undoNoShow() hace POST con el motivo y devuelve outcome, plan y corrección', async () => {
      let body: unknown
      server.use(
        http.post(base, async ({ request }) => {
          body = await request.json()
          return HttpResponse.json({
            outcome: 'UNDONE',
            reservation: { id: 'res-1', status: 'CHECKED_IN' },
            plan,
            correction: { id: 'cor-1', pending: [], resolvedAt: null },
          })
        }),
      )

      const response = await reservationService.undoNoShow(venueId, 'res-1', 'Sí vino')

      expect(body).toEqual({ reason: 'Sí vino' })
      expect(response.outcome).toBe('UNDONE')
      expect(response.correction.id).toBe('cor-1')
    })

    it('undoNoShow() sin motivo manda un cuerpo vacío (no `reason: undefined`)', async () => {
      let body: unknown
      server.use(
        http.post(base, async ({ request }) => {
          body = await request.json()
          return HttpResponse.json({
            outcome: 'ALREADY_UNDONE',
            reservation: {},
            plan,
            correction: { id: 'c', pending: [], resolvedAt: null },
          })
        }),
      )

      const response = await reservationService.undoNoShow(venueId, 'res-1')

      expect(body).toEqual({})
      expect(response.outcome).toBe('ALREADY_UNDONE')
    })

    it('resolveNoShowCorrection() hace POST a /resolve con la nota y devuelve resolvedAt', async () => {
      let body: unknown
      server.use(
        http.post(`${base}/resolve`, async ({ request }) => {
          body = await request.json()
          return HttpResponse.json({ resolvedAt: '2026-10-28T16:00:00.000Z' })
        }),
      )

      const response = await reservationService.resolveNoShowCorrection(venueId, 'res-1', 'Ya la cobré')

      expect(body).toEqual({ note: 'Ya la cobré' })
      expect(response.resolvedAt).toBe('2026-10-28T16:00:00.000Z')
    })
  })

  // ==================== ANTICIPO QUE PIDE EL PERSONAL (hz:0e9fdf20:D1) ====================

  describe('anticipo que pide el personal', () => {
    const base = `*/api/v1/dashboard/venues/${venueId}/reservations/res-1`
    const pedidos: { ruta: string; llave: string | null; cuerpo: string }[] = []
    const anotar = async ({ request }: { request: Request }) => {
      const ruta = `${request.method} ${new URL(request.url).pathname.split('/res-1')[1]}`
      pedidos.push({ ruta, llave: request.headers.get('Idempotency-Key'), cuerpo: await request.text() })
      return HttpResponse.json({ reservation: { id: 'res-1' }, whatsapp: 'SENT', payUrl: null })
    }

    beforeEach(() => {
      pedidos.length = 0
      server.use(http.post(`${base}/*`, anotar), http.delete(`${base}/*`, anotar))
    })

    const OPERACIONES = [
      [
        'pedir',
        () => reservationService.requestDeposit(venueId, 'res-1', { amount: 300, sendWhatsApp: true }),
        'POST /deposit-request',
        '{"amount":300,"sendWhatsApp":true}',
      ],
      ['mandar', () => reservationService.sendDepositLink(venueId, 'res-1'), 'POST /deposit-request/send', ''],
      ['quitar', () => reservationService.removeDepositRequest(venueId, 'res-1'), 'DELETE /deposit-request', ''],
      ['devolver', () => reservationService.refundDepositRequest(venueId, 'res-1'), 'POST /deposit-request/refund', ''],
      [
        'devolver contestando',
        () => reservationService.refundDepositRequest(venueId, 'res-1', true),
        'POST /deposit-request/refund',
        '{"answersDepositQuestion":true}',
      ],
      ['cobrado sólo lo que faltaba', () => reservationService.settleDepositRequest(venueId, 'res-1'), 'POST /deposit-request/settled', ''],
      ['llegó contestando', () => reservationService.checkIn(venueId, 'res-1', true), 'POST /check-in', '{"answersDepositQuestion":true}'],
      [
        'no vino contestando',
        () => reservationService.markNoShow(venueId, 'res-1', true),
        'POST /no-show',
        '{"answersDepositQuestion":true}',
      ],
    ] as const

    it.each(OPERACIONES)('%s: cada toque lleva su propia llave', async (_que, tocar, ruta, cuerpo) => {
      await tocar()
      await tocar()

      expect(pedidos.map(p => [p.ruta, p.cuerpo])).toEqual([
        [ruta, cuerpo],
        [ruta, cuerpo],
      ])
      expect(pedidos[0].llave).toBeTruthy()
      expect(pedidos[1].llave).toBeTruthy()
      expect(pedidos[0].llave).not.toBe(pedidos[1].llave)
    })

    describe('se corta la red', () => {
      const adaptador = api.defaults.adapter
      afterEach(() => {
        api.defaults.adapter = adaptador
      })

      it.each(OPERACIONES)('%s: sale una sola vez, con su plazo', async (que, tocar) => {
        const plazos: unknown[] = []
        api.defaults.adapter = async config => {
          plazos.push(config.timeout)
          throw new AxiosError('Network Error', AxiosError.ERR_NETWORK, config)
        }
        await expect(tocar()).rejects.toThrow('Network Error')
        expect(plazos).toEqual([que === 'quitar' ? 25_000 : 15_000])
      })
    })

    it('«Llegó» y «No asistió» sueltos mandan lo mismo que hoy: sin cuerpo y sin llave', async () => {
      await reservationService.checkIn(venueId, 'res-1')
      await reservationService.markNoShow(venueId, 'res-1')

      expect(pedidos).toEqual([
        { ruta: 'POST /check-in', llave: null, cuerpo: '' },
        { ruta: 'POST /no-show', llave: null, cuerpo: '' },
      ])
    })
  })
})
