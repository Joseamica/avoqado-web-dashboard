/**
 * hz:c222f6db:D1 · Leer el Excel de clientas con su paquete. Los libros se arman aquí con `exceljs`, igual que el formato que descarga el
 * panel: lo que se prueba es lo que un Excel de verdad trae (encabezados de dos líneas, filas vacías con formato, teléfonos como número).
 */
import ExcelJS from 'exceljs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  crearFormato,
  crearFaltantes,
  enTandas,
  importCustomerRows,
  leerExcel,
  previewCustomerImport,
  type RenglonDelExcel,
} from '@/services/customerImport.service'

const post = vi.fn()
vi.mock('@/api', () => ({ default: { post: (...args: unknown[]) => post(...args) } }))
beforeEach(() => post.mockReset())

const ENCABEZADOS = [
  'Nombre(s) *',
  'Apellidos *',
  'Teléfono *\n(10 dígitos)',
  'Correo\n(si lo tienes)',
  'Paquete *\n(elige de la lista)',
  'Fecha de compra *\n(día/mes/año)',
  'Clases que le quedan\n(sólo 4, 8 y 12 clases)',
  'Vence el\n(sólo si le diste otra fecha)',
  'Notas',
]

async function aArchivo(libro: ExcelJS.Workbook): Promise<File> {
  return new File([(await libro.xlsx.writeBuffer()) as BlobPart], 'clientas.xlsx')
}

async function archivo(filas: unknown[][], { encabezados = ENCABEZADOS, hoja = 'Alumnas' } = {}): Promise<File> {
  const libro = new ExcelJS.Workbook()
  const h = libro.addWorksheet(hoja)
  h.addRow(encabezados)
  filas.forEach(f => h.addRow(f))
  return aArchivo(libro)
}

describe('leerExcel', () => {
  it('lee el formato que se entrega: encabezados de dos líneas, varias hojas y mil filas vacías con formato', async () => {
    const libro = new ExcelJS.Workbook()
    const h = libro.addWorksheet('Alumnas')
    h.addRow(ENCABEZADOS)
    h.addRow(['Ana', 'Ejemplo Uno', '5500000001', 'ana@ejemplo.com', '4X2 ILIMITADO', new Date(Date.UTC(2026, 11, 9)), null, null, ''])
    h.addRow([
      'Luisa',
      'Ejemplo Dos',
      5500000002,
      '',
      '8 CLASES',
      new Date(Date.UTC(2026, 11, 15)),
      5,
      new Date(Date.UTC(2027, 0, 31)),
      'Viaje',
    ])
    for (let f = 4; f <= 1001; f++) for (let c = 1; c <= 9; c++) h.getCell(f, c).border = { bottom: { style: 'thin' } }
    const ayuda = libro.addWorksheet('Cómo llenarlo')
    ayuda.addRow(ENCABEZADOS)
    ayuda.addRow(['Inventada', 'De Ejemplo', '5500000009'])
    libro.addWorksheet('Paquetes').addRow(['Paquete', 'Días de vigencia'])

    const { rows, unknownHeaders } = await leerExcel(await aArchivo(libro))

    expect(unknownHeaders).toEqual([])
    expect(rows).toEqual([
      {
        fila: 2,
        nombre: 'Ana',
        apellidos: 'Ejemplo Uno',
        telefono: '5500000001',
        correo: 'ana@ejemplo.com',
        paquete: '4X2 ILIMITADO',
        fechaDeCompra: '2026-12-09',
      },
      {
        fila: 3,
        nombre: 'Luisa',
        apellidos: 'Ejemplo Dos',
        telefono: '5500000002',
        paquete: '8 CLASES',
        fechaDeCompra: '2026-12-15',
        quedan: '5',
        vence: '2027-01-31',
        nota: 'Viaje',
      },
    ])
  })

  it('la fecha escrita como texto viaja tal cual: 09/12/2026 no se vuelve 12 de septiembre', async () => {
    const { rows } = await leerExcel(await archivo([['Ana', 'Uno', '5500000001', '', 'ILIMITADO', '09/12/2026']]))
    expect(rows[0].fechaDeCompra).toBe('09/12/2026')
  })

  it('un cero en «Clases que le quedan» se conserva', async () => {
    const { rows } = await leerExcel(await archivo([['Ana', 'Uno', '5500000001', '', '8 CLASES', '09/12/2026', 0]]))
    expect(rows[0].quedan).toBe('0')
  })

  it('conserva el número de renglón de Excel aunque haya filas vacías en medio', async () => {
    const { rows } = await leerExcel(await archivo([['Ana', 'Uno', '5500000001'], [], ['Eva', 'Tres', '5500000003']]))
    expect(rows.map(r => r.fila)).toEqual([2, 4])
  })

  it('avisa de las columnas que no conoce y no cuenta «Qué corregir» entre ellas', async () => {
    const { unknownHeaders } = await leerExcel(
      await archivo([['Ana', 'Uno', '5500000001', 'x', 'y']], {
        encabezados: ['Nombre(s)', 'Apellidos', 'Teléfono', 'Sucursal', 'Qué corregir'],
      }),
    )
    expect(unknownHeaders).toEqual(['Sucursal'])
  })

  it('sin columna de teléfono dice qué falta', async () => {
    await expect(leerExcel(await archivo([['Ana']], { encabezados: ['Nombre(s)'] }))).rejects.toThrow('SIN_ENCABEZADOS')
  })

  it('un archivo que no es Excel, uno vacío y uno de más de 1,000 se rechazan', async () => {
    await expect(leerExcel(new File(['hola'], 'x.xlsx'))).rejects.toThrow('NO_ES_EXCEL')
    await expect(leerExcel(await archivo([]))).rejects.toThrow('VACIO')
    const muchas = Array.from({ length: 1001 }, (_, i) => ['Ana', 'Uno', String(5500000000 + i)])
    await expect(leerExcel(await archivo(muchas))).rejects.toThrow('DEMASIADAS')
  })
})

