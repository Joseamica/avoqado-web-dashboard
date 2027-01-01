import { describe, expect, it } from 'vitest'
import type { Cifras, PanelDeNegocios, RenglonDeSucursal } from '@/services/businessPanel.service'
import { faltanDe, negocioDe, ordenarYBuscar, porAbrirLlamadas, renglonesPorNegocio } from '../panelData'

const cifras = (netSales: number, o: Partial<Cifras> = {}): Cifras => ({
  netSales,
  grossSales: netSales,
  discounts: 0,
  refunds: 0,
  unpaid: 0,
  transactions: 1,
  averageSale: netSales,
  collected: netSales,
  ...o,
})

const sucursal = (name: string, o: Partial<RenglonDeSucursal> = {}): RenglonDeSucursal => ({
  venueId: `id-${name}`,
  slug: name.toLowerCase(),
  name,
  organizationId: 'a',
  currency: 'MXN',
  timezone: 'America/Mexico_City',
  state: 'open',
  current: cifras(100),
  compare: cifras(100),
  ...o,
})

const panel = (venues: RenglonDeSucursal[]) =>
  ({
    organizations: [
      { id: 'a', name: 'Negocio A' },
      { id: 'b', name: 'Negocio B' },
    ],
    venues,
  }) as PanelDeNegocios

const nombres = (filas: { name: string }[]) => filas.map(f => f.name)

