/**
 * hz:117e7d39:D9 — el Inicio y «Gráficas (Home)» comparaban «Hoy» a medias contra «Ayer» completo: a mediodía la flecha decía que
 * habías bajado. Ahora, si el periodo actual va a la mitad, el anterior se pide «hasta la misma hora» (como el Resumen de ventas),
 * con el corte del momento en que se PIDE (no del momento en que se eligió el periodo), y se vuelve a pedir cada 5 minutos.
 *
 * El hook y TanStack son de verdad; sólo se finge el reloj y el servicio que habla con el servidor.
 */
import { focusManager, onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

type Rango = { from: Date; to: Date }
const red = vi.hoisted(() => ({
  pedidas: [] as Array<{ que: string; desde: string; hasta: string }>,
  responder: (_que: string, _desde: string, _hasta: string): unknown => ({}),
}))

vi.mock('@/services/dashboard.progressive.service', () => {
  const pedir = (que: string) => async (r: Rango) => {
    const [desde, hasta] = [r.from.toISOString(), r.to.toISOString()]
    red.pedidas.push({ que, desde, hasta })
    return red.responder(que, desde, hasta)
  }
  return {
    DashboardProgressiveService: class {
      getBasicMetrics = pedir('basico')
      getVentasDelInicio = pedir('ventas')
      getIndicadores = pedir('indicadores')
    },
  }
})
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: { timezone: 'America/Mexico_City' } }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ role: 'OWNER', isLoading: false }) }))
vi.mock('@/hooks/use-socket-events', () => ({ useSocketEvents: () => undefined }))
vi.mock('react-i18next', async original => ({
  ...(await original<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (k: string, o?: { periodo?: string }) => (o?.periodo ? `${o.periodo} + ${k}` : k) }),
}))

import { useDashboardData } from '../useDashboardData'

// Ciudad de México va 6 horas atrás de UTC: las 12:00 del 2-dic son las 18:00Z.
const MEDIODIA = '2026-12-02T18:00:00.000Z'
const HOY = { desde: '2026-12-02T06:00:00.000Z', hasta: '2026-12-03T05:59:59.999Z' }
const AYER = { desde: '2026-12-01T06:00:00.000Z', hasta: '2026-12-02T05:59:59.999Z' }
const ANTIER = { desde: '2026-11-30T06:00:00.000Z', hasta: '2026-12-01T05:59:59.999Z' }
const AYER_A_LAS_12 = '2026-12-01T18:00:00.000Z'
const rango = (r: { desde: string; hasta: string }): Rango => ({ from: new Date(r.desde), to: new Date(r.hasta) })

const tarjetas = {
  payments: [],
  reviews: [],
  paymentMethodsData: [],
  summary: { totalAmount: 100, totalTransactions: 1, totalTips: 0, avgTipPercentage: 0 },
}
const desglose = { ventas: { grossSales: 100, discounts: 0, refunds: 0, netSales: 100 } }
const indicadores = (ordenes: number, reservas: number | null) => ({
  orderStats: { totalOrders: ordenes, avgItemsPerOrder: 1, uniqueCustomers: 1, avgCovers: 1 },
  reservationStats: reservas === null ? null : { total: reservas, noShowRate: 0, cancellationRate: 0 },
})

let client: QueryClient
function montar(
  opciones: Parameters<typeof useDashboardData>[0],
  ahora = MEDIODIA,
  reloj: Parameters<typeof vi.useFakeTimers>[0] = { toFake: ['Date'] },
) {
  vi.useFakeTimers(reloj)
  vi.setSystemTime(new Date(ahora))
  red.pedidas = []
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return renderHook(() => useDashboardData(opciones), {
    wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  })
}
/** El dueño se va de la pestaña y vuelve a esa hora: el reloj del tablero se pone al día. */
const volverALas = (iso: string) => {
  act(() => focusManager.setFocused(false))
  vi.setSystemTime(new Date(iso))
  act(() => focusManager.setFocused(true))
}
/** Hasta dónde se pidió cada vez el periodo que empieza en `desde`. */
const hasta = (que: string, desde: string) => red.pedidas.filter(p => p.que === que && p.desde === desde).map(p => p.hasta)

