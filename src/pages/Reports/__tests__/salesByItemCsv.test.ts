import { describe, expect, it } from 'vitest'
import type { ItemSalesMetrics } from '@/services/reports/salesByItem.service'
import { ajusteDeRedondeo, csvDeVentas, type EncabezadosCsv } from '../salesByItemCsv'

const encabezados: EncabezadosCsv = {
  primera: 'Artículo',
  producto: { sku: 'SKU', categoria: 'Categoría', promocion: 'Dentro de promoción' },
  unidad: 'Unidad',
  articulos: 'Artículos vendidos',
  unidades: 'Unidades vendidas',
  brutas: 'Ventas brutas',
  descuentos: 'Descuentos',
  familia: 'Familia',
  total: 'Total',
}

const totales = { itemsSold: 16, unitsSold: 19, grossSales: 1450.5, discounts: 50, netSales: 1400.5 }

const filas: ItemSalesMetrics[] = [
  {
    productId: 'p1',
    productName: 'Café americano',
    productSku: 'CAF-1',
    categoryName: 'Bebidas',
    unit: 'c/u',
    itemsSold: 12,
    unitsSold: 15,
    grossSales: 1350,
    discounts: 50,
    netSales: 1300,
    promotions: [{ name: 'Combo desayuno', unitsSold: 3, netSales: 240 }],
  },
  {
    productId: 'p2',
    productName: 'Pan dulce',
    productSku: null,
    categoryName: null,
    unit: 'c/u',
    itemsSold: 4,
    unitsSold: 4,
    grossSales: 100.5,
    discounts: 0,
    netSales: 100.5,
  },
]

