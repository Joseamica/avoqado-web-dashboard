import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { BotonReintentar } from '@/components/AvisoDeCarga'
import { Button } from '@/components/ui/button'
import { useAccess } from '@/hooks/use-access'
import { falloDeCarga } from '@/lib/falloDeCarga'
import reservationService from '@/services/reservation.service'
import { Currency } from '@/utils/currency'

import { avisoDeDevolucion } from '../avisoDeDevolucion'
import { seDevuelve } from '../destinoDelDeposito'
import { useAccionDelAnticipo, type PropsDelAnticipo } from '../useAccionDelAnticipo'
import { Ventana } from './Ventana'

/** hz:0e9fdf20:D4: «Devolver anticipo» o «Devolver depósito», aparte de cualquier pregunta. No sale si no se puede. */
export function DevolverDeposito(props: PropsDelAnticipo) {
  const { venueId, reservation } = props
  const { id, status, depositAmount, depositDecision, depositQuestion, depositRequestedAt } = reservation
  const { t } = useTranslation('reservations')
  const { t: tCommon } = useTranslation()
  const { can } = useAccess()
  const [abierta, setAbierta] = useState(false)
  const { ocupado, apagado, correr, pintar, contestada } = useAccionDelAnticipo(props, () => setAbierta(false))

  // Otro aparato pudo marcar la llegada: entonces devolverlo cancela su cuenta, y la ventana lo dice antes de que se pueda aceptar. Es la
  // misma lectura de la ficha: lo que llega entra por `reservation`. Un SERVIDOR anterior sigue como en D1.
  const leer = abierta && depositDecision !== undefined
  const lectura = useQuery({
    queryKey: ['reservation', venueId, id],
    queryFn: () => reservationService.getReservation(venueId, id),
    enabled: leer,
    retry: false,
  })
  const cargando = leer && lectura.isFetching
  const sinLeer = leer && falloDeCarga(lectura)

  const devolver = () =>
    correr(async () => {
      const { reservation: nueva } = await reservationService.refundDepositRequest(venueId, id)
      pintar({ ...contestada, ...nueva })
      return avisoDeDevolucion(t, nueva.refundStatus)
    })

  const texto = t(depositRequestedAt ? 'detail.prepayment.refund' : 'detail.deposit.refundAction')
  // Si hay algo que preguntar, ninguna cuenta lo trae descontado. Un SERVIDOR anterior sólo tiene «¿Qué pasó en la caja?».
  const suCuentaLoDescuenta =
    (status === 'CHECKED_IN' || status === 'COMPLETED') && (depositDecision === undefined ? !depositQuestion : !depositDecision)
  return (
    <>
      {seDevuelve(reservation) && can('reservations:cancel') && (
        <Button size="sm" variant="outline" onClick={() => setAbierta(true)} disabled={apagado} data-tour="reservation-prepayment-refund">
          {texto}
        </Button>
      )}
      <Ventana
        tour="reservation-prepayment-refund"
        abierta={abierta}
        onCerrar={() => setAbierta(false)}
        titulo={texto}
        descripcion={
          t('detail.prepayment.refundDescription', { amount: Currency(depositAmount) }) +
          (suCuentaLoDescuenta ? ` ${t('detail.prepayment.refundCancelsBill')}` : '')
        }
        boton={cargando ? tCommon('loading') : texto}
        esperando={t('detail.prepayment.refundSending')}
        ocupado={ocupado}
        falta={cargando || sinLeer}
        onAceptar={devolver}
      >
        {sinLeer && (
          <div role="alert" className="flex items-center justify-between gap-3 text-sm">
            <span>{t('detail.prepayment.refundReadError')}</span>
            <BotonReintentar query={lectura} />
          </div>
        )}
      </Ventana>
    </>
  )
}
