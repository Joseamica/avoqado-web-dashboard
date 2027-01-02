import { useTranslation } from 'react-i18next'
import { toast } from '@/hooks/use-toast'
import { Ventana } from '@/pages/Reservations/components/Ventana'
import { markStillOwed } from '@/services/workOrder.service'
import type { FichaVista } from '@/types/workOrder'
import { Currency } from '@/utils/currency'
import { AvisosDeDinero } from './AvisosDeDinero'
import { enfocar } from './campos'
import { DiaDePago, ID_DEL_DIA } from './DiaDePago'
import { useDiaDePago } from './useDiaDePago'
import { useEnvioDeDinero } from './useEnvioDeDinero'
import type { PropsDeMovimiento } from './VentanasDeDinero'

/** Lo que ya se le regresó de una cuenta pagada vuelve a deberse. Se monta al abrirla. */
export function TodaviaLoDebeDialog({
  venueId,
  ficha,
  money,
  movimiento,
  vieja,
  lectura,
  onCerrar,
  onQuitarDeLaTerminal,
}: Omit<PropsDeMovimiento, 'enDuda' | 'onEnDuda'>) {
  const { t } = useTranslation('workOrders')
  const { t: tComun } = useTranslation()
  const { folio, version } = ficha
  const { id, amount, tip } = movimiento
  const envio = useEnvioDeDinero({
    venueId,
    id: ficha.id,
    abierta: true,
    alQuedar: () => {
      toast({ title: t('detail.money.stillOwed.done', { amount: Currency(amount), folio }) })
      onCerrar()
    },
  })
  const { enviar, enviando, congelado, error } = envio
  const tipo = error?.tipo
  const pago = useDiaDePago(money, error)

  const pideDia = ficha.status === 'DELIVERED'
  const yaNo = !vieja && !enviando && !movimiento.stillOwedAvailable

  const aceptar = () => {
    if (!congelado) {
      pago.revisar()
      if (pideDia && pago.falta) return enfocar(ID_DEL_DIA)
      pago.mandar()
    }
    // Que ya no se ofrezca no basta: tampoco sale mientras espera en la terminal. Lo que nadie debe tiene que haber bajado.
    const quedo = (f: FichaVista) =>
      !!f.money &&
      f.money.returned < money.returned &&
      !f.money.movements.find(m => m.id === id)?.stillOwedAvailable &&
      (!pideDia || f.money.dueOn === pago.dia)
    void enviar(() => markStillOwed(venueId, ficha.id, id, { expectedVersion: version, ...(pideDia && { dueOn: pago.dia }) }), {
      desde: version,
      quedo,
    })
  }
  return (
    <Ventana
      tour="work-order-still-owed"
      abierta
      onCerrar={onCerrar}
      titulo={t('detail.money.stillOwed.title')}
      descripcion={t(`detail.money.stillOwed.${tip > 0 ? 'withTip' : 'description'}`, {
        amount: Currency(amount),
        given: Currency(amount + tip),
      })}
      boton={t(tipo === 'duda' ? 'detail.money.tryAgain' : 'detail.money.movement.stillOwed')}
      esperando={t('detail.money.sending')}
      ocupado={enviando}
      falta={tipo !== 'duda' && (congelado || vieja || yaNo)}
      onAceptar={aceptar}
      salir={congelado ? tComun('close') : undefined}
      conCampos
      aviso={
        <AvisosDeDinero
          envio={envio}
          vieja={vieja}
          lectura={lectura}
          enSuCampo={tipo === 'fecha' && pideDia}
          yaNo={yaNo}
          terminal={{ espera: !!money.atTerminal, onQuitar: onQuitarDeLaTerminal }}
        />
      }
    >
      {pideDia && !congelado && <DiaDePago {...pago.campo} />}
    </Ventana>
  )
}
