/**
 * hz:38821b26:D2 — el dueño deja el Inicio abierto en «Hoy» de un día a otro. Al día siguiente «Hoy» seguía marcado, pero las cifras
 * eran las del día anterior, hasta recargar la página. Ahora, cuando el periodo elegido iba en curso y termina, el Inicio pasa solo
 * al que va en curso, con su comparación «hasta la misma hora».
 *
 * El Inicio, el hook, las fechas y TanStack son de verdad; sólo se fingen el reloj y el servicio que habla con el servidor.
 */
import { focusManager, onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, configure, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

type Rango = { from: Date; to: Date }
const red = vi.hoisted(() => ({ pedidas: [] as Array<{ que: string; desde: string; hasta: string }>, liquidacion: [] as string[] }))

// Ciudad de México va 6 horas atrás de UTC. Las cifras van por día de NEGOCIO (hz:117e7d39:D6): el del 2-dic empieza a las 4:00
// (10:00Z) y acaba a las 3:59:59.999 del 3. «Liquidación de hoy» sigue con el día del banco: el 2-dic de calendario empieza a las 06:00Z.
const DIA_1 = '2026-12-01T10:00:00.000Z'
const DIA_2 = '2026-12-02T10:00:00.000Z'
const DIA_3 = '2026-12-03T10:00:00.000Z'
const DIA_5 = '2026-12-05T10:00:00.000Z'
const FIN = {
  [DIA_1]: '2026-12-02T09:59:59.999Z',
  [DIA_2]: '2026-12-03T09:59:59.999Z',
  [DIA_3]: '2026-12-04T09:59:59.999Z',
  [DIA_5]: '2026-12-06T09:59:59.999Z',
}
const CALENDARIO_2 = '2026-12-02T06:00:00.000Z'
const CALENDARIO_3 = '2026-12-03T06:00:00.000Z'

vi.mock('@/services/dashboard.progressive.service', () => {
  // Cada día vendió distinto, para ver en pantalla de qué día son las cifras.
  const vendido = (r: Rango) => ({ '2026-12-02T10:00:00.000Z': 1200, '2026-12-03T10:00:00.000Z': 300 })[r.from.toISOString()] ?? 50
  const anotar = (que: string, r: Rango) => red.pedidas.push({ que, desde: r.from.toISOString(), hasta: r.to.toISOString() })
  return {
    DashboardProgressiveService: class {
      async getBasicMetrics(r: Rango) {
        anotar('tarjetas', r)
        return { summary: { totalAmount: vendido(r), totalTips: 0, avgTipPercentage: 0, totalTransactions: 3 }, payments: [], reviews: [] }
      }
      async getVentasDelInicio(r: Rango) {
        anotar('ventas', r)
        return { ventas: { grossSales: vendido(r), discounts: 0, refunds: 0, netSales: vendido(r) } }
      }
    },
  }
})
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: { id: 'v1', timezone: 'America/Mexico_City' } }) }))
vi.mock('@/hooks/use-socket-events', () => ({ useSocketEvents: () => undefined }))
vi.mock('@/services/availableBalance.service', () => ({
  // «Liquidación de hoy»: se anota de qué día se pidió.
  getSettlementCalendar: (_venue: string, r: { from: string }) => {
    red.liquidacion.push(r.from)
    return Promise.resolve({ data: [] })
  },
  TransactionCardType: {},
}))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/x', venue: { name: 'Mi negocio' } }),
}))
vi.mock('@/hooks/use-dashboard-sector', () => ({ useDashboardSector: () => ({ category: 'RETAIL' }) }))
vi.mock('@/hooks/use-tier-feature-access', () => ({ useVenueTier: () => ({ hasFeatureAccess: () => true }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ role: 'OWNER', can: () => true }) }))
vi.mock('@/utils/datetime', async importOriginal => ({
  ...(await importOriginal<typeof import('@/utils/datetime')>()),
  useVenueDateTime: () => ({ venueTimezone: 'America/Mexico_City' }),
}))
vi.mock('@/components/KYCStatusBanner', () => ({ KYCStatusBanner: () => null }))
vi.mock('@/components/home/McpAnnouncementBanner', () => ({ McpAnnouncementBanner: () => null }))
vi.mock('@/components/home/McpConnectCard', () => ({ McpConnectCard: () => null }))
vi.mock('@/components/announcements/AnnouncementBanner', () => ({ AnnouncementBanner: () => null }))
vi.mock('@/components/onboarding/HomeSetupChecklist', () => ({ HomeSetupChecklist: () => null }))
vi.mock('@/components/onboarding/PaymentActivationCard', () => ({ PaymentActivationCard: () => null }))
// El selector de fechas, reducido a lo que el dueño hace con él en estas pruebas: elegir un día. El de verdad calcula «Hoy» y
// «Ayer» con la hora del instante en que se tocan; aquí cada botón entrega el día de negocio que el selector entregaría a esa hora.
vi.mock('@/components/home/HomeDatePicker', () => ({
  HomeDatePicker: ({ onChange }: { onChange: (r: Rango) => void }) => {
    const dia = (n: number) => ({ from: new Date(Date.UTC(2026, 11, n, 10)), to: new Date(Date.UTC(2026, 11, n + 1, 10) - 1) })
    return (
      <>
        <button onClick={() => onChange(dia(1))}>elegir ayer</button>
        <button onClick={() => onChange(dia(2))}>elegir el 2 de diciembre</button>
        <button onClick={() => onChange(dia(4))}>elegir el 4 de diciembre</button>
      </>
    )
  },
}))
vi.mock('@/components/home/PerformanceChart', () => ({ PerformanceChart: () => <div data-testid="grafica" /> }))
vi.mock('@/components/ui/tooltip', () => ({
  TooltipProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
  Tooltip: ({ children }: { children: ReactNode }) => <>{children}</>,
  TapTooltip: ({ children }: { children: ReactNode }) => <>{children}</>,
  TooltipTrigger: ({ children }: { children: ReactNode }) => <>{children}</>,
  TooltipContent: () => null,
}))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, o?: Record<string, unknown>) => (o && typeof o === 'object' ? `${k}|${Object.values(o).join('|')}` : k),
    i18n: { language: 'es' },
  }),
  Trans: () => null,
}))

