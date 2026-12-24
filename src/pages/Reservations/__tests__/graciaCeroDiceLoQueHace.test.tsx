/**
 * hz:2c557f40:D2: con 0 minutos el sistema NO marca «No se presentó» (el trabajo automático del SERVIDOR sólo toma
 * `noShowGraceMin > 0`) y el kiosco deja de recibir llegadas a la hora de inicio. La opción decía «Sin gracia», que se lee como
 * «márcala al instante».
 */
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, within } from '@testing-library/react'
import en from '@/locales/en/reservations.json'
import es from '@/locales/es/reservations.json'
import reservationService from '@/services/reservation.service'
import { renderSettings, savedSettings } from './reservationSettingsHarness'

const idioma = vi.hoisted(() => ({ textos: {} as Record<string, unknown> }))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) =>
      key.split('.').reduce<unknown>((nodo, parte) => (nodo as Record<string, unknown> | undefined)?.[parte], idioma.textos) ?? key,
    i18n: { language: 'es' },
  }),
}))
// Las opciones con su ETIQUETA (el sustituto común enseña el código, y aquí se prueba lo que lee el dueño).
vi.mock('@/components/ui/select', () => ({
  Select: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  SelectTrigger: ({ 'aria-label': label }: { 'aria-label'?: string }) => <button type="button" role="combobox" aria-label={label} />,
  SelectValue: () => null,
  SelectContent: ({ children }: { children?: ReactNode }) => <ul>{children}</ul>,
  SelectItem: ({ value, children }: { value: string; children?: ReactNode }) => <li data-value={value}>{children}</li>,
}))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'venue-1', fullBasePath: '/venues/test' }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true, isLoading: false }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: () => undefined }) }))
vi.mock('@/services/reservation.service', () => ({ default: { getSettings: vi.fn(), updateSettings: vi.fn() } }))
vi.mock('@/services/ecommerceMerchant.service', () => ({ ecommerceMerchantAPI: { listByVenue: async () => [] } }))
vi.mock('@/services/googleCalendar.service', () => ({ default: { listConnections: async () => ({ connections: [] }) } }))
vi.mock('@/pages/GoogleCalendar/components/GoogleCalendarConnectionCard', () => ({ GoogleCalendarConnectionCard: () => null }))
vi.mock('../components/GoogleCalendarDeadLetterBanner', () => ({ GoogleCalendarDeadLetterBanner: () => null }))
vi.mock('../components/GoogleCalendarPrivacySection', () => ({ GoogleCalendarPrivacySection: () => null }))
vi.mock('../components/ReservationStaffConfiguration', () => ({ ReservationStaffConfiguration: () => null }))

beforeEach(() => {
  vi.mocked(reservationService.getSettings).mockResolvedValue(savedSettings())
})

describe('Gracia para «No se presentó»: la opción 0 dice lo que hace', () => {
  it.each([
    ['es', es, 'No marcar automáticamente', /hasta que alguien de tu equipo la marque.*kiosco.*hasta la hora de inicio/],
    ['en', en, 'Don’t mark automatically', /until someone on your team marks it.*kiosk.*until the start time/],
  ])('%s', async (_codigo, textos, opcion, consecuencia) => {
    idioma.textos = textos
    renderSettings()

    const fila = (await screen.findByRole('combobox', { name: textos.settings.scheduling.noShowGrace })).parentElement!
    const opciones = within(fila).getAllByRole('listitem')
    expect(opciones[0]).toHaveAttribute('data-value', '0')
    expect(opciones[0]).toHaveTextContent(opcion)
    expect(opciones.map(o => o.getAttribute('data-value'))).toEqual(['0', '5', '10', '15', '30', '45', '60', '120'])

    // La ayuda nombra la opción igual que la lista y dice qué pasa con la reservación y con el kiosco.
    expect(textos.settings.scheduling.noShowGraceHelp).toContain(opcion)
    expect(textos.settings.scheduling.noShowGraceHelp).toMatch(consecuencia)
  })
})
