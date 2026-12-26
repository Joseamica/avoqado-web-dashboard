import { useLayoutEffect, useRef } from 'react'
import { useLocation, useNavigationType } from 'react-router-dom'

/** Altura en que se dejó cada entrada del historial. */
const alturas = new Map<string, number>()

/** Va dentro de <main>: con «atrás», la página vuelve a donde estaba. `ScrollRestoration` sólo mueve la ventana, no a <main>. */
export function KeepScroll() {
  const { key, pathname } = useLocation()
  const tipo = useNavigationType()
  const pagina = useRef<string>()
  useLayoutEffect(() => {
    const main = document.querySelector('main')
    if (!main) return
    // El router da una llave nueva también cuando sólo cambia la búsqueda (`?open=…`): es la misma página y no se mueve.
    if (tipo === 'POP' || pagina.current !== pathname) main.scrollTop = alturas.get(key) ?? 0
    pagina.current = pathname
    return () => void alturas.set(key, main.scrollTop)
  }, [key, pathname, tipo])
  return null
}
