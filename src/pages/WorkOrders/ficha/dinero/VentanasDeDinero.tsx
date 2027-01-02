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
import { accionesDe } from '../../acciones'
import { AbonoDialog } from './AbonoDialog'
import { CancelarConDineroDialog } from './CancelarConDineroDialog'
import { CorregirDialog } from './CorregirDialog'
import type { DeMovimiento } from './Dinero'
import type { EnDuda } from './EnQueQuedo'
import { DeshacerEntregaDialog, EntregarDialog } from './EntregarDialog'
import { FacturaPorFueraDialog } from './FacturaPorFueraDialog'
import { PerdonarDialog } from './PerdonarDialog'
import { RecibidoAntesDialog } from './RecibidoAntesDialog'
import { RegresarDialog } from './RegresarDialog'
import { CobrarConTerminalDialog, QuitarDeLaTerminalDialog } from './Terminal'
import { TodaviaLoDebeDialog } from './TodaviaLoDebeDialog'

export type DineroAbierto =
  | { accion: AccionDeDinero | 'INVOICED_OUTSIDE'; movimiento?: undefined; alCancelar?: undefined }
  /** `alCancelar`: se abrió desde «Cancelar», y ahí vuelve. */
  | { accion: DeMovimiento; movimiento: MovimientoVista; alCancelar?: true }

interface Props {
  venueId: string
  /** Una a la vez. */
  abierta: DineroAbierto | null
  ficha: FichaVista
  /** La ficha se está releyendo, o no se pudo; `lectura` lo dice adentro de la ventana, que tapa la página. */
  vieja: boolean
  lectura: ReactNode
  /** Por qué se cancela. Vive en la página: ni cerrar la ventana ni ir a devolver lo borran. */
  motivo: string
  onMotivo: (motivo: string) => void
  alCerrar: () => void
  /** Pasar de una ventana a otra: «Devolver» desde «Cancelar». */
  alPedir: (otra: DineroAbierto) => void
}

/** Lo que recibe una ventana de todo el encargo. */
export interface PropsDelEncargo {
  venueId: string
  ficha: FichaVista
  money: DineroVista
  /** Se está releyendo, o no se pudo: con lo de antes no se manda nada. `lectura` dice por qué. */
  vieja: boolean
  lectura: ReactNode
  onCerrar: () => void
  /** Sin ella, le falta el permiso. */
  onQuitarDeLaTerminal?: () => void
}
/** Y una que se abre desde el «⋯» de un movimiento. */
export interface PropsDeMovimiento extends PropsDelEncargo {
  /** Como está ahora, no como se veía al tocarlo. */
  movimiento: MovimientoVista
  /** Vive fuera de la ventana: cerrarla no lo borra; que quede, sí. */
  enDuda: EnDuda | null
  onEnDuda: (duda: EnDuda | null) => void
}

/** Las ventanas de lo que mueve dinero. Las acciones que se quedaron a la vista sin el permiso, aquí dicen cuál hace falta. */
export function VentanasDeDinero({ venueId, abierta, ficha, vieja, lectura, motivo, onMotivo, alCerrar, alPedir }: Props) {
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
  // Con la ficha de antes todavía no se sabe si el SERVIDOR lo deja: cuenta el permiso que recuerda el panel.
  const puedeQuitar = ficha.actions?.includes('TERMINAL_REMOVE') || (vieja && can('work-orders:collect'))
  const onQuitarDeLaTerminal = puedeQuitar ? () => alPedir({ accion: 'TERMINAL_REMOVE' }) : undefined
  if (abierta?.movimiento && money) {
    const { id } = abierta.movimiento
    const deMovimiento = {
      ...deVentana,
      ...(abierta.alCancelar && { onCerrar: () => alPedir({ accion: 'CANCEL_WITH_MONEY' }) }),
      onQuitarDeLaTerminal,
      money,
      movimiento: money.movements.find(m => m.id === id) ?? abierta.movimiento,
    }
    if (abierta.accion === 'correct') return <CorregirDialog {...deMovimiento} {...suDuda} />
    if (abierta.accion === 'refund') return <RegresarDialog {...deMovimiento} {...suDuda} alCancelar={abierta.alCancelar} />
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
  if (abierta?.accion === 'RECEIVED_BEFORE') return <RecibidoAntesDialog {...deVentana} onQuitarDeLaTerminal={onQuitarDeLaTerminal} />
  if (abierta?.accion === 'TERMINAL' && money)
    return <CobrarConTerminalDialog {...deVentana} money={money} onQuitarDeLaTerminal={onQuitarDeLaTerminal} />
  if (abierta?.accion === 'TERMINAL_REMOVE' && money) return <QuitarDeLaTerminalDialog {...deVentana} money={money} />
  if (abierta?.accion === 'INVOICED_OUTSIDE' && money) return <FacturaPorFueraDialog {...deVentana} money={money} />

  // Se quedó a la vista sólo por el permiso. Si el SERVIDOR ya la deja no hay nada que explicar: los que recuerda el panel pueden tener unos minutos.
  const falta =
    !!abierta &&
    !ficha.actions?.some(a => a === abierta.accion) &&
    accionesDe(ficha, can).some(a => a.tipo === 'money' && a.accion === abierta.accion) &&
    (abierta.accion === 'DELIVER_OWING'
      ? t('detail.money.needsPermission.deliver', { amount: Currency(money?.remaining ?? 0) })
      : t('detail.money.needsPermission.cancel'))
  if (!falta) {
    if (!money) return null
    const delEncargo = { ...deVentana, money, onQuitarDeLaTerminal }
    switch (abierta?.accion) {
      case 'DELIVER':
      case 'DELIVER_OWING':
        return <EntregarDialog {...delEncargo} />
      case 'UNDO_DELIVERY':
        return <DeshacerEntregaDialog {...delEncargo} />
      case 'FORGIVE':
        return <PerdonarDialog {...delEncargo} />
      case 'CANCEL_WITH_MONEY':
        return (
          <CancelarConDineroDialog
            {...delEncargo}
            motivo={motivo}
            onMotivo={onMotivo}
            onDevolver={movimiento => alPedir({ accion: 'refund', movimiento, alCancelar: true })}
          />
        )
      default:
        return null
    }
  }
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
