// Qué se ofrece en la ficha: la tabla de versiones renglón por renglón y la de situaciones. Los textos son los de es/.
import { describe, expect, it } from 'vitest'
import workOrders from '@/locales/es/workOrders.json'
import type { CotizacionVista, FichaVista } from '@/types/workOrder'
import { fichaConDinero, fichaReal } from './__fixtures__/fichaConDinero'
import { accionesDe, estadoDe, fueLaNuestra, type Accion } from './acciones'

const version = (number: number, mas: Partial<CotizacionVista> = {}) => ({ number, expired: false, ...mas }) as CotizacionVista
const VENCIDA = { expired: true }
/** Aprobada, mandada y borrador, como en la tabla; 0 = no hay. */
function encargo(aprobada: number, mandada: number, borrador: number, mas: Partial<FichaVista> = {}): FichaVista {
  return {
    status: aprobada ? 'ACCEPTED' : 'QUOTED',
    link: aprobada || mandada ? 'https://pay.example.test/encargo/abc' : null,
    agreed: aprobada ? version(aprobada) : null,
    pending: mandada ? version(mandada) : null,
    draft: borrador ? version(borrador) : null,
    items: aprobada ? [{ id: 'i1', title: 'Mesa', stageId: 's1', ready: false }] : [],
    ...mas,
  } as FichaVista
}
const puede = () => true
const texto = (a: Accion | undefined) => a && workOrders.detail.actions[a.texto]
const textos = (ficha: FichaVista) => accionesDe(ficha, puede).map(texto)
const de = <T extends Accion['tipo']>(ficha: FichaVista, tipo: T) =>
  accionesDe(ficha, puede).find((a): a is Extract<Accion, { tipo: T }> => a.tipo === tipo)

describe('accionesDe · la tabla de versiones', () => {
  // aprobada, mandada, borrador → fuerte, qué manda (o nada: sólo abre WhatsApp), qué aprueba, cómo dice «Quitar», qué se va, qué queda
  it.each([
    [0, 0, 1, 'Mandar cotización', 1, 1, undefined, undefined, undefined],
    [0, 1, 0, 'Mandar otra vez', undefined, 1, undefined, undefined, undefined],
    [0, 1, 2, 'Mandar la nueva', 2, 2, 'Quitar borrador', [2], 1],
    [1, 0, 0, 'Mandar liga', undefined, undefined, undefined, undefined, undefined],
    [1, 0, 2, 'Mandar el cambio', 2, 2, 'Quitar el cambio', [2], 1],
    [1, 2, 0, 'Mandar otra vez', undefined, 2, 'Quitar el cambio', [2], 1],
    [1, 2, 3, 'Mandar la nueva', 3, 3, 'Quitar el cambio', [2, 3], 1],
  ])('aprobada %i · mandada %i · borrador %i → «%s»', (aprobada, mandada, borrador, fuerte, manda, aprueba, quitar, seVan, queda) => {
    const ficha = encargo(aprobada, mandada, borrador)
    const [primera] = accionesDe(ficha, puede)
    expect(texto(primera)).toBe(fuerte)
    expect(primera.tipo).toBe(manda ? 'send' : 'share')
    expect(de(ficha, 'send')?.version).toBe(manda)
    expect(de(ficha, 'approve')?.version).toBe(aprueba)
    const quita = de(ficha, 'discard')
    expect(texto(quita)).toBe(quitar)
    expect(quita?.quita).toEqual(seVan)
    expect(quita?.queda).toBe(queda)
  })
})

