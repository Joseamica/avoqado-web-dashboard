import { useEffect, useState } from 'react'
import { hybridBilling } from '@/services/hybridBilling.service'

/**
 * ¿Hay algo que enseñar en «Ver ofertas y funciones»? Sólo es `true` con la primera página de la lista pública ya leída y con
 * algo adentro, o con una compra híbrida en curso en el servidor (se retoma desde otro navegador aunque ya no haya lista).
 * Cargando, vacía o caída = `false`, así quien lo usa no pinta un enlace que lleva a una ventana vacía. Un error NUNCA bloquea
 * el alta (como `usePublicBasicPlan`): se lee como «no hay». Si la conexión regresa (`online`), vuelve a leer.
 */
export function useHybridOffersAvailable(venueId: string): boolean {
  const [available, setAvailable] = useState(false)
  const [reintento, setReintento] = useState(0)
  useEffect(() => {
    const volvio = () => setReintento(n => n + 1)
    window.addEventListener('online', volvio)
    return () => window.removeEventListener('online', volvio)
  }, [])
  useEffect(() => {
    const ctrl = new AbortController()
    const leer = async (hay: () => Promise<boolean>) => {
      try {
        return await hay()
      } catch {
        return false // sin lectura = sin enlace
      }
    }
    void (async () => {
      const ok =
        (await leer(async () => (await hybridBilling.offers({ page: 1, pageSize: 1 }, ctrl.signal)).items.length > 0)) ||
        (!!venueId && (await leer(async () => !!(await hybridBilling.current(venueId)))))
      if (!ctrl.signal.aborted) setAvailable(ok)
    })()
    return () => ctrl.abort()
  }, [venueId, reintento])
  return available
}
