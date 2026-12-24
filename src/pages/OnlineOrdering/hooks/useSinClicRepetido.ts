import { useEffect, useRef, type MouseEvent } from 'react'

/** Lo que tarda el segundo clic de un doble clic. */
const ESPERA_MS = 500

/**
 * hz:24d26862:D4: quien repite un clic no acciona lo que la lista le puso debajo del mouse. Los botones de un pedido (dentro de un
 * `data-pedido`) contestan tras medio segundo sin clics desde que la lista quedó así; no se apagan ni cambian de texto. Mira lo pintado
 * porque los folios se vuelven a pintar por su cuenta. Lo que no es de un pedido, las ventanas (se pintan fuera) y el teclado no esperan.
 */
export function useSinClicRepetido() {
  const ref = useRef<HTMLDivElement>(null)
  const desde = useRef(-Infinity)

  useEffect(() => {
    const lista = ref.current
    if (!lista) return
    // Qué pedidos hay, en qué orden y con qué botones: si cambia, algo se movió.
    const acomodo = () =>
      [...lista.querySelectorAll<HTMLElement>('[data-pedido]')]
        .map(p => [p.dataset.pedido, ...[...p.querySelectorAll('button')].map(b => `${b.textContent}${b.disabled}`)].join())
        .join('\n')
    let antes = acomodo()
    const mira = new MutationObserver(() => {
      const nuevo = acomodo()
      if (nuevo === antes) return
      // La primera lista que se ve no espera: antes no había en qué dar clic.
      if (antes || desde.current > 0) desde.current = performance.now()
      antes = nuevo
    })
    mira.observe(lista, { childList: true, subtree: true, attributeFilter: ['disabled'] })
    return () => mira.disconnect()
  }, [])

  const onClickCapture = (e: MouseEvent) => {
    // Enter y espacio llegan con `detail` 0: siguen al botón enfocado, no a un lugar.
    if (e.detail === 0 || !(e.target as Element).closest('[data-pedido] button')) return
    const ahora = performance.now()
    if (ahora - desde.current >= ESPERA_MS) return
    desde.current = ahora
    e.stopPropagation()
  }

  return { ref, onClickCapture }
}
