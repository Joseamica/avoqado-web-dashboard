// Caso 2 de hz:1d10e3f9:D3. El DUEÑO abre un turno y toca «Atrás» antes de que cargue; la CAJERA cierra; el DUEÑO vuelve a
// tocar la fila «Cerrado» → llegaba la respuesta de la PRIMERA petición y el detalle decía «Abierto». Las lecturas no le
// pasaban a axios la señal de cancelación de TanStack: al salir de la pantalla la petición seguía viva y la siguiente
// visita la reutilizaba. Con la señal, salir de la pantalla corta la petición y volver pide una nueva.
import { render } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({ senales: [] as Array<AbortSignal | undefined> }))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'es' } }),
}))
// El SERVIDOR nunca contesta: lo que se mide es qué pasa con la petición al salir de la pantalla.
vi.mock('@/api', () => ({
  default: {
    get: (_url: string, config?: { signal?: AbortSignal }) => {
      m.senales.push(config?.signal)
      return new Promise(() => {})
    },
  },
}))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => false }) }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ checkFeatureAccess: () => false }) }))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'v1', venue: { timezone: 'America/Mexico_City' } }),
}))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: () => {} }) }))
vi.mock('@/context/BreadcrumbContext', () => ({ useBreadcrumb: () => ({ setCustomSegment: () => {}, clearCustomSegment: () => {} }) }))
vi.mock('@/hooks/use-shift-socket-events', () => ({ useShiftSocketEvents: () => {} }))
vi.mock('@/hooks/use-payment-socket-events', () => ({ usePaymentSocketEvents: () => {} }))
vi.mock('@/components/data-table', () => ({ default: () => null }))
vi.mock('@/components/AddToAIButton', () => ({ AddToAIButton: () => null }))
vi.mock('./components/CashDrawerSection', () => ({ CashDrawerSection: () => null }))
vi.mock('./components/CashReconciliationSummary', () => ({ CashReconciliationSummary: () => null }))
vi.mock('./components/CorrectCashCountDialog', () => ({ CorrectCashCountDialog: () => null }))
vi.mock('./components/ShiftCashDrawerCard', () => ({ ShiftCashDrawerCard: () => null }))

import Shifts from './Shifts'
import ShiftId from './ShiftId'

function pintar(ruta: string, patron: string, elemento: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[ruta]}>
        <Routes>
          <Route path={patron} element={elemento} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('«Turnos»: salir de la pantalla corta la lectura en camino', () => {
  it('🔴 detalle del turno: «Atrás» antes de que cargue cancela la petición (la vuelta no reutiliza la respuesta vieja)', () => {
    m.senales = []
    const { unmount } = pintar('/venues/demo/shifts/s1', '/venues/:slug/shifts/:shiftId', <ShiftId />)
    const senal = m.senales[0]
    expect(senal).toBeInstanceOf(AbortSignal)
    expect(senal!.aborted).toBe(false)
    unmount()
    expect(senal!.aborted).toBe(true)
  })

  it('🔴 lista de turnos: salir antes de que cargue cancela la petición', () => {
    m.senales = []
    const { unmount } = pintar('/venues/demo/shifts', '/venues/:slug/shifts', <Shifts />)
    const senal = m.senales[0]
    expect(senal).toBeInstanceOf(AbortSignal)
    unmount()
    expect(senal!.aborted).toBe(true)
  })
})
