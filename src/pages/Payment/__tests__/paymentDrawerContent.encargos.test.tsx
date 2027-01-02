// El detalle de un abono lleva a la ficha de su encargo: la devolución se hace allá, no aquí. Textos reales de es/.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import i18next from 'i18next'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import common from '@/locales/es/common.json'
import payment from '@/locales/es/payment.json'

const m = vi.hoisted(() => ({ sin: [] as string[], cobro: {} as object }))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'v1', venue: { name: 'Un negocio' }, fullBasePath: '/venues/demo' }),
}))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: (p: string) => !m.sin.includes(p), isLoading: false }) }))
vi.mock('../IssueRefundSheet', () => ({ IssueRefundSheet: () => null }))
vi.mock('../RefundCreditNotePanel', () => ({ RefundCreditNotePanel: () => null }))
vi.mock('../CustomerSheets', () => ({ AddCustomerSheet: () => null, CustomerFormSheet: () => null }))
vi.mock('@/api', () => ({
  default: {
    get: async (url: string) => {
      if (url.endsWith('/refunds')) return { data: { data: [] } }
      if (url.endsWith('/receipts')) return { data: [] }
      return {
        data: {
          id: 'p1',
          type: 'REGULAR',
          amount: '100.00',
          tipAmount: '0',
          method: 'CASH',
          source: 'POS',
          createdAt: '2027-01-07T18:00:00Z',
          order: { id: 'o1', items: [] },
          ...m.cobro,
        },
      }
    },
  },
}))

import { PaymentDrawerContent } from '../PaymentDrawerContent'

async function abrir() {
  const i18n = i18next.createInstance()
  void i18n.use(initReactI18next).init({
    lng: 'es',
    defaultNS: 'common',
    interpolation: { escapeValue: false },
    resources: { es: { common, payment } },
  })
  const router = createMemoryRouter(
    [
      {
        path: '/venues/demo/payments/p1',
        element: <PaymentDrawerContent paymentId="p1" onClose={() => {}} venueTimezone="America/Mexico_City" />,
      },
      { path: '/venues/demo/work-orders/:id', element: <p>La ficha</p> },
    ],
    { initialEntries: ['/venues/demo/payments/p1'] },
  )
  render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </I18nextProvider>,
  )
  await screen.findAllByText(/\$100\.00/)
  return () => router.state.location.pathname
}
async function opciones() {
  fireEvent.keyDown(document.querySelector('button.h-10.w-10')!, { key: 'Enter' })
  return (await screen.findAllByRole('menuitem')).map(o => o.textContent)
}

beforeEach(() => {
  m.sin = []
  m.cobro = { workOrder: { id: 'e1', folio: 'E-0142' } }
})

describe('Detalle del cobro · de un encargo', () => {
  it('sin nada de encargos (la respuesta de hoy), sus opciones y sus datos son los de siempre', async () => {
    m.cobro = {}
    await abrir()
    expect(document.body).not.toHaveTextContent(/encargo/i)
    expect(await opciones()).toEqual(['Emitir reembolso', 'Añadir cliente', 'Adjuntar un contrato'])
  })

  it('no se reembolsa aquí: en su lugar se abre el encargo', async () => {
    const donde = await abrir()
    expect(await opciones()).toEqual(['Ver encargo', 'Añadir cliente', 'Adjuntar un contrato'])
    fireEvent.click(screen.getByRole('menuitem', { name: 'Ver encargo' }))
    expect(donde()).toBe('/venues/demo/work-orders/e1')
  })

  it('dice de qué encargo es, con su liga', async () => {
    const donde = await abrir()
    fireEvent.click(screen.getByRole('link', { name: 'Encargo E-0142' }))
    expect(donde()).toBe('/venues/demo/work-orders/e1')
  })

  it('un abono de la máquina de efectivo tampoco se reembolsa aquí', async () => {
    m.cobro = { ...m.cobro, cashMachineRef: 'M-1' }
    await abrir()
    expect(await opciones()).not.toContain('Emitir reembolso')
  })

  it('quien no puede ver encargos lee de cuál es, sin liga, y dónde se devuelve', async () => {
    m.sin = ['work-orders:read']
    await abrir()
    expect(screen.getByText('Encargo E-0142')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Encargo E-0142' })).toBeNull()
    expect(await opciones()).toEqual(['Se devuelve en su encargo', 'Añadir cliente', 'Adjuntar un contrato'])
    expect(screen.getByRole('menuitem', { name: 'Se devuelve en su encargo' })).toHaveAttribute('aria-disabled', 'true')
  })
})
