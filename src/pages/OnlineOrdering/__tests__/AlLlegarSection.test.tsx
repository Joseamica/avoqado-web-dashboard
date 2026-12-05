import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'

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

  // El panel real lee la tarjeta de la caché (FolioSections → useQuery): la prueba también, para ver lo que pasa al escribirla.
  const key = onlineOrderingKeys.toPay('venue-1')
  const FromCache = () => {
    const { data } = useQuery({ queryKey: key, queryFn: () => getToPay('venue-1'), enabled: false })
    return data ? <AlLlegarSection venueId="venue-1" data={data} canCancel /> : null
  }
  const seeded = (data: ToPayResponse, updatedAt?: number) => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    vi.spyOn(qc, 'refetchQueries').mockResolvedValue()
    qc.setQueryData(key, data, { updatedAt })
    const view = () => (
      <QueryClientProvider client={qc}>
        <FromCache />
      </QueryClientProvider>
    )
    return { qc, view }
  }
  const cancelFirst = async (outcome: string) => {
    cancelarGuardado.mockResolvedValue({ outcome })
    fireEvent.click(screen.getAllByText('alLlegar.cancel')[0])
    await act(async () => void fireEvent.click(await screen.findByText('alLlegar.cancelYes')))
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: `alLlegar.outcome.${outcome}` }))
  }

  it('#4/r2 #3 la cancelación vive en la caché: la tarjeta se queda con su desenlace, también al salir y volver a la Bandeja', async () => {
    const { qc, view } = seeded(
      res({ counts: { toPay: 0, toDeliver: 0, alLlegar: 2 }, alLlegar: [g(), g({ guardadoId: 'g2', folio: 'ZZ999' })] }),
    )
    const first = render(view())
    await cancelFirst('CANCELADO')
    // Sin esperar la relectura: la tarjeta sigue, dice «Cancelado» y ya no ofrece «Cancelar».
    expect(screen.getByTestId('al-llegar-g1')).toHaveTextContent('alLlegar.cancelado')
    expect(screen.getByTestId('al-llegar-g1').querySelector('button')).toBeNull()
    first.unmount()
    render(view())
    expect(screen.getByTestId('al-llegar-g1')).toHaveTextContent('alLlegar.cancelado')
    expect(screen.getByTestId('al-llegar-g1').querySelector('button')).toBeNull()
    expect(screen.getAllByText('alLlegar.cancel')).toHaveLength(1)
    const cached = qc.getQueryData<ToPayResponse>(key)!
    expect(cached.counts.alLlegar).toBe(1)
    expect(cached.alLlegar!.map(x => [x.guardadoId, x.desenlace])).toEqual([
      ['g1', 'CANCELADO'],
      ['g2', null],
    ])
  })

  it('r2 #3 el único guardado cancelado no se lleva la sección', async () => {
    const { view } = seeded(res({ counts: { toPay: 0, toDeliver: 0, alLlegar: 1 }, alLlegar: [g()] }))
    render(view())
    await cancelFirst('CANCELADO')
    expect(screen.getByTestId('al-llegar')).toBeInTheDocument()
    expect(screen.getByText(/alLlegar\.title/)).toHaveTextContent('(0)')
    expect(screen.getByTestId('al-llegar-g1')).toHaveTextContent('alLlegar.cancelado')
  })

  it.each([
    ['CANCELADO_POR_CLIENTA', 'CANCELADO', 'alLlegar.cancelado'],
    ['VENCIDO', 'VENCIDO', 'alLlegar.vencio'],
    ['YA_LLEGO', 'YA_LLEGO', 'alLlegar.outcome.YA_LLEGO'],
  ])('r2 #3 desenlace %s ⇒ %s en la caché, con su texto al volver', async (outcome, desenlace, label) => {
    const { qc, view } = seeded(res({ counts: { toPay: 0, toDeliver: 0, alLlegar: 1 }, alLlegar: [g()] }))
    const first = render(view())
    await cancelFirst(outcome)
    first.unmount()
    render(view())
    expect(screen.getByTestId('al-llegar-g1')).toHaveTextContent(label)
    expect(screen.queryByText('alLlegar.cancel')).toBeNull()
    expect(qc.getQueryData<ToPayResponse>(key)!.alLlegar![0].desenlace).toBe(desenlace)
    expect(qc.getQueryData<ToPayResponse>(key)!.counts.alLlegar).toBe(0)
  })

  it('r2 #3 junto a uno ya cerrado, cancelar el vivo baja el conteo una sola vez y no toca al cerrado', async () => {
    const { qc, view } = seeded(
      res({
        counts: { toPay: 0, toDeliver: 0, alLlegar: 1 },
        alLlegar: [g({ desenlace: 'VENCIDO' }), g({ guardadoId: 'g2', folio: 'ZZ999' })],
      }),
    )
    render(view())
    // g1 ya está cerrado (sin «Cancelar»): el primer «Cancelar» es el de g2.
    await cancelFirst('CANCELADO')
    expect(qc.getQueryData<ToPayResponse>(key)!.counts.alLlegar).toBe(0)
    expect(qc.getQueryData<ToPayResponse>(key)!.alLlegar!.map(x => x.desenlace)).toEqual(['VENCIDO', 'CANCELADO'])
  })

  it('r2 #4 escribir la tarjeta no toca el reloj ni el error de «Por pagar»', async () => {
    const t0 = Date.now() - 5 * 60_000
    const { qc, view } = seeded(res({ counts: { toPay: 0, toDeliver: 0, alLlegar: 1 }, alLlegar: [g()] }), t0)
    // La última lectura falló: el panel sigue con los datos viejos, su hora y su error.
    const boom = new Error('500')
    qc.getQueryCache().find({ queryKey: key })!.setState({ status: 'error', error: boom })
    render(view())
    await cancelFirst('CANCELADO')
    const st = qc.getQueryState<ToPayResponse>(key)!
    expect(st.data!.alLlegar![0].desenlace).toBe('CANCELADO')
    expect(st.dataUpdatedAt).toBe(t0)
    expect(st.status).toBe('error')
    expect(st.error).toBe(boom)
  })

  it('r3 #3 cancelar un vivo de «Cargar más» baja el contador al instante, una sola vez; uno ya cerrado no lo baja', async () => {
    getToPay.mockResolvedValue(
      res({
        alLlegar: [g({ guardadoId: 'g9', folio: 'NEXT1' }), g({ guardadoId: 'g8', folio: 'OLD88', desenlace: 'VENCIDO' })],
        nextCursors: { toPay: null, toDeliver: null, alLlegar: null },
      }),
    )
    const { qc, view } = seeded(
      res({
        counts: { toPay: 0, toDeliver: 0, alLlegar: 2 },
        alLlegar: [g()],
        nextCursors: { toPay: null, toDeliver: null, alLlegar: 'c1' },
      }),
    )
    render(view())
    fireEvent.click(screen.getByText('folio.loadMore'))
    await screen.findByTestId('al-llegar-g9')
    // La tarjeta cerrada de la página 2 no tiene «Cancelar»: los botones son g1 y g9.
    cancelarGuardado.mockResolvedValue({ outcome: 'CANCELADO' })
    fireEvent.click(screen.getAllByText('alLlegar.cancel')[1])
    await act(async () => void fireEvent.click(await screen.findByText('alLlegar.cancelYes')))
    await waitFor(() => expect(cancelarGuardado).toHaveBeenCalledWith('venue-1', 'g9'))
    await waitFor(() => expect(screen.getByTestId('al-llegar-g9')).toHaveTextContent('alLlegar.cancelado'))
    expect(qc.getQueryData<ToPayResponse>(key)!.counts.alLlegar).toBe(1)
    expect(screen.getByText(/alLlegar\.title/)).toHaveTextContent('(1)')
  })

  it('(c2) toPayModeIsLive (sondeo) cuenta guardados y showTile; foliosModeIsLive (pintar) no', () => {
    // r2 #5: un apartado de tarjeta enciende showTile en «Mi equipo»: el sondeo sigue VIVO aunque no se pinten «Por pagar»/«Por entregar».
    expect(toPayModeIsLive(res({ showTile: true, requiresAcceptance: true }))).toBe(true)
    expect(foliosModeIsLive(res({ showTile: true, requiresAcceptance: true }))).toBe(false)
    expect(toPayModeIsLive(res({ showTile: true }), true)).toBe(false)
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