import Home from '../Home'

vi.setConfig({ testTimeout: 30_000 })
configure({ asyncUtilTimeout: 10_000 })

let client: QueryClient
/** El dueño abre el Inicio a esa hora (sólo se finge la fecha: los temporizadores son de verdad). */
function abrirALas(iso: string, pestana = '') {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(iso))
  red.pedidas = []
  red.liquidacion = []
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/home${pestana}`]}>
        <Home />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}
/** Se va de la pestaña y vuelve a esa hora: el reloj del Inicio se pone al día. */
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

describe('Inicio abierto de un día a otro (hz:38821b26:D2)', () => {
  it('«Hoy» del 2-dic, visto otra vez el 3 a las 9:00: enseña lo vendido el 3 y lo compara con el 2 hasta las 9:00', async () => {
    abrirALas('2026-12-02T18:00:00.000Z') // 12:00 del 2-dic
    await screen.findAllByText('$1,200.00')
    expect(hasta('tarjetas', DIA_2)).toEqual([FIN[DIA_2]])

    volverALas('2026-12-03T15:00:00.000Z') // 9:00 del 3-dic

    await screen.findAllByText('$300.00')
    expect(screen.queryByText('$1,200.00')).toBeNull()
    expect(hasta('tarjetas', DIA_3)).toEqual([FIN[DIA_3]])
    expect(hasta('ventas', DIA_3)).toEqual([FIN[DIA_3]])
    // La comparación pasa al 2-dic, «hasta la misma hora» (9:00), en el mismo paso.
    await waitFor(() => expect(hasta('ventas', DIA_2).slice(-1)).toEqual(['2026-12-02T15:00:00.000Z']))
    expect(hasta('tarjetas', DIA_2).slice(-1)).toEqual(['2026-12-02T15:00:00.000Z'])
    // Sin lecturas de más: el día que terminó no se vuelve a pedir completo, ni el 1-dic completo contra el día nuevo.
    expect(hasta('tarjetas', DIA_2).filter(h => h === FIN[DIA_2])).toHaveLength(1)
    expect(hasta('tarjetas', DIA_1)).not.toContain(FIN[DIA_1])
    expect(hasta('ventas', DIA_1)).not.toContain(FIN[DIA_1])
    // «Liquidación de hoy» también pasa al día nuevo (Codex r1 #5: se quedaba con el importe de ayer).
    await waitFor(() => expect(red.liquidacion).toContain(CALENDARIO_3))
  })

  it('«Ayer» elegido a propósito se queda en ese día al cambiar de día', async () => {
    abrirALas('2026-12-02T18:00:00.000Z')
    await screen.findAllByText('$1,200.00')
    fireEvent.click(screen.getByText('elegir ayer'))
    await screen.findAllByText('$50.00')
    expect(screen.getByText('newHome.datePicker.yesterday')).toBeInTheDocument()

    volverALas('2026-12-03T15:00:00.000Z')

    // Da tiempo a que el reloj haga lo suyo: el día nuevo no se pide y las cifras siguen siendo las del 1-dic.
    await new Promise(r => setTimeout(r, 300))
    expect(hasta('tarjetas', DIA_3)).toEqual([])
    expect(screen.getAllByText('$50.00').length).toBeGreaterThan(0)
    // Ya no es «Ayer»: la leyenda dice la fecha.
    expect(screen.queryByText('newHome.datePicker.yesterday')).toBeNull()
  })

  it('«Ayer» elegido en los primeros segundos del día, antes de que el reloj del Inicio dé su paso, se queda en ayer (Codex r1 #2)', async () => {
    abrirALas('2026-12-03T09:55:00.000Z') // 3:55 del 3-dic: el día de negocio que corre todavía es el 2
    await screen.findAllByText('$1,200.00')

    // 4:00:08 del 3-dic. El reloj del Inicio todavía no avanza (va cada 30 s), y el dueño toca «Ayer»: el selector entrega el 2.
    vi.setSystemTime(new Date('2026-12-03T10:00:08.000Z'))
    fireEvent.click(screen.getByText('elegir el 2 de diciembre'))
    expect(await screen.findByText('newHome.datePicker.yesterday')).toBeInTheDocument()

    volverALas('2026-12-03T10:00:30.000Z') // el reloj da su paso

    await new Promise(r => setTimeout(r, 300))
    expect(hasta('tarjetas', DIA_3)).toEqual([])
    expect(screen.getByText('newHome.datePicker.yesterday')).toBeInTheDocument()
  })

  it('sin internet no se mueve; al volver el internet pasa al día en curso, también si «Hoy» se eligió sin internet (Codex r1 #2)', async () => {
    abrirALas('2026-12-02T18:00:00.000Z')
    await screen.findAllByText('$1,200.00')

    act(() => onlineManager.setOnline(false))
    volverALas('2026-12-03T15:00:00.000Z') // 9:00 del 3-dic, sin internet
    await new Promise(r => setTimeout(r, 300))
    expect(hasta('tarjetas', DIA_3)).toEqual([])

    act(() => onlineManager.setOnline(true))
    await screen.findAllByText('$300.00')
    expect(hasta('tarjetas', DIA_3)).toEqual([FIN[DIA_3]])

    // Se va el internet otra vez. El 4 a las 10:00, todavía sin internet, el dueño toca «Hoy» (el selector entrega el 4) y vuelve
    // el internet hasta el 5: el 4 iba en curso cuando lo eligió y ya terminó.
    act(() => onlineManager.setOnline(false))
    vi.setSystemTime(new Date('2026-12-04T16:00:00.000Z'))
    fireEvent.click(screen.getByText('elegir el 4 de diciembre'))
    vi.setSystemTime(new Date('2026-12-05T15:00:00.000Z'))
    act(() => onlineManager.setOnline(true))

    await waitFor(() => expect(hasta('tarjetas', DIA_5)).toEqual([FIN[DIA_5]]))
    expect((await screen.findAllByText('newHome.performance.today')).length).toBeGreaterThan(0)
    // Elegir una fecha sin internet no mueve «Liquidación de hoy»: sigue al reloj del Inicio, que sin internet no avanza. El 4
    // nunca se pide (antes se quedaba esperando y salía de más al volver el internet: Codex r2).
    expect(red.liquidacion).not.toContain('2026-12-04T06:00:00.000Z')
  })

  it('«Liquidación de hoy» pide el día que marca el reloj del Inicio, aunque la pantalla se pinte pasada la medianoche (Codex r2)', async () => {
    abrirALas('2026-12-02T18:00:00.000Z')
    await waitFor(() => expect(red.liquidacion).toEqual([CALENDARIO_2]))

    act(() => focusManager.setFocused(false))
    vi.setSystemTime(new Date('2026-12-04T05:59:59.999Z')) // 23:59:59.999 del 3-dic
    act(() => {
      focusManager.setFocused(true) // el reloj registra el 3…
      vi.setSystemTime(new Date('2026-12-04T06:00:00.010Z')) // …y la pantalla se pinta ya el 4
    })

    // La tarjeta guarda la respuesta como del 3: tiene que haber pedido el 3, no el 4 (con dos relojes pedía el 4 y enseñaba $0.00).
    await waitFor(() => expect(red.liquidacion.length).toBeGreaterThan(1))
    await new Promise(r => setTimeout(r, 100))
    expect(red.liquidacion.slice(-1)).toEqual([CALENDARIO_3])
  })

  it('con «Centro de negocios» a la vista el reloj descansa; al volver a «Resumen» al día siguiente, «Hoy» ya es el día nuevo', async () => {
    abrirALas('2026-12-02T18:00:00.000Z', '#business')
    await waitFor(() => expect(hasta('tarjetas', DIA_2)).toEqual([FIN[DIA_2]]))

    volverALas('2026-12-03T15:00:00.000Z')
    await new Promise(r => setTimeout(r, 300))
    expect(hasta('tarjetas', DIA_3)).toEqual([])

    fireEvent.mouseDown(screen.getAllByRole('tab')[0], { button: 0 })

    await screen.findAllByText('$300.00')
    expect(hasta('tarjetas', DIA_3)).toEqual([FIN[DIA_3]])
  })
})
