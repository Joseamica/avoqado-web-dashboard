/**
 * Pestañas y tarjetas de /orders a partir de los grupos del resumen del servidor
 * (2026-09-01). La semántica de las pestañas es la de siempre.
 */
import { describe, expect, it } from 'vitest'

import {
  orderCardsForTab,
  orderRowMatchesTab,
  orderTabCounts,
  estadosQueSeOfrecen,
  filtroDeEstadoAlBorrar,
  numeroDeLaPestana,
  orderTabCountsPorPestana,
  siguientePagina,
  statusesDelListado,
  type OrderSummaryGroup,
} from '../orderSummary'

const groups: OrderSummaryGroup[] = [
  { status: 'COMPLETED', count: 9, total: 798.49, tipAmount: 57.25 },
  { status: 'CONFIRMED', count: 2, total: 50, tipAmount: 0 },
  { status: 'READY', count: 1, total: 80, tipAmount: 8 },
  { status: 'PREPARING', count: 1, total: 10, tipAmount: 0 },
  { status: 'CANCELLED', count: 3, total: 33, tipAmount: 0 },
]

describe('orderRowMatchesTab', () => {
  it('activo = PENDING/CONFIRMED/PREPARING/READY; completado; cancelado; "all" acepta todo', () => {
    expect(orderRowMatchesTab({ status: 'READY' }, 'active')).toBe(true)
    expect(orderRowMatchesTab({ status: 'COMPLETED' }, 'active')).toBe(false)
    expect(orderRowMatchesTab({ status: 'COMPLETED' }, 'completed')).toBe(true)
    expect(orderRowMatchesTab({ status: 'CANCELLED' }, 'cancelled')).toBe(true)
    expect(orderRowMatchesTab({ status: 'DELETED' }, 'all')).toBe(true)
    expect(orderRowMatchesTab({ status: 'COMPLETED' }, 'inexistente')).toBe(false)
  })
})

describe('orderTabCounts', () => {
  it('suma los grupos por pestaña', () => {
    expect(orderTabCounts(groups)).toEqual({ all: 16, active: 4, completed: 9, cancelled: 3 })
  })
  it('sin datos: ceros', () => {
    expect(orderTabCounts(undefined)).toEqual({ all: 0, active: 0, completed: 0, cancelled: 0 })
  })
})

describe('orderCardsForTab', () => {
  it('"todos": conteo, total y ticket promedio', () => {
    const c = orderCardsForTab(groups, 'all')
    expect(c.count).toBe(16)
    expect(c.total).toBeCloseTo(971.49, 2)
    expect(c.avgTicket).toBeCloseTo(971.49 / 16, 6)
  })
  it('"activos" y "completados"', () => {
    expect(orderCardsForTab(groups, 'active')).toEqual({ count: 4, total: 140, avgTicket: 35 })
    const c = orderCardsForTab(groups, 'completed')
    expect(c.count).toBe(9)
    expect(c.avgTicket).toBeCloseTo(798.49 / 9, 6)
  })
  it('sin datos: el promedio es 0, no NaN', () => {
    expect(orderCardsForTab([], 'all')).toEqual({ count: 0, total: 0, avgTicket: 0 })
  })
})