afterEach(() => {
  cleanup()
  client?.clear()
  vi.useRealTimers()
  focusManager.setFocused(undefined)
  onlineManager.setOnline(true)
})

describe('«Hoy» a la mitad se compara con «Ayer» hasta la misma hora (hz:117e7d39:D9)', () => {
  it('a las 12:00, el Inicio pide las tarjetas y el desglose de ayer sólo hasta las 12:00, y lo dice', async () => {
    red.responder = que => (que === 'ventas' ? desglose : tarjetas)
    const { result } = montar({ conDesglose: true })

    await waitFor(() => expect(result.current.comparacionLista).toBe(true))
    await waitFor(() => expect(hasta('ventas', AYER.desde)).toEqual([AYER_A_LAS_12]))
    expect(hasta('basico', HOY.desde)).toEqual([HOY.hasta])
    expect(hasta('basico', AYER.desde)).toEqual([AYER_A_LAS_12])
    expect(result.current.comparacionHasta?.toISOString()).toBe(AYER_A_LAS_12)
    expect(result.current.comparisonLabel).toBe('comparison.yesterday + comparison.untilSameTime')
  })

  it('«Reintentar» el periodo anterior lo vuelve a leer con el MISMO corte: uno solo para sus tarjetas y su desglose (Codex r1 #7)', async () => {
    red.responder = que => (que === 'ventas' ? desglose : tarjetas)
    const { result } = montar({ conDesglose: true })
    await waitFor(() => expect(hasta('ventas', AYER.desde)).toEqual([AYER_A_LAS_12]))

    vi.setSystemTime(new Date('2026-12-02T18:04:40.000Z'))
    await act(async () => {
      await result.current.compareVentasQuery.refetch()
      await result.current.refetchCompareData()
    })

    expect(hasta('ventas', AYER.desde)).toEqual([AYER_A_LAS_12, AYER_A_LAS_12])
    expect(hasta('basico', AYER.desde)).toEqual([AYER_A_LAS_12, AYER_A_LAS_12])
    expect(result.current.comparacionHasta?.toISOString()).toBe(AYER_A_LAS_12)
  })

  it('un periodo que ya terminó (ayer contra antier) se compara completo y sin nota', async () => {
    red.responder = () => tarjetas
    const { result } = montar({})
    act(() => {
      result.current.setSelectedRange(rango(AYER))
      result.current.setCompareRange(rango(ANTIER))
    })

    await waitFor(() => expect(hasta('basico', ANTIER.desde)).toEqual([ANTIER.hasta]))
    await waitFor(() => expect(result.current.comparacionLista).toBe(true))
    expect(result.current.comparacionHasta).toBeNull()
    expect(result.current.comparisonLabel).toBe('comparison.yesterday')
  })

  it('«Gráficas (Home)»: las órdenes de ayer van hasta las 12:00; las reservas, del día completo (hoy ya trae las de la tarde)', async () => {
    // Ayer: 5 órdenes y 4 reservas hasta las 12:00; 20 órdenes y 10 reservas en todo el día. Hoy: 5 órdenes y 10 reservas.
    red.responder = (que, desde, fin) =>
      que !== 'indicadores'
        ? tarjetas
        : desde === HOY.desde
          ? indicadores(5, 10)
          : fin === AYER_A_LAS_12
            ? indicadores(5, 4)
            : indicadores(20, 10)
    const { result } = montar({ conIndicadores: true })

    await waitFor(() => expect(result.current.fuentes.indicadores.comparacion).toBe('listo'))
    expect(hasta('indicadores', AYER.desde).sort()).toEqual([AYER_A_LAS_12, AYER.hasta])
    expect(result.current.orderStats.totalOrdersChange).toBe(0)
    expect(result.current.reservationStats.totalChange).toBe(0)
  })

  it('sin permiso de Reservaciones no se pide el día completo de ayer', async () => {
    red.responder = que => (que === 'indicadores' ? indicadores(5, null) : tarjetas)
    const { result } = montar({ conIndicadores: true })

    await waitFor(() => expect(result.current.fuentes.indicadores.comparacion).toBe('listo'))
    expect(hasta('indicadores', AYER.desde)).toEqual([AYER_A_LAS_12])
  })

  it('el dueño deja la pestaña abierta toda la mañana: al volver, los dos periodos se piden otra vez, el anterior hasta la hora de ese momento', async () => {
    red.responder = que => (que === 'ventas' ? desglose : tarjetas)
    const { result } = montar({ conDesglose: true })
    await waitFor(() => expect(hasta('ventas', AYER.desde)).toEqual([AYER_A_LAS_12]))

    volverALas('2026-12-02T21:00:00.000Z')

    await waitFor(() => expect(hasta('basico', AYER.desde)).toEqual([AYER_A_LAS_12, '2026-12-01T21:00:00.000Z']))
    await waitFor(() => expect(hasta('ventas', AYER.desde)).toEqual([AYER_A_LAS_12, '2026-12-01T21:00:00.000Z']))
    expect(result.current.comparacionHasta?.toISOString()).toBe('2026-12-01T21:00:00.000Z')
    // Codex r1 #1: «Hoy» también se vuelve a leer; si no, ayer avanzaba tres horas y hoy se quedaba en las 12:00.
    await waitFor(() => expect(hasta('basico', HOY.desde)).toHaveLength(2))
    await waitFor(() => expect(hasta('ventas', HOY.desde)).toHaveLength(2))
  })

  it('🔴 Codex r1 #2: deja «Hoy» abierto y vuelve al día siguiente: el periodo ya terminó, el anterior se lee completo y sin nota', async () => {
    red.responder = () => tarjetas
    const { result } = montar({})
    await waitFor(() => expect(result.current.comparacionHasta?.toISOString()).toBe(AYER_A_LAS_12))

    volverALas('2026-12-03T15:00:00.000Z')

    await waitFor(() => expect(hasta('basico', AYER.desde)).toEqual([AYER_A_LAS_12, AYER.hasta]))
    await waitFor(() => expect(result.current.comparacionHasta).toBeNull())
    expect(result.current.comparisonLabel).toBe('comparison.yesterday')
    // «Hoy», que ya terminó, también tuvo su última lectura.
    await waitFor(() => expect(hasta('basico', HOY.desde)).toHaveLength(2))

    // Ya leído completo, otra ida y vuelta no pide nada.
    volverALas('2026-12-03T15:30:00.000Z')
    await act(async () => {
      await new Promise(r => setTimeout(r, 50))
    })
    expect(red.pedidas).toHaveLength(4)
  })

  it('🔴 Codex r1 #2: el periodo termina con la pestaña a la vista (medianoche): una lectura más, completa, y ya no se repite', async () => {
    red.responder = () => tarjetas
    // 23:58 del 2-dic en Ciudad de México.
    const { result } = montar({}, '2026-12-03T05:58:00.000Z', { shouldAdvanceTime: true })
    await waitFor(() => expect(result.current.comparacionLista).toBe(true))
    expect(hasta('basico', AYER.desde)).toHaveLength(1)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5 * 60_000 + 1_000)
    })
    await waitFor(() => expect(hasta('basico', AYER.desde)[1]).toBe(AYER.hasta))
    await waitFor(() => expect(result.current.comparacionHasta).toBeNull())

    await act(async () => {
      await vi.advanceTimersByTimeAsync(11 * 60_000)
    })
    expect(hasta('basico', AYER.desde)).toHaveLength(2)
  })

  it('🔴 Codex r2 #2: otro periodo actual con el MISMO periodo anterior (29-feb y 28-feb contra «año anterior»): el corte no se hereda', async () => {
    red.responder = () => tarjetas
    const { result } = montar({})
    await waitFor(() => expect(result.current.comparacionHasta?.toISOString()).toBe(AYER_A_LAS_12))

    // El periodo actual pasa a uno que ya terminó; el anterior sigue siendo el mismo día.
    act(() => result.current.setSelectedRange(rango(ANTIER)))

    await waitFor(() => expect(hasta('basico', AYER.desde)).toEqual([AYER_A_LAS_12, AYER.hasta]))
    expect(result.current.comparacionHasta).toBeNull()
  })

  it('🔴 Codex r2 #6 y r3 #3: al volver internet dentro del mismo paso, «Hoy» se relee y el periodo anterior no (su corte no cambió)', async () => {
    red.responder = que => (que === 'ventas' ? desglose : tarjetas)
    const { result } = montar({ conDesglose: true })
    await waitFor(() => expect(hasta('ventas', AYER.desde)).toEqual([AYER_A_LAS_12]))
    await waitFor(() => expect(result.current.comparacionLista).toBe(true))

    vi.setSystemTime(new Date('2026-12-02T18:03:00.000Z'))
    act(() => onlineManager.setOnline(false))
    act(() => onlineManager.setOnline(true))
    await waitFor(() => expect(hasta('basico', HOY.desde)).toHaveLength(2))
    await act(async () => {
      await new Promise(r => setTimeout(r, 50))
    })

    expect(hasta('basico', AYER.desde)).toEqual([AYER_A_LAS_12])
    expect(hasta('ventas', AYER.desde)).toEqual([AYER_A_LAS_12])
  })

  it('🔴 Codex r3 #3: 15 minutos sin internet con la pestaña a la vista: el reloj espera y, al volver, el periodo anterior se pide UNA vez, con el corte de ese momento', async () => {
    red.responder = () => tarjetas
    const { result } = montar({}, MEDIODIA, { shouldAdvanceTime: true })
    await waitFor(() => expect(result.current.comparacionLista).toBe(true))

    act(() => onlineManager.setOnline(false))
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15 * 60_000 + 1_000)
    })
    expect(hasta('basico', AYER.desde)).toEqual([AYER_A_LAS_12])
    // La leyenda sigue diciendo hasta dónde llega lo que está en pantalla.
    expect(result.current.comparacionHasta?.toISOString()).toBe(AYER_A_LAS_12)

    act(() => onlineManager.setOnline(true))
    await waitFor(() => expect(hasta('basico', AYER.desde).length).toBeGreaterThan(1))
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000)
    })
    expect(hasta('basico', AYER.desde)).toHaveLength(2)
    expect(hasta('basico', AYER.desde)[1] >= '2026-12-01T18:15:00.000Z').toBe(true)
  })

  it('🔴 Codex r4: la comparación de un día ya cerrado que había fallado se recupera sola al volver internet (sin tocar «Reintentar»)', async () => {
    let falla = true
    red.responder = (que, desde) => {
      // Un fallo que no se reintenta (`reintentarSalvoSinPermiso`): aquí importa qué pasa cuando ya quedó caída.
      if (que === 'basico' && desde === ANTIER.desde && falla) throw Object.assign(new Error('403'), { response: { status: 403 } })
      return tarjetas
    }
    const { result } = montar({})
    act(() => {
      result.current.setSelectedRange(rango(AYER))
      result.current.setCompareRange(rango(ANTIER))
    })
    await waitFor(() => expect(result.current.comparacionCaida).toBe(true))

    falla = false
    act(() => onlineManager.setOnline(false))
    act(() => onlineManager.setOnline(true))
    await waitFor(() => expect(result.current.comparacionLista).toBe(true))
    expect(hasta('basico', ANTIER.desde)).toEqual([ANTIER.hasta, ANTIER.hasta])
  })

  it('🔴 Codex r3 #1: una lectura de «Hoy» que salió antes de la medianoche y sigue en camino no cuenta como la última: al cerrar el día sale otra', async () => {
    let soltar = (_: unknown) => {}
    let colgada: Promise<unknown> | null = null
    red.responder = () => tarjetas
    // 23:58 del 2-dic en Ciudad de México.
    const { result } = montar({}, '2026-12-03T05:58:00.000Z', { shouldAdvanceTime: true })
    await waitFor(() => expect(result.current.comparacionLista).toBe(true))

    // Un cobro a las 23:58 relee «Hoy», y el servidor tarda en contestar.
    red.responder = (que, desde) =>
      que === 'basico' && desde === HOY.desde && !colgada ? (colgada = new Promise(r => (soltar = r))) : tarjetas
    act(() => void client.refetchQueries({ queryKey: ['basic_metrics'] }))
    await waitFor(() => expect(hasta('basico', HOY.desde)).toHaveLength(2))

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2 * 60_000 + 31_000)
    })
    await waitFor(() => expect(hasta('basico', HOY.desde)).toHaveLength(3))
    soltar(tarjetas)
  })

  it('🔴 Codex r3 #7: con «Rendimiento» fuera de la vista (otra pestaña del Inicio) el reloj no pide nada; al volver se pone al día', async () => {
    red.responder = () => tarjetas
    const opciones = { relojEnPausa: true }
    const { result, rerender } = montar(opciones, MEDIODIA, { shouldAdvanceTime: true })
    await waitFor(() => expect(result.current.comparacionLista).toBe(true))

    await act(async () => {
      await vi.advanceTimersByTimeAsync(11 * 60_000)
    })
    expect(red.pedidas).toHaveLength(2)

    opciones.relojEnPausa = false
    rerender()
    await waitFor(() => expect(hasta('basico', AYER.desde)).toHaveLength(2))
    expect(hasta('basico', AYER.desde)[1] >= '2026-12-01T18:10:00.000Z').toBe(true)
    await waitFor(() => expect(hasta('basico', HOY.desde)).toHaveLength(2))
  })

  it('🔴 Codex r1 #8: las reservas del periodo anterior completo se leen una vez, no en cada corte', async () => {
    red.responder = que => (que === 'indicadores' ? indicadores(5, 10) : tarjetas)
    const { result } = montar({ conIndicadores: true })
    await waitFor(() => expect(result.current.fuentes.indicadores.comparacion).toBe('listo'))

    volverALas('2026-12-02T18:07:00.000Z')
    await waitFor(() => expect(hasta('indicadores', AYER.desde)).toContain('2026-12-01T18:07:00.000Z'))
    await waitFor(() => expect(result.current.fuentes.indicadores.comparacion).toBe('listo'))
    expect(hasta('indicadores', AYER.desde).filter(h => h === AYER.hasta)).toHaveLength(1)
  })

  it('🔴 Codex r1 #6: las tarjetas de reservas no dicen «a la misma hora» (comparan contra el periodo anterior completo)', async () => {
    red.responder = que => (que === 'indicadores' ? indicadores(5, 10) : tarjetas)
    const { result } = montar({ conIndicadores: true })
    await waitFor(() => expect(result.current.comparacionLista).toBe(true))

    expect(result.current.comparisonLabel).toBe('comparison.yesterday + comparison.untilSameTime')
    expect(result.current.etiquetaDeTarjeta.total_reservations).toBe('comparison.yesterday')
    expect(result.current.etiquetaDeTarjeta.no_show_rate).toBe('comparison.yesterday')
    expect(result.current.etiquetaDeTarjeta.cancellation_rate).toBe('comparison.yesterday')
    expect(result.current.etiquetaDeTarjeta.total_sales).toBeUndefined()
  })

  it('ir y volver a la pestaña dentro del mismo paso de 5 minutos no vuelve a pedir nada', async () => {
    red.responder = () => tarjetas
    const { result } = montar({})
    await waitFor(() => expect(result.current.comparacionLista).toBe(true))

    volverALas('2026-12-02T18:02:00.000Z')
    await act(async () => {
      await new Promise(r => setTimeout(r, 50))
    })

    expect(red.pedidas).toHaveLength(2)
  })

  it('🔴 Codex r1 #8: el Inicio cambia de «Hoy» a «Ayer» (el periodo y su comparación, en el mismo paso): no se pide nada de más', async () => {
    red.responder = () => tarjetas
    const { result } = montar({})
    await waitFor(() => expect(result.current.comparacionLista).toBe(true))

    act(() => {
      result.current.setSelectedRange(rango(AYER))
      result.current.setCompareRange(rango(ANTIER))
    })

    await waitFor(() => expect(hasta('basico', ANTIER.desde)).toEqual([ANTIER.hasta]))
    await waitFor(() => expect(result.current.comparacionLista).toBe(true))
    // Ayer: antes como periodo anterior (hasta las 12:00) y ahora como periodo actual (completo). Ni una lectura más.
    expect(hasta('basico', AYER.desde)).toEqual([AYER_A_LAS_12, AYER.hasta])
  })

  it('mientras «Hoy» va a la mitad, los dos periodos se vuelven a pedir solos cada 5 minutos, el anterior con el corte nuevo', async () => {
    red.responder = que => (que === 'ventas' ? desglose : tarjetas)
    const { result } = montar({ conDesglose: true }, MEDIODIA, { shouldAdvanceTime: true })
    await waitFor(() => expect(result.current.comparacionLista).toBe(true))
    await waitFor(() => expect(hasta('ventas', AYER.desde)).toHaveLength(1))
    expect(hasta('basico', AYER.desde)).toHaveLength(1)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5 * 60_000 + 1_000)
    })

    await waitFor(() => expect(hasta('basico', AYER.desde)).toHaveLength(2))
    expect(hasta('basico', AYER.desde)[1] >= '2026-12-01T18:05:00.000Z').toBe(true)
    // Un solo corte: el desglose del periodo anterior se pide hasta la misma hora que sus tarjetas.
    await waitFor(() => expect(hasta('ventas', AYER.desde)).toEqual([AYER_A_LAS_12, hasta('basico', AYER.desde)[1]]))
    // Codex r1 #1: y «Hoy» con él, para que las dos cifras sean del mismo momento.
    await waitFor(() => expect(hasta('basico', HOY.desde)).toHaveLength(2))
    await waitFor(() => expect(hasta('ventas', HOY.desde)).toHaveLength(2))
  })

  it('un periodo que ya terminó no se vuelve a pedir solo', async () => {
    red.responder = () => tarjetas
    const { result } = montar({}, MEDIODIA, { shouldAdvanceTime: true })
    act(() => {
      result.current.setSelectedRange(rango(AYER))
      result.current.setCompareRange(rango(ANTIER))
    })
    await waitFor(() => expect(result.current.comparacionLista).toBe(true))

    await act(async () => {
      await vi.advanceTimersByTimeAsync(11 * 60_000)
    })

    expect(hasta('basico', ANTIER.desde)).toHaveLength(1)
  })
})

