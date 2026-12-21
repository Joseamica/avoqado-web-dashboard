import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

import esOnline from '@/locales/es/onlineOrdering.json'
import enOnline from '@/locales/en/onlineOrdering.json'

// `t` con los textos reales en español: lo que se prueba es lo que lee la caja.
const texto = (key: string, o?: Record<string, unknown>) => {
  const raw = key.split('.').reduce<unknown>((n, k) => (n as Record<string, unknown> | undefined)?.[k], esOnline) as string
  return Object.entries(o ?? {}).reduce((s, [k, v]) => s.replace(`{{${k}}}`, String(v)), raw)
}
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: texto, i18n: { language: 'es' } }) }))
// «Zona del negocio» de mentira: UTC-6 fijo. Lo que importa es que el día se compara en ESA zona, no en la del navegador.
const aNegocio = (d: string | Date) => new Date(new Date(d).getTime() - 6 * 3600_000)
vi.mock('@/utils/datetime', () => ({
  useVenueDateTime: () => ({
    formatTime: (d: string) => aNegocio(d).toISOString().slice(11, 16).replace(/^0/, ''),
    formatDateISO: (d: string | Date) => aNegocio(d).toISOString().slice(0, 10),
  }),
}))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))

import type { GuardadoParaCaja, ToPayResponse } from '@/types/onlineOrdering'
import { AlLlegarSection } from '../components/AlLlegarSection'

// «Ahora» del servidor: 5 dic, 20:00 en el negocio (02:00 UTC del 6).
const SERVER = '2026-12-06T02:00:00.000Z'
const g = (over: Partial<GuardadoParaCaja> = {}): GuardadoParaCaja => ({
  guardadoId: 'g1',
  folio: 'AB123',
  customerName: 'Ana',
  total: 84,
  lines: [{ name: 'Licuado', quantity: 1 }],
  valeHasta: '2026-12-06T04:00:00.000Z',
  abrimos: null,
  createdAt: '2026-12-05T20:00:00.000Z',
  desenlace: null,
  ...over,
})
const res = (alLlegar: GuardadoParaCaja[]): ToPayResponse => ({
  serverTime: SERVER,
  enabled: true,
  requiresAcceptance: false,
  showTile: false,
  pollSeconds: 30,
  counts: { toPay: 0, toDeliver: 0, alLlegar: alLlegar.length },
  toPay: [],
  toDeliver: [],
  alLlegar,
  nextCursors: { toPay: null, toDeliver: null },
  store: null,
})
const vista = (item: GuardadoParaCaja) => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AlLlegarSection venueId="venue-1" data={res([item])} />
    </QueryClientProvider>,
  )
  return screen.getByTestId('al-llegar-g1')
}

describe('«Se prepara al llegar» · fecha de la salida', () => {
  it('salida de mañana: «Para la salida de mañana, 9:00», con su clase, y ya no «Vale hasta»', () => {
    const card = vista(g({ salida: { hora: '2026-12-06T15:00:00.000Z', clase: 'Pilates 9:00' } }))
    expect(card).toHaveTextContent('Para la salida de mañana, 9:00 · Pilates 9:00')
    expect(card).not.toHaveTextContent('Vale hasta')
  })

  it('salida de hoy (en la zona del negocio, aunque en UTC ya sea otro día)', () => {
    const card = vista(g({ salida: { hora: '2026-12-06T03:00:00.000Z', clase: '' } }))
    expect(card).toHaveTextContent('Para la salida de hoy, 21:00')
  })

  it('salida de otro día: «del 24 dic, 9:00»', () => {
    const card = vista(g({ salida: { hora: '2026-12-24T15:00:00.000Z', clase: 'Yoga' } }))
    expect(card).toHaveTextContent('Para la salida del 24 dic, 9:00 · Yoga')
  })

  it('un pedido normal (sin salida) sigue como hoy: «Vale hasta»', () => {
    expect(vista(g())).toHaveTextContent('Vale hasta 22:00')
  })

  it('las llaves de la salida existen igual en es y en', () => {
    expect(Object.keys(enOnline.salida).sort()).toEqual(Object.keys(esOnline.salida).sort())
  })
})
