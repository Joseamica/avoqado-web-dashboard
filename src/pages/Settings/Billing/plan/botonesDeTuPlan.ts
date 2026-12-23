// Planes libres D3a: los diez botones que el SERVIDOR pone en «Tu plan» (`botones` de GET /plan), con su destino y su permiso, en
// una sola tabla (Codex d3 plan r1 #7, r2 H6). La página nunca ofrece lo que el SERVIDOR no mandó.
import type { PlanState } from '@/services/features.service'

const MANAGE = 'billing:subscriptions:manage'

/**
 * `destino`: el bloque que lo construye (D3B tarjeta y compra, D3C transferencia) o el enlace de soporte que ya usa la página.
 * `permiso`: el de SU ruta, el mismo que pide el SERVIDOR; `null` = no llama a ninguna ruta (sólo abre el chat de soporte).
 */
export const BOTONES_DE_TU_PLAN = {
  PAGAR_CON_TARJETA: { destino: 'D3B', permiso: MANAGE },
  PAGAR_AHORA: { destino: 'D3B', permiso: MANAGE },
  GUARDAR_TARJETA: { destino: 'D3B', permiso: MANAGE },
  CAMBIAR_TARJETA: { destino: 'D3B', permiso: MANAGE },
  QUITAR_TARJETA: { destino: 'D3B', permiso: MANAGE },
  PAGA_12_MESES: { destino: 'D3B', permiso: MANAGE },
  // «Sube a…»: compra ese plan (D3b).
  SUBE_A: { destino: 'D3B', permiso: MANAGE },
  TRANSFERENCIA: { destino: 'D3C', permiso: MANAGE },
  YA_TE_PAGUE: { destino: 'D3C', permiso: MANAGE },
  HABLAR: { destino: 'SOPORTE', permiso: null },
} as const satisfies Record<string, { destino: 'D3B' | 'D3C' | 'SOPORTE'; permiso: string | null }>

export type BotonDeTuPlan = keyof typeof BOTONES_DE_TU_PLAN

/** Los que ya tienen pantalla: D3a (HABLAR) y D3b (tarjeta y compra). D3c agrega la transferencia al llegar (nada se prende antes de B4). */
const CON_PANTALLA: ReadonlySet<BotonDeTuPlan> = new Set<BotonDeTuPlan>([
  'HABLAR',
  'SUBE_A',
  'PAGAR_CON_TARJETA',
  'PAGAR_AHORA',
  'GUARDAR_TARJETA',
  'CAMBIAR_TARJETA',
  'QUITAR_TARJETA',
  'PAGA_12_MESES',
])

const conocidos = (botones: unknown): BotonDeTuPlan[] =>
  Array.isArray(botones)
    ? botones.filter((b): b is BotonDeTuPlan => typeof b === 'string' && Object.prototype.hasOwnProperty.call(BOTONES_DE_TU_PLAN, b))
    : []

/** Los botones que se pintan, en el orden del SERVIDOR: conocidos, con pantalla y con su permiso. */
export function botonesQueSePintan(botones: unknown, can: (permiso: string) => boolean): BotonDeTuPlan[] {
  return conocidos(botones).filter(b => {
    const { permiso } = BOTONES_DE_TU_PLAN[b]
    return CON_PANTALLA.has(b) && (permiso === null || can(permiso))
  })
}

/**
 * «Elegir» otro plan de pago: abre la compra sólo si el SERVIDOR se lo vende (`puedeElegirOtroPlan`, la regla de su cotización). Con su
 * último cobro sin pagar o cobrándose no se lo vende, pero lo resuelve ella: «Elegir» le dice cómo. Ya en Gratis (`enGratis`), también si
 * le queda un cobro con fecha por quitar de su plan anterior; con un plan en uso no: quitarlo le quitaría su renovación sin destrabar la compra.
 * Lo demás (un plan de hoy) va a `HABLAR`, si el SERVIDOR lo manda. Cambia de plan sola, sin WhatsApp (founder, 4-dic):
 * docs/audit/2026-12-04-planes-libres/promesa.md
 */
export function destinoDeElegir(
  plan: Pick<PlanState, 'botones' | 'puedeElegirOtroPlan' | 'obligacion'>,
  enGratis: boolean,
): 'COMPRA' | 'RESOLVER_COBRO' | 'HABLAR' | null {
  if (plan.puedeElegirOtroPlan === true) return 'COMPRA'
  const lista = conocidos(plan.botones)
  if (lista.includes('PAGAR_AHORA') || plan.obligacion?.estado === 'COBRANDO') return 'RESOLVER_COBRO'
  if (enGratis && lista.includes('QUITAR_TARJETA') && plan.obligacion?.seCobraEl) return 'RESOLVER_COBRO'
  return lista.includes('HABLAR') ? 'HABLAR' : null
}
