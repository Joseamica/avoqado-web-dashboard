/** hz:2cf27d4c:D2: lo que el panel revisa del archivo. Qué precios cambian, y si un modificador trae dos, lo dice el SERVIDOR. */
import { readFileSync } from 'node:fs'
import Papa from 'papaparse'
import { describe, expect, it, vi, afterEach } from 'vitest'
import { adivinarMapeo, exportCurrentMenu, remapData, transformCSVData, validateCSV } from '../menuImport.service'

const t = (k: string, o?: Record<string, unknown>) => [k.replace('validation.fila.', ''), ...Object.values(o ?? {})].join('·')
const base = { name: 'Latte', sku: 'LAT', price: '60', category: 'Bebidas' }
type Fila = Record<string, string>
const leer = (filas: Fila[]) => remapData(filas, adivinarMapeo(Object.keys(Object.assign({}, ...filas))))
const errores = (...filas: Fila[]) => validateCSV(leer(filas.map((f, i) => ({ ...base, sku: `S${i}`, ...f }))), t as never).errors
const grupo = (nombre: string, extras: string) => ({ modifier_groups: `${nombre}:optional:false:0:1`, modifiers: `${nombre}>${extras}` })

describe('un archivo que se contradice no entra', () => {
  it('un modificador con dos precios no se detiene aquí: dos grupos del negocio pueden llamarse igual, y sólo el SERVIDOR sabe cuál usa cada producto', () => {
    expect(errores(grupo('Tamaño', 'Mediano:20'), grupo('Tamaño', 'Mediano:15'))).toEqual([])
  })

  it('🔴 una fila con grupos y sin sus modificadores, o al revés, no los tira callado', () => {
    const { modifier_groups, modifiers } = grupo('Tamaño', 'Mediano:20')
    expect(errores({ modifier_groups, modifiers: ' ' })).toEqual(['grupoSinPareja·2·Tamaño'])
    expect(errores({ modifier_groups: '', modifiers })).toEqual(['grupoSinPareja·2·Tamaño'])
    expect(errores({ modifier_groups: '', modifiers: '' })).toEqual([])
  })

  it('🔴 una fila más corta que las demás, sin la celda de sus modificadores, también se dice', () => {
    expect(errores(grupo('Tamaño', 'Mediano:20'), { modifier_groups: 'Leche:optional:false:0:1' })).toEqual(['grupoSinPareja·3·Leche'])
  })

  it('🔴 con una sola de las dos columnas no entra: «Reemplazar» apagaría los modificadores (Codex r2 #4)', () => {
    const { modifier_groups, modifiers } = grupo('Tamaño', 'Mediano:20')
    expect(errores({ modifier_groups }, { modifier_groups })).toEqual(['validation.unaColumna'])
    expect(errores({ modifiers })).toEqual(['validation.unaColumna'])
    expect(errores({ modifiers: '' })).toEqual(['validation.unaColumna']) // vacía también los apaga (Codex r3 #5)
    expect(errores({})).toEqual([])
  })

  it('🔴 si falta el nombre del grupo en los modificadores, no se come el primero', () => {
    expect(errores({ modifier_groups: 'Tamaño:optional:false:0:1', modifiers: 'Chico:0>Mediano:20' })).toEqual([
      'grupoSinPareja·2·Tamaño',
      'grupoSinPareja·2·Chico:0',
    ])
  })

  it('el mismo grupo dos veces en una fila tampoco entra', () => {
    const { modifier_groups, modifiers } = grupo('Tamaño', 'Mediano:20')
    expect(errores({ modifier_groups: `${modifier_groups}|${modifier_groups}`, modifiers: `${modifiers}|${modifiers}` })).toEqual([
      'grupoRepetido·2·Tamaño',
    ])
  })

  it('🔴 el mismo grupo dos veces en la columna de los modificadores tampoco: ganaba el primero, callado (Codex r1 #1)', () => {
    const modifier_groups = 'Tamaño:optional:false:0:1'
    expect(errores({ modifier_groups, modifiers: 'Tamaño>Mediano:20|Tamaño>Mediano:15' })).toEqual(['grupoRepetido·2·Tamaño'])
  })

  it('🔴 un grupo sin ningún modificador se dice: «Reemplazar» apagaría los que tiene (Codex r1 #2)', () => {
    expect(errores({ modifier_groups: 'Tamaño:optional:false:0:1', modifiers: 'Tamaño>' })).toEqual(['grupoVacio·2·Tamaño'])
  })

  it('🔴 «Tamaño» y «tamaño» son dos grupos del negocio: su archivo entra, cada uno con los suyos (Codex r1 #4)', () => {
    const fila = {
      modifier_groups: 'Tamaño:optional:false:0:1|tamaño:optional:false:0:1',
      modifiers: 'Tamaño>Mediano:15|tamaño>Grande:20',
    }
    expect(errores(fila)).toEqual([])
    expect(transformCSVData(leer([{ ...base, ...fila }]))[0].products[0].modifierGroups?.map(g => g.modifiers[0].name)).toEqual([
      'Mediano',
      'Grande',
    ])
  })
})

