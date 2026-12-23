import type { HybridDefinition } from '@/services/hybridBilling.service'

/** Planes libres (Codex d3a r1 H2/H5): una oferta o un contrato de plan, también el Básico híbrido de antes (`FEATURES` con su marca). */
export const esDePlan = ({ definition }: { definition: HybridDefinition }) =>
  definition.kind === 'PLAN' || (definition.kind === 'FEATURES' && definition.basicPlan === true)
