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
