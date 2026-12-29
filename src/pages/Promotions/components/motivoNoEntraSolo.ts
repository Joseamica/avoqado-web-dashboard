import type { UseFormReturn } from 'react-hook-form'

import type { Discount } from '@/types/discount'

/**
 * hz:3d4be3d8:D3: por qué la caja no puede poner solo un descuento. La misma regla y el mismo orden que `motivoNoEntraSolo` del
 * SERVIDOR (`src/services/shared/descuentoSoloEnLaCaja.ts`), que es quien decide al guardar: aquí es para decirlo mientras se edita.
 */
export type MotivoNoEntraSolo =
  | 'APAGADO'
  | 'TIPO'
  | 'PORCENTAJE'
  | 'ALCANCE'
  | 'COMPRA_MINIMA'
  | 'TOPE_DE_PESOS'
  | 'TOPE_DE_USOS'
  | 'CANTIDAD_MINIMA'
  | 'GRUPO'
  | 'APROBACION'
  | 'CUPON'
  | 'CLIENTES'
  | 'REFERIDOS'

interface Valores {
  active?: boolean
  type?: string
  value?: number | null
  scope?: string
  minPurchaseAmount?: number | null
  maxDiscountAmount?: number | null
  maxTotalUses?: number | null
  maxUsesPerCustomer?: number | null
  minQuantity?: number | null
  customerGroupId?: string | null
  requiresApproval?: boolean
  source?: string | null
  hasActiveCoupon?: boolean
  hasAssignedCustomers?: boolean
}

/** `null` = puede ponerse solo. */
export function motivoNoEntraSolo(d: Valores): MotivoNoEntraSolo | null {
  // Primero lo que cambia CÓMO se usa: de un premio, un cupón o uno de ciertos clientes sería falso decir «tu equipo lo escoge al cobrar».
  if (d.source === 'REFERRAL_TIER') return 'REFERIDOS'
  if (d.hasActiveCoupon) return 'CUPON'
  if (d.hasAssignedCustomers) return 'CLIENTES'
  if (d.type !== 'PERCENTAGE') return 'TIPO'
  // Vacío = lo están reescribiendo, y así no se puede guardar. El SERVIDOR lo compara redondeado a 2 decimales: desde 99.995 ya es 100, y
  // abajo de 0.005 es 0.
  if (d.value != null && (d.value < 0.005 || d.value >= 99.995)) return 'PORCENTAJE'
  if (d.scope !== 'ITEM' && d.scope !== 'CATEGORY') return 'ALCANCE'
  if ((d.minPurchaseAmount ?? 0) > 0) return 'COMPRA_MINIMA'
  // En los topes el 0 sí cuenta.
  if (d.maxDiscountAmount != null) return 'TOPE_DE_PESOS'
  if (d.maxTotalUses != null || d.maxUsesPerCustomer != null) return 'TOPE_DE_USOS'
  if ((d.minQuantity ?? 0) > 1) return 'CANTIDAD_MINIMA'
  if (d.customerGroupId) return 'GRUPO'
  if (d.requiresApproval) return 'APROBACION'
  if (d.active === false) return 'APAGADO'
  return null
}

/** El SERVIDOR no aceptó «Caja» (el descuento no puede, o ya hay demasiados): su mensaje va junto a la casilla. */
export function rechazoJuntoALaCasilla(form: UseFormReturn<any>, error: any) {
  const { code, message } = error?.response?.data ?? {}
  if (code === 'AUTO_POS_NO_APLICA' || code === 'AUTO_POS_TOPE') form.setError('autoApplyInPos', { type: 'server', message })
}

/** Dónde se pone solo, para leerlo en la lista y en la ficha: «Caja · Tienda en línea». Vacío = lo escoge el equipo. */
export const lugaresDondeSePoneSolo = (d: Pick<Discount, 'autoApplyInPos' | 'isAutomatic'>, t: (llave: string) => string) =>
  (['autoApplyInPos', 'isAutomatic'] as const)
    .filter(campo => d[campo])
    .map(campo => t(`discounts.form.fields.${campo}`))
    .join(' · ')

/** A qué se aplica. Por productos sin elegir ninguno es «Todos los productos»: así lo lee el SERVIDOR. */
export const alcanceDelDescuento = (d: Pick<Discount, 'scope' | 'targetItemIds'>, t: (llave: string) => string) =>
  t(d.scope === 'ITEM' && d.targetItemIds?.length === 0 ? 'discounts.detail.empty.targets' : `discounts.form.scopes.${d.scope}`)

export const horasDelDescuento = (d: Pick<Discount, 'timeFrom' | 'timeUntil'>) =>
  d.timeFrom || d.timeUntil ? `${d.timeFrom || '00:00'} - ${d.timeUntil || '23:59'}` : ''

/** Sus días y sus horas, en corto: «Mar, Jue · 16:00 - 20:00». Vacío = todos los días a toda hora. */
export const diasYHorasDelDescuento = (d: Pick<Discount, 'daysOfWeek' | 'timeFrom' | 'timeUntil'>, t: (llave: string) => string) => {
  const dias = d.daysOfWeek?.length === 7 ? [] : [...(d.daysOfWeek ?? [])].sort()
  return [dias.map(dia => t(`discounts.form.days.${dia}`)).join(', '), horasDelDescuento(d)].filter(Boolean).join(' · ')
}
