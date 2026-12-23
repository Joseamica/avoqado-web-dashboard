// D1 (28-oct): con la computadora en otra zona que el negocio, el selector pintaba y mandaba días corridos.
// La pantalla le pasa INSTANTES del día del negocio y espera recibir lo mismo; el calendario trabaja con días.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { Settings } from 'luxon'
import { DateRangePicker } from '../date-range-picker'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'es' } }),
}))
vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ activeVenue: { timezone: 'America/Mexico_City' } }),
}))

// Lo que la pantalla tiene guardado: del 1-oct 00:00 al 7-oct 23:59:59.999, hora de México.
const DESDE = new Date('2026-10-01T06:00:00.000Z')
const HASTA = new Date('2026-10-08T05:59:59.999Z')
const zonaOriginal = process.env.TZ

// Un navegador no cambia de zona a media sesión; aquí sí. Luxon guarda sus formateadores de Intl con la zona con que
// nacieron, y sin vaciarlos el mes saldría en la zona de la prueba anterior («1 sep» en Tokio tras Madrid).
const enLaZona = (zona: string | undefined) => {
  if (zona === undefined) delete process.env.TZ
  else process.env.TZ = zona
  Settings.resetCaches()
}

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  enLaZona(zonaOriginal)
})

// Un día del calendario (rejilla 0 = septiembre, 1 = octubre), sin los días de otros meses que también pinta.
const diaDelCalendario = (rejilla: number, n: number) =>
  within(screen.getAllByRole('grid')[rejilla])
    .getAllByRole('gridcell', { name: String(n) })
    .find(b => !b.className.includes('day-outside')) as HTMLElement

describe.each(['Europe/Madrid', 'Asia/Tokyo', 'America/Los_Angeles'])('con la computadora en %s y el negocio en México', zona => {
  it('el botón dice los días del negocio', () => {
    enLaZona(zona)
    render(<DateRangePicker initialDateFrom={DESDE} initialDateTo={HASTA} showCompare={false} />)
    // hz:fefa11b6:D16.16: el año completo, una vez al final («1 oct 26» parecía un día).
    expect(screen.getByRole('button', { name: /^1 oct\.? – 7 oct\.? 2026$/ })).toBeInTheDocument()
  })

  it('escribir otro día final y aplicar manda ese día entero, en la hora del negocio', () => {
    enLaZona(zona)
    const onUpdate = vi.fn()
    render(<DateRangePicker initialDateFrom={DESDE} initialDateTo={HASTA} showCompare={false} onUpdate={onUpdate} />)
    fireEvent.click(screen.getByRole('button', { name: /oct/ }))

    const [, diaFinal] = screen.getAllByPlaceholderText('date.D')
    fireEvent.change(diaFinal, { target: { value: '9' } })
    fireEvent.click(screen.getByRole('button', { name: 'apply' }))

    expect(onUpdate).toHaveBeenCalledTimes(1)
    const { range } = onUpdate.mock.calls[0][0]
    expect(range.from.toISOString()).toBe('2026-10-01T06:00:00.000Z')
    expect(range.to.toISOString()).toBe('2026-10-10T05:59:59.999Z')
  })

  it('elegir un solo día en el calendario y aplicar manda ese día entero (antes «Aplicar» no hacía nada)', () => {
    enLaZona(zona)
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-10-15T18:00:00.000Z')) // el calendario abre en septiembre y octubre
    const onUpdate = vi.fn()
    render(<DateRangePicker initialDateFrom={DESDE} initialDateTo={HASTA} showCompare={false} onUpdate={onUpdate} />)
    fireEvent.click(screen.getByRole('button', { name: /oct/ }))

    // El recorrido que encontró Codex: 30 sep → 1 oct → 1 oct deja elegido sólo el 1 de octubre.
    fireEvent.click(diaDelCalendario(0, 30))
    fireEvent.click(diaDelCalendario(1, 1))
    fireEvent.click(diaDelCalendario(1, 1))
    fireEvent.click(screen.getByRole('button', { name: 'apply' }))

    expect(onUpdate).toHaveBeenCalledTimes(1)
    const { range } = onUpdate.mock.calls[0][0]
    expect(range.from.toISOString()).toBe('2026-10-01T06:00:00.000Z')
    expect(range.to.toISOString()).toBe('2026-10-02T05:59:59.999Z')
  })
})

