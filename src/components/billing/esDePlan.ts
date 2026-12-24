import type { HybridContract, HybridDefinition } from '@/services/hybridBilling.service'

/** Planes libres (Codex d3a r1 H2/H5): una oferta o un contrato de plan, también el Básico híbrido de antes (`FEATURES` con su marca). */
export const esDePlan = ({ definition }: { definition: HybridDefinition }) =>
  definition.kind === 'PLAN' || (definition.kind === 'FEATURES' && definition.basicPlan === true)

/** Ya se pagó y sigue vivo: sólo entonces «Tus contratos» ofrece «Cancelar renovación». El SERVIDOR crea el contrato antes del pago. */
export const sePuedeCancelar = (c: HybridContract) => !c.endedAt && !c.cancelAt && !!c.paidThrough
