// Planes libres D3a: qué «Tu plan» se pinta (r1 #6, r2 H5) y qué botones del SERVIDOR se pintan (r1 #7, r2 H6).
import { describe, expect, it } from 'vitest'
import type { PlanState } from '@/services/features.service'
import type { FeatureGrid } from '@/services/hybridBilling.service'
import type { PlanPublico } from '@/services/planOffer.service'
import { modoDeTuPlan } from '../modoDeTuPlan'
import { BOTONES_DE_TU_PLAN, botonesQueSePintan, destinoDeElegir } from '../botonesDeTuPlan'

const GRID = { planesDeLaOferta: { basico: {} } } as unknown as FeatureGrid
const ESCALERA = [
  { id: 'gratis', nombre: 'Gratis', rango: 0 },
  { id: 'basico', nombre: 'Básico', rango: 1 },
]
const GRATIS = {
  id: 'gratis',
  displayName: 'Gratis',
  rango: 0,
  features: [],
  usuarios: 2,
  monthly: null,
  annual: null,
} as unknown as PlanPublico
const COMPLETO = {
  plan: { modoDelPlan: 'LIBRES', botones: ['HABLAR'], planId: 'basico' },
  grid: GRID,
  escalera: ESCALERA,
  planesPublicos: [GRATIS],
  cargando: false,
}

describe('modoDeTuPlan: tres modos, no dos', () => {
  it('CLASICO del SERVIDOR ⇒ la página de hoy', () => {
    expect(modoDeTuPlan({ ...COMPLETO, plan: { modoDelPlan: 'CLASICO' } })).toBe('CLASICO')
  })

  it('un SERVIDOR viejo, sin modoDelPlan y sin botones ⇒ la página de hoy (aunque falten las demás piezas)', () => {
    expect(modoDeTuPlan({ plan: {}, grid: undefined, escalera: undefined, planesPublicos: undefined, cargando: false })).toBe('CLASICO')
  })

  it('LIBRES con botones, cuadrícula, escalera y Gratis en la oferta pública ⇒ la nueva', () => {
    expect(modoDeTuPlan(COMPLETO)).toBe('LIBRES')
  })

  it('DESCONOCIDO ⇒ el aviso (nunca la página de hoy)', () => {
    expect(modoDeTuPlan({ ...COMPLETO, plan: { modoDelPlan: 'DESCONOCIDO' } })).toBe('SIN_DATOS')
  })

  it('un modo que el cliente no conoce ⇒ el aviso', () => {
    expect(modoDeTuPlan({ ...COMPLETO, plan: { modoDelPlan: 'OTRO', botones: ['HABLAR'] } })).toBe('SIN_DATOS')
  })

  it('versionesCompletas: false ⇒ el aviso', () => {
    expect(modoDeTuPlan({ ...COMPLETO, grid: { ...GRID, versionesCompletas: false } as FeatureGrid })).toBe('SIN_DATOS')
  })

  it.each([
    ['sin botones', { plan: { modoDelPlan: 'LIBRES' } }],
    ['botones que no son lista', { plan: { modoDelPlan: 'LIBRES', botones: 'HABLAR' } }],
    ['botones sin modoDelPlan', { plan: { botones: ['HABLAR'] } }],
    ['sin cuadrícula', { grid: undefined }],
    ['cuadrícula sin planesDeLaOferta', { grid: {} as FeatureGrid }],
    ['sin escalera', { escalera: undefined }],
    ['escalera vacía', { escalera: [] }],
    ['sin oferta pública', { planesPublicos: undefined }],
    ['Gratis de la escalera que no está en la oferta pública', { planesPublicos: [] }],
  ])('pieza que falta (%s) ⇒ el aviso', (_, cambio) => {
    expect(modoDeTuPlan({ ...COMPLETO, ...cambio })).toBe('SIN_DATOS')
  })

  it('LIBRES con una pieza todavía leyéndose ⇒ cargando, ni el aviso ni la página de hoy', () => {
    expect(modoDeTuPlan({ ...COMPLETO, escalera: undefined, cargando: true })).toBe('CARGANDO')
  })
})

describe('Codex d3a r2 #4: la escalera y los precios son de la misma oferta', () => {
  const PRO = { id: 'pro', nombre: 'Pro', rango: 2 }
  const conPro = { planesDeLaOferta: { basico: {}, 'basico:YEARLY': {}, pro: {} } } as unknown as FeatureGrid

  it('los mismos planes de pago (la llave :YEARLY es el mismo plan) ⇒ la nueva', () => {
    expect(modoDeTuPlan({ ...COMPLETO, grid: conPro, escalera: [...ESCALERA, PRO] })).toBe('LIBRES')
  })

  it('los precios traen un plan que la escalera no, y la escalera se vuelve a leer ⇒ cargando', () => {
    expect(modoDeTuPlan({ ...COMPLETO, grid: conPro, escaleraReleyendo: true })).toBe('CARGANDO')
  })

  it('los precios traen un plan que la escalera no, con la escalera ya leída ⇒ el aviso', () => {
    expect(modoDeTuPlan({ ...COMPLETO, grid: conPro, escaleraReleyendo: false })).toBe('SIN_DATOS')
  })

  // Un plan retirado (o sin lista a la venta) sigue en la escalera sin precio: su columna dice «No está a la venta». No es una mezcla.
  it.each([true, false])('la escalera trae un plan sin precio (el suyo, retirado), releyendo=%s ⇒ la nueva', escaleraReleyendo => {
    expect(modoDeTuPlan({ ...COMPLETO, escalera: [...ESCALERA, PRO], escaleraReleyendo })).toBe('LIBRES')
  })
})