describe('csvDeVentas', () => {
  it('sin familias, la salida es byte por byte la que armaba handleExportCSV antes de moverlo', () => {
    // Salida real del handleExportCSV de SalesByItem.tsx (con BOM) para estos dos renglones, copiada ANTES de mover el código.
    const deHoy =
      '\uFEFF' +
      '"Artículo","SKU","Categoría","Dentro de promoción","Unidad","Artículos vendidos","Unidades vendidas","Ventas brutas","Descuentos"\n' +
      '"Café americano","CAF-1","Bebidas","Combo desayuno (3)","c/u","12","15","1350.00","50.00"\n' +
      '"Pan dulce","","","","c/u","4","4","100.50","0.00"\n' +
      '"Total","","","","","16","19","1450.50","50.00"'
    expect(csvDeVentas(filas, totales, encabezados, false)).toBe(deHoy)
  })

  it('sin columnas de producto (Mostrar por distinto de ninguno) tampoco cambia', () => {
    const sinProducto: EncabezadosCsv = { ...encabezados, primera: 'Categoría', producto: undefined }
    const csv = csvDeVentas(filas, totales, sinProducto, false)
    expect(csv).toBe(
      '\uFEFF' +
        '"Categoría","Unidad","Artículos vendidos","Unidades vendidas","Ventas brutas","Descuentos"\n' +
        '"Café americano","c/u","12","15","1350.00","50.00"\n' +
        '"Pan dulce","c/u","4","4","100.50","0.00"\n' +
        '"Total","","16","19","1450.50","50.00"',
    )
  })

  it('🔴 el total que llega sumado en decimal (11.245) sale con los centavos de la pantalla, «11.25», no «11.24» de toFixed (Codex D18 r2)', () => {
    const sinProducto: EncabezadosCsv = { ...encabezados, primera: 'Categoría', producto: undefined }
    const tot = { itemsSold: 2, unitsSold: 2, grossSales: 11.245, discounts: 0, netSales: 11.245 }
    const ultima = csvDeVentas(filas.slice(0, 1), tot, sinProducto, false).split('\n').pop()
    expect(ultima).toBe('"Total","","2","2","11.25","0.00"')
  })

  it('con familias, el encabezado trae «Familia» y cada renglón su productGroupName (sigue plano)', () => {
    const conFamilia: ItemSalesMetrics[] = [
      { ...filas[0], productName: 'Playera · Chica', productGroupId: 'g1', productGroupName: 'Playera' },
      { ...filas[1], productName: 'Gorra' },
    ]
    const lineas = csvDeVentas(conFamilia, totales, encabezados, true).split('\n')
    expect(lineas).toHaveLength(4)
    expect(lineas[0]).toBe(
      '\uFEFF"Artículo","SKU","Categoría","Dentro de promoción","Unidad","Artículos vendidos","Unidades vendidas","Ventas brutas","Descuentos","Familia"',
    )
    expect(lineas[1]).toBe('"Playera · Chica","CAF-1","Bebidas","Combo desayuno (3)","c/u","12","15","1350.00","50.00","Playera"')
    expect(lineas[2]).toBe('"Gorra","","","","c/u","4","4","100.50","0.00",""')
    expect(lineas[3]).toBe('"Total","","","","","16","19","1450.50","50.00",""')
  })

  it('«Dentro de paquete» y «Total» (founder «B», 20-nov) van AL FINAL, sin mover las columnas de siempre', () => {
    const conPaquete: ItemSalesMetrics[] = [
      { ...filas[0], unitsInsidePackages: 0, totalUnits: 15 },
      { ...filas[1], productName: 'Flauta de papa', unitsSold: 4, unitsInsidePackages: 12, totalUnits: 16 },
    ]
    const tot = { ...totales, unitsInsidePackages: 12, totalUnits: 31 }
    const paquete = { ...encabezados, paquete: { dentro: 'Dentro de paquete', total: 'Total de unidades' } }
    const lineas = csvDeVentas(conPaquete, tot, paquete, true).split('\n')
    expect(lineas[0]).toBe(
      '\uFEFF"Artículo","SKU","Categoría","Dentro de promoción","Unidad","Artículos vendidos","Unidades vendidas","Ventas brutas","Descuentos","Familia","Dentro de paquete","Total de unidades"',
    )
    expect(lineas[1]).toBe('"Café americano","CAF-1","Bebidas","Combo desayuno (3)","c/u","12","15","1350.00","50.00","","0","15"')
    expect(lineas[2]).toBe('"Flauta de papa","","","","c/u","4","4","100.50","0.00","","12","16"')
    expect(lineas[3]).toBe('"Total","","","","","16","19","1450.50","50.00","","12","31"')
    // Sin `paquete`, la salida es la de siempre aunque los renglones traigan los campos.
    const sinCampos = conPaquete.map(({ unitsInsidePackages: _d, totalUnits: _t, ...resto }) => resto)
    expect(csvDeVentas(conPaquete, tot, encabezados, false)).toBe(csvDeVentas(sinCampos, totales, encabezados, false))
  })

  it('una comilla en un nombre se duplica y no parte el renglón', () => {
    const conComillas = [{ ...filas[0], productName: 'Playera "Clásica" · S', productGroupId: 'g1', productGroupName: 'Playera "Clásica"' }]
    const lineas = csvDeVentas(conComillas, totales, encabezados, true).split('\n')
    expect(lineas[1].startsWith('"Playera ""Clásica"" · S",')).toBe(true)
    expect(lineas[1].endsWith(',"Playera ""Clásica"""')).toBe(true)
  })
})

