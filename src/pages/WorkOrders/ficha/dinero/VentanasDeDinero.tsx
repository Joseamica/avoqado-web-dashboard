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
import type { AccionDeDinero, DineroVista, FichaVista, MovimientoVista } from '@/types/workOrder'
import { Currency } from '@/utils/currency'
import { AbonoDialog } from './AbonoDialog'
import { CorregirDialog } from './CorregirDialog'
import type { DeMovimiento } from './Dinero'
import type { EnDuda } from './EnQueQuedo'
import { RecibidoAntesDialog } from './RecibidoAntesDialog'
import { RegresarDialog } from './RegresarDialog'
import { TodaviaLoDebeDialog } from './TodaviaLoDebeDialog'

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

/** Lo que recibe una ventana que se abre desde el «⋯» de un movimiento. */
export interface PropsDeMovimiento {
  venueId: string
  ficha: FichaVista
  money: DineroVista
  /** Como está ahora, no como se veía al tocarlo. */
  movimiento: MovimientoVista
  /** Se está releyendo, o no se pudo: con lo de antes no se manda nada. `lectura` dice por qué. */
  vieja: boolean
  lectura: ReactNode
  /** Vive fuera de la ventana: cerrarla no lo borra; que quede, sí. */
  enDuda: EnDuda | null
  onEnDuda: (duda: EnDuda | null) => void
  onCerrar: () => void
  onQuitarDeLaTerminal: () => void
}

/** Las ventanas de lo que mueve dinero. Las acciones que se quedaron a la vista sin el permiso, aquí dicen cuál hace falta. */
export function VentanasDeDinero({ venueId, abierta, ficha, vieja, lectura, alCerrar, alPedir }: Props) {
  const { t } = useTranslation('workOrders')
  const { t: tCommon } = useTranslation()
  const { can } = useAccess()
  // Aquí y no en su ventana, que se desmonta al cerrarla: al volver a abrir dice si aquello quedó. De una operación y, si es de un movimiento, de ése.
  const [enDuda, setEnDuda] = useState<Partial<Record<string, EnDuda | null>>>({})
  const cual = abierta && [abierta.accion, abierta.movimiento?.id].join(' ')
  const { money } = ficha
  const deVentana = { venueId, ficha, vieja, lectura, onCerrar: alCerrar }
  const suDuda = {
    enDuda: (cual && enDuda[cual]) || null,
    onEnDuda: (duda: EnDuda | null) => setEnDuda(antes => ({ ...antes, [cual!]: duda })),
  }
  const onQuitarDeLaTerminal = () => alPedir({ accion: 'TERMINAL_REMOVE' })
  if (abierta?.movimiento && money) {
    const { id } = abierta.movimiento
    const deMovimiento = {
      ...deVentana,
      onQuitarDeLaTerminal,
      money,
      movimiento: money.movements.find(m => m.id === id) ?? abierta.movimiento,
    }
    if (abierta.accion === 'correct') return <CorregirDialog {...deMovimiento} {...suDuda} />
    if (abierta.accion === 'refund') return <RegresarDialog {...deMovimiento} {...suDuda} />
    return <TodaviaLoDebeDialog {...deMovimiento} />
  }
  if (abierta?.accion === 'COLLECT' && money)
    return (
      <AbonoDialog
        {...deVentana}
        {...suDuda}
        money={money}
        onTerminal={() => alPedir({ accion: 'TERMINAL' })}
        onQuitarDeLaTerminal={onQuitarDeLaTerminal}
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