describe('Codex d3a r2 #5: una respuesta de «Tu plan» a medias', () => {
  it('LIBRES con sus botones pero sin la llave planId ⇒ el aviso', () => {
    expect(modoDeTuPlan({ ...COMPLETO, plan: { modoDelPlan: 'LIBRES', botones: ['HABLAR'] } })).toBe('SIN_DATOS')
  })

  it('planId: null (el Básico híbrido de antes) sigue siendo la nueva', () => {
    expect(modoDeTuPlan({ ...COMPLETO, plan: { modoDelPlan: 'LIBRES', botones: ['HABLAR'], planId: null } })).toBe('LIBRES')
  })
})

describe('botonesDeTuPlan: los diez botones en una sola tabla', () => {
  const todos = Object.keys(BOTONES_DE_TU_PLAN)
  const conPermiso = () => true

  it('los diez, cada uno con su destino', () => {
    expect(todos).toHaveLength(10)
    expect(BOTONES_DE_TU_PLAN.PAGAR_CON_TARJETA.destino).toBe('D3B')
    expect(BOTONES_DE_TU_PLAN.SUBE_A.destino).toBe('D3B')
    expect(BOTONES_DE_TU_PLAN.TRANSFERENCIA.destino).toBe('D3C')
    expect(BOTONES_DE_TU_PLAN.YA_TE_PAGUE.destino).toBe('D3C')
    expect(BOTONES_DE_TU_PLAN.HABLAR.destino).toBe('SOPORTE')
  })

  it('los que mueven dinero o la tarjeta piden billing:subscriptions:manage, el de su ruta', () => {
    for (const nombre of todos.filter(n => n !== 'HABLAR'))
      expect(BOTONES_DE_TU_PLAN[nombre as keyof typeof BOTONES_DE_TU_PLAN].permiso).toBe('billing:subscriptions:manage')
  })

  it('D3a y D3b pintan los suyos; la transferencia llega con D3c', () => {
    // En el orden en que los mandó el SERVIDOR, sin los de D3c.
    const pintados = botonesQueSePintan(todos, conPermiso)
    expect(pintados).toEqual(todos.filter(b => !['TRANSFERENCIA', 'YA_TE_PAGUE'].includes(b)))
    expect(pintados).toHaveLength(8)
  })

  it('un botón sin su permiso no se pinta', () => {
    expect(botonesQueSePintan(['HABLAR', 'SUBE_A'], permiso => permiso !== 'billing:subscriptions:manage')).toEqual(['HABLAR'])
  })

  it('uno que el cliente no conoce se ignora, y lo que no es lista no pinta nada', () => {
    expect(botonesQueSePintan(['BOTON_NUEVO', 'HABLAR', 7], conPermiso)).toEqual(['HABLAR'])
    expect(botonesQueSePintan(undefined, conPermiso)).toEqual([])
  })

  const COBRANDO = { estado: 'COBRANDO' } as PlanState['obligacion']
  const conCobro = (seCobraEl: string | null) => ({ estado: 'AL_DIA', seCobraEl }) as PlanState['obligacion']
  const SOLO_QUITAR = {
    puedeElegirOtroPlan: false,
    botones: ['HABLAR', 'QUITAR_TARJETA'],
    obligacion: conCobro('2027-01-15T06:00:00.000Z'),
  }
  it.each<[string, Parameters<typeof destinoDeElegir>[0], ReturnType<typeof destinoDeElegir>, boolean?]>([
    ['el SERVIDOR se lo vende', { puedeElegirOtroPlan: true, botones: ['CAMBIAR_TARJETA', 'QUITAR_TARJETA', 'HABLAR'] }, 'COMPRA'],
    ['falló su tarjeta guardada, y se lo vende', { puedeElegirOtroPlan: true, botones: ['PAGAR_AHORA', 'HABLAR'] }, 'COMPRA'],
    ['no pasó su renovación', { puedeElegirOtroPlan: false, botones: ['PAGAR_AHORA', 'HABLAR'] }, 'RESOLVER_COBRO'],
    ['se está cobrando', { puedeElegirOtroPlan: false, botones: ['HABLAR'], obligacion: COBRANDO }, 'RESOLVER_COBRO'],
    ['con un plan de hoy', { puedeElegirOtroPlan: false, botones: ['HABLAR'] }, 'HABLAR'],
    ['lo que se ofrece arriba no cuenta', { botones: ['PAGAR_CON_TARJETA', 'SUBE_A', 'HABLAR'] }, 'HABLAR'],
    ['sin ninguno', { botones: ['TRANSFERENCIA'] }, null],
    // Las dos caras: quitar la tarjeta destraba la compra sólo si ya está en Gratis; con un plan en uso le quitaría su renovación.
    ['ya en Gratis, le queda un cobro de su plan anterior', SOLO_QUITAR, 'RESOLVER_COBRO', true],
    ['con un plan en uso y su tarjeta', SOLO_QUITAR, 'HABLAR', false],
    // R3-5: sin fecha no hay un cobro de su plan anterior que quitar (es el que se está entregando, cubierto con su saldo).
    ['en Gratis, con un cobro sin fecha', { ...SOLO_QUITAR, obligacion: conCobro(null) }, 'HABLAR', true],
    ['en Gratis sin nada que quitar', { puedeElegirOtroPlan: false, botones: ['HABLAR'] }, 'HABLAR', true],
  ])('«Elegir» · %s', (_caso, plan, destino, enGratis = false) => {
    expect(destinoDeElegir(plan, enGratis)).toBe(destino)
  })
})
