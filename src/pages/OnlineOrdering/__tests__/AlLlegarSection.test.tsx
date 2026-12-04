import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, o?: Record<string, unknown>) => (o ? `${key}|${Object.values(o).join(',')}` : key) }),
}))
vi.mock('@/utils/datetime', () => ({ useVenueDateTime: () => ({ formatTime: (d: string) => `T(${d})` }) }))
const toast = vi.fn()
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
const cancelarGuardado = vi.fn()
const getToPay = vi.fn()
vi.mock('@/services/onlineOrdering.service', async importOriginal => {
  const actual = await importOriginal<typeof import('@/services/onlineOrdering.service')>()
  return {
    ...actual,
    cancelarGuardado: (...a: unknown[]) => cancelarGuardado(...a),
    getToPay: (...a: unknown[]) => getToPay(...a),
  }
})

import { onlineOrderingKeys } from '@/services/onlineOrdering.service'
import type { GuardadoParaCaja, ToPayResponse } from '@/types/onlineOrdering'
import { foliosModeIsLive, toPayModeIsLive } from '../lib/toPayLive'
import { AlLlegarSection } from '../components/AlLlegarSection'

const g = (over: Partial<GuardadoParaCaja> = {}): GuardadoParaCaja => ({
  guardadoId: 'g1',
  folio: 'AB123',
  customerName: 'Ana',
  total: 84,
  lines: [{ name: 'Taco', quantity: 2, note: 'sin cebolla', modifiers: [{ name: 'Salsa verde', quantity: 2 }] }],
  valeHasta: '2026-12-05T20:00:00.000Z',
  abrimos: null,
  createdAt: '2026-12-05T02:00:00.000Z',
  desenlace: null,
  ...over,
})
const res = (over: Partial<ToPayResponse> = {}): ToPayResponse => ({
  serverTime: '2026-12-05T03:00:00.000Z',
  enabled: true,
  requiresAcceptance: true,
  showTile: false,
  pollSeconds: 30,
  counts: { toPay: 0, toDeliver: 0 },
  toPay: [],
  toDeliver: [],
  nextCursors: { toPay: null, toDeliver: null },
  store: null,
  ...over,
})

const setup = (data: ToPayResponse, canCancel = true) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const refetch = vi.spyOn(qc, 'refetchQueries').mockResolvedValue()
  render(
    <QueryClientProvider client={qc}>
      <AlLlegarSection venueId="venue-1" data={data} canCancel={canCancel} />
    </QueryClientProvider>,
  )
  return { refetch }
}

