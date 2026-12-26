import { describe, it, expect } from 'vitest'
import { PERMISSION_CATEGORIES, DEFAULT_PERMISSIONS } from './defaultPermissions'
import { resolvePermissions } from './permissionDependencies'
import { expandirComodines } from './comodines'
import { DEPENDENCIAS_DEL_EDITOR } from './__fixtures__/dependenciasDelEditor.fixture'
import { CLASIFICACION, CASILLAS_DE_DINERO, casillasDelNivel, nivelDeLaLista, aplicarNivel, puedeConceder } from './nivelesDePermisos'
import { cambiosDelRol } from './cambiosDelRol'
import { StaffRole } from '@/types'

const CATALOGO = Object.values(PERMISSION_CATEGORIES).flatMap(c => c.permissions as readonly string[])
const SIN_USO = [
  'features:update',
  'loyalty:create',
  'loyalty:delete',
  'products:read',
  'products:create', // hz:125405d5:D1: desde ese día la IA conectada pide `menu:create` y `menu:update`, como el panel
  'products:update',
  'products:delete',
  'settlements:simulate',
  'teams:create',
  'tpv-devices:manage',
  'tpv-floor-elements:read',
  'tpv-orders:void',
  'tpv-products:read',
  'tpv-reports:export',
  'tpv-tables:assign',
]
const LAS_QUE_MANDAN = [
  'billing:subscriptions:manage',
  'loyalty:update',
  'menu:read',
  'menu:create',
  'menu:update',
  'menu:delete',
  'settlements:read',
  'teams:invite',
  'orders:void',
  'tables:update',
]
const efectivas = (rol: StaffRole) =>
  expandirComodines(resolvePermissions(DEFAULT_PERMISSIONS[rol] || []), CATALOGO).filter(p => CATALOGO.includes(p))

