/**
 * «Ventas por categoría» agrupado por ÁREA de reportes (hz:5fad4f26:D1, founder 1-dic-2026).
 *
 * 🔴 Lo que protege:
 *  1. Sin ninguna área, el orden de la tabla y el CSV son los de siempre (el CSV se compara celda por celda contra el que armaba
 *     la pantalla antes del cambio, copiado aquí), también en sus centavos. Lo único que cambió a propósito: una comilla dentro
 *     de un nombre se duplica.
 *  2. Con áreas, los subtotales suman lo de sus categorías con los centavos de la pantalla, «Sin área» va al final y el total
 *     general no se recalcula: si por centavos no es la suma de los subtotales, la diferencia va en su renglón de ajuste.
 */
import { describe, expect, it } from 'vitest'
import type { CategorySalesMetrics, SalesByCategoryResponse } from '@/services/reports/salesByCategory.service'
import {
  agruparPorArea,
  ajusteDeRedondeo,
  csvDeVentasPorCategoria,
  hayAreas,
  ordenarCategorias,
  type OrdenCategorias,
} from '../salesByCategoryAreas'

const cat = (categoryName: string, grossSales: number, over: Partial<CategorySalesMetrics> = {}): CategorySalesMetrics => ({
  categoryName,
  itemsSold: 10,
  unitsSold: 12,
  grossSales,
  discounts: 0,
  netSales: grossSales,
  ...over,
})

const POR_VENTAS: OrdenCategorias = { field: 'grossSales', direction: 'desc' }

const ENCABEZADOS = {
  categoria: 'Categoría',
  articulos: 'Artículos vendidos',
  unidades: 'Unidades vendidas',
  brutas: 'Ventas brutas',
  descuentos: 'Descuentos',
  participacion: '% de ventas',
  total: 'Total',
  area: 'Área',
  sinArea: 'Sin área',
  subtotal: 'Subtotal',
  ajuste: 'Ajuste por redondeo',
}

const totalesDe = (categorias: CategorySalesMetrics[]): SalesByCategoryResponse['totals'] => ({
  itemsSold: categorias.reduce((s, c) => s + c.itemsSold, 0),
  unitsSold: categorias.reduce((s, c) => s + c.unitsSold, 0),
  grossSales: categorias.reduce((s, c) => s + c.grossSales, 0),
  discounts: categorias.reduce((s, c) => s + c.discounts, 0),
  netSales: categorias.reduce((s, c) => s + c.netSales, 0),
})

/** El CSV tal como lo armaba `handleExportCSV` de SalesByCategory.tsx ANTES de las áreas (copiado sin cambios). */
function csvDeAntes(categorias: CategorySalesMetrics[], totals: SalesByCategoryResponse['totals'], sort: OrdenCategorias): string {
  const sortedCategories = [...categorias].sort((a, b) => {
    const aValue = a[sort.field]
    const bValue = b[sort.field]
    if (typeof aValue === 'string' && typeof bValue === 'string') {
      return sort.direction === 'asc' ? aValue.localeCompare(bValue) : bValue.localeCompare(aValue)
    }
    const numA = Number(aValue) || 0
    const numB = Number(bValue) || 0
    return sort.direction === 'asc' ? numA - numB : numB - numA
  })
  const rows: string[][] = []
  rows.push(['Categoría', 'Artículos vendidos', 'Unidades vendidas', 'Ventas brutas', 'Descuentos', '% de ventas'])
  const totalGross = totals.grossSales || 0
  sortedCategories.forEach(c => {
    const share = totalGross > 0 ? (c.grossSales / totalGross) * 100 : 0
    rows.push([
      c.categoryName,
      c.itemsSold.toString(),
      c.unitsSold.toString(),
      c.grossSales.toFixed(2),
      c.discounts.toFixed(2),
      `${share.toFixed(1)}%`,
    ])
  })
  rows.push([
    'Total',
    totals.itemsSold.toString(),
    totals.unitsSold.toString(),
    totals.grossSales.toFixed(2),
    totals.discounts.toFixed(2),
    '100%',
  ])
  const csvContent = rows.map(row => row.map(cell => `"${cell}"`).join(',')).join('\n')
  return '\uFEFF' + csvContent
}

