/**
 * hz:e9a77248:A (2-dic-2026): la dirección de Ventas › Pedidos (`?tab=cancelled&from=…&to=…&withVoids=1`) que usa el Resumen
 * de ventas para llevar al dueño a las mismas cuentas que cuenta su renglón. Valores inválidos: se ignoran.
 */
import { describe, expect, it } from 'vitest'

import {
  conAnuladosAlBorrar,
  conAnuladosEnLaConsulta,
  direccionDePedidos,
  parametrosDePedidos,
  pedidosDesdeLaDireccion,
} from '../pedidosDesdeLaDireccion'

const leer = (busqueda: string) => pedidosDesdeLaDireccion(new URLSearchParams(busqueda))
const DESDE = new Date('2026-11-02T06:00:00.000Z')
const HASTA = new Date('2026-12-02T05:59:59.999Z')

describe('pedidosDesdeLaDireccion', () => {
  it('ida y vuelta: conserva pestaña, filtro y fechas al milisegundo', () => {
    const direccion = direccionDePedidos('/venues/x/orders', { tab: 'cancelled', from: DESDE, to: HASTA, withVoids: true })
    const leido = leer(direccion.split('?')[1])
    expect(leido.tab).toBe('cancelled')
    expect(leido.withVoids).toBe(true)
    expect(leido.from?.getTime()).toBe(DESDE.getTime())
    expect(leido.to?.getTime()).toBe(HASTA.getTime())
  })

  it('sin parámetros: nada (Pedidos queda como hoy)', () => {
    expect(leer('')).toEqual({ withVoids: false })
  })

  it('tab: sólo «cancelled» vale; cualquier otro valor, sin pestaña', () => {
    expect(leer('tab=cancelled').tab).toBe('cancelled')
    expect(leer('tab=xyz').tab).toBeUndefined()
    expect(leer('tab=CANCELLED').tab).toBeUndefined()
    expect(leer('tab=').tab).toBeUndefined()
  })

  it('fechas inválidas, al revés o con una sola: sin fechas', () => {
    const ok = { from: DESDE.toISOString(), to: HASTA.toISOString() }
    expect(leer(`from=${ok.from}&to=${ok.to}`).from).toBeDefined()
    for (const q of [
      `from=hola&to=${ok.to}`,
      `from=${ok.from}&to=hola`,
      `from=${ok.to}&to=${ok.from}`, // `to` antes de `from`
      `from=${ok.from}`,
      `to=${ok.to}`,
      'from=2026-12-01&to=2026-12-02', // sin hora ni zona: no es lo que escribe `direccionDePedidos`
      'from=1&to=2',
      'from=&to=',
    ]) {
      const leido = leer(q)
      expect(leido.from, q).toBeUndefined()
      expect(leido.to, q).toBeUndefined()
    }
  })

  it('una fecha imposible (30 de febrero, 24:00) no se convierte en otro día: se ignoran las dos (Codex A r1 #6)', () => {
    for (const malo of ['2026-02-30T06:00:00.000Z', '2026-12-01T24:00:00.000Z', '2026-11-31T06:00:00.000Z']) {
      for (const q of [`from=${malo}&to=${HASTA.toISOString()}`, `from=${DESDE.toISOString()}&to=${malo}`]) {
        expect(leer(q), q).toEqual({ withVoids: false })
      }
    }
  })

  it('el año va de 2000 a 2100: uno fuera (aunque dé la ida y vuelta ISO) descarta las dos fechas (Codex A r2 · R6)', () => {
    for (const malo of ['-010000-01-01T00:00:00.000Z', '+275760-09-13T00:00:00.000Z', '1999-12-31T23:59:59.999Z', '2101-01-01T00:00:00.000Z']) {
      for (const q of [`from=${encodeURIComponent(malo)}&to=${HASTA.toISOString()}`, `from=${DESDE.toISOString()}&to=${encodeURIComponent(malo)}`]) {
        expect(leer(q), q).toEqual({ withVoids: false })
      }
    }
    // Las orillas sí valen.
    const orillas = leer('from=2000-01-01T00:00:00.000Z&to=2100-12-31T23:59:59.999Z')
    expect(orillas.from?.toISOString()).toBe('2000-01-01T00:00:00.000Z')
    expect(orillas.to?.toISOString()).toBe('2100-12-31T23:59:59.999Z')
  })

  it('sólo vale el texto exacto de `toISOString()` (lo que escribe `direccionDePedidos`): otra zona u otros decimales no', () => {
    for (const q of [
      `from=2026-11-02T00:00:00.000-06:00&to=${HASTA.toISOString()}`,
      `from=2026-11-02T06:00:00Z&to=${HASTA.toISOString()}`,
      `from=2026-11-02T06:00:00.0000Z&to=${HASTA.toISOString()}`,
    ]) {
      expect(leer(q).from, q).toBeUndefined()
    }
  })

  it('una sola fecha buena no deja pasar a la otra aunque venga en el mismo vínculo', () => {
    const leido = leer(`tab=cancelled&from=${DESDE.toISOString()}&to=hola&withVoids=1`)
    expect(leido).toEqual({ tab: 'cancelled', withVoids: true })
  })

  it('from y to iguales valen (un solo instante)', () => {
    const leido = leer(`from=${DESDE.toISOString()}&to=${DESDE.toISOString()}`)
    expect(leido.from?.getTime()).toBe(DESDE.getTime())
    expect(leido.to?.getTime()).toBe(DESDE.getTime())
  })

  it('withVoids: sólo «1» es verdadero', () => {
    expect(leer('withVoids=1').withVoids).toBe(true)
    for (const v of ['true', '0', '', 'yes', '2']) expect(leer(`withVoids=${v}`).withVoids, v).toBe(false)
  })
})