describe('csvDeVentas — Mostrar por: Marca (hz:5fad4f26:D18)', () => {
  const porMarca: EncabezadosCsv = { ...encabezados, primera: 'Marca', producto: undefined, porMarca: { ajuste: 'Ajuste de redondeo' } }
  const marca = (productName: string, grossSales: number, discounts = 0, itemsSold = 1): ItemSalesMetrics => ({
    productId: null,
    productName,
    productSku: null,
    categoryName: null,
    unit: 'c/u',
    itemsSold,
    unitsSold: itemsSold,
    grossSales,
    discounts,
    netSales: grossSales - discounts,
  })

  it('un renglón por marca y «Sin marca», con los centavos que enseña la pantalla', () => {
    const filas = [marca('Sabritas', 800, 20, 30), marca('Sin marca', 150, 10, 5)]
    const csv = csvDeVentas(filas, { itemsSold: 35, unitsSold: 35, grossSales: 950, discounts: 30, netSales: 920 }, porMarca, false)
    expect(csv).toBe(
      '\uFEFF' +
        '"Marca","Unidad","Artículos vendidos","Unidades vendidas","Ventas brutas","Descuentos"\n' +
        '"Sabritas","c/u","30","30","800.00","-20.00"\n' +
        '"Sin marca","c/u","5","5","150.00","-10.00"\n' +
        '"Total","","35","35","950.00","-30.00"',
    )
  })

  it('🔴 1.005 se ve $1.01 en pantalla y en el archivo (no «1.00» de toFixed); si los renglones no suman el total, va el ajuste', () => {
    // Dos marcas de $1.005 se ven $1.01 y $1.01; el total del servidor es 2.01. Lo que se ve suma: 1.01 + 1.01 − 0.01 = 2.01.
    const filas = [marca('Bimbo', 1.005), marca('Marinela', 1.005)]
    const totales = { itemsSold: 2, unitsSold: 2, grossSales: 2.01, discounts: 0, netSales: 2.01 }
    expect(ajusteDeRedondeo(filas, totales)).toEqual({ grossSales: -0.01, discounts: 0 })
    const lineas = csvDeVentas(filas, totales, porMarca, false).split('\n')
    expect(lineas[1]).toBe('"Bimbo","c/u","1","1","1.01","0.00"')
    expect(lineas[3]).toBe('"Ajuste de redondeo","","","","-0.01","0.00"')
    expect(lineas[4]).toBe('"Total","","2","2","2.01","0.00"')
  })

  it('🔴 los descuentos llevan el MISMO signo que la tabla (−$20.00 → «-20.00»), también su ajuste (Codex D18 #10)', () => {
    const filas = [marca('Bimbo', 10, 1.005), marca('Marinela', 10, 1.005)]
    const totales = { itemsSold: 2, unitsSold: 2, grossSales: 20, discounts: 2.01, netSales: 17.99 }
    const lineas = csvDeVentas(filas, totales, porMarca, false).split('\n')
    expect(lineas[1]).toBe('"Bimbo","c/u","1","1","10.00","-1.01"')
    // La tabla enseña los descuentos con signo menos; el ajuste (−0.01 de descuento) se enseña igual: +0.01 en esa columna.
    expect(lineas[3]).toBe('"Ajuste de redondeo","","","","0.00","0.01"')
    expect(lineas[4]).toBe('"Total","","2","2","20.00","-2.01"')
  })

  it('cuando cuadran no hay renglón de ajuste', () => {
    const filas = [marca('Bimbo', 10), marca('Marinela', 5)]
    expect(ajusteDeRedondeo(filas, { grossSales: 15, discounts: 0 })).toBeNull()
    expect(csvDeVentas(filas, { itemsSold: 2, unitsSold: 2, grossSales: 15, discounts: 0, netSales: 15 }, porMarca, false)).not.toMatch(
      /Ajuste/,
    )
  })

  it('sin `porMarca` (los demás «Mostrar por») el archivo va con los centavos de la pantalla y sin renglón de ajuste (Codex D18 r2)', () => {
    const filas = [marca('Bimbo', 1.005), marca('Marinela', 1.005)]
    const csv = csvDeVentas(
      filas,
      { itemsSold: 2, unitsSold: 2, grossSales: 2.01, discounts: 0, netSales: 2.01 },
      { ...porMarca, porMarca: undefined },
      false,
    )
    expect(csv).toContain('"Bimbo","c/u","1","1","1.01","0.00"')
    expect(csv).not.toMatch(/Ajuste/)
  })
})

describe('csvDeVentas — celdas de texto que una hoja leería como fórmula (Codex D18 #8)', () => {
  it.each(['=1+1', '+52', '-Marca', '@SUMA', '\tMarca', '\rMarca'])(
    '«%s» sale con apóstrofo delante; los importes siguen siendo números',
    nombre => {
      const lineas = csvDeVentas([{ ...filas[1], productName: nombre }], totales, encabezados, false).split('\n')
      expect(lineas[1].startsWith(`"'${nombre}"`)).toBe(true)
      expect(lineas[1]).toContain('"100.50"')
    },
  )

  it('REGRESIÓN — un nombre normal sale igual que siempre', () => {
    const lineas = csvDeVentas(filas, totales, encabezados, false).split('\n')
    expect(lineas[2].startsWith('"Pan dulce"')).toBe(true)
  })
})