describe('clasificación explícita de las casillas', () => {
  it('cada casilla del catálogo está decidida (si el catálogo crece, alguien decide su nivel)', () => {
    const sinDecidir = CATALOGO.filter(p => !(p in CLASIFICACION))
    expect(sinDecidir).toEqual([])
  })
  it('no hay casillas clasificadas que ya no existen en el catálogo', () => {
    expect(Object.keys(CLASIFICACION).filter(p => !CATALOGO.includes(p))).toEqual([])
  })
  it('cada nivel incluye al anterior', () => {
    const b = new Set(casillasDelNivel('basico'))
    const a = new Set(casillasDelNivel('ampliado'))
    const c = new Set(casillasDelNivel('completo'))
    expect([...b].every(p => a.has(p))).toBe(true)
    expect([...a].every(p => c.has(p))).toBe(true)
    expect(b.size).toBeLessThan(a.size)
    expect(a.size).toBeLessThan(c.size)
  })
  it('Completo deja fuera sólo pagar o cambiar el plan', () => {
    const fuera = CATALOGO.filter(p => !casillasDelNivel('completo').includes(p))
    expect(fuera.sort()).toEqual(['billing:payment-methods:manage', 'billing:subscriptions:manage'])
  })
  // hz:1e91f553:D1: ninguna ruta de un negocio las pide y, en «Crear Conjunto», ni el dueño podía guardarlas.
  it('el catálogo no enseña casillas que no hacen nada en un negocio', () => {
    expect(CATALOGO.filter(p => /^(platform-billing|tpv-customers|billing:tokens):/.test(p))).toEqual([])
  })
  // hz:828283a6:D3: ninguna ruta ni app la revisa; el ticket lo manda quien puede ver el pago.
  it('el catálogo no enseña «Enviar tickets desde TPV», y su vecina «Pagar después» sigue', () => {
    expect(CATALOGO.filter(p => p.startsWith('tpv-payments:'))).toEqual(['tpv-payments:pay-later'])
  })
  // hz:828283a6:D8: lo que decían lo manda otra casilla, que sigue en el editor (o, en tres, nada).
  it('el catálogo no enseña las casillas sin uso, y sí las que mandan de verdad', () => {
    expect(CATALOGO.filter(p => SIN_USO.includes(p))).toEqual([])
    expect(CATALOGO).toEqual(expect.arrayContaining(LAS_QUE_MANDAN))
  })
  it('una casilla sin uso que quedó guardada no detiene a la que manda: «Básico» apaga «Cancelar productos»', () => {
    const r = aplicarNivel('basico', {
      visibles: new Set(CATALOGO),
      dependencias: DEPENDENCIAS_DEL_EDITOR,
      puestoDeQuienEdita: StaffRole.OWNER,
      actuales: [...casillasDelNivel('ampliado'), ...SIN_USO],
    })
    expect(r.noQuitadas).toEqual([])
    expect(r.marcadas.filter(p => !SIN_USO.includes(p)).sort()).toEqual([...casillasDelNivel('basico')].sort())
    expect(r.marcadas).toEqual(expect.arrayContaining(SIN_USO))
  })
  it('lo que un puesto ya tenía guardado sin casilla se conserva al aplicar un nivel', () => {
    const sinCasilla = ['tpv-customers:read', 'billing:tokens:read', 'tpv-payments:send-receipt']
    const actuales = [...casillasDelNivel('ampliado'), ...sinCasilla]
    const r = aplicarNivel('completo', {
      visibles: new Set(CATALOGO),
      dependencias: DEPENDENCIAS_DEL_EDITOR,
      puestoDeQuienEdita: StaffRole.OWNER,
      actuales,
    })
    expect(r.marcadas).toEqual(expect.arrayContaining(sinCasilla))
    expect(r.cambios.desmarcar).toEqual([])
  })
  it('Básico no trae ningún movimiento de dinero delicado', () => {
    const basico = new Set(casillasDelNivel('basico'))
    expect(CASILLAS_DE_DINERO.filter(p => basico.has(p))).toEqual([])
  })
  it('Básico alcanza para abrir y cobrar una venta', () => {
    const basico = new Set(casillasDelNivel('basico'))
    for (const p of ['orders:create', 'orders:update', 'payments:create', 'menu:read']) expect(basico.has(p)).toBe(true)
  })
  it('las casillas de dinero existen en el catálogo', () => {
    expect(CASILLAS_DE_DINERO.filter(p => !CATALOGO.includes(p))).toEqual([])
  })
  it('cada nivel está cerrado: no necesita una casilla del catálogo que el nivel no traiga', () => {
    for (const nivel of ['basico', 'ampliado', 'completo'] as const) {
      const n = new Set(casillasDelNivel(nivel))
      const faltan: string[] = []
      for (const p of n)
        for (const d of DEPENDENCIAS_DEL_EDITOR[p] ?? []) if (CATALOGO.includes(d) && !n.has(d)) faltan.push(`${p} -> ${d}`)
      expect(faltan).toEqual([])
    }
  })
})

describe('nivelDeLaLista', () => {
  it('reconoce cada nivel exacto', () => {
    for (const nivel of ['basico', 'ampliado', 'completo'] as const) expect(nivelDeLaLista(casillasDelNivel(nivel))).toEqual({ nivel })
  })
  it('ignora lo que no tiene casilla en el catálogo', () => {
    expect(nivelDeLaLista([...casillasDelNivel('ampliado'), 'tpv-commands:bulk'])).toEqual({ nivel: 'ampliado' })
  })
  it('con una casilla de más es «personalizado» y dice a cuál se parece', () => {
    const r = nivelDeLaLista([...casillasDelNivel('basico'), 'payments:refund'])
    expect(r).toEqual({ nivel: 'personalizado', cercano: 'basico', sobran: 1, faltan: 0 })
  })
  it('el GERENTE de fábrica es Ampliado exacto (casillas efectivas, como las ve el editor)', () => {
    expect(nivelDeLaLista(efectivas(StaffRole.MANAGER))).toEqual({ nivel: 'ampliado' })
  })
  it('los demás puestos de fábrica salen «personalizado»', () => {
    for (const rol of [StaffRole.CASHIER, StaffRole.WAITER, StaffRole.KITCHEN, StaffRole.HOST, StaffRole.VIEWER, StaffRole.ADMIN]) {
      expect(nivelDeLaLista(efectivas(rol)).nivel).toBe('personalizado')
    }
    expect(nivelDeLaLista(efectivas(StaffRole.WAITER))).toMatchObject({ cercano: 'basico', faltan: 0 })
  })
  it('sólo cuenta lo visible cuando se le dice cuáles son', () => {
    const visibles = new Set(casillasDelNivel('ampliado').filter(p => !p.startsWith('inventory')))
    const marcadas = casillasDelNivel('ampliado').filter(p => visibles.has(p))
    expect(nivelDeLaLista(marcadas, visibles)).toEqual({ nivel: 'ampliado' })
  })
})