describe('direccionDePedidos / parametrosDePedidos', () => {
  it('sólo lleva lo que se pide: sin pestaña ni filtro no salen sus llaves', () => {
    const q = new URLSearchParams(direccionDePedidos('/orders', { from: DESDE, to: HASTA }).split('?')[1])
    expect([...q.keys()]).toEqual(['from', 'to'])
    expect(q.get('from')).toBe('2026-11-02T06:00:00.000Z')
  })

  it('sin nada que llevar, la base sola (sin «?»)', () => {
    expect(parametrosDePedidos({}).toString()).toBe('')
  })

  it('al reescribir conserva lo ajeno y reemplaza lo suyo', () => {
    const base = new URLSearchParams('otro=1&tab=cancelled&from=viejo&to=viejo&withVoids=1')
    const siguiente = parametrosDePedidos({ from: DESDE, to: HASTA }, base)
    expect(siguiente.get('otro')).toBe('1')
    expect(siguiente.has('tab')).toBe(false)
    expect(siguiente.has('withVoids')).toBe(false)
    expect(siguiente.get('from')).toBe(DESDE.toISOString())
    expect(base.get('from')).toBe('viejo') // no toca la original
  })

  it('una fecha sin la otra no se escribe', () => {
    expect(parametrosDePedidos({ from: DESDE }).toString()).toBe('')
  })
})

describe('withVoids en «Cancelados»: como «Estado», manda la pestaña', () => {
  it('se manda en las demás pestañas y no en «Cancelados»', () => {
    expect(conAnuladosEnLaConsulta('all', true)).toBe(true)
    expect(conAnuladosEnLaConsulta('active', true)).toBe(true)
    expect(conAnuladosEnLaConsulta('cancelled', true)).toBe(false)
    expect(conAnuladosEnLaConsulta('all', false)).toBe(false)
  })

  it('«Borrar filtros» lo apaga, salvo en «Cancelados» donde está oculto y no se toca', () => {
    expect(conAnuladosAlBorrar('all', true)).toBe(false)
    expect(conAnuladosAlBorrar('completed', true)).toBe(false)
    expect(conAnuladosAlBorrar('cancelled', true)).toBe(true)
    expect(conAnuladosAlBorrar('cancelled', false)).toBe(false)
  })
})
