// hz:e5b93316:D6 · «Pasar a Gratis y conservar funciones» en la columna Gratis: abre la compra o dice qué hacer antes y hasta cuándo.
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { expect, it, vi } from 'vitest'
import type { PasarAGratisConNombres, PlanState } from '@/services/features.service'
import { TuPlanLibre } from '../TuPlanLibre'

vi.mock('@/hooks/usePlanOffer', async () => {
  const f = await import('@/hooks/__tests__/planOfferFixtures')
  return f.moduloDelHookConOferta(() => f.ofertaActual.valor)
})
vi.mock('react-i18next', async () => {
  const { default: es } = await import('@/locales/es/billing.json')
  const lookup = (key: string) => key.split('.').reduce((node: any, part) => node?.[part], es)
  return {
    useTranslation: () => ({
      i18n: { language: 'es' },
      t: (key: string, { context, ...params }: Record<string, unknown> = {}) =>
        String(lookup(context ? `${key}_${context}` : key) ?? params.defaultValue ?? key).replace(/\{\{(\w+)\}\}/g, (_, name) =>
          String(params[name]),
        ),
    }),
  }
})
vi.mock('@/utils/datetime', () => ({
  useVenueDateTime: () => ({ formatDate: (v: string) => v.slice(0, 10), formatDateTime: (v: string) => v.slice(0, 16) }),
}))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))

const NOMBRE = 'Pasar a Inicial y conservar funciones'
const caso = (over: Partial<PasarAGratisConNombres> = {}): PasarAGratisConNombres => ({
  como: 'CAMBIAR',
  motivo: null,
  planName: 'Pro',
  subscriptionId: 'sub_plan',
  seRenueva: true,
  termina: '2027-01-04T16:34:00.000Z',
  eligeHasta: '2027-01-07T16:34:00.000Z',
  plan: 'Pro',
  gratis: 'Inicial',
  ...over,
})

function pinta(pasarAGratis: PasarAGratisConNombres | null, { puede = true, purchasesEnabled = true } = {}) {
  const onAccion = vi.fn()
  render(
    <MemoryRouter>
      <TuPlanLibre
        plan={{ state: 'active', planTier: 'PRO', planId: 'PRO', planName: 'Pro', modoDelPlan: 'LIBRES' } as unknown as PlanState}
        grid={{ entries: [], planesDeLaOferta: {}, purchasesEnabled } as never}
        escalera={[
          { id: 'FREE', nombre: 'Inicial', rango: 0 },
          { id: 'PRO', nombre: 'Pro', rango: 2 },
        ]}
        planesPublicos={[]}
        pasarAGratis={pasarAGratis}
        can={() => puede}
        onAccion={onAccion}
        canCard
        busy={false}
        onCancel={vi.fn()}
        onReactivate={vi.fn()}
        onUpdatePayment={vi.fn()}
      />
    </MemoryRouter>,
  )
  return onAccion
}

it.each(['CAMBIAR', 'ELEGIR'] as const)('%s: el botón abre la compra', async como => {
  const onAccion = pinta(caso({ como }))
  await userEvent.click(screen.getByRole('button', { name: NOMBRE }))
  expect(onAccion).toHaveBeenCalledWith({ tipo: 'PASAR_A_GRATIS' })
})

it.each([
  ['PAGA_PRIMERO', { eligeHasta: null }, 'Paga primero tu Pro. Al cambiarte se te descuenta lo que no uses.'],
  ['SE_VA_A_COBRAR', { eligeHasta: null }, /se cobra otra vez el 2027-01-04T16:34 y falta menos de un día/],
  ['SE_VA_A_COBRAR', { eligeHasta: null, prueba: true }, /^Tu prueba de Pro termina el 2027-01-04T16:34 y falta menos de un día/],
  ['SE_ESTA_COBRANDO', {}, /Estamos cobrando tu Pro/],
  ['QUITA_TU_TARJETA', {}, /Primero toca «Quitar tarjeta»\. Después tienes hasta el 2027-01-07T16:34/],
  ['CUANDO_TERMINE', {}, /Tienes Pro hasta el 2027-01-04T16:34; cuando termine, tendrás hasta el 2027-01-07T16:34/],
  ['CUANDO_TERMINE', { eligeHasta: null }, /cuando termine, podrás elegir tus funciones en esta página/],
] as const)('ESPERAR · %s: el botón se ve apagado y dice qué hacer', (motivo, over, texto) => {
  pinta(caso({ como: 'ESPERAR', motivo, subscriptionId: null, ...over }))
  expect(screen.getByRole('button', { name: NOMBRE })).toBeDisabled()
  expect(screen.getByText(texto)).toBeInTheDocument()
})

it('sin permiso, apagado y dice a quién pedírselo', () => {
  pinta(caso(), { puede: false })
  expect(screen.getByRole('button', { name: NOMBRE })).toBeDisabled()
  expect(screen.getByText('Pide a tu administrador permiso para gestionar suscripciones.')).toBeInTheDocument()
})

it('si no aplica o las compras están cerradas, no sale', () => {
  pinta(null)
  pinta(caso(), { purchasesEnabled: false })
  expect(screen.queryByRole('button', { name: NOMBRE })).toBeNull()
})