describe('AlLlegarSection', () => {
  beforeEach(() => {
    for (const f of [cancelarGuardado, getToPay, toast]) f.mockReset()
  })

  it('(a) vivo + vencido: título con conteo de vivos; la vencida en gris, sin botón', () => {
    setup(
      res({
        counts: { toPay: 0, toDeliver: 0, alLlegar: 1 },
        alLlegar: [g(), g({ guardadoId: 'g2', folio: 'ZZ999', desenlace: 'VENCIDO' })],
      }),
    )
    expect(screen.getByText(/alLlegar\.title/)).toHaveTextContent('(1)')
    expect(screen.getByTestId('al-llegar-g2')).toHaveTextContent('alLlegar.vencio')
    expect(screen.getByTestId('al-llegar-g2').querySelector('button')).toBeNull()
    expect(screen.getByTestId('al-llegar-g1')).toHaveTextContent('sin cebolla')
    expect(screen.getByTestId('al-llegar-g1')).toHaveTextContent('2× Salsa verde')
    expect(screen.getByTestId('al-llegar-g1')).toHaveTextContent('alLlegar.valeHasta|T(2026-12-05T20:00:00.000Z)')
  })

  it('(b) sin orders:cancel-unpaid no hay Cancelar', () => {
    setup(res({ counts: { toPay: 0, toDeliver: 0, alLlegar: 1 }, alLlegar: [g()] }), false)
    expect(screen.queryByText('alLlegar.cancel')).toBeNull()
  })

  it('(c) cancelar: una sola vez con doble clic; YA_LLEGO pinta la etiqueta al instante y relee forzado', async () => {
    cancelarGuardado.mockResolvedValue({ outcome: 'YA_LLEGO' })
    const { refetch } = setup(res({ counts: { toPay: 0, toDeliver: 0, alLlegar: 1 }, alLlegar: [g()] }))
    fireEvent.click(screen.getByText('alLlegar.cancel'))
    const yes = await screen.findByText('alLlegar.cancelYes')
    await act(async () => {
      fireEvent.click(yes)
      fireEvent.click(yes)
    })
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: 'alLlegar.outcome.YA_LLEGO' }))
    expect(cancelarGuardado).toHaveBeenCalledTimes(1)
    expect(cancelarGuardado).toHaveBeenCalledWith('venue-1', 'g1')
    expect(screen.getByTestId('al-llegar-g1')).toHaveTextContent('alLlegar.outcome.YA_LLEGO')
    expect(screen.queryByText('alLlegar.cancel')).toBeNull()
    expect(refetch).toHaveBeenCalledWith({ queryKey: onlineOrderingKeys.toPay('venue-1') })
  })

  it('un error del servidor se dice en el diálogo y no cambia la tarjeta', async () => {
    cancelarGuardado.mockRejectedValue({ response: { data: { message: 'No existe' } } })
    setup(res({ counts: { toPay: 0, toDeliver: 0, alLlegar: 1 }, alLlegar: [g()] }))
    fireEvent.click(screen.getByText('alLlegar.cancel'))
    fireEvent.click(await screen.findByText('alLlegar.cancelYes'))
    expect(await screen.findByText('No existe')).toBeInTheDocument()
    expect(toast).not.toHaveBeenCalled()
  })

  it('#4 la cancelación vive en la caché: al volver a la Bandeja el guardado ya no está ni tiene «Cancelar»', async () => {
    cancelarGuardado.mockResolvedValue({ outcome: 'CANCELADO' })
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    vi.spyOn(qc, 'refetchQueries').mockResolvedValue()
    qc.setQueryData(
      onlineOrderingKeys.toPay('venue-1'),
      res({ counts: { toPay: 0, toDeliver: 0, alLlegar: 2 }, alLlegar: [g(), g({ guardadoId: 'g2', folio: 'ZZ999' })] }),
    )
    const view = () => (
      <QueryClientProvider client={qc}>
        <AlLlegarSection venueId="venue-1" data={qc.getQueryData<ToPayResponse>(onlineOrderingKeys.toPay('venue-1'))!} canCancel />
      </QueryClientProvider>
    )
    const first = render(view())
    fireEvent.click(screen.getAllByText('alLlegar.cancel')[0])
    await act(async () => void fireEvent.click(await screen.findByText('alLlegar.cancelYes')))
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: 'alLlegar.outcome.CANCELADO' }))
    first.unmount()
    render(view())
    expect(screen.queryByTestId('al-llegar-g1')).toBeNull()
    expect(screen.getByTestId('al-llegar-g2')).toBeInTheDocument()
    expect(screen.getAllByText('alLlegar.cancel')).toHaveLength(1)
    expect(qc.getQueryData<ToPayResponse>(onlineOrderingKeys.toPay('venue-1'))!.counts.alLlegar).toBe(1)
  })

  it('(c2) toPayModeIsLive cuenta counts.alLlegar', () => {
    // #7: un guardado no vuelve «vivas» las secciones de folios en «Mi equipo»
    expect(foliosModeIsLive(res({ showTile: true, counts: { toPay: 0, toDeliver: 0, alLlegar: 1 } }))).toBe(false)
    expect(foliosModeIsLive(res({ showTile: true, requiresAcceptance: false }))).toBe(true)
    expect(toPayModeIsLive(res({ counts: { toPay: 0, toDeliver: 0, alLlegar: 1 } }))).toBe(true)
    expect(toPayModeIsLive(res())).toBe(false)
    expect(toPayModeIsLive(res({ alLlegar: [], counts: { toPay: 0, toDeliver: 0, alLlegar: 0 } }))).toBe(false)
  })

  it('(d) «Cargar más» pide section alLlegar con su cursor', async () => {
    getToPay.mockResolvedValue(
      res({ alLlegar: [g({ guardadoId: 'g9', folio: 'NEXT1' })], nextCursors: { toPay: null, toDeliver: null, alLlegar: null } }),
    )
    setup(
      res({
        counts: { toPay: 0, toDeliver: 0, alLlegar: 2 },
        alLlegar: [g()],
        nextCursors: { toPay: null, toDeliver: null, alLlegar: 'c1' },
      }),
    )
    fireEvent.click(screen.getByText('folio.loadMore'))
    await waitFor(() => expect(getToPay).toHaveBeenCalledWith('venue-1', { section: 'alLlegar', cursor: 'c1' }))
    expect(await screen.findByTestId('al-llegar-g9')).toBeInTheDocument()
  })

  it('(e) servidor viejo sin alLlegar: nada en pantalla', () => {
    setup(res())
    expect(screen.queryByTestId('al-llegar')).toBeNull()
  })
})