describe('aplicarNivel', () => {
  const visibles = new Set(CATALOGO)
  const base = { visibles, dependencias: DEPENDENCIAS_DEL_EDITOR, puestoDeQuienEdita: StaffRole.OWNER }

  it('deja lo visible exactamente como el nivel y calcula lo que sube y baja', () => {
    const r = aplicarNivel('basico', { ...base, actuales: casillasDelNivel('ampliado') })
    expect(r.marcadas.filter(p => CATALOGO.includes(p)).sort()).toEqual([...casillasDelNivel('basico')].sort())
    expect(r.suben).toEqual([])
    expect(r.bajan).toContain('payments:refund')
    expect(r.omitidas).toEqual([])
  })
  it('conserva lo oculto por módulo y lo que no tiene casilla', () => {
    const oculto = 'sale-verifications:approve'
    const vis = new Set(CATALOGO.filter(p => p !== oculto))
    const r = aplicarNivel('basico', { ...base, visibles: vis, actuales: [oculto, 'tpv-commands:bulk'] })
    expect(r.marcadas).toContain(oculto)
    expect(r.marcadas).toContain('tpv-commands:bulk')
  })
  it('no marca de un nivel una casilla oculta aunque el nivel la traiga', () => {
    const oculto = 'sale-verifications:approve'
    const vis = new Set(CATALOGO.filter(p => p !== oculto))
    const r = aplicarNivel('completo', { ...base, visibles: vis, actuales: [] })
    expect(r.marcadas).not.toContain(oculto)
  })
  it('«Permitir pagar después» y lo demás del catálogo lo concede quien edita igual que lo acepta el SERVIDOR (r3 #4)', () => {
    const r = aplicarNivel('completo', { ...base, puestoDeQuienEdita: StaffRole.MANAGER, actuales: [] })
    expect(r.omitidas).not.toContain('tpv-payments:pay-later')
    expect(r.marcadas).toContain('tpv-payments:pay-later')
    expect(aplicarNivel('basico', { ...base, puestoDeQuienEdita: StaffRole.MANAGER, actuales: [] }).marcadas).toContain(
      'tpv-payments:pay-later',
    )
  })
  it('lo que arrastra un nivel queda marcado igual que lo haría el guardado', () => {
    const r = aplicarNivel('completo', { ...base, actuales: [] })
    for (const p of r.marcadas) for (const d of DEPENDENCIAS_DEL_EDITOR[p] ?? []) expect(r.marcadas).toContain(d)
  })
})