// hz:e9a77248:D4 (2-dic): el SERVIDOR deja fuera CANCELLED si no se le piden estados (buildOrdersWhereClause, 4-feb), y la
// pestaña «Cancelados» (17-mar) filtraba en el navegador lo que ya llegó: siempre 0 y vacía. Ahora la pestaña las pide.
describe('pestaña «Cancelados»', () => {
  it('el listado pide CANCELLED al servidor en la pestaña «Cancelados»; en «Todos», nada (manda la regla del servidor)', () => {
    expect(statusesDelListado('cancelled', [])).toEqual(['CANCELLED'])
    expect(statusesDelListado('all', [])).toBeUndefined()
  })

  // hz:0dc01bdd:D7: la pestaña sólo filtraba en el navegador; el archivo de «Activos» traía también las completadas.
  it('«Activos» y «Completados» piden sus estados, cruzados con el filtro «Estado»', () => {
    expect(statusesDelListado('active', [])).toEqual(['PENDING', 'CONFIRMED', 'PREPARING', 'READY'])
    expect(statusesDelListado('active', ['PENDING'])).toEqual(['PENDING'])
    expect(statusesDelListado('completed', [])).toEqual(['COMPLETED'])
    expect(statusesDelListado('active', ['READY', 'COMPLETED'])).toEqual(['READY'])
    expect(statusesDelListado('active', ['COMPLETED'])).toEqual([]) // ninguna venta, no «todas»
  })

  it('con un filtro de estado elegido manda el filtro, salvo en «Cancelados», donde manda la pestaña (Codex D4 r1 #1)', () => {
    expect(statusesDelListado('all', ['READY', 'CONFIRMED'])).toEqual(['READY', 'CONFIRMED'])
    expect(statusesDelListado('completed', ['COMPLETED'])).toEqual(['COMPLETED'])
    expect(statusesDelListado('cancelled', ['COMPLETED'])).toEqual(['CANCELLED'])
  })

  it('el número de «Cancelados» sale del resumen aparte; «Todos» no cambia', () => {
    const sinCanceladas = groups.filter(g => g.status !== 'CANCELLED') // lo que manda el SERVIDOR sin estados
    const canceladas: OrderSummaryGroup[] = [{ status: 'CANCELLED', count: 35, total: 4200, tipAmount: 0 }]
    expect(orderTabCountsPorPestana(sinCanceladas, { cancelled: canceladas })).toEqual({ all: 13, active: 0, completed: 9, cancelled: 35 })
  })

  it('sin el resumen aparte todavía: 0, no se inventa', () => {
    expect(orderTabCountsPorPestana(groups.slice(0, 1), {}).cancelled).toBe(0)
  })

  it('la pestaña sólo enseña su número con el resumen leído y al día (Codex D4 r3 #4)', () => {
    expect(numeroDeLaPestana(2, true, false)).toBe(2)
    expect(numeroDeLaPestana(0, true, false)).toBe(0)
    expect(numeroDeLaPestana(0, false, false)).toBeUndefined() // todavía cargando: un «0» mentiría
    expect(numeroDeLaPestana(2, true, true)).toBeUndefined() // falló la actualización: el «2» viejo mentiría
  })

  it('«Borrar filtros» en «Cancelados» no toca el filtro de estado que ahí está oculto (Codex D4 r3 #1)', () => {
    expect(filtroDeEstadoAlBorrar('cancelled', ['COMPLETED'])).toEqual(['COMPLETED'])
    expect(filtroDeEstadoAlBorrar('all', ['COMPLETED'])).toEqual([])
    expect(filtroDeEstadoAlBorrar('completed', ['COMPLETED'])).toEqual([])
  })
})

// hz:e9a77248:A (2-dic): con «Con productos anulados» el SERVIDOR trae también las cuentas ABIERTAS (PENDING), donde ocurren la
// mayoría de las anulaciones. Su grupo cuenta en «Todos» y en «Activos» (PENDING ya es un estado activo), sin romper nada.
describe('cuentas abiertas (PENDING) con «Con productos anulados»', () => {
  const conAbiertas: OrderSummaryGroup[] = [
    { status: 'PENDING', count: 4, total: 380, tipAmount: 0 },
    { status: 'COMPLETED', count: 2, total: 250, tipAmount: 10 },
  ]
  it('cuentan en «Todos» y en «Activos»', () => {
    expect(orderTabCounts(conAbiertas)).toEqual({ all: 6, active: 4, completed: 2, cancelled: 0 })
    expect(orderTabCountsPorPestana(conAbiertas, { active: conAbiertas })).toEqual({ all: 6, active: 4, completed: 2, cancelled: 0 })
  })
  it('sus tarjetas suman el grupo', () => {
    expect(orderCardsForTab(conAbiertas, 'all')).toEqual({ count: 6, total: 630, avgTicket: 105 })
    expect(orderCardsForTab(conAbiertas, 'active')).toEqual({ count: 4, total: 380, avgTicket: 95 })
  })
  it('una fila PENDING cae en «Todos» y en «Activos», no en «Completados»', () => {
    expect(orderRowMatchesTab({ status: 'PENDING' }, 'all')).toBe(true)
    expect(orderRowMatchesTab({ status: 'PENDING' }, 'active')).toBe(true)
    expect(orderRowMatchesTab({ status: 'PENDING' }, 'completed')).toBe(false)
  })
})