describe('renglonesPorNegocio', () => {
  it('la suma de los negocios es el total', () => {
    // 0.1 + 0.2 en pesos sueltos no da 0.3: se suma en centavos.
    const leido = panel([
      sucursal('Uno', { current: cifras(0.1, { grossSales: 0.1, discounts: 0.1, refunds: 0.1, unpaid: 0.1 }) }),
      sucursal('Dos', { current: cifras(0.2, { grossSales: 0.2, discounts: 0.2, refunds: 0.2, unpaid: 0.2 }) }),
      sucursal('Tres', { organizationId: 'b', current: cifras(50), compare: cifras(40) }),
    ])
    // Lo que contestaría el SERVIDOR para esas tres sucursales.
    const total = {
      currency: 'MXN',
      current: cifras(50.3, { discounts: 0.3, refunds: 0.3, unpaid: 0.3, transactions: 3, averageSale: 16.77 }),
      compare: cifras(240, { transactions: 3, averageSale: 80 }),
    }
    leido.totals = [total]
    const filas = renglonesPorNegocio(leido)

    expect(nombres(filas)).toEqual(['Negocio B', 'Negocio A']) // por ventas netas
    expect(filas[1]).toMatchObject({ organizationId: 'a', currency: 'MXN', porAbrir: 0 })
    expect(filas[1].current).toEqual({
      netSales: 0.3,
      grossSales: 0.3,
      discounts: 0.3,
      refunds: 0.3,
      unpaid: 0.3,
      transactions: 2,
      salesCount: 2,
      averageSale: 0.15,
      collected: 0.3,
    })
    expect(filas[0].compare.netSales).toBe(40)
    // La venta media no se suma: ésa no entra en la comparación.
    for (const periodo of ['current', 'compare'] as const) {
      for (const campo of ['netSales', 'grossSales', 'discounts', 'refunds', 'unpaid', 'transactions'] as const) {
        const suma = filas.reduce((s, f) => s + Math.round(f[periodo][campo] * 100), 0) / 100
        expect([periodo, campo, suma]).toEqual([periodo, campo, leido.totals[0][periodo][campo]])
      }
    }
  })

  it('🔴 la venta media divide entre ventas, no entre cobros; con un SERVIDOR viejo, como antes (hz:57ef22f9:D5)', () => {
    // Uno: $1,000 en dos cobros de la misma venta. Dos: $500 en uno.
    const uno = { transactions: 2, averageSale: 1000, collected: 1000 }
    const media = (deUno: Partial<Cifras>, deDos: Partial<Cifras>) =>
      renglonesPorNegocio(
        panel([sucursal('Uno', { current: cifras(1000, { ...uno, ...deUno }) }), sucursal('Dos', { current: cifras(500, deDos) })]),
      )[0].current.averageSale
    expect(media({ salesCount: 1 }, { salesCount: 1 })).toBe(750)
    expect(media({}, {})).toBe(500)
  })

  it('🔴 con abonos de encargos divide lo vendido, no lo cobrado (hz:57ef22f9)', () => {
    // Uno: sólo un abono de $5,000. Dos: una venta de $500. Tres: se liquidó un encargo de $1,000 del que hoy entraron $700.
    const uno = cifras(0, { transactions: 1, salesCount: 0, averageSale: 0, collected: 5000, salesAmount: 0 })
    const dos = cifras(500, { salesCount: 1, salesAmount: 500 })
    const tres = cifras(1000, { salesCount: 1, averageSale: 1000, collected: 700, salesAmount: 1000 })
    const mediaDe = (...suyas: Cifras[]) =>
      renglonesPorNegocio(panel(suyas.map((current, i) => sucursal(`S${i}`, { current }))))[0].current.averageSale
    expect(mediaDe(uno, dos, tres)).toBe(750)
    expect(mediaDe(uno)).toBe(0)
  })

  it('la venta media de un negocio es lo cobrado entre sus ventas, no el promedio de las medias', () => {
    const [fila] = renglonesPorNegocio(
      panel([
        sucursal('Uno', { current: cifras(200, { transactions: 2, averageSale: 100, collected: 200 }) }),
        sucursal('Dos', { current: cifras(80, { transactions: 8, averageSale: 10, collected: 80 }) }),
      ]),
    )
    expect(fila.current.averageSale).toBe(28)

    // $20.01 en dos cobros da una media de $10.01: rearmar lo cobrado con ella ($20.02) subía un centavo la del negocio.
    const [conCentavos] = renglonesPorNegocio(
      panel([
        sucursal('Uno', { current: cifras(20.01, { transactions: 2, averageSale: 10.01 }) }),
        sucursal('Dos', { current: cifras(10) }),
      ]),
    )
    expect(conCentavos.current).toMatchObject({ collected: 30.01, averageSale: 10 })

    const [sinCobros] = renglonesPorNegocio(panel([sucursal('Uno', { current: cifras(0, { transactions: 0, averageSale: 0 }) })]))
    expect(sinCobros.current.averageSale).toBe(0)
  })

  it('un negocio con una sucursal sin leer queda en N/D, no en una suma corta', () => {
    const filas = renglonesPorNegocio(
      panel([
        sucursal('Uno', { current: cifras(900) }),
        sucursal('Dos', { current: null }),
        sucursal('Tres', { organizationId: 'b', current: cifras(5), compare: null }),
        sucursal('Cuatro', { organizationId: 'b', current: cifras(5) }),
      ]),
    )

    // lo que no se leyó va al final, aunque el resto del negocio venda más
    expect(nombres(filas)).toEqual(['Negocio B', 'Negocio A'])
    expect(filas[1].current).toBeNull()
    expect(filas[1].compare.netSales).toBe(200)
    expect(filas[0].current.netSales).toBe(10)
    expect(filas[0].compare).toBeNull()
  })

  it('un negocio con dos monedas sale un renglón por moneda: nunca se suman', () => {
    const filas = renglonesPorNegocio(
      panel([sucursal('Uno', { current: cifras(100) }), sucursal('Dos', { currency: 'USD', current: cifras(7) })]),
    )

    expect(filas.map(f => [f.organizationId, f.currency, f.current.netSales, nombres(f.venues)])).toEqual([
      ['a', 'MXN', 100, ['Uno']],
      ['a', 'USD', 7, ['Dos']],
    ])
  })

  it('no compara dólares con pesos: primero por moneda, y en cada una la que más vende', () => {
    const venues = [
      sucursal('Uno', { current: cifras(100) }),
      sucursal('Dólar', { currency: 'USD', current: cifras(900) }),
      sucursal('Dos', { organizationId: 'b', current: cifras(500) }),
      sucursal('Sin leer', { current: null }),
      sucursal('Otro dólar', { currency: 'USD', organizationId: 'b', current: cifras(950) }),
    ]

    expect(nombres(ordenarYBuscar(venues, 'sales', ''))).toEqual(['Dos', 'Uno', 'Sin leer', 'Otro dólar', 'Dólar'])
    expect(renglonesPorNegocio(panel(venues.filter(v => v.current))).map(f => [f.name, f.currency])).toEqual([
      ['Negocio B', 'MXN'],
      ['Negocio A', 'MXN'],
      ['Negocio B', 'USD'],
      ['Negocio A', 'USD'],
    ])
  })

  it('las never_sold no se listan y se cuentan', () => {
    const porAbrir = { state: 'never_sold' as const, current: cifras(0, { transactions: 0 }), compare: cifras(0, { transactions: 0 }) }
    const venues = [sucursal('Uno'), sucursal('Nueva', porAbrir), sucursal('Otra', { ...porAbrir, organizationId: 'b' })]
    const filas = renglonesPorNegocio(panel(venues))

    expect(filas.map(f => [f.name, nombres(f.venues), f.porAbrir])).toEqual([
      ['Negocio A', ['Uno'], 1],
      ['Negocio B', [], 1],
    ])
    expect(nombres(ordenarYBuscar(venues, 'sales', ''))).toEqual(['Uno'])
    expect(nombres(porAbrirLlamadas(venues, ''))).toEqual(['Nueva', 'Otra'])
    expect(nombres(porAbrirLlamadas(venues, ' NUEVA'))).toEqual(['Nueva'])
    expect(porAbrirLlamadas(venues, 'uno')).toEqual([])
  })
})

