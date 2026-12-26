import { useIsMutating, useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'

import { useToast } from '@/hooks/use-toast'
import { RATO_DEL_DOBLE_CLIC_MS, useCandado } from '@/lib/llaveDeEnvio'
import { esRespuestaDudosa } from '@/lib/respuestaDudosa'
import type { Reservation } from '@/types/reservation'

import { yaContestada } from './destinoDelDeposito'

export type Aviso = { title: string; description?: string; variant?: 'destructive' }

export interface PropsDelAnticipo {
  venueId: string
  reservation: Reservation
  /** El SERVIDOR contestó: hay que volver a leer la reserva. */
  onCambio: () => void
  /** No contestó: no se sabe si quedó. */
  onDudosa: (id: string) => void
}

/** La lleva todo lo que cambia una reserva desde su ficha: con algo en camino, el anticipo espera. */
export const claveDeCambio = (venueId: string, id?: string) => ['cambio-de-reserva', venueId, id]
/** Sólo lo del anticipo: con eso en camino, el encabezado espera. */
export const claveDelAnticipo = (venueId: string, id?: string) => [...claveDeCambio(venueId, id), 'anticipo']

/** hz:0e9fdf20:D1: lo que se toca de un anticipo sale una vez por toque, y sin respuesta no se afirma nada. */
export function useAccionDelAnticipo({ venueId, reservation, onCambio, onDudosa }: PropsDelAnticipo, cerrar: () => void) {
  const { id } = reservation
  const { t } = useTranslation('reservations')
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const conCandado = useCandado(RATO_DEL_DOBLE_CLIC_MS)

  const mutation = useMutation({
    mutationKey: claveDelAnticipo(venueId, id),
    mutationFn: (hacer: () => Promise<Aviso>) => hacer(),
    networkMode: 'always',
    onSuccess: aviso => {
      cerrar()
      toast(aviso)
      onCambio()
    },
    onError: (error: any) => {
      cerrar()
      if (esRespuestaDudosa(error)) return onDudosa(id)
      toast({ title: error.response.data?.message || t('toasts.error'), variant: 'destructive' })
      onCambio()
    },
  })

  return {
    /** Lo suyo va en camino. */
    ocupado: mutation.isPending,
    /** Lo suyo o cualquier otro cambio de esta reserva. */
    apagado: useIsMutating({ mutationKey: claveDeCambio(venueId, id) }) > 0,
    correr: (hacer: () => Promise<Aviso>) => void conCandado(() => mutation.mutateAsync(hacer)).catch(() => undefined),
    /** Lo que contestó el SERVIDOR se ve ya, sin esperar a la relectura. Si no dijo si se puede pagar, lo de antes ya no vale. */
    pintar: (nueva: Partial<Reservation>) =>
      queryClient.setQueryData<Reservation>(['reservation', venueId, id], prev => prev && { ...prev, depositPayable: undefined, ...nueva }),
    /** Lo que se pinta con la respuesta: ya no hay nada que preguntar, salvo lo que ella diga. */
    contestada: yaContestada(reservation),
  }
}
