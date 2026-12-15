import { onlineManager, useQueryClient } from '@tanstack/react-query'
import { useCallback, useState } from 'react'

/** Lo más que se espera a la relectura antes de soltar la ficha (con la red colgada no se queda apagada). */
const ESPERA_MAXIMA_MS = 15_000

/**
 * hz:a3cf9914:D31 (ajuste del rumbo D tras Codex r13): tras guardar —bien o mal— «Información del local» vuelve a leer la sucursal y la
 * ficha sigue apagada (`releyendo`) hasta que la lectura llega. Así lo que se compara en el siguiente «Guardar» y lo que regresa
 * «Cancelar» es lo que el SERVIDOR tiene, y nada de lo que se escriba a medio guardar lo pisa la respuesta ni la relectura.
 * Sin red no se espera (el guardado ni salió); con red, a lo más 15 s.
 */
export function useReleerLaSucursal(venueId: string | undefined) {
  const queryClient = useQueryClient()
  const [releyendo, setReleyendo] = useState(false)
  const releer = useCallback(() => {
    const lectura = queryClient.invalidateQueries({ queryKey: ['get-venue-data', venueId] })
    if (!onlineManager.isOnline()) return
    setReleyendo(true)
    Promise.race([lectura, new Promise(r => setTimeout(r, ESPERA_MAXIMA_MS))]).finally(() => setReleyendo(false))
  }, [queryClient, venueId])
  return { releyendo, releer }
}