it('🔴 cada grupo toma los modificadores de su nombre, aunque vengan en otro orden', () => {
  const [categoria] = transformCSVData(
    leer([
      {
        ...base,
        modifier_groups: 'Leche:optional:false:0:1|Tamaño:required:false:1:1',
        modifiers: 'Tamaño>Grande:20|Leche>Avena:10',
      },
    ]),
  )
  expect(categoria.products[0].modifierGroups?.map(g => [g.name, g.modifiers])).toEqual([
    ['Leche', [{ name: 'Avena', price: 10 }]],
    ['Tamaño', [{ name: 'Grande', price: 20 }]],
  ])
})

it('🔴 nuestra plantilla se puede importar: ningún extra trae dos precios', () => {
  const { data } = Papa.parse<Fila>(readFileSync('public/templates/menu-template-advanced.csv', 'utf8'), {
    header: true,
    skipEmptyLines: true,
  })
  expect(data.length).toBeGreaterThan(5)
  expect(validateCSV(leer(data), t as never).errors).toEqual([])
  const grupos = transformCSVData(leer(data)).flatMap(c => c.products.flatMap(p => p.modifierGroups ?? []))
  const extras = grupos.flatMap(g => g.modifiers.map(m => ({ extra: `${g.name} · ${m.name}`, precio: m.price })))
  expect(extras.length).toBeGreaterThan(5)
  expect(extras.filter(e => extras.some(o => o.extra === e.extra && o.precio !== e.precio))).toEqual([])
})

