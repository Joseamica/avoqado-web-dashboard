import { useEffect, useRef, useState } from 'react'
import { hybridBilling } from '@/services/hybridBilling.service'

/**
 * ¿Hay algo que enseñar en «Ver ofertas y funciones»? Sólo es `true` con la primera página de la lista pública ya leída y con
 * algo adentro, o con una compra híbrida en curso en el servidor (se retoma desde otro navegador aunque ya no haya lista).
 * Cargando, vacía o caída = `false`, así quien lo usa no pinta un enlace que lleva a una ventana vacía. Un error NUNCA bloquea
 * el alta (como `usePublicBasicPlan`): se lee como «no hay», pero no se queda así: reintenta sola (2 veces) y vuelve a leer si
 * regresa la conexión (`online`) y al cerrarse la ventana (`abierta` pasa a `false`: lo que ella enseñó es más fresco).
 * Mientras está abierta no lee.
 */
export function useHybridOffersAvailable(venueId: string, abierta: boolean): boolean {
  const [available, setAvailable] = useState(false)
  const [reintento, setReintento] = useState(0)
  const intentos = useRef(0)
  useEffect(() => {
    const volvio = () => {
      intentos.current = 0
      setReintento(n => n + 1)
    }
    window.addEventListener('online', volvio)
    return () => window.removeEventListener('online', volvio)
  }, [])
  useEffect(() => {
    if (abierta) {
      intentos.current = 0 // al cerrarse la ventana cuenta como lectura nueva: vuelve a tener sus 2 reintentos
      return
    }
    const ctrl = new AbortController()
    let reintentar: ReturnType<typeof setTimeout> | undefined
    // `true`/`false` = el servidor contestó; `null` = no se pudo leer (distinto de «no hay»: ése se reintenta).
    const leer = async (hay: () => Promise<boolean>) => {
      try {
        return await hay()
      } catch {
        return null
      }
    }
    void (async () => {
      const lista = await leer(async () => (await hybridBilling.offers({ page: 1, pageSize: 1 }, ctrl.signal)).items.length > 0)
      if (ctrl.signal.aborted) return // una lectura cancelada no es «lista vacía»: no pregunta por nada más
      // Lectura de fondo (`deFondo`): un 401 o un corte de esta pregunta opcional no saca del alta ni prende el aviso de sin conexión.
      const compra =
        lista || !venueId ? false : await leer(async () => !!(await hybridBilling.current(venueId, { signal: ctrl.signal, deFondo: true })))
      if (ctrl.signal.aborted) return
      const hay = lista === true || compra === true
      setAvailable(hay)
      if (hay) intentos.current = 0
      else if ((lista === null || compra === null) && intentos.current < 2) {
        intentos.current += 1
        reintentar = setTimeout(() => setReintento(n => n + 1), 4000 * intentos.current)
      }
    })()
    return () => {
      ctrl.abort()
      clearTimeout(reintentar)
    }
  }, [venueId, reintento, abierta])
  return available
}
