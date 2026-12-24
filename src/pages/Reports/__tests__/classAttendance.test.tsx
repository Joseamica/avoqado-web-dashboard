// Asistencia a clases (hz:99e19f75:D4): «inscritos» no es «llegaron», filtros, páginas, Excel de todo el periodo, vacíos y fallos.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { AxiosError } from 'axios'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import reports from '@/locales/es/reports.json'
import ClassAttendance from '../ClassAttendance'

const textos = reports.classAttendance
const m = vi.hoisted(() => ({ get: vi.fn(), excel: vi.fn(), toast: vi.fn() }))
vi.mock('@/api', () => ({ default: { get: (...a: unknown[]) => m.get(...a) } }))
vi.mock('@/utils/export', () => ({
  exportToExcel: (...a: unknown[]) => m.excel(...a),
  generateFilename: (...a: string[]) => a.join('-'),
}))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: m.toast }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: { name: 'Estudio', timezone: 'America/Mexico_City' } }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: (p: string) => p === 'reports:read' }) }))
vi.mock('@/hooks/use-tier-feature-access', () => ({ useTierFeatureAccess: () => ({ hasAccess: true }) }))
vi.mock('@/components/billing/FeatureGate', () => ({ FeatureGate: ({ children }: { children: React.ReactNode }) => <>{children}</> }))
vi.mock('@/components/ui/select', () => import('@/test/nativeSelectShim'))
vi.mock('@/utils/datetime', () => ({
  useVenueDateTime: () => ({ formatDateTime: (v: string) => `D ${v.slice(0, 16)}` }),
  getLast7Days: () => ({ from: new Date('2026-12-01T10:00:00Z'), to: new Date('2026-12-08T09:59:59.999Z') }),
}))
vi.mock('@/components/date-range-picker', () => ({
  DateRangePicker: ({ onUpdate }: { onUpdate: (v: unknown) => void }) => {
    const from = new Date('2025-01-01T10:00:00Z')
    const poner = (dias: number) => onUpdate({ range: { from, to: new Date(from.getTime() + dias * 86_400_000 - 1) } })
    return [366, 367].map(d => <button key={d} type="button" onClick={() => poner(d)}>{`${d} días`}</button>)
  },
}))
vi.mock('@/components/LeyendaDelCorte', () => ({ LeyendaDelCorte: () => null }))
vi.mock('@/components/PageTitleWithInfo', () => ({ PageTitleWithInfo: ({ title }: { title: string }) => <h1>{title}</h1> }))
vi.mock('react-i18next', () => {
  const leer = (key: string) => key.split('.').reduce<any>((obj, part) => obj?.[part], reports)
  const t = (key: string, opts?: Record<string, unknown>) => {
    const raw = leer(opts?.count === undefined ? key : `${key}_${opts.count === 1 ? 'one' : 'other'}`)
    return typeof raw === 'string' ? raw.replace(/\{\{(\w+)\}\}/g, (_, p) => String(opts?.[p] ?? '')) : key
  }
  return { useTranslation: () => ({ t, i18n: { language: 'es' } }) }
})

const clase = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  empieza: '2026-12-02T15:00:00.000Z',
  clase: 'Yoga',
  instructor: 'Luz Peña',
  cancelada: false,
  cupo: 10,
  inscritos: 6,
  llegaron: 3,
  noLlegaron: 1,
  noLlegaronPorSistema: 0,
  sinMarcar: 2,
  ...extra,
})
const reporte = (extra: Record<string, unknown> = {}) => ({
  conClases: true,
  clases: [
    { id: 'yin', name: 'Yin' },
    { id: 'yoga', name: 'Yoga' },
  ],
  instructores: [{ id: 'luz', name: 'Luz Peña' }],
  resumen: { clases: 119, canceladas: 1, cupo: 40, inscritos: 20, llegaron: 15, noLlegaron: 3, noLlegaronPorSistema: 0, sinMarcar: 2 },
  rows: [clase('a')],
  pagination: { page: 1, pageSize: 50, total: 120, totalPages: 3 },
  ...extra,
})
const contesta = (r: unknown) => m.get.mockResolvedValue({ data: { success: true, data: r } })
const pedido = () => m.get.mock.lastCall![1].params

function abrir() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ClassAttendance />
    </QueryClientProvider>,
  )
}
const fila = async () => within((await screen.findAllByRole('row'))[1])

beforeEach(() => {
  vi.clearAllMocks()
  contesta(reporte())
})

it('cada clase separa inscritos, llegaron, no se presentaron y sin marcar', async () => {
  abrir()
  const f = await fila()
  expect(f.getAllByRole('cell').map(c => c.textContent)).toEqual(['D 2026-12-02T15:00', 'Yoga', 'Luz Peña', '6 / 10', '3', '1', '2'])
  expect(screen.getByText('50 % del cupo (40)')).toBeInTheDocument()
  expect(screen.getByText('75 % de los inscritos')).toBeInTheDocument()
  expect(screen.getByText('1 cancelada, aparte')).toBeInTheDocument()
})

it('las faltas que puso el sistema se dicen a la vista, en el total, en su clase y en el Excel', async () => {
  const { resumen } = reporte()
  contesta(
    reporte({
      resumen: { ...resumen, noLlegaronPorSistema: 3 },
      rows: [clase('a', { noLlegaron: 2, noLlegaronPorSistema: 1 })],
      pagination: { page: 1, pageSize: 50, total: 1, totalPages: 1 },
    }),
  )
  abrir()
  const f = await fila()
  expect(f.getByText('1 en automático')).toBeInTheDocument()
  expect(screen.getByText('3 en automático')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: textos.export }))
  await waitFor(() => expect(m.excel).toHaveBeenCalledTimes(1))
  expect(m.excel.mock.calls[0][0][0]).toMatchObject({ [textos.columns.noShow]: 2, [textos.columns.noShowAuto]: 1 })
})