const SIN_AREAS = [
  cat('BIZCOCHERO', 600, { discounts: 50, netSales: 550, itemsSold: 10, unitsSold: 30 }),
  cat('BEBIDAS CALIENTES', 900.5, { itemsSold: 20, unitsSold: 25 }),
  cat('Sin categorizar', 35, { itemsSold: 1, unitsSold: 1 }),
  cat('FRANCESERO', 240, { itemsSold: 5, unitsSold: 12 }),
]

const CON_AREAS = [
  cat('BIZCOCHERO', 600, { reportArea: 'Panadería', discounts: 50, netSales: 550, itemsSold: 10, unitsSold: 30 }),
  cat('BEBIDAS CALIENTES', 900, { reportArea: 'Cafetería', itemsSold: 20, unitsSold: 25 }),
  cat('SOUVENIRS', 100, { reportArea: null, itemsSold: 2, unitsSold: 2 }),
  cat('FRANCESERO', 240, { reportArea: 'Panadería', itemsSold: 5, unitsSold: 12 }),
  cat('ALIMENTOS', 160, { reportArea: 'Cafetería', itemsSold: 4, unitsSold: 4 }),
]

describe('sin ninguna área: todo como siempre', () => {
  it('`hayAreas` es falso si el campo no viene, viene null o viene vacío', () => {
    expect(hayAreas(SIN_AREAS)).toBe(false)
    expect(hayAreas(SIN_AREAS.map(c => ({ ...c, reportArea: null })))).toBe(false)
    expect(hayAreas(SIN_AREAS.map(c => ({ ...c, reportArea: '  ' })))).toBe(false)
    expect(hayAreas([])).toBe(false)
  })

  it.each<OrdenCategorias>([
    { field: 'grossSales', direction: 'desc' },
    { field: 'grossSales', direction: 'asc' },
    { field: 'categoryName', direction: 'asc' },
    { field: 'categoryName', direction: 'desc' },
    { field: 'itemsSold', direction: 'desc' },
    { field: 'unitsSold', direction: 'asc' },
    { field: 'discounts', direction: 'desc' },
  ])('el CSV es idéntico al de antes ordenando por $field $direction', orden => {
    const totales = totalesDe(SIN_AREAS)
    expect(csvDeVentasPorCategoria(SIN_AREAS, totales, orden, ENCABEZADOS)).toBe(csvDeAntes(SIN_AREAS, totales, orden))
  })

  it('🔴 con medios centavos el CSV sigue siendo el de antes: 1.005 sale «1.00», también en el total (auditoría r3)', () => {
    // 100 g a $10.05/kg. La pantalla enseña $1.01; el archivo de un negocio sin áreas siempre dijo 1.00 y así se queda.
    const porPeso = [
      cat('BIZCOCHERO', 1.005, { itemsSold: 1, unitsSold: 1, discounts: 2.675 }),
      cat('FRANCESERO', 1.004, { itemsSold: 1, unitsSold: 1 }),
    ]
    const totales = { ...totalesDe(porPeso), grossSales: 1.005, discounts: 2.675 }
    const csv = csvDeVentasPorCategoria(porPeso, totales, POR_VENTAS, ENCABEZADOS)

    expect(csv).toBe(csvDeAntes(porPeso, totales, POR_VENTAS))
    expect(csv.split('\n')[1]).toBe('"BIZCOCHERO","1","1","1.00","2.67","100.0%"')
    expect(csv.split('\n')[3]).toBe('"Total","2","2","1.00","2.67","100%"')
    expect(csv).not.toContain('Ajuste por redondeo')
  })

  it('🔴 un negocio CON áreas que en el periodo sólo vendió categorías sin área usa los centavos de la pantalla (auditoría r5)', () => {
    // El SERVIDOR manda `reportArea: null` (el negocio tiene áreas) y su Total exacto: 100 g a $19.95/kg + $10.50 = 12.495.
    // La pantalla enseña $12.50; antes el CSV decía 12.49 (toFixed) y sus renglones sumaban 12.50.
    const porPeso = [
      cat('BIZCOCHERO', 1.995, { reportArea: null, itemsSold: 1, unitsSold: 1 }),
      cat('BEBIDAS', 10.5, { reportArea: null, itemsSold: 1, unitsSold: 1 }),
    ]
    const totales = { ...totalesDe(porPeso), grossSales: 12.495 }
    const lineas = csvDeVentasPorCategoria(porPeso, totales, POR_VENTAS, ENCABEZADOS).split('\n')

    expect(lineas.slice(1, 3).map(l => l.split(',')[3])).toEqual(['"10.50"', '"2.00"'])
    expect(lineas[3].split(',')[3]).toBe('"12.50"')
    expect(lineas[0]).not.toContain('Área')
  })

  it('el CSV no trae la columna «Área» ni subtotales', () => {
    const csv = csvDeVentasPorCategoria(SIN_AREAS, totalesDe(SIN_AREAS), POR_VENTAS, ENCABEZADOS)
    expect(csv).not.toContain('Área')
    expect(csv).not.toContain('Subtotal')
    expect(csv.split('\n')).toHaveLength(SIN_AREAS.length + 2)
    expect(csv.split('\n')[0]).toBe('\uFEFF"Categoría","Artículos vendidos","Unidades vendidas","Ventas brutas","Descuentos","% de ventas"')
  })

  it('sin ventas en el periodo el CSV es el de antes (sólo encabezado y total, sin dividir entre cero)', () => {
    const totales = totalesDe([])
    expect(csvDeVentasPorCategoria([], totales, POR_VENTAS, ENCABEZADOS)).toBe(csvDeAntes([], totales, POR_VENTAS))
  })

  it('el orden de la tabla es el de siempre', () => {
    expect(ordenarCategorias(SIN_AREAS, POR_VENTAS).map(c => c.categoryName)).toEqual([
      'BEBIDAS CALIENTES',
      'BIZCOCHERO',
      'FRANCESERO',
      'Sin categorizar',
    ])
    expect(ordenarCategorias(SIN_AREAS, { field: 'categoryName', direction: 'asc' }).map(c => c.categoryName)).toEqual([
      'BEBIDAS CALIENTES',
      'BIZCOCHERO',
      'FRANCESERO',
      'Sin categorizar',
    ])
  })

  it('ordenar no cambia la lista que llegó del servidor', () => {
    const copia = [...SIN_AREAS]
    ordenarCategorias(SIN_AREAS, { field: 'grossSales', direction: 'asc' })
    expect(SIN_AREAS).toEqual(copia)
  })
})

