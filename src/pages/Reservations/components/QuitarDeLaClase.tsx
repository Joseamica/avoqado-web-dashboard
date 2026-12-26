import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { BotonReintentar } from '@/components/AvisoDeCarga'
import {
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import reservationService from '@/services/reservation.service'
import type { DepositAnswer } from '@/types/reservation'

import { depositoAlCancelar } from '../destinoDelDeposito'
import { DepositoAlCancelar } from './DestinoDelDeposito'

export interface PorQuitar {
  id: string
  name: string
  conPase: boolean
  /**
   * hz:0e9fdf20:D4: cuántos de su clase tienen dinero que devolver, según la lista. Si es el suyo lo dice su ficha, y se lee aunque sean
   * cero: pudo pagar con la clase abierta. `undefined`: el SERVIDOR no trae D4 y no se lee nada.
   */
  pagaron?: number
}

interface QuitarDeLaClaseProps {
  venueId: string
  persona: PorQuitar
  quitando: boolean
  onQuitar: (deposit?: DepositAnswer) => void
}

/** Lo de dentro de «¿Quitar a … de la clase?». Se monta cada vez que se abre: ni lo leído ni lo elegido pasan de una vez a la otra. */
export function QuitarDeLaClase({ venueId, persona, quitando, onQuitar }: QuitarDeLaClaseProps) {
  const { t } = useTranslation('reservations')
  const { t: tCommon } = useTranslation()
  const queryClient = useQueryClient()
  const { id, name, conPase, pagaron } = persona
  const leer = pagaron !== undefined
  const [valor, setValor] = useState<DepositAnswer | null>(null)
  const lectura = useQuery({
    queryKey: ['reservation', venueId, id],
    queryFn: () => reservationService.getReservation(venueId, id),
    enabled: leer,
    retry: false,
  })
  // Al cerrar se olvida: si la quitaron, su ficha no puede salir con lo de cuando seguía en la clase.
  useEffect(() => () => queryClient.removeQueries({ queryKey: ['reservation', venueId, id] }), [queryClient, venueId, id])

  const { data, isFetching, isError, isFetchedAfterMount } = lectura
  const cita = leer && isFetchedAfterMount && !isError ? data : undefined
  const sinLeer = leer && !cita
  // Donde nadie había pagado no se espera a la lectura: sin red o con ella caída, se sigue pudiendo quitar como siempre. Si ya se leyó
  // que pagó, sí: una relectura fallida no puede quitarle la pregunta.
  const espera = sinLeer && (!!pagaron || !!data?.depositDecision)
  const { deposit, falta, opciones } = depositoAlCancelar(cita?.depositDecision, valor)
  // Lo que el negocio se queda sólo se avisa por correo, y «Sí vino» no avisa nada: con la pregunta no se promete el aviso.
  const descripcion =
    espera || opciones.length ? 'removeConfirmDescriptionAsk' : conPase ? 'removeConfirmDescriptionPass' : 'removeConfirmDescription'
  return (
    <>
      <AlertDialogHeader>
        <AlertDialogTitle>{t('classSession.removeConfirmTitle', { name })}</AlertDialogTitle>
        <AlertDialogDescription>{t(`classSession.${descripcion}`)}</AlertDialogDescription>
      </AlertDialogHeader>
      {cita && <DepositoAlCancelar reservation={cita} valor={valor} onCambio={setValor} disabled={quitando} />}
      {sinLeer && !isFetching && (
        <div role="alert" className="flex items-center justify-between gap-3 text-sm">
          <span>{t('classSession.removeReadError')}</span>
          <BotonReintentar query={lectura} />
        </div>
      )}
      <AlertDialogFooter>
        <AlertDialogCancel disabled={quitando}>{tCommon('cancel')}</AlertDialogCancel>
        <AlertDialogAction
          onClick={e => {
            e.preventDefault()
            onQuitar(deposit)
          }}
          disabled={quitando || espera || falta}
          className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
        >
          {(quitando || (espera && isFetching)) && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
          {quitando ? t('classSession.removing') : espera && isFetching ? tCommon('loading') : t('classSession.removeConfirm')}
        </AlertDialogAction>
      </AlertDialogFooter>
    </>
  )
}
