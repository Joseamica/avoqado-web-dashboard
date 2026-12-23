/** hz:11b514ad:D1: «Ver historial» sólo deja VER. «Reintentar pago» cobra la tarjeta y pide «Gestionar suscripciones», como el SERVIDOR. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { configure, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => {
  const t = (k: string) => k
  return {
    facturas: vi.fn(),
    tokens: vi.fn(),
    i18n: { t, i18n: { language: 'es' } },
    permisos: [] as string[],
    role: 'MANAGER',
    cargando: false,
  }
})
vi.mock('react-i18next', () => ({ useTranslation: () => h.i18n }))
vi.mock('@/api', () => ({ default: { post: vi.fn(), get: vi.fn() } }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', venue: { name: 'Un negocio' } }) }))
vi.mock('@/hooks/use-access', () => ({
  useAccess: () => ({ can: (p: string) => h.permisos.includes(p), role: h.role, isLoading: h.cargando }),
}))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/hooks/use-token-budget', () => ({ formatTokenCount: (n: number) => String(n) }))
vi.mock('@/services/features.service', () => ({ getVenueInvoices: (...a: unknown[]) => h.facturas(...a), downloadInvoice: vi.fn() }))
vi.mock('@/services/chatService', () => ({ getTokenHistory: (...a: unknown[]) => h.tokens(...a) }))
vi.mock('@/utils/datetime', () => ({ useVenueDateTime: () => ({ formatDate: () => 'hoy', formatDateTime: () => 'hoy' }) }))

import History from '../History'

vi.setConfig({ testTimeout: 30_000 })
configure({ asyncUtilTimeout: 10_000 })

const vencida = {
  id: 'i1',
  number: '001',
  description: 'Plan Pro',
  created: 1_790_000_000,
  amount_due: 99900,
  currency: 'mxn',
  status: 'open',
}

let client: QueryClient
function montar() {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
  render(
    <QueryClientProvider client={client}>
      <History />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  h.facturas.mockResolvedValue([vencida])
  h.tokens.mockResolvedValue({ purchases: { records: [] } })
  h.cargando = false
})
afterEach(() => client?.clear())

describe('Historial · gerente con «Ver historial» (hz:11b514ad:D1)', () => {
  it('ve la factura vencida pero no «Reintentar», y no pide los tokens (su SERVIDOR pide el puesto)', async () => {
    h.role = 'MANAGER'
    h.permisos = ['billing:read', 'billing:history:read']
    montar()

    expect(await screen.findByText('Plan Pro')).toBeInTheDocument()
    expect(screen.queryByText('billingHistory.retryButton')).not.toBeInTheDocument()
    expect(h.tokens).not.toHaveBeenCalled()
  })

  it('con «Gestionar suscripciones» sí ve «Reintentar»', async () => {
    h.role = 'MANAGER'
    h.permisos = ['billing:read', 'billing:history:read', 'billing:subscriptions:manage']
    montar()

    expect(await screen.findByText('billingHistory.retryButton')).toBeInTheDocument()
  })

  it('el DUEÑO de fábrica (sin la casilla «Ver Tokens IA») sigue viendo «Reintentar» y sus compras de tokens (Codex código r1 #1)', async () => {
    h.role = 'OWNER'
    h.permisos = ['billing:read', 'billing:history:read', 'billing:subscriptions:manage']
    h.tokens.mockResolvedValue({
      purchases: { records: [{ id: 't1', createdAt: '2026-12-01', amountPaid: '100', tokenAmount: 1000, status: 'COMPLETED' }] },
    })
    montar()

    expect(await screen.findByText('billingHistory.retryButton')).toBeInTheDocument()
    expect(h.tokens).toHaveBeenCalled()
    expect(await screen.findByText('billingHistory.conceptType.tokens')).toBeInTheDocument()
  })
  it('sin facturas dice que no hay, y no enseña compras de tokens que ya estaban guardadas', async () => {
    h.role = 'MANAGER'
    h.permisos = ['billing:read', 'billing:history:read']
    h.facturas.mockResolvedValue([])
    montar()
    client.setQueryData(['tokenHistory', 'v1'], {
      purchases: { records: [{ id: 't1', createdAt: '2026-12-01', amountPaid: '100', tokenAmount: 1000, status: 'COMPLETED' }] },
    })

    expect(await screen.findByText('billingHistory.noInvoices')).toBeInTheDocument()
    expect(screen.queryByText('billingHistory.conceptType.tokens')).not.toBeInTheDocument()
  })

  it('mientras cargan los permisos no dice «Aún no hay facturas» ni pide tokens (Codex código r2 #1)', async () => {
    h.role = undefined as unknown as string
    h.cargando = true
    h.facturas.mockResolvedValue([])
    montar()

    await screen.findAllByText(/./)
    await new Promise(r => setTimeout(r, 50))
    expect(screen.queryByText('billingHistory.noInvoices')).not.toBeInTheDocument()
    expect(h.tokens).not.toHaveBeenCalled()
  })
})
