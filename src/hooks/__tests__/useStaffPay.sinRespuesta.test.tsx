// E6a-fix2 D1 y C4 (full-testing E6a): sin respuesta, el ajuste o el cierre pudieron haberse aplicado en el servidor. El periodo
// se vuelve a leer, como en el éxito: la tabla dice cómo quedó. Con un rechazo con desenlace (4xx) nada cambió: no se relee.
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useAddAdjustment, useAdjustClass, useAssignLevel, useClosePeriod, usePublishTable, useStaffPayReport, useStaffPayTables } from '../useStaffPay'

const m = vi.hoisted(() => ({ report: vi.fn(), add: vi.fn(), close: vi.fn(), adjustClass: vi.fn(), assign: vi.fn(), publish: vi.fn(), tables: vi.fn() }))
vi.mock('../use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/services/staffPay.service', () => ({
  staffPayService: {
    report: (...a: unknown[]) => m.report(...a),
    tables: (...a: unknown[]) => m.tables(...a),
    addAdjustment: (...a: unknown[]) => m.add(...a),
    close: (...a: unknown[]) => m.close(...a),
    adjustClass: (...a: unknown[]) => m.adjustClass(...a),
    assign: (...a: unknown[]) => m.assign(...a),
    publish: (...a: unknown[]) => m.publish(...a),
  },
}))

function montar<R>(usar: () => R) {
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={cliente}>{children}</QueryClientProvider>
  return renderHook(() => ({ periodo: useStaffPayReport({ offset: 0, limit: 50 }), tablas: useStaffPayTables(), accion: usar() }), { wrapper })
}
const ajuste = { staffId: 's1', sede: 'v1', amount: 25, reason: 'Bono', fecha: '2026-10-08', clientKey: 'clave-0001' }

beforeEach(() => {
  vi.clearAllMocks()
  m.report.mockResolvedValue({ periodo: { estado: 'OPEN' } })
  m.tables.mockResolvedValue([{ id: 't1' }])
})

describe('sin respuesta, el periodo se vuelve a leer', () => {
  it('🔴 un ajuste sin respuesta (pudo guardarse) relee el periodo', async () => {
    m.add.mockRejectedValue(new Error('Network Error'))
    const { result } = montar(() => useAddAdjustment())
    await waitFor(() => expect(result.current.periodo.data).toBeDefined())
    await act(() => result.current.accion.mutateAsync(ajuste).catch(() => undefined))
    await waitFor(() => expect(m.report).toHaveBeenCalledTimes(2))
  })

  it('🔴 un ajuste con 502 (un proxy pudo cortar después de guardar) también relee', async () => {
    m.add.mockRejectedValue({ response: { status: 502 } })
    const { result } = montar(() => useAddAdjustment())
    await waitFor(() => expect(result.current.periodo.data).toBeDefined())
    await act(() => result.current.accion.mutateAsync(ajuste).catch(() => undefined))
    await waitFor(() => expect(m.report).toHaveBeenCalledTimes(2))
  })

  it('🔴 un cierre sin respuesta (pudo cerrarse) relee el periodo', async () => {
    m.close.mockRejectedValue(new Error('Network Error'))
    const { result } = montar(() => useClosePeriod())
    await waitFor(() => expect(result.current.periodo.data).toBeDefined())
    await act(() => result.current.accion.mutateAsync({ fecha: '2026-09-01', huellaEsperada: 'h', confirmarHuerfanas: false }).catch(() => undefined))
    await waitFor(() => expect(m.report).toHaveBeenCalledTimes(2))
  })

  // E6a-fix4 C-n2: CLAVE_REUTILIZADA dice que el ajuste de esa clave SÍ se guardó (la respuesta anterior se perdió): se relee para
  // que la tabla lo enseñe y nadie lo capture otra vez como si no existiera.
  it('🔴 un ajuste con 409 CLAVE_REUTILIZADA (el anterior sí se guardó) relee el periodo', async () => {
    m.add.mockRejectedValue({ response: { status: 409, data: { code: 'CLAVE_REUTILIZADA', message: 'Ya se guardó' } } })
    const { result } = montar(() => useAddAdjustment())
    await waitFor(() => expect(result.current.periodo.data).toBeDefined())
    await act(() => result.current.accion.mutateAsync(ajuste).catch(() => undefined))
    await waitFor(() => expect(m.report).toHaveBeenCalledTimes(2))
  })

  it('un rechazo con desenlace (409, nada cambió) no relee', async () => {
    m.add.mockRejectedValue({ response: { status: 409, data: { code: 'PERIODO_CERRADO' } } })
    m.close.mockRejectedValue({ response: { status: 409, data: { code: 'HUELLA_CAMBIO' } } })
    const a = montar(() => useAddAdjustment())
    await waitFor(() => expect(a.result.current.periodo.data).toBeDefined())
    await act(() => a.result.current.accion.mutateAsync(ajuste).catch(() => undefined))
    const c = montar(() => useClosePeriod())
    await waitFor(() => expect(c.result.current.periodo.data).toBeDefined())
    await act(() => c.result.current.accion.mutateAsync({ fecha: '2026-09-01', huellaEsperada: 'h', confirmarHuerfanas: false }).catch(() => undefined))
    await new Promise(r => setTimeout(r, 20))
    expect(m.report).toHaveBeenCalledTimes(2)
  })
})

