// hz:117e7d39:D6 (Codex código r1 #4): el diálogo «Exportar» de Pagos y Pedidos volvía a la medianoche al elegir otra vez la fecha: el
// archivo traía otras filas que la pantalla. Con `horaDeCorte` (Pagos y Pedidos pasan HORA_DE_CORTE) el selector del diálogo corta igual
// que el de la página, y el diálogo dice la leyenda. Sin la prop (Historial de inventario, fase 2), de medianoche a medianoche.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ExportDialog } from '@/components/export-dialog'
import { exportRunsService } from '@/services/exportRuns.service'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string, o?: { defaultValue?: string }) => o?.defaultValue ?? k, i18n: { language: 'es' } }),
}))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: { timezone: 'America/Mexico_City' } }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/components/ui/full-screen-modal', () => ({
  FullScreenModal: ({ actions, children }: any) => (
    <div>
      {actions}
      {children}
    </div>
  ),
}))
vi.mock('@/services/exportRuns.service', () => ({
  exportRunsService: { pedir: vi.fn(), recientes: vi.fn().mockResolvedValue([]), estado: vi.fn() },
  descargarBlob: vi.fn(),
}))

// Lo que la página de Pagos tiene elegido: el viernes 4-dic de negocio (4:00 → 3:59:59.999 del sábado, hora de México).
const VIERNES = { from: new Date('2026-12-04T10:00:00.000Z'), to: new Date('2026-12-05T09:59:59.999Z') }

const diaDelCalendario = (rejilla: number, n: number) =>
  within(screen.getAllByRole('grid')[rejilla])
    .getAllByRole('gridcell', { name: String(n) })
    .find(b => !b.className.includes('day-outside')) as HTMLElement

const cliente = new QueryClient()
const dialogo = (horaDeCorte?: number, fechas = VIERNES, open = true) => (
  <QueryClientProvider client={cliente}>
    <ExportDialog
      open={open}
      onClose={() => {}}
      title="Exportar pagos"
      endpoint="/x"
      baseParams={{}}
      columns={[{ id: 'createdAt', label: 'Fecha', required: true }]}
      initialDateFrom={fechas.from}
      initialDateTo={fechas.to}
      estimatedCount={37}
      filenameStem="payments"
      segundoPlano={{ venueId: 'v1', kind: 'cobros' }}
      horaDeCorte={horaDeCorte}
    />
  </QueryClientProvider>
)
const abrir = (horaDeCorte?: number) => render(dialogo(horaDeCorte))

/** Abre el selector del diálogo y elige sólo ese día de diciembre. */
const elegir = (dia: number) => {
  fireEvent.click(screen.getByRole('button', { name: /dic/ }))
  fireEvent.click(diaDelCalendario(0, 30))
  fireEvent.click(diaDelCalendario(1, dia))
  fireEvent.click(diaDelCalendario(1, dia))
  fireEvent.click(screen.getByRole('button', { name: 'apply' }))
}

/** Vuelve a elegir sólo el viernes 4 y exporta: devuelve las fechas que pidió el archivo. */
async function elegirOtraVezElViernesYExportar() {
  ;(exportRunsService.pedir as any).mockResolvedValue({ kind: 'run', runId: 'crun1' })
  elegir(4)
  fireEvent.click(screen.getByRole('button', { name: 'Exportar' }))
  await waitFor(() => expect(exportRunsService.pedir).toHaveBeenCalled())
  const { filters } = (exportRunsService.pedir as any).mock.calls.at(-1)[2]
  return [filters.startDate, filters.endDate]
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-06T18:00:00.000Z')) // el calendario abre en noviembre y diciembre
  ;(exportRunsService.pedir as any).mockReset()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('ExportDialog · el día de negocio', () => {
  it('🔴 con la hora de corte, elegir otra vez el viernes manda 04:00 → 03:59:59.999 del sábado, y el diálogo dice la leyenda', async () => {
    abrir(4)
    expect(screen.getByText('dateRange.leyendaDelCorte')).toBeTruthy()
    expect(await elegirOtraVezElViernesYExportar()).toEqual(['2026-12-04T10:00:00.000Z', '2026-12-05T09:59:59.999Z'])
  })

  it('regresión: sin la prop (Historial de inventario), el viernes va de medianoche a medianoche y no hay leyenda', async () => {
    abrir()
    expect(screen.queryByText('dateRange.leyendaDelCorte')).toBeNull()
    expect(await elegirOtraVezElViernesYExportar()).toEqual(['2026-12-04T06:00:00.000Z', '2026-12-05T05:59:59.999Z'])
  })

  it('🔴 el «≈ N resultados» es del periodo de la pantalla: con otro elegido adentro no se dice ninguno (hz:15ec4b14:D2, Codex r8 #4)', () => {
    abrir(4)
    const estimado = () => screen.queryByText(/resultados se incluirán/)
    expect(estimado()).toBeTruthy()
    elegir(3)
    expect(estimado()).toBeNull()
    elegir(4)
    expect(estimado()).toBeTruthy()
  })

  // hz:0dc01bdd:D7 (Codex r1 #2): la página lo monta cerrado; exportaba las fechas de cuando se abrió la página, no las de la pantalla.
  it('🔴 al abrirse toma las fechas que tiene la página en ese momento, y conserva lo que se elija adentro', async () => {
    ;(exportRunsService.pedir as any).mockResolvedValue({ kind: 'run', runId: 'crun1' })
    const DOCE_MESES = { from: new Date('2025-12-06T10:00:00.000Z'), to: new Date('2026-12-07T09:59:59.999Z') }
    const { rerender } = render(dialogo(4, DOCE_MESES, false))
    rerender(dialogo(4, VIERNES, false))
    rerender(dialogo(4, VIERNES, true))
    // La página se vuelve a pintar con otro objeto igual: no se pierde lo elegido.
    rerender(dialogo(4, { ...VIERNES }, true))
    fireEvent.click(screen.getByRole('button', { name: 'Exportar' }))
    await waitFor(() => expect(exportRunsService.pedir).toHaveBeenCalled())
    const { filters } = (exportRunsService.pedir as any).mock.calls[0][2]
    expect([filters.startDate, filters.endDate]).toEqual(['2026-12-04T10:00:00.000Z', '2026-12-05T09:59:59.999Z'])
  })
})