describe('accionesDe · las situaciones', () => {
  it('cotizada: se edita y se cancela; otra liga, sólo si ya se mandó', () => {
    expect(textos(encargo(0, 0, 1))).toEqual(['Mandar cotización', 'Aprobar por el cliente', 'Editar', 'Cancelar encargo'])
    expect(textos(encargo(0, 1, 0))).toEqual(['Mandar otra vez', 'Aprobar por el cliente', 'Editar', 'Hacer otra liga', 'Cancelar encargo'])
  })

  it('aprobada sin cambio: con una pieza pendiente, «Mandar liga»; con todas listas, «Avisar que está listo»; en las dos se cambia la fecha', () => {
    const lista = (ready: boolean) => ({ id: `i${ready}`, title: 'Mesa', stageId: null, ready })
    expect(textos(encargo(1, 0, 0, { items: [lista(true), lista(false)] }))).toEqual([
      'Mandar liga',
      'Cambiar fecha',
      'Editar',
      'Hacer otra liga',
      'Cancelar encargo',
    ])
    expect(textos(encargo(1, 0, 0, { items: [lista(true), lista(true)] }))[0]).toBe('Avisar que está listo')
    expect(textos(encargo(1, 0, 0, { items: [lista(true)] }))).toContain('Cambiar fecha')
    expect(textos(encargo(1, 0, 0, { items: [] }))[0]).toBe('Mandar liga')
  })

  it.each([
    [1, 0, 2],
    [1, 2, 0],
    [1, 2, 3],
  ])('con un cambio pendiente (%i · %i · %i) la fecha no se mueve aparte ni se avisa que está listo', (a, m, b) => {
    const ficha = encargo(a, m, b, { items: [{ id: 'i1', title: 'Mesa', stageId: null, ready: true }] })
    expect(textos(ficha)).not.toContain('Cambiar fecha')
    expect(textos(ficha)).not.toContain('Avisar que está listo')
  })

  it.each([
    [0, 1],
    [1, 2],
  ])('mandada y vencida (aprobada %i · mandada %i): «Renovar», y todavía se puede aprobar por el cliente', (aprobada, mandada) => {
    const ficha = encargo(aprobada, mandada, 0, { pending: version(mandada, VENCIDA) })
    expect(textos(ficha)[0]).toBe('Renovar')
    expect(textos(ficha)).not.toContain('Mandar otra vez')
    expect(de(ficha, 'approve')?.version).toBe(mandada)
  })

  it('mandada y vencida con un borrador vigente: «Renovar», y la nueva se puede mandar desde aquí', () => {
    const ficha = encargo(0, 1, 2, { pending: version(1, VENCIDA) })
    expect(textos(ficha).slice(0, 2)).toEqual(['Renovar', 'Mandar la nueva'])
  })

  it.each([
    [0, 0, 1],
    [0, 1, 2],
    [1, 0, 2],
  ])('un borrador ya vencido (%i · %i · %i) no se ofrece mandar: el SERVIDOR lo rechazaría', (a, m, b) => {
    const ficha = encargo(a, m, b, { draft: version(b, VENCIDA) })
    expect(textos(ficha)[0]).toBe('Renovar')
    expect(de(ficha, 'send')).toBeUndefined()
  })

  it.each(['CANCELLED', 'DELIVERED'] as const)('%s: ninguna', status => {
    expect(accionesDe(encargo(1, 2, 3, { status }), puede)).toEqual([])
  })

  it('sin `work-orders:manage`: ninguna, aunque pueda todo lo demás', () => {
    for (const ficha of [encargo(0, 0, 1), encargo(1, 2, 3), encargo(1, 0, 0)])
      expect(accionesDe(ficha, p => p !== 'work-orders:manage')).toEqual([])
  })

  it('qué mensaje lleva la liga: la cotización por aprobar, el cambio a lo aprobado, el encargo aprobado o el aviso de que está listo', () => {
    const lista = [{ id: 'i1', title: 'Mesa', stageId: null, ready: true }]
    expect(de(encargo(0, 1, 0), 'share')?.mensaje).toBe('quote')
    expect(de(encargo(1, 2, 0), 'share')?.mensaje).toBe('change')
    expect(de(encargo(1, 0, 0), 'share')?.mensaje).toBe('order')
    expect(de(encargo(1, 0, 0, { items: lista }), 'share')?.mensaje).toBe('ready')
  })
})