// hz:117e7d39:D6 — con el día de negocio a las 4:00 (las pantallas de la fase 1 pasan `horaDeCorte`), a la 1:30 del 6 «Hoy» es el 5.
describe.each(['Europe/Madrid', 'America/Mexico_City'])('el día de negocio a las 4:00, con la computadora en %s', zona => {
  const ala130del6 = () => {
    enLaZona(zona)
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-06T07:30:00.000Z')) // 1:30 del 6-dic en México
  }
  // Del 1-dic 04:00 al 4-dic 03:59:59.999, hora de México.
  const DEL_1 = new Date('2026-12-01T10:00:00.000Z')
  const AL_3 = new Date('2026-12-04T09:59:59.999Z')

  it('sin fechas, abre en «Hoy» = el día de negocio 5, y el botón no dice «6 dic»', () => {
    ala130del6()
    render(<DateRangePicker showCompare={false} horaDeCorte={4} />)
    expect(screen.getByRole('button', { name: /^5 dic\.? – 5 dic\.? 2026$/ })).toBeInTheDocument()
  })

  it('el atajo «Hoy» manda el 5 de las 4:00 a las 3:59:59.999 del 6', () => {
    ala130del6()
    const onUpdate = vi.fn()
    render(<DateRangePicker initialDateFrom={DEL_1} initialDateTo={AL_3} showCompare={false} horaDeCorte={4} onUpdate={onUpdate} />)
    fireEvent.click(screen.getByRole('button', { name: /dic/ }))
    fireEvent.click(screen.getAllByRole('button', { name: /today/ })[0])
    const { range } = onUpdate.mock.calls[0][0]
    expect(range.from.toISOString()).toBe('2026-12-05T10:00:00.000Z')
    expect(range.to.toISOString()).toBe('2026-12-06T09:59:59.999Z')
  })

  // T7 Minor 1: «Últimos 14 días» era una ventana móvil (hasta este instante): la primera barra de «Por día» salía partida bajo la
  // leyenda de 4:00 a 4:00. Ahora son 14 días de negocio enteros, hoy incluido, como «Últimos 7» y «Últimos 30».
  it('🔴 «Últimos 14 días» manda 14 días de negocio enteros: del 22-nov 4:00 al 6-dic 3:59:59.999', () => {
    ala130del6()
    const onUpdate = vi.fn()
    render(<DateRangePicker initialDateFrom={DEL_1} initialDateTo={AL_3} showCompare={false} horaDeCorte={4} onUpdate={onUpdate} />)
    fireEvent.click(screen.getByRole('button', { name: /dic/ }))
    fireEvent.click(screen.getAllByRole('button', { name: /last14/ })[0])
    const { range } = onUpdate.mock.calls[0][0]
    expect(range.from.toISOString()).toBe('2026-11-22T10:00:00.000Z')
    expect(range.to.toISOString()).toBe('2026-12-06T09:59:59.999Z')
  })

  it('sin hora de corte, «Últimos 14 días» son 14 días de calendario enteros (del 23-nov 00:00 al 6-dic 23:59:59.999)', () => {
    ala130del6()
    const onUpdate = vi.fn()
    render(<DateRangePicker initialDateFrom={DEL_1} initialDateTo={AL_3} showCompare={false} onUpdate={onUpdate} />)
    fireEvent.click(screen.getByRole('button', { name: /dic/ }))
    fireEvent.click(screen.getAllByRole('button', { name: /last14/ })[0])
    const { range } = onUpdate.mock.calls[0][0]
    expect(range.from.toISOString()).toBe('2026-11-23T06:00:00.000Z')
    expect(range.to.toISOString()).toBe('2026-12-07T05:59:59.999Z')
  })

  it('el botón dice los días de negocio de lo que manda la pantalla (1 al 3), no el 4', () => {
    ala130del6()
    render(<DateRangePicker initialDateFrom={DEL_1} initialDateTo={AL_3} showCompare={false} horaDeCorte={4} />)
    expect(screen.getByRole('button', { name: /^1 dic\.? – 3 dic\.? 2026$/ })).toBeInTheDocument()
  })

  it('elegir sólo el 5 en el calendario y aplicar manda el 5 de negocio, y el botón dice «5 dic», no «5–6 dic»', () => {
    ala130del6()
    const onUpdate = vi.fn()
    const { rerender } = render(
      <DateRangePicker initialDateFrom={DEL_1} initialDateTo={AL_3} showCompare={false} horaDeCorte={4} onUpdate={onUpdate} />,
    )
    fireEvent.click(screen.getByRole('button', { name: /dic/ }))
    // Como en la prueba de arriba: un día antes del inicio, luego el 5 dos veces, deja elegido sólo el 5.
    fireEvent.click(diaDelCalendario(0, 30))
    fireEvent.click(diaDelCalendario(1, 5))
    fireEvent.click(diaDelCalendario(1, 5))
    fireEvent.click(screen.getByRole('button', { name: 'apply' }))

    expect(onUpdate).toHaveBeenCalledTimes(1)
    const { range } = onUpdate.mock.calls[0][0]
    expect(range.from.toISOString()).toBe('2026-12-05T10:00:00.000Z')
    expect(range.to.toISOString()).toBe('2026-12-06T09:59:59.999Z')

    rerender(
      <DateRangePicker initialDateFrom={range.from} initialDateTo={range.to} showCompare={false} horaDeCorte={4} onUpdate={onUpdate} />,
    )
    expect(screen.getByRole('button', { name: /^5 dic\.? – 5 dic\.? 2026$/ })).toBeInTheDocument()
  })
})
