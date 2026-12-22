/** hz:627e2d60:D8: al suspender, el dueño lee hasta cuándo está pagado su plan y que no se renovará. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import es from '@/locales/es/venue.json'
import en from '@/locales/en/venue.json'
import { SuspendedPlanNote, suspendedPlanCopy } from '../SuspendedPlanNote'

const m = vi.hoisted(() => ({ plan: vi.fn() }))
vi.mock('@/services/features.service', () => ({ getVenuePlan: m.plan }))
vi.mock('@/utils/datetime', () => ({ useVenueDateTime: () => ({ formatDate: (d: string) => `[${d}]` }) }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, o: Record<string, string> = {}) =>
      (es.suspendedPlan as Record<string, string>)[k.replace('suspendedPlan.', '')].replace('{{date}}', o.date ?? '{{date}}'),
  }),
}))

const FIN = '2099-01-15T12:00:00.000Z' // lejos: la nota compara con hoy
const HOY = Date.parse('2026-12-22T12:00:00Z')
const YA = '2026-12-21T12:00:00.000Z'
const plan = (over: object) =>
  ({ stripeSubscriptionId: 'sub_1', state: 'active', currentPeriodEnd: FIN, trialEndsAt: null, ...over }) as any
const pintar = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SuspendedPlanNote venueId="v1" />
    </QueryClientProvider>,
  )

beforeEach(() => {
  m.plan.mockReset() // con llaves: si se devuelve, vitest lo llama como limpieza
})

describe('qué se le dice al dueño', () => {
  it.each([
    ['pagado', plan({}), { key: 'active', date: FIN }],
    ['en prueba', plan({ state: 'trial', trialEndsAt: FIN }), { key: 'trial', date: FIN }],
    ['ya cancelado', plan({ state: 'canceling' }), { key: 'canceling', date: FIN }],
    ['con un pago pendiente', plan({ state: 'past_due' }), { key: 'generic' }],
    ['apagado por deuda', plan({ state: 'suspended' }), { key: 'generic' }],
    ['pagado sin fecha', plan({ currentPeriodEnd: null }), { key: 'generic' }],
    ['regalado, sin Stripe', plan({ stripeSubscriptionId: null }), { key: 'generic' }],
    [
      'campaña pagada',
      plan({ stripeSubscriptionId: null, state: 'none', origin: { kind: 'CONTRACT', currentPeriodEnd: FIN, cancelAt: null } }),
      { key: 'active', date: FIN },
    ],
    ['campaña cancelada', plan({ origin: { kind: 'CONTRACT', currentPeriodEnd: FIN, cancelAt: FIN } }), { key: 'canceling', date: FIN }],
    [
      'campaña con pago atorado',
      plan({ origin: { kind: 'CONTRACT', currentPeriodEnd: FIN, cancelAt: null, paymentIssue: 'x' } }),
      { key: 'generic' },
    ],
    [
      'campaña al corriente y un Pro viejo de baja',
      plan({ state: 'suspended', origin: { kind: 'CONTRACT', currentPeriodEnd: FIN, cancelAt: null } }),
      { key: 'active', date: FIN },
    ],
    ['Básico', plan({ state: 'none', stripeSubscriptionId: null, basicPlan: { currentPeriodEnd: FIN } }), { key: 'active', date: FIN }],
    ['Básico de un servidor sin su fecha', plan({ stripeSubscriptionId: null, basicPlan: { active: true } }), { key: 'generic' }],
    ['de baja por deuda, sin nada vivo', plan({ state: 'suspended', stripeSubscriptionId: null }), { key: 'generic' }],
    ['de baja en Stripe, con el vínculo todavía', plan({ state: 'suspended', origin: { kind: 'NONE' } }), { key: 'generic' }],
    [
      'campaña con la renovación rechazada: su fecha ya pasó',
      plan({ origin: { kind: 'CONTRACT', currentPeriodEnd: YA, cancelAt: null } }),
      { key: 'generic' },
    ],
    ['Básico con la renovación rechazada', plan({ stripeSubscriptionId: null, basicPlan: { currentPeriodEnd: YA } }), { key: 'generic' }],
    ['pagado, con la fecha ya pasada', plan({ currentPeriodEnd: YA }), { key: 'generic' }],
    ['canceló debiendo', plan({ state: 'past_due', cancelAtPeriodEnd: true }), { key: 'generic' }],
    ['sin dato', undefined, { key: 'generic' }],
  ])('%s', (_n, p, esperado) => expect(suspendedPlanCopy(p, HOY)).toEqual(esperado))

  it('los mismos textos existen en español y en inglés', () => {
    expect(Object.keys(en.suspendedPlan)).toEqual(Object.keys(es.suspendedPlan))
    expect(Object.keys(en.venueSuspended).sort()).toEqual(Object.keys(es.venueSuspended).sort())
  })
})

describe('SuspendedPlanNote', () => {
  it('mientras carga dice lo que siempre es cierto; al llegar, la fecha', async () => {
    m.plan.mockResolvedValue(plan({}))
    pintar()
    expect(screen.getByText(es.suspendedPlan.generic)).toBeInTheDocument()
    expect(await screen.findByText(/pagado hasta el \[2099-01-15T12:00:00.000Z\] y no se renovará/)).toBeInTheDocument()
  })

  it('si el plan no carga, no inventa una fecha', async () => {
    m.plan.mockRejectedValue(new Error('500'))
    pintar()
    await vi.waitFor(() => expect(screen.getByText(es.suspendedPlan.generic)).toHaveAttribute('aria-busy', 'false'))
    expect(screen.getByText(es.suspendedPlan.generic)).toBeInTheDocument()
  })
})