// hz:15ec4b14:D2 (26-dic): el SERVIDOR deja fuera PENDING sin estados, y ahí nacen las mesas de la terminal, las cuentas separadas y
// los pedidos en línea: «Activos» prometía las cuentas abiertas y nunca enseñaba ésas.
describe('pestaña «Activos», con las cuentas en «Pendiente»', () => {
  it('su número y sus tarjetas salen de su propio resumen; «Todos» y «Completados» no cambian', () => {
    const general: OrderSummaryGroup[] = [
      { status: 'READY', count: 1, total: 40, tipAmount: 0 },
      { status: 'COMPLETED', count: 9, total: 800, tipAmount: 0 },
    ]
    const activos: OrderSummaryGroup[] = [
      { status: 'PENDING', count: 3, total: 380, tipAmount: 0 },
      { status: 'READY', count: 1, total: 40, tipAmount: 0 },
    ]
    expect(orderTabCountsPorPestana(general, { active: activos })).toEqual({ all: 10, active: 4, completed: 9, cancelled: 0 })
    expect(orderCardsForTab(activos, 'active')).toEqual({ count: 4, total: 420, avgTicket: 105 })
  })

  it('el filtro «Estado» siempre ofrece «Pendiente», aunque el SERVIDOR no la mande, y sin repetirla', () => {
    expect(estadosQueSeOfrecen(['COMPLETED', 'READY'])).toEqual(['PENDING', 'COMPLETED', 'READY'])
    expect(estadosQueSeOfrecen(['COMPLETED', 'PENDING'])).toEqual(['PENDING', 'COMPLETED'])
    expect(estadosQueSeOfrecen([])).toEqual(['PENDING'])
  })
})

describe('siguientePagina', () => {
  const pagina = (desde: number, meta: { total?: number; nextCursor?: string | null } = {}, cuantas = 100) => ({
    data: Array.from({ length: cuantas }, (_, i) => ({ id: `o${desde + i}` })),
    meta,
  })

  it('sigue después de la última venta que dijo el SERVIDOR, y termina cuando él dice', () => {
    expect(siguientePagina([pagina(0, { total: 150, nextCursor: 'x' })])).toEqual({ page: 2, despuesDe: 'x' })
    expect(siguientePagina([pagina(0, { total: 150, nextCursor: null })])).toBeUndefined()
  })

  it('con un SERVIDOR anterior (sin `nextCursor`) sigue por número de página hasta su total', () => {
    expect(siguientePagina([pagina(0, { total: 101 })])).toEqual({ page: 2 })
    expect(siguientePagina([pagina(0, { total: 100 })])).toBeUndefined()
    expect(siguientePagina([pagina(0, { total: 150 }), pagina(99, { total: 150 }, 50)])).toBeUndefined()
  })

  it('el tope de 1,000 cuenta ventas, no filas: con repetidas todavía falta una página (Codex D2 r8 · H5)', () => {
    // Entró una venta por página: cada una repite la última de la anterior.
    const conRepetidas = Array.from({ length: 10 }, (_, i) => pagina(i * 99, { total: 1100 }))
    expect(siguientePagina(conRepetidas)).toEqual({ page: 11 })
    expect(siguientePagina(Array.from({ length: 10 }, (_, i) => pagina(i * 100, { total: 1100, nextCursor: 'x' })))).toBeUndefined()
  })
})
