/** hz:0e9fdf20:D21: el tipo y la prioridad de un aviso se leen en el idioma del panel, no «Payment Received» ni «High». */
import { expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const estado = vi.hoisted(() => ({ textos: {} as Record<string, unknown>, avisos: [] as Array<Record<string, unknown>> }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, o?: { defaultValue?: string }) =>
      k.split('.').reduce<unknown>((x, p) => (x as Record<string, unknown> | undefined)?.[p], estado.textos) ?? o?.defaultValue ?? k,
  }),
}))
vi.mock('@/context/NotificationContext', () => ({
  useNotifications: () => ({ notifications: estado.avisos, unreadCount: 0, loading: false, error: null, filters: {}, venueId: 'v1' }),
}))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ fullBasePath: '/venues/demo', venueBasePath: '/venues', venueSlug: 'demo' }),
}))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ allVenues: [] }) }))

import es from '@/locales/es/notifications.json'
import en from '@/locales/en/notifications.json'
import { NotificationsPage } from '../NotificationsPage'

it.each([
  ['es', es, 'ALERT', 'HIGH', 'Alerta', 'Alta'],
  ['es', es, 'SUBSCRIPTION_PAYMENT_FAILED', 'NORMAL', 'No se pudo cobrar tu plan', 'Normal'],
  ['en', en, 'PAYMENT_RECEIVED', 'URGENT', 'Payment Received', 'Urgent'],
  ['es', es, 'UN_TIPO_NUEVO', 'LOW', 'Un Tipo Nuevo', 'Baja'],
])('%s', (_idioma, textos, type, priority, tipo, prioridad) => {
  estado.textos = textos
  estado.avisos = [{ id: 'a', title: 'Aviso', message: 'Algo pasó', isRead: true, priority, type, createdAt: new Date().toISOString() }]
  render(
    <MemoryRouter>
      <NotificationsPage />
    </MemoryRouter>,
  )
  expect(screen.getByText(tipo)).toBeInTheDocument()
  expect(screen.getByText(prioridad)).toBeInTheDocument()
})
