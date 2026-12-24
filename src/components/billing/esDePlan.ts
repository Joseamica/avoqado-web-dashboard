import type { HybridContract, HybridDefinition } from '@/services/hybridBilling.service'

/** Planes libres (Codex d3a r1 H2/H5): una oferta o un contrato de plan, también el Básico híbrido de antes (`FEATURES` con su marca). */
export const esDePlan = ({ definition }: { definition: HybridDefinition }) =>
  definition.kind === 'PLAN' || (definition.kind === 'FEATURES' && definition.basicPlan === true)

/** Ya se pagó y sigue vivo: sólo entonces «Tus contratos» ofrece «Cancelar renovación». El SERVIDOR crea el contrato antes del pago. */
export const sePuedeCancelar = (c: HybridContract) => !c.endedAt && !c.cancelAt && !!c.paidThrough

/**
 * hz:126035cb:D19: canceló una renovación sin cobrar. Si el banco sí la había cobrado, termina un mes después; si no, hoy. El día de margen
 * es por si el reloj del aparato no va a la hora.
 */
export const elBancoSiCobro = (cancelAt?: string) => !!cancelAt && Date.parse(cancelAt) > Date.now() + 86_400_000
