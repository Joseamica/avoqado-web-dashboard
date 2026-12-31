import { useState, type ReactNode } from 'react'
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
import { AbonoDialog, type AbonoEnDuda } from './AbonoDialog'
import type { DeMovimiento } from './Dinero'
import { RecibidoAntesDialog } from './RecibidoAntesDialog'

export type DineroAbierto = { accion: AccionDeDinero; movimiento?: undefined } | { accion: DeMovimiento; movimiento: MovimientoVista }

interface Props {
  venueId: string
  /** Una a la vez. */
  abierta: DineroAbierto | null
  ficha: FichaVista
  /** La ficha se está releyendo, o no se pudo; `lectura` lo dice adentro de la ventana, que tapa la página. */
  vieja: boolean
  lectura: ReactNode
  alCerrar: () => void
  /** Pasar de una ventana a otra: «Devolver» desde «Cancelar». */
  alPedir: (otra: DineroAbierto) => void
}

/** Las ventanas de lo que mueve dinero. Las acciones que se quedaron a la vista sin el permiso, aquí dicen cuál hace falta. */
export function VentanasDeDinero({ venueId, abierta, ficha, vieja, lectura, alCerrar, alPedir }: Props) {
  const { t } = useTranslation('workOrders')
  const { t: tCommon } = useTranslation()
  const { can } = useAccess()
  // Aquí y no en su ventana, que se desmonta al cerrarla: al volver a abrir dice si aquel abono quedó.
  const [enDuda, setEnDuda] = useState<AbonoEnDuda | null>(null)
  const deVentana = { venueId, ficha, vieja, lectura, onCerrar: alCerrar }
  if (abierta?.accion === 'COLLECT' && ficha.money)
    return (
      <AbonoDialog
        {...deVentana}
        money={ficha.money}
        enDuda={enDuda}
        onEnDuda={setEnDuda}
        onTerminal={() => alPedir({ accion: 'TERMINAL' })}
        onQuitarDeLaTerminal={() => alPedir({ accion: 'TERMINAL_REMOVE' })}
      />
    )
  if (abierta?.accion === 'RECEIVED_BEFORE') return <RecibidoAntesDialog {...deVentana} />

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
