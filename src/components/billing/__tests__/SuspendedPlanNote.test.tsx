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

const FIN = '2027-01-15T12:00:00.000Z'
const plan = (over: object) =>
  ({ stripeSubscriptionId: 'sub_1', state: 'active', currentPeriodEnd: FIN, trialEndsAt: null, ...over }) as any
const pintar = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SuspendedPlanNote venueId="v1" />
    </QueryClientProvider>,
  )

beforeEach(() => m.plan.mockReset())

describe('qué se le dice al dueño', () => {
  it.each([
    ['pagado', plan({}), { key: 'active', date: FIN }],
    ['en prueba', plan({ state: 'trial', trialEndsAt: FIN }), { key: 'trial', date: FIN }],
    ['ya cancelado', plan({ state: 'canceling' }), { key: 'canceling', date: FIN }],
    ['con un pago pendiente', plan({ state: 'past_due' }), { key: 'pastDue' }],
    ['apagado por deuda', plan({ state: 'suspended' }), { key: 'pastDue' }],
    ['pagado sin fecha', plan({ currentPeriodEnd: null }), { key: 'generic' }],
    ['regalado, sin Stripe', plan({ stripeSubscriptionId: null }), { key: 'generic' }],
    ['sin dato', undefined, { key: 'generic' }],
  ])('%s', (_n, p, esperado) => expect(suspendedPlanCopy(p)).toEqual(esperado))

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
    expect(await screen.findByText(/pagado hasta el \[2027-01-15T12:00:00.000Z\] y no se renovará/)).toBeInTheDocument()
  })

  it('si el plan no carga, no inventa una fecha', async () => {
    m.plan.mockRejectedValue(new Error('500'))
    pintar()
    await vi.waitFor(() => expect(m.plan).toHaveBeenCalled())
    expect(screen.getByText(es.suspendedPlan.generic)).toBeInTheDocument()
  })
})