// hz:fefe1a4f:D4 — la ventana se cierra en cuanto quedó guardado. Lo de atrás se queda a la vista, marcado como viejo hasta que llega lo nuevo.
describe('un guardado termina sin esperar a que el periodo se vuelva a leer', () => {
  it.each([
    ['un ajuste', () => useAddAdjustment(), ajuste, m.add],
    ['el ajuste de una clase', () => useAdjustClass('c1'), {}, m.adjustClass],
    ['el cierre', () => useClosePeriod(), { fecha: '2026-09-01', huellaEsperada: 'h', confirmarHuerfanas: false }, m.close],
    ['el nivel de una persona', () => useAssignLevel(), { staffId: 's1', payLevelId: 'n1', effectiveFrom: '2026-10-01' }, m.assign],
    ['una tabla publicada', () => usePublishTable(), { tableId: 't1', effectiveFrom: '2026-10-01', maxCount: 1, cells: [] }, m.publish],
  ])('🔴 %s', async (que, usar, datos, servicio) => {
    const con = (estado: string) => ({ periodo: { estado } })
    let llega: (v: unknown) => void = () => undefined
    m.report.mockReset().mockResolvedValueOnce(con('OPEN')).mockReturnValueOnce(new Promise(r => (llega = r)))
    m.tables.mockReset().mockResolvedValueOnce([{ id: 't1' }]).mockReturnValue(new Promise(() => undefined))
    servicio.mockResolvedValue({ ok: true })
    const { result } = montar(usar as () => { mutateAsync: (d: unknown) => Promise<unknown> })
    await waitFor(() => expect(result.current.periodo).toMatchObject({ data: con('OPEN'), vieja: false }))
    await waitFor(() => expect(result.current.tablas.data).toBeDefined())
    await act(() => result.current.accion.mutateAsync(datos))
    await waitFor(() => expect(result.current.periodo).toMatchObject({ data: con('OPEN'), vieja: true }))
    // La cuadrícula puede tener precios escritos sin publicar: sólo se apaga cuando lo que cambió es la tabla.
    expect(result.current.tablas.vieja).toBe(que === 'una tabla publicada')
    expect(result.current.tablas.data).toEqual([{ id: 't1' }])
    await act(async () => llega(con('CLOSED')))
    await waitFor(() => expect(result.current.periodo).toMatchObject({ data: con('CLOSED'), vieja: false }))
  })

  it('simular no marca nada: no guardó', async () => {
    m.assign.mockResolvedValue({ clases: 3 })
    const { result } = montar(() => useAssignLevel(true))
    await waitFor(() => expect(result.current.periodo.data).toBeDefined())
    await act(() => result.current.accion.mutateAsync({ staffId: 's1', payLevelId: 'n1', effectiveFrom: '2026-10-01', simular: true }))
    expect(m.report).toHaveBeenCalledTimes(1)
  })

  it('un ajuste sin respuesta lo dice al momento, sin esperar la relectura', async () => {
    m.report.mockReset().mockResolvedValueOnce({ periodo: { estado: 'OPEN' } }).mockReturnValue(new Promise(() => undefined))
    m.add.mockRejectedValue(new Error('Network Error'))
    const { result } = montar(() => useAddAdjustment())
    await waitFor(() => expect(result.current.periodo.data).toBeDefined())
    await act(() => expect(result.current.accion.mutateAsync(ajuste)).rejects.toThrow('Network Error'))
    await waitFor(() => expect(result.current.periodo).toMatchObject({ data: { periodo: { estado: 'OPEN' } }, vieja: true }))
  })
})
