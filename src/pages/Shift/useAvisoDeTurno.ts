import { useCallback, useEffect, useRef } from 'react'
import { useToast } from '@/hooks/use-toast'

type Avisar = ReturnType<typeof useToast>['toast']

/** «Caja abierta» y «Caja cerrada» no dicen de qué sucursal son: se quitan al cambiarla o al salir de la pantalla. */
export function useAvisoDeTurno(venueId: string | undefined) {
  const { toast } = useToast()
  const abiertos = useRef<ReturnType<Avisar>[]>([])
  useEffect(() => {
    const deEsta = abiertos.current
    return () => deEsta.splice(0).forEach(aviso => aviso.dismiss())
  }, [venueId])

  return useCallback((aviso: Parameters<Avisar>[0]) => void abiertos.current.push(toast(aviso)), [toast])
}
