/** hz:eebc2dd4:D1 — el Excel del contador: junta las páginas sin perder ni repetir, y sus sumas son las del servidor. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Worksheet } from 'exceljs'
import es from '@/locales/es/cfdi.json'
import tender from '@/locales/es/tenderTypes.json'
import type { PaginaDelContador, VentaDelMes } from '@/services/cfdi.service'

const m = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('@/services/cfdi.service', () => ({ default: { getParaElContador: m.get } }))
import { juntarPaginas, libroDelContador, traerArchivoDelContador } from '../archivoDelContador'

const traductor = (dic: object) => (key: string, o?: Record<string, unknown>) => {
  const raw = key.split('.').reduce<any>((d, k) => d?.[k], dic)
  if (typeof raw !== 'string') return (o?.defaultValue as string) ?? key
  return raw.replace(/\{\{(\w+)\}\}/g, (_: string, k: string) => String(o?.[k] ?? ''))
}
const venta = (x: Partial<VentaDelMes>): VentaDelMes => ({
  orderId: 'o1',
  folio: 'ORD-0000001234',
  fecha: '2026-12-15T18:00:00.000Z',
  forma: '01',
  formas: [{ forma: '01', cents: 11600 }],
  cobradoCents: 11600,
  devueltoCents: 0,
  estado: 'FALTA',
  iva: [{ tasa: 'IVA_16', baseCents: 10000, ivaCents: 1600, totalCents: 11600 }],
  ...x,
})
const IVA16 = { baseCents: 10000, ivaCents: 1600, totalCents: 11600 }
const pagina = (x: Partial<PaginaDelContador> = {}): PaginaDelContador => ({
  mes: '2026-12',
  desde: '2026-12-01T06:00:00.000Z',
  hasta: '2027-01-01T06:00:00.000Z',
  corte: '2027-01-02T18:00:00.000Z',
  zona: 'America/Mexico_City',
  rfc: 'AAA010101AAA',
  razonSocial: 'Razón',
  sucursal: 'Centro',
  variosRfc: false,
  total: null,
  porAdelantado: null,
  ventas: [venta({})],
  resumen: [
    {
      forma: '01',
      ventas: 1,
      faltan: 1,
      cobradoCents: 11600,
      facturadoCents: 0,
      faltaCents: 11600,
      revisarCents: 0,
      iva: { IVA_16: IVA16 },
    },
  ],
  devueltas: { ventas: 0, cents: 0 },
  tarjetasDeRegalo: { ventas: 0, cents: 0 },
  productos: [{ nombre: 'Té', tasa: 'IVA_16', cantidad: 2, totalCents: 11600 }],
  siguiente: null,
  ...x,
})
const dos = () => [
  pagina({ total: 3, siguiente: 'o1', porAdelantado: { paquetesCents: 50000, depositosCents: 0, otrasMonedas: false } }),
  pagina({
    ventas: [
      venta({ orderId: 'o2', folio: '=1+1', fecha: '2026-12-02T18:00:00.000Z' }),
      venta({
        orderId: 'o3',
        forma: '04',
        formas: [
          { forma: '04', cents: 6000 },
          { forma: '01', cents: 4000 },
        ],
        cobradoCents: 10000,
        devueltoCents: 3000,
        estado: 'REVISAR',
        iva: [],
        motivo: 'Se devolvió una parte.',
      }),
    ],
    resumen: [
      {
        forma: '04',
        ventas: 1,
        faltan: 0,
        cobradoCents: 10000,
        facturadoCents: 0,
        faltaCents: 0,
        revisarCents: 10000,
        iva: {},
      },
      {
        forma: '01',
        ventas: 1,
        faltan: 1,
        cobradoCents: 12000,
        facturadoCents: 0,
        faltaCents: 12000,
        revisarCents: 0,
        iva: { IVA_16: IVA16, IVA_0: { baseCents: 400, ivaCents: 0, totalCents: 400 } },
      },
    ],
    devueltas: { ventas: 1, cents: 500 },
    productos: [
      { nombre: 'Té', tasa: 'IVA_16', cantidad: 1, totalCents: 11600 },
      { nombre: null, tasa: 'IVA_0', cantidad: 0, totalCents: 400 },
    ],
  }),
]
const filas = (h?: Worksheet) => {
  const r: unknown[][] = []
  h?.eachRow(f => r.push((f.values as unknown[]).slice(1)))
  return r
}
const libro = (a: ReturnType<typeof juntarPaginas>) => libroDelContador(a, traductor(es), traductor(tender), 'es')

beforeEach(() => m.get.mockReset())

describe('juntarPaginas', () => {
  it('suma por forma, tasa y producto, y ordena las ventas por fecha', () => {
    const a = juntarPaginas(dos())
    expect(a.ventas.map(v => v.orderId)).toEqual(['o2', 'o1', 'o3'])
    expect(a.resumen).toEqual([
      {
        forma: '01',
        ventas: 2,
        faltan: 2,
        cobradoCents: 23600,
        facturadoCents: 0,
        faltaCents: 23600,
        revisarCents: 0,
        iva: { IVA_16: { baseCents: 20000, ivaCents: 3200, totalCents: 23200 }, IVA_0: { baseCents: 400, ivaCents: 0, totalCents: 400 } },
      },
      expect.objectContaining({ forma: '04', revisarCents: 10000, iva: {} }),
    ])
    expect(a.productos[0]).toEqual({ nombre: 'Té', tasa: 'IVA_16', cantidad: 3, totalCents: 23200 })
    expect(a).toMatchObject({ total: 3, devueltas: { ventas: 1, cents: 500 }, porAdelantado: { paquetesCents: 50000 } })
  })
})

describe('traerArchivoDelContador', () => {
  it('pide todas las páginas con el mismo corte y dice cuántas lleva', async () => {
    const [p1, p2] = dos()
    m.get.mockResolvedValueOnce(p1).mockResolvedValueOnce(p2)
    const onAvance = vi.fn()
    const a = await traerArchivoDelContador('v1', 'e1', '2026-12', { onAvance })
    expect(m.get.mock.calls.map(c => c[2])).toEqual([{ mes: '2026-12' }, { mes: '2026-12', corte: p1.corte, cursor: 'o1' }])
    expect(onAvance).toHaveBeenCalledWith(1, 3)
    expect(a.ventas).toHaveLength(3)
  })

  it('si una página falla, no hay archivo a medias', async () => {
    m.get.mockResolvedValueOnce(dos()[0]).mockRejectedValueOnce(new Error('red'))
    await expect(traerArchivoDelContador('v1', 'e1', '2026-12')).rejects.toThrow('red')
  })
})

describe('libroDelContador', () => {
  it('Resumen: por forma con su nombre del SAT, sólo las tasas que hubo, y un total que cuadra', async () => {
    const l = await libro(juntarPaginas(dos()))
    expect(l.worksheets.map(h => h.name)).toEqual(['Resumen', 'Ventas', 'Productos', 'Por revisar'])
    const r = filas(l.getWorksheet('Resumen'))
    expect(r[0]).toEqual(['Ventas de Diciembre 2026 para la factura global'])
    const i = r.findIndex(f => f[0] === 'Forma de pago')
    expect(r[i]).toEqual([
      'Forma de pago',
      'Ventas',
      'Cobrado',
      'Ya facturado',
      'Por revisar',
      'Ventas sin factura',
      'Falta facturar',
      'Base 16 %',
      'IVA 16 %',
      'Tasa 0 %',
    ])
    expect(r.slice(i + 1, i + 4)).toEqual([
      ['01 Efectivo', 2, 236, 0, 0, 2, 236, 200, 32, 4],
      ['04 Tarjeta de crédito', 1, 100, 0, 100, 0, 0, 0, 0, 0],
      ['Total', 3, 336, 0, 100, 2, 236, 200, 32, 4],
    ])
    expect(r).toContainEqual(['Devueltas completas (no se facturan)', 1, 5])
    expect(r).toContainEqual(['Paquetes cobrados en línea (no incluidos)', '', 500])
    expect(r.flat()).not.toContain(es.paraElContador.archivo.mesEnCurso)
  })

  it('Ventas y Por revisar: ticket, cómo se pagó, su IVA y el motivo; un nombre con «=» no se vuelve fórmula', async () => {
    const l = await libro(juntarPaginas(dos()))
    const ventas = filas(l.getWorksheet('Ventas'))
    expect(ventas[1][1]).toBe('=1+1')
    expect(ventas[2]).toEqual([
      '001234',
      'ORD-0000001234',
      '2026-12-15 12:00',
      '01 Efectivo',
      '',
      'Falta facturar',
      '',
      116,
      '',
      116,
      100,
      16,
      0,
    ])
    // Lo devuelto se ve en cada venta: la factura de una con devolución puede ser por menos de lo cobrado.
    expect(ventas[0].slice(7, 9)).toEqual(['Cobrado', 'Devuelto'])
    expect(ventas[3].slice(3, 9)).toEqual([
      '04 Tarjeta de crédito',
      '04 Tarjeta de crédito $60.00 + 01 Efectivo $40.00',
      'Por revisar',
      '',
      100,
      30,
    ])
    expect(filas(l.getWorksheet('Por revisar'))[1].slice(5)).toEqual([100, 30, 'Se devolvió una parte.'])
    expect(filas(l.getWorksheet('Productos')).slice(1)).toEqual([
      ['Té', '16 %', 3, 232],
      ['Sin desglose de productos', 'Tasa 0 %', '', 4],
    ])
  })

  it('toda forma de pago del SAT sale con nombre, también las que no están en Tipos de pago', async () => {
    const [r] = pagina().resumen
    const l = await libro(
      juntarPaginas([
        pagina({
          resumen: [
            { ...r, forma: '17' },
            { ...r, forma: '99' },
          ],
        }),
      ]),
    )
    const nombres = filas(l.getWorksheet('Resumen')).map(f => f[0])
    expect(nombres).toEqual(expect.arrayContaining(['17 Compensación', '99 Por definir']))
  })

  it('dice qué hacer si después se factura una de estas ventas, y qué es «Ya facturado»', async () => {
    const r = filas((await libro(juntarPaginas([pagina()]))).getWorksheet('Resumen')).flat()
    const { despues, facturado } = es.paraElContador.archivo.notas
    expect(r).toEqual(expect.arrayContaining([despues, facturado]))
  })

  it('las cantidades por peso no arrastran basura decimal', async () => {
    const p = { nombre: 'Queso', tasa: 'IVA_0' as const, totalCents: 100 }
    const a = juntarPaginas([pagina({ productos: [{ ...p, cantidad: 0.1 }] }), pagina({ productos: [{ ...p, cantidad: 0.2 }] })])
    expect(filas((await libro(a)).getWorksheet('Productos'))[1][2]).toBe(0.3)
  })

  it('un mes sin terminar lo dice arriba; sin nada por revisar no hay hoja', async () => {
    const l = await libro(juntarPaginas([pagina({ corte: '2026-12-20T18:00:00.000Z' })]))
    expect(filas(l.getWorksheet('Resumen')).flat()).toContain(es.paraElContador.archivo.mesEnCurso)
    expect(l.getWorksheet('Por revisar')).toBeUndefined()
  })
})
