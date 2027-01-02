import type { TFunction } from 'i18next'
import { motivoDelError } from '@/lib/motivoDelError'

/** Su llave en `detail.money.needsPermission.names`. */
const PERMISOS: Partial<Record<string, string>> = {
  'work-orders:manage': 'manage',
  'work-orders:collect': 'collect',
  'work-orders:refund': 'refund',
  'work-orders:credit': 'credit',
  'cfdi:issue': 'issue',
}

/**
 * El «no» del SERVIDOR con sus palabras, salvo dos: aquí se dice cuál permiso falta (él lo contesta en inglés y `api.ts` sólo avisa que falta uno), y «En
 * Encargos, toca «Quitar»» sobra si la persona ya está en la ficha (`enLaFicha`), o no lo puede tocar.
 */
export function motivoDelNo(error: unknown, t: TFunction<'workOrders'>, enLaFicha: boolean, puede: (permiso: string) => boolean): string {
  const { code, required } = (error as { response?: { data?: { code?: unknown; required?: unknown } } }).response?.data ?? {}
  if (code === 'WORK_ORDER_AT_TERMINAL') {
    if (!puede('work-orders:collect')) return `${t('detail.money.terminal.already')} ${t('detail.money.needsPermission.terminal')}`
    if (enLaFicha) return t('detail.money.atTerminal')
  }
  const permiso = PERMISOS[String(required)]
  if (permiso) return t('detail.money.needsPermission.other', { name: t(`detail.money.needsPermission.names.${permiso}`) })
  return motivoDelError(error)
}
