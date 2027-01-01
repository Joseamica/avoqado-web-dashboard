/**
 * hz:fe08a09c:D5 — el nombre del archivo dice los días que enseña el selector. Antes salía de `toISOString()`: el rango termina a las
 * 3:59:59.999 del día siguiente (corte de las 4:00) y «20 al 26 dic» bajaba como «…2026-12-20-2026-12-27.csv»; y «hoy», después de las
 * 18:00 de México, ya era mañana.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DateTime } from 'luxon'
import { getLast7Days } from '@/utils/datetime'
import { HORA_DE_CORTE, hoyParaArchivo, rangoParaArchivo } from '../diasDeNegocio'

const MX = 'America/Mexico_City'
const reloj = (iso: string, zona = MX) => vi.setSystemTime(DateTime.fromISO(iso, { zone: zona }).toJSDate())

describe('nombre del archivo que baja el panel', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  it.each(['2026-12-26T09:00', '2026-12-26T17:11', '2026-12-26T22:30', '2026-12-27T01:30'])(
    '«Últimos 7 días» a las %s: del 20 al 26',
    hora => {
      reloj(hora)
      expect(rangoParaArchivo(getLast7Days(MX, HORA_DE_CORTE), MX)).toBe('2026-12-20-2026-12-26')
    },
  )

  it('es el día del negocio, también en otra zona', () => {
    reloj('2026-12-26T23:00', 'America/Tijuana')
    expect(rangoParaArchivo(getLast7Days('America/Tijuana', HORA_DE_CORTE), 'America/Tijuana')).toBe('2026-12-20-2026-12-26')
    expect(hoyParaArchivo('America/Tijuana')).toBe('2026-12-26')
    expect(hoyParaArchivo(MX)).toBe('2026-12-27')
  })

  it('«hoy» después de las 18:00 de México sigue siendo hoy', () => {
    reloj('2026-12-26T18:30')
    expect(hoyParaArchivo(MX)).toBe('2026-12-26')
  })

  it('sin zona, o con una mal escrita, usa la de Ciudad de México y no «null»', () => {
    reloj('2026-12-26T18:30')
    expect(hoyParaArchivo(undefined)).toBe('2026-12-26')
    expect(hoyParaArchivo('Mexico/Nada')).toBe('2026-12-26')
    expect(rangoParaArchivo(getLast7Days(MX, HORA_DE_CORTE), 'Mexico/Nada')).toBe('2026-12-20-2026-12-26')
  })

  it('ninguna pantalla arma el nombre de un archivo con la fecha en UTC', () => {
    const src = join(process.cwd(), 'src')
    const malos = (readdirSync(src, { recursive: true }) as string[])
      .filter(f => /\.tsx?$/.test(f) && !f.includes('__tests__'))
      .filter(f => /toISOString\(\)[^\n]*\.(csv|xlsx?|json|pdf)\b/.test(readFileSync(join(src, f), 'utf8')))
    expect(malos).toEqual([])
  })
})
