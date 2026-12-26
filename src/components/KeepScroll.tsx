import { useLayoutEffect } from 'react'
import { useLocation } from 'react-router-dom'

/** Altura en que se dejó cada entrada del historial. */
const alturas = new Map<string, number>()

/** Va dentro de <main>: con «atrás», la página vuelve a donde estaba. `ScrollRestoration` sólo mueve la ventana, no a <main>. */
export function KeepScroll() {
  const { key } = useLocation()
  useLayoutEffect(() => {
    const main = document.querySelector('main')
    if (!main) return
    main.scrollTop = alturas.get(key) ?? 0
    return () => void alturas.set(key, main.scrollTop)
  }, [key])
  return null
}
