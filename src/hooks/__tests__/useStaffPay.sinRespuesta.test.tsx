// E6a-fix2 D1 y C4 (full-testing E6a): sin respuesta, el ajuste o el cierre pudieron haberse aplicado en el servidor. El periodo
// se vuelve a leer, como en el éxito: la tabla dice cómo quedó. Con un rechazo con desenlace (4xx) nada cambió: no se relee.
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useAddAdjustment, useAdjustClass, useAssignLevel, useClosePeriod, usePublishTable, useSetTips, useStaffPayAccess, useStaffPayLevels, useStaffPayReport, useStaffPayTables } from '../useStaffPay'

const m = vi.hoisted(() => ({ report: vi.fn(), add: vi.fn(), close: vi.fn(), adjustClass: vi.fn(), assign: vi.fn(), publish: vi.fn(), setTips: vi.fn(), access: vi.fn(), levels: vi.fn(), tables: vi.fn() }))
vi.mock('../use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/services/staffPay.service', () => ({
  staffPayService: {
    report: (...a: unknown[]) => m.report(...a),
    access: (...a: unknown[]) => m.access(...a),
    levels: (...a: unknown[]) => m.levels(...a),
    tables: (...a: unknown[]) => m.tables(...a),
    addAdjustment: (...a: unknown[]) => m.add(...a),
    close: (...a: unknown[]) => m.close(...a),
    adjustClass: (...a: unknown[]) => m.adjustClass(...a),
    assign: (...a: unknown[]) => m.assign(...a),
    publish: (...a: unknown[]) => m.publish(...a),
    setTips: (...a: unknown[]) => m.setTips(...a),
  },
}))

function montar<R>(usar: () => R) {
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={cliente}>{children}</QueryClientProvider>
  return renderHook(() => ({ periodo: useStaffPayReport({ offset: 0, limit: 50 }), acceso: useStaffPayAccess(), niveles: useStaffPayLevels(), tablas: useStaffPayTables(), accion: usar() }), { wrapper })
}
const ajuste = { staffId: 's1', sede: 'v1', amount: 25, reason: 'Bono', fecha: '2026-10-08', clientKey: 'clave-0001' }

beforeEach(() => {
  vi.clearAllMocks()
  m.report.mockResolvedValue({ periodo: { estado: 'OPEN' } })
  m.access.mockResolvedValue({ enabled: true })
  m.levels.mockResolvedValue([{ id: 'n1' }])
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

// hz:fefe1a4f:D4 — la ventana espera a que el periodo se vuelva a leer (sin eso se reabre con lo viejo y se pisa lo recién guardado), con tope.
describe('un guardado termina cuando el periodo ya se volvió a leer, o a los 10 s', () => {
  it.each([
    ['un ajuste', () => useAddAdjustment(), ajuste, m.add],
    ['el ajuste de una clase', () => useAdjustClass('c1'), {}, m.adjustClass],
    ['el cierre', () => useClosePeriod(), { fecha: '2026-09-01', huellaEsperada: 'h', confirmarHuerfanas: false }, m.close],
    ['el nivel de una persona', () => useAssignLevel(), { staffId: 's1', payLevelId: 'n1', effectiveFrom: '2026-10-01' }, m.assign],
    ['una tabla publicada', () => usePublishTable(), { tableId: 't1', effectiveFrom: '2026-10-01', maxCount: 1, cells: [] }, m.publish],
  ])('%s', async (que, usar, datos, servicio) => {
    const con = (estado: string) => ({ periodo: { estado } })
    m.report.mockReset().mockResolvedValueOnce(con('OPEN')).mockResolvedValueOnce(con('CLOSED')).mockReturnValue(new Promise(() => undefined))
    const alPrincipio = (f: typeof m.access, x: unknown) => f.mockReset().mockResolvedValueOnce(x).mockResolvedValueOnce(x).mockReturnValue(new Promise(() => undefined))
    alPrincipio(m.access, { enabled: true })
    alPrincipio(m.levels, [{ id: 'n1' }])
    alPrincipio(m.tables, [{ id: 't1' }])
    servicio.mockResolvedValue({ ok: true })
    const { result } = montar(usar as () => { mutateAsync: (d: unknown) => Promise<unknown> })
    await waitFor(() => expect(result.current.periodo.data?.periodo.estado).toBe('OPEN'))
    await act(() => result.current.accion.mutateAsync(datos))
    await waitFor(() => expect(result.current.periodo.data?.periodo.estado).toBe('CLOSED'))
    vi.useFakeTimers()
    try {
      const listo = vi.fn()
      void result.current.accion.mutateAsync(datos).then(listo)
      await act(() => vi.advanceTimersByTimeAsync(9_900))
      expect(listo).not.toHaveBeenCalled()
      await act(() => vi.advanceTimersByTimeAsync(200))
      expect(listo).toHaveBeenCalled()
      // Y lo viejo ya no está a la vista: con él se deshacía lo recién guardado (Codex r7 #1 y #2).
      expect(result.current.periodo.data).toBeUndefined()
      expect(result.current.periodo.isFetching).toBe(true)
      // El acceso no se edita, y sin él la página entera se queda en blanco (visto en el navegador): ése sí se queda.
      expect(result.current.acceso.data).toEqual({ enabled: true })
      // La cuadrícula guarda lo escrito encima de sus niveles y su tabla: quitarlos al asignar un nivel borraba los precios sin publicar.
      expect(result.current.niveles.data).toEqual([{ id: 'n1' }])
      if (que === 'una tabla publicada') expect(result.current.tablas.data).toBeUndefined()
      else expect(result.current.tablas.data).toEqual([{ id: 't1' }])
    } finally {
      vi.useRealTimers()
    }
  })

  it('un ajuste sin respuesta lo dice al momento, sin esperar la relectura', async () => {
    m.report.mockReset().mockResolvedValueOnce({ periodo: { estado: 'OPEN' } }).mockReturnValue(new Promise(() => undefined))
    m.add.mockRejectedValue(new Error('Network Error'))
    const { result } = montar(() => useAddAdjustment())
    await waitFor(() => expect(result.current.periodo.data).toBeDefined())
    await act(() => expect(result.current.accion.mutateAsync(ajuste)).rejects.toThrow('Network Error'))
  })

  // La ventana sigue abierta con lo escrito (o es un interruptor suelto, con otra ventana encima): quitar lo de atrás se lo llevaría.
  it.each([
    ['un ajuste que falló', () => useAddAdjustment(), ajuste, m.add, new Error('Network Error')],
    ['prender las propinas', () => useSetTips(), true, m.setTips, null],
  ])('%s no quita el periodo de la pantalla aunque releer tarde', async (_que, usar, datos, servicio, falla) => {
    m.report.mockReset().mockResolvedValueOnce({ periodo: { estado: 'OPEN' } }).mockReturnValue(new Promise(() => undefined))
    if (falla) servicio.mockRejectedValue(falla)
    else servicio.mockResolvedValue({ ok: true })
    const { result } = montar(usar as () => { mutateAsync: (d: unknown) => Promise<unknown> })
    await waitFor(() => expect(result.current.periodo.data).toBeDefined())
    vi.useFakeTimers()
    try {
      void result.current.accion.mutateAsync(datos).catch(() => undefined)
      await act(() => vi.advanceTimersByTimeAsync(30_000))
      expect(result.current.periodo.data?.periodo.estado).toBe('OPEN')
    } finally {
      vi.useRealTimers()
    }
  })
})
