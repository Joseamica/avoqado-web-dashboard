/**
 * Configuración contable enseña TODOS los movimientos que manda el servidor (hz:bbf54bda:D1). Impuestos y Nómina llegaron
 * después que la pantalla y se escondían sin aviso: el dueño no tenía dónde asignar esas cuentas.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { expect, it, vi } from 'vitest'

import api from '@/api'
import AccountMapping from './AccountMapping'

vi.mock('react-i18next', async () => {
  const textos = (await import('@/locales/es/reports.json')).default as Record<string, unknown>
  const t = (llave: string, datos: Record<string, unknown> = {}) => {
    const texto = llave.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], textos)
    return typeof texto === 'string' ? texto.replace(/{{(\w+)}}/g, (_, k) => String(datos[k])) : ((datos.defaultValue as string) ?? llave)
  }
  return { useTranslation: () => ({ t, i18n: { language: 'es' } }) }
})
vi.mock('@/api', () => ({ default: { get: vi.fn() } }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/x' }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/hooks/use-tier-feature-access', () => ({ useTierFeatureAccess: () => ({ hasAccess: true }) }))
vi.mock('@/components/billing/FeatureGate', () => ({ FeatureGate: ({ children }: { children: React.ReactNode }) => <>{children}</> }))

const fila = (group: string, label: string) => ({ movementType: label, label, side: 'DEBIT', group, defaultCode: '216.12', account: null })
// Con al menos una asignada se ve la lista; sin ninguna, la invitación a generarlas.
const CUENTA = { id: 'c1', code: '601.01', name: 'Sueldos', satGroupingCode: '601', isActive: true, isPostable: true }

it('🔴 enseña Impuestos, Nómina y hasta un grupo que esta versión del panel todavía no conoce', async () => {
  const mappings = [fila('NUEVO', 'Movimiento nuevo'), fila('IMPUESTOS', 'IVA retenido'), { ...fila('NOMINA', 'Sueldos y salarios'), account: CUENTA }]
  vi.mocked(api.get).mockImplementation(async (url: string) => ({
    data: /mapping/.test(url)
      ? { needsFiscalSetup: false, catalogSeeded: true, mappings }
      : { needsFiscalSetup: false, accounts: [CUENTA] },
  }))
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <AccountMapping />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  for (const label of mappings.map(m => m.label)) expect(await screen.findByRole('combobox', { name: label })).toBeInTheDocument()
  expect(screen.getAllByRole('heading', { level: 2 }).map(h => h.textContent)).toEqual(['Impuestos', 'Nómina', 'NUEVO'])
})