describe('aplicarNivel — Codex r1 (D12)', () => {
  const visibles = new Set(CATALOGO)
  const base = { visibles, dependencias: DEPENDENCIAS_DEL_EDITOR, puestoDeQuienEdita: StaffRole.OWNER }

  it('puedeConceder sólo frena lo sensible (todo el acceso y lo de sistema), como el guardado del SERVIDOR', () => {
    expect(puedeConceder(StaffRole.MANAGER, 'billing:subscriptions:manage')).toBe(true)
    expect(puedeConceder(StaffRole.MANAGER, '*:*')).toBe(false)
    expect(puedeConceder(StaffRole.MANAGER, 'system:manage')).toBe(false)
  })

  it('el aviso de dinero nombra ruteo de pagos, suscripción y métodos de pago', () => {
    for (const p of [
      'payments:routing-manage',
      'billing:subscriptions:manage',
      'billing:payment-methods:manage',
      'tender-types:manage',
    ])
      expect(CASILLAS_DE_DINERO).toContain(p)
  })

  it('rumbo C: un nivel no toca una categoría oculta ni arrastra de ella; la casilla que lo necesitaba se omite', () => {
    const ocultas = new Set(PERMISSION_CATEGORIES.MENU.permissions as readonly string[])
    const vis = new Set(CATALOGO.filter(p => !ocultas.has(p)))
    const r = aplicarNivel('basico', { ...base, visibles: vis, actuales: [] })
    expect(r.marcadas.filter(p => ocultas.has(p))).toEqual([])
    expect(r.cambios.marcar.filter(p => ocultas.has(p))).toEqual([])
    expect(r.omitidas.length).toBeGreaterThan(0)
  })

  it('rumbo C: bajar de nivel no quita una casilla de la que depende un permiso sin casilla (venues:manage)', () => {
    const actuales = [...casillasDelNivel('completo'), 'venues:manage']
    const r = aplicarNivel('basico', { ...base, actuales })
    expect(r.marcadas).toContain('venues:manage')
    expect(r.marcadas).toContain('venues:read')
    expect(r.cambios.desmarcar).not.toContain('venues:manage')
    expect(r.cambios.desmarcar).not.toContain('venues:read')
    expect(r.noQuitadas).toContain('venues:read')
  })

  it('rumbo C: el aviso (cambios) sale de la misma función que arma el PUT', () => {
    const actuales = casillasDelNivel('basico')
    const r = aplicarNivel('ampliado', { ...base, actuales })
    expect(r.cambios).toEqual(cambiosDelRol(actuales, r.marcadas, DEPENDENCIAS_DEL_EDITOR))
    expect(r.suben).toEqual(r.cambios.marcar)
    expect(r.bajan).toEqual(r.cambios.desmarcar)
  })

  it('rumbo C: nunca marca algo sin casilla ni de categoría oculta por arrastre', () => {
    const r = aplicarNivel('completo', { ...base, actuales: [] })
    const fuera = r.cambios.marcar.filter(p => !visibles.has(p))
    expect(fuera).toEqual([])
  })
})

describe('lo que cambia un toque de nivel (D12, rumbo A)', () => {
  const visibles = new Set(CATALOGO)
  const base = { visibles, dependencias: DEPENDENCIAS_DEL_EDITOR, puestoDeQuienEdita: StaffRole.OWNER }

  it('un requisito que el borrador ya tenía no cuenta como algo que el toque prendió (CAJERO + Ampliado)', () => {
    const actuales = [...resolvePermissions(DEFAULT_PERMISSIONS[StaffRole.CASHIER] || [])].filter(p => CATALOGO.includes(p))
    const r = aplicarNivel('ampliado', { ...base, actuales })
    for (const p of r.cambios.marcar) expect(actuales).not.toContain(p)
    for (const p of r.cambios.desmarcar) expect(actuales).toContain(p)
  })

  it('Básico → Ampliado → Básico sobre el borrador deja la lista de Básico', () => {
    const b = casillasDelNivel('basico')
    const amp = aplicarNivel('ampliado', { ...base, actuales: b }).marcadas
    const vuelta = aplicarNivel('basico', { ...base, actuales: amp })
    expect(vuelta.marcadas.filter(p => !casillasDelNivel('basico').includes(p) && CATALOGO.includes(p))).toEqual([])
    expect(vuelta.cambios.desmarcar).toContain('payments:refund')
  })
})