describe('los archivos que descarga', () => {
  it('el formato vacío se puede llenar y volver a leer, con los paquetes del negocio en su lista', async () => {
    const libro = await crearFormato(['8 CLASES', 'ILIMITADO'])
    const h = libro.getWorksheet('Clientes')!
    h.getRow(2).values = ['Ana', 'Uno', '5500000001', '', '8 CLASES', '09/12/2026', 5]
    const { rows, unknownHeaders } = await leerExcel(await aArchivo(libro))
    expect(unknownHeaders).toEqual([])
    expect(rows).toEqual([
      { fila: 2, nombre: 'Ana', apellidos: 'Uno', telefono: '5500000001', paquete: '8 CLASES', fechaDeCompra: '09/12/2026', quedan: '5' },
    ])
    expect(libro.getWorksheet('Paquetes')!.getColumn(1).values.slice(2)).toEqual(['8 CLASES', 'ILIMITADO'])
    expect(h.getCell('E2').dataValidation).toMatchObject({ type: 'list', formulae: ['Paquetes!$A$2:$A$3'] })
  })

  it('«los que faltan» trae el motivo y se vuelve a subir igual', async () => {
    const renglon: RenglonDelExcel = {
      fila: 7,
      nombre: 'Ana',
      apellidos: 'Uno',
      telefono: '5500000001',
      correo: 'ana@ejemplo.com',
      paquete: '8 CLASES',
      fechaDeCompra: '2026-12-09',
      quedan: '5',
      vence: '31/01/2027',
      nota: '=HYPERLINK("x")',
    }
    const libro = await crearFaltantes([{ renglon, motivo: 'El teléfono no es válido' }])
    expect(libro.worksheets[0].getCell('J2').value).toBe('El teléfono no es válido')
    const { rows } = await leerExcel(await aArchivo(libro))
    expect(rows).toEqual([{ ...renglon, fila: 2 }])
  })
})

describe('enTandas', () => {
  const de = (persona: string, n: number) => Array.from({ length: n }, () => ({ persona }))
  it('no parte a una persona entre dos tandas', () => {
    const tandas = enTandas([...de('a', 30), ...de('b', 30), ...de('c', 10)], 50)
    expect(tandas.map(t => [...new Set(t.map(r => r.persona))])).toEqual([['a'], ['b', 'c']])
  })
  it('junta los renglones de una persona aunque vengan separados', () => {
    const tandas = enTandas([{ persona: 'a' }, { persona: 'b' }, { persona: 'a' }], 2)
    expect(tandas).toEqual([[{ persona: 'a' }, { persona: 'a' }], [{ persona: 'b' }]])
  })
})

describe('las dos llamadas', () => {
  const rows: RenglonDelExcel[] = [{ fila: 2, nombre: 'Ana', telefono: '5500000001' }]
  it('la vista previa y el guardado van a su ruta y contestan los renglones', async () => {
    post.mockResolvedValue({ data: { rows: ['ok'] } })
    await expect(previewCustomerImport('v1', rows)).resolves.toEqual(['ok'])
    await expect(importCustomerRows('v1', [{ ...rows[0], huella: 'h', aceptados: [] }])).resolves.toEqual(['ok'])
    expect(post.mock.calls.map(c => c[0])).toEqual([
      '/api/v1/dashboard/venues/v1/customers/import/preview',
      '/api/v1/dashboard/venues/v1/customers/import',
    ])
    // 200 aunque no entre nadie: sin esto, tras un corte el panel diría «Tu cambio sí llegó» (hz:dffff673:D9, Codex código r1 #1).
    expect(post.mock.calls[1][2]).toEqual({ repetible: false })
  })
})
