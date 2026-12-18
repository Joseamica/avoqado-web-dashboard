import { useEffect, useState } from 'react'
import { hybridBilling } from '@/services/hybridBilling.service'

/**
 * ¿Hay ofertas híbridas publicadas que enseñar? Sólo es `true` con la primera página de la lista pública ya leída y con
 * algo adentro: cargando, vacía o caída = `false`, así quien lo usa no pinta un enlace que lleva a una ventana vacía.
 * Un error NUNCA bloquea el alta (como `usePublicBasicPlan`): se lee como «no hay».
 */
export function useHybridOffersAvailable(): boolean {
  const [available, setAvailable] = useState(false)
  useEffect(() => {
    const ctrl = new AbortController()
    ;(async () => {
      try {
        const page = await hybridBilling.offers({ page: 1, pageSize: 1 }, ctrl.signal)
        if (!ctrl.signal.aborted) setAvailable(page.items.length > 0)
      } catch {
        /* sin lista = sin enlace */
      }
    })()
    return () => ctrl.abort()
  }, [])
  return available
}
