/**
 * Tocar un aviso de OTRA sucursal abre esa sucursal, no la que está abierta (Codex, apps viejas, 29-oct).
 * Antes: viendo B, el aviso de una reserva de A abría /venues/B/reservations/<id> y no la encontraba.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'

const estado = vi.hoisted(() => ({
  notifications: [] as Array<Record<string, unknown>>,
  actual: {} as Record<string, unknown>,
  allVenues: [] as Array<Record<string, unknown>>,
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))
vi.mock('@/context/NotificationContext', () => ({
  useNotificationBadge: () => ({ unreadCount: 1, hasUnread: true }),
  useNotifications: () => ({ notifications: estado.notifications, markAsRead: vi.fn(), markAllAsRead: vi.fn(), loading: false }),
}))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => estado.actual,
}))
vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    activeVenue: null,
    allVenues: estado.allVenues,
    // «sucursal-a» es de marca blanca.
    getVenueBasePath: (v: { slug: string }) => (v.slug === 'sucursal-a' ? '/wl/venues/sucursal-a' : `/venues/${v.slug}`),
  }),
}))
vi.mock('@/services/notification.service', async importOriginal => ({
  ...(await importOriginal<typeof import('@/services/notification.service')>()),
  formatNotificationTime: () => 'hace 1 min',
}))
vi.mock('@/components/announcements/AnnouncementModal', () => ({ AnnouncementModal: () => null }))

import { NotificationBell } from '../NotificationBell'

const aviso = (extra: Record<string, unknown>) => ({
  id: 'n1',
  title: 'Corrigieron una llegada',
  message: 'Ana sí llegó',
  isRead: false,
  priority: 'NORMAL',
  createdAt: new Date().toISOString(),
  actionUrl: 'reservations/r1',
  ...extra,
})

const original = window.location
beforeEach(() => {
  estado.actual = { fullBasePath: '/venues/sucursal-b', venueBasePath: '/venues', venueSlug: 'sucursal-b' }
  estado.allVenues = [
    { id: 'venue-a', slug: 'sucursal-a', role: 'MANAGER' },
    { id: 'venue-b', slug: 'sucursal-b', role: 'OWNER' },
  ]
  Object.defineProperty(window, 'location', { configurable: true, value: { href: '' } })
})
afterEach(() => {
  Object.defineProperty(window, 'location', { configurable: true, value: original })
})

async function tocar(texto: string) {
  render(
    <MemoryRouter>
      <NotificationBell />
    </MemoryRouter>,
  )
  await userEvent.click(screen.getByRole('button'))
  await userEvent.click(await screen.findByText(texto))
}
const tocarElAviso = () => tocar('Corrigieron una llegada')

describe('Campanita: el aviso abre su sucursal', () => {
  it('aviso de la lista (trae venue.slug) de otra sucursal', async () => {
    estado.notifications = [aviso({ venue: { id: 'venue-a', name: 'A', slug: 'sucursal-a' } })]
    await tocarElAviso()
    expect(window.location.href).toBe('/venues/sucursal-a/reservations/r1')
  })

  it('aviso recién llegado por socket (sólo venueId)', async () => {
    estado.notifications = [aviso({ venueId: 'venue-a' })]
    await tocarElAviso()
    expect(window.location.href).toBe('/venues/sucursal-a/reservations/r1')
  })
})

// «/venues/notifications» se leía como una sucursal llamada «notifications», y una liga suelta caía en una página que no existe.
describe('Campanita desde el panel de varios negocios, sin ninguna sucursal abierta', () => {
  beforeEach(() => {
    estado.actual = { fullBasePath: '/venues', venueBasePath: '/venues', venueSlug: null }
    estado.notifications = [aviso({})]
  })

  it.each([
    ['la última que usó', 'sucursal-a', '/wl/venues/sucursal-a'],
    ['si no hay última, donde es dueña', null, '/venues/sucursal-b'],
    ['si la última ya cerró, otra', 'cerrada', '/venues/sucursal-b'],
  ])('«Ver todas» y un aviso sin sucursal abren %s', async (_, ultima, sucursal) => {
    vi.mocked(localStorage.getItem).mockImplementation(k => (k === 'avoqado_current_venue_slug' ? ultima : null))
    estado.allVenues.unshift({ id: 'venue-c', slug: 'cerrada', role: 'OWNER', status: 'CLOSED' })
    await tocar('view_all')
    expect(window.location.href).toBe(`${sucursal}/notifications`)
    cleanup()
    await tocarElAviso()
    expect(window.location.href).toBe(`${sucursal}/reservations/r1`)
  })

  it('un aviso que sí dice su sucursal abre ésa, no la última que usó', async () => {
    vi.mocked(localStorage.getItem).mockReturnValue('sucursal-a')
    estado.notifications = [aviso({ venueId: 'venue-b' })]
    await tocarElAviso()
    expect(window.location.href).toBe('/venues/sucursal-b/reservations/r1')
  })
})