it('una clase cancelada y una sin instructor se dicen', async () => {
  contesta(reporte({ rows: [clase('a', { cancelada: true, instructor: null })] }))
  abrir()
  const f = await fila()
  expect(f.getByText(textos.cancelled)).toBeInTheDocument()
  expect(f.getByText(textos.noInstructor)).toBeInTheDocument()
})

it('filtrar por clase regresa a la primera página; con un solo instructor no hay filtro', async () => {
  abrir()
  await fila()
  fireEvent.click(screen.getByRole('button', { name: textos.next }))
  await waitFor(() => expect(pedido().page).toBe(2))
  fireEvent.change(screen.getByRole('combobox', { name: 'class' }), { target: { value: 'yin' } })
  await waitFor(() => expect(pedido()).toMatchObject({ page: 1, productId: 'yin', diaDeNegocio: '1' }))
  expect(screen.queryByRole('combobox', { name: 'instructor' })).toBeNull()
})

describe('Exportar a Excel', () => {
  it('trae todo el periodo, no sólo la página', async () => {
    abrir()
    await fila()
    m.get.mockImplementation(async (_url: string, { params }: { params: { page: number } }) => ({
      data: { data: reporte({ rows: [clase(`p${params.page}`, { inscritos: params.page })], pagination: { totalPages: 3 } }) },
    }))
    fireEvent.click(screen.getByRole('button', { name: textos.export }))
    await waitFor(() => expect(m.excel).toHaveBeenCalledTimes(1))
    const [filas, nombre] = m.excel.mock.calls[0]
    expect(filas.map((f: Record<string, unknown>) => f[textos.columns.enrolled])).toEqual([1, 2, 3])
    expect(filas[0]).toMatchObject({ [textos.columns.capacity]: 10, [textos.columns.arrived]: 3 })
    expect(nombre).toBe('asistencia-a-clases-Estudio')
    expect(pedido().pageSize).toBe(100)
  })

  it('si una clase empieza entre dos páginas y la lista se recorre, ninguna sale dos veces', async () => {
    abrir()
    await fila()
    const paginas = [
      [clase('a'), clase('b')],
      [clase('b'), clase('c')],
    ]
    m.get.mockImplementation(async (_url: string, { params }: { params: { page: number } }) => ({
      data: { data: reporte({ rows: paginas[params.page - 1], pagination: { totalPages: 2 } }) },
    }))
    fireEvent.click(screen.getByRole('button', { name: textos.export }))
    await waitFor(() => expect(m.excel).toHaveBeenCalledTimes(1))
    expect(m.excel.mock.calls[0][0]).toHaveLength(3)
  })

  it('si cambian una clase de hora entre dos páginas y otra se pierde, no baja un archivo incompleto: lo dice', async () => {
    abrir()
    await fila()
    // Había a, b, c, d. Leída la primera página mueven «a» a mañana: «c» sube a la página ya leída.
    const paginas = [[clase('a'), clase('b')], [clase('d')]]
    m.get.mockImplementation(async (_url: string, { params }: { params: { page: number } }) => ({
      data: { data: reporte({ rows: paginas[params.page - 1], pagination: { total: params.page === 1 ? 4 : 3, totalPages: 2 } }) },
    }))
    fireEvent.click(screen.getByRole('button', { name: textos.export }))
    await waitFor(() => expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ title: textos.exportFailed })))
    expect(m.excel).not.toHaveBeenCalled()
  })

  it('si falla a la mitad no baja un archivo incompleto: lo dice', async () => {
    abrir()
    await fila()
    m.get.mockResolvedValueOnce({ data: { data: reporte() } }).mockRejectedValueOnce(new Error('sin red'))
    fireEvent.click(screen.getByRole('button', { name: textos.export }))
    await waitFor(() => expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ title: textos.exportFailed })))
    expect(m.excel).not.toHaveBeenCalled()
  })
})

it('sin clases nunca, sin clases en el periodo y un periodo de más de un año dicen cosas distintas', async () => {
  const vacio = { rows: [], pagination: { page: 1, pageSize: 50, total: 0, totalPages: 1 } }
  contesta(reporte({ ...vacio, conClases: false }))
  const { unmount } = render(
    <QueryClientProvider client={new QueryClient()}>
      <ClassAttendance />
    </QueryClientProvider>,
  )
  expect(await screen.findByText(textos.empty.noClassesTitle)).toBeInTheDocument()
  unmount()

  contesta(reporte(vacio))
  abrir()
  expect(await screen.findByText(textos.empty.period)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: textos.export })).toBeDisabled()

  const antes = m.get.mock.calls.length
  fireEvent.click(screen.getByText('367 días'))
  expect(await screen.findByText(textos.empty.rangeTooLong)).toBeInTheDocument()
  expect(m.get.mock.calls.length).toBe(antes)
  fireEvent.click(screen.getByText('366 días'))
  await waitFor(() => expect(m.get.mock.calls.length).toBe(antes + 1))
})

it('si falla no enseña ceros: avisa', async () => {
  m.get.mockRejectedValue(new AxiosError('timeout', AxiosError.ECONNABORTED))
  abrir()
  expect(await screen.findByRole('alert')).toBeInTheDocument()
  expect(screen.queryByText(textos.cards.classes)).toBeNull()
})