describe('accionesDe · con dinero', () => {
  const {
    sinCuenta,
    conDosAbonos,
    listoYPagado,
    listoYDebe,
    entregadoQueDebe,
    entregadoYPagado,
    enLaTerminal,
    canceladoConAlgo,
    porAprobar,
  } = fichaConDinero
  const sin = (ficha: FichaVista, ...fuera: NonNullable<FichaVista['actions']>) => ({
    ...ficha,
    actions: ficha.actions!.filter(a => !fuera.includes(a)),
  })
  const quien = (ficha: FichaVista, ...permisos: string[]) => accionesDe(ficha, p => permisos.includes(p.replace('work-orders:', '')))
  const CAMBIO = version(2)
  const dicen = (acciones: Accion[]) => acciones.map(texto)
  const ultima = (acciones: Accion[]) => acciones[acciones.length - 1]
  /** Como la contesta el SERVIDOR con un cambio sin aprobar: no se entrega. */
  const conCambio = (ficha: FichaVista, mas: Partial<FichaVista>) => ({ ...sin(ficha, 'DELIVER', 'DELIVER_OWING'), ...mas })

  it.each<[string, string, string, FichaVista]>([
    ['aprobado y debe', 'Anotar abono', 'Mandar otra vez', sinCuenta],
    ['aprobado, con abonos y debe', 'Anotar abono', 'Mandar otra vez', conDosAbonos],
    ['listo y pagado', 'Entregar', 'Mandar otra vez', listoYPagado],
    ['listo y debe', 'Cobrar con la terminal', 'Mandar otra vez', listoYDebe],
    ['listo y debe, sin terminal que sirva', 'Anotar abono', 'Mandar otra vez', sin(listoYDebe, 'TERMINAL')],
    ['entregado y debe', 'Anotar abono', 'Anotar abono', entregadoQueDebe],
    ['aprobado sin terminar y ya pagado', 'Mandar liga', 'Mandar otra vez', { ...listoYPagado, items: conDosAbonos.items }],
  ])('%s → «%s»; con un cambio mandado, «%s»', (_, fuerte, conAlgoPorAprobar, ficha) => {
    expect(textos(ficha)[0]).toBe(fuerte)
    expect(textos(conCambio(ficha, { pending: CAMBIO }))[0]).toBe(conAlgoPorAprobar)
    expect(textos(conCambio(ficha, { draft: CAMBIO }))[0]).toBe(conAlgoPorAprobar === 'Anotar abono' ? 'Anotar abono' : 'Mandar el cambio')
  })

  it('todo lo que se puede, en su orden: lo que sigue primero y «Cancelar» siempre al final', () => {
    expect(textos(conDosAbonos)).toEqual([
      'Anotar abono',
      'Cobrar con la terminal',
      'Mandar liga',
      'Cambiar fecha',
      'Entregar',
      'Editar',
      'Hacer otra liga',
      'Perdonar lo que falta',
      'Cancelar encargo',
    ])
    expect(textos(listoYDebe).slice(0, 4)).toEqual(['Cobrar con la terminal', 'Anotar abono', 'Entregar', 'Avisar que está listo'])
    expect(textos(listoYPagado).slice(0, 2)).toEqual(['Entregar', 'Avisar que está listo'])
    expect(textos(conCambio(conDosAbonos, { pending: CAMBIO }))).toEqual([
      'Mandar otra vez',
      'Aprobar por el cliente',
      'Anotar abono',
      'Cobrar con la terminal',
      'Editar',
      'Hacer otra liga',
      'Quitar el cambio',
      'Perdonar lo que falta',
      'Cancelar encargo',
    ])
    expect(textos(entregadoQueDebe)).toEqual(['Anotar abono', 'Deshacer entrega', 'Perdonar lo que falta'])
    expect(textos(entregadoYPagado)).toEqual(['Deshacer entrega'])
    expect(textos(canceladoConAlgo)).toEqual([])
  })

  it('lo recibido antes, si todavía no hay nada: después de lo de dinero y antes de «Cancelar»; con algo, se corrige en su renglón', () => {
    const antes = { tipo: 'money', accion: 'RECEIVED_BEFORE', texto: 'receivedBefore' }
    expect(accionesDe(sinCuenta, puede).slice(-3)).toEqual([
      { tipo: 'money', accion: 'FORGIVE', texto: 'forgive' },
      antes,
      { tipo: 'cancel', texto: 'cancel' },
    ])
    expect(accionesDe({ ...porAprobar, receivedBefore: undefined }, puede).slice(-2)).toEqual([antes, { tipo: 'cancel', texto: 'cancel' }])
    expect(dicen(quien(sinCuenta, 'read', 'manage', 'collect')).slice(-2)).toEqual(['Recibido antes de usar Avoqado', 'Cancelar encargo'])
    expect(textos(porAprobar)).not.toContain('Recibido antes de usar Avoqado')
    expect(textos(sin(sinCuenta, 'RECEIVED_BEFORE'))).not.toContain('Recibido antes de usar Avoqado')
  })

  it('«Factura de tu contador»: después de todo lo demás y antes de «Cancelar»', () => {
    const marcable = {
      ...conDosAbonos,
      money: { ...conDosAbonos.money, accounts: [{ ...conDosAbonos.money.accounts[0], canMarkInvoiced: true }] },
    }
    expect(textos(marcable)).toEqual([...textos(conDosAbonos).slice(0, -1), 'Factura de tu contador', 'Cancelar encargo'])
    const sinFacturacion = [{ ...conDosAbonos.money.accounts[0], canMarkInvoiced: false, invoicedOutsideAt: null }]
    expect(textos({ ...conDosAbonos, money: { ...conDosAbonos.money, accounts: sinFacturacion } })).toEqual(textos(conDosAbonos))
  })

  it('todo lo que ofrece el SERVIDOR sale, también con un cambio pendiente', () => {
    for (const ficha of [conDosAbonos, listoYPagado, listoYDebe, fichaReal])
      for (const cambio of [{}, { pending: CAMBIO }, { draft: CAMBIO }]) {
        const acciones = accionesDe({ ...ficha, ...cambio }, puede).flatMap(a => (a.tipo === 'money' ? [a.accion as string] : []))
        expect(acciones.sort()).toEqual([...ficha.actions!].sort())
      }
  })

  it('esperando en la terminal no hay ningún botón de dinero: «Quitar» va en su banda', () => {
    expect(textos(enLaTerminal)).toEqual(['Mandar liga', 'Cambiar fecha', 'Editar', 'Hacer otra liga'])
    expect(quien(enLaTerminal, 'read', 'collect')).toEqual([])
  })

  describe('ninguna terminal sirve', () => {
    const ninguna = (ficha: FichaVista, needsUpdate = 1): FichaVista => ({
      ...sin(ficha, 'TERMINAL'),
      money: { ...ficha.money!, terminal: { any: false, needsUpdate } },
    })
    it('🔴 con alguna por actualizar, «Cobrar con la terminal» sale para que su ventana lo explique, y nunca es el botón fuerte', () => {
      for (const ficha of [listoYDebe, conDosAbonos, conCambio(conDosAbonos, { pending: CAMBIO })]) {
        const salen = textos(ninguna(ficha))
        expect(salen.filter(a => a === 'Cobrar con la terminal')).toHaveLength(1)
        expect(salen[0]).toBe(textos(sin(ficha, 'TERMINAL'))[0])
      }
      expect(dicen(quien(ninguna({ ...conDosAbonos, actions: ['COLLECT'] }), 'read', 'collect'))).toEqual([
        'Anotar abono',
        'Cobrar con la terminal',
      ])
    })
    // También mientras no haya una versión que las cobre: no se manda a nadie a buscar lo que no existe.
    it('🔴 sin ninguna por actualizar, no sale', () => {
      for (const ficha of [listoYDebe, conDosAbonos]) expect(textos(ninguna(ficha, 0))).toEqual(textos(sin(ficha, 'TERMINAL')))
    })
    it.each<[string, FichaVista]>([
      ['no puede cobrar', sin(conDosAbonos, 'COLLECT')],
      ['ya no debe', listoYPagado],
      ['ya se entregó: sale en la terminal por ser fiado', entregadoQueDebe],
      ['ya espera en la terminal', enLaTerminal],
      ['se canceló', canceladoConAlgo],
    ])('no sale si %s', (_, ficha) => {
      expect(textos(ninguna(ficha))).not.toContain('Cobrar con la terminal')
    })
  })

  it('con sólo `:collect` se cobra y nada de la cotización', () => {
    const deCaja = (ficha: FichaVista) => dicen(quien({ ...ficha, actions: ['COLLECT'] }, 'read', 'collect'))
    expect(deCaja(conDosAbonos)).toEqual(['Anotar abono'])
    expect(deCaja({ ...conDosAbonos, pending: CAMBIO })).toEqual(['Anotar abono'])
    expect(deCaja(entregadoQueDebe)).toEqual(['Anotar abono'])
  })

  it('cancelar: sin cuenta, la ventana de hoy; con cuenta, la de dinero', () => {
    expect(ultima(accionesDe(porAprobar, puede))).toEqual({ tipo: 'cancel', texto: 'cancel' })
    expect(ultima(accionesDe(sinCuenta, puede))).toEqual({ tipo: 'cancel', texto: 'cancel' })
    expect(ultima(accionesDe(conDosAbonos, puede))).toEqual({ tipo: 'money', accion: 'CANCEL_WITH_MONEY', texto: 'cancel' })
  })

  it('🔴 con cuenta y sin un solo cobro, la ventana de hoy, también sin `:refund`: no hay nada que devolver', () => {
    const sinCobros = { ...sinCuenta, money: { ...sinCuenta.money, accounts: [{ ...conDosAbonos.money.accounts[0], remaining: 1000 }] } }
    expect(ultima(quien(sinCobros, 'read', 'manage', 'collect', 'credit'))).toEqual({ tipo: 'cancel', texto: 'cancel' })
    // Cambió mientras tanto y ya no la ofrece: el permiso de devolver no es la razón.
    expect(dicen(quien(sin(sinCobros, 'CANCEL'), 'read', 'manage'))).not.toContain('Cancelar encargo')
  })

  describe('lo que falta por permiso se queda, para que su ventana lo explique', () => {
    const sinCredito = sin(conDosAbonos, 'DELIVER_OWING', 'FORGIVE')
    const sinDevolver = sin(conDosAbonos, 'CANCEL_WITH_MONEY')
    const TODOS = ['read', 'manage', 'collect', 'refund', 'credit']
    const menos = (permiso: string) => TODOS.filter(p => p !== permiso)

    it('«Entregar» debiendo, sin `:credit`', () => {
      expect(dicen(quien(sinCredito, ...menos('credit')))).toContain('Entregar')
      expect(dicen(quien(sinCredito, ...menos('credit')))).not.toContain('Perdonar lo que falta') // eso lo dice el bloque «Dinero»
    })
    it('a quien cobra pero no lleva encargos no se le ofrece: con ese permiso seguiría sin poder', () => {
      expect(dicen(quien({ ...conDosAbonos, actions: ['COLLECT', 'TERMINAL'] }, 'read', 'collect'))).toEqual([
        'Anotar abono',
        'Cobrar con la terminal',
      ])
    })
    it('el que sólo explica va después de todo lo que sí se puede: nunca es el botón fuerte', () => {
      const listo = sin(listoYDebe, 'DELIVER_OWING', 'FORGIVE')
      const deSiempre = ['Avisar que está listo', 'Cambiar fecha', 'Editar', 'Hacer otra liga', 'Entregar', 'Cancelar encargo']
      expect(dicen(quien(listo, ...menos('credit')))).toEqual(['Cobrar con la terminal', 'Anotar abono', ...deSiempre])
      expect(dicen(quien(sin(listo, 'COLLECT', 'TERMINAL'), 'read', 'manage', 'refund'))).toEqual(deSiempre)
    })
    it('si el SERVIDOR sí la ofrece y aquí todavía no se sabe del permiso, sale una sola vez', () => {
      expect(dicen(quien(conDosAbonos, ...menos('credit'))).filter(t => t === 'Entregar')).toHaveLength(1)
      expect(dicen(quien(conDosAbonos, ...menos('refund'))).filter(t => t === 'Cancelar encargo')).toHaveLength(1)
    })
    it.each<[string, FichaVista, string[]]>([
      ['tiene el permiso: es otra cosa', sinCredito, TODOS],
      ['espera la terminal', enLaTerminal, menos('credit')],
      ['falta que aprueben un cambio', { ...sinCredito, pending: CAMBIO }, menos('credit')],
      ['falta mandar un cambio', { ...sinCredito, draft: CAMBIO }, menos('credit')],
      ['ya se entregó', sin(entregadoQueDebe, 'UNDO_DELIVERY', 'FORGIVE'), menos('credit')],
      ['ya no debe', sin(listoYPagado, 'DELIVER'), menos('credit')],
      ['sólo puede leer', { ...sinCredito, actions: [] }, ['read']],
    ])('no sale «Entregar» si %s', (_, ficha, permisos) => {
      expect(dicen(quien(ficha, ...permisos))).not.toContain('Entregar')
    })

    it('«Cancelar» con cobros, sin `:refund`', () => {
      expect(ultima(quien(sinDevolver, ...menos('refund')))).toEqual({ tipo: 'money', accion: 'CANCEL_WITH_MONEY', texto: 'cancel' })
    })
    it.each<[string, FichaVista, string[]]>([
      ['tiene el permiso: es otra cosa', sinDevolver, TODOS],
      ['espera la terminal', enLaTerminal, menos('refund')],
      ['tampoco lleva encargos', sinDevolver, ['read', 'collect']],
      ['ya se entregó', entregadoQueDebe, menos('refund')],
      ['todavía no tiene cuenta', sin(sinCuenta, 'CANCEL'), menos('refund')],
    ])('no sale «Cancelar» si %s', (_, ficha, permisos) => {
      expect(dicen(quien(ficha, ...permisos))).not.toContain('Cancelar encargo')
    })
  })

  it('sin `actions` (un SERVIDOR de antes), la lista de siempre', () => {
    const deAntes = { ...conDosAbonos, actions: undefined, money: undefined }
    expect(textos(deAntes)).toEqual(['Mandar liga', 'Cambiar fecha', 'Editar', 'Hacer otra liga', 'Cancelar encargo'])
    expect(quien(deAntes, 'read', 'collect')).toEqual([])
    expect(textos({ ...deAntes, status: 'DELIVERED' })).toEqual([])
  })
})

