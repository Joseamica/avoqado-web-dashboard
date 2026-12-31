import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { NoCerrarMientras } from '@/components/ui/no-cerrar-mientras'
import { toast } from '@/hooks/use-toast'
import { Ventana } from '@/pages/Reservations/components/Ventana'
import { markStillOwed } from '@/services/workOrder.service'
import type { FichaVista } from '@/types/workOrder'
import { Currency } from '@/utils/currency'
import { useDias } from '../../useDias'
import { enfocar } from './campos'
import { DiaDePago, ID_DEL_DIA } from './DiaDePago'
import { EnLaTerminal } from './EnLaTerminal'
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
  const { hoy } = useDias()
  const { folio, version } = ficha
  const { id, amount } = movimiento
  // Mientras no lo toque, sigue el recién leído.
  const [diaEscrito, setDia] = useState<string>()
  const dia = diaEscrito ?? (money.dueOn && money.dueOn >= hoy ? money.dueOn : '')
  const [revisado, setRevisado] = useState(false)
  const [diaMandado, setDiaMandado] = useState<string>()
  const { enviar, enviando, congelado, error } = useEnvioDeDinero({
    venueId,
    id: ficha.id,
    abierta: true,
    alQuedar: () => {
      toast({ title: t('detail.money.stillOwed.done', { amount: Currency(amount), folio }) })
      onCerrar()
    },
  })
  const tipo = error?.tipo
  useEffect(() => {
    if (tipo === 'fecha') enfocar(ID_DEL_DIA)
  }, [tipo, error])

  const pideDia = ficha.status === 'DELIVERED'
  const yaNo = !vieja && !enviando && !movimiento.stillOwedAvailable
  const errorDelDia =
    tipo === 'fecha' && dia === (diaMandado ?? '') ? error!.texto : revisado && !dia ? t('detail.money.dueOn.missing') : undefined

  const aceptar = () => {
    if (!congelado) {
      setRevisado(true)
      if (pideDia && dia < hoy) return enfocar(ID_DEL_DIA)
      setDiaMandado(pideDia ? dia : undefined)
    }
    // Que ya no se ofrezca no basta: tampoco sale mientras espera en la terminal. Lo que nadie debe tiene que haber bajado.
    const quedo = (f: FichaVista) =>
      !!f.money &&
      f.money.returned < money.returned &&
      !f.money.movements.find(m => m.id === id)?.stillOwedAvailable &&
      (!pideDia || f.money.dueOn === dia)
    void enviar(() => markStillOwed(venueId, ficha.id, id, { expectedVersion: version, ...(pideDia && { dueOn: dia }) }), {
      desde: version,
      quedo,
    })
  }
  const enTerminal = !congelado && (vieja ? tipo === 'terminal' : !!money.atTerminal)
  const arriba =
    tipo && tipo !== 'cambio' && tipo !== 'terminal' && !(tipo === 'fecha' && pideDia)
      ? error!.texto
      : yaNo
        ? t('detail.money.notNow')
        : tipo === 'cambio' && t('detail.changed')
  return (
    <Ventana
      tour="work-order-still-owed"
      abierta
      onCerrar={onCerrar}
      titulo={t('detail.money.stillOwed.title')}
      descripcion={t('detail.money.stillOwed.description', { amount: Currency(amount) })}
      boton={t(tipo === 'duda' ? 'detail.money.tryAgain' : 'detail.money.movement.stillOwed')}
      esperando={t('detail.money.sending')}
      ocupado={enviando}
      falta={tipo !== 'duda' && (congelado || vieja || yaNo)}
      onAceptar={aceptar}
      salir={congelado ? tComun('close') : undefined}
      conCampos
      aviso={
        <>
          <NoCerrarMientras guarda={enviando} />
          {!congelado && lectura}
          {enTerminal ? (
            <EnLaTerminal
              texto={tipo === 'terminal' ? error!.texto : t('detail.money.atTerminal')}
              apagado={vieja}
              onQuitar={onQuitarDeLaTerminal}
            />
          ) : (
            arriba && (
              <Alert variant="destructive">
                <AlertDescription>{arriba}</AlertDescription>
              </Alert>
            )
          )}
        </>
      }
    >
      {pideDia && !congelado && <DiaDePago valor={dia} onCambio={setDia} error={errorDelDia} minimo={hoy} />}
    </Ventana>
  )
}
