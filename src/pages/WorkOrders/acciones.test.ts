// Qué se ofrece en la ficha: la tabla de versiones renglón por renglón y la de situaciones. Los textos son los de es/.
import { describe, expect, it } from 'vitest'
import workOrders from '@/locales/es/workOrders.json'
import type { CotizacionVista, FichaVista } from '@/types/workOrder'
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
