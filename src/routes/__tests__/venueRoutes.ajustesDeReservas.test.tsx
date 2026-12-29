/**
 * hz:0e9fdf20:D25: las tres páginas de reglas de Reservaciones las abre quien tiene «Configurar reservaciones» y, sin poder guardar, el
 * gerente, el administrador y el dueño. Antes al gerente, que sí podía guardar, dos de ellas lo regresaban al inicio.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { createVenueRoutes } from '@/routes/venueRoutes'
import { AjustesDeReservasRoute } from '@/routes/AjustesDeReservasRoute'

const m = vi.hoisted(() => ({ role: 'MANAGER', configura: true, isLoading: false }))
vi.mock('react-i18next', async original => ({
  ...(await original<object>()),
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'es' } }),
}))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => m.configura, isLoading: m.isLoading, role: m.role }) }))

const abre = (role: string, configura: boolean, isLoading = false) => {
  Object.assign(m, { role, configura, isLoading })
  render(
    <MemoryRouter initialEntries={['/ajustes']}>
      <Routes>
        <Route path="/" element={<p>INICIO</p>} />
        <Route element={<AjustesDeReservasRoute />}>
          <Route path="ajustes" element={<p>AJUSTES</p>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  )
  return screen.queryByText('AJUSTES') !== null
}
beforeEach(() => Object.assign(m, { role: 'MANAGER', configura: true, isLoading: false }))

const reservas = createVenueRoutes().find(r => r.path === 'reservations')!

describe('ajustes de Reservaciones', () => {
  it('🔴 General, Canales y Marca pasan por la misma puerta; la agenda no', () => {
    const puerta = reservas.children!.find(r => (r.element as { type?: unknown } | undefined)?.type === AjustesDeReservasRoute)
    expect(puerta?.children?.map(r => r.path)).toEqual(['settings', 'online-booking', 'branding'])
    expect((reservas.element as { props: { permission?: string } }).props.permission).toBe('reservations:read')
    expect(reservas.children!.map(r => r.path)).toEqual(expect.arrayContaining(['calendar', 'waitlist', ':reservationId']))
  })

  it.each([
    ['MANAGER', true, true],
    ['CASHIER', true, true], // el dueño le prendió la casilla
    ['CASHIER', false, false],
    ['HOST', false, false],
    ['MANAGER', false, true], // ve sin guardar, como el administrador (Codex r3): ya abría Marca y asignaba profesionistas
    ['ADMIN', false, true], // conserva lo que ya abría: adentro hay cosas con su propio permiso
    ['OWNER', false, true],
  ])('🔴 %s con la casilla %s: abre %s', (role, configura, esperado) => {
    expect(abre(role, configura)).toBe(esperado)
    // Quien llega con la liga y no puede, lee por qué; no lo regresa al inicio sin decirle nada.
    expect(screen.queryByText('routeProtection.accessDenied') !== null).toBe(!esperado)
  })

  it('mientras cargan los permisos no lo regresa al inicio', () => {
    expect(abre('CASHIER', false, true)).toBe(true)
  })
})