describe('«Venta media» divide entre ventas, no entre cobros (hz:57ef22f9:D5)', () => {
  const con = (summary: object) => ({ ...tarjetas, summary: { ...tarjetas.summary, ...summary } })

  it('🔴 una venta de $1,000 en dos cobros dice $1,000 y 2 transacciones; la flecha compara medias por venta', async () => {
    red.responder = (_que, desde) =>
      desde === HOY.desde
        ? con({ totalAmount: 1000, totalTransactions: 2, salesCount: 1 })
        : con({ totalAmount: 800, totalTransactions: 4, salesCount: 1 })
    const { result } = montar({})
    await waitFor(() => expect(result.current.comparacionLista).toBe(true))
    expect(result.current).toMatchObject({ avgTicket: 1000, totalTransactions: 2, avgTicketChangePercentage: 25 })
  })

  it('🔴 con abonos de encargos divide lo vendido, no lo cobrado: los dos periodos', async () => {
    red.responder = (_que, desde) =>
      desde === HOY.desde
        ? con({ totalAmount: 4880, totalTransactions: 2, salesAmount: 580, salesCount: 1 })
        : con({ totalAmount: 900, totalTransactions: 3, salesAmount: 464, salesCount: 1 })
    const { result } = montar({})
    await waitFor(() => expect(result.current.comparacionLista).toBe(true))
    expect(result.current).toMatchObject({ totalAmount: 4880, avgTicket: 580, avgTicketChangePercentage: 25 })
  })

  it('con un SERVIDOR que todavía no cuenta ventas, como antes', async () => {
    red.responder = () => con({ totalAmount: 1000, totalTransactions: 2 })
    const { result } = montar({})
    await waitFor(() => expect(result.current.comparacionLista).toBe(true))
    expect(result.current.avgTicket).toBe(500)
  })
})