describe('comillas dentro de un nombre (RFC 4180)', () => {
  it('sin áreas: la comilla de una categoría se duplica y el renglón no se parte', () => {
    const categorias = [cat('Barra "Norte"', 100, { itemsSold: 1, unitsSold: 1 })]
    const lineas = csvDeVentasPorCategoria(categorias, totalesDe(categorias), POR_VENTAS, ENCABEZADOS).split('\n')
    expect(lineas[1]).toBe('"Barra ""Norte""","1","1","100.00","0.00","100.0%"')
  })

  it('con áreas: también la del área', () => {
    const categorias = [cat('Cafés "de olla"', 100, { itemsSold: 1, unitsSold: 1, reportArea: 'Barra "Norte"' })]
    const lineas = csvDeVentasPorCategoria(categorias, totalesDe(categorias), POR_VENTAS, ENCABEZADOS).split('\n')
    expect(lineas[1]).toBe('"Cafés ""de olla""","1","1","100.00","0.00","100.0%","Barra ""Norte"""')
    expect(lineas[2]).toBe('"Subtotal","1","1","100.00","0.00","100.0%","Barra ""Norte"""')
  })
})

describe('con áreas', () => {
  it('junta las categorías bajo su área, con su subtotal, y «Sin área» al final', () => {
    const grupos = agruparPorArea(CON_AREAS, POR_VENTAS)

    expect(grupos.map(g => [g.area, g.categorias.map(c => c.categoryName)])).toEqual([
      ['Cafetería', ['BEBIDAS CALIENTES', 'ALIMENTOS']],
      ['Panadería', ['BIZCOCHERO', 'FRANCESERO']],
      [null, ['SOUVENIRS']],
    ])
    expect(grupos[0].subtotal).toEqual({ itemsSold: 24, unitsSold: 29, grossSales: 1060, discounts: 0, netSales: 1060 })
    expect(grupos[1].subtotal).toEqual({ itemsSold: 15, unitsSold: 42, grossSales: 840, discounts: 50, netSales: 790 })
    expect(grupos[2].subtotal).toEqual({ itemsSold: 2, unitsSold: 2, grossSales: 100, discounts: 0, netSales: 100 })
  })

  it('🔴 el subtotal es la suma de lo que se VE en cada renglón: dos de $1.004 dan $2.00, no $2.01', () => {
    // Dos categorías de una misma área que vendieron 100 g a $10.04/kg: cada renglón se ve en $1.00.
    const porPeso = [
      cat('BIZCOCHERO', 1.004, { reportArea: 'Panadería', itemsSold: 1, unitsSold: 1, netSales: 1.004 }),
      cat('FRANCESERO', 1.004, { reportArea: 'Panadería', itemsSold: 1, unitsSold: 1, netSales: 1.004 }),
    ]
    const [panaderia] = agruparPorArea(porPeso, POR_VENTAS)
    expect(panaderia.subtotal).toEqual({ itemsSold: 2, unitsSold: 2, grossSales: 2, discounts: 0, netSales: 2 })

    const lineas = csvDeVentasPorCategoria(porPeso, totalesDe(porPeso), POR_VENTAS, ENCABEZADOS).split('\n')
    expect(lineas.slice(1, 4).map(l => l.split(',')[3])).toEqual(['"1.00"', '"1.00"', '"2.00"'])
  })

  it('🔴 una sola regla de centavos, la de la pantalla: 100 g a $10.05/kg se ve $1.01 en el renglón, en el CSV y en el subtotal', () => {
    // 1.005 se ve $1.01 en la tabla (Currency). Antes el CSV decía 1.00 (toFixed) y el subtotal sumaba 1.00 (Math.round).
    const porPeso = [
      cat('BIZCOCHERO', 1.005, { reportArea: 'Panadería', itemsSold: 1, unitsSold: 1, netSales: 1.005 }),
      cat('FRANCESERO', 1.005, { reportArea: 'Panadería', itemsSold: 1, unitsSold: 1, netSales: 1.005 }),
    ]
    const [panaderia] = agruparPorArea(porPeso, POR_VENTAS)
    // El subtotal es la suma de lo que se ve: $1.01 + $1.01.
    expect(panaderia.subtotal.grossSales).toBe(2.02)

    const totales = totalesDe(porPeso)
    const lineas = csvDeVentasPorCategoria(porPeso, totales, POR_VENTAS, ENCABEZADOS).split('\n')
    expect(lineas.slice(1, 4).map(l => l.split(',')[3])).toEqual(['"1.01"', '"1.01"', '"2.02"'])
    // El total general no se toca ni se le reparten centavos: es el del servidor (2.01), y el centavo de diferencia va en su renglón.
    expect(lineas[4]).toBe('"Ajuste por redondeo","","","-0.01","0.00","",""')
    expect(lineas[5].split(',')[3]).toBe('"2.01"')
  })

  describe('🔴 el ajuste de redondeo: los subtotales más el ajuste dan el total del SERVIDOR (auditoría r3)', () => {
    // Dos categorías de la única área, 100 g a $10.04/kg cada una: se ven $1.00 y $1.00, subtotal $2.00, y el total es $2.01.
    const porPeso = [
      cat('BIZCOCHERO', 1.004, { reportArea: 'Panadería', itemsSold: 1, unitsSold: 1, discounts: 0.006 }),
      cat('FRANCESERO', 1.004, { reportArea: 'Panadería', itemsSold: 1, unitsSold: 1, discounts: 0.006 }),
    ]
    const totales = { ...totalesDe(porPeso), grossSales: 2.008, discounts: 0.012 }

    it('dice cuánto le falta a la suma de los renglones para dar el total, en pesos', () => {
      // Brutas: $2.01 − ($1.00 + $1.00). Descuentos: $0.01 − ($0.01 + $0.01).
      expect(ajusteDeRedondeo(porPeso, totales)).toEqual({ grossSales: 0.01, discounts: -0.01 })
    })

    it('si los renglones ya suman el total no hay ajuste', () => {
      expect(ajusteDeRedondeo(CON_AREAS, totalesDe(CON_AREAS))).toBeNull()
      expect(ajusteDeRedondeo([], totalesDe([]))).toBeNull()
    })

    it('100 g a $10.05/kg más $63.05 de «Otro importe»: con el Total exacto del SERVIDOR (64.055) no hay ajuste (auditoría r4)', () => {
      const renglones = [
        cat('Sin categorizar', 1.005, { reportArea: 'Panadería', itemsSold: 1, unitsSold: 1 }),
        cat('Ventas sin categoría', 63.05, { reportArea: null, itemsSold: 1, unitsSold: 1 }),
      ]
      // $1.01 + $63.05 = $64.06, que es como se ve 64.055.
      expect(ajusteDeRedondeo(renglones, { ...totalesDe(renglones), grossSales: 64.055 })).toBeNull()
      // Por qué el SERVIDOR ya no suma en flotante: 1.005 + 63.05 da 64.05499999999999, que se ve $64.05 y pedía un ajuste de −$0.01.
      expect(ajusteDeRedondeo(renglones, { ...totalesDe(renglones), grossSales: 1.005 + 63.05 })).toEqual({
        grossSales: -0.01,
        discounts: 0,
      })
    })

    it('el CSV lleva el renglón del ajuste antes del total, y lo que se ve suma el total', () => {
      const lineas = csvDeVentasPorCategoria(porPeso, totales, POR_VENTAS, ENCABEZADOS).split('\n')

      expect(lineas.slice(1)).toEqual([
        '"BIZCOCHERO","1","1","1.00","0.01","50.0%","Panadería"',
        '"FRANCESERO","1","1","1.00","0.01","50.0%","Panadería"',
        '"Subtotal","2","2","2.00","0.02","99.6%","Panadería"',
        '"Ajuste por redondeo","","","0.01","-0.01","",""',
        '"Total","2","2","2.01","0.01","100%",""',
      ])
      const celda = (linea: string, columna: number) => Math.round(Number(linea.split(',')[columna].replace(/"/g, '')) * 100)
      for (const columna of [3, 4]) {
        expect(celda(lineas[3], columna) + celda(lineas[4], columna)).toBe(celda(lineas[5], columna))
      }
    })

    it('si todo cuadra, el CSV no trae el renglón', () => {
      expect(csvDeVentasPorCategoria(CON_AREAS, totalesDe(CON_AREAS), POR_VENTAS, ENCABEZADOS)).not.toContain('Ajuste por redondeo')
    })
  })

  it('el subtotal no arrastra centavos de flotante: 0.1 + 0.2 es 0.30 exacto', () => {
    const [grupo] = agruparPorArea(
      [cat('A', 0.1, { reportArea: 'Barra', discounts: 0.1 }), cat('B', 0.2, { reportArea: 'Barra', discounts: 0.2 })],
      POR_VENTAS,
    )
    expect(grupo.subtotal.grossSales).toBe(0.3)
    expect(grupo.subtotal.discounts).toBe(0.3)
  })

  it('los subtotales suman el total general: agrupar no pierde ni duplica ventas', () => {
    const totales = totalesDe(CON_AREAS)
    const grupos = agruparPorArea(CON_AREAS, POR_VENTAS)
    for (const campo of ['itemsSold', 'unitsSold', 'grossSales', 'discounts', 'netSales'] as const) {
      expect(grupos.reduce((s, g) => s + g.subtotal[campo], 0)).toBe(totales[campo])
    }
    expect(grupos.flatMap(g => g.categorias)).toHaveLength(CON_AREAS.length)
  })

  it('«Sin área» va al final aunque sea la que más vende y se ordene como se ordene', () => {
    const conMucha = [...CON_AREAS, cat('OTROS', 99999, { reportArea: null })]
    for (const orden of [
      POR_VENTAS,
      { field: 'grossSales', direction: 'asc' },
      { field: 'categoryName', direction: 'desc' },
    ] as OrdenCategorias[]) {
      const grupos = agruparPorArea(conMucha, orden)
      expect(grupos[grupos.length - 1].area).toBeNull()
    }
  })

  it('el orden de la tabla aplica a las áreas (por subtotal o por nombre) y a las categorías de cada una', () => {
    expect(agruparPorArea(CON_AREAS, { field: 'grossSales', direction: 'asc' }).map(g => g.area)).toEqual(['Panadería', 'Cafetería', null])
    const porNombre = agruparPorArea(CON_AREAS, { field: 'categoryName', direction: 'desc' })
    expect(porNombre.map(g => g.area)).toEqual(['Panadería', 'Cafetería', null])
    expect(porNombre[0].categorias.map(c => c.categoryName)).toEqual(['FRANCESERO', 'BIZCOCHERO'])
  })

  it('si todas las categorías tienen área no hay grupo «Sin área»', () => {
    const todas = CON_AREAS.filter(c => c.reportArea)
    expect(agruparPorArea(todas, POR_VENTAS).map(g => g.area)).toEqual(['Cafetería', 'Panadería'])
  })

  it('el CSV lleva la columna «Área» al final, un subtotal por área y el mismo total general', () => {
    const totales = totalesDe(CON_AREAS)
    const lineas = csvDeVentasPorCategoria(CON_AREAS, totales, POR_VENTAS, ENCABEZADOS).split('\n')

    expect(lineas).toEqual([
      '\uFEFF"Categoría","Artículos vendidos","Unidades vendidas","Ventas brutas","Descuentos","% de ventas","Área"',
      '"BEBIDAS CALIENTES","20","25","900.00","0.00","45.0%","Cafetería"',
      '"ALIMENTOS","4","4","160.00","0.00","8.0%","Cafetería"',
      '"Subtotal","24","29","1060.00","0.00","53.0%","Cafetería"',
      '"BIZCOCHERO","10","30","600.00","50.00","30.0%","Panadería"',
      '"FRANCESERO","5","12","240.00","0.00","12.0%","Panadería"',
      '"Subtotal","15","42","840.00","50.00","42.0%","Panadería"',
      '"SOUVENIRS","2","2","100.00","0.00","5.0%","Sin área"',
      '"Subtotal","2","2","100.00","0.00","5.0%","Sin área"',
      '"Total","41","73","2000.00","50.00","100%",""',
    ])
  })

  it('las columnas de siempre no cambian de lugar: quitando «Área» y los subtotales, quedan las celdas de antes', () => {
    const totales = totalesDe(CON_AREAS)
    const conArea = csvDeVentasPorCategoria(CON_AREAS, totales, POR_VENTAS, ENCABEZADOS)
      .split('\n')
      .filter(l => !l.startsWith('"Subtotal"'))
      .map(l => l.replace(/,"[^"]*"$/, ''))
      .sort()
    const deAntes = csvDeAntes(CON_AREAS, totales, POR_VENTAS).split('\n').sort()
    expect(conArea).toEqual(deAntes)
  })
})
