import { describe, expect, it } from 'vitest'
import home from '@/locales/es/home.json'
import notifications from '@/locales/es/notifications.json'
import reservations from '@/locales/es/reservations.json'

// Glosario (docs/audit/2026-12-12-un-mismo-nombre/glosario.md, «Estados de una reserva»): el panel y el POS dicen lo mismo (hz:c9c10e68:D1).
describe('la llegada de una cita se llama igual que en el POS', () => {
  it('los estados y los botones', () => {
    for (const estados of [reservations.status, home.reservationStatus]) {
      expect(estados).toMatchObject({ CHECKED_IN: 'Llegó', NO_SHOW: 'No se presentó' })
    }
    expect(reservations.actions).toMatchObject({ checkIn: 'Marcar llegada', markNoShow: 'No se presentó' })
  })

  it('ningún texto dice «Check-in» ni «No Show»', () => {
    expect(JSON.stringify([Object.values(reservations), Object.values(notifications), home.reservationStatus, home.cards])).not.toMatch(
      /: ?"[^"]*(check-in|no[- ]show)/i,
    )
  })
})
