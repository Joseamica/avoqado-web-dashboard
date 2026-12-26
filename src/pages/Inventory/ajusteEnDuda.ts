import type { TFunction } from 'i18next'
import { quedoEnDuda } from '@/pages/Commissions/envioUnico'

/**
 * El aviso de un ajuste de existencias que no se sabe si entró (hz:5b427945:D1 y D2). Si el último intento sí trajo un motivo (le quitaron
 * el permiso entre el primero y éste), va primero: las dos cosas son ciertas. Con la ventana ya cerrada no hay «Guardar» que repetir: otra
 * ventana es otro ajuste.
 */
export function avisoEnDuda(error: unknown, t: TFunction<'inventory'>, cerrada: boolean) {
  const motivo = quedoEnDuda(error) ? undefined : (error as { response?: { data?: { message?: unknown } } } | null)?.response?.data?.message
  const enDuda = t(cerrada ? 'rawMaterials.messages.stockAdjustEnDudaCerrada' : 'rawMaterials.messages.stockAdjustEnDuda')
  return {
    title: t('rawMaterials.messages.stockAdjustEnDudaTitle'),
    description: typeof motivo === 'string' && motivo ? `${motivo.replace(/\.$/, '')}. ${enDuda}` : enDuda,
    variant: 'destructive' as const,
  }
}