describe('estadoDe', () => {
  const pieza = (ready: boolean) => ({ id: `i${ready}`, title: 'Mesa', stageId: 's1', ready })
  it.each([
    ['Sin mandar', encargo(0, 0, 1)],
    ['Por aprobar', encargo(0, 1, 0)],
    ['Por aprobar', encargo(0, 1, 2)],
    ['Cotización vencida', encargo(0, 1, 0, { pending: version(1, VENCIDA) })],
    ['Aprobado', encargo(1, 0, 0)],
    ['Aprobado', encargo(1, 0, 0, { items: [] })],
    ['Aprobado', encargo(1, 0, 0, { items: [pieza(true), pieza(false)] })],
    ['Listo', encargo(1, 0, 0, { items: [pieza(true)] })],
    ['Aprobado, con un cambio pendiente', encargo(1, 2, 0, { items: [pieza(true)] })],
    ['Aprobado, con un cambio pendiente', encargo(1, 0, 2)],
    ['Cancelado', encargo(1, 2, 3, { status: 'CANCELLED' })],
    ['Entregado', encargo(1, 0, 0, { status: 'DELIVERED' })],
  ])('«%s»', (dicho, ficha) => {
    expect(workOrders.detail.status[estadoDe(ficha)]).toBe(dicho)
  })
})