describe('exportar', () => {
  afterEach(() => vi.unstubAllGlobals())

  type Extra = { name: string; price: number; active?: boolean; maxQuantity?: number | null; durationMin?: number | null }
  const exportar = async (...grupos: Array<{ name: string; modifiers: Extra[]; [regla: string]: unknown }>) => {
    const partes: string[] = []
    vi.stubGlobal(
      'Blob',
      class {
        constructor(p: string[]) {
          partes.push(...p)
        }
      },
    )
    vi.stubGlobal('URL', { createObjectURL: () => 'blob:x', revokeObjectURL: () => undefined })
    const reglas = { required: false, allowMultiple: false, minSelections: 0, maxSelections: 1 }
    const g = grupos.map((x, i) => ({ id: `g${i}`, ...reglas, ...x }))
    const p = { id: 'p1', name: 'Latte', sku: 'LAT', price: 60, categoryId: 'c1', modifierGroups: g.map(x => ({ groupId: x.id })) }
    await exportCurrentMenu('v1', [{ id: 'c1', name: 'Bebidas' }], [p], g, 'advanced')
    return Papa.parse<Fila>(partes.join(''), { header: true }).data[0]
  }

  it('🔴 un modificador archivado no sale en el archivo: al subirlo, volvía a la venta', async () => {
    const archivado = { name: 'Mediano', price: 12, active: false }
    const fila = await exportar(
      { name: 'Tamaño', modifiers: [archivado, { name: 'Mediano', price: 15 }] },
      { name: 'Leche', modifiers: [archivado] }, // no ofrece nada: no va, o el archivo no volvería a entrar
    )
    expect(fila.modifiers).toBe('Tamaño>Mediano:15.00')
    expect(errores(fila)).toEqual([])
  })

  it('🔴 los nombres con «>», «|» o que dicen «&gt;» regresan iguales, y un «&» normal se lee normal en el archivo (Codex r2 #3)', async () => {
    const nombres = ['Porción > 200 g', 'Leche | Avena', 'Dice &gt; así', 'Queso & jamón', 'Extra: 2']
    const fila = await exportar({ name: 'A &amp; B > C', modifiers: nombres.map(name => ({ name, price: 5 })) })
    expect(fila.modifiers).toContain('Queso & jamón:5.00')
    const [g] = transformCSVData(leer([fila]))[0].products[0].modifierGroups!
    expect([g.name, ...g.modifiers.map(m => m.name)]).toEqual(['A &amp; B > C', ...nombres])
  })

  // hz:e8fc64b1:D9
  it('🔴 «se puede repetir» y el tope de cada opción van en el archivo y regresan iguales', async () => {
    const rellenos = { required: true, allowMultiple: true, minSelections: 2, maxSelections: null, allowRepeat: true }
    const fila = await exportar(
      {
        name: 'Rellenos: tres',
        ...rellenos,
        modifiers: [
          { name: 'Papa', price: 0, maxQuantity: 2 },
          { name: 'Extra: x2', price: 5 },
        ],
      },
      { name: 'Leche', modifiers: [{ name: 'Avena', price: 15, maxQuantity: 3 }] }, // no se repite: su tope no cuenta
    )
    expect(fila.modifier_groups).toBe('Rellenos: tres:required:true:2::repeat|Leche:optional:false:0:1')
    expect(fila.modifiers).toBe('Rellenos: tres>Papa:0.00:x2>Extra: x2:5.00|Leche>Avena:15.00')
    expect(errores(fila)).toEqual([])
    expect(transformCSVData(leer([fila]))[0].products[0].modifierGroups).toEqual([
      {
        name: 'Rellenos: tres',
        ...rellenos,
        modifiers: [
          { name: 'Papa', price: 0, maxQuantity: 2 },
          { name: 'Extra: x2', price: 5, maxQuantity: null }, // el archivo sí lo dice: sin tope
        ],
      },
      // Sin la marca no se manda nada: un archivo de antes no le quita «se puede repetir» a un grupo que ya lo tiene.
      {
        name: 'Leche',
        required: false,
        allowMultiple: false,
        minSelections: 0,
        maxSelections: 1,
        modifiers: [{ name: 'Avena', price: 15 }],
      },
    ])
  })

  // hz:15ec4b14:D16
  it('🔴 los minutos que suma cada extra van en el archivo y regresan iguales: sin ellos, la cita se agendaba más corta', async () => {
    const fila = await exportar(
      {
        name: 'Largo',
        modifiers: [
          { name: 'Extra: 5min', price: 50, durationMin: 15 },
          { name: 'Normal', price: 0, durationMin: null },
        ],
      },
      {
        name: 'Adornos',
        allowMultiple: true,
        maxSelections: 5,
        allowRepeat: true,
        modifiers: [{ name: 'Piedra', price: 5, maxQuantity: 3, durationMin: 2 }],
      },
    )
    expect(fila.modifiers).toBe('Largo>Extra: 5min:50.00:15min>Normal:0.00|Adornos>Piedra:5.00:x3:2min')
    expect(errores(fila)).toEqual([])
    expect(transformCSVData(leer([fila]))[0].products[0].modifierGroups!.map(g => g.modifiers)).toEqual([
      [
        { name: 'Extra: 5min', price: 50, durationMin: 15 },
        { name: 'Normal', price: 0 },
      ], // sin decirlo no se manda nada
      [{ name: 'Piedra', price: 5, maxQuantity: 3, durationMin: 2 }],
    ])
  })
  it('🔴 un máximo de 0 no se vuelve «sin máximo», y un nombre con salto de línea no pierde su tope (Codex r1 #4 y #5)', async () => {
    const reglas = { allowMultiple: true, maxSelections: 0, allowRepeat: true }
    const fila = await exportar({ name: 'Extras', ...reglas, modifiers: [{ name: 'Mango\npicante', price: 5, maxQuantity: 2 }] })
    expect(errores(fila)).toEqual([])
    expect(transformCSVData(leer([fila]))[0].products[0].modifierGroups).toMatchObject([
      { maxSelections: 0, modifiers: [{ name: 'Mango\npicante', price: 5, maxQuantity: 2 }] },
    ])
  })
})

it('🔴 un tope en un grupo que no se puede repetir, o fuera de 1 a 99, se dice en vez de ignorarse (hz:e8fc64b1:D9)', () => {
  const conTope = (reglas: string, tope: string) =>
    errores({ modifier_groups: `Rellenos:${reglas}`, modifiers: `Rellenos>Papa:0.00:${tope}` })
  expect(conTope('required:true:2:3', 'x2')).toEqual(['topeSinRepetir·2·Rellenos·Papa·x2'])
  expect(conTope('required:true:2:3:repeat', 'x2')).toEqual([])
  expect(conTope('required:true:2:3:repeat', 'x0')).toEqual(['modificador·2·Papa:0.00·x0'])
  expect(conTope('required:true:2:3:repeat', 'x100')).toEqual(['modificador·2·Papa:0.00·x100'])
})

it('🔴 unos minutos que no se pueden guardar se dicen en vez de ignorarse (hz:15ec4b14:D16)', () => {
  const con = (minutos: string) => errores({ modifier_groups: 'Largo:optional:false:0:1', modifiers: `Largo>Extra:50.00:${minutos}` })
  expect(con('15min')).toEqual([])
  expect(con(' 480 min ')).toEqual([])
  expect(con('0min')).toEqual(['modificador·2·Extra:50.00·0min'])
  expect(con('481min')).toEqual(['modificador·2·Extra:50.00·481min'])
})
