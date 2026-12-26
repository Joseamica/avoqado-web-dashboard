// hz:38821b26:D1: con la computadora adelante de la hora del negocio (Cancún con el negocio en la Ciudad de México),
// tocar un día en el calendario del Inicio mandaba el día anterior. El calendario trabaja con días a la medianoche del
// NAVEGADOR; el Inicio guarda y manda INSTANTES del día del NEGOCIO. Mismo arreglo que el selector de Gráficas (D1, 28-oct).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { Settings } from 'luxon'
import { HomeDatePicker } from '../HomeDatePicker'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'es' } }),
}))

const NEGOCIO = 'America/Mexico_City'
// Lo que el Inicio tiene guardado: del 20-nov 00:00 al 25-nov 23:59:59.999, hora de México.
const DESDE = new Date('2026-11-20T06:00:00.000Z')
const HASTA = new Date('2026-11-26T05:59:59.999Z')
const zonaOriginal = process.env.TZ

// Un navegador no cambia de zona a media sesión; aquí sí. Luxon guarda sus formateadores de Intl con la zona con que
// nacieron: sin vaciarlos, la prueba siguiente heredaría la zona de la anterior.
const enLaZona = (zona: string) => {
  process.env.TZ = zona
  Settings.resetCaches()
}

afterEach(() => {
  cleanup()
  if (zonaOriginal === undefined) delete process.env.TZ
  else process.env.TZ = zonaOriginal
  Settings.resetCaches()
})

const abrir = (onChange = vi.fn()) => {
  render(<HomeDatePicker range={{ from: DESDE, to: HASTA }} venueTimezone={NEGOCIO} locale="es" onChange={onChange} />)
  fireEvent.click(screen.getByRole('button', { name: /nov/ }))
  return onChange
}

// Un día de noviembre en la rejilla, sin los días de otros meses que también pinta.
const diaDeNoviembre = (n: number) =>
  within(screen.getByRole('grid'))
    .getAllByRole('gridcell', { name: String(n) })
    .find(b => !b.className.includes('day-outside')) as HTMLElement

describe.each(['America/Cancun', 'Europe/Madrid', 'Asia/Tokyo', 'America/Tijuana', 'America/Los_Angeles', NEGOCIO])(
  'con la computadora en %s y el negocio en México',
  zona => {
    it('el calendario marca los días del negocio (20 al 25 de noviembre)', () => {
      enLaZona(zona)
      abrir()
      expect(diaDeNoviembre(20)).toHaveAttribute('aria-selected', 'true')
      expect(diaDeNoviembre(25)).toHaveAttribute('aria-selected', 'true')
      expect(diaDeNoviembre(19)).not.toHaveAttribute('aria-selected', 'true')
      expect(diaDeNoviembre(26)).not.toHaveAttribute('aria-selected', 'true')
    })

    it('tocar el 27 manda del 20 al 27 enteros, en la hora del negocio', () => {
      enLaZona(zona)
      const onChange = abrir()
      fireEvent.click(diaDeNoviembre(27))

      expect(onChange).toHaveBeenCalledTimes(1)
      const { from, to } = onChange.mock.calls[0][0]
      expect(from.toISOString()).toBe('2026-11-20T06:00:00.000Z')
      expect(to.toISOString()).toBe('2026-11-28T05:59:59.999Z')
    })

    it('tocar el 18 (antes del inicio) manda del 18 al 25 enteros, en la hora del negocio', () => {
      enLaZona(zona)
      const onChange = abrir()
      fireEvent.click(diaDeNoviembre(18))

      expect(onChange).toHaveBeenCalledTimes(1)
      const { from, to } = onChange.mock.calls[0][0]
      expect(from.toISOString()).toBe('2026-11-18T06:00:00.000Z')
      expect(to.toISOString()).toBe('2026-11-26T05:59:59.999Z')
    })
  },
)

// hz:117e7d39:D6 — el Inicio con el día de negocio a las 4:00 (lo pasa la pantalla con `horaDeCorte`).
describe.each(['Europe/Madrid', NEGOCIO])('el día de negocio a las 4:00, con la computadora en %s', zona => {
  // El día de negocio 5: del 5-dic 04:00 al 6-dic 03:59:59.999, hora de México.
  const EL_5 = { from: new Date('2026-12-05T10:00:00.000Z'), to: new Date('2026-12-06T09:59:59.999Z') }
  const abrirEl5 = (onChange = vi.fn()) => {
    render(<HomeDatePicker range={EL_5} venueTimezone={NEGOCIO} locale="es" onChange={onChange} horaDeCorte={4} />)
    fireEvent.click(screen.getByRole('button', { name: /dic/ }))
    return onChange
  }
  const diaDeDiciembre = (n: number) =>
    within(screen.getByRole('grid'))
      .getAllByRole('gridcell', { name: String(n) })
      .find(b => !b.className.includes('day-outside')) as HTMLElement

  afterEach(() => {
    vi.useRealTimers()
  })

  it('el botón dice «5 dic», no «5 dic – 6 dic», y el calendario marca sólo el 5', () => {
    enLaZona(zona)
    abrirEl5()
    expect(screen.getByRole('button', { name: /5 dic/ })).not.toHaveTextContent(/6 dic/)
    expect(diaDeDiciembre(5)).toHaveAttribute('aria-selected', 'true')
    expect(diaDeDiciembre(6)).not.toHaveAttribute('aria-selected', 'true')
  })

  it('tocar el 7 manda del 5 al 7 de negocio', () => {
    enLaZona(zona)
    const onChange = abrirEl5()
    fireEvent.click(diaDeDiciembre(7))
    const { from, to } = onChange.mock.calls[0][0]
    expect(from.toISOString()).toBe('2026-12-05T10:00:00.000Z')
    expect(to.toISOString()).toBe('2026-12-08T09:59:59.999Z')
  })

  it('a la 1:30 del 6, «Hoy» es el 5 y sale marcado; tocarlo manda el 5 de negocio', () => {
    enLaZona(zona)
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-06T07:30:00.000Z'))
    const onChange = abrirEl5()
    const hoy = screen.getByRole('button', { name: 'newHome.datePicker.today' })
    expect(hoy.className).toContain('bg-muted text-foreground')
    fireEvent.click(hoy)
    const { from, to } = onChange.mock.calls[0][0]
    expect(from.toISOString()).toBe('2026-12-05T10:00:00.000Z')
    expect(to.toISOString()).toBe('2026-12-06T09:59:59.999Z')
  })
})

// El panel de varios negocios necesita saber CUÁL atajo se tocó («Hoy» no se compara como un rango cualquiera).
describe('lo que avisa al elegir', () => {
  it('un atajo manda su nombre', () => {
    const onChange = abrir()
    fireEvent.click(screen.getByRole('button', { name: 'newHome.datePicker.yesterday' }))
    expect(onChange.mock.calls[0][1]).toBe('yesterday')
  })

  it('elegir en el calendario manda «custom»', () => {
    const onChange = abrir()
    fireEvent.click(diaDeNoviembre(27))
    expect(onChange.mock.calls[0][1]).toBe('custom')
  })
})

it('el calendario habla el idioma del panel', () => {
  abrir()
  expect(screen.getByText('noviembre 2026')).toBeInTheDocument()
})