it('faltanDe: las de esa moneda que no se leyeron', () => {
  const leido = panel([sucursal('Uno'), sucursal('Dos'), sucursal('Tres', { currency: 'USD' })])
  leido.incomplete = ['id-Dos', 'id-Tres']

  expect(nombres(faltanDe(leido, 'MXN'))).toEqual(['Dos'])
  expect(nombres(faltanDe(leido, 'USD'))).toEqual(['Tres'])
  expect(faltanDe(leido, 'EUR')).toEqual([])
})

it('negocioDe: el nombre sólo si hay más de uno que distinguir', () => {
  const dos = panel([])
  expect(negocioDe(dos, 'b')).toBe('Negocio B')
  expect(negocioDe(dos, 'z')).toBeNull()
  expect(negocioDe(dos, undefined)).toBeNull()
  expect(negocioDe({ ...dos, organizations: dos.organizations.slice(0, 1) }, 'a')).toBeNull()
})

describe('ordenarYBuscar', () => {
  it('buscar «cholula» encuentra «Cholula», sin importar acentos ni mayúsculas', () => {
    const venues = [sucursal('Cholula'), sucursal('Angelópolis')]

    expect(nombres(ordenarYBuscar(venues, 'sales', 'cholula'))).toEqual(['Cholula'])
    expect(nombres(ordenarYBuscar(venues, 'sales', ' ANGELOPOLIS '))).toEqual(['Angelópolis'])
    expect(nombres(ordenarYBuscar([sucursal('Niño')], 'sales', 'nino'))).toEqual(['Niño'])
    expect(ordenarYBuscar(venues, 'sales', 'satélite')).toEqual([])
  })

  it('por ventas: la que más vende primero, lo que no se leyó al final y empata por nombre; no toca la lista que recibe', () => {
    const venues = [
      sucursal('Sin leer', { current: null }),
      sucursal('Zeta', { current: cifras(10) }),
      sucursal('Álamo', { current: cifras(10) }),
      sucursal('Beta', { current: cifras(90) }),
    ]
    const antes = nombres(venues)

    expect(nombres(ordenarYBuscar(venues, 'sales', ''))).toEqual(['Beta', 'Álamo', 'Zeta', 'Sin leer'])
    expect(nombres(venues)).toEqual(antes)
  })

  it('por cambio: primero la que más baja; sin cifra comparable, al final', () => {
    const venues = [
      sucursal('Sin comparar', { compare: null }),
      sucursal('Nueva', { current: cifras(50), compare: cifras(0) }), // contra $0 no hay porcentaje
      sucursal('Baja', { current: cifras(50), compare: cifras(100) }),
      sucursal('Sin leer', { current: null }),
      sucursal('Sube', { current: cifras(150), compare: cifras(100) }),
      sucursal('Igual', { current: cifras(100), compare: cifras(100) }),
    ]

    expect(nombres(ordenarYBuscar(venues, 'change', ''))).toEqual(['Baja', 'Igual', 'Sube', 'Nueva', 'Sin comparar', 'Sin leer'])
  })

  it('por cambio y por última venta, las suspendidas y cerradas van al final; por ventas, donde les toca', () => {
    const venues = [
      sucursal('Cerrada', { state: 'closed', current: cifras(0), compare: cifras(100), lastSaleAt: '2026-01-01T12:00:00.000Z' }),
      sucursal('Sin dato', { current: cifras(5), compare: null }),
      sucursal('Suspendida', { state: 'suspended', current: cifras(200), compare: cifras(400), lastSaleAt: '2026-02-01T12:00:00.000Z' }),
      sucursal('Abierta', { current: cifras(100), compare: cifras(120), lastSaleAt: '2026-12-25T12:00:00.000Z' }),
    ]

    expect(nombres(ordenarYBuscar(venues, 'change', ''))).toEqual(['Abierta', 'Sin dato', 'Cerrada', 'Suspendida'])
    expect(nombres(ordenarYBuscar(venues, 'lastSale', ''))).toEqual(['Abierta', 'Sin dato', 'Cerrada', 'Suspendida'])
    expect(nombres(ordenarYBuscar(venues, 'sales', ''))).toEqual(['Suspendida', 'Abierta', 'Sin dato', 'Cerrada'])
  })

  it('por última venta: primero la que lleva más sin vender; sin dato, al final', () => {
    const venues = [
      sucursal('Nunca', { lastSaleAt: null }),
      sucursal('Hace poco', { lastSaleAt: '2026-12-25T20:00:00.000Z' }),
      sucursal('No leída'),
      sucursal('Hace mucho', { lastSaleAt: '2026-12-20T20:00:00.000Z' }),
    ]

    expect(nombres(ordenarYBuscar(venues, 'lastSale', ''))).toEqual(['Hace mucho', 'Hace poco', 'No leída', 'Nunca'])
  })
})
