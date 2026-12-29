/**
 * hz:0e9fdf20:D25: las tres páginas de reglas de Reservaciones las abre quien tiene «Configurar reservaciones», no un puesto. Antes dos
 * pedían ser administrador (al gerente, que sí podía guardar, lo regresaban al inicio) y la marca la abría cualquiera.
 */
import { describe, expect, it } from 'vitest'
import { createVenueRoutes } from '@/routes/venueRoutes'
import { PermissionProtectedRoute } from '@/routes/PermissionProtectedRoute'

const reservas = createVenueRoutes().find(r => r.path === 'reservations')!
const guarda = (path: string) => {
  const e = reservas.children!.find(r => r.path === path)!.element as { type: unknown; props: { permission?: string } }
  return [e.type === PermissionProtectedRoute, e.props.permission]
}

describe('ajustes de Reservaciones', () => {
  it.each(['settings', 'online-booking', 'branding'])('🔴 %s pide reservations:configure', path => {
    expect(guarda(path)).toEqual([true, 'reservations:configure'])
  })

  it('la agenda y la lista de espera siguen pidiendo sólo ver reservaciones', () => {
    expect((reservas.element as { props: { permission?: string } }).props.permission).toBe('reservations:read')
    for (const path of ['calendar', 'waitlist', ':reservationId']) expect(guarda(path)).toEqual([false, undefined])
  })
})
