/** hz:eebc2dd4:D1 — la ventana que baja el Excel del contador: qué mes abre, qué dice mientras baja y qué pasa si falla o se cierra. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import es from '@/locales/es/cfdi.json'

const x = es.paraElContador
const t = (key: string, o?: Record<string, unknown>) => {
  const raw =
    key.split('.').reduce<any>((d, k) => d?.[k], es) ??
    (es.paraElContador as any)[`${key.split('.')[1]}_${o?.count === 1 ? 'one' : 'other'}`]
  return typeof raw === 'string' ? raw.replace(/\{\{(\w+)\}\}/g, (_: string, k: string) => String(o?.[k] ?? '')) : key
}
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t, i18n: { language: 'es' } }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/utils/datetime', () => ({ useVenueDateTime: () => ({ venueTimezone: 'America/Mexico_City' }) }))
const m = vi.hoisted(() => ({ traer: vi.fn(), libro: vi.fn(), bajar: vi.fn() }))
vi.mock('@/utils/export', () => ({ triggerDownload: m.bajar }))
vi.mock('../../archivoDelContador', async original => ({
  nombreDelMes: ((await original()) as any).nombreDelMes,
  traerArchivoDelContador: m.traer,
  libroDelContador: m.libro,
}))
import { ArchivoDelContadorDialog } from '../ArchivoDelContadorDialog'

const emisor = { id: 'e1', rfc: 'AAA010101AAA' }
const pintar = (cerrar = vi.fn()) => ({ cerrar, ...render(<ArchivoDelContadorDialog emisor={emisor} onClose={cerrar} />) })
const boton = () => screen.getByRole('button', { name: new RegExp(`${x.descargar}|${x.preparando}`) })
const tocar = async () => {
  await act(async () => {
    fireEvent.click(boton())
  })
}
const enElDia = (iso: string) => vi.setSystemTime(new Date(iso))

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  enElDia('2026-12-31T20:00:00Z')
  Object.values(m).forEach(f => f.mockReset())
  m.libro.mockResolvedValue({ xlsx: { writeBuffer: async () => new ArrayBuffer(1) } })
})
afterEach(() => vi.useRealTimers())

describe('ArchivoDelContadorDialog', () => {
  it('en los últimos días del mes abre en ese mes y avisa que no ha terminado; a principios, en el anterior', () => {
    const { unmount } = pintar()
    expect(screen.getByRole('combobox')).toHaveTextContent('Diciembre 2026')
    expect(screen.getByText(x.mesEnCurso)).toBeInTheDocument()
    unmount()
    enElDia('2027-01-04T20:00:00Z')
    pintar()
    expect(screen.getByRole('combobox')).toHaveTextContent('Diciembre 2026')
    expect(screen.queryByText(x.mesEnCurso)).not.toBeInTheDocument()
  })

  it('baja el mes, dice cuántas quedaron por revisar y un doble toque pide una sola vez', async () => {
    let soltar!: (v: unknown) => void
    m.traer.mockImplementation((_v, _e, _m, { onAvance }) => {
      onAvance(100, 250)
      return new Promise(r => (soltar = r))
    })
    pintar()
    await tocar()
    await tocar()
    expect(boton()).toBeDisabled()
    expect(screen.getByText('100 de 250 ventas')).toBeInTheDocument()
    await act(async () => soltar({ rfc: 'AAA010101AAA', ventas: [{ estado: 'REVISAR' }, { estado: 'FALTA' }] }))
    await vi.waitFor(() => expect(m.bajar).toHaveBeenCalledTimes(1))
    expect(m.traer).toHaveBeenCalledTimes(1)
    expect(m.traer.mock.calls[0].slice(0, 3)).toEqual(['v1', 'e1', '2026-12'])
    expect(m.bajar.mock.calls[0][1]).toBe('Para mi contador 2026-12 AAA010101AAA.xlsx')
    expect(await screen.findByText(/Se descargó el Excel de Diciembre 2026\. 1 venta quedó/)).toBeInTheDocument()
  })

  it('un mes sin ventas no baja un archivo vacío', async () => {
    m.traer.mockResolvedValue({ ventas: [] })
    pintar()
    await tocar()
    expect(await screen.findByText('En Diciembre 2026 no hay ventas cobradas.')).toBeInTheDocument()
    expect(m.bajar).not.toHaveBeenCalled()
  })

  it('un mes sin ventas pero con paquetes cobrados en línea sí baja: ese dinero no se calla', async () => {
    m.traer.mockResolvedValue({ rfc: 'A', ventas: [], porAdelantado: { paquetesCents: 100, depositosCents: 0, otrasMonedas: false } })
    pintar()
    await tocar()
    await vi.waitFor(() => expect(m.bajar).toHaveBeenCalledTimes(1))
  })

  it('si falla lo dice y deja reintentar; un 400 dice su razón', async () => {
    m.traer
      .mockRejectedValueOnce(new Error('red'))
      .mockRejectedValueOnce({ response: { status: 400, data: { error: 'Pídelo a soporte.' } } })
    pintar()
    await tocar()
    expect(await screen.findByRole('alert')).toHaveTextContent(x.error)
    expect(boton()).toBeEnabled()
    await tocar()
    expect(await screen.findByText('Pídelo a soporte.')).toBeInTheDocument()
  })

  it('cerrar la ventana cancela: no baja nada después', async () => {
    let soltar!: (v: unknown) => void
    m.traer.mockImplementation(() => new Promise(r => (soltar = r)))
    const { unmount } = pintar()
    await tocar()
    unmount()
    expect(m.traer.mock.calls[0][3].signal.aborted).toBe(true)
    await act(async () => soltar({ rfc: 'A', ventas: [{ estado: 'FALTA' }] }))
    expect(m.bajar).not.toHaveBeenCalled()
  })
})
