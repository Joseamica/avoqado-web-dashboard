import { useEffect, useRef } from 'react'
import { useLocation } from 'react-router-dom'
import { useAuth } from '@/context/AuthContext'

/**
 * Al abrir, el panel pregunta si ya había sesión. Mientras contesta se puede escribir, pero nada sale (contraseña, código ni Google): esa
 * respuesta puede borrar la sesión o traer la de otra persona, y si llegara después de entrar, la sacaría (hz:18da2479:D2).
 * Contesta si todavía hay que mandarlo: no, si ya se fue de la pantalla o si en /login resulta que ya tenía sesión (va a su panel).
 */
export function useAntesDeMandar() {
  const { isLoading, sesionRevisada } = useAuth()
  const enLogin = useLocation().pathname === '/login'
  const sigueAqui = useRef(true)
  useEffect(() => {
    sigueAqui.current = true
    return () => {
      sigueAqui.current = false
    }
  }, [])
  return async () => {
    if (!isLoading) return true
    const habiaSesion = await sesionRevisada()
    return sigueAqui.current && !(enLogin && habiaSesion)
  }
}
