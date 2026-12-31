import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { salesSummaryKeys } from '@/services/reports/salesSummary.service'
import { releerVentasYPagos } from './use-socket-events'
import { useSettlementWeek } from './useSettlementWeek'

const red = vi.hoisted(() => ({ getSettlementWeek: vi.fn() }))
vi.mock('@/services/availableBalance.service', () => red)
vi.mock('@/context/SocketContext', () => ({ useSocket: () => ({ socket: null }) }))

const semana = (net: number) => ({
  data: { weekStart: '2026-12-28', weekEnd: '2027-01-03', days: [], weekTotal: { gross: net, commission: 0, net, count: 1 } },
})

let qc: QueryClient
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
const abrir = () => renderHook(() => useSettlementWeek('v1', '2026-12-28'), { wrapper })

beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  red.getSettlementWeek.mockReset()
})

// hz:a84b003c:D1: el dueño devuelve un cobro y regresa a Saldo Disponible; arriba ya venía restado y la semana seguía 5 min con lo de antes.
it('al volver a abrir la pantalla pide la semana otra vez y nunca enseña el número de antes', async () => {
  red.getSettlementWeek.mockResolvedValueOnce(semana(193))
  const primera = abrir()
  await waitFor(() => expect(primera.result.current.data?.weekTotal.net).toBe(193))
  primera.unmount()
  await new Promise(listo => setTimeout(listo, 0))

  red.getSettlementWeek.mockResolvedValueOnce(semana(0))
  const segunda = abrir()
  expect(segunda.result.current.data).toBeUndefined()
  await waitFor(() => expect(segunda.result.current.data?.weekTotal.net).toBe(0))
  expect(red.getSettlementWeek).toHaveBeenCalledTimes(2)
})

it('tras una devolución, el Resumen de ventas guardado queda viejo: se vuelve a pedir al abrirlo', () => {
  const llave = salesSummaryKeys.summary({ venueId: 'v1' } as never)
  qc.setQueryData(llave, {})
  releerVentasYPagos(qc, 'v1')
  expect(qc.getQueryState(llave)?.isInvalidated).toBe(true)
})
