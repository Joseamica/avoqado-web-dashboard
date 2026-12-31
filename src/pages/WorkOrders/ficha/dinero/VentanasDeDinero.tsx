import { useTranslation } from 'react-i18next'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { useAccess } from '@/hooks/use-access'
import type { AccionDeDinero, FichaVista, MovimientoVista } from '@/types/workOrder'
import { Currency } from '@/utils/currency'
import type { DeMovimiento } from './Dinero'

export type DineroAbierto = { accion: AccionDeDinero; movimiento?: undefined } | { accion: DeMovimiento; movimiento: MovimientoVista }

interface Props {
  /** Una a la vez. */
  abierta: DineroAbierto | null
  ficha: FichaVista
  alCerrar: () => void
  /** Pasar de una ventana a otra: «Devolver» desde «Cancelar». */
  alPedir: (otra: DineroAbierto) => void
}

/** Las ventanas de lo que mueve dinero. Las acciones que se quedaron a la vista sin el permiso, aquí dicen cuál hace falta. */
export function VentanasDeDinero({ abierta, ficha, alCerrar }: Props) {
  const { t } = useTranslation('workOrders')
  const { t: tCommon } = useTranslation()
  const { can } = useAccess()
  // Si el SERVIDOR ya la deja, no hay nada que explicar: los permisos que recuerda el panel pueden tener unos minutos.
  const falta =
    !!abierta &&
    !ficha.actions?.some(a => a === abierta.accion) &&
    (abierta.accion === 'DELIVER_OWING' && !can('work-orders:credit')
      ? t('detail.money.needsPermission.deliver', { amount: Currency(ficha.money?.remaining ?? 0) })
      : abierta.accion === 'CANCEL_WITH_MONEY' && !can('work-orders:refund') && t('detail.money.needsPermission.cancel'))
  if (!falta) return null
  return (
    <AlertDialog open onOpenChange={open => !open && alCerrar()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('detail.money.needsPermission.title')}</AlertDialogTitle>
          <AlertDialogDescription>{falta}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{tCommon('close')}</AlertDialogCancel>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