describe('fueLaNuestra: se perdió la respuesta y ya se ve hecho', () => {
  const quedo = (f: FichaVista) => f.pending === null
  const ficha = (version: number, mas: Partial<FichaVista> = {}) => ({ ...encargo(1, 0, 0), version, ...mas })
  it.each<[string, boolean, FichaVista, Parameters<typeof fueLaNuestra>[1]]>([
    ['se ve hecho y desde lo que se mandó no pasó nada más', true, ficha(6), { desde: 5, quedo }],
    ['todavía no se ve hecho', false, ficha(6, { pending: version(2) }), { desde: 5, quedo }],
    ['nada se movió', false, ficha(5), { desde: 5, quedo }],
    ['pasó algo más: pudo hacerlo otra persona', false, ficha(7), { desde: 5, quedo }],
    ['lo que se movió fue que alguien lo canceló', false, ficha(6, { status: 'CANCELLED' }), { desde: 5, quedo }],
    ['se pidió cancelarlo', true, ficha(6, { status: 'CANCELLED' }), { desde: 5, quedo, cancela: true }],
    ['no cambia la versión (mover una pieza): basta con que se vea hecho', true, ficha(5), { desde: null, quedo }],
  ])('%s → %s', (_, fue, leida, pedido) => {
    expect(fueLaNuestra(leida, pedido)).toBe(fue)
  })
})
